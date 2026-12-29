import { useCallback, useEffect, useRef, useState } from 'react';
import { lockStatus, unlock } from '../../lib/lock.js';
import { signedInAccount } from '../../context/AuthContext.jsx';
import Loader from './Loader.jsx';

function LockScreen({ onChange }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const tryUnlock = useCallback(async () => {
    setBusy(true);
    setError('');
    const next = await unlock();
    setBusy(false);
    if (!next.locked) return onChange(next);
    setError(next.error || 'Not unlocked. Try again.');
  }, [onChange]);

  // Show the fingerprint prompt straight away
  const asked = useRef(false);
  useEffect(() => { if (!asked.current) { asked.current = true; tryUnlock(); } }, [tryUnlock]);

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="lock-title" style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'var(--bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px 16px' }}>
      <div style={{ width: '100%', maxWidth: 420, background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: '40px 24px' }}>
        <h1 id="lock-title" style={{ fontSize: 22, fontWeight: 700, color: 'var(--text)', margin: '0 0 6px' }}>Notespace is locked</h1>
        <p style={{ fontSize: 14, color: 'var(--text-muted)', margin: '0 0 20px' }}>Use your fingerprint or your phone's PIN</p>
        <div role="alert" style={{ color: 'var(--error)', fontSize: 13 }}>{error}</div>
        <button disabled={busy} onClick={tryUnlock} style={{ width: '100%', minHeight: 48, borderRadius: 8, padding: 13, fontSize: 15, fontWeight: 600, marginTop: 16, fontFamily: 'inherit', border: 'none', background: 'var(--accent)', color: 'var(--accent-fg)' }}>Unlock</button>
      </div>
    </div>
  );
}

// Nothing loads before the first unlock. Later locks cover the page but keep it running, so a half-typed note is not lost.
export default function LockGate({ children }) {
  const [locked, setLocked] = useState(null);
  const [opened, setOpened] = useState(false);
  const show = useCallback((next) => {
    const lock = next.locked && !!signedInAccount(); // with nobody signed in there is nothing to protect
    setLocked(lock);
    if (!lock) setOpened(true);
  }, []);

  useEffect(() => {
    const check = () => { document.activeElement?.blur(); lockStatus().then(show); };
    check();
    window.addEventListener('app:lock', check);
    return () => window.removeEventListener('app:lock', check);
  }, [show]);

  if (locked === null) return <Loader fullScreen />;
  return (
    <>
      {opened && <div inert={locked} style={{ display: 'contents', visibility: locked ? 'hidden' : undefined }}>{children}</div>}
      {locked && <LockScreen onChange={show} />}
    </>
  );
}
