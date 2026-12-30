// When a task happens. Dates are 'YYYY-MM-DD', times 'HH:MM', moments 'YYYY-MM-DDTHH:MM', all as on the clock on the
// wall, so they compare as text and 7:00 stays 7:00 in another time zone.
//
// task.when = { date, time, repeat, was }   date: the first day; was: the moment a single task was postponed from
//   repeat  null, or { every: 'day' } · { every: 'week', days: [1, 3] } (0 = Sunday)
//           { every: 'month' | 'year', nth }   nth: the 1st to 4th or last (-1) of that weekday, else the same date
// task['day:<date>'] = { done, skip, date, time }   what differs on the day the repeat gives, moved to `date` and `time`.
// Each is a field of its own, so ticks made on two phones are both kept when they sync.

const DAY = 86_400_000;
export const LAST_DATE = '2100-12-31';
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const ymd = (y, m, d) => iso(Date.UTC(y, m - 1, d)); // month 0 or 13 is in the year beside it
const parts = date => date.split('-').map(Number);
export const addDays = (date, n) => iso(Date.parse(date) + n * DAY);
export const weekday = date => new Date(Date.parse(date)).getUTCDay();
const two = n => String(n).padStart(2, '0');
export const moment = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
export const isDate = s => /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s)) && s <= LAST_DATE;
export const isTime = s => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

// ── The days a repeat gives ──

function inMonth({ date, repeat }, year, month) {
  const first = ymd(year, month, 1);
  const last = addDays(ymd(year, month + 1, 1), -1);
  if (!repeat.nth) return addDays(first, Math.min(parts(date)[2], parts(last)[2]) - 1);
  if (repeat.nth < 0) return addDays(last, -((weekday(last) - weekday(date) + 7) % 7));
  return addDays(first, (weekday(date) - weekday(first) + 7) % 7 + 7 * (repeat.nth - 1));
}

// The first day on or after `from`, or null
export function nextDay(when, from) {
  const { date, repeat } = when;
  if (!repeat) return date >= from ? date : null;
  const start = from > date ? from : date;
  if (repeat.every === 'day') return start;
  if (repeat.every === 'week') return [0, 1, 2, 3, 4, 5, 6].map(n => addDays(start, n)).find(d => repeat.days.includes(weekday(d)));
  const [y, m] = parts(start);
  const [month, step] = repeat.every === 'month' ? [m, [0, 1]] : [parts(date)[1], [1, 0]];
  const day = inMonth(when, y, month);
  return day >= start ? day : inMonth(when, y + step[0], month + step[1]);
}

// The last day on or before `upto`, or null
export function lastDay(when, upto) {
  const { date, repeat } = when;
  if (upto < date) return null;
  if (!repeat) return date;
  if (repeat.every === 'day') return upto;
  let day;
  if (repeat.every === 'week') day = [0, 1, 2, 3, 4, 5, 6].map(n => addDays(upto, -n)).find(d => repeat.days.includes(weekday(d)));
  else {
    const [y, m] = parts(upto);
    const [month, step] = repeat.every === 'month' ? [m, [0, 1]] : [parts(date)[1], [1, 0]];
    day = inMonth(when, y, month);
    if (day > upto) day = inMonth(when, y - step[0], month - step[1]);
  }
  return day >= date ? day : null;
}

const lastDue = (when, now) => {
  const today = now.slice(0, 10);
  return lastDay(when, when.time > now.slice(11) ? addDays(today, -1) : today);
};

// ── One time a task happens ──

const field = day => `day:${day}`;
const changedDays = task => Object.keys(task).filter(k => k.startsWith('day:') && task[k]).map(k => k.slice(4));

export function occurrence(task, day) {
  const { when } = task;
  const own = task[field(day)] || {};
  const [date, time] = [own.date || day, own.time || when.time];
  const was = own.time ? `${day}T${when.time}` : when.repeat ? undefined : when.was;
  return { day, date, time, at: `${date}T${time}`, done: !!own.done, skip: !!own.skip, was };
}

// What is still to do: the last one that was due, today's, or else the next. Sorted by time.
export function openOnes(task, now) {
  const { when } = task;
  if (!when.repeat) return [occurrence(task, when.date)].filter(o => !o.done);
  const last = lastDue(when, now);
  const moved = changedDays(task).filter(d => task[field(d)].date && (!last || d > last || occurrence(task, d).at > now));
  const open = [...new Set([last, ...moved])].filter(Boolean).map(d => occurrence(task, d)).filter(o => !o.done && !o.skip).sort(byTime);
  let day = nextDay(when, last ? addDays(last, 1) : when.date);
  while (task[field(day)] && (moved.includes(day) || task[field(day)].done || task[field(day)].skip)) day = nextDay(when, addDays(day, 1));
  const next = occurrence(task, day);
  return !open.length || next.date === now.slice(0, 10) || next.at < open[0].at ? [...open, next].sort(byTime) : open;
}
export const byTime = (a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0);

