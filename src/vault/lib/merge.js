import { open, seal } from '../crypto/keys.js';

// Brings two versions of a Vault item together, after they were decrypted. `base`: what both came from, if known.
const sorted = v => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => [k, sorted(v[k])])) : v);
const text = v => JSON.stringify(sorted(v)) ?? 'null';
export const same = (a, b) => text(a ?? null) === text(b ?? null);

const LAST = 10;
const history = (...lists) => [...new Map(lists.flatMap(l => l || []).map(h => [`${h.password} ${h.changedAt}`, h])).values()]
  .sort((a, b) => (a.changedAt === b.changedAt ? (a.password < b.password ? 1 : -1) : a.changedAt < b.changedAt ? 1 : -1)).slice(0, LAST);

// What is saved next to `before`: a replaced password goes into the history
export function withHistory(before, next) {
  const old = before?.password || '';
  const data = { ...next, history: before?.history || next.history || [], passwordChangedAt: before?.passwordChangedAt || next.passwordChangedAt || null };
  if (old === (next.password || '')) return data;
  data.passwordChangedAt = next.password ? (!before && next.passwordChangedAt) || new Date().toISOString() : null;
  if (old) data.history = history([{ password: old, changedAt: new Date().toISOString() }], data.history);
  return data;
}

// `chosen`, with a password that only the other version had in its history: choosing never loses one
export const keepPassword = (chosen, other) => ({
  ...chosen,
  history: history(chosen.history, other.history, other.password && other.password !== chosen.password ? [{ password: other.password, changedAt: new Date().toISOString() }] : []),
});

// Must give the same on both phones, whichever of the two is "mine" there. `clash`: a person has to choose.
export function mergeItem(base, mine, online) {
  const body = {};
  let clash = false;
  const changed = side => Object.keys({ ...base, ...side }).some(k => k !== 'deletedAt' && !same(base?.[k], side[k]));
  for (const k of Object.keys({ ...mine, ...online }).sort()) {
    const [b, m, o] = [base?.[k], mine[k], online[k]];
    if (same(m, o)) body[k] = m;
    else if (k === 'history') body[k] = history(m, o);
    else if (base && same(m, b)) body[k] = o;
    else if (base && same(o, b)) body[k] = m;
    else if (k === 'passwordChangedAt' || k === 'deletedAt') body[k] = (m || '') > (o || '') ? m : o;
    else clash = true;
  }
  // In the trash on one phone, changed on the other: the change is kept
  if (!mine.deletedAt !== !online.deletedAt && changed(mine.deletedAt ? online : mine)) body.deletedAt = null;
  return { body, clash };
}

// Items changed on two phones. Most can be brought together once they can be read; what is returned is for the person.
export async function settle({ conflicts, resolve }, { key, vault }) {
  const left = [];
  for (const c of await conflicts()) {
    if (c.kind !== 'vault' || c.mine.vault !== vault) continue;
    const [mine, online, base] = await Promise.all([c.mine, c.online, { ...c.mine, ...c.base }].map(d => open(key, d).catch(() => null)));
    let data;
    if (!mine || !online) data = (mine ? c.mine : c.online).data;
    else {
      const { body, clash } = mergeItem(c.base.data ? base : null, mine, online);
      if (clash) { left.push({ id: c.id, stamp: c.stamp, mine, online, changedAt: c.online.updatedAt }); continue; }
      // The same thing encrypted twice looks different. Both phones have to take the same one of the two.
      if (same(body, mine) && same(body, online)) data = c.mine.data.ct > c.online.data.ct ? c.mine.data : c.online.data;
      else data = same(body, online) ? c.online.data : same(body, mine) ? c.mine.data : await seal(key, vault, c.id, body);
    }
    await resolve(c.id, c.stamp, { data }).catch(e => { if (e !== 'Changed again') throw e; });
  }
  return left;
}
