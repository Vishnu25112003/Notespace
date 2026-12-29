// The Vault's encryption. One random key locks every item. That key itself is only ever stored locked, once by the
// master password and once by the recovery key, so changing either never touches the items.
import { argon2id } from 'hash-wasm';
import { utf8, utf8d, toB64, fromB64, randomBytes, wipe } from './encoding.js';

// Stored beside the key, so the cost can be raised later without breaking older vaults
const KDF = { alg: 'argon2id', m: 65536, t: 3, p: 1 };
const AES = { name: 'AES-GCM', length: 256 };

// Not extractable: once imported, the raw bytes can't be read back out
export const importKey = raw => crypto.subtle.importKey('raw', raw, AES, false, ['encrypt', 'decrypt']);

// `place` says where the result belongs. Moved to another place it does not open any more.
async function encrypt(key, bytes, place) {
  const iv = randomBytes(12);
  return { iv: toB64(iv), ct: toB64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8.encode(place) }, key, bytes)) };
}
const decrypt = async (key, { iv, ct }, place) => new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv), additionalData: utf8.encode(place) }, key, fromB64(ct)));

const placeOf = (vault, id) => `ns-vault:v2:${vault}:${id}`;

export async function seal(key, vault, id, value) {
  const bytes = utf8.encode(JSON.stringify(value));
  try { return await encrypt(key, bytes, placeOf(vault, id)); } finally { wipe(bytes); }
}

export async function open(key, doc) {
  const bytes = await decrypt(key, doc.data, placeOf(doc.vault, doc._id));
  try { return JSON.parse(utf8d.decode(bytes)); } finally { wipe(bytes); }
}

// ── What locks the key ──

async function fromPassword(password, { m, t, p, salt }) {
  const hash = await argon2id({ password: password.normalize('NFKC'), salt: fromB64(salt), parallelism: p, iterations: t, memorySize: m, hashLength: 32, outputType: 'binary' });
  try { return await importKey(hash); } finally { wipe(hash); }
}

async function fromRecovery(bytes) {
  const base = await crypto.subtle.importKey('raw', bytes, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: utf8.encode('notespace-vault'), info: utf8.encode('recovery-v2') }, base, AES, false, ['encrypt', 'decrypt']);
}

// `at` decides between two phones that both changed theirs, so it always moves on, whatever the clock says
const later = before => Math.max(Date.now(), (before?.at || 0) + 1);

export async function lockWithPassword(raw, vault, password, before) {
  const kdf = { ...KDF, salt: toB64(randomBytes(16)) };
  return { at: later(before), kdf, key: await encrypt(await fromPassword(password, kdf), raw, placeOf(vault, 'password')) };
}
export const lockWithRecovery = async (raw, vault, bytes, before) => ({ at: later(before), key: await encrypt(await fromRecovery(bytes), raw, placeOf(vault, 'recovery')) });

// Both give the raw key and throw when it does not open. Whoever calls wipes it.
export const unlockWithPassword = async ({ _id, password: { kdf, key } }, password) => decrypt(await fromPassword(password, kdf), key, placeOf(_id, 'password'));
export const unlockWithRecovery = async ({ _id, recovery: { key } }, bytes) => decrypt(await fromRecovery(bytes), key, placeOf(_id, 'recovery'));
