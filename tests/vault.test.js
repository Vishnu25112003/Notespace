// The Vault without a screen: encryption, passwords, and bringing changes from several phones together
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeDrive } from './fakeDrive.js';
import { newPhone, random, stopPhones, useDrive } from './phones.js';
import { importKey, lockWithPassword, lockWithRecovery, open, seal, unlockWithPassword, unlockWithRecovery } from '../src/vault/crypto/keys.js';
import { newRecoveryKey, parseRecoveryKey } from '../src/vault/crypto/recovery.js';
import { generatePassphrase, generatePassword } from '../src/vault/crypto/generator.js';
import { keepPassword, mergeItem, settle, withHistory } from '../src/vault/lib/merge.js';
import { buildBackup, openBackup, readBackupFile } from '../src/vault/lib/backup.js';
import { detectAndMap, parseCsv } from '../src/vault/lib/csv.js';

afterEach(stopPhones);
const RAW = () => crypto.getRandomValues(new Uint8Array(32));
const item = (data = {}) => ({ type: 'item', categoryId: 'login', deletedAt: null, title: 'Bank', username: 'ravi', password: 'one', notes: '', history: [], fields: [], ...data });

test('the master password and the recovery key open the same key; nothing else does', async () => {
  const raw = RAW(), recovery = newRecoveryKey();
  const keys = { _id: 'a1', password: await lockWithPassword(raw, 'a1', 'correct horse வணக்கம்'), recovery: await lockWithRecovery(raw, 'a1', recovery.bytes) };
  assert.deepEqual(await unlockWithPassword(keys, 'correct horse வணக்கம்'), raw);
  assert.deepEqual(await unlockWithRecovery(keys, parseRecoveryKey(recovery.text.toLowerCase().replaceAll('-', ' '))), raw);
  await assert.rejects(unlockWithPassword(keys, 'correct horse'));
  await assert.rejects(unlockWithRecovery(keys, newRecoveryKey().bytes));
  await assert.rejects(unlockWithPassword({ ...keys, _id: 'b2' }, 'correct horse வணக்கம்')); // of another vault
  await assert.rejects(unlockWithPassword({ ...keys, password: { ...keys.password, key: keys.recovery.key } }, 'correct horse வணக்கம்'));
  assert.throws(() => parseRecoveryKey('ABCD'), /52 characters/);
});

test('an encrypted item opens only in its own place and unchanged', async () => {
  const key = await importKey(RAW());
  const doc = { _id: 'i1', vault: 'a1', data: await seal(key, 'a1', 'i1', item()) };
  assert.deepEqual(await open(key, doc), item());
  assert.ok(!JSON.stringify(doc).includes('ravi'));
  await assert.rejects(open(key, { ...doc, _id: 'i2' }));
  await assert.rejects(open(key, { ...doc, vault: 'a2' }));
  await assert.rejects(open(key, { ...doc, data: { ...doc.data, ct: doc.data.ct.replace(/^./, c => (c === 'A' ? 'B' : 'A')) } }));
  await assert.rejects(open(await importKey(RAW()), doc));
  await assert.rejects(crypto.subtle.exportKey('raw', key)); // the bytes can't be read back
});

test('changes of different fields go together, the same field is for the person', () => {
  const base = item();
  const [a, b] = [withHistory(base, item({ password: 'two' })), withHistory(base, item({ username: 'priya' }))];
  const { body, clash } = mergeItem(base, a, b);
  assert.deepEqual([body.password, body.username, body.history.map(h => h.password), clash], ['two', 'priya', ['one'], false]);
  assert.deepEqual(mergeItem(base, b, a).body, body); // the same on the other phone
  assert.ok(mergeItem(base, item({ password: 'x' }), item({ password: 'y' })).clash);
  assert.ok(mergeItem(null, item({ notes: 'x' }), item({ notes: 'y' })).clash); // not known what it was
  assert.deepEqual(keepPassword(item({ password: 'x' }), item({ password: 'y' })).history.map(h => h.password), ['y']);
});

test('in the trash on one phone, changed on the other: it comes back out', () => {
  const base = item(), trashed = item({ deletedAt: '2026-12-29' });
  assert.equal(mergeItem(base, trashed, item({ notes: 'new' })).body.deletedAt, null);
  assert.equal(mergeItem(base, item({ notes: 'new' }), trashed).body.deletedAt, null);
  assert.equal(mergeItem(base, trashed, base).body.deletedAt, '2026-12-29');
});

