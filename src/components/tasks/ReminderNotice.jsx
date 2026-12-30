import { useEffect, useState } from 'react';
import { reminders } from '../../reminders.js';

// Says when the phone will not remind, or not on time, and leads to the setting
export default function ReminderNotice() {
  const [status, setStatus] = useState(null);
  const look = () => reminders?.status().then(setStatus, () => {});
  useEffect(() => {
    look();
    document.addEventListener('visibilitychange', look); // back from the phone's settings
    return () => document.removeEventListener('visibilitychange', look);
  }, []);
  if (!status || (status.notifications && status.exact)) return null;
  const [text, label, allow] = status.notifications
    ? ['Reminders can come late, because Android does not let Notespace set exact alarms.', 'ALLOW EXACT ALARMS', 'allowExact']
    : ['Notifications are off, so Notespace cannot remind you.', 'ALLOW NOTIFICATIONS', 'allowNotifications'];
  return (
    <div className="t-notice" role="status">
      <p>{text}</p>
      <button className="t-button" onClick={() => reminders[allow]().then(look, look)}>{label}</button>
    </div>
  );
}
