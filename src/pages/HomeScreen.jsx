import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import SettingsModal from '../components/common/SettingsModal.jsx';
import ThemeToggle from '../components/common/ThemeToggle.jsx';
import ConfirmDialog from '../components/common/ConfirmDialog.jsx';
import { SyncLine } from '../components/common/SyncStatus.jsx';
import { useSyncState } from '../data.js';

const GRID_BG = {
  backgroundColor: 'var(--bg)',
  backgroundImage: 'linear-gradient(var(--grid-line) 1px,transparent 1px),linear-gradient(90deg,var(--grid-line) 1px,transparent 1px)',
  backgroundSize: '30px 30px',
};

const BoltIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M13 2 4 14h7l-1 8 9-12h-7z"/>
  </svg>
);

const LayersIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3 3 8l9 5 9-5z"/>
    <path d="M3 13l9 5 9-5"/>
  </svg>
);

const VaultIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z"/>
    <rect x="9" y="10.5" width="6" height="5" rx="1"/><path d="M10.5 10.5V9a1.5 1.5 0 0 1 3 0v1.5"/>
  </svg>
);

const TaskIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5"/><path d="M12 7.5V12l3 2"/><path d="m15.5 5.5 2 2 4-4"/>
  </svg>
);

const ArrowIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12h14M13 6l6 6-6 6"/>
  </svg>
);

