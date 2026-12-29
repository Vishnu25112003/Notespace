import { useEffect, useState } from 'react';
import { configureLock, lockStatus } from '../../lib/lock.js';
import { drive, explain } from '../../google.js';
import Modal from './Modal.jsx';

const heading = { color: 'var(--text)', fontSize: 15, fontWeight: 600, margin: '0 0 6px' };
const text = { color: 'var(--text-muted)', fontSize: 13, lineHeight: 1.5, margin: '0 0 14px' };
const button = { background: 'none', border: '1px solid var(--border)', borderRadius: 8, padding: '11px 14px', color: 'var(--text)', fontSize: 13, fontFamily: 'inherit' };

function LockSettings() {
  const [lock, setLock] = useState(null);
  useEffect(() => { lockStatus().then(setLock); }, []);
  if (!lock) return null;
  const change = options => configureLock(options).then(setLock);

  return (
    <section>
      <h3 style={heading}>App lock</h3>
      <p style={text}>
        {lock.available ? "Notespace asks for your fingerprint or your phone's PIN."
          : 'This phone has no screen lock. Set one in the phone settings to lock Notespace too.'}
      </p>
      {lock.available && <button style={button} onClick={() => change({ enabled: !lock.enabled })}>{lock.enabled ? 'Turn off' : 'Turn on'}</button>}
      {lock.enabled && (
        <label style={{ ...text, display: 'flex', alignItems: 'center', gap: 10, margin: '14px 0 0' }}>
          Lock after leaving
          <select
            value={lock.minutes}
            onChange={e => change({ minutes: Number(e.target.value) })}
            style={{ background: 'var(--input-bg)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px', color: 'var(--text)', fontSize: 13, fontFamily: 'inherit' }}
          >
            <option value={0}>At once</option>
            <option value={1}>1 minute</option>
            <option value={5}>5 minutes</option>
            <option value={15}>15 minutes</option>
          </select>
        </label>
      )}
      {lock.error && <p role="alert" style={{ ...text, color: 'var(--error)', margin: '10px 0 0' }}>{lock.error}</p>}
    </section>
  );
}

// shortcut: proves Google Drive on a real phone, the sync of phase 5 replaces it
function DriveTest() {
  const [result, setResult] = useState('');
  async function run() {
    setResult('Testing…');
    try {
      const sent = `Test ${new Date().toLocaleString()}`;
      const before = await drive.read('test.json');
      await drive.save('test.json', { text: sent });
      const { text: back } = await drive.read('test.json');
      setResult(back === sent ? `Google Drive works.${before ? ` It still had: ${before.text}` : ' This was the first test.'}` : 'Google Drive gave back something else.');
    } catch (e) { setResult(explain(e)); }
  }
  return (
    <section style={{ borderTop: '1px solid var(--border)', marginTop: 20, paddingTop: 18 }}>
      <h3 style={heading}>Google Drive</h3>
      <p style={text}>Your notes are only on this phone for now. Copying them to Drive comes in a later version.</p>
      <button style={button} onClick={run} disabled={result === 'Testing…'}>Test Google Drive</button>
      <p role="status" style={{ ...text, color: 'var(--text)', margin: result ? '12px 0 0' : 0, overflowWrap: 'anywhere' }}>{result}</p>
    </section>
  );
}

export default function SettingsModal({ onClose }) {
  return (
    <Modal title="Settings" onClose={onClose}>
      <LockSettings />
      <DriveTest />
    </Modal>
  );
}
