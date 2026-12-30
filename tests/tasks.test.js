// When tasks happen
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, dayText, doneOnes, lastDay, nextDay, openOnes, postpone, refit, repeatChoices, repeatText, schedule, tick, timeText, toRemind } from '../src/lib/tasks.js';

const days = (when, from, n) => { const all = []; for (let d = nextDay(when, from); all.length < n; d = nextDay(when, addDays(d, 1))) all.push(d); return all; };
const NOW = '2026-12-30T12:00'; // a Wednesday
const task = (repeat, date = '2026-12-01', time = '15:30', more) => ({ name: 'Meeting', when: { date, time, repeat }, ...more });
const at = list => list.map(o => o.at);

test('repeats: weekdays, short months, leap years, the first and last Monday', () => {
  assert.deepEqual(days({ date: '2026-12-30', repeat: { every: 'week', days: [1, 5] } }, '2026-12-30', 3), ['2027-01-01', '2027-01-04', '2027-01-08']);
  assert.deepEqual(days({ date: '2026-12-31', repeat: { every: 'month' } }, '2026-12-01', 4), ['2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31']);
  assert.deepEqual(days({ date: '2028-02-29', repeat: { every: 'year' } }, '2028-01-01', 5), ['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']);
  assert.deepEqual(days({ date: '2027-01-04', repeat: { every: 'year', nth: 1 } }, '2026-12-30', 4), ['2027-01-04', '2028-01-03', '2029-01-01', '2030-01-07']);
  assert.deepEqual(days({ date: '2027-01-25', repeat: { every: 'month', nth: -1 } }, '2027-01-26', 2), ['2027-02-22', '2027-03-29']);
  assert.equal(nextDay({ date: '2036-12-30', repeat: null }, '2026-12-30'), '2036-12-30');
});

test('looking back finds the same days as looking ahead', () => {
  for (const date of ['2026-01-31', '2026-03-30', '2028-02-29', '2027-01-04']) for (const repeat of repeatChoices(date).slice(1)) {
    const when = { date, repeat };
    const ahead = days(when, date, 30);
    assert.equal(ahead[0], date, `${repeatText(when)} starts later`);
    for (const [i, d] of ahead.entries()) {
      assert.equal(lastDay(when, d), d);
      if (i) assert.equal(lastDay(when, addDays(d, -1)), ahead[i - 1], `${repeatText(when)} before ${d}`);
    }
    assert.equal(lastDay(when, addDays(date, -1)), null);
  }
});

test('the list: overdue until the next is due, and a tick is for one day', () => {
  let t = task({ every: 'day' });
  assert.deepEqual(at(openOnes(t, NOW)), ['2026-12-29T15:30', '2026-12-30T15:30']);
  t = { ...t, ...tick(t, '2026-12-29', true) };
  assert.deepEqual(at(openOnes(t, NOW)), ['2026-12-30T15:30']);
  t = { ...t, ...tick(t, '2026-12-30', true) };
  assert.deepEqual(at(openOnes(t, NOW)), ['2026-12-31T15:30']);
  assert.deepEqual(at(doneOnes(t, NOW)), ['2026-12-30T15:30']);
  t = { ...t, ...tick(t, '2026-12-30', false) };
  assert.deepEqual(at(openOnes(t, NOW)), ['2026-12-30T15:30']);
  assert.deepEqual(at(openOnes(task({ every: 'day' }), '2026-12-30T15:30')), ['2026-12-30T15:30']);
});

test('postponing a single task keeps where it came from', () => {
  let t = task(null, '2026-12-30');
  t = { ...t, ...postpone(t, '2026-12-30', '2026-12-30', '18:00', false, NOW) };
  t = { ...t, ...postpone(t, '2026-12-30', '2026-12-31', '09:00', false, NOW) };
  assert.deepEqual([openOnes(t, NOW)[0].at, openOnes(t, NOW)[0].was], ['2026-12-31T09:00', '2026-12-30T15:30']);
});

test('postponing a repeating task: only this once, or every time', () => {
  const t = task({ every: 'day' }, '2026-12-30');
  const once = { ...t, ...postpone(t, '2026-12-30', '2026-12-30', '18:00', false, NOW) };
  assert.deepEqual(at(toRemind(once, NOW, '2027-01-01')), ['2026-12-30T18:00', '2026-12-31T15:30', '2027-01-01T15:30']);
  assert.equal(openOnes(once, NOW)[0].was, '2026-12-30T15:30');
  const later = { ...t, ...postpone(t, '2026-12-30', '2027-01-05', '18:00', false, NOW) };
  assert.ok(at(toRemind(later, '2027-01-02T12:00', '2027-01-03')).includes('2027-01-05T18:00'), 'Moved past the next one and forgotten');
  const every = { ...once, ...postpone(once, '2026-12-30', '2026-12-30', '19:00', true, NOW) };
  assert.deepEqual(at(toRemind(every, NOW, '2026-12-31')), ['2026-12-30T19:00', '2026-12-31T19:00']);
});

test('a new time that has passed today starts with the next day, and can be moved back', () => {
  let t = task({ every: 'day' }, '2026-12-30', '07:00');
  t = { ...t, ...schedule(t, t.when, NOW) };
  assert.deepEqual(at(openOnes(t, NOW)), ['2026-12-31T07:00']);
  t = { ...t, ...schedule(t, { ...t.when, time: '20:00' }, NOW) };
  assert.deepEqual(at(openOnes(t, NOW)), ['2026-12-30T20:00']);
});

test('reminders reach the next time, however far', () => {
  assert.deepEqual(at(toRemind(task(null, '2036-12-30'), NOW, '2027-12-30')), ['2036-12-30T15:30']);
  assert.equal(toRemind(task({ every: 'day' }, '2026-12-30'), NOW, '2027-12-30').length, 366);
  assert.deepEqual(at(toRemind(task({ every: 'year' }, '2030-05-01'), NOW, '2027-12-30')), ['2030-05-01T15:30']);
});

test('choices and words', () => {
  assert.deepEqual(repeatChoices('2027-01-04').map(repeat => repeatText({ date: '2027-01-04', repeat })), ['', 'Every day', 'Every Monday', 'Every month on day 4', 'Every month on the first Monday', 'Every year on 4 January', 'Every year on the first Monday of January']);
  assert.deepEqual(repeatChoices('2027-01-25').filter(r => r?.every === 'month').map(r => r.nth), [undefined, 4, -1]);
  assert.deepEqual(repeatChoices('2027-01-30').filter(r => r?.every === 'month').map(r => r.nth), [undefined, -1]);
  assert.deepEqual(refit({ every: 'year', nth: 1 }, '2027-01-04', '2027-01-12'), { every: 'year', nth: 2 });
  assert.deepEqual(refit({ every: 'week', days: [1] }, '2027-01-04', '2027-01-12'), { every: 'week', days: [2] });
  assert.deepEqual([timeText('00:05'), timeText('12:00'), timeText('18:00')], ['12:05 AM', '12:00 PM', '6:00 PM']);
  assert.deepEqual([dayText('2026-12-31', '2026-12-30'), dayText('2027-01-04', '2026-12-30')], ['Tomorrow', 'Mon 4 Jan 2027']);
});