export default function HomeScreen() {
  const navigate = useNavigate();
  const { account, signOut } = useAuth();
  const [settings, setSettings] = useState(false);
  const { waiting } = useSyncState();
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  return (
    <div className="min-h-screen flex flex-col" style={GRID_BG}>
      <div style={{ height: 3, background: 'linear-gradient(90deg,var(--accent),var(--accent-2) 55%,transparent)' }} />

      {/* Top nav bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '10px 20px', borderBottom: '1px solid var(--border-faint)' }}>
        <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12, color: 'var(--text-muted)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {account}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <button
            onClick={() => setSettings(true)}
            style={{ background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '4px 11px', color: 'var(--text-muted)', fontSize: 11, cursor: 'pointer', fontFamily: 'inherit' }}
          >
            Settings
          </button>
          <ThemeToggle />
          <button
            onClick={() => (waiting ? setConfirmSignOut(true) : signOut())}
            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: 11, cursor: 'pointer', fontFamily: 'inherit' }}
          >
            Sign out
          </button>
        </div>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center px-6 py-12">
        <div
          style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, letterSpacing: '0.3em', color: 'var(--accent)', marginBottom: 14 }}
        >
          // PERSONAL KNOWLEDGE WORKSPACE
        </div>

        <div
          style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 'clamp(36px,6vw,52px)', fontWeight: 700, letterSpacing: '-0.03em', color: 'var(--text)', lineHeight: 1.05, marginBottom: 40 }}
        >
          Notespace
        </div>

        <div className="grid grid-cols-2 gap-3 sm:gap-4 w-full max-w-xl">
          <button
            onClick={() => navigate('/simple')}
            className="text-left group flex flex-col justify-start"
            style={{
              border: '1px solid var(--border)',
              borderRadius: 8,
              padding: 18,
              background: 'var(--card-subtle)',
              cursor: 'pointer',
              transition: 'border-color 0.15s, background 0.15s',
            }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = 'rgba(124,108,255,.5)'; e.currentTarget.style.background = 'rgba(124,108,255,.06)'; }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--border)'; e.currentTarget.style.background = 'var(--card-subtle)'; }}
          >
            <div className="flex justify-between items-start">
              <span style={{ color: 'var(--accent)' }}><BoltIcon /></span>
              <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10, color: 'var(--text-label)' }}>01</span>
            </div>
            <div style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 17, fontWeight: 600, color: 'var(--text-2)', marginTop: 18 }}>Simple Mode</div>
            <div style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 12.5, color: 'var(--text-dim)', marginTop: 5, lineHeight: 1.45 }}>Quick notes. Fast jot-down &amp; store.</div>
            <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10, letterSpacing: '0.1em', color: 'var(--accent)', marginTop: 20, display: 'flex', alignItems: 'center', gap: 6 }}>
              ENTER <ArrowIcon />
            </div>
          </button>

          <button
            onClick={() => navigate('/sections')}
            className="text-left flex flex-col justify-start"
            style={{
              border: '1px solid var(--border)',
              borderRadius: 8,
              padding: 18,
              background: 'var(--card-subtle)',
              cursor: 'pointer',
              transition: 'border-color 0.15s, background 0.15s',
            }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = 'rgba(124,108,255,.5)'; e.currentTarget.style.background = 'rgba(124,108,255,.06)'; }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--border)'; e.currentTarget.style.background = 'var(--card-subtle)'; }}
          >
            <div className="flex justify-between items-start">
              <span style={{ color: 'var(--accent)' }}><LayersIcon /></span>
              <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10, color: 'var(--text-label)' }}>02</span>
            </div>
            <div style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 17, fontWeight: 600, color: 'var(--text-2)', marginTop: 18 }}>Section Mode</div>
            <div style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 12.5, color: 'var(--text-dim)', marginTop: 5, lineHeight: 1.45 }}>Nested pages, rich blocks, drawings.</div>
            <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10, letterSpacing: '0.1em', color: 'var(--accent)', marginTop: 20, display: 'flex', alignItems: 'center', gap: 6 }}>
              ENTER <ArrowIcon />
            </div>
          </button>

          <button
            onClick={() => navigate('/vault')}
            className="text-left flex flex-col justify-start"
            style={{
              border: '1px solid var(--border)',
              borderRadius: 8,
              padding: 18,
              background: 'var(--card-subtle)',
              cursor: 'pointer',
              transition: 'border-color 0.15s, background 0.15s',
            }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--vault-line)'; e.currentTarget.style.background = 'var(--vault-tint)'; }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--border)'; e.currentTarget.style.background = 'var(--card-subtle)'; }}
          >
            <div className="flex justify-between items-start">
              <span style={{ color: 'var(--vault)' }}><VaultIcon /></span>
              <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10, color: 'var(--text-label)' }}>03</span>
            </div>
            <div style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 17, fontWeight: 600, color: 'var(--text-2)', marginTop: 18 }}>Vault</div>
            <div style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 12.5, color: 'var(--text-dim)', marginTop: 5, lineHeight: 1.45 }}>Passwords and secrets, locked with your master password.</div>
            <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10, letterSpacing: '0.1em', color: 'var(--vault)', marginTop: 'auto', paddingTop: 20, display: 'flex', alignItems: 'center', gap: 6 }}>
              UNLOCK <ArrowIcon />
            </div>
          </button>

          <button
            onClick={() => navigate('/tasks')}
            className="text-left flex flex-col justify-start"
            style={{
              border: '1px solid var(--border)',
              borderRadius: 8,
              padding: 18,
              background: 'var(--card-subtle)',
              cursor: 'pointer',
              transition: 'border-color 0.15s, background 0.15s',
            }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--success-border)'; e.currentTarget.style.background = 'var(--success-bg)'; }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--border)'; e.currentTarget.style.background = 'var(--card-subtle)'; }}
          >
            <div className="flex justify-between items-start">
              <span style={{ color: 'var(--success)' }}><TaskIcon /></span>
              <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10, color: 'var(--text-label)' }}>04</span>
            </div>
            <div style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 17, fontWeight: 600, color: 'var(--text-2)', marginTop: 18 }}>To-Do</div>
            <div style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 12.5, color: 'var(--text-dim)', marginTop: 5, lineHeight: 1.45 }}>Tasks and routines, with a reminder on time.</div>
            <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10, letterSpacing: '0.1em', color: 'var(--success)', marginTop: 'auto', paddingTop: 20, display: 'flex', alignItems: 'center', gap: 6 }}>
              ENTER <ArrowIcon />
            </div>
          </button>
        </div>
      </div>

      <SyncLine />

      {confirmSignOut && (
        <ConfirmDialog
          title="Not in Google Drive yet"
          message={`${waiting} change${waiting === 1 ? ' is' : 's are'} only on this phone. Signing out deletes ${waiting === 1 ? 'it' : 'them'} for good.`}
          danger
          onConfirm={() => { setConfirmSignOut(false); signOut(); }}
          onCancel={() => setConfirmSignOut(false)}
        />
      )}
      {settings && <SettingsModal onClose={() => setSettings(false)} />}
    </div>
  );
}
