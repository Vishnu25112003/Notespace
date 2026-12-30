// Keeps this phone and the user's Google Drive the same.
//
// In Drive every version of a note is a file of its own, `<kind>.<id>.<version>`, and is never written to again. A new
// version names the ones it replaces, which are removed only after it has arrived. So whatever two phones do at the same
// moment, both versions are there, and store.receive() brings them together. A deletion is a version too: a file that
// is missing never means that something was deleted. Pictures are files named `image:<id>` and never change.
import { useSyncExternalStore } from 'react';
import { drive, explain, signIn } from './google.js';
import * as store from './store.js';

const EVERY = 30_000; // how often to look for changes made elsewhere while the app is on the screen
const PAUSE = 4000; // after the last change made here, so typing is not sent letter by letter
const RETRY = [5000, 15_000, 30_000, 60_000];
const AT_ONCE = 6;
const VERSION = /^(notes|sections|pages|drawings|vault|vaultkeys|tasks)\.([0-9a-f]+)\.([0-9a-f]+)$/;

let account = null;
let checked = false; // Google confirmed that its sign-in belongs to `account`
let running = null;
let again = false;
let timer;
let failures = 0;
const START = { waiting: 0, conflicts: 0, notice: null, last: null, syncing: false, problem: null }; // problem: null or { code, text }
let state = START;
const listeners = new Set();
const set = next => { state = { ...state, ...next }; listeners.forEach(l => l()); };
export const useSyncState = () => useSyncExternalStore(l => { listeners.add(l); return () => listeners.delete(l); }, () => state);

const recount = async () => { const owner = account; const n = await store.counts().catch(() => null); if (n && owner === account) set(n); };
export const announce = ids => { if (ids.length) window.dispatchEvent(new CustomEvent('notes:changed', { detail: new Set(ids) })); };
const later = ms => { clearTimeout(timer); timer = setTimeout(() => (document.hidden ? later(EVERY) : sync()), ms); };

export async function startSync(email) {
  account = email;
  checked = false;
  failures = 0;
  set(START);
  await recount();
  const last = await store.getMeta('last').catch(() => null);
  if (account !== email) return;
  set({ last: last || null });
  sync();
}

export function stopSync() {
  account = null;
  clearTimeout(timer);
  set(START);
}

// Something changed on this phone
export async function changedHere() {
  await recount();
  if (!account) return;
  if (running) again = true; else if (!failures) later(PAUSE);
}

export const clearNotice = () => set({ notice: null });

// Google wants to be asked again, on its own screen
export async function signInAgain() {
  try { await signIn(); } catch (e) { set({ problem: { code: e.code, text: explain(e) } }); return; }
  checked = false;
  sync();
}

async function pool(items, work) {
  const queue = [...items];
  const all = await Promise.allSettled(Array.from({ length: AT_ONCE }, async () => {
    try { while (queue.length) await work(queue.shift()); } catch (e) { queue.length = 0; throw e; }
  }));
  const failed = all.find(r => r.status === 'rejected');
  if (failed) throw failed.reason;
}

const STOPPED = new Error('Stopped');

