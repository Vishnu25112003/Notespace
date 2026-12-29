// The Vault's screens, on one or two phones with a stand-in for Google Drive
import { after, before, beforeEach, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { phone, start, stop, until } from './app.js';
import { FakeDrive } from './fakeDrive.js';

const ME = 'ravi@example.com', MASTER = 'purple tractor lagoon 82', NEXT = 'seven quiet walnut bridges';
let drive, phones;
before(() => start(request => drive.handle(request)));
after(stop);
beforeEach(() => { drive = new FakeDrive(); phones = []; });
afterEach(async () => { for (const p of phones) { await p.context.close(); assert.deepEqual(p.errors, []); } });

async function newPhone() {
  const p = await phone({ online: true });
  phones.push(p);
  await p.signInAs(ME);
  await p.page.getByText(/^LAST SYNC/).waitFor();
  return p;
}
const set = (p, key, value) => p.page.evaluate(([k, v]) => (v ? localStorage.setItem(k, v) : localStorage.removeItem(k)), [key, value]);
const heading = (p, name) => p.page.getByRole('heading', { name, exact: true }).waitFor();
const toVault = async p => { await p.page.goto(p.home); await p.page.getByRole('button', { name: /Vault/ }).click(); };
const strong = async (p, first, second, password) => { await p.page.getByLabel(first, { exact: true }).fill(password); await p.page.getByLabel(second, { exact: true }).fill(password); };

// Returns the recovery key
async function setUp(p, { finger = true } = {}) {
  await toVault(p);
  await heading(p, 'Create your Vault');
  await strong(p, 'Master password', 'Type it again', MASTER);
  await p.button('Continue').click();
  await heading(p, 'Save your recovery key');
  const key = (await p.page.getByRole('group', { name: 'Recovery key' }).locator('span').allTextContents()).join('-');
  await p.page.getByLabel(/type the last 4/).fill(key.slice(-4).toLowerCase());
  await p.button('Create the Vault').click();
  await p.button(finger ? 'Use my fingerprint' : 'Not now').click();
  await p.page.getByText('Your vault is empty').waitFor();
  return key;
}
const withPassword = async (p, password = MASTER) => { await p.page.getByLabel('Master password').fill(password); await p.button('Open').click(); };
async function add(p, title, password, username = 'ravi') {
  await p.page.getByRole('link', { name: 'Items' }).click();
  await p.button('New').click();
  await p.page.getByLabel('Name', { exact: true }).fill(title);
  await p.page.getByLabel('Username or email').fill(username);
  await p.page.getByLabel('Password', { exact: true }).fill(password);
  await p.button('Save').click();
  await p.page.getByRole('heading', { name: title }).waitFor();
}
const show = async p => { await p.button('Show Password').click(); return p.page.locator('.v-frow-value.secret').first().innerText(); };
const openItem = async (p, title) => { await p.page.getByRole('link', { name: 'Items' }).click(); await p.page.getByRole('link', { name: title }).click(); await p.page.getByRole('heading', { name: title }).waitFor(); };
const sent = p => until(async () => !(await p.stored('sync')).some(r => r.dirty && !r.conflict), 'Not sent');
const sync = async p => { await p.page.evaluate(() => window.dispatchEvent(new Event('online'))); await p.page.waitForTimeout(600); await sent(p); };
const edit = async (p, title, fields) => {
  await openItem(p, title);
  await p.button('Edit').click();
  for (const [label, value] of Object.entries(fields)) await p.page.getByLabel(label, { exact: true }).fill(value);
  await p.button('Save').click();
  await p.button('Edit').waitFor();
};

test('set up, save a password, lock, open with the fingerprint; nothing readable is stored or in Drive', async () => {
  const p = await newPhone();
  const key = await setUp(p);
  assert.equal(await p.page.evaluate(() => window.testHidden), true); // no screenshots
  await add(p, 'GitHub', 's3cret-Pass!');
  assert.equal(await show(p), 's3cret-Pass!');
  await p.button('Copy Password').click();
  await until(() => p.page.evaluate(() => window.testCopied === 's3cret-Pass!'), 'Not copied');
  await sent(p);

  await p.button('Lock').click();
  await p.page.getByRole('heading', { name: 'GitHub' }).waitFor({ state: 'visible' }); // the fingerprint question came up by itself
  await set(p, 'test_finger', 'cancel');
  await p.button('Lock').click();
  await heading(p, 'Vault is locked');
  assert.equal(await p.page.evaluate(() => window.testCopied), '');
  assert.ok(!(await p.page.content()).includes('GitHub'));

  const onPhone = JSON.stringify([await p.stored('vault'), await p.stored('vaultkeys'), await p.stored('sync')]);
  const inDrive = [...drive.files.values()].map(f => f.name + f.data).join();
  for (const text of ['GitHub', 's3cret', 'ravi', MASTER, key, key.replaceAll('-', '')]) assert.ok(!onPhone.includes(text) && !inDrive.includes(text), `${text} is readable`);
  assert.equal(drive.names('vault.').length, 1);

  await p.page.getByRole('link', { name: 'Back to Notespace', exact: true }).click();
  await until(() => p.page.evaluate(() => window.testHidden === false), 'Screenshots stay blocked');
});

test('a new phone: the Vault comes with the Google account, and only the master password opens it', async () => {
  const a = await newPhone();
  await setUp(a);
  await add(a, 'Bank', 'four-words-here-1');
  await sent(a);
  const b = await newPhone();
  await toVault(b);
  await heading(b, 'Vault is locked');
  await withPassword(b, 'wrong password');
  await b.page.getByText('Wrong master password').waitFor();
  await withPassword(b);
  await openItem(b, 'Bank');
  assert.equal(await show(b), 'four-words-here-1');
  // From now on with the fingerprint, also without internet after a restart
  await set(b, 'test_offline', '1');
  await toVault(b);
  await b.page.getByRole('link', { name: 'Bank' }).waitFor();
});

test('the fingerprints on the phone changed: master password once, then the fingerprint works again', async () => {
  const p = await newPhone();
  await setUp(p);
  await set(p, 'test_finger', 'changed');
  await p.button('Lock').click();
  await p.page.getByText(/fingerprints on this phone have changed/).waitFor();
  await set(p, 'test_finger', '');
  await withPassword(p);
  await p.page.getByText('Your vault is empty').waitFor();
  await p.button('Lock').click();
  await p.page.getByText('Your vault is empty').waitFor();
});

test('forgotten master password: the recovery key opens the Vault and sets a new one', async () => {
  const p = await newPhone();
  const key = await setUp(p, { finger: false });
  await add(p, 'Mail', 'abc-DEF-123');
  await p.button('Lock').click();
  await p.button('Forgot the master password?').click();
  await p.page.getByLabel('Recovery key').fill(key);
  await p.button('Open and set a new password').click();
  await strong(p, 'New master password', 'Type it again', NEXT);
  await p.button('Change master password').click();
  await p.page.getByRole('link', { name: 'Settings' }).waitFor();
  await p.button('Lock').click();
  await withPassword(p, MASTER);
  await p.page.getByText('Wrong master password').waitFor();
  await withPassword(p, NEXT);
  await openItem(p, 'Mail');
  assert.equal(await show(p), 'abc-DEF-123');
});

test('no internet: setting up waits, because another phone may have a Vault', async () => {
  const p = await newPhone();
  await set(p, 'test_offline', '1');
  await toVault(p);
  await strong(p, 'Master password', 'Type it again', MASTER);
  await p.button('Continue').click();
  await p.page.getByText(/Connect to the internet once/).waitFor();
  assert.equal((await p.stored('vaultkeys')).length, 0);
});

test('two phones: different fields go together, the same password is for the person, and the other one stays in the history', async () => {
  const a = await newPhone();
  await setUp(a);
  await add(a, 'Shop', 'first-one');
  await sent(a);
  const b = await newPhone();
  await toVault(b); await withPassword(b); await b.page.getByRole('link', { name: 'Shop' }).waitFor();

  for (const p of [a, b]) await set(p, 'test_offline', '1');
  await edit(a, 'Shop', { 'Username or email': 'priya' });
  await edit(b, 'Shop', { Password: 'second-one' });
  for (const p of [a, b]) await set(p, 'test_offline', '');
  await sync(a); await sync(b); await sync(a);
  for (const p of [a, b]) { await openItem(p, 'Shop'); await p.page.locator('.v-frow-value', { hasText: 'priya' }).waitFor(); assert.equal(await show(p), 'second-one'); }

  for (const p of [a, b]) await set(p, 'test_offline', '1');
  await edit(a, 'Shop', { Password: 'from-a' }); await edit(b, 'Shop', { Password: 'from-b' });
  for (const p of [a, b]) await set(p, 'test_offline', '');
  await sync(a); await sync(b);
  await b.page.getByRole('dialog', { name: 'Changed on two phones' }).waitFor();
  await b.button('Keep the other version').click();
  await b.page.getByRole('dialog').waitFor({ state: 'detached' });
  await sync(b); await sync(a);
  for (const p of [a, b]) {
    await openItem(p, 'Shop');
    assert.equal(await show(p), 'from-a');
    await p.button('History').click();
    await p.page.getByRole('dialog').getByRole('button', { name: /^Show/ }).first().click();
    assert.equal(await p.page.getByRole('dialog').locator('.v-frow-value.secret').first().innerText(), 'from-b');
    await p.button('Close').click();
  }
});

test('trash and back, delete forever, favourites, categories, search', async () => {
  const p = await newPhone();
  await setUp(p);
  await add(p, 'Old shop', 'x-1'); await add(p, 'New shop', 'x-2');
  await p.button('Add to favourites').click();
  await p.button('Favourite').waitFor();
  await p.page.getByRole('link', { name: 'Items' }).click();
  assert.deepEqual(await p.page.locator('.v-row-title').allInnerTexts(), ['New shop', 'Old shop']);
  await p.page.getByRole('searchbox').fill('oldshop');
  await until(async () => (await p.page.locator('.v-row-title').allInnerTexts()).join() === 'Old shop', 'Search');
  await openItem(p, 'Old shop');
  await p.button('Delete').click(); await p.button('Move to trash').click();
  await p.page.getByRole('link', { name: /Trash/ }).click();
  await p.button('Restore').click();
  await p.page.getByText('Trash is empty').waitFor();
  await openItem(p, 'Old shop');
  await p.button('Delete').click(); await p.button('Move to trash').click();
  await p.page.getByRole('link', { name: /Trash/ }).click();
  await p.button('Delete forever').click(); await p.page.getByRole('dialog').getByRole('button', { name: 'Delete forever' }).click();
  await p.page.getByText('Trash is empty').waitFor();
  assert.equal((await p.stored('vault')).length, 1);

  await p.page.getByRole('link', { name: 'Settings' }).click();
  await p.page.locator('section', { hasText: 'Categories' }).last().getByRole('button', { name: 'New' }).click();
  await p.page.getByLabel('Name', { exact: true }).fill('Work');
  await p.button('Save').click();
  await p.page.getByRole('link', { name: 'Items' }).click();
  await p.button('Work').waitFor();
});

test('health finds weak and repeated passwords, and asks the breach list with 5 characters of a hash only', async () => {
  const p = await newPhone();
  await setUp(p);
  await add(p, 'One', 'password'); await add(p, 'Two', 'password');
  const asked = [];
  await p.context.route('https://api.pwnedpasswords.com/**', r => { asked.push(r.request().url()); return r.fulfill({ body: '1E4C9B93F3F0682250B6CF8331B7EE68FD8:1234\r\n', headers: { 'Access-Control-Allow-Origin': '*' } }); });
  await p.page.getByRole('link', { name: 'Health' }).click();
  await p.page.getByText('Same password as 1 other item').first().waitFor();
  await p.page.getByText('Very weak').first().waitFor();
  await p.button('Check now').click();
  await p.page.getByText('Seen 1,234 times').first().waitFor();
  assert.deepEqual(asked, ['https://api.pwnedpasswords.com/range/5BAA6']);
});

test('an encrypted backup restores into an emptied Vault; a CSV from a browser is imported', async () => {
  const p = await newPhone();
  await setUp(p);
  await add(p, 'Keep me', 'backup-pass');
  await p.page.getByRole('link', { name: 'Settings' }).click();
  const [download] = await Promise.all([p.page.waitForEvent('download'), p.button('Encrypted backup').click()]);
  const text = readFileSync(await download.path(), 'utf8');
  assert.ok(!text.includes('Keep me') && !text.includes(ME));

  await p.button('Delete the Vault…').click();
  await p.page.getByLabel('Type DELETE to confirm').fill('delete');
  await p.button('Delete forever').click();
  await p.page.getByRole('dialog', { name: "Confirm it's you" }).getByLabel('Master password').fill(MASTER);
  await p.button('Confirm').click();
  await heading(p, 'Create your Vault');
  await sync(p);
  assert.ok(drive.json('vault').every(f => f.deleted));

  await strong(p, 'Master password', 'Type it again', NEXT);
  await p.button('Continue').click();
  await p.page.getByLabel(/type the last 4/).fill((await p.page.getByRole('group', { name: 'Recovery key' }).locator('span').last().textContent()));
  await p.button('Create the Vault').click(); await p.button('Not now').click();
  await p.page.getByRole('link', { name: 'Settings' }).click();
  const [chooser] = await Promise.all([p.page.waitForEvent('filechooser'), p.button('Restore backup').click()]);
  await chooser.setFiles({ name: 'b.nsvault', mimeType: 'application/json', buffer: Buffer.from(text) });
  await p.page.getByLabel('Master password of the backup').fill(MASTER);
  await p.page.getByRole('dialog').getByRole('button', { name: 'Open' }).click();
  await p.button('Add to my vault').click();
  await p.page.getByText(/1 item imported/).waitFor();
  const [csv] = await Promise.all([p.page.waitForEvent('filechooser'), p.button('Import CSV').click()]);
  await csv.setFiles({ name: 'c.csv', mimeType: 'text/csv', buffer: Buffer.from('name,url,username,password\nFrom Chrome,https://a.example,me,csv-pass\n') });
  await p.button('Encrypt and import').click();
  await openItem(p, 'From Chrome');
  await openItem(p, 'Keep me');
  assert.equal(await show(p), 'backup-pass');
});

test('it locks when the app is left, when the app lock comes, and when nothing is touched', async () => {
  const p = await newPhone();
  await setUp(p, { finger: false });
  await set(p, 'test_finger', 'cancel');
  const hide = () => p.page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden; });
  await p.page.waitForTimeout(1600); // the fingerprint question of the set-up counts as staying for a moment
  await hide();
  await heading(p, 'Vault is locked');
  await withPassword(p); await p.button('Lock').waitFor();
  await p.page.evaluate(() => window.dispatchEvent(new Event('app:lock')));
  await heading(p, 'Vault is locked');
  await p.page.clock.install();
  await withPassword(p); await p.button('Lock').waitFor();
  await p.page.clock.runFor('05:01');
  await heading(p, 'Vault is locked');
});

