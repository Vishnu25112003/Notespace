// What the screens use to read and change notes. Everything is answered from the phone.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import * as store from './store.js';
import { shrinkPhoto } from './lib/files.js';

let waiting = 0;
const listeners = new Set();
async function recount() {
  waiting = await store.countWaiting().catch(() => 0);
  listeners.forEach(l => l());
}
// How many changes are not in Google Drive yet
export const useWaiting = () => useSyncExternalStore(l => { listeners.add(l); return () => listeners.delete(l); }, () => waiting);

export function openNotes(account) { store.openStore(account); recount(); }
export const eraseNotes = account => store.closeStore({ erase: account });

const changed = async result => { const done = await result; await recount(); return done; };

export const getNotes = () => store.list('notes');
export const getNote = id => store.get('notes', id);
export const createNote = data => changed(store.create('notes', data));
// `from`: the version the editor was showing, to notice changes made elsewhere
export const updateNote = (id, data, from) => changed(store.update('notes', id, data, from));
export const deleteNote = id => changed(store.remove('notes', id));

export const getSections = () => store.list('sections');
export const createSection = data => changed(store.create('sections', data));
export const updateSection = (id, data) => changed(store.update('sections', id, data));
export const deleteSection = id => changed(store.remove('sections', id));
export const getSectionPages = id => store.pagesOf(id);
export const reorderSectionPages = (id, data) => changed(store.reorder(id, data));

export const getPage = id => store.get('pages', id);
export const createPage = data => changed(store.create('pages', data));
export const updatePage = (id, data, from) => changed(store.update('pages', id, data, from));
export const deletePage = id => changed(store.remove('pages', id));

export const getDrawing = id => store.get('drawings', id);
export const createDrawing = data => changed(store.create('drawings', data));
export const updateDrawing = (id, data, from) => changed(store.update('drawings', id, data, from));
export const deleteDrawing = id => changed(store.remove('drawings', id));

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
