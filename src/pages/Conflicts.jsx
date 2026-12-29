// The same note was changed in two places before syncing : the person chooses
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { conflicts, resolveConflict, useSynced } from '../data.js';
import { imageUrl } from '../store.js';
import { flattenTipTap } from '../lib/flattenTipTap.js';
import { mergeParts, wordChanges } from '../lib/merge.js';
import Editor from '../components/editor/Editor.jsx';
import Loader from '../components/common/Loader.jsx';
import ThemeToggle from '../components/common/ThemeToggle.jsx';

const MONO = "'JetBrains Mono', monospace";
const KIND = { notes: 'NOTE', pages: 'PAGE', sections: 'SECTION', drawings: 'DRAWING', vault: 'VAULT' };
const nameOf = c => (c.kind === 'drawings' ? 'Drawing' : c.kind === 'vault' ? 'An item in the Vault' : c.title || 'Untitled');
const when = t => (t ? new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).toUpperCase() : '');

const Button = ({ primary, ...props }) => (
  <button {...props} style={{ padding: '11px 14px', borderRadius: 7, border: primary ? '1px solid transparent' : '1px solid var(--border)', background: primary ? 'var(--accent)' : 'var(--card-subtle)', color: primary ? 'var(--accent-fg)' : 'var(--text-mid)', cursor: props.disabled ? 'not-allowed' : 'pointer', opacity: props.disabled ? 0.5 : 1, fontFamily: MONO, fontSize: 11, letterSpacing: '0.06em', fontWeight: 600, whiteSpace: 'nowrap' }} />
);
const Label = ({ children, color = 'var(--text-dim)', as: Tag = 'div' }) => <Tag style={{ fontFamily: MONO, fontSize: 10, letterSpacing: '0.1em', fontWeight: 500, color, margin: 0 }}>{children}</Tag>;
const Hint = ({ children, ...props }) => <p {...props} style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: 'var(--text-muted)' }}>{children}</p>;

function Screen({ back, backLabel, title, children }) {
  const navigate = useNavigate();
  return (
    <div className="min-h-screen flex flex-col" style={{ background: 'var(--bg)' }}>
      <div style={{ height: 3, background: 'linear-gradient(90deg,var(--accent),var(--accent-2) 55%,transparent)' }} />
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderBottom: '1px solid var(--border-faint)' }}>
        <button onClick={() => navigate(back)} style={{ fontFamily: MONO, fontSize: 11, letterSpacing: '0.08em', color: 'var(--text-dim)', background: 'none', border: 'none', cursor: 'pointer', padding: '6px 0' }}>← {backLabel}</button>
        <ThemeToggle />
      </div>
      <main style={{ width: '100%', maxWidth: 900, margin: '0 auto', padding: '20px 16px 32px', display: 'flex', flexDirection: 'column', gap: 16, flex: 1 }}>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, letterSpacing: '-0.02em', color: 'var(--text)', overflowWrap: 'anywhere' }}>{title}</h1>
        {children}
      </main>
    </div>
  );
}

export function ConflictList() {
  const navigate = useNavigate();
  const [items, setItems] = useState(null);
  const load = () => conflicts().then(setItems);
  useEffect(() => { load(); }, []);
  useSynced(load);
  if (!items) return <Loader fullScreen />;
  const row = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, width: '100%', textAlign: 'left', padding: 14, borderRadius: 10, background: 'var(--card)', border: '1px solid var(--border)', color: 'var(--text)', fontSize: 15, fontFamily: 'inherit' };
  return (
    <Screen back="/" backLabel="HOME" title="Changed in two places">
      {items.length === 0
        ? <Hint>Nothing to choose. If a note is changed on two phones before they sync, it waits here for you.</Hint>
        : <Hint>These were changed on this phone and on another one. Everything else keeps syncing.</Hint>}
      {items.map(c => (
        <button key={c.id} onClick={() => navigate(c.kind === 'vault' ? '/vault' : `/conflicts/${c.id}`)} style={{ ...row, cursor: 'pointer' }}>
          <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{nameOf(c)}<Label>{KIND[c.kind]} · GOOGLE DRIVE {when(c.online.updatedAt)}</Label></span>
          <Label as="span" color="var(--accent)">CHOOSE →</Label>
        </button>
      ))}
    </Screen>
  );
}

