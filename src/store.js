// The notes kept on this phone. Each Google account has its own database.
//
// The Vault's documents arrive here already encrypted: `vault` has its items and categories, `vaultkeys` the locked key.
//
// Beside every document is a record in `sync`:
//   rev        its version in Google Drive that this phone last had, null before the first one
//   ancestors  the versions that one replaced, and those this phone tried to send without getting an answer
//   dirty      1 while Drive does not have what is here; `base` is then what it was made from, the doc of version `baseRev`
//   n          counts the changes made here, to notice one made during an upload
//   deleted    deleted here or elsewhere. The record stays, so an old version can't bring it back
//   conflict   { online, base, rev, ancestors }: the other version, while the person has to choose (`choose` is then 1)
import { flattenTipTap } from './lib/flattenTipTap.js';
import { combine, equal } from './lib/combine.js';

const NOTES = ['notes', 'sections', 'pages', 'drawings'];
const DOCS = [...NOTES, 'vault', 'vaultkeys', 'tasks'];
const NEW = { notes: { title: 'Untitled', content: {} }, sections: { title: 'Untitled Section' }, pages: { title: 'Untitled Page', content: {}, parentId: null, order: 0 }, drawings: { pageId: null, sceneData: {}, exportUrl: null } };

const nameOf = account => `notespace:${account}`;
const ask = req => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const now = () => new Date().toISOString();
export const newId = () => Math.floor(Date.now() / 1000).toString(16).padStart(8, '0') + [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
const untracked = (kind, id) => ({ id, kind, rev: null, ancestors: [], dirty: 1, n: 1 });

let opening = null;

export function openStore(account) {
  if (opening) return;
  opening = new Promise((resolve, reject) => {
    const req = indexedDB.open(nameOf(account), 4);
    req.onupgradeneeded = ({ oldVersion }) => {
      const db = req.result;
      if (!oldVersion) {
        for (const kind of NOTES) db.createObjectStore(kind, { keyPath: '_id' });
        req.transaction.objectStore('pages').createIndex('sectionId', 'sectionId');
        req.transaction.objectStore('drawings').createIndex('pageId', 'pageId');
        db.createObjectStore('meta');
        db.createObjectStore('images', { keyPath: 'key' });
      }
      if (oldVersion < 2) {
        const records = db.createObjectStore('sync', { keyPath: 'id' });
        records.createIndex('dirty', 'dirty');
        records.createIndex('choose', 'choose');
        if (oldVersion === 1) { // from before syncing: Drive has none of it yet
          db.deleteObjectStore('outbox');
          for (const kind of NOTES) {
            const all = req.transaction.objectStore(kind).getAllKeys();
            all.onsuccess = () => all.result.forEach(id => records.put(untracked(kind, id)));
          }
        }
      }
      if (oldVersion < 3) {
        db.createObjectStore('vault', { keyPath: '_id' });
        db.createObjectStore('vaultkeys', { keyPath: '_id' });
      }
      db.createObjectStore('tasks', { keyPath: '_id' });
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
  return docs.map(lean).sort((a, b) => a.order - b.order || (a.createdAt < b.createdAt ? -1 : 1));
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

export const counts = () => tx(['sync'], 'readonly', async s => {
  const [waiting, conflicts] = await Promise.all([ask(s.sync.index('dirty').count()), ask(s.sync.index('choose').count())]);
  return { waiting, conflicts };
});
export const getMeta = key => tx(['meta'], 'readonly', s => ask(s.meta.get(key)));
export const setMeta = (key, value) => tx(['meta'], 'readwrite', s => ask(s.meta.put(value, key)));

// ── Changes ──

const withText = doc => ('content' in doc ? { ...doc, searchText: flattenTipTap(doc.content) } : doc);

// Notes in the record that something changed here. `before`: the doc without this change.
async function touch(s, kind, id, before) {
  const rec = await ask(s.sync.get(id)) || { ...untracked(kind, id), n: 0 };
  if (!rec.dirty && before) Object.assign(rec, { base: before, baseRev: rec.rev });
  Object.assign(rec, { dirty: 1, n: rec.n + 1 });
  await ask(s.sync.put(rec));
  return rec;
}

export const create = (kind, data) => tx([kind, 'sync'], 'readwrite', async s => {
  const _id = data._id || newId(); // what is encrypted is bound to its ID, so the Vault chooses that first
  const doc = withText({ ...NEW[kind], ...data, _id, createdAt: now(), updatedAt: now() });
  if (kind === 'pages') {
    const siblings = (await ask(s.pages.index('sectionId').getAll(doc.sectionId))).filter(p => p.parentId === doc.parentId);
    doc.order = siblings.length;
  }
  await ask(s[kind].add(doc));
  await touch(s, kind, _id);
  return doc;
});

// `from`: what the editor was showing when this was written. A sync can have stored something newer here since; then the
// two are brought together, so typing on in an old text never wipes out the new one.
export const update = (kind, id, data, from) => tx([kind, 'sync'], 'readwrite', async s => {
  const doc = await ask(s[kind].get(id));
  if (!doc) throw 'Not found';
  // Only what is really different counts as a change: opening a note must not touch its date
  const diff = Object.fromEntries(Object.entries(data).filter(([k, v]) => v !== undefined && !same(doc[k], v) && !(from && same(from[k], v))));
  if (!Object.keys(diff).length) return doc;
  let next = { ...doc, ...diff, updatedAt: now() };
  let conflict;
  if (from && Object.keys(diff).some(k => !same(from[k], doc[k]))) {
    const base = { ...doc, ...from };
    const both = combine(base, { ...base, ...diff, updatedAt: next.updatedAt }, doc);
    next = both.doc;
    if (both.clash) conflict = { online: doc, base };
  }
  next = withText(next);
  await ask(s[kind].put(next));
  const rec = await touch(s, kind, id, doc);
  if (conflict && !rec.conflict) await ask(s.sync.put({ ...rec, conflict, choose: 1 }));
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

export const remove = (kind, id) => tx([...DOCS, 'sync'], 'readwrite', async s => {
  for (const [k, i] of await family(s, kind, id)) {
    const doc = await ask(s[k].get(i));
    await ask(s[k].delete(i));
    const { rev, ancestors, n } = await touch(s, k, i);
    // Drive can't have it, not even from an upload whose answer was lost
    if (!rev && !ancestors.length) await ask(s.sync.delete(i));
    else await ask(s.sync.put({ id: i, kind: k, rev, ancestors, n, dirty: 1, deleted: 1, title: doc?.title }));
  }
});

export const reorder = (_sectionId, { orderedIds }) => tx(['pages', 'sync'], 'readwrite', async s => {
  for (const [order, id] of orderedIds.entries()) {
    const page = await ask(s.pages.get(id));
    if (!page || page.order === order) continue;
    await ask(s.pages.put({ ...page, order }));
    await touch(s, 'pages', id, page);
  }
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

export const keepImage = async (key, blob) => {
  await tx(['images'], 'readwrite', s => ask(s.images.put({ key, blob })));
  if (!shown.has(key)) shown.set(key, URL.createObjectURL(blob));
};
export const hasImage = key => shown.has(key);
export const imagesIn = doc => [...new Set(JSON.stringify(doc ?? null).match(/image:[0-9a-f-]{36}/g))];

// ── Syncing: sync.js moves the files, what they mean for this phone is decided here ──

const KEEP = 200;
const lineage = (...revs) => [...new Set(revs.flat().filter(Boolean))].slice(-KEEP);

export const records = () => tx(['sync'], 'readonly', async s => new Map((await ask(s.sync.getAll())).map(r => [r.id, r])));

const clean = (id, kind, rev, ancestors, n = 0) => ({ id, kind, rev, ancestors, n });

// Takes in one version from Drive. `file` is what `prepare` made on some phone, `listed` the versions of this doc that
// Drive shows now. That list can be a moment behind, so a version missing there proves nothing by itself.
// Returns { changed } if something is different on this phone, and { kept } with the title of something not deleted after all.
export const receive = (kind, id, rev, file, listed) => tx([kind, 'sync'], 'readwrite', async s => {
  const rec = await ask(s.sync.get(id));
  const here = await ask(s[kind].get(id));
  const online = file.doc && withText(file.doc);
  const put = r => ask(s.sync.put(r));
  const take = async () => {
    await (online ? ask(s[kind].put(online)) : ask(s[kind].delete(id)));
    await put({ ...clean(id, kind, rev, file.ancestors, rec?.n), ...(!online && { deleted: 1, title: file.title }) });
    return { changed: !!online || !!here };
  };
  if (!rec) return take();
  if (rec.rev === rev || rec.ancestors.includes(rev) || rec.conflict?.rev === rev) return {};

  // Beyond the oldest ancestor that is remembered, the list is all there is to go by
  const replaces = old => file.ancestors.includes(old) || (file.ancestors.length >= KEEP && !listed.has(old));
  const follows = !!rec.rev && replaces(rec.rev);
  if (!rec.dirty && follows) return take();
  const all = lineage(rec.ancestors, rec.rev, file.ancestors);
  // What is here, or was put together here, has to go to Drive and replace both
  const send = (extra = {}) => put({ ...rec, rev, ancestors: all, base: online, baseRev: rev, dirty: 1, n: rec.n + 1, ...extra });
  const started = rec.dirty ? { base: rec.base, baseRev: rec.baseRev } : { base: here, baseRev: rec.rev };

  if (rec.deleted) {
    if (!online) { // deleted on both: again every phone keeps the same file
      if (rec.dirty || follows || rev > rec.rev) await put({ ...clean(id, kind, rev, all, rec.n), deleted: 1, title: file.title });
      else await put({ ...rec, ancestors: lineage(rec.ancestors, rev) });
      return {};
    }
    // Deleted here, changed there: the change is kept
    await take();
    if (!follows) await put({ ...clean(id, kind, rev, all, rec.n + 1), base: online, baseRev: rev, dirty: 1 });
    return { changed: true, kept: kind.startsWith('vault') ? 'A Vault item' : `“${online.title || online.name || 'Untitled'}”` };
  }
  if (!online) { await send(started); return {}; } // deleted there, changed here

  if (rec.conflict) {
    // The version to choose from was itself replaced. Anything else waits until the person has chosen.
    const old = rec.conflict.rev;
    if (!old || !replaces(old)) return {};
    await put({ ...rec, conflict: { ...rec.conflict, online, rev, ancestors: file.ancestors } });
    return { changed: true };
  }
  if (equal(here, online)) {
    // The same in two files: every phone has to keep the same one, or each could remove the other's
    if (rec.dirty || follows || rev > rec.rev) { await ask(s[kind].put(online)); await put(clean(id, kind, rev, all, rec.n)); }
    else await put({ ...rec, ancestors: lineage(rec.ancestors, rev) });
    return {};
  }
  const base = rec.rev === file.baseRev || rec.ancestors.includes(file.baseRev) ? file.base : started.baseRev && replaces(started.baseRev) ? started.base : undefined;
  const { doc, clash } = combine(base, here, online);
  if (clash) await put({ ...rec, ...started, dirty: 1, conflict: { online, base, rev, ancestors: file.ancestors }, choose: 1 });
  else {
    const taken = equal(doc, online);
    await ask(s[kind].put(taken ? online : withText(doc)));
    await (taken ? put(clean(id, kind, rev, all, rec.n + 1)) : send());
  }
  return { changed: true };
});

// A page changed on one phone while the page or section around it was deleted on another gets a place again
export const adoptOrphans = () => tx(['sections', 'pages', 'sync'], 'readwrite', async s => {
  const pages = await ask(s.pages.getAll());
  const ids = new Set(pages.map(p => p._id));
  const gone = async id => { const rec = await ask(s.sync.get(id)); return rec?.deleted ? rec : null; };
  const changed = [];
  for (const page of pages) {
    if (page.parentId && !ids.has(page.parentId) && await gone(page.parentId)) {
      await ask(s.pages.put({ ...page, parentId: null }));
      await touch(s, 'pages', page._id, page);
      changed.push(page._id);
    }
    const lost = !await ask(s.sections.get(page.sectionId)) && await gone(page.sectionId);
    if (!lost) continue;
    const { deleted: _deleted, title, ...rec } = lost;
    await ask(s.sections.put({ ...NEW.sections, ...(title && { title }), _id: rec.id, createdAt: page.createdAt, updatedAt: page.updatedAt }));
    await ask(s.sync.put({ ...rec, dirty: 1, n: rec.n + 1 }));
    changed.push(rec.id);
  }
  return changed;
});

// Drive has no version at all: the person deleted the app's data there. What is on the phone is sent again.
export const resend = ids => tx([...DOCS, 'sync'], 'readwrite', async s => {
  for (const id of ids) {
    const rec = await ask(s.sync.get(id));
    if (rec && !rec.dirty && !rec.deleted) await ask(s.sync.put({ ...rec, dirty: 1, n: rec.n + 1, base: await ask(s[rec.kind].get(id)), baseRev: rec.rev }));
  }
});

// The next file for Drive. Its version is remembered before it is sent: the upload can arrive without its answer.
export const prepare = id => tx([...DOCS, 'sync'], 'readwrite', async s => {
  const rec = await ask(s.sync.get(id));
  if (!rec?.dirty || rec.conflict) return null;
  const rev = [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
  const strip = doc => { if (!doc) return undefined; const { searchText: _text, ...rest } = doc; return rest; };
  const ancestors = lineage(rec.ancestors, rec.rev);
  const doc = strip(await ask(s[rec.kind].get(id)));
  if (!doc && !rec.deleted) return null;
  const file = rec.deleted ? { deleted: true, title: rec.title, ancestors } : { doc, base: strip(rec.base), baseRev: rec.baseRev, ancestors };
  // The key as an old master password locks it must be gone from Drive once that password was changed
  if (rec.kind === 'vaultkeys') delete file.base;
  await ask(s.sync.put({ ...rec, ancestors: [...ancestors, rev] }));
  return { id, kind: rec.kind, rev, n: rec.n, file };
});

export const sent = ({ id, rev, n, file }) => tx(['sync'], 'readwrite', async s => {
  const rec = await ask(s.sync.get(id));
  const next = { ...rec, rev, ancestors: file.ancestors };
  if (rec.n === n) { delete next.dirty; delete next.base; delete next.baseRev; }
  else Object.assign(next, { base: file.doc, baseRev: rev }); // changed again meanwhile
  await ask(s.sync.put(next));
});

// ── Choosing between two versions ──

export const conflicts = () => tx([...DOCS, 'sync'], 'readonly', async s => {
  const recs = await ask(s.sync.index('choose').getAll());
  return Promise.all(recs.map(async r => {
    const mine = await ask(s[r.kind].get(r.id));
    return { id: r.id, kind: r.kind, title: mine.title, mine, online: r.conflict.online, base: r.conflict.base || {}, stamp: `${r.n} ${r.conflict.rev}` };
  }));
});

// `chosen`: the fields that differ from the version online. `both`: mine becomes a new note beside it.
export const resolve = (id, stamp, chosen, both) => tx([...DOCS, 'sync'], 'readwrite', async s => {
  const { conflict, choose: _choose, ...rec } = await ask(s.sync.get(id)) || {};
  if (!conflict || `${rec.n} ${conflict.rev}` !== stamp) throw 'Changed again';
  const mine = await ask(s[rec.kind].get(id));
  if (both) {
    const copy = async (kind, data) => {
      const doc = withText({ ...data, _id: newId(), createdAt: now(), updatedAt: now() });
      await ask(s[kind].add(doc));
      await touch(s, kind, doc._id);
      return doc._id;
    };
    if (rec.kind !== 'drawings') await copy(rec.kind, { ...mine, title: `${mine.title} (copy)` });
    else {
      const drawingId = await copy('drawings', { ...mine, pageId: null });
      await copy('notes', { title: 'Drawing (copy)', content: { type: 'doc', content: [{ type: 'drawingBlock', attrs: { drawingId, exportUrl: mine.exportUrl } }] } });
    }
  }
  await ask(s[rec.kind].put(withText({ ...conflict.online, ...(!both && chosen), updatedAt: now() })));
  await ask(s.sync.put({
    ...rec, dirty: 1, n: rec.n + 1,
    ...(conflict.rev && { rev: conflict.rev, ancestors: lineage(rec.ancestors, rec.rev, conflict.ancestors), base: conflict.online, baseRev: conflict.rev }),
  }));
});
