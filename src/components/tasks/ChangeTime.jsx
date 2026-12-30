import { useState } from 'react';
import Modal from '../common/Modal.jsx';
import { updateTask } from '../../data.js';
import { dayText, isDate, isTime, LAST_DATE, moment, postpone, timeText } from '../../lib/tasks.js';

const plus = minutes => moment(new Date(Date.now() + minutes * 60_000));

// Postpones one time of a task (`o`, from openOnes), or a repeating task from now on
export default function ChangeTime({ task, o, onClose, onSaved }) {
  const [date, setDate] = useState(o.date);
  const [time, setTime] = useState(o.time);
  const [every, setEvery] = useState(false);
  const [error, setError] = useState('');
  const today = moment().slice(0, 10);

  const save = async (day, at) => {
    const now = moment();
    if (!isTime(at) || (!every && !isDate(day))) return setError('Choose a date and a time.');
    if (!every && `${day}T${at}` <= now) return setError('That time has passed. Choose a later one.');
    try {
      await updateTask(task._id, postpone(task, o.day, day, at, every, now), task);
      onSaved();
    } catch { setError('The new time could not be saved. Please try again.'); }
  };
  const quick = minutes => save(...plus(minutes).split('T'));

  return (
    <Modal title="Change time" onClose={onClose}>
      <form className="t-form" noValidate onSubmit={e => { e.preventDefault(); save(date, time); }}>
        <p className="t-hint" style={{ overflowWrap: 'anywhere' }}>{task.name}: {dayText(o.date, today)} at {timeText(o.time)}</p>
        {task.when.repeat && (
          <fieldset className="t-field">
            <legend>Change</legend>
            {[[false, 'Only this one'], [true, 'Every time from now on']].map(([value, label]) => (
              <label key={label} className="t-check"><input type="radio" name="every" checked={every === value} onChange={() => { setEvery(value); setError(''); }} />{label}</label>
            ))}
          </fieldset>
        )}
        {!every && (
          <div className="t-quick" role="group" aria-label="Later from now">
            <button type="button" className="t-button" onClick={() => quick(10)}>+10 MIN</button>
            <button type="button" className="t-button" onClick={() => quick(30)}>+30 MIN</button>
            <button type="button" className="t-button" onClick={() => quick(60)}>+1 HOUR</button>
          </div>
        )}
        <div className={every ? undefined : 't-pair'}>
          {!every && <label className="t-field">New date<input type="date" min={today} max={LAST_DATE} value={date} onChange={e => setDate(e.target.value)} /></label>}
          <label className="t-field">New time<input type="time" value={time} onChange={e => setTime(e.target.value)} /></label>
        </div>
        {every && <p className="t-hint">To repeat on other days, edit the task.</p>}
        {error && <p role="alert" className="t-error">{error}</p>}
        <div className="t-actions">
          <button type="button" className="t-button" onClick={onClose}>CANCEL</button>
          <button className="t-button primary">SAVE</button>
        </div>
      </form>
    </Modal>
  );
}
