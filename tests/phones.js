// Phones without a screen, in one process: the app's storage and sync, each with its own memory and database
import { registerHooks } from 'node:module';
import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';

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
export const useDrive = next => { drive = next; return drive; };
globalThis.fetch = async (url, options) => {
  const request = new Request(url, options);
  const answer = await drive.handle({ method: request.method, url, type: request.headers.get('content-type'), body: Buffer.from(await request.arrayBuffer()) });
  if (answer === 'cut') throw new TypeError('Failed to fetch');
  return new Response(answer.status === 204 ? null : answer.body, answer);
};

let made = 0;
const started = [];
export const stopPhones = () => started.splice(0).forEach(stop => stop());
export async function newPhone() {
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

export const random = seed => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