// Done ones to show: a single task always, a repeating one for today and ahead
export function doneOnes(task, now) {
  const days = task.when.repeat ? changedDays(task) : [task.when.date];
  return days.map(d => occurrence(task, d)).filter(o => o.done && (!task.when.repeat || o.date >= now.slice(0, 10)));
}

// Everything the phone has to remind of until the day `until`, and at least the next time however far that is
export function toRemind(task, now, until) {
  const open = openOnes(task, now);
  const { when } = task;
  if (!when.repeat) return open;
  const days = new Set([...open.map(o => o.day), ...changedDays(task).filter(d => task[field(d)].date && occurrence(task, d).at > now)]);
  let day = nextDay(when, now.slice(0, 10));
  do { days.add(day); day = nextDay(when, addDays(day, 1)); } while (day <= until);
  const shown = new Set(open.map(o => o.day));
  return [...days].map(d => occurrence(task, d)).filter(o => !o.done && !o.skip && (o.at > now || shown.has(o.day))).sort(byTime);
}

// ── Changes. Each returns the fields to store ──

export const tick = (task, day, done) => ({ [field(day)]: { ...task[field(day)], done } });

// Another date, time or repeat for the whole task
export function schedule(task, when, now) {
  const changes = { when };
  if (!when.repeat) {
    if (task[field(when.date)]) changes[field(when.date)] = null; // done before, but not at this new time
    return changes;
  }
  for (const d of changedDays(task)) if (task[field(d)].skip && `${d}T${when.time}` > now) changes[field(d)] = null;
  // It starts with the next one: a time that has already passed today is not overdue at once
  const last = lastDue(when, now);
  if (last && !task[field(last)]) changes[field(last)] = { skip: true };
  return changes;
}

// `every`: a repeating task gets the new time from now on, not only this once
export function postpone(task, day, date, time, every, now) {
  const { when } = task;
  if (!when.repeat) return schedule(task, { ...when, date, time, was: when.was || `${when.date}T${when.time}` }, now);
  if (!every) return { [field(day)]: { date, time } };
  const { [field(day)]: _moved, ...rest } = task; // moved before: the new time counts for it too
  return { [field(day)]: null, ...schedule(rest, { ...when, time }, now) };
}

// ── Words ──

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const NTH = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', '-1': 'last' };
export const DAY_NAMES = DAYS;

export const timeText = time => { const [h, m] = time.split(':').map(Number); return `${h % 12 || 12}:${two(m)} ${h < 12 ? 'AM' : 'PM'}`; };
export function dayText(date, today) {
  if (date === today) return 'Today';
  if (date === addDays(today, 1)) return 'Tomorrow';
  if (date === addDays(today, -1)) return 'Yesterday';
  const [y, m, d] = parts(date);
  return `${DAYS[weekday(date)].slice(0, 3)} ${d} ${MONTHS[m - 1].slice(0, 3)}${y === parts(today)[0] ? '' : ` ${y}`}`;
}

export function repeatText({ date, repeat }) {
  if (!repeat) return '';
  const [, m, d] = parts(date);
  if (repeat.every === 'day' || repeat.days?.length === 7) return 'Every day';
  if (repeat.every === 'week') return `Every ${[...repeat.days].sort((a, b) => (a + 6) % 7 - (b + 6) % 7).map(n => (repeat.days.length > 1 ? DAYS[n].slice(0, 3) : DAYS[n])).join(', ')}`;
  const on = repeat.nth ? `the ${NTH[repeat.nth]} ${DAYS[weekday(date)]}` : null;
  if (repeat.every === 'month') return `Every month on ${on || `day ${d}`}`;
  return `Every year on ${on ? `${on} of ${MONTHS[m - 1]}` : `${d} ${MONTHS[m - 1]}`}`;
}

// The repeats that fit a date
export function repeatChoices(date) {
  const [y, m, d] = parts(date);
  const nths = [...(d <= 28 ? [Math.ceil(d / 7)] : []), ...(d + 7 > parts(addDays(ymd(y, m + 1, 1), -1))[2] ? [-1] : [])];
  return [null, { every: 'day' }, { every: 'week', days: [weekday(date)] }, ...['month', 'year'].flatMap(every => [{ every }, ...nths.map(nth => ({ every, nth }))])];
}

// The same kind of repeat for another date: the first Monday becomes the second Tuesday
export function refit(repeat, from, to) {
  if (repeat?.every === 'week') return repeat.days.length === 1 && repeat.days[0] === weekday(from) ? { ...repeat, days: [weekday(to)] } : repeat;
  if (!repeat?.nth) return repeat;
  const fits = repeatChoices(to).filter(r => r?.every === repeat.every && r.nth);
  return fits.find(r => r.nth === repeat.nth) || fits[0];
}
