import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createDrive } from '../src/drive.js';
import { FakeDrive } from './fakeDrive.js';

let fake, valid, issued, calls;
const google = {
  getToken: async () => ({ token: issued }),
  forgetToken: async ({ token }) => { assert.equal(token, issued); issued = 'new'; },
};
const json = body => new Blob([JSON.stringify(body)], { type: 'application/json' });

beforeEach(() => {
  fake = new FakeDrive(); valid = 'good'; issued = 'good'; calls = [];
  globalThis.fetch = async (url, options) => {
    const request = new Request(url, options);
    calls.push(`${request.method} ${new URL(url).pathname}`);
    if (request.headers.get('authorization') !== `Bearer ${valid}`) return new Response('{}', { status: 401 });
    const answer = await fake.handle({ method: request.method, url, type: request.headers.get('content-type'), body: Buffer.from(await request.arrayBuffer()) });
    return new Response(answer.status === 204 ? null : answer.body, answer);
  };
});

test('files are listed, read and removed', async () => {
  const drive = createDrive(google);
  await drive.add('notes.1.a', json({ text: 'வணக்கம்' }));
  const [file] = await drive.list();
  assert.equal(file.name, 'notes.1.a');
  assert.deepEqual(await drive.read(file.id), { text: 'வணக்கம்' });
  await drive.remove(file.id);
  assert.deepEqual(await drive.list(), []);
  await drive.remove(file.id); // already gone is fine
  await assert.rejects(drive.read(file.id), { code: 'GONE' });
});

test('a large picture goes in two steps and comes back the same', async () => {
  const drive = createDrive(google);
  const bytes = Buffer.alloc(6 * 1024 * 1024, 'notespace');
  await drive.add('image:1', new Blob([bytes], { type: 'image/gif' }));
  assert.equal(calls.filter(c => c.includes('/upload/')).length, 2);
  const back = await drive.read((await drive.list())[0].id, 'arrayBuffer');
  assert.ok(bytes.equals(Buffer.from(back)));
});

test('a list of several pages is followed to its end', async () => {
  globalThis.fetch = async url => {
    const at = new URL(url).searchParams.get('pageToken');
    return Response.json(at ? { files: [{ id: 2 }] } : { files: [{ id: 1 }], nextPageToken: 'more' });
  };
  assert.deepEqual(await createDrive(google).list(), [{ id: 1 }, { id: 2 }]);
});

test('shows which account is used', async () => {
  assert.deepEqual(await createDrive(google).account(), { name: 'Ravi', email: 'ravi@example.com' });
});

test('an expired token is replaced once', async () => {
  valid = 'new';
  assert.deepEqual(await createDrive(google).list(), []);
  assert.equal(calls.length, 2);
});

test('a token that is refused twice asks for a new sign-in, without going on for ever', async () => {
  valid = 'never';
  await assert.rejects(createDrive(google).list(), { code: 'SIGN_IN' });
  assert.equal(calls.length, 2);
});

test('no internet, full storage and other errors can be told apart', async () => {
  const drive = createDrive(google);
  fake.before = () => ({ status: 403, reason: 'storageQuotaExceeded' });
  await assert.rejects(drive.add('x', json({})), { code: 'FULL' });
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(drive.list(), { code: 'OFFLINE' });
  globalThis.fetch = async () => new Response('{"files": [', { status: 200 });
  await assert.rejects(drive.list(), { code: 'OFFLINE' }); // broke off in the middle
  globalThis.fetch = async () => new Response('oops', { status: 500 });
  await assert.rejects(drive.list(), { code: 'DRIVE', message: 'Google Drive answered 500' });
});
