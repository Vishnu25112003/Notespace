import { useCallback, useState } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useVault } from '../VaultContext.jsx';
import Icon from '../components/Icon.jsx';
import Dialog from '../components/Dialog.jsx';
import StrengthMeter from '../components/StrengthMeter.jsx';
import RecoveryKey from '../components/RecoveryKey.jsx';
import { useToast } from '../components/Toast.jsx';
import ImportExport from './settings/ImportExport.jsx';
import CategoriesEditor from './settings/CategoriesEditor.jsx';

function PasswordPrompt({ title, why, action = 'Continue', onSubmit, onClose }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  return (
    <Dialog title={title} onClose={onClose}>
      <form onSubmit={async e => { e.preventDefault(); setBusy(true); setError(null); try { await onSubmit(password); } catch (err) { if (err.message !== 'Cancelled') setError(err.message); setBusy(false); } }}>
        <p className="v-sub" style={{ marginTop: 0, marginBottom: 14 }}>{why}</p>
        <label className="v-label" htmlFor="pp-pw">Master password</label>
        <input id="pp-pw" className="v-input" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} data-autofocus />
        {error && <div className="v-error" role="alert">{error}</div>}
        <div className="v-dialog-foot">
          <button type="button" className="v-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="v-btn primary" disabled={busy || !password}>{busy ? 'Working…' : action}</button>
        </div>
      </form>
    </Dialog>
  );
}

export function ChangePasswordForm({ forced = false, onDone }) {
  const { account } = useAuth();
  const { changePassword } = useVault();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [score, setScore] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const onScore = useCallback(s => setScore(s), []);
  const ok = next.length >= 10 && score >= 3 && next === confirm && (forced || current);

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      await changePassword(current, next);
      setCurrent(''); setNext(''); setConfirm('');
      onDone?.();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit}>
      {!forced && (
        <div className="v-field">
          <label className="v-label" htmlFor="cp-cur">Current master password</label>
          <input id="cp-cur" className="v-input" type="password" autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} />
        </div>
      )}
      <div className="v-grid-2">
        <div className="v-field">
          <label className="v-label" htmlFor="cp-new">New master password</label>
          <input id="cp-new" className="v-input" type="password" autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} autoFocus={forced} />
          <StrengthMeter password={next} userInputs={[account, 'notespace', 'vault']} onScore={onScore} />
        </div>
        <div className="v-field">
          <label className="v-label" htmlFor="cp-new2">Type it again</label>
          <input id="cp-new2" className="v-input" type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} aria-invalid={!!confirm && confirm !== next} />
          {confirm && confirm !== next && <div className="v-error">Doesn't match.</div>}
        </div>
      </div>
      {error && <div className="v-error" role="alert">{error}</div>}
      <button type="submit" className="v-btn primary" disabled={busy || !ok}>{busy ? 'Changing…' : 'Change master password'}</button>
    </form>
  );
}

const gap = { marginBottom: 16 };

