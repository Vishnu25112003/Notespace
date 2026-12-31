// One phone without internet
import { after, before, beforeEach, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { PNG, phone, start, stop, until } from './app.js';

let p, page, home;
before(() => start());
after(stop);
beforeEach(async () => { p = await phone(); home = p.home; await signInAs('ravi@example.com'); });
afterEach(async () => { await p.context.close(); assert.deepEqual(p.errors, []); });

const signInAs = async account => { await p.signInAs(account); page = p.page; };
const button = name => p.button(name);
const stored = kind => p.stored(kind);
const type = text => p.type(text);
const format = name => p.format(name);
const newNote = (...a) => p.newNote(...a);
const menu = (...a) => p.menu(...a);
const openList = async () => { if (!await page.locator('[draggable]').count()) await button('Show sidebar').click(); };
const pageNames = async () => (await page.locator('[draggable]').allInnerTexts()).map(t => t.trim());

test('without an account only the sign-in shows', async () => {
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${home}/simple`);
  await button('Continue with Google').waitFor();
  assert.equal(await button('NEW NOTE').count(), 0);
});

test('a new version is offered once in a popup, and after that in the settings', async () => {
  const popup = page.getByRole('dialog', { name: 'New update available' });
  const offered = async version => { await page.evaluate(v => localStorage.setItem('test_update', v), version); await page.reload(); await button('Settings').waitFor(); };
  await button('Settings').click();
  assert.equal(await page.getByText('New update available').count(), 0);
  await offered(5);
  await popup.waitFor();
  await button('CANCEL').click();
  await offered(5);
  await page.waitForTimeout(300);
  assert.equal(await popup.count(), 0);
  await button('Settings').click();
  await button('Update').click();
  assert.equal(await page.evaluate(() => window.testUpdating), true);
  await offered(6); // the next version asks again
  await button('UPDATE').click();
  assert.equal(await page.evaluate(() => window.testUpdating), true);
  assert.equal(await popup.count(), 0);
});

test('a note survives leaving at once and a restart, and opening it keeps its date', async () => {
  await newNote('Shopping');
  await type('milk and bread');
  await button('NOTES').click();
  await page.getByText('Shopping').waitFor();
  await until(async () => (await stored('notes'))[0].searchText === 'milk and bread', 'The last words were lost');
  await page.close();
  page = await p.newPage();
  await page.goto(`${home}/simple`);
  const { updatedAt } = (await stored('notes'))[0];
  await page.getByText('Shopping').click();
  await page.locator('.tiptap', { hasText: 'milk and bread' }).click();
  await page.waitForTimeout(1200); // longer than the wait before an autosave
  assert.equal((await stored('notes'))[0].updatedAt, updatedAt);
});

test('typing a title replaces the one a new note or page starts with', async () => {
  await page.goto(`${home}/simple`);
  await button('NEW NOTE').click();
  await page.getByPlaceholder('Title').click();
  await page.keyboard.insertText('Mine');
  await until(async () => (await stored('notes'))[0]?.title === 'Mine', 'The note has another title');
  await page.goto(`${home}/sections`);
  await button('NEW SECTION').first().click();
  await page.locator('input').last().fill('Book');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'NEW PAGE' }).first().click();
  await page.getByPlaceholder('Page title').click();
  await page.keyboard.insertText('Chapter');
  await until(async () => (await stored('pages'))[0]?.title === 'Chapter', 'The page has another title');
});

test('renaming keeps the text; deleting asks first', async () => {
  await newNote('Old name', 'the text');
  await page.goto(`${home}/simple`);
  await menu('Old name', 'Rename');
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText('New name');
  await page.keyboard.press('Enter');
  await until(async () => (await stored('notes'))[0].title === 'New name', 'Not renamed');
  assert.equal((await stored('notes'))[0].searchText, 'the text');
  await menu('New name', 'Delete');
  assert.equal((await stored('notes')).length, 1);
  await button('CONFIRM').click();
  await until(async () => !(await stored('notes')).length, 'Not deleted');
});

test('a section with sub-pages: order, breadcrumbs, and deleting everything below a page', async () => {
  await page.goto(`${home}/sections`);
  await button('NEW SECTION').first().click();
  await page.locator('input').last().fill('Book');
  await page.keyboard.press('Enter');
  await page.waitForURL(/sections\/[a-f0-9]{24}/);
  const add = async (title, open) => {
    await openList();
    await open();
    await page.getByPlaceholder('Untitled', { exact: true }).fill(title);
    await button('CREATE').click();
    await until(async () => await page.getByPlaceholder('Page title').inputValue({ timeout: 500 }).catch(() => '') === title, `${title} did not open`);
  };
  const top = () => page.getByRole('button', { name: 'NEW PAGE' }).first().click();
  await add('One', top);
  await add('Two', top);
  await add('Child', () => menu('One', /sub-?page/i));
  await openList();
  await menu('Two', 'Move up');
  await until(async () => (await pageNames())[0] === 'Two', `Wrong order: ${await pageNames()}`);
  await menu('One', 'Delete');
  await button('CONFIRM').click();
  await until(async () => (await stored('pages')).map(p => p.title).join() === 'Two', 'The sub-page is still there');
});

test('search finds words in titles and texts', async () => {
  await newNote('Trip', 'pack the blue tent');
  await newNote('Other', 'nothing here');
  await page.goto(`${home}/sections`);
  await button('NEW SECTION').first().click();
  await page.locator('input').last().fill('Any');
  await page.keyboard.press('Enter');
  const box = page.getByPlaceholder('Search all notes & pages…');
  await box.fill('BLUE pack');
  await page.getByText('pack the blue tent').waitFor();
  assert.equal(await page.getByText('nothing here').count(), 0);
  await box.fill('zebra');
  await page.getByText('No results').waitFor();
  await box.fill('trip');
  await page.getByText('pack the blue tent').click();
  await page.waitForURL(/simple\/[a-f0-9]{24}/);
});

test('a picture and a drawing are kept without internet and show after a restart', async () => {
  await newNote('Pictures', 'with a picture');
  await format('B');
  await page.keyboard.insertText(' bold € தமிழ் {x}');
  await format('B');
  await page.keyboard.press('Enter');
  await format('List');
  await page.keyboard.insertText('first point');
  await p.context.setOffline(true);
  await page.locator('input[type=file]').first().setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
  await page.locator('.image-block-wrapper').waitFor();
  await p.context.setOffline(false); // the app's own files come from this test's server
  await button('Draw').click();
  await page.locator('.excalidraw canvas.interactive').waitFor({ timeout: 20_000 });
  assert.equal(await page.getByText('SOLVE').count(), 0);
  await page.locator('.excalidraw [data-testid="toolbar-freedraw"]').first().click({ force: true });
  const box = await page.locator('.excalidraw canvas.interactive').boundingBox();
  await page.mouse.move(box.x + 150, box.y + 300); await page.mouse.down(); await page.mouse.move(box.x + 220, box.y + 350, { steps: 5 }); await page.mouse.up();
  await button('SAVE & CLOSE').click();
  await page.locator('.drawing-block-wrapper img').waitFor();
  await until(async () => JSON.stringify((await stored('notes'))[0].content).match(/image:/g)?.length === 2, 'The note does not hold both');
  await page.reload();
  for (const img of ['.image-block-wrapper img', '.drawing-block-wrapper img']) {
    await page.locator(img).waitFor();
    await until(() => page.locator(img).evaluate(i => i.complete && i.naturalWidth > 0), `${img} does not show after a restart`);
  }
  assert.equal((await stored('drawings'))[0].sceneData.elements.length, 1);

  // The four exports carry the pictures
  await button('EXPORT').click();
  for (const [ext, check] of [
    ['md', t => assert.equal(t.match(/data:image\/png;base64,/g).length, 2)],
    ['doc', t => { assert.match(t, /^\{\\rtf1/); assert.equal(t.match(/\\pngblip/g).length, 2); if (process.env.KEEP_DOC) writeFileSync(process.env.KEEP_DOC, t, 'latin1'); }],
    ['txt', t => assert.match(t, /^Pictures\n\nwith a picture/)],
    ['pdf', t => { assert.match(t, /^%PDF/); assert.ok(t.length > 3000); }],
  ]) {
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), page.getByRole('button', { name: `.${ext}` }).click()]);
    assert.equal(file.suggestedFilename(), `Pictures.${ext}`);
    check(readFileSync(await file.path(), 'latin1'));
    await page.getByText(`✓ ${ext.toUpperCase()} EXPORTED`).waitFor();
  }
});

test('a file that is not a picture is refused and the note stays', async () => {
  await newNote('Refuse', 'my words');
  const [message] = await Promise.all([
    page.waitForEvent('dialog').then(async d => { const m = d.message(); await d.accept(); return m; }),
    page.locator('input[type=file]').first().setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('no picture') }),
  ]);
  assert.match(message, /can’t be opened/);
  assert.equal(await page.locator('.image-block-wrapper').count(), 0);
  assert.equal((await stored('notes'))[0].searchText, 'my words');
});

test('two accounts never see each other’s notes; signing out warns and then clears the phone', async () => {
  await newNote('Ravi only');
  await page.close();
  await signInAs('priya@example.com');
  await page.goto(`${home}/simple`);
  await button('NEW NOTE').waitFor();
  assert.equal(await page.getByText('Ravi only').count(), 0);
  await page.close();
  await signInAs('ravi@example.com');
  await button('Sign out').click();
  await page.getByText(/only on this phone/).waitFor();
  await button('CONFIRM').click();
  await button('Continue with Google').waitFor();
  const left = await page.evaluate(async () => (await indexedDB.databases()).map(d => d.name));
  assert.deepEqual(left, ['notespace:priya@example.com']);
});

test('dark and light are remembered, and nothing is wider than a small phone', async () => {
  await newNote('Narrow', 'text');
  const id = (await stored('notes'))[0]._id;
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(home);
  await page.getByTitle('Switch to light mode').click();
  for (const path of ['/', '/simple', `/simple/${id}`, '/sections']) {
    await page.goto(home + path);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
    await page.waitForTimeout(200);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} is too wide`);
  }
});

