import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { useVault } from '../VaultContext.jsx';
import Icon from '../components/Icon.jsx';
import StrengthMeter from '../components/StrengthMeter.jsx';
import RecoveryKey from '../components/RecoveryKey.jsx';
import { newRecoveryKey } from '../crypto/recovery.js';
import { toB64, wipe } from '../crypto/encoding.js';
import { rememberFingerprint } from '../lib/device.js';

const MIN_LENGTH = 10;

export default function VaultSetup() {
  const { account } = useAuth();
  const { checkDrive, setUp, enter, refresh, duringCeremony, canUseFinger } = useVault();
  const [step, setStep] = useState(1);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [score, setScore] = useState(-1);
  const [recovery] = useState(newRecoveryKey);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const made = useRef(null); // { raw, id }: the raw key only exists until this screen closes

  useEffect(() => () => { if (made.current) wipe(made.current.raw); }, []);

  const onScore = useCallback(s => setScore(s), []);
  const lastGroup = recovery.text.split('-').pop();
  const saved = typed.trim().toUpperCase() === lastGroup;
  const ok = password.length >= MIN_LENGTH && score >= 3 && password === confirm;

  async function run(fn) {
    setBusy(true); setError(null);
    try { await fn(); } catch (err) { if (err.message !== 'Cancelled') setError(err.message || String(err)); } finally { setBusy(false); }
  }
  const open = async () => { const { raw, id } = made.current; made.current = null; await enter(raw, id); };
  const create = () => run(async () => {
    made.current = await setUp(password, recovery);
    wipe(recovery.bytes);
    setPassword(''); setConfirm('');
    if (canUseFinger) setStep(3); else await open();
  });
  const finish = finger => run(async () => {
    if (finger) await duringCeremony(() => rememberFingerprint(made.current.id, toB64(made.current.raw)));
    await open();
    await refresh();
  });

  const steps = canUseFinger ? 3 : 2;
  return (
    <div className="v-center">
      <div className="v-card">
        <div className="v-steps" role="img" aria-label={`Step ${step} of ${steps}`}>
          {Array.from({ length: steps }, (_, n) => <span key={n} data-on={n < step} />)}
        </div>

        {step === 1 && (
          <form className="v-panel" onSubmit={e => { e.preventDefault(); if (ok) run(async () => { await checkDrive(); setStep(2); }); }}>
            <div className="v-lockmark"><Icon name="shield" size={26} /></div>
            <h1 className="v-h1">Create your Vault</h1>
            <p className="v-sub" style={{ marginBottom: 22 }}>
              Choose a master password. It locks everything on this phone before it goes to your Google Drive, so not even Google can read it.
            </p>
            <div className="v-field">
              <label className="v-label" htmlFor="setup-pw">Master password</label>
              <input id="setup-pw" className="v-input" type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} />
              <StrengthMeter password={password} userInputs={[account, 'notespace', 'vault']} onScore={onScore} />
              {password && password.length < MIN_LENGTH && <div className="v-hint">At least {MIN_LENGTH} characters.</div>}
            </div>
            <div className="v-field">
              <label className="v-label" htmlFor="setup-pw2">Type it again</label>
              <input id="setup-pw2" className="v-input" type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} aria-invalid={!!confirm && confirm !== password} />
              {confirm && confirm !== password && <div className="v-error">The two passwords don't match.</div>}
            </div>
            <button type="submit" className="v-btn primary lg block" disabled={busy || !ok}>{busy ? 'Checking your Google Drive…' : 'Continue'}</button>
            {password && score > -1 && score < 3 && <p className="v-hint" style={{ textAlign: 'center' }}>Needs to be at least “Strong”. Try a few unrelated words.</p>}
          </form>
        )}

        {step === 2 && (
          <form className="v-panel" onSubmit={e => { e.preventDefault(); if (saved && !busy) create(); }}>
            <h1 className="v-h1">Save your recovery key</h1>
            <p className="v-sub" style={{ marginBottom: 14 }}>If you forget the master password, this key is the only other way in. Print it or write it down, and keep it away from this phone.</p>
            <div className="v-banner danger" style={{ marginBottom: 16 }}><Icon name="warning" /><span><strong>If you lose both the master password and this key, your passwords are gone.</strong> Nobody can open the Vault then: not us, and not Google.</span></div>
            <RecoveryKey text={recovery.text} />
            <div className="v-field" style={{ marginTop: 22 }}>
              <label className="v-label" htmlFor="setup-group">To confirm you saved it, type the last 4 characters</label>
              <input id="setup-group" className="v-input mono" value={typed} onChange={e => setTyped(e.target.value)} maxLength={4} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXX" style={{ maxWidth: 140, textTransform: 'uppercase' }} />
            </div>
            <button type="submit" className="v-btn primary lg block" disabled={busy || !saved}>{busy ? 'Creating…' : 'Create the Vault'}</button>
            <div style={{ textAlign: 'center', marginTop: 10 }}>
              <button type="button" className="v-linkbtn" onClick={() => setStep(1)} disabled={busy}>Back</button>
            </div>
          </form>
        )}

        {step === 3 && (
          <div className="v-panel">
            <div className="v-lockmark"><Icon name="fingerprint" size={28} /></div>
            <h1 className="v-h1">Open it with your fingerprint?</h1>
            <p className="v-sub" style={{ marginBottom: 22 }}>Then you need the master password only on a new phone, or when the fingerprints on this phone change.</p>
            <button type="button" className="v-btn primary lg block" disabled={busy} onClick={() => finish(true)}>
              <Icon name="fingerprint" size={20} /> {busy ? 'Waiting for your fingerprint…' : 'Use my fingerprint'}
            </button>
            <button type="button" className="v-btn lg block" style={{ marginTop: 10 }} disabled={busy} onClick={() => finish(false)}>Not now</button>
          </div>
        )}

        {error && <div className="v-error" role="alert">{error}</div>}
        {step === 1 && <p className="v-hint" style={{ textAlign: 'center', marginTop: 16 }}><Link to="/" style={{ color: 'inherit' }}>Back to Notespace</Link></p>}
      </div>
    </div>
  );
}
