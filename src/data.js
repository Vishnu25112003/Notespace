// What the screens use to read and change notes. Everything is answered from the phone.
import { useEffect, useRef } from 'react';
import * as store from './store.js';
import { announce, changedHere, startSync, stopSync } from './sync.js';
import { shrinkPhoto } from './lib/files.js';
import { refreshReminders } from './reminders.js';

export { clearNotice, signInAgain, sync, syncFresh, useSyncState } from './sync.js';

export function openNotes(account) { store.openStore(account); startSync(account); }
export const eraseNotes = account => { stopSync(); return store.closeStore({ erase: account }); };

const changed = async result => { const done = await result; changedHere(); return done; };
// Stored together with something newer from a sync: the editor has to show that too
const updated = async (id, data, result) => {
  const doc = await changed(result);
  if (Object.keys(data).some(k => JSON.stringify(doc[k]) !== JSON.stringify(data[k]))) setTimeout(() => announce([id]));
  return doc;
};

export const getNotes = () => store.list('notes');
export const getNote = id => store.get('notes', id);
export const createNote = data => changed(store.create('notes', data));
// `from`: the version the editor was showing, to notice changes made elsewhere
export const updateNote = (id, data, from) => updated(id, data, store.update('notes', id, data, from));
export const deleteNote = id => changed(store.remove('notes', id));

export const getSections = () => store.list('sections');
export const createSection = data => changed(store.create('sections', data));
export const updateSection = (id, data) => changed(store.update('sections', id, data));
export const deleteSection = id => changed(store.remove('sections', id));
export const getSectionPages = id => store.pagesOf(id);
export const reorderSectionPages = (id, data) => changed(store.reorder(id, data));

export const getPage = id => store.get('pages', id);
export const createPage = data => changed(store.create('pages', data));
export const updatePage = (id, data, from) => updated(id, data, store.update('pages', id, data, from));
export const deletePage = id => changed(store.remove('pages', id));

export const getDrawing = id => store.get('drawings', id);
export const createDrawing = data => changed(store.create('drawings', data));
export const updateDrawing = (id, data, from) => updated(id, data, store.update('drawings', id, data, from));
export const deleteDrawing = id => changed(store.remove('drawings', id));

// A task has a `name` instead of a title: changed on two phones, the last one counts and nobody has to choose
const reminded = async result => { const done = await changed(result); refreshReminders(); return done; };
export const getTasks = () => store.list('tasks');
export const getTask = id => store.get('tasks', id);
export const createTask = data => reminded(store.create('tasks', data));
export const updateTask = (id, data, from) => reminded(store.update('tasks', id, data, from));
export const deleteTask = id => reminded(store.remove('tasks', id));

export const { conflicts } = store;
export const resolveConflict = async (id, ...choice) => { await changed(store.resolve(id, ...choice)); announce([id]); };

// The Vault. Only encrypted documents pass here, see src/vault/crypto.js
export const { newId } = store;
export const getVault = async () => {
  const [docs, keys, records] = await Promise.all([store.list('vault'), store.list('vaultkeys'), store.records()]);
  return { docs: docs.map(d => ({ ...d, pending: !!records.get(d._id)?.dirty })), keys: keys.sort((a, b) => (a.createdAt + a._id < b.createdAt + b._id ? -1 : 1)) };
};
export const addToVault = (kind, doc) => changed(store.create(kind, doc));
export const updateVault = (kind, id, data, from) => changed(store.update(kind, id, data, from));
export const removeFromVault = (kind, id) => changed(store.remove(kind, id));

export const search = store.search;
export const addPhoto = async file => store.addImage(await shrinkPhoto(file));
export const { addImage } = store;

// Calls `fn` with the IDs of what a sync changed on this phone
export function useSynced(fn) {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    const on = e => latest.current(e.detail);
    window.addEventListener('notes:changed', on);
    return () => window.removeEventListener('notes:changed', on);
  }, []);
}
