import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { addToVault, conflicts as allConflicts, getVault, newId, removeFromVault, resolveConflict as settleAs, syncFresh, updateVault, useSynced } from '../data.js';
import { importKey, lockWithPassword, lockWithRecovery, open, seal, unlockWithPassword, unlockWithRecovery } from './crypto/keys.js';
import { newRecoveryKey, parseRecoveryKey } from './crypto/recovery.js';
import { fromB64, randomBytes, toB64, wipe } from './crypto/encoding.js';
import { keepPassword, settle, withHistory } from './lib/merge.js';
import { fingerprintFor, forgetFingerprint, openFingerprint, rememberFingerprint, vaultDevice } from './lib/device.js';
import { clearClipboardNow } from './lib/clipboard.js';

const VaultContext = createContext(null);
const VERIFIED_FOR = 60_000;
const TRASH_DAYS = 30;
const MINUTES = 'ns_vault_minutes';
const WRONG = 'Wrong master password';
const bodyOf = ({ id: _id, doc: _doc, broken: _broken, pending: _pending, createdAt: _created, updatedAt: _updated, categoryId, data, deletedAt }) => ({ type: 'item', ...data, categoryId, deletedAt: deletedAt || null });

/*
  The Vault's key is only in this provider, in a ref, as a key object whose bytes can't be read back. It is never put in
  React state, storage or the address. Locking drops it and everything that was decrypted. The provider exists only while
  the person is in the Vault, so leaving that locks it too.
*/
export function VaultProvider({ children }) {
  const [phase, setPhase] = useState('loading'); // loading | nosetup | locked | unlocked | error
  const [keys, setKeys] = useState([]); // the locked keys on this phone: one, see setUp()
  const [vault, setVault] = useState(null); // the ID of the open one
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [conflicts, setConflicts] = useState([]);
  const [recovered, setRecovered] = useState(false); // opened with the recovery key: a new master password comes first
  const [reverify, setReverify] = useState(null); // { resolve, reject, reason, passwordOnly }
  const [minutes, setMinutes] = useState(() => Number(localStorage.getItem(MINUTES)) || 5);

  const session = useRef(null); // { key, vault } while unlocked
  const recoveredRaw = useRef(null);
  const verifiedAt = useRef(0);
  const ceremonies = useRef(0);
  const refreshing = useRef(null);

  // ── Locking ──

  const drop = useCallback(() => {
    session.current = null;
    verifiedAt.current = 0;
    if (recoveredRaw.current) wipe(recoveredRaw.current);
    recoveredRaw.current = null;
  }, []);

  const lock = useCallback(({ away } = {}) => {
    drop();
    setItems([]); setCategories([]); setConflicts([]); setVault(null); setRecovered(false);
    setReverify(r => { r?.reject(new Error('Vault locked')); return null; });
    setPhase(p => (p === 'unlocked' ? 'locked' : p));
    // Not when leaving the app: copying a password and pasting it elsewhere is what it is for. The 30 seconds cover that.
    if (!away) clearClipboardNow();
  }, [drop]);

  useEffect(() => drop, [drop]);

  // Fingerprint prompts, file pickers and the share sheet can hide the page; that is not leaving
  const duringCeremony = useCallback(async fn => {
    ceremonies.current++;
    try { return await fn(); } finally {
      // Whoever is still away by then gets the lock after all
      setTimeout(() => { ceremonies.current--; window.dispatchEvent(new Event('vault:ceremony-end')); }, 1500);
    }
  }, []);

  useEffect(() => {
    vaultDevice?.hideScreen({ on: true });
    return () => { vaultDevice?.hideScreen({ on: false }); };
  }, []);

  useEffect(() => {
    if (phase !== 'unlocked') return undefined;
    let timer;
    const used = () => { clearTimeout(timer); timer = setTimeout(lock, minutes * 60_000); };
    const left = () => { if (document.hidden && !ceremonies.current) lock({ away: true }); };
    const appLocked = () => lock({ away: true });
    const signs = ['pointerdown', 'keydown', 'scroll', 'touchstart', 'wheel'];
    signs.forEach(e => window.addEventListener(e, used, { passive: true }));
    document.addEventListener('visibilitychange', left);
    window.addEventListener('vault:ceremony-end', left);
    window.addEventListener('app:lock', appLocked);
    used();
    left(); // the person may have left while it was still opening
    return () => {
      clearTimeout(timer);
      signs.forEach(e => window.removeEventListener(e, used));
      document.removeEventListener('visibilitychange', left);
      window.removeEventListener('vault:ceremony-end', left);
      window.removeEventListener('app:lock', appLocked);
    };
  }, [phase, minutes, lock]);

  // ── What is stored ──

  const load = useCallback(async () => {
    const now = session.current;
    if (now) {
      const left = await settle({ conflicts: allConflicts, resolve: settleAs }, now);
      const { docs, keys: locked } = await getVault();
      const all = await Promise.all(docs.filter(d => d.vault === now.vault).map(async doc => {
        const { _id: id, createdAt, updatedAt, pending } = doc;
        try {
          const { type, categoryId, deletedAt, ...data } = await open(now.key, doc);
          return type === 'category' ? { type, id, ...data } : { type, id, categoryId, deletedAt, data, doc, createdAt, updatedAt, pending };
        } catch { return { type: 'item', id, doc, createdAt, updatedAt, pending, data: null, broken: true }; }
      }));
      if (session.current !== now) return; // locked meanwhile
      setKeys(locked);
      if (!locked.some(k => k._id === now.vault)) { lock(); setPhase(locked.length ? 'locked' : 'nosetup'); return; } // deleted on another phone
      setItems(all.filter(d => d.type === 'item'));
      setCategories(all.filter(d => d.type === 'category'));
      setConflicts(left);
    } else {
      const { keys: locked } = await getVault();
      setKeys(locked);
      setPhase(p => (p === 'unlocked' ? p : locked.length ? 'locked' : 'nosetup'));
    }
  }, [lock]);

  // One at a time. Whatever changes meanwhile is read in another round.
  const refresh = useCallback(() => {
    const next = (refreshing.current || Promise.resolve()).catch(() => {}).then(load);
    refreshing.current = next;
    return next;
  }, [load]);

  useEffect(() => { refresh().catch(() => setPhase('error')); }, [refresh]);
  useSynced(() => { refresh().catch(() => {}); });

  // ── Opening ──

  const enter = useCallback(async (raw, id) => {
    try { session.current = { key: await importKey(raw), vault: id }; } finally { wipe(raw); }
    verifiedAt.current = Date.now();
    await refresh();
    const now = session.current;
    if (!now) return;
    setVault(id);
    setPhase('unlocked');
    const { docs } = await getVault();
    for (const doc of docs.filter(d => d.vault === id)) {
      const { deletedAt } = await open(now.key, doc).catch(() => ({}));
      if (deletedAt && Date.now() - new Date(deletedAt) > TRASH_DAYS * 86400_000) await removeFromVault('vault', doc._id);
    }
  }, [refresh]);

  const open1 = useCallback(async (unlock, message) => {
    for (const k of keys) { try { return [await unlock(k), k._id]; } catch (e) { if (e.name !== 'OperationError') throw e; /* it does not fit; the next one */ } }
    throw new Error(message);
  }, [keys]);

  // Returns why the fingerprint could not be turned on, if it was asked for and failed. The Vault opens anyway.
  const openWithPassword = useCallback(async (password, { fingerprint } = {}) => {
    const [raw, id] = await open1(k => unlockWithPassword(k, password), WRONG);
    let problem = null;
    if (fingerprint) await duringCeremony(() => rememberFingerprint(id, toB64(raw))).catch(e => { problem = e.message; });
    await enter(raw, id);
    return problem;
  }, [open1, enter, duringCeremony]);

  const openWithRecovery = useCallback(async text => {
    const bytes = parseRecoveryKey(text);
    const [raw, id] = await open1(k => unlockWithRecovery(k, bytes), "That recovery key doesn't open this Vault").finally(() => wipe(bytes));
    recoveredRaw.current = raw.slice(); // for the new master password, wiped after that
    setRecovered(true);
    await enter(raw, id);
  }, [open1, enter]);

  const finger = keys.find(k => fingerprintFor(k._id))?._id;
  // When the fingerprints on the phone changed, that key is gone: the screens then have to offer turning it on again
  const touchFinger = useCallback(id => duringCeremony(() => openFingerprint(id)).catch(async e => { if (e.code === 'GONE') await refresh(); throw e; }), [duringCeremony, refresh]);
  const openWithFinger = useCallback(async () => enter(fromB64(await touchFinger(finger)), finger), [finger, enter, touchFinger]);

  // ── Setting up ──

  // Another phone may have made a Vault already. Two of them would be two passwords for one person's items.
  const checkDrive = useCallback(async () => {
    const problem = await syncFresh();
    if (problem) throw new Error('Connect to the internet once to set up the Vault. Notespace has to check that your other phones have none yet.');
    const { keys: locked } = await getVault();
    if (!locked.length) return;
    await refresh();
    throw new Error('You already have a Vault');
  }, [refresh]);

  // Returns the raw key, for turning on the fingerprint. The caller hands it to enter(), which wipes it.
  const setUp = useCallback(async (password, recovery) => {
    await checkDrive();
    const [id, raw] = [newId(), randomBytes(32)];
    await addToVault('vaultkeys', { _id: id, password: await lockWithPassword(raw, id, password), recovery: await lockWithRecovery(raw, id, recovery.bytes) });
    await syncFresh();
    // Set up on two phones in the same moment: the first one counts, the other is still empty
    // shortcut: with Drive's list a moment behind, both can stay. Each then opens with its own password.
    if ((await getVault()).keys[0]._id !== id) {
      wipe(raw);
      await removeFromVault('vaultkeys', id);
      await refresh();
      throw new Error('A Vault was just set up on another phone');
    }
    return { raw, id };
  }, [checkDrive, refresh]);

  // ── Asking again before something is shown, copied or deleted ──

  const ensureVerified = useCallback((reason, { passwordOnly = false } = {}) => {
    if (!passwordOnly && Date.now() - verifiedAt.current < VERIFIED_FOR) return Promise.resolve();
    return new Promise((resolve, reject) => setReverify({ resolve, reject, reason, passwordOnly }));
  }, []);
  const verified = useCallback(() => { verifiedAt.current = Date.now(); setReverify(r => { r?.resolve(); return null; }); }, []);
  const cancelVerify = useCallback(() => setReverify(r => { r?.reject(new Error('Cancelled')); return null; }), []);

  const rawKey = useCallback(async password => {
    const mine = (await getVault()).keys.find(k => k._id === session.current?.vault);
    if (!mine) throw new Error('Vault locked');
    return unlockWithPassword(mine, password).catch(e => { throw e.name === 'OperationError' ? new Error(WRONG) : e; });
  }, []);
  const verifyWithPassword = useCallback(async password => { wipe(await rawKey(password)); verified(); }, [rawKey, verified]);
  const verifyWithFinger = useCallback(async () => { await touchFinger(session.current.vault); verified(); }, [touchFinger, verified]);

  // ── Changing items ──

  const needKey = () => { if (!session.current) throw new Error('Vault locked'); return session.current; };
  const add = useCallback(async body => {
    const { key, vault: id } = needKey();
    const _id = newId();
    await addToVault('vault', { _id, vault: id, data: await seal(key, id, _id, body) });
    return _id;
  }, []);
  // `from`: the item as it was on the screen, to notice what another phone changed since
  const change = useCallback(async (from, body) => {
    const { key, vault: id } = needKey();
    await updateVault('vault', from.id, { data: await seal(key, id, from.id, body) }, { data: from.doc.data });
    await refresh();
  }, [refresh]);

  const createItems = useCallback(async (list, onProgress) => {
    const ids = [];
    try {
      for (const { categoryId, data } of list) {
        ids.push(await add({ type: 'item', categoryId, deletedAt: null, ...withHistory(null, data) }));
        onProgress?.(ids.length);
      }
    } finally { await refresh(); }
    return ids;
  }, [add, refresh]);
  const updateItem = useCallback((from, categoryId, next) => change(from, { type: 'item', ...withHistory(from.data, next), categoryId, deletedAt: from.deletedAt || null }), [change]);
  const trashItem = useCallback(item => (item.broken ? removeFromVault('vault', item.id).then(refresh) : change(item, { ...bodyOf(item), deletedAt: new Date().toISOString() })), [change, refresh]);
  const restoreItem = useCallback(item => change(item, { ...bodyOf(item), deletedAt: null }), [change]);
  const purgeItem = useCallback(async item => { await removeFromVault('vault', item.id); await refresh(); }, [refresh]);

  // Nothing is lost by choosing: a password that differs stays in the item's history
  const resolveConflict = useCallback(async ({ id, stamp, mine, online }, choice) => {
    const { key, vault: v } = needKey();
    if (choice === 'both') await add({ ...mine, title: `${mine.title || 'Untitled'} (copy)` });
    const body = choice === 'mine' ? keepPassword(mine, online) : choice === 'online' ? keepPassword(online, mine) : online;
    await settleAs(id, stamp, { data: await seal(key, v, id, body) }).catch(e => { throw new Error(e === 'Changed again' ? 'It was changed again meanwhile. Please look once more.' : String(e.message || e)); }).finally(refresh);
  }, [add, refresh]);

  const saveCategory = useCallback(async ({ id, name, icon = 'tag', template = [] }) => {
    const body = { type: 'category', name: name.trim().slice(0, 40), icon, template: template.slice(0, 20) };
    if (!id) { const made = await add(body); await refresh(); return made; }
    const { docs } = await getVault();
    await change({ id, doc: docs.find(d => d._id === id) }, body);
    return id;
  }, [add, change, refresh]);
  // Its items show up under "API key / Secure note" (categoryById)
  const deleteCategory = useCallback(async id => { await removeFromVault('vault', id); await refresh(); }, [refresh]);

  // ── Settings ──

  const changeKey = useCallback(async (raw, work) => {
    try {
      const { vault: id } = needKey();
      const mine = (await getVault()).keys.find(k => k._id === id);
      await updateVault('vaultkeys', id, await work(raw, id, mine));
      await refresh();
    } finally { wipe(raw); }
  }, [refresh]);
  const changePassword = useCallback(async (current, next) => {
    const raw = recoveredRaw.current ? recoveredRaw.current.slice() : await rawKey(current);
    await changeKey(raw, async (r, id, mine) => ({ password: await lockWithPassword(r, id, next, mine.password) }));
    if (recoveredRaw.current) wipe(recoveredRaw.current);
    recoveredRaw.current = null;
    setRecovered(false);
  }, [rawKey, changeKey]);
  // Returns the new recovery key as text. The old one stops working.
  const changeRecovery = useCallback(async password => {
    const made = newRecoveryKey();
    try { await changeKey(await rawKey(password), async (r, id, mine) => ({ recovery: await lockWithRecovery(r, id, made.bytes, mine.recovery) })); } finally { wipe(made.bytes); }
    return made.text;
  }, [rawKey, changeKey]);
  const turnOnFinger = useCallback(async password => {
    const raw = await rawKey(password);
    try { await duringCeremony(() => rememberFingerprint(session.current.vault, toB64(raw))); } finally { wipe(raw); }
    await refresh();
  }, [rawKey, duringCeremony, refresh]);
  const turnOffFinger = useCallback(async () => { await forgetFingerprint(); await refresh(); }, [refresh]);
  const changeMinutes = useCallback(m => { localStorage.setItem(MINUTES, m); setMinutes(m); }, []);
  const deleteVault = useCallback(async () => {
    const { vault: id } = needKey();
    for (const d of (await getVault()).docs) if (d.vault === id) await removeFromVault('vault', d._id);
    await removeFromVault('vaultkeys', id);
    if (fingerprintFor(id)) await forgetFingerprint();
    lock();
    await refresh();
  }, [lock, refresh]);

  const value = useMemo(() => ({
    phase, items, categories, conflicts, recovered, reverify, minutes, vault,
    canUseFinger: !!vaultDevice, hasFinger: !!finger, vaultKeys: keys.find(k => k._id === vault),
    refresh, lock, enter, duringCeremony, openWithPassword, openWithRecovery, openWithFinger, checkDrive, setUp,
    ensureVerified, cancelVerify, verifyWithPassword, verifyWithFinger,
    createItems, updateItem, trashItem, restoreItem, purgeItem, resolveConflict, saveCategory, deleteCategory,
    changePassword, changeRecovery, turnOnFinger, turnOffFinger, changeMinutes, deleteVault,
  }), [phase, items, categories, conflicts, recovered, reverify, minutes, vault, finger, keys,
    refresh, lock, enter, duringCeremony, openWithPassword, openWithRecovery, openWithFinger, checkDrive, setUp,
    ensureVerified, cancelVerify, verifyWithPassword, verifyWithFinger,
    createItems, updateItem, trashItem, restoreItem, purgeItem, resolveConflict, saveCategory, deleteCategory,
    changePassword, changeRecovery, turnOnFinger, turnOffFinger, changeMinutes, deleteVault]);

  return <VaultContext.Provider value={value}>{children}</VaultContext.Provider>;
}

export const useVault = () => useContext(VaultContext);