export default function SettingsPage() {
  const { minutes, changeMinutes, canUseFinger, hasFinger, turnOnFinger, turnOffFinger, changeRecovery, ensureVerified, deleteVault, lock } = useVault();
  const toast = useToast();
  const [prompt, setPrompt] = useState(null); // 'finger' | 'recovery'
  const [newKey, setNewKey] = useState(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteText, setDeleteText] = useState('');
  const [changed, setChanged] = useState(false);

  async function confirmDelete() {
    setDeleteOpen(false);
    try {
      await ensureVerified('Delete the whole Vault', { passwordOnly: true });
      await deleteVault();
    } catch (err) { if (err.message !== 'Cancelled') toast(err.message); }
  }

  return (
    <div className="v-narrow" style={{ margin: '0 auto' }}>
      <div className="v-page-head"><h1 className="v-h1">Vault settings</h1></div>

      <section className="v-panel" style={gap} aria-labelledby="s-lock">
        <div className="v-section">
          <h2 className="v-h2" id="s-lock">Auto-lock</h2>
          <p className="v-hint" style={{ marginTop: 0 }}>The Vault also locks as soon as you leave it or switch to another app.</p>
          <div className="v-chips" role="group" aria-label="Lock when not used for" style={{ marginTop: 10 }}>
            {[1, 5, 15, 30].map(m => (
              <button key={m} type="button" className="v-chip" aria-pressed={minutes === m} onClick={() => changeMinutes(m)}>{m} min</button>
            ))}
          </div>
          <button type="button" className="v-btn" style={{ marginTop: 14 }} onClick={() => lock()}><Icon name="lock" size={16} /> Lock now</button>
        </div>
      </section>

      {canUseFinger && (
        <section className="v-panel" style={gap} aria-labelledby="s-finger">
          <div className="v-section">
            <h2 className="v-h2" id="s-finger">Fingerprint</h2>
            <p className="v-hint" style={{ marginTop: 0 }}>{hasFinger ? 'Your fingerprint opens the Vault on this phone.' : 'Open the Vault on this phone with your fingerprint instead of the master password.'} The phone's PIN never opens it.</p>
            {hasFinger
              ? <button type="button" className="v-btn" style={{ marginTop: 10 }} onClick={() => turnOffFinger().then(() => toast('Fingerprint turned off'), err => toast(err.message))}>Turn off</button>
              : <button type="button" className="v-btn primary" style={{ marginTop: 10 }} onClick={() => setPrompt('finger')}><Icon name="fingerprint" size={16} /> Turn on</button>}
          </div>
        </section>
      )}

      <section className="v-panel" style={gap} aria-labelledby="s-pw">
        <div className="v-section">
          <h2 className="v-h2" id="s-pw">Master password</h2>
          <p className="v-hint" style={{ marginTop: 0, marginBottom: 14 }}>The new one is needed on all your phones. Your fingerprint and recovery key keep working.</p>
          {changed ? <p className="v-hint" style={{ color: 'var(--success)' }}><Icon name="check" size={15} /> Master password changed.</p> : <ChangePasswordForm onDone={() => { setChanged(true); toast('Master password changed'); }} />}
        </div>
        <div className="v-section">
          <h2 className="v-h2">Recovery key</h2>
          <p className="v-hint" style={{ marginTop: 0 }}>Make a new one if yours is lost or someone may have seen it. The old key stops working.</p>
          <button type="button" className="v-btn" style={{ marginTop: 10 }} onClick={() => setPrompt('recovery')}>Create a new recovery key</button>
        </div>
      </section>

      <section className="v-panel" style={gap}><CategoriesEditor /></section>
      <section className="v-panel" style={gap} aria-label="Import and export"><ImportExport /></section>

      <section className="v-panel" style={gap} aria-labelledby="s-limits">
        <div className="v-section">
          <h2 className="v-h2" id="s-limits">What the Vault can't protect</h2>
          <ul style={{ margin: '8px 0 0', paddingLeft: 18, listStyle: 'disc', color: 'var(--text-muted)', fontSize: 14, lineHeight: 1.6 }}>
            <li>Without the master password and the recovery key nobody can open it on a new phone: not you, not us, not Google.</li>
            <li>Your keyboard can keep its own copy of what you copy, for example Gboard's clipboard history.</li>
            <li>An unencrypted CSV stays where you saved it until you delete it.</li>
            <li>It can't protect against someone who controls this phone while the Vault is open.</li>
            <li>It uses well-known methods (AES-256-GCM, Argon2id), but no outside expert has checked this app.</li>
          </ul>
        </div>
      </section>

      <section className="v-panel" style={{ marginBottom: 32, borderColor: 'var(--error-border)' }} aria-labelledby="s-danger">
        <div className="v-section">
          <h2 className="v-h2" id="s-danger">Delete the Vault</h2>
          <p className="v-hint" style={{ marginTop: 0 }}>Deletes every item and category here, in Google Drive and on your other phones. Your notes stay.</p>
          <button type="button" className="v-btn danger" style={{ marginTop: 10 }} onClick={() => { setDeleteText(''); setDeleteOpen(true); }}>Delete the Vault…</button>
        </div>
      </section>

      {prompt === 'finger' && (
        <PasswordPrompt title="Turn on fingerprint" onClose={() => setPrompt(null)} why="Your master password is needed once. After that your fingerprint opens the Vault on this phone."
          onSubmit={async password => { await turnOnFinger(password); setPrompt(null); toast('Your fingerprint now opens the Vault'); }} />
      )}
      {prompt === 'recovery' && (
        <PasswordPrompt title="New recovery key" action="Create" onClose={() => setPrompt(null)} why="Enter your master password to make a new recovery key."
          onSubmit={async password => { const key = await changeRecovery(password); setPrompt(null); setNewKey(key); }} />
      )}
      {newKey && (
        <Dialog title="Your new recovery key" footer={<button type="button" className="v-btn primary" onClick={() => setNewKey(null)}>I've saved it</button>}>
          <p className="v-sub" style={{ marginTop: 0, marginBottom: 12 }}>Save it now. It won't be shown again, and the old one no longer works.</p>
          <RecoveryKey text={newKey} />
        </Dialog>
      )}
      {deleteOpen && (
        <Dialog title="Delete the whole Vault?" onClose={() => setDeleteOpen(false)}
          footer={<><button type="button" className="v-btn" onClick={() => setDeleteOpen(false)}>Cancel</button><button type="button" className="v-btn danger solid" disabled={deleteText.trim().toUpperCase() !== 'DELETE'} onClick={confirmDelete}>Delete forever</button></>}>
          <div className="v-banner danger" style={{ margin: '8px 0 14px' }}><Icon name="warning" /><span>This can't be undone. Make an encrypted backup first if you might want anything back.</span></div>
          <label className="v-label" htmlFor="del-confirm">Type DELETE to confirm</label>
          <input id="del-confirm" className="v-input mono" value={deleteText} onChange={e => setDeleteText(e.target.value)} autoComplete="off" data-autofocus />
        </Dialog>
      )}
    </div>
  );
}
