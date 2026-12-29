// Three phones with one Google account do random things at random moments, over a connection that breaks. Whatever
// happens: no written word is lost, and in the end all phones and Google Drive have the same.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { FakeDrive } from './fakeDrive.js';

// Every phone gets its own copy of the app's modules
registerHooks({
  resolve(name, context, next) {
    const found = next(name, context);
    const phone = context.parentURL?.match(/\?phone=.+$/)?.[0];
    return phone && found.url.includes('/src/') ? { ...found, url: found.url + phone } : found;
  },
});
console.warn = () => {}; // Capacitor's, about the second phone
globalThis.window = globalThis;
globalThis.document = { hidden: true, addEventListener() {} }; // nothing by itself, only the syncs asked for here
globalThis.addEventListener ??= () => {};
globalThis.dispatchEvent = () => true;
globalThis.testGoogle = { getToken: async () => ({ token: 't' }), forgetToken: async () => {} };

let drive;
globalThis.fetch = async (url, options) => {
  const request = new Request(url, options);
  const answer = await drive.handle({ method: request.method, url, type: request.headers.get('content-type'), body: Buffer.from(await request.arrayBuffer()) });
  if (answer === 'cut') throw new TypeError('Failed to fetch');
  return new Response(answer.status === 204 ? null : answer.body, answer);
};

let made = 0;
const started = [];
afterEach(() => started.splice(0).forEach(stop => stop())); // their timers would keep the test running
async function newPhone() {
  const id = `?phone=${++made}`;
  const store = await import(`../src/store.js${id}`);
  const { startSync, stopSync, sync } = await import(`../src/sync.js${id}`);
  globalThis.indexedDB = new IDBFactory();
  store.openStore('ravi@example.com');
  started.push(stopSync);
  await startSync('ravi@example.com');
  await sync();
  return { store, sync };
}

const random = seed => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const paragraph = text => ({ type: 'paragraph', content: [{ type: 'text', text }] });

async function everything(phone) {
  const docs = {};
  for (const kind of ['notes', 'sections', 'pages', 'drawings']) {
    for (const { _id } of await phone.store.list(kind)) docs[`${kind} ${_id}`] = await phone.store.get(kind, _id);
  }
  return docs;
}

async function scenario(seed, steps) {
  const rnd = random(seed);
  const pick = list => list[Math.floor(rnd() * list.length)];
  drive = new FakeDrive();
  const phones = [await newPhone(), await newPhone(), await newPhone()];
  let trouble = 0.12;
  const disturb = () => { const r = rnd(); return r < trouble ? 'cut' : r < trouble * 1.3 ? { status: 500, reason: 'backendError' } : undefined; };
  drive.before = async () => { for (let i = rnd() * 4; i > 0; i--) await new Promise(setImmediate); return disturb(); };
  drive.after = disturb; // it worked, but the phone never hears of it
  drive.hidden = (file, next) => trouble > 0 && next - file < 6 && rnd() < 0.3;
  const words = new Set(); // written, and never deleted on purpose
  const working = new Set();

  for (let i = 0; i < steps; i++) {
    const phone = pick(phones);
    const { store } = phone;
    const kind = pick(['notes', 'notes', 'pages']);
    const doc = pick(await store.list(kind));
    const action = rnd();
    const word = `w${seed}x${i}_`;
    if (!doc || action < 0.06) {
      if (kind === 'notes') await store.create('notes', { title: 'Note' });
      else {
        const section = pick(await store.list('sections')) || await store.create('sections', { title: 'Section' });
        await store.create('pages', { sectionId: section._id, title: 'Page', parentId: pick([null, ...(await store.pagesOf(section._id)).map(p => p._id)]) });
      }
    } else if (action < 0.55) {
      // One more paragraph, or a word more in one
      const { content } = await store.get(kind, doc._id).catch(() => ({}));
      if (!content) continue; // a sync has just removed it
      const blocks = structuredClone(content.content || []);
      if (blocks.length && rnd() < 0.4) pick(blocks).content[0].text += ` ${word}`; else blocks.splice(Math.floor(rnd() * (blocks.length + 1)), 0, paragraph(word));
      await store.update(kind, doc._id, { content: { type: 'doc', content: blocks } }, { content }).then(() => words.add(word), e => assert.equal(e, 'Not found'));
    } else if (action < 0.6) {
      const ids = (await store.pagesOf(doc.sectionId)).map(p => p._id);
      if (kind === 'pages') await store.reorder(doc.sectionId, { parentId: null, orderedIds: ids.reverse() });
    } else if (action < 0.65) {
      // Only what this phone shows is deleted on purpose
      await Promise.all(working);
      const shown = await everything(phone);
      const [k, id] = kind === 'pages' && rnd() < 0.4 ? ['sections', doc.sectionId] : [kind, doc._id];
      await store.remove(k, id);
      const left = JSON.stringify(await everything(phone));
      for (const w of JSON.stringify(shown).match(/w\d+x\d+_/g) || []) if (!left.includes(w)) words.delete(w);
    } else if (action < 0.7) {
      const [c] = await store.conflicts();
      if (c) await store.resolve(c.id, c.stamp, {}, true).catch(e => assert.equal(e, 'Changed again'));
    } else {
      const s = phone.sync().finally(() => working.delete(s));
      working.add(s);
      if (rnd() < 0.5) await s; // else the next things happen meanwhile
    }
  }
  await Promise.all(working);

  trouble = 0;
  let before;
  for (let round = 0; round < 25; round++) {
    for (const phone of phones) {
      await phone.sync(); await phone.sync();
      for (const c of await phone.store.conflicts()) await phone.store.resolve(c.id, c.stamp, {}, true);
    }
    const now = JSON.stringify([...drive.files.keys()]);
    if (now === before && (await Promise.all(phones.map(p => p.store.counts()))).every(c => !c.waiting && !c.conflicts)) break;
    before = now;
  }

  const [a, b, c] = await Promise.all(phones.map(everything));
  const label = `seed ${seed}`;
  assert.deepEqual(b, a, `${label}: phones 1 and 2 differ`);
  assert.deepEqual(c, a, `${label}: phones 1 and 3 differ`);
  assert.deepEqual(await everything(await newPhone()), a, `${label}: a new phone does not get everything`);
  const all = JSON.stringify(a);
  assert.deepEqual([...words].filter(w => !all.includes(w)), [], `${label}: lost words`);
  const versions = drive.names().map(n => n.split('.')[1]);
  assert.equal(new Set(versions).size, versions.length, `${label}: old versions were left in Drive`);
  started.splice(0).forEach(stop => stop());
  return words.size;
}

const RUNS = Number(process.env.RUNS || 100), FIRST = Number(process.env.SEED || 1);
test('no word is lost in random use of three phones', { timeout: 100_000 }, async () => {
  let words = 0;
  for (let seed = FIRST; seed < FIRST + RUNS; seed++) words += await scenario(seed, 90);
  assert.ok(words > RUNS * 10, `only ${words} words were checked`);
});