const PICTURES = { imageBlock: 'src', drawingBlock: 'exportUrl' };
const textOf = blocks => blocks.map(b => (/List$/.test(b.type) ? (b.content || []).map(i => `• ${flattenTipTap(i)}`).join('\n') : flattenTipTap(b))).join('\n');

// One version of a part, compared with what both came from: removed words in red, added ones in green
function Changes({ base, blocks }) {
  const pictures = list => list.filter(b => b.type in PICTURES).map(b => b.attrs[PICTURES[b.type]]);
  const [before, after] = [textOf(base), textOf(blocks)];
  const gone = pictures(base).filter(p => !pictures(blocks).includes(p));
  const words = wordChanges(before, after);
  return (
    <span style={{ display: 'block', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 15, lineHeight: 1.55, color: 'var(--text-body)' }}>
      {words.map(([text, kind], i) => (kind === 'same' ? text
        : kind === 'removed' ? <del key={i} style={{ color: 'var(--error)', background: 'var(--error-bg)', marginRight: 3 }}>{text}</del>
          : <ins key={i} style={{ color: 'var(--success)', background: 'var(--success-bg)', textDecoration: 'none' }}>{text}</ins>))}
      {pictures(blocks).map((src, i) => (src
        ? <img key={i} src={imageUrl(src)} alt="In this version" style={{ display: 'block', maxHeight: 120, maxWidth: '100%', marginTop: 6, borderRadius: 6, border: `1px solid ${pictures(base).includes(src) ? 'var(--border)' : 'var(--success)'}` }} />
        : <Label key={i}>DRAWING</Label>))}
      {gone.length > 0 && <Label color="var(--error)">{gone.length} PICTURE{gone.length > 1 ? 'S' : ''} REMOVED</Label>}
      {blocks.length === 0 && <Label color="var(--error)">{base.length ? 'REMOVED' : 'NOTHING HERE'}</Label>}
      {before === after && blocks.length > 0 && !pictures(blocks).length && <Label>{JSON.stringify(base) === JSON.stringify(blocks) ? 'NOT CHANGED' : 'ONLY THE STYLE CHANGED'}</Label>}
    </span>
  );
}

