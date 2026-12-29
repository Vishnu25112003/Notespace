import { useEffect, useRef, useState } from 'react';
import Dialog from './Dialog.jsx';
import Icon from './Icon.jsx';
import { useVault } from '../VaultContext.jsx';

// Shown when reveal/copy/delete/export needs a fresh check. The fingerprint if it is on, else the master password.
export default function ReverifyDialog() {
  const { reverify, cancelVerify, verifyWithPassword, verifyWithFinger, hasFinger } = useVault();
  const canUseFinger = hasFinger && !reverify?.passwordOnly;
  const [usePassword, setUsePassword] = useState(!canUseFinger);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  // The fingerprint question comes up by itself
  const asked = useRef(false);
  useEffect(() => {
    if (!usePassword && !asked.current) { asked.current = true; run(verifyWithFinger); }
  });

  if (!reverify) return null;

  async function run(fn) {
    setBusy(true); setError(null);
    try { await fn(); setPassword(''); } catch (err) {
      if (err.message !== 'Cancelled') setError(err.message);
      if (err.code === 'GONE') setUsePassword(true);
    } finally { setBusy(false); }
  }

  return (
    <Dialog title="Confirm it's you" onClose={cancelVerify} describedBy="reverify-why">
      <p id="reverify-why" className="v-sub" style={{ marginTop: 0, marginBottom: 18 }}>
        {reverify.reason || 'This action'} needs a fresh check.
        {!reverify.passwordOnly && ' You won’t be asked again for 60 seconds.'}
      </p>
      {!usePassword ? (
        <>
          <button type="button" className="v-btn primary lg block" disabled={busy} onClick={() => run(verifyWithFinger)} data-autofocus>
            <Icon name="fingerprint" size={20} /> {busy ? 'Waiting for your fingerprint…' : 'Use fingerprint'}
          </button>
          <div style={{ textAlign: 'center', marginTop: 12 }}>
            <button type="button" className="v-linkbtn" onClick={() => setUsePassword(true)}>Use master password instead</button>
          </div>
        </>
      ) : (
        <form onSubmit={e => { e.preventDefault(); run(() => verifyWithPassword(password)); }}>
          <label className="v-label" htmlFor="reverify-pw">Master password</label>
          <input id="reverify-pw" className="v-input" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} data-autofocus aria-invalid={!!error} />
          <button type="submit" className="v-btn primary block lg" style={{ marginTop: 14 }} disabled={busy || !password}>
            {busy ? 'Checking…' : 'Confirm'}
          </button>
          {canUseFinger && (
            <div style={{ textAlign: 'center', marginTop: 12 }}>
              <button type="button" className="v-linkbtn" onClick={() => setUsePassword(false)}>Use fingerprint instead</button>
            </div>
          )}
        </form>
      )}
      {error && <div className="v-error" role="alert">{error}</div>}
    </Dialog>
  );
}