test('a backup opens with the password or the recovery key and skips what is damaged', async () => {
  const raw = RAW(), key = await importKey(raw), recovery = newRecoveryKey();
  const keys = { _id: 'a1', password: await lockWithPassword(raw, 'a1', 'pw'), recovery: await lockWithRecovery(raw, 'a1', recovery.bytes) };
  const doc = async (id, body) => ({ _id: id, vault: 'a1', data: await seal(key, 'a1', id, body), pending: true });
  const docs = [await doc('1', item()), await doc('2', { type: 'category', name: 'Work' }), await doc('3', item({ deletedAt: 'x' })), { ...await doc('4', item()), _id: '5' }];
  const text = JSON.stringify(buildBackup(keys, docs));
  assert.ok(!text.includes('ravi') && !text.includes('Work'));
  for (const secret of [{ password: 'pw' }, { recoveryKey: recovery.text }]) {
    const back = await openBackup(readBackupFile(text), secret);
    assert.deepEqual([back.items.map(i => i.password), back.categories.map(c => c.name), back.failed], [['one'], ['Work'], 1]);
  }
  await assert.rejects(openBackup(readBackupFile(text), { password: 'no' }), /Wrong password/);
  assert.throws(() => readBackupFile('{}'), /isn't a Notespace/);
});

test('generated passwords have what was asked for and differ', () => {
  for (let i = 0; i < 200; i++) assert.match(generatePassword({ length: 8 }), /^(?=.*[A-Z])(?=.*[a-z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8}$/);
  assert.equal(new Set(Array.from({ length: 200 }, () => generatePassphrase())).size, 200);
});

test('a CSV from Chrome is understood, with commas and quotes in a password', () => {
  const { source, items } = detectAndMap(parseCsv('name,url,username,password,note\r\nGitHub,https://github.com,ravi,"a,""b",\r\n'));
  assert.deepEqual([source, items[0].data.title, items[0].data.password], ['Chrome / Edge', 'GitHub', 'a,"b']);
});

test('master password changed on one phone, recovery key on the other: both new ones work, the old ones are gone from Drive', async () => {
  const drive = useDrive(new FakeDrive());
  const raw = RAW(), id = 'a1b2', [first, second] = [newRecoveryKey(), newRecoveryKey()];
  const a = await newPhone();
  await a.store.create('vaultkeys', { _id: id, password: await lockWithPassword(raw, id, 'old'), recovery: await lockWithRecovery(raw, id, first.bytes) });
  await a.sync();
  const b = await newPhone();
  const before = await a.store.get('vaultkeys', id);
  await a.store.update('vaultkeys', id, { password: await lockWithPassword(raw, id, 'new', before.password) });
  await b.store.update('vaultkeys', id, { recovery: await lockWithRecovery(raw, id, second.bytes, before.recovery) });
  await Promise.all([a.sync(), b.sync()]);
  for (let i = 0; i < 4; i++) { await a.sync(); await b.sync(); }
  for (const p of [a, b]) {
    const now = await p.store.get('vaultkeys', id);
    assert.deepEqual([await unlockWithPassword(now, 'new'), await unlockWithRecovery(now, second.bytes)], [raw, raw]);
    await assert.rejects(unlockWithPassword(now, 'old'));
  }
  assert.equal(drive.names('vaultkeys.').length, 1);
  const all = JSON.stringify(drive.json('vaultkeys.'));
  assert.ok(!all.includes(before.password.key.ct) && !all.includes(before.recovery.key.ct), 'An old locked key is still in Drive');
});

test('the same change on two phones at once: both take the same encrypted copy, so they do not send for ever', async () => {
  const key = await importKey(RAW());
  const [base, one, two] = [{ data: await seal(key, 'a1', 'i1', item()) }, ...await Promise.all([0, 1].map(async () => ({ _id: 'i1', vault: 'a1', data: await seal(key, 'a1', 'i1', item({ notes: 'same' })) })))];
  const taken = await Promise.all([[one, two], [two, one]].map(async ([mine, online]) => {
    let data;
    await settle({ conflicts: async () => [{ id: 'i1', stamp: 1, kind: 'vault', mine, online, base }], resolve: async (id, stamp, chosen) => { data = chosen.data; } }, { key, vault: 'a1' });
    return data;
  }));
  assert.notEqual(one.data.ct, two.data.ct);
  assert.deepEqual(taken[0], taken[1]);
});

// Every written value is unique. It may only disappear when a phone that showed it replaced or deleted it.
async function scenario(seed) {
  const rnd = random(seed), pick = list => list[Math.floor(rnd() * list.length)];
  const drive = useDrive(new FakeDrive());
  let trouble = 0.12;
  drive.before = () => (rnd() < trouble ? 'cut' : undefined);
  drive.after = () => (rnd() < trouble ? 'cut' : undefined);
  const key = await importKey(RAW()), vault = 'a1';
  const phones = [await newPhone(), await newPhone(), await newPhone()];
  const values = new Set(), gone = new Set(), working = new Set();
  const all = async p => Promise.all((await p.store.list('vault')).map(async d => ({ doc: d, body: await open(key, d) })));
  const write = async (p, { doc, body }, next) => p.store.update('vault', doc._id, { data: await seal(key, vault, doc._id, withHistory(body, next)) }, { data: doc.data });
  const add = async (p, body) => { const _id = p.store.newId(); await p.store.create('vault', { _id, vault, data: await seal(key, vault, _id, body) }); };
  // Both versions stay: the person keeps the other one, and theirs as a new item
  const settleAll = async p => {
    for (const c of await settle(p.store, { key, vault })) {
      await add(p, c.mine);
      await p.store.resolve(c.id, c.stamp, {}).catch(e => assert.equal(e, 'Changed again'));
    }
  };

  for (let i = 0; i < 50; i++) {
    const p = pick(phones), action = rnd(), value = `v${seed}x${i}_`;
    const editor = p.editor && action < 0.6 ? p.editor : pick(await all(p)); // at times one that was opened long ago
    p.editor = rnd() < 0.4 ? editor : null;
    if (!editor || action < 0.12) { await add(p, item({ title: value, password: `p${value}` })); values.add(value).add(`p${value}`); }
    else if (action < 0.5) {
      const field = pick(['title', 'username', 'password', 'notes']);
      const done = await write(p, editor, { ...editor.body, [field]: value }).then(() => true, e => assert.equal(e, 'Not found'));
      if (done) { values.add(value); if (field !== 'password') gone.add(editor.body[field]); }
      p.editor = null;
    } else if (action < 0.56) { await write(p, editor, { ...editor.body, deletedAt: editor.body.deletedAt ? null : `2026-12-${10 + (i % 20)}` }).catch(e => assert.equal(e, 'Not found')); p.editor = null; }
    else if (action < 0.6) {
      await Promise.all(working);
      const now = (await all(p)).find(x => x.doc._id === editor.doc._id);
      if (now) { for (const v of JSON.stringify(now.body).match(/p?v\d+x\d+_/g) || []) gone.add(v); await p.store.remove('vault', now.doc._id); }
      p.editor = null;
    } else if (action < 0.75) await settleAll(p);
    else { const s = p.sync().finally(() => working.delete(s)); working.add(s); if (rnd() < 0.5) await s; }
  }
  await Promise.all(working);
  trouble = 0;
  let quiet = false;
  for (let round = 0; round < 25 && !quiet; round++) {
    const before = drive.names().join();
    for (const p of phones) { await p.sync(); await settleAll(p); await p.sync(); }
    quiet = before === drive.names().join();
  }
  assert.ok(quiet, `seed ${seed}: the phones keep changing each other`);
  const [a, b, c] = await Promise.all(phones.map(async p => Object.fromEntries((await p.store.list('vault')).map(d => [d._id, d.data.ct]).sort())));
  assert.deepEqual([b, c], [a, a], `seed ${seed}: the phones differ`);
  const text = JSON.stringify((await all(phones[0])).map(x => x.body));
  assert.deepEqual([...values].filter(v => !gone.has(v) && !text.includes(v)), [], `seed ${seed}: lost`);
  const inDrive = [...drive.files.values()].map(f => f.name + f.data.toString()).join();
  assert.ok(![...values, 'login', 'title'].some(v => inDrive.includes(v)), `seed ${seed}: something readable is in Drive`);
  stopPhones();
  return values.size;
}

const RUNS = Number(process.env.RUNS || 40), FIRST = Number(process.env.SEED || 1);
test('no password is lost in random use of three phones, and Drive never has a readable one', { timeout: 100_000 }, async () => {
  let values = 0;
  for (let seed = FIRST; seed < FIRST + RUNS; seed++) values += await scenario(seed);
  assert.ok(values > RUNS * 5, `only ${values} were checked`);
});