test('signing out removes the Vault and the fingerprint from the phone', async () => {
  const p = await newPhone();
  await setUp(p);
  await sent(p);
  await p.page.goto(p.home);
  await p.button('Sign out').click();
  await p.button('Continue with Google').waitFor();
  assert.deepEqual(await p.page.evaluate(async () => [localStorage.getItem('test_sealed'), localStorage.getItem('ns_vault_finger'), (await indexedDB.databases()).length]), [null, null, 0]);
});

test('an update of the app keeps the notes that are on the phone, and the Vault works', async () => {
  const p = await phone({ online: true });
  phones.push(p);
  await p.newPage();
  await p.page.route('**/empty', r => r.fulfill({ body: '<p>', contentType: 'text/html' }));
  await p.page.goto(`${p.home}/empty`);
  await p.page.evaluate(me => new Promise((resolve, reject) => {
    localStorage.setItem('ns_account', me);
    const req = indexedDB.open(`notespace:${me}`, 2); // as the app before the Vault made it
    req.onupgradeneeded = () => {
      const db = req.result, now = new Date().toISOString();
      for (const kind of ['notes', 'sections', 'pages', 'drawings']) db.createObjectStore(kind, { keyPath: '_id' });
      req.transaction.objectStore('pages').createIndex('sectionId', 'sectionId');
      req.transaction.objectStore('drawings').createIndex('pageId', 'pageId');
      db.createObjectStore('meta');
      db.createObjectStore('images', { keyPath: 'key' });
      const sync = db.createObjectStore('sync', { keyPath: 'id' });
      sync.createIndex('dirty', 'dirty'); sync.createIndex('choose', 'choose');
      req.transaction.objectStore('notes').add({ _id: 'n1', title: 'From before', content: { type: 'doc', content: [{ type: 'paragraph' }] }, searchText: '', createdAt: now, updatedAt: now });
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => { req.result.close(); resolve(); };
  }), ME);
  await p.page.goto(p.home);
  await p.page.getByText(/^LAST SYNC/).waitFor();
  await setUp(p);
  assert.deepEqual((await p.stored('notes')).map(n => n.title), ['From before']);
});

test('nothing is wider than a small phone', async () => {
  const p = await newPhone();
  await setUp(p);
  await add(p, 'A very long name for an item that does not fit on one line', 'averyveryveryverylongpasswordwithoutanyspaceinit1234567890');
  await p.page.setViewportSize({ width: 320, height: 640 });
  for (const path of ['Items', 'Health', /Trash/, 'Settings']) {
    await p.page.getByRole('link', { name: path }).click();
    assert.ok(await p.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} is too wide`);
  }
  await openItem(p, 'A very long name');
  await show(p);
  assert.ok(await p.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'The item is too wide');
});
