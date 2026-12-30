// The To-Do screens, with a stand-in for the phone's part of the reminders. It is Wednesday 30 December 2026, 15:00.
import { after, before, beforeEach, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { phone, start, stop, until } from './app.js';
import { FakeDrive } from './fakeDrive.js';

const ME = 'ravi@example.com';
let drive, phones;
before(() => start(request => drive.handle(request)));
after(stop);
beforeEach(() => { drive = new FakeDrive(); phones = []; });
afterEach(async () => { for (const p of phones) { await p.context.close(); assert.deepEqual(p.errors, []); } });

async function newPhone(online = false) {
  const p = await phone({ online });
  phones.push(p);
  await p.context.clock.setFixedTime(new Date(2026, 11, 30, 15, 0));
  await p.signInAs(ME);
  return p;
}
async function add(p, name, { date, time = '15:30', repeat, before, details } = {}) {
  await p.page.goto(`${p.home}/tasks`);
  await p.button('NEW TASK').click();
  await p.page.getByLabel('What do you need to do?').fill(name);
  if (date) await p.page.getByLabel(/^(Date|Starts on)/).fill(date);
  await p.page.getByLabel('Time', { exact: true }).fill(time);
  if (repeat) await p.page.getByLabel('Repeat').selectOption({ label: repeat });
  if (before) await p.page.getByLabel('Remind me').selectOption({ label: before });
  if (details) await p.page.getByLabel(/^Details/).fill(details);
  await p.button('SAVE TASK').click();
  await p.page.getByRole('heading', { name: 'To-Do' }).waitFor();
  await p.page.getByText(name, { exact: true }).waitFor();
}
const times = (p, name) => p.page.evaluate(n => window.testList?.find(t => t.name === n)?.times.map(t => t[1]) || [], name);
const reminds = (p, name, first) => until(async () => (await times(p, name))[0] === first, `${name}: no reminder at ${first}`);
const group = (p, name) => p.page.locator('.t-group', { has: p.page.getByRole('heading', { name, exact: true }) });
const move = async (p, name, date, time) => {
  await p.menu(name, 'Change time');
  if (date) await p.page.getByLabel('New date').fill(date);
  await p.page.getByLabel('New time').fill(time);
  await p.button('SAVE').click();
  await p.page.getByRole('dialog').waitFor({ state: 'detached' });
};

test('a meeting at 3:30 postponed to 6:00 PM, then done and undone', async () => {
  const p = await newPhone();
  await add(p, 'Meeting', { details: 'Room 4' });
  await reminds(p, 'Meeting', '2026-12-30T15:30');
  assert.equal(await p.page.evaluate(() => window.testList[0].before), 5);
  await p.menu('Meeting', 'Change time');
  await p.page.getByLabel('New time').fill('14:00');
  await p.button('SAVE').click();
  await p.page.getByText('That time has passed').waitFor();
  await p.button('CANCEL').click();
  await move(p, 'Meeting', null, '18:00');
  await reminds(p, 'Meeting', '2026-12-30T18:00');
  assert.deepEqual(await times(p, 'Meeting'), ['2026-12-30T18:00']);
  assert.match(await group(p, 'Today').innerText(), /3:30 PM\s+6:00 PM/);
  await p.page.getByLabel('Done: Meeting').click();
  await until(async () => !(await times(p, 'Meeting')).length, 'Still reminds');
  await p.button('UNDO').click();
  await reminds(p, 'Meeting', '2026-12-30T18:00');
});

test('days, months and years ahead, and repeats like the first Monday', async () => {
  const p = await newPhone();
  await add(p, 'Exercise', { time: '07:00', repeat: 'Every day' });
  await add(p, 'Rent', { date: '2027-01-15', repeat: 'Every month on day 15' });
  await add(p, 'Yearly work', { date: '2027-02-01', repeat: 'Every year on the first Monday of February' });
  await add(p, 'Passport', { date: '2036-12-30' });
  for (const [g, name] of [['Tomorrow', 'Exercise'], ['Within a month', 'Rent'], ['Within a year', 'Yearly work'], ['Later', 'Passport']]) {
    assert.match(await group(p, g).innerText(), new RegExp(name));
  }
  await reminds(p, 'Exercise', '2026-12-31T07:00'); // 7:00 today has passed: not overdue at once
  await reminds(p, 'Passport', '2036-12-30T15:30');
  assert.deepEqual((await times(p, 'Rent')).slice(0, 2), ['2027-01-15T15:30', '2027-02-15T15:30']);
  await p.context.clock.setFixedTime(new Date(2028, 0, 1, 9, 0));
  await p.page.goto(`${p.home}/tasks`);
  await reminds(p, 'Yearly work', '2027-02-01T15:30'); // never done: still overdue
  assert.equal((await times(p, 'Yearly work'))[1], '2028-02-07T15:30');
});

test('a routine on chosen weekdays: postponed once, then every time', async () => {
  const p = await newPhone();
  await p.page.goto(`${p.home}/tasks`);
  await p.button('NEW TASK').click();
  await p.page.getByLabel('What do you need to do?').fill('Class');
  await p.page.getByLabel('Time', { exact: true }).fill('16:00');
  await p.page.getByLabel('Repeat').selectOption({ label: 'Every week' });
  await p.button('Wednesday').click();
  await p.button('SAVE TASK').click();
  await p.page.getByText('Choose at least one day').waitFor();
  await p.button('Wednesday').click();
  await p.button('Friday').click();
  await p.button('SAVE TASK').click();
  await reminds(p, 'Class', '2026-12-30T16:00');
  await move(p, 'Class', null, '17:00');
  await reminds(p, 'Class', '2026-12-30T17:00');
  assert.equal((await times(p, 'Class'))[1], '2027-01-01T16:00');
  await p.menu('Class', 'Change time');
  await p.page.getByLabel('Every time from now on').check();
  await p.page.getByLabel('New time').fill('18:00');
  await p.button('SAVE').click();
  await reminds(p, 'Class', '2026-12-30T18:00');
  assert.equal((await times(p, 'Class'))[1], '2027-01-01T18:00');
});

test('what was tapped in notifications counts when the app opens, and Change time opens the question', async () => {
  const p = await newPhone();
  await add(p, 'Call', { time: '23:55' });
  await add(p, 'Walk', { repeat: 'Every day' });
  const id = name => p.stored('tasks').then(all => all.find(t => t.name === name)._id);
  const [call, walk] = [await id('Call'), await id('Walk')];
  // +10 min past midnight, and then done: the phone still knows it by its first day
  await p.page.evaluate(([c, w]) => localStorage.setItem('test_answers', JSON.stringify([
    { id: c, day: '2026-12-30', from: '2026-12-30T23:55', to: '2026-12-31T00:05' }, { id: c, day: '2026-12-30', done: true },
    { id: w, day: '2026-12-30', from: '2026-12-30T15:30', to: '2026-12-30T15:40' }, { id: 'gone', day: '2026-12-30', done: true },
  ])), [call, walk]);
  await p.page.evaluate(() => window.testReminders.tell('answered'));
  await reminds(p, 'Walk', '2026-12-30T15:40');
  assert.deepEqual(await times(p, 'Call'), []);
  assert.equal(await p.page.evaluate(() => localStorage.getItem('test_answers')), '[]');
  await p.page.goto(p.home);
  await p.page.getByRole('button', { name: /To-Do/ }).waitFor();
  await p.page.evaluate(w => { window.testOpened = { id: w, day: '2026-12-30' }; window.testReminders.tell('opened'); }, walk);
  await p.page.getByRole('dialog', { name: 'Change time' }).getByText('Walk').waitFor();
  await p.button('+1 HOUR').click();
  await reminds(p, 'Walk', '2026-12-30T16:00');
});

test('leaving a changed task asks first; deleting removes it and its reminders; signing out clears them', async () => {
  const p = await newPhone();
  await add(p, 'Pay');
  await p.page.getByText('Pay', { exact: true }).click();
  await p.page.getByLabel('What do you need to do?').fill('Pay rent');
  await p.button('CANCEL').click();
  await p.page.getByText('Leave without saving?').waitFor();
  await p.button('CONFIRM').click();
  await p.menu('Pay', 'Delete');
  await p.button('CONFIRM').click();
  await p.page.getByText('No tasks yet').waitFor();
  await until(async () => (await p.page.evaluate(() => window.testList.length)) === 0, 'Still in the list');
  await add(p, 'Secret');
  await p.button('HOME').click();
  await p.button('Sign out').click();
  await p.button('CONFIRM').click();
  await p.button('Continue with Google').waitFor();
  assert.equal(await p.page.evaluate(() => window.testList), null);
});

test('without permission the screen says so', async () => {
  const p = await newPhone();
  await p.page.evaluate(() => { window.testStatus = { notifications: false }; });
  await p.page.getByRole('button', { name: /To-Do/ }).click();
  await p.button('ALLOW NOTIFICATIONS').click();
  await p.button('ALLOW NOTIFICATIONS').waitFor({ state: 'detached' });
});

test('two phones: ticks of different days are both kept, and a postponed time arrives', async () => {
  const sync = async p => { await p.page.evaluate(() => window.dispatchEvent(new Event('online'))); await until(async () => !(await p.stored('sync')).some(r => r.dirty), 'Not synced'); };
  const a = await newPhone(true);
  await add(a, 'Medicine', { date: '2026-12-29', repeat: 'Every day', time: '20:00' });
  await add(a, 'Meeting');
  await sync(a);
  const b = await newPhone(true);
  await until(async () => (await b.stored('tasks')).length === 2, 'Not on the other phone');
  await b.page.goto(`${b.home}/tasks`);
  for (const p of [a, b]) await p.page.evaluate(() => localStorage.setItem('test_offline', '1'));
  await a.context.clock.setFixedTime(new Date(2026, 11, 30, 21, 0));
  await a.page.goto(`${a.home}/tasks`);
  await a.page.getByLabel('Done: Medicine').click();
  await b.context.clock.setFixedTime(new Date(2026, 11, 31, 21, 0));
  await b.page.goto(`${b.home}/tasks`);
  await b.page.getByLabel('Done: Medicine').click();
  await move(b, 'Meeting', '2027-01-04', '18:00');
  for (const p of [a, b, a]) { await p.page.evaluate(() => localStorage.removeItem('test_offline')); await sync(p); }
  await until(async () => (await a.stored('tasks')).find(t => t.name === 'Meeting').when.time === '18:00', 'The new time did not arrive');
  await until(async () => { const m = (await a.stored('tasks')).find(t => t.name === 'Medicine'); return m['day:2026-12-30']?.done && m['day:2026-12-31']?.done; }, 'A tick was lost');
  await reminds(a, 'Meeting', '2027-01-04T18:00');
});

test('an update from the version before To-Do keeps the notes', async () => {
  const p = await newPhone();
  await p.newNote('From before', 'text');
  await p.page.route('**/empty', r => r.fulfill({ body: '<p>', contentType: 'text/html' }));
  await p.page.goto(`${p.home}/empty`);
  // Version 3 is the same without the tasks
  await p.page.evaluate(async me => {
    const ask = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const db = await ask(indexedDB.open(`notespace:${me}`));
    const kinds = [...db.objectStoreNames].filter(k => k !== 'tasks');
    const t = db.transaction(kinds);
    const old = await Promise.all(kinds.map(async k => { const s = t.objectStore(k); return { k, keyPath: s.keyPath, indexes: [...s.indexNames], all: await ask(s.getAll()) }; }));
    db.close();
    await ask(indexedDB.deleteDatabase(`notespace:${me}`));
    const make = indexedDB.open(`notespace:${me}`, 3);
    make.onupgradeneeded = () => { for (const { k, keyPath, indexes, all } of old) { const s = make.result.createObjectStore(k, keyPath ? { keyPath } : undefined); indexes.forEach(i => s.createIndex(i, i)); if (keyPath) all.forEach(v => s.add(v)); } };
    (await ask(make)).close();
  }, ME);
  await add(p, 'New task');
  assert.deepEqual((await p.stored('notes')).map(n => n.searchText), ['text']);
});

test('nothing is wider than a small phone', async () => {
  const p = await newPhone();
  await add(p, 'Averylongnameforataskwithoutanyspacesinitwhichdoesnotfitononeline', { date: '2027-01-04', repeat: 'Every year on the first Monday of January', details: 'https://example.com/a/very/long/address/that/does/not/fit/on/one/line/of/a/phone' });
  await p.page.setViewportSize({ width: 320, height: 640 });
  const fits = async what => assert.ok(await p.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${what} is too wide`);
  await fits('The list');
  await p.page.locator('.t-more').click();
  await p.page.getByRole('menuitem', { name: 'Change time' }).click();
  await fits('Change time');
  await p.button('CANCEL').click();
  await p.page.locator('.t-open').click();
  await p.page.getByLabel('Repeat').selectOption({ label: 'Every week' });
  await fits('The task');
});
