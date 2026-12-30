import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { createTask, getTask, updateTask } from '../data.js';
import { useBackClose } from '../lib/platform.js';
import { DAY_NAMES, dayText, isDate, isTime, LAST_DATE, moment, openOnes, refit, repeatChoices, repeatText, schedule, timeText } from '../lib/tasks.js';
import ConfirmDialog from '../components/common/ConfirmDialog.jsx';
import Loader from '../components/common/Loader.jsx';
import '../components/tasks/tasks.css';

const BEFORE = [[5, '5 minutes before'], [10, '10 minutes before'], [15, '15 minutes before'], [30, '30 minutes before'], [60, '1 hour before'], [0, 'Only at the time']];
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const blank = () => {
  const [date, time] = moment(new Date(Date.now() + 3_600_000)).split('T'); // the next full hour
  return { name: '', details: '', before: 5, important: false, date, time: `${time.slice(0, 2)}:00`, repeat: null };
};
const formOf = ({ name, details, before, important, when }) => ({ name, details, before, important, date: when.date, time: when.time, repeat: when.repeat });
const codeOf = repeat => (repeat ? `${repeat.every} ${repeat.nth || ''}` : '');

export default function TaskEditor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [task, setTask] = useState(null); // as stored
  const [start, setStart] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState(null); // { field, text }
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const show = f => { setStart(f); setForm(f); };
    if (id === 'new') show(blank());
    else getTask(id).then(t => { setTask(t); show(formOf(t)); }, () => navigate('/tasks', { replace: true }));
  }, []);
  const close = () => (window.history.state?.idx ? navigate(-1) : navigate('/tasks', { replace: true }));
  const dirty = !!form && !same(form, start);
  const back = () => (dirty ? setLeaving(true) : close());
  useBackClose(back, !leaving);
  if (!form) return <Loader fullScreen />;

  const set = more => { setForm(f => ({ ...f, ...more })); setError(null); };
  const setDate = date => set({ date, ...(isDate(date) && isDate(form.date) && { repeat: refit(form.repeat, form.date, date) }) });
  const toggleDay = n => set({ repeat: { every: 'week', days: WEEK.filter(d => (d === n ? !form.repeat.days.includes(n) : form.repeat.days.includes(d))) } });
  const when = { date: form.date, time: form.time, repeat: form.repeat };
  const moved = !task || !same(when, { date: task.when.date, time: task.when.time, repeat: task.when.repeat });
  const complete = isDate(form.date) && isTime(form.time) && form.repeat?.days?.length !== 0;
  const choices = isDate(form.date) ? repeatChoices(form.date) : [null];

  const save = async e => {
    e.preventDefault();
    const now = moment();
    const wrong = !form.name.trim() ? { field: 'name', text: 'Give the task a name.' }
      : !isDate(form.date) ? { field: 'date', text: 'Choose a date up to the year 2100.' }
        : !isTime(form.time) ? { field: 'time', text: 'Choose a time.' }
          : form.repeat?.days?.length === 0 ? { field: 'days', text: 'Choose at least one day of the week.' }
            : moved && !form.repeat && `${form.date}T${form.time}` <= now ? { field: 'time', text: 'That time has passed. Choose a later one.' } : null;
    if (wrong) { setError(wrong); document.getElementById(`task-${wrong.field}`)?.focus(); return; }
    const data = { name: form.name.trim(), details: form.details.trim(), before: form.before, important: form.important, ...(moved && schedule(task || {}, when, now)) };
    setBusy(true);
    try {
      await (task ? updateTask(id, data, task) : createTask(data));
      close();
    } catch { setBusy(false); setError({ text: 'The task could not be saved. Please try again.' }); }
  };

  const field = name => ({ id: `task-${name}`, 'aria-invalid': error?.field === name || undefined, 'aria-describedby': error?.field === name ? 'task-error' : undefined });
  const now = moment();
  const next = complete && (moved ? openOnes({ when, ...schedule({}, when, now) }, now) : openOnes(task, now)).find(o => o.at > now);

  return (
    <div className="tasks">
      <div style={{ height: 3, background: 'linear-gradient(90deg,var(--accent),var(--accent-2) 55%,transparent)' }} />
      <header className="tasks-top">
        <div>
          <button className="tasks-back" onClick={back}><span aria-hidden="true">←</span> TO-DO</button>
          <h1>{task ? 'Edit task' : 'New task'}</h1>
        </div>
      </header>
      <main className="tasks-main">
        <form className="t-form" noValidate onSubmit={save}>
          <label className="t-field">What do you need to do?
            <input {...field('name')} autoComplete="off" autoFocus={!task} maxLength={200} value={form.name} onChange={e => set({ name: e.target.value })} />
          </label>
          <div className="t-pair">
            <label className="t-field">{form.repeat ? 'Starts on' : 'Date'}
              <input {...field('date')} type="date" max={LAST_DATE} value={form.date} onChange={e => setDate(e.target.value)} />
            </label>
            <label className="t-field">Time
              <input {...field('time')} type="time" value={form.time} onChange={e => set({ time: e.target.value })} />
            </label>
          </div>
          <label className="t-field">Repeat
            <select value={codeOf(form.repeat)} onChange={e => set({ repeat: choices.find(r => codeOf(r) === e.target.value) })}>
              {choices.map(r => <option key={codeOf(r)} value={codeOf(r)}>{!r ? 'Does not repeat' : r.every === 'week' ? 'Every week' : repeatText({ date: form.date, repeat: r })}</option>)}
            </select>
          </label>
          {form.repeat?.every === 'week' && (
            <div className="t-days" role="group" aria-label="Days of the week">
              {WEEK.map((n, i) => <button key={n} id={i ? undefined : 'task-days'} type="button" aria-label={DAY_NAMES[n]} aria-pressed={form.repeat.days.includes(n)} onClick={() => toggleDay(n)}>{DAY_NAMES[n].slice(0, 2)}</button>)}
            </div>
          )}
          <label className="t-field">Remind me
            <select value={form.before} onChange={e => set({ before: Number(e.target.value) })}>
              {BEFORE.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="t-field">Details (optional)
            <textarea placeholder="Place, link, what to bring" maxLength={2000} value={form.details} onChange={e => set({ details: e.target.value })} />
          </label>
          <label className="t-check"><input type="checkbox" checked={form.important} onChange={e => set({ important: e.target.checked })} />Important</label>
          {next && (
            <p className="t-preview">
              {form.repeat && `${repeatText(when)}. `}{form.repeat ? 'Next' : 'Reminds you'}: {dayText(next.date, now.slice(0, 10))} at {timeText(next.time)}
              {form.before > 0 && `, and ${BEFORE.find(([v]) => v === form.before)?.[1] || `${form.before} minutes before`}`}.
            </p>
          )}
          {error && <p id="task-error" role="alert" className="t-error">{error.text}</p>}
          <div className="t-actions">
            <button type="button" className="t-button" onClick={back}>CANCEL</button>
            <button className="t-button primary" disabled={busy}>SAVE TASK</button>
          </div>
        </form>
      </main>
      {leaving && (
        <ConfirmDialog title="Leave without saving?" message="What you changed here will be lost." danger onConfirm={close} onCancel={() => setLeaving(false)} />
      )}
    </div>
  );
}
