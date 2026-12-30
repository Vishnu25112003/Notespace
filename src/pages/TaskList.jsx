import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { deleteTask, getTasks, updateTask, useSynced } from '../data.js';
import { addDays, byTime, dayText, doneOnes, moment, openOnes, repeatText, tick, timeText } from '../lib/tasks.js';
import ConfirmDialog from '../components/common/ConfirmDialog.jsx';
import Loader from '../components/common/Loader.jsx';
import ThemeToggle from '../components/common/ThemeToggle.jsx';
import { MenuButton, PencilIcon, PlusIcon, TrashIcon } from '../components/common/ActionMenu.jsx';
import ChangeTime from '../components/tasks/ChangeTime.jsx';
import ReminderNotice from '../components/tasks/ReminderNotice.jsx';
import '../components/tasks/tasks.css';

const ClockIcon = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;

function groupOf(o, now) {
  const today = now.slice(0, 10);
  if (o.at <= now) return 'Overdue';
  if (o.date === today) return 'Today';
  if (o.date === addDays(today, 1)) return 'Tomorrow';
  return o.date <= addDays(today, 7) ? 'Within a week' : o.date <= addDays(today, 31) ? 'Within a month' : o.date <= addDays(today, 366) ? 'Within a year' : 'Later';
}
const GROUPS = ['Overdue', 'Today', 'Tomorrow', 'Within a week', 'Within a month', 'Within a year', 'Later'];

function Row({ task, o, now, onTick, onOpen, items }) {
  const today = now.slice(0, 10);
  const [wasDate, wasTime] = o.was?.split('T') || [];
  const sub = [
    o.date !== today && (o.done || groupOf(o, now) !== 'Tomorrow') && dayText(o.date, today), wasDate && wasDate !== o.date && `Moved from ${dayText(wasDate, today)}`,
    repeatText(task.when), task.details,
  ].filter(Boolean).join('\n');
  return (
    <li className="t-row">
      <label className="t-tick"><input type="checkbox" checked={o.done} onChange={() => onTick(task, o)} aria-label={`Done: ${task.name}`} /></label>
      <div className="t-time">
        {wasTime && wasTime !== o.time && <s aria-label={`Postponed from ${timeText(wasTime)}`}>{timeText(wasTime)}</s>}
        <time dateTime={o.at}>{timeText(o.time)}</time>
      </div>
      <button className="t-open" onClick={onOpen}>
        <span className="t-name">{task.important && <><span className="t-important">Important</span>{' '}</>}{task.name}</span>
        {sub && <span className="t-sub">{sub}</span>}
      </button>
      <MenuButton className="t-more" vertical label={`Options for ${task.name}`} items={items} />
    </li>
  );
}

export default function TaskList() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const [tasks, setTasks] = useState(null);
  const [now, setNow] = useState(moment);
  const [changing, setChanging] = useState(null); // { id, day }
  const [deleting, setDeleting] = useState(null);
  const [message, setMessage] = useState(null); // { text, undo }
  const timer = useRef();

  const load = async () => { setTasks(await getTasks()); setNow(moment()); };
  useEffect(() => {
    load();
    const clock = setInterval(() => setNow(moment()), 15_000); // what is due moves up by itself
    return () => { clearInterval(clock); clearTimeout(timer.current); };
  }, []);
  useSynced(load);
  // "Change time" was tapped in a notification
  useEffect(() => {
    if (!state?.change) return;
    load().then(() => setChanging(state.change));
    navigate('/tasks', { replace: true, state: null });
  }, [state]);

  if (!tasks) return <Loader fullScreen />;

  const say = next => { clearTimeout(timer.current); setMessage(next); timer.current = setTimeout(() => setMessage(null), 8000); };
  const onTick = async (task, o) => {
    const set = async done => { await updateTask(task._id, tick(task, o.day, done)); await load(); };
    try {
      await set(!o.done);
      say(o.done ? { text: `Open again: ${task.name}` } : { text: `Done: ${task.name}`, undo: () => { setMessage(null); set(false); } });
    } catch { say({ text: 'That could not be saved. Please try again.' }); }
  };
  const remove = async () => { await deleteTask(deleting._id); setDeleting(null); load(); };

  const open = tasks.flatMap(task => openOnes(task, now).map(o => ({ task, o })));
  const done = tasks.flatMap(task => doneOnes(task, now).map(o => ({ task, o }))).sort((a, b) => byTime(b.o, a.o));
  const groups = open.reduce((all, x) => { (all[groupOf(x.o, now)] ||= []).push(x); return all; }, {});
  const change = changing && open.find(({ task, o }) => task._id === changing.id && (o.day === changing.day || !task.when.repeat));
  const row = ({ task, o }) => (
    <Row
      key={`${task._id} ${o.day}`} task={task} o={o} now={now} onTick={onTick} onOpen={() => navigate(`/tasks/${task._id}`)}
      items={[
        ...(o.done ? [] : [{ label: 'Change time', icon: <ClockIcon />, onSelect: () => setChanging({ id: task._id, day: o.day }) }]),
        { label: 'Edit', icon: <PencilIcon />, onSelect: () => navigate(`/tasks/${task._id}`) },
        { label: 'Delete', icon: <TrashIcon />, danger: true, onSelect: () => setDeleting(task) },
      ]}
    />
  );

  return (
    <div className="tasks">
      <div style={{ height: 3, background: 'linear-gradient(90deg,var(--accent),var(--accent-2) 55%,transparent)' }} />
      <header className="tasks-top">
        <div>
          <button className="tasks-back" onClick={() => navigate('/')}><span aria-hidden="true">←</span> HOME</button>
          <h1>To-Do</h1>
        </div>
        <div>
          <ThemeToggle />
          <button className="t-button primary" onClick={() => navigate('/tasks/new')}><PlusIcon /> NEW TASK</button>
        </div>
      </header>
      <main className="tasks-main">
        <ReminderNotice />
        {GROUPS.filter(g => groups[g]).map(g => (
          <section key={g} className={`t-group${g === 'Overdue' ? ' overdue' : ''}`}>
            <h2>{g}</h2>
            <ul>{groups[g].sort((a, b) => byTime(a.o, b.o)).map(row)}</ul>
          </section>
        ))}
        {!open.length && (
          <div className="t-empty">
            <strong>{done.length ? 'Nothing left to do' : 'No tasks yet'}</strong>
            {done.length ? 'Add the next one when it comes up.' : 'Add a meeting, a daily routine or something years away. Notespace notifies you before it starts.'}
            <div><button className="t-button" onClick={() => navigate('/tasks/new')}>ADD A TASK</button></div>
          </div>
        )}
        {done.length > 0 && (
          <details className="t-done">
            <summary>Done ({done.length})</summary>
            <ul>{done.map(row)}</ul>
          </details>
        )}
      </main>
      <div className="t-toast" role="status">
        {message && <div><span>{message.text}</span>{message.undo ? <button className="t-button" onClick={message.undo}>UNDO</button> : <span style={{ minHeight: 40 }} />}</div>}
      </div>
      {change && <ChangeTime key={`${changing.id} ${changing.day}`} task={change.task} o={change.o} onClose={() => setChanging(null)} onSaved={() => { setChanging(null); load(); }} />}
      {deleting && (
        <ConfirmDialog
          title="Delete task?"
          message={`Delete "${deleting.name}"${deleting.when.repeat ? ' and all its repeats' : ''}?`}
          danger
          onConfirm={remove}
          onCancel={() => setDeleting(null)}
        />
      )}
    </div>
  );
}