test('adding to a reopened note that starts with a picture keeps that picture', async () => {
  await newNote('Starts with a picture');
  const add = () => page.locator('input[type=file]').first().setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
  await add();
  await until(async () => JSON.stringify((await stored('notes'))[0].content).includes('image:'), 'The picture was not stored');
  await page.reload();
  await page.locator('.image-block-wrapper').waitFor();
  await add();
  await until(async () => await page.locator('.image-block-wrapper').count() === 2, 'The first picture was replaced');
  await page.locator('.image-block-wrapper img').first().click();
  await add();
  await until(async () => await page.locator('.image-block-wrapper').count() === 3, 'The tapped picture was replaced');
  await until(async () => JSON.stringify((await stored('notes'))[0].content).match(/image:/g).length === 3, 'Not all pictures were stored');
});

test('home shows Notes, Vault and To-Do; both kinds of notes are inside Notes', async () => {
  await page.goto(home);
  const top = name => page.getByRole('button', { name }).boundingBox();
  const cards = [await top(/^Notes/), await top(/^Vault/), await top(/^To-Do/)];
  assert.ok(cards[0].y < cards[1].y && cards[1].y < cards[2].y && cards.every(c => c.x === cards[0].x), 'Not one below the other');
  for (const [mode, title] of [[/^Simple Mode/, 'NEW NOTE'], [/^Section Mode/, 'NEW SECTION']]) {
    await page.goto(home);
    await page.getByRole('button', { name: /^Notes/ }).click();
    await page.getByRole('button', { name: mode }).click();
    await button(title).first().waitFor();
    await button('NOTES').click();
    await page.getByRole('heading', { name: 'Notes', exact: true }).waitFor();
  }
  await button('HOME').click();
  await page.getByRole('button', { name: /^Vault/ }).waitFor();
});
