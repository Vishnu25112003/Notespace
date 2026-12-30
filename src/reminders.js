// Task reminders. The phone's part, Reminders.java, notifies by itself while the app is closed: it gets the coming times
// from here, and keeps what the person answered in a notification until the app collects it.
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { registerPlugin } from '@capacitor/core';
import { isAndroid } from './lib/platform.js';
import { addDays, moment, occurrence, postpone, tick, toRemind } from './lib/tasks.js';
import * as store from './store.js';
import { announce, changedHere } from './sync.js';

// A browser on the PC has none; the tests bring their own
export const reminders = isAndroid ? registerPlugin('Reminders') : window.testReminders || null;

const AHEAD = 365; // days

async function collect(answers) {
  const changed = new Set();
  for (const { id, day: asked, done, from, to } of answers) {
    const task = await store.get('tasks', id).catch(() => null); // deleted since
    if (!task) continue;
    const day = task.when.repeat ? asked : task.when.date; // +10 min can have moved a single task past midnight
    // Moved on another phone or in the app since: that was the later decision
    if (!done && occurrence(task, day).at !== from) continue;
    await store.update('tasks', id, done ? tick(task, day, true) : postpone(task, day, ...to.split('T'), false, moment()));
    changed.add(id);
  }
  if (!changed.size) return;
  await changedHere();
  announce([...changed]);
}

async function run() {
  const { answers } = await reminders.answers();
  await collect(answers);
  const now = moment();
  const until = addDays(now.slice(0, 10), AHEAD);
  const tasks = (await store.list('tasks')).map(t => ({
    id: t._id, name: t.name, details: t.details, before: t.before, times: toRemind(t, now, until).map(o => [o.day, o.at]),
  }));
  if (tasks.length) tasks.push({ id: 'renew', name: 'Open Notespace to keep your reminders coming', details: '', before: 0, times: [[until, `${until}T09:00`]] });
  await reminders.set({ tasks, answered: answers.length });
}

// One after the other, so an older list never replaces a newer one
let last = Promise.resolve();
const inTurn = work => { last = last.then(work).catch(e => console.error('Reminders:', e)); return last; };
export const refreshReminders = () => (reminders ? inTurn(run) : Promise.resolve());
export const forgetReminders = () => (reminders ? inTurn(() => reminders.clear()) : Promise.resolve());

export function useReminders(account) {
  const navigate = useNavigate();
  useEffect(() => {
    if (!account || !reminders) return undefined;
    // "Change time" in a notification
    const open = async () => {
      const { id, day } = await reminders.opened();
      if (id) navigate('/tasks', { state: day ? { change: { id, day } } : null });
    };
    const visible = () => { if (!document.hidden) refreshReminders(); };
    const listeners = [reminders.addListener('answered', refreshReminders), reminders.addListener('opened', open)];
    window.addEventListener('notes:changed', refreshReminders);
    document.addEventListener('visibilitychange', visible);
    refreshReminders();
    open();
    return () => {
      listeners.forEach(async l => (await l).remove());
      window.removeEventListener('notes:changed', refreshReminders);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [account]);
}
