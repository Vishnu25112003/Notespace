// Phones of one person, with a stand-in for Google Drive between them
import { after, before, beforeEach, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { PNG, phone, start, stop, until } from './app.js';
import { FakeDrive } from './fakeDrive.js';

const ME = 'ravi@example.com';
let drive, phones;
before(() => start(request => drive.handle(request)));
after(stop);
beforeEach(() => { drive = new FakeDrive(); phones = []; });
afterEach(async () => { for (const p of phones) { await p.context.close(); assert.deepEqual(p.errors, []); } });

const newPhone = async () => { const p = await phone({ online: true }); phones.push(p); await p.signInAs(ME); await synced(p); return p; };
const offline = (p, off = true) => p.page.evaluate(o => (o ? localStorage.setItem('test_offline', '1') : localStorage.removeItem('test_offline')), off);
const state = p => p.stored('sync');
// Goes home and syncs until nothing is waiting
async function synced(p) {
  await p.page.goto(p.home);
  await p.page.getByText(/^(SYNC NOW|SYNCING…)$/).waitFor();
  const before = Date.now();
  await p.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await until(async () => (await p.stored('meta')).some(v => v >= before) && !(await state(p)).some(r => r.dirty && !r.conflict), 'Not synced');
}
const texts = async p => (await p.stored('notes')).map(n => `${n.title}: ${n.searchText}`).sort();
const open = async (p, title) => { await p.page.goto(`${p.home}/simple`); await p.page.getByText(title, { exact: true }).click(); await p.page.locator('.tiptap').waitFor(); };
const edit = async (p, title, text) => { await open(p, title); await p.type(text); await until(async () => (await p.stored('notes')).some(n => n.searchText.includes(text)), 'Not stored'); };
// Both have a note with two paragraphs
async function twoPhones() {
  const a = await newPhone();
  await a.newNote('Plan', 'first');
  await a.page.keyboard.press('Enter'); await a.page.keyboard.insertText('second');
  await until(async () => (await a.stored('notes'))[0].searchText === 'first second', 'Not stored');
  await synced(a);
  const b = await newPhone();
  assert.deepEqual(await texts(b), ['Plan: first second']);
  return [a, b];
}

test('a new phone gets everything: notes, pages in sections, a picture and a drawing', async () => {
  const a = await newPhone();
  await a.newNote('With picture', 'some text');
  await a.page.locator('input[type=file]').first().setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
  await a.page.locator('.image-block-wrapper').waitFor();
  await a.button('Draw').click();
  await a.page.locator('.excalidraw canvas.interactive').waitFor({ timeout: 20_000 });
  await a.page.locator('.excalidraw [data-testid="toolbar-freedraw"]').first().click({ force: true });
  await a.page.mouse.move(150, 400); await a.page.mouse.down(); await a.page.mouse.move(220, 450, { steps: 5 }); await a.page.mouse.up();
  await a.button('SAVE & CLOSE').click();
  await until(async () => JSON.stringify(await a.stored('notes')).match(/image:/g)?.length === 2, 'The note does not hold both');
  await a.page.goto(`${a.home}/sections`);
  await a.button('NEW SECTION').first().click();
  await a.page.locator('input').last().fill('Book');
  await a.page.keyboard.press('Enter');
  await a.page.getByRole('button', { name: 'NEW PAGE' }).first().click();
  await a.page.getByPlaceholder('Page title').fill('Chapter');
  await until(async () => (await a.stored('pages'))[0]?.title === 'Chapter', 'No page');
  await synced(a);
  assert.equal(drive.names('image:').length, 2);

  const b = await newPhone();
  assert.deepEqual([(await b.stored('sections'))[0].title, (await b.stored('pages'))[0].title], ['Book', 'Chapter']);
  assert.equal((await b.stored('drawings'))[0].sceneData.elements.length, 1);
  await offline(b);
  await open(b, 'With picture');
  for (const img of ['.image-block-wrapper img', '.drawing-block-wrapper img']) await until(() => b.page.locator(img).evaluate(i => i.complete && i.naturalWidth > 0), `${img} does not show`);
});

test('different paragraphs changed on two phones are merged by themselves', async () => {
  const [a, b] = await twoPhones();
  await offline(a); await offline(b);
  await edit(a, 'Plan', ' from A');
  await open(b, 'Plan');
  await b.page.locator('.tiptap p').first().click(); await b.page.keyboard.press('Home'); await b.page.keyboard.insertText('B says ');
  await until(async () => (await b.stored('notes'))[0].searchText.startsWith('B says'), 'Not stored');
  await offline(a, false); await offline(b, false);
  await synced(a); await synced(b); await synced(a);
  for (const p of [a, b]) assert.deepEqual(await texts(p), ['Plan: B says first second from A']);
  assert.equal(drive.names('notes.').length, 1);
});

test('an open note shows what another phone wrote, and typing on keeps both', async () => {
  const [a, b] = await twoPhones();
  await open(b, 'Plan');
  await edit(a, 'Plan', ' more');
  await synced(a);
  await b.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await b.page.locator('.tiptap', { hasText: 'second more' }).waitFor();
  await b.type(' and B');
  await until(async () => (await b.stored('notes'))[0].searchText === 'first second more and B', 'Not both');
});

test('the same words changed on two phones: the person chooses, part by part, and both phones end up the same', async () => {
  const [a, b] = await twoPhones();
  await offline(a); await offline(b);
  await edit(a, 'Plan', ' AAA'); await edit(b, 'Plan', ' BBB');
  await offline(a, false); await offline(b, false);
  await synced(a); await synced(b);
  await b.page.getByText('1 CHANGED IN TWO PLACES').waitFor();
  assert.deepEqual(await texts(b), ['Plan: first second BBB']); // still there to work with
  await b.button('CHOOSE').click();
  await b.page.getByRole('button', { name: /Plan/ }).click();
  await b.page.getByText('1 STILL TO CHOOSE').waitFor();
  await b.page.getByRole('button', { name: /OTHER PHONE/ }).click();
  await b.button('PREVIEW').click();
  await b.page.locator('.tiptap', { hasText: 'second AAA' }).waitFor();
  await b.button('SAVE').click();
  await b.page.waitForURL(/simple\//);
  await synced(b); await synced(a);
  for (const p of [a, b]) assert.deepEqual(await texts(p), ['Plan: first second AAA']);
});

for (const [name, expected] of [['KEEP MINE', ['Plan: first second BBB']], ['KEEP THE OTHER', ['Plan: first second AAA']], ['KEEP BOTH', ['Plan (copy): first second BBB', 'Plan: first second AAA']]]) {
  test(`${name.toLowerCase()} does what it says, on both phones`, async () => {
    const [a, b] = await twoPhones();
    await offline(a); await offline(b);
    await edit(a, 'Plan', ' AAA'); await edit(b, 'Plan', ' BBB');
    await offline(a, false); await offline(b, false);
    await synced(a); await synced(b);
    await b.page.goto(`${b.home}/conflicts/${(await b.stored('notes'))[0]._id}`);
    await b.button(name).click();
    await until(async () => !(await state(b)).some(r => r.conflict), 'Not chosen');
    await synced(b); await synced(a);
    for (const p of [a, b]) assert.deepEqual(await texts(p), expected);
  });
}

test('both phones send in the same moment: neither version is lost', async () => {
  const [a, b] = await twoPhones();
  await offline(a); await offline(b);
  await edit(a, 'Plan', ' AAA'); await edit(b, 'Plan', ' BBB');
  let arrived = 0, open_;
  const both = new Promise(r => { open_ = r; });
  drive.before = async r => { if (r.url.includes('/upload/') && arrived < 2) { if (++arrived === 2) open_(); await both; } };
  await a.page.goto(a.home); await b.page.goto(b.home);
  await offline(a, false); await offline(b, false);
  await Promise.all([a, b].map(p => p.page.evaluate(() => window.dispatchEvent(new Event('online')))));
  await until(() => drive.json('notes.').length === 2, 'They did not meet');
  const inDrive = JSON.stringify(drive.json('notes.'));
  assert.ok(inDrive.includes('AAA') && inDrive.includes('BBB'));
  await synced(a);
  await a.page.getByText('1 CHANGED IN TWO PLACES').waitFor();
});

test('a deletion reaches the other phone; one that was changed there meanwhile is kept, with its section', async () => {
  const a = await newPhone();
  await a.newNote('Goes', 'x'); await a.newNote('Stays', 'y');
  await a.page.goto(`${a.home}/sections`);
  await a.button('NEW SECTION').first().click();
  await a.page.locator('input').last().fill('Book');
  await a.page.keyboard.press('Enter');
  await a.page.getByRole('button', { name: 'NEW PAGE' }).first().click();
  await a.page.getByPlaceholder('Page title').fill('Chapter');
  await until(async () => (await a.stored('pages'))[0]?.title === 'Chapter', 'No page');
  await synced(a);
  const b = await newPhone();
  await offline(b);
  await edit(b, 'Stays', ' changed');
  const [{ _id, sectionId }] = await b.stored('pages');
  await b.page.goto(`${b.home}/sections/${sectionId}/pages/${_id}`);
  await b.type('written on B');
  await until(async () => (await b.stored('pages'))[0].searchText === 'written on B', 'Not stored');

  for (const title of ['Goes', 'Stays']) { await a.page.goto(`${a.home}/simple`); await a.menu(title, 'Delete'); await a.button('CONFIRM').click(); await until(async () => !(await texts(a)).some(t => t.startsWith(title)), 'Not deleted'); }
  await a.page.goto(`${a.home}/sections`);
  await a.menu('Book', 'Delete'); await a.button('CONFIRM').click();
  await until(async () => !(await a.stored('pages')).length, 'The section was not deleted');
  await synced(a);
  assert.ok(!JSON.stringify(drive.json('notes.')).includes('"y"'), 'The text of a deleted note is still in Drive');
  await offline(b, false);
  await synced(b); await synced(a);
  for (const p of [a, b]) {
    assert.deepEqual(await texts(p), ['Stays: y changed']);
    assert.deepEqual([(await p.stored('sections')).map(s => s.title), (await p.stored('pages')).map(x => x.searchText)], [['Book'], ['written on B']]);
  }
});

test('deleted on a phone without internet, changed on the other one meanwhile: the change is kept', async () => {
  const [a, b] = await twoPhones();
  await offline(a);
  await a.page.goto(`${a.home}/simple`);
  await a.menu('Plan', 'Delete'); await a.button('CONFIRM').click();
  await until(async () => !(await a.stored('notes')).length, 'Not deleted');
  await edit(b, 'Plan', ' changed');
  await synced(b); // the change is in Drive before the deletion
  await offline(a, false);
  await synced(a); await synced(b);
  for (const p of [a, b]) assert.deepEqual(await texts(p), ['Plan: first second changed']);
});

test('the answer to an upload is lost: no second copy, nothing to choose', async () => {
  const a = await newPhone();
  let cuts = 0;
  drive.after = r => (r.url.includes('/upload/') && cuts++ < 2 ? 'cut' : undefined);
  await a.newNote('Once', 'text');
  await synced(a);
  assert.ok(cuts >= 3, 'It did not try again');
  const b = await newPhone();
  assert.deepEqual(await texts(b), ['Once: text']);
  assert.ok(!(await state(b)).some(r => r.conflict));
  // The browser may have sent the same file again by itself; the next change clears that up too
  await edit(a, 'Once', ' more');
  await synced(a); await synced(b);
  assert.equal(drive.names('notes.').length, 1);
  assert.deepEqual(await texts(b), ['Once: text more']);
});

test('Google storage is full: the notes stay, the person is told, and it goes on by itself later', async () => {
  const a = await newPhone();
  drive.before = r => (r.url.includes('/upload/') ? { status: 403, reason: 'storageQuotaExceeded' } : undefined);
  await a.newNote('Safe', 'text');
  await a.page.goto(a.home);
  await a.page.getByText(/Google storage is full/).waitFor();
  await a.button('Sign out').click();
  await a.page.getByText(/1 change is only on this phone/).waitFor();
  drive.before = () => {};
  await synced(a);
  assert.equal(drive.names('notes.').length, 1);
  await a.button('Sign out').click(); // nothing to warn about any more
  await a.button('Continue with Google').waitFor();
});

test('the app’s data was deleted in Google Drive: the phone sends it again', async () => {
  const a = await newPhone();
  await a.newNote('Again', 'text');
  await synced(a);
  drive.files.clear();
  await synced(a);
  assert.deepEqual(await texts(await newPhone()), ['Again: text']);
});

test('Google is signed in as someone else: nothing is sent or fetched', async () => {
  const a = await newPhone();
  drive.email = 'priya@example.com';
  await a.newNote('Private', 'text');
  await a.page.goto(a.home);
  await a.page.getByText(/different account/).waitFor();
  assert.equal(drive.names('notes.').length, 0);
  await a.button('SIGN IN').waitFor();
});

test('notes from the version before syncing are kept and sent', async () => {
  const p = await phone({ online: true });
  phones.push(p);
  const page = await p.newPage();
  await page.goto(p.home);
  await page.evaluate(() => new Promise(resolve => {
    const req = indexedDB.open('notespace:ravi@example.com', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const kind of ['notes', 'sections', 'pages', 'drawings']) db.createObjectStore(kind, { keyPath: '_id' });
      req.transaction.objectStore('pages').createIndex('sectionId', 'sectionId');
      req.transaction.objectStore('drawings').createIndex('pageId', 'pageId');
      db.createObjectStore('outbox', { keyPath: 'seq', autoIncrement: true });
      db.createObjectStore('meta');
      db.createObjectStore('images', { keyPath: 'key' });
      req.transaction.objectStore('notes').add({ _id: 'abc123', title: 'Old', content: {}, searchText: '', createdAt: '2026-12-29T00:00:00.000Z', updatedAt: '2026-12-29T00:00:00.000Z' });
    };
    req.onsuccess = () => { req.result.close(); resolve(); };
  }));
  await p.signInAs(ME);
  await synced(p);
  assert.deepEqual(await texts(p), ['Old: ']);
  assert.equal(drive.names('notes.abc123.').length, 1);
});
