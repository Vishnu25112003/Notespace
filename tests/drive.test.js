import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createDrive } from '../src/drive.js';

// A stand-in for Google Drive: files by ID, and the one token it accepts
let files, valid, issued, calls;
const google = {
  getToken: async () => ({ token: issued }),
  forgetToken: async ({ token }) => { assert.equal(token, issued); issued = 'new'; },
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  files = new Map(); valid = 'good'; issued = 'good'; calls = [];
  globalThis.fetch = async (url, { method = 'GET', headers, body } = {}) => {
    url = new URL(url);
    calls.push(`${method} ${url.pathname}`);
    if (headers.Authorization !== `Bearer ${valid}`) return json({}, 401);
    if (url.pathname.endsWith('/about')) return json({ user: { displayName: 'Ravi', emailAddress: 'ravi@example.com' } });
    if (method === 'GET' && url.pathname.endsWith('/files')) {
      assert.equal(url.searchParams.get('spaces'), 'appDataFolder');
      const name = url.searchParams.get('q').match(/^name = '(.*)'$/)[1].replace(/\\(.)/g, '$1');
      return json({ files: [...files].filter(([, f]) => f.name === name).map(([id]) => ({ id })) });
    }
    const id = url.pathname.split('/').pop();
    if (method === 'GET') return new Response(files.get(id).text);
    const parts = [...body.values()];
    const meta = JSON.parse(await parts[0].text());
    if (method === 'POST') assert.deepEqual(meta.parents, ['appDataFolder']);
    files.set(method === 'POST' ? `id${files.size}` : id, { ...files.get(id), ...meta, text: await parts[1].text() });
    return json({ id });
  };
});

test('a saved note comes back, and saving again replaces it', async () => {
  const drive = createDrive(google);
  assert.equal(await drive.read("Ravi's \\ note"), null);
  await drive.save("Ravi's \\ note", { text: 'வணக்கம் 1' });
  await drive.save("Ravi's \\ note", { text: 'வணக்கம் 2' });
  assert.equal(files.size, 1);
  assert.deepEqual(await drive.read("Ravi's \\ note"), { text: 'வணக்கம் 2' });
});

test('shows which account is used', async () => {
  assert.deepEqual(await createDrive(google).account(), { name: 'Ravi', email: 'ravi@example.com' });
});

test('an expired token is replaced once', async () => {
  valid = 'new';
  assert.equal(await createDrive(google).read('x'), null);
  assert.equal(calls.length, 2);
});

test('a token that is refused twice asks for a new sign-in, without going on for ever', async () => {
  valid = 'never';
  await assert.rejects(createDrive(google).read('x'), { code: 'SIGN_IN' });
  assert.equal(calls.length, 2);
});

test('no internet, full storage and other errors can be told apart', async () => {
  const drive = createDrive(google);
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(drive.read('x'), { code: 'OFFLINE' });
  globalThis.fetch = async () => json({ error: { message: 'Full', errors: [{ reason: 'storageQuotaExceeded' }] } }, 403);
  await assert.rejects(drive.save('x', {}), { code: 'FULL' });
  globalThis.fetch = async () => new Response('oops', { status: 500 });
  await assert.rejects(drive.read('x'), { code: 'DRIVE', message: 'Google Drive answered 500' });
});
