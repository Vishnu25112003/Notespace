// Drives the built app in a browser: `npm test` builds it first. `phone()` is a phone of its own, with nothing on it yet.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const dist = fileURLToPath(new URL('../dist', import.meta.url));
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm', '.woff2': 'font/woff2' };
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

export const until = async (check, what) => {
  for (let i = 0; i < 100; i++) { if (await check()) return; await new Promise(r => setTimeout(r, 100)); }
  assert.fail(what);
};

let server, browser, home;
// `google(request)`: the stand-in for Google Drive
export async function start(google) {
  server = createServer(async (req, res) => {
    if (req.url.startsWith('/google/')) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const answer = await google({ method: req.method, url: req.url.slice(7), type: req.headers['content-type'], body: Buffer.concat(chunks) });
      if (answer === 'cut') return req.socket.destroy();
      return res.writeHead(answer.status, answer.headers).end(answer.body);
    }
    let file = join(dist, new URL(req.url, 'http://x').pathname);
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(dist, 'index.html');
    res.setHeader('Content-Type', TYPES[extname(file)] || 'application/octet-stream');
    return res.end(readFileSync(file));
  }).listen(0);
  home = `http://localhost:${server.address().port}`;
  browser = await chromium.launch();
}
export async function stop() { await browser?.close(); server.closeAllConnections(); server.close(); }

// Without `online` Google can't be reached
export async function phone({ online = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, acceptDownloads: true });
  await context.addInitScript(on => {
    window.testGoogle = {
      getToken: async () => { if (!on || localStorage.getItem('test_offline')) throw Object.assign(new Error('No internet'), { code: 'OFFLINE' }); return { token: 't' }; },
      forgetToken: async () => {},
    };
    // The phone's fingerprint. `test_finger`: 'cancel', or 'changed' for new fingerprints in the phone's settings.
    const refuse = (message, code) => { throw Object.assign(new Error(message), { code }); };
    const touch = () => { const f = localStorage.getItem('test_finger'); if (f === 'cancel') refuse('Cancelled'); if (f === 'changed') refuse('The fingerprints on this phone have changed.', 'GONE'); };
    window.testVaultDevice = {
      seal: async ({ id, data }) => { touch(); localStorage.setItem('test_sealed', JSON.stringify([id, data])); },
      open: async ({ id }) => { touch(); const [of, data] = JSON.parse(localStorage.getItem('test_sealed') || '[]'); if (of !== id) refuse('Not set up', 'GONE'); return { data }; },
      forget: async () => localStorage.removeItem('test_sealed'),
      hideScreen: async ({ on }) => { window.testHidden = on; },
      copy: async ({ text }) => { window.testCopied = text; },
      clearCopy: async () => { window.testCopied = ''; },
    };
    // The phone's part of the reminders. `test_answers`: what was tapped in notifications.
    const heard = {};
    const answered = () => JSON.parse(localStorage.getItem('test_answers') || '[]');
    window.testReminders = {
      answers: async () => ({ answers: answered() }),
      set: async list => { window.testList = list.tasks; localStorage.setItem('test_answers', JSON.stringify(answered().slice(list.answered))); },
      clear: async () => { window.testList = null; localStorage.removeItem('test_answers'); },
      opened: async () => { const o = window.testOpened || {}; window.testOpened = null; return o; },
      status: async () => ({ notifications: true, exact: true, ...window.testStatus }),
      allowNotifications: async () => { window.testStatus = {}; },
      allowExact: async () => { window.testStatus = {}; },
      addListener: async (name, fn) => { heard[name] = fn; return { remove() {} }; },
      tell: name => heard[name](),
    };
    window.testUpdates = {
      check: async () => { return { newer: Number(localStorage.getItem('test_update')) }; },
      open: async () => { window.testUpdating = true; },
      askNotifications: async () => {},
    };
    const { fetch } = window;
    window.fetch = (url, options) => fetch(String(url).replace('https://www.googleapis.com', `${location.origin}/google`), options);
  }, online);
  const p = { context, home, errors: [] };
  p.newPage = async () => {
    p.page = await context.newPage();
    p.page.setDefaultTimeout(10_000);
    p.page.on('pageerror', e => p.errors.push(e.message));
    // The drawing library also names its fonts on the internet, which the app may not fetch, and announces an old habit.
    // Failed requests to Google are part of the tests.
    p.page.on('console', m => { if (m.type() === 'error' && !/Loading the font 'https:\/\/esm\.sh\/|unload is not allowed|Failed to load resource/.test(m.text())) p.errors.push(m.text()); });
    return p.page;
  };
  p.signInAs = async account => {
    const page = await p.newPage();
    await page.goto(home);
    await page.evaluate(a => localStorage.setItem('ns_account', a), account);
    await page.goto(home);
    await page.getByText(account).waitFor();
  };
  p.button = name => p.page.getByRole('button', { name, exact: true });
  p.stored = kind => p.page.evaluate(k => new Promise((resolve, reject) => {
    const open = indexedDB.open(`notespace:${localStorage.getItem('ns_account')}`);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => { const all = open.result.transaction(k).objectStore(k).getAll(); all.onsuccess = () => { open.result.close(); resolve(all.result); }; };
  }), kind);
  p.type = async text => { await p.page.locator('.tiptap').click(); await p.page.keyboard.press('Control+End'); await p.page.keyboard.insertText(text); };
  p.format = async name => { await p.button(name).click(); await p.page.waitForFunction(() => document.activeElement.matches('.tiptap')); };
  p.newNote = async (title, text) => {
    await p.page.goto(`${home}/simple`);
    await p.button('NEW NOTE').click();
    await p.page.getByPlaceholder('Title').fill(title);
    if (text) await p.type(text);
    await until(async () => (await p.stored('notes')).some(n => n.title === title && (!text || n.searchText.includes(text))), `${title} was not stored`);
  };
  p.menu = async (name, item) => {
    await p.page.getByRole('button', { name: `Options for ${name}`, exact: true }).click();
    await p.page.getByRole('menuitem', { name: item }).click();
  };
  return p;
}