function Choice({ chosen, onClick, label, children }) {
  return (
    <button aria-pressed={chosen} onClick={onClick} style={{ textAlign: 'left', fontFamily: 'inherit', cursor: 'pointer', padding: 12, borderRadius: 10, minWidth: 0, background: 'var(--card)', border: `1px solid ${chosen ? 'var(--accent)' : 'var(--border)'}`, boxShadow: chosen ? '0 0 0 1px var(--accent)' : 'none', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <Label as="span" color={chosen ? 'var(--accent)' : undefined}>{chosen ? '● ' : '○ '}{label}</Label>
      {children}
    </button>
  );
}

const words = text => (text ? [{ type: 'paragraph', content: [{ type: 'text', text }] }] : []);
const blocksOf = version => version.content?.content || [];

export function ConflictView() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [c, setC] = useState(null);
  const [picks, setPicks] = useState([]);
  const [preview, setPreview] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const next = (await conflicts()).find(x => x.id === id);
    if (!next) return navigate('/conflicts', { replace: true });
    if (c && c.stamp === next.stamp) return;
    const title = mergeParts(...[next.base, next.mine, next.online].map(v => words(v.title)));
    const body = mergeParts(...[next.base, next.mine, next.online].map(blocksOf));
    const parts = next.kind === 'drawings' ? [] : [...title.map(p => ({ ...p, field: 'title' })), ...body.map(p => ({ ...p, field: 'content' }))];
    if (c) { setMessage('It was changed again. Please look once more.'); setPreview(false); }
    setC({ ...next, parts });
    setPicks(parts.map(p => p.pick));
  };
  useEffect(() => { load(); }, []);
  useSynced(ids => { if (ids.has(id) && !busy) load(); });
  if (!c) return <Loader fullScreen />;

  const merged = field => c.parts.flatMap((p, i) => (p.field === field ? p[picks[i]] : []));
  const result = () => ({ title: flattenTipTap({ content: merged('title') }) || c.online.title, content: { ...(c.mine.content?.type ? c.mine.content : c.online.content), content: merged('content') } });
  const finish = async (chosen, both) => {
    setBusy(true);
    try {
      await resolveConflict(id, c.stamp, chosen, both);
      navigate((await conflicts()).length ? '/conflicts' : c.kind === 'notes' ? `/simple/${id}` : '/conflicts', { replace: true });
    } catch (e) {
      if (e === 'Changed again') await load();
      else setMessage('Could not save your choice. Please try again.');
      setBusy(false);
    }
  };
  const open = c.parts.map((p, i) => [p, i]).filter(([p]) => !p.same);
  const undecided = open.filter(([, i]) => !picks[i]).length;
  const alone = { mine: c.kind === 'sections' ? { title: c.mine.title } : c.mine, online: c.online };

  if (preview) return (
    <Screen back="/conflicts" backLabel="CONFLICTS" title={result().title}>
      <Label>PREVIEW · NOT SAVED YET</Label>
      <Editor content={result().content} editable={false} />
      <div style={{ display: 'flex', gap: 9, justifyContent: 'flex-end' }}>
        <Button onClick={() => setPreview(false)}>BACK</Button>
        <Button primary disabled={busy} onClick={() => finish(result())}>SAVE</Button>
      </div>
    </Screen>
  );

  return (
    <Screen back="/conflicts" backLabel="CONFLICTS" title={c.kind === 'drawings' ? 'Drawing' : c.mine.title || 'Untitled'}>
      <Hint>Changed on this phone ({when(c.mine.updatedAt)}) and on another one ({when(c.online.updatedAt)}). What you do not choose is deleted.</Hint>
      {message && <Hint role="alert">{message}</Hint>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 9 }}>
        <Button disabled={busy} onClick={() => finish(alone.mine)}>KEEP MINE</Button>
        <Button disabled={busy} onClick={() => finish(alone.online)}>KEEP THE OTHER</Button>
        {c.kind !== 'sections' && <Button disabled={busy} onClick={() => finish({}, true)}>KEEP BOTH</Button>}
      </div>
      {c.kind === 'drawings' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {[['THIS PHONE', c.mine], ['OTHER PHONE', c.online]].map(([label, v]) => (
            <figure key={label} style={{ margin: 0, padding: 12, borderRadius: 10, background: 'var(--card)', border: '1px solid var(--border)' }}>
              <figcaption><Label>{label}</Label></figcaption>
              {v.exportUrl ? <img src={imageUrl(v.exportUrl)} alt={`Drawing, ${label.toLowerCase()}`} style={{ display: 'block', maxWidth: '100%', maxHeight: 260, marginTop: 8, background: '#fff', borderRadius: 6 }} /> : <Hint>No preview</Hint>}
            </figure>
          ))}
        </div>
      )}
      {c.kind !== 'drawings' && c.kind !== 'sections' && <Hint>Or choose part by part. Parts changed on one side only are already chosen.</Hint>}
      {c.parts.map((p, i) => (p.same
        ? <div key={i} style={{ fontSize: 14, lineHeight: 1.5, color: 'var(--text-dim)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', padding: '0 12px' }}>{p.field === 'content' && textOf(p.mine)}</div>
        : (
          <section key={i} role="group" aria-label={`Part ${open.findIndex(([, n]) => n === i) + 1} of ${open.length}`}>
            <Label color={picks[i] ? undefined : 'var(--warning)'}>{p.field === 'title' ? 'TITLE' : `PART ${open.findIndex(([, n]) => n === i) + 1} OF ${open.length}`}{!picks[i] && ' · CHOOSE ONE'}</Label>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3" style={{ marginTop: 8 }}>
              {[['mine', 'THIS PHONE'], ['online', 'OTHER PHONE']].map(([side, label]) => (
                <Choice key={side} label={label} chosen={picks[i] === side} onClick={() => setPicks(all => all.map((x, n) => (n === i ? side : x)))}>
                  <Changes base={p.base} blocks={p[side]} />
                </Choice>
              ))}
            </div>
          </section>
        )))}
      {c.kind !== 'drawings' && c.kind !== 'sections' && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 12 }}>
          {undecided > 0 && <Label as="span" color="var(--warning)">{undecided} STILL TO CHOOSE</Label>}
          <Button primary disabled={undecided > 0 || busy} onClick={() => { setPreview(true); window.scrollTo(0, 0); }}>PREVIEW</Button>
        </div>
      )}
    </Screen>
  );
}
