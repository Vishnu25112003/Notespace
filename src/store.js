// The notes kept on this phone. Every change is stored together with an entry in `outbox`, the list of changes Google
// Drive has not received yet. Each Google account has its own database.
import { flattenTipTap } from './lib/flattenTipTap.js';
import { sameText } from './lib/merge.js';

const DOCS = ['notes', 'sections', 'pages', 'drawings'];
const NEW = { notes: { title: 'Untitled', content: {} }, sections: { title: 'Untitled Section' }, pages: { title: 'Untitled Page', content: {}, parentId: null, order: 0 }, drawings: { pageId: null, sceneData: {}, exportUrl: null } };

const nameOf = account => `notespace:${account}`;
const ask = req => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const now = () => new Date().toISOString();

let opening = null;

export function openStore(account) {
  if (opening) return;
  opening = new Promise((resolve, reject) => {
    const req = indexedDB.open(nameOf(account), 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const kind of DOCS) db.createObjectStore(kind, { keyPath: '_id' });
      req.transaction.objectStore('pages').createIndex('sectionId', 'sectionId');
      req.transaction.objectStore('drawings').createIndex('pageId', 'pageId');
      db.createObjectStore('outbox', { keyPath: 'seq', autoIncrement: true });
      db.createObjectStore('meta');
      db.createObjectStore('images', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).then(async db => { await loadImages(db); return db; });
  opening.catch(() => {});
  navigator.storage?.persist?.().catch(() => {}); // asks the system not to clear it when the phone gets full
}

export async function closeStore({ erase } = {}) {
  const db = await opening?.catch(() => null);
  opening = null;
  for (const url of shown.values()) URL.revokeObjectURL(url);
  shown.clear();
  db?.close();
  if (erase) await ask(indexedDB.deleteDatabase(nameOf(erase)));
}

// Runs `work` as one step: everything in it is stored, or nothing
async function tx(names, mode, work) {
  if (!opening) throw new Error('No notes are open');
  const t = (await opening).transaction(names, mode);
  const done = new Promise((resolve, reject) => { t.oncomplete = resolve; t.onabort = () => reject(t.error || new Error('Not stored')); });
  try {
    const result = await work(Object.fromEntries(names.map(n => [n, t.objectStore(n)])));
    await done;
    return result;
  } catch (e) {
    done.catch(() => {});
    try { t.abort(); } catch { /* already over */ }
    throw e;
  }
}

// ── Reading ──

const newId = () => Math.floor(Date.now() / 1000).toString(16).padStart(8, '0') + [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
const lean = ({ content: _content, sceneData: _scene, ...rest }) => rest;

export async function get(kind, id) {
  const doc = await tx([kind], 'readonly', s => ask(s[kind].get(id)));
  if (!doc) throw 'Not found';
  return doc;
}

export async function list(kind) {
  const docs = await tx([kind], 'readonly', s => ask(s[kind].getAll()));
  return docs.map(lean).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

export async function pagesOf(sectionId) {
  const docs = await tx(['pages'], 'readonly', s => ask(s.pages.index('sectionId').getAll(sectionId)));
  return docs.map(lean).sort((a, b) => a.order - b.order);
}

// Every word must be somewhere in the title or text; title matches come first
export async function search(query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const [notes, pages] = await tx(['notes', 'pages'], 'readonly', s => Promise.all([ask(s.notes.getAll()), ask(s.pages.getAll())]));
  const has = (text, w) => text.toLowerCase().includes(w);
  return [...notes.map(d => ['note', d]), ...pages.map(d => ['page', d])]
    .filter(([, d]) => words.every(w => has(`${d.title} ${d.searchText}`, w)))
    .map(([type, d]) => ({ type, d, inTitle: words.every(w => has(d.title, w)) }))
    .sort((a, b) => b.inTitle - a.inTitle || (a.d.updatedAt < b.d.updatedAt ? 1 : -1))
    .slice(0, 40)
    .map(({ type, d }) => ({ type, id: d._id, title: d.title, snippet: d.searchText.slice(0, 120), sectionId: d.sectionId }));
}

export const countWaiting = () => tx(['outbox'], 'readonly', s => ask(s.outbox.count()));

// ── Changes ──

const withText = doc => ('content' in doc ? { ...doc, searchText: flattenTipTap(doc.content) } : doc);

// Several changes to one thing are sent as one, at the place of the last: what it needs is sent before it.
// `base` is what the change was made on: the version in Drive, and the fields as they were.
async function queue(s, op, test) {
  const all = (await ask(s.outbox.getAll())).filter(o => o.type === op.type && test(o));
  for (const { seq } of all) await ask(s.outbox.delete(seq));
  const { seq: _seq, ...merged } = Object.assign({}, ...all, op);
  merged.data = Object.assign({}, ...all.map(o => o.data), op.data);
  if (op.base) {
    const edits = op.base.edits === STALE ? STALE : all.length ? all[0].base.edits : op.base.edits;
    merged.base = Object.assign({}, op.base, ...[...all].reverse().map(o => o.base), { edits });
  }
  await ask(s.outbox.add(merged));
}
const STALE = -1; // no version in Drive: the change has to be compared with what is there

export const create = (kind, data) => tx([kind, 'outbox'], 'readwrite', async s => {
  const _id = newId();
  const doc = withText({ ...NEW[kind], ...data, _id, createdAt: now(), updatedAt: now() });
  if (kind === 'pages') {
    const siblings = (await ask(s.pages.index('sectionId').getAll(doc.sectionId))).filter(p => p.parentId === doc.parentId);
    doc.order = siblings.length;
  }
  await ask(s[kind].add(doc));
  await ask(s.outbox.add({ type: 'create', kind, id: _id, data: { ...data, _id } }));
  return doc;
});

// `from`: what the editor was showing when this was written. It can be behind what a sync has just stored here.
export const update = (kind, id, data, from) => tx([kind, 'outbox'], 'readwrite', async s => {
  const doc = await ask(s[kind].get(id));
  if (!doc) throw 'Not found';
  // Only what is really different counts as a change: opening a note must not touch its date
  const diff = Object.fromEntries(Object.entries(data).filter(([k, v]) => v !== undefined && !same(doc[k], v) && !(from && same(from[k], v))));
  if (!Object.keys(diff).length) return doc;
  const next = withText({ ...doc, ...diff, updatedAt: now() });
  await ask(s[kind].put(next));
  const base = { edits: doc.edits ?? 0 };
  for (const field of Object.keys(diff)) {
    base[field] = from?.[field] ?? doc[field];
    if (!sameText(base[field], doc[field])) base.edits = STALE;
  }
  await queue(s, { type: 'update', kind, id, data: diff, base }, o => o.id === id);
  return next;
});

// The page itself, everything under it, and their drawings
async function family(s, kind, id) {
  const gone = [[kind, id]];
  let pages = [];
  if (kind === 'sections') pages = await ask(s.pages.index('sectionId').getAllKeys(id));
  if (kind === 'pages') {
    const page = await ask(s.pages.get(id));
    const all = page ? await ask(s.pages.index('sectionId').getAll(page.sectionId)) : [];
    for (let level = [id]; level.length;) {
      level = all.filter(p => level.includes(p.parentId)).map(p => p._id);
      pages.push(...level);
    }
  }
  gone.push(...pages.map(p => ['pages', p]));
  for (const p of kind === 'pages' ? [id, ...pages] : pages) {
    gone.push(...(await ask(s.drawings.index('pageId').getAllKeys(p))).map(d => ['drawings', d]));
  }
  return gone;
}

export const remove = (kind, id) => tx([...DOCS, 'outbox'], 'readwrite', async s => {
  const gone = await family(s, kind, id);
  const ids = new Set(gone.map(g => g[1]));
  // The version each was last seen in: Drive keeps all of it if someone wrote in any of them since
  const edits = {};
  let title = '';
  for (const [k, i] of gone) {
    const doc = await ask(s[k].get(i));
    if (i === id) title = doc?.title || '';
    edits[i] = doc?.edits ?? 0;
    await ask(s[k].delete(i));
  }
  for (const op of await ask(s.outbox.getAll())) {
    if (ids.has(op.id)) await ask(s.outbox.delete(op.seq));
    else if (op.type === 'reorder' && op.data.orderedIds.some(i => ids.has(i))) {
      op.data.orderedIds = op.data.orderedIds.filter(i => !ids.has(i));
      await ask(op.data.orderedIds.length ? s.outbox.put(op) : s.outbox.delete(op.seq));
    }
  }
  // Also for something Drive may never have seen: a create could have arrived without its answer coming back
  await ask(s.outbox.add({ type: 'delete', kind, id, title, edits }));
});

export const reorder = (sectionId, { parentId, orderedIds }) => tx(['pages', 'outbox'], 'readwrite', async s => {
  for (const [order, id] of orderedIds.entries()) {
    const page = await ask(s.pages.get(id));
    if (page) await ask(s.pages.put({ ...page, order }));
  }
  await queue(s, { type: 'reorder', kind: 'pages', id: sectionId, data: { parentId, orderedIds } }, o => o.id === sectionId && o.data.parentId === parentId);
});

// ── Images: notes hold `image:<id>`, the picture itself is stored once beside them ──

const shown = new Map(); // image:<id> -> address the page can show

async function loadImages(db) {
  for (const { key, blob } of await ask(db.transaction('images').objectStore('images').getAll())) shown.set(key, URL.createObjectURL(blob));
}

export const imageUrl = src => shown.get(src) || src;
export const getImage = async key => (await tx(['images'], 'readonly', s => ask(s.images.get(key))))?.blob;
export async function addImage(blob) {
  const key = `image:${crypto.randomUUID()}`;
  await tx(['images'], 'readwrite', s => ask(s.images.put({ key, blob })));
  shown.set(key, URL.createObjectURL(blob));
  return key;
}
