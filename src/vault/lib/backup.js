// The encrypted backup holds what Drive holds: the locked key and encrypted items. It opens with the master password or
// recovery key from when it was made.
import { importKey, open, unlockWithPassword, unlockWithRecovery } from '../crypto/keys.js';
import { parseRecoveryKey } from '../crypto/recovery.js';
import { wipe } from '../crypto/encoding.js';

const FORMAT = 'notespace-vault-backup';

export const buildBackup = (keys, docs) => ({
  format: FORMAT, version: 2, exportedAt: new Date().toISOString(),
  keys: { _id: keys._id, password: keys.password, recovery: keys.recovery },
  docs: docs.map(({ _id, vault, data }) => ({ _id, vault, data })),
});

export function readBackupFile(text) {
  let json;
  try { json = JSON.parse(text); } catch { /* below */ }
  if (json?.format !== FORMAT) throw new Error("This isn't a Notespace Vault backup");
  if (json.version !== 2 || !json.keys || !Array.isArray(json.docs)) throw new Error('This backup is from the old Notespace website, which this app can’t read. There, export a CSV and import that.');
  return json;
}

// `secret` is { password } or { recoveryKey }
export async function openBackup({ keys, docs }, secret) {
  const bytes = secret.recoveryKey && parseRecoveryKey(secret.recoveryKey);
  const raw = await (bytes ? unlockWithRecovery(keys, bytes) : unlockWithPassword(keys, secret.password)).catch(() => {
    throw new Error(bytes ? "That recovery key doesn't open this backup" : 'Wrong password for this backup');
  });
  const key = await importKey(raw);
  wipe(raw);
  const all = await Promise.all(docs.map(async d => { try { return { id: d._id, ...await open(key, d) }; } catch { return null; } }));
  return { items: all.filter(d => d?.type === 'item' && !d.deletedAt), categories: all.filter(d => d?.type === 'category'), failed: all.filter(d => !d).length };
}
