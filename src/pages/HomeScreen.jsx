import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import SettingsModal from '../components/common/SettingsModal.jsx';
import ThemeToggle from '../components/common/ThemeToggle.jsx';
import ConfirmDialog from '../components/common/ConfirmDialog.jsx';
import { SyncLine } from '../components/common/SyncStatus.jsx';
import { useSyncState } from '../data.js';
import { openUpdate, useUpdate } from '../updates.js';

const LATER = 'ns_update_later'; // the version whose popup was answered: from then on only Settings offers it

const GRID_BG = {
  backgroundColor: 'var(--bg)',
  backgroundImage: 'linear-gradient(var(--grid-line) 1px,transparent 1px),linear-gradient(90deg,var(--grid-line) 1px,transparent 1px)',
  backgroundSize: '30px 30px',
};

const NoteIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>
  </svg>
);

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

// One place to go to, over the whole width
function Card({ to, icon, name, text, action = 'ENTER' }) {
  const navigate = useNavigate();
  return (
    <button
      onClick={() => navigate(to)}
      className="text-left flex items-center w-full"
      style={{
        gap: 16,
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
      <span style={{ color: 'var(--accent)', flexShrink: 0 }}>{icon}</span>
      <span style={{ flex: 1, minWidth: 0, fontFamily: "'Space Grotesk', sans-serif" }}>
        <span style={{ display: 'block', fontSize: 17, fontWeight: 600, color: 'var(--text-2)' }}>{name}</span>
        <span style={{ display: 'block', fontSize: 12.5, color: 'var(--text-dim)', marginTop: 4, lineHeight: 1.45 }}>{text}</span>
      </span>
      <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10, letterSpacing: '0.1em', color: 'var(--accent)', display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
        {action} <ArrowIcon />
      </span>
    </button>
  );
}

// The two kinds of notes
export function NotesScreen() {
  const navigate = useNavigate();
  return (
    <div className="min-h-screen flex flex-col" style={GRID_BG}>
      <div style={{ height: 3, background: 'linear-gradient(90deg,var(--accent),var(--accent-2) 55%,transparent)' }} />
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 16px', borderBottom: '1px solid var(--border-faint)' }}>
        <button onClick={() => navigate('/')} style={{ minHeight: 40, paddingRight: 12, fontFamily: "'JetBrains Mono', monospace", fontSize: 11, letterSpacing: '0.08em', color: 'var(--text-dim)', background: 'none', border: 'none', cursor: 'pointer' }}>
          <span aria-hidden="true">←</span> HOME
        </button>
        <ThemeToggle />
      </div>
      <main className="flex-1 w-full max-w-xl mx-auto px-6 py-8">
        <h1 style={{ margin: '0 0 24px', fontSize: 28, fontWeight: 700, letterSpacing: '-0.02em', color: 'var(--text)' }}>Notes</h1>
        <div className="flex flex-col gap-3">
          <Card to="/simple" icon={<BoltIcon />} name="Simple Mode" text="Quick notes. Fast jot-down & store." />
          <Card to="/sections" icon={<LayersIcon />} name="Section Mode" text="Nested pages, rich blocks, drawings." />
        </div>
      </main>
    </div>
  );
}

export default function HomeScreen() {
  const { account, signOut } = useAuth();
  const [settings, setSettings] = useState(false);
  const { waiting } = useSyncState();
  const update = useUpdate();
  const [later, setLater] = useState(() => Number(localStorage.getItem(LATER)));
  const answerUpdate = () => { localStorage.setItem(LATER, update); setLater(update); };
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
          style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 'clamp(36px,6vw,52px)', fontWeight: 700, letterSpacing: '-0.03em', color: 'var(--text)', lineHeight: 1.05, marginBottom: 40 }}
        >
          Notespace
        </div>

        <div className="flex flex-col gap-3 w-full max-w-xl">
          <Card to="/notes" icon={<NoteIcon />} name="Notes" text="Quick notes, and sections with pages and drawings." />
          <Card to="/vault" icon={<VaultIcon />} name="Vault" text="Passwords and secrets, locked with your master password." action="UNLOCK" />
          <Card to="/tasks" icon={<TaskIcon />} name="To-Do" text="Tasks and routines, with a reminder on time." />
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
      {update > 0 && update !== later && !settings && !confirmSignOut && (
        <ConfirmDialog
          title="New update available"
          message="Download the new Notespace from GitHub and install it. Your notes stay. You can also do this later in Settings."
          action="UPDATE"
          onConfirm={() => { answerUpdate(); openUpdate(); }}
          onCancel={answerUpdate}
        />
      )}
      {settings && <SettingsModal update={update} onClose={() => setSettings(false)} />}
    </div>
  );
}
