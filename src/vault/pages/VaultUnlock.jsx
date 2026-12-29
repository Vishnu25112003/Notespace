import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useVault } from '../VaultContext.jsx';
import Icon from '../components/Icon.jsx';
import { useToast } from '../components/Toast.jsx';

const SUB = {
  finger: 'Your passwords are encrypted. Confirm it’s you to open them.',
  password: 'Your passwords are encrypted. The master password opens them, also without internet.',
  recovery: 'Use the recovery key you saved when you created the Vault. After that you choose a new master password.',
};

export default function VaultUnlock() {
  const { canUseFinger, hasFinger, openWithFinger, openWithPassword, openWithRecovery } = useVault();
  const toast = useToast();
  const [mode, setMode] = useState(hasFinger ? 'finger' : 'password');
  const [password, setPassword] = useState('');
  const [turnOn, setTurnOn] = useState(true);
  const [recovery, setRecovery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const asked = useRef(false);
  const offerFinger = canUseFinger && !hasFinger;

  const run = useCallback(async fn => {
    setBusy(true); setError(null);
    try { await fn(); } catch (err) {
      if (err.message !== 'Cancelled') setError(err.message);
      if (err.code === 'GONE') setMode('password');
      setBusy(false);
    }
  }, []);
  const switchMode = next => { setError(null); setMode(next); };

  async function withPassword() {
    const problem = await openWithPassword(password, { fingerprint: offerFinger && turnOn });
    if (problem && problem !== 'Cancelled') toast(`Fingerprint is not on. ${problem}`, 8000);
  }

  // The fingerprint question comes up by itself, once
  useEffect(() => {
    if (mode !== 'finger') return undefined;
    const ask = () => {
      if (asked.current || document.hidden) return; // locked by leaving the app: ask on return
      asked.current = true;
      run(openWithFinger);
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => document.removeEventListener('visibilitychange', ask);
  }, [mode, openWithFinger, run]);

  return (
    <div className="v-center">
      <div className="v-card">
        <div className="v-panel">
          <div className="v-lockmark"><Icon name="lock" size={26} /></div>
          <h1 className="v-h1">Vault is locked</h1>
          <p className="v-sub" style={{ marginBottom: 22 }}>{SUB[mode]}</p>

          {mode === 'finger' && (
            <>
              <button type="button" className="v-btn primary lg block" disabled={busy} onClick={() => run(openWithFinger)}>
                <Icon name="fingerprint" size={20} /> {busy ? 'Waiting for your fingerprint…' : 'Open with fingerprint'}
              </button>
              <div className="v-divider">or</div>
              <button type="button" className="v-btn block" onClick={() => switchMode('password')}>Use the master password</button>
            </>
          )}

          {mode === 'password' && (
            <form onSubmit={e => { e.preventDefault(); run(withPassword); }}>
              <div className="v-field">
                <label className="v-label" htmlFor="unlock-pw">Master password</label>
                <input id="unlock-pw" className="v-input" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} />
              </div>
              {offerFinger && (
                <label className="v-check"><input type="checkbox" checked={turnOn} onChange={e => setTurnOn(e.target.checked)} /> Open with my fingerprint from now on</label>
              )}
              <button type="submit" className="v-btn primary lg block" disabled={busy || !password}>{busy ? 'Opening…' : 'Open'}</button>
              {hasFinger && (
                <div style={{ textAlign: 'center', marginTop: 12 }}><button type="button" className="v-linkbtn" onClick={() => switchMode('finger')}>Use fingerprint instead</button></div>
              )}
            </form>
          )}

          {mode === 'recovery' && (
            <form onSubmit={e => { e.preventDefault(); run(() => openWithRecovery(recovery)); }}>
              <div className="v-field">
                <label className="v-label" htmlFor="unlock-rec">Recovery key</label>
                <textarea id="unlock-rec" className="v-textarea mono" rows={3} value={recovery} onChange={e => setRecovery(e.target.value)} spellCheck={false} autoComplete="off" autoCapitalize="characters" placeholder="XXXX-XXXX-XXXX-…" style={{ minHeight: 0 }} />
              </div>
              <button type="submit" className="v-btn primary lg block" disabled={busy || !recovery.trim()}>{busy ? 'Opening…' : 'Open and set a new password'}</button>
              <div style={{ textAlign: 'center', marginTop: 12 }}><button type="button" className="v-linkbtn" onClick={() => switchMode('password')}>Back</button></div>
            </form>
          )}

          {error && <div className="v-error" role="alert">{error}</div>}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 14, gap: 12, flexWrap: 'wrap' }}>
          <Link to="/" className="v-linkbtn">Back to Notespace</Link>
          {mode !== 'recovery' && <button type="button" className="v-linkbtn" onClick={() => switchMode('recovery')}>Forgot the master password?</button>}
        </div>
      </div>
    </div>
  );
}