async function run(owner) {
  // After every wait: the person may have signed out, and these notes belong to the account the sync started with
  const google = async request => {
    if (account !== owner) throw STOPPED;
    const answer = await request();
    if (account !== owner) throw STOPPED;
    return answer;
  };

  if (!checked) {
    const { email } = await google(() => drive.account());
    if (email !== owner) throw Object.assign(new Error(`Google is signed in as ${email}`), { code: 'OTHER' });
    checked = true;
  }

  // What is there
  const versions = new Map(); // id of a note -> its files
  const images = new Map(); // name -> file
  for (const { id: file, name } of await google(() => drive.list())) {
    const [, kind, id, rev] = name.match(VERSION) || [];
    if (rev) versions.set(id, [...(versions.get(id) || []), { file, kind, id, rev }]);
    else if (name.startsWith('image:')) images.set(name, file);
  }

  // Fetch what this phone does not know
  let problem = null; // of one file, which must not hold up the others
  const oneFile = e => { if (e.code === 'GONE') again = true; else if (e.code === 'DRIVE') problem = e; else throw e; };
  const fetchImage = async key => { if (images.has(key) && !store.hasImage(key)) await store.keepImage(key, await google(() => drive.read(images.get(key), 'blob'))); };
  const known = await store.records();
  const news = [...versions.values()].map(files => files.filter(({ id, rev }) => {
    const rec = known.get(id);
    return !rec || (rec.rev !== rev && !rec.ancestors.includes(rev) && rec.conflict?.rev !== rev);
  })).filter(files => files.length);
  let changed = [];
  await pool(news, async files => {
    for (const { file, kind, id, rev } of files) {
      try {
        const content = await google(() => drive.read(file));
        for (const key of store.imagesIn(content.doc)) await fetchImage(key).catch(oneFile);
        const result = await store.receive(kind, id, rev, content, new Set(versions.get(id).map(v => v.rev)));
        if (result.changed) changed.push(id);
        if (result.kept) set({ notice: `${result.kept} was changed on another phone, so it was not deleted` });
      } catch (e) { oneFile(e); }
    }
    if (changed.length >= 25) { announce(changed); changed = []; }
  });
  if (news.length) changed.push(...await store.adoptOrphans());
  announce(changed);
  if (news.length) await recount();

  // Send what Drive does not have
  await store.resend([...known.values()].filter(r => r.rev && !versions.has(r.id)).map(r => r.id));
  const replaced = [];
  const sending = new Map(); // a note and its drawing share a picture: it goes once
  const sendImage = async key => {
    const blob = !images.has(key) && await store.getImage(key);
    if (blob) { await google(() => drive.add(key, blob)); images.set(key, true); }
  };
  await pool([...(await store.records()).values()].filter(r => r.dirty), async ({ id }) => {
    const next = await store.prepare(id);
    if (!next) return;
    try {
      for (const key of store.imagesIn(next.file.doc)) {
        if (!sending.has(key)) sending.set(key, sendImage(key));
        await sending.get(key);
      }
      const name = `${next.kind}.${id}.${next.rev}`;
      await google(() => drive.add(name, new Blob([JSON.stringify(next.file)], { type: 'application/json' })));
      await store.sent(next);
      await recount();
      versions.set(id, [...(versions.get(id) || []), { rev: next.rev }]);
    } catch (e) { oneFile(e); }
  });

  // Remove versions whose replacement is in Drive
  for (const { id, rev, ancestors, dirty } of (await store.records()).values()) {
    const files = versions.get(id) || [];
    if (!dirty && files.some(v => v.rev === rev)) replaced.push(...files.filter(v => v.file && ancestors.includes(v.rev)));
  }
  await pool(replaced, ({ file }) => google(() => drive.remove(file)).catch(oneFile));

  // Pictures that were not there yet when their note arrived
  await pool([...images].filter(([, file]) => file !== true).map(([key]) => key), key => fetchImage(key).catch(oneFile));
  if (problem) throw problem;
}

// A whole sync that starts now, also when one was already running. Returns what is in the way, or null.
export async function syncFresh() {
  await running;
  await sync();
  return state.problem;
}

export function sync() {
  if (!account) return Promise.resolve();
  if (running) { again = true; return running; }
  const owner = account;
  clearTimeout(timer);
  again = false;
  set({ syncing: true });
  running = (async () => {
    try {
      await run(owner);
      failures = 0;
      const last = Date.now();
      if (account === owner) { await store.setMeta('last', last); set({ last, problem: null }); }
    } catch (e) {
      if (account !== owner) return;
      failures++;
      if (!e.code) console.error('Sync failed:', e);
      set({ problem: e.code ? { code: e.code, text: explain(e) } : { code: 'PHONE', text: 'Something went wrong on this phone' } });
    } finally {
      running = null;
      if (account === owner) {
        await recount();
        set({ syncing: false });
        later(failures ? RETRY[Math.min(failures, RETRY.length) - 1] : again ? PAUSE : EVERY);
      } else if (account) sync(); // someone else signed in meanwhile
    }
  })();
  return running;
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => sync());
  window.addEventListener('offline', () => { if (account) set({ problem: { code: 'OFFLINE' } }); });
  // Leaving the app sends what is waiting, coming back looks for changes
  document.addEventListener('visibilitychange', () => { if (!document.hidden || state.waiting) sync(); });
}
