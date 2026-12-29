import { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { explain } from '../google.js';

export default function SignIn() {
  const { signIn } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function start() {
    setBusy(true);
    setError('');
    try { await signIn(); } catch (e) {
      console.error(e);
      setError(explain(e));
      setBusy(false);
    }
  }

  return (
    <main style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px 16px' }}>
      <div style={{ width: '100%', maxWidth: 420, padding: '40px 24px', background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: 'var(--text)' }}>Notespace</h1>
        <p style={{ margin: '8px 0 28px', fontSize: 14, lineHeight: 1.5, color: 'var(--text-muted)' }}>Your notes stay on this phone and in your own Google Drive.</p>
        <button
          disabled={busy}
          onClick={start}
          style={{ width: '100%', minHeight: 48, padding: 12, fontFamily: 'inherit', fontSize: 15, fontWeight: 600, color: 'var(--accent-fg)', background: 'var(--accent)', border: 'none', borderRadius: 8, opacity: busy ? 0.6 : 1 }}
        >{busy ? 'Please wait…' : 'Continue with Google'}</button>
        <div role="alert" style={error ? { marginTop: 16, padding: '10px 12px', fontSize: 14, lineHeight: 1.5, color: 'var(--error)', background: 'var(--error-bg)', border: '1px solid var(--error-border)', borderRadius: 6, overflowWrap: 'anywhere' } : undefined}>{error}</div>
      </div>
    </main>
  );
}
