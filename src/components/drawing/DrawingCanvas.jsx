import { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import '@excalidraw/excalidraw/index.css';
import { addImage, getDrawing, updateDrawing } from '../../data.js';
import { useTheme } from '../../context/ThemeContext.jsx';
import { useBackClose } from '../../lib/platform.js';
import ConfirmDialog from '../common/ConfirmDialog.jsx';

// Fonts are copied next to the page at build time (vite.config.js), so drawing works offline
window.EXCALIDRAW_ASSET_PATH = '/';

const ExcalidrawLazy = lazy(() =>
  import('@excalidraw/excalidraw').then(m => ({ default: m.Excalidraw }))
);

const versionOf = elements => elements.map(el => `${el.id}:${el.version}`).join('|');

const PencilIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 20h9"/>
    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>
  </svg>
);

export default function DrawingCanvas({ drawingId, onClose, onSaved }) {
  const { theme } = useTheme();
  const [initialData, setInitialData] = useState(null);
  const [excalidrawAPI, setExcalidrawAPI] = useState(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const shown = useRef(null); // the drawing as last loaded or stored
  const savedVersion = useRef(null); // null until the drawing is on screen

  // The note underneath still has the cursor, which would open the phone keyboard over the drawing
  useEffect(() => { document.activeElement?.blur(); }, []);

  const load = useCallback(() => {
    if (!drawingId) return;
    setFailed(false);
    setLoading(true);
    getDrawing(drawingId)
      .then(d => {
        shown.current = { sceneData: d.sceneData };
        setInitialData(d.sceneData && Object.keys(d.sceneData).length > 0 ? d.sceneData : null);
        setLoading(false);
      })
      // Never show an empty canvas instead: saving that would wipe the real drawing
      .catch(() => { setFailed(true); setLoading(false); });
  }, [drawingId]);
  useEffect(() => { load(); }, [load]);

  const changed = useCallback(() => (
    !!excalidrawAPI && savedVersion.current !== null && versionOf(excalidrawAPI.getSceneElements()) !== savedVersion.current
  ), [excalidrawAPI]);

  const handleSave = useCallback(async () => {
    if (!excalidrawAPI || !drawingId) return false;
    setSaving(true);
    try {
      const elements = excalidrawAPI.getSceneElements();
      const appState = excalidrawAPI.getAppState();
      const files = excalidrawAPI.getFiles();
      const version = versionOf(elements);
      const used = new Set(elements.map(el => el.fileId));
      const sceneData = {
        elements,
        appState: { viewBackgroundColor: appState.viewBackgroundColor },
        files: Object.fromEntries(Object.entries(files).filter(([id]) => used.has(id))), // pictures inside the drawing
      };
      await updateDrawing(drawingId, { sceneData }, shown.current);
      shown.current = { sceneData };

      const { exportToBlob } = await import('@excalidraw/excalidraw');
      const blob = await exportToBlob({ elements, mimeType: 'image/png', appState, files });
      const exportUrl = await addImage(blob);
      await updateDrawing(drawingId, { exportUrl });
      window.dispatchEvent(new CustomEvent('drawing-saved', {
        detail: { drawingId, exportUrl },
      }));
      savedVersion.current = version;
      if (onSaved) onSaved(exportUrl);
      return true;
    } catch (e) {
      console.error('Drawing save error:', e);
      alert('Could not save the drawing. Please try again.');
      return false;
    } finally {
      setSaving(false);
    }
  }, [excalidrawAPI, drawingId, onSaved]);

  // Back must not throw a drawing away
  useBackClose(async () => { if (!saving && (!changed() || await handleSave())) onClose(); });

  // Leaving the app: Android may close it without asking, so the drawing is stored now
  useEffect(() => {
    const onHide = () => { if (document.hidden && !saving && changed()) handleSave(); };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [saving, changed, handleSave]);

  // Excalidraw reports the drawing as loaded with its first change
  const handleChange = useCallback((elements, appState) => {
    if (savedVersion.current === null && !appState.isLoading) savedVersion.current = versionOf(elements.filter(el => !el.isDeleted));
  }, []);

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', flexDirection: 'column', background: 'var(--bg)' }}>
      {/* Header */}
      <div
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          flexWrap: 'wrap', gap: 8,
          padding: '10px 14px', flexShrink: 0,
          borderBottom: '1px solid var(--border-faint)',
        }}
      >
        <span style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 16, fontWeight: 700, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 9 }}>
          <span style={{ color: 'var(--accent)' }}><PencilIcon /></span>
          Drawing
        </span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontFamily: "'JetBrains Mono', monospace", fontSize: 11, letterSpacing: '0.06em', fontWeight: 600 }}>
          <button
            onClick={handleSave}
            disabled={saving || failed}
            style={{ padding: '8px 12px', borderRadius: 7, border: 'none', background: 'var(--accent)', color: 'var(--accent-fg)', cursor: saving ? 'not-allowed' : 'pointer', opacity: saving ? 0.5 : 1, whiteSpace: 'nowrap' }}
          >{saving ? 'SAVING…' : 'SAVE'}</button>
          <button
            onClick={async () => { const ok = await handleSave(); if (ok) onClose(); }}
            disabled={saving || failed}
            style={{ padding: '8px 12px', borderRadius: 7, border: 'none', background: 'var(--accent)', color: 'var(--accent-fg)', cursor: saving ? 'not-allowed' : 'pointer', opacity: saving ? 0.5 : 1, whiteSpace: 'nowrap' }}
          >SAVE &amp; CLOSE</button>
          <button
            onClick={() => (changed() ? setConfirmClose(true) : onClose())}
            style={{ padding: '8px 12px', borderRadius: 7, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-mid)', cursor: 'pointer', whiteSpace: 'nowrap' }}
          >CLOSE</button>
        </div>
      </div>

      {/* Canvas */}
      <div style={{ width: '100%', flex: 1, minHeight: 0, position: 'relative' }}>
        {failed ? (
          <div role="alert" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, height: '100%', padding: 20, textAlign: 'center', fontFamily: "'Space Grotesk', sans-serif", fontSize: 14, color: 'var(--text-muted)' }}>
            Could not open this drawing. It was not changed.
            <button
              onClick={load}
              style={{ padding: '9px 16px', borderRadius: 7, border: 'none', background: 'var(--accent)', color: 'var(--accent-fg)', cursor: 'pointer', fontFamily: "'JetBrains Mono', monospace", fontSize: 11, letterSpacing: '0.06em', fontWeight: 600 }}
            >TRY AGAIN</button>
          </div>
        ) : loading ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', fontFamily: "'JetBrains Mono', monospace", fontSize: 11, color: 'var(--text-label)' }}>
            LOADING CANVAS…
          </div>
        ) : (
          <Suspense fallback={
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', fontFamily: "'JetBrains Mono', monospace", fontSize: 11, color: 'var(--text-label)' }}>
              LOADING…
            </div>
          }>
            <ExcalidrawLazy
              excalidrawAPI={(api) => setExcalidrawAPI(api)}
              initialData={initialData}
              theme={theme}
              onChange={handleChange}
            />
          </Suspense>
        )}
      </div>

      {confirmClose && (
        <ConfirmDialog
          title="Close without saving?"
          message="Your last changes to this drawing will be lost."
          danger
          onConfirm={onClose}
          onCancel={() => setConfirmClose(false)}
        />
      )}
    </div>
  );
}
