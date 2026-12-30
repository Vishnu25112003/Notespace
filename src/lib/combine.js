// Brings two versions of a note, page, section or drawing together. `base` is a version both came from, if known.
import { mergeParts, sameText, withPreviews } from './merge.js';

const OWN = new Set(['_id', 'createdAt', 'updatedAt', 'searchText']);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const fields = (...docs) => [...new Set(docs.flatMap(d => Object.keys(d)))].filter(k => !OWN.has(k));

export const equal = (a, b) => fields(a, b).every(k => same(a[k], b[k]));

// `clash`: both changed the same thing and a person has to choose. The rest of `doc` is right even then.
// Must give the same on both phones, whichever of the two is "mine" there.
export function combine(base, mine, online) {
  const newest = mine.updatedAt === online.updatedAt ? JSON.stringify(mine) > JSON.stringify(online) : mine.updatedAt > online.updatedAt;
  const doc = { ...online, updatedAt: newest ? mine.updatedAt : online.updatedAt };
  let clash = false;
  for (const k of fields(mine, online)) {
    const [b, m, o] = [base?.[k], mine[k], online[k]];
    const known = !!base && k in base;
    if (same(m, o)) continue;
    // Only one side has this field, like a task ticked on one phone. Fields are never taken away, so it was added.
    if (m === undefined || o === undefined) { doc[k] = m ?? o; continue; }
    // The Vault's locked keys: the one made last counts, also when its base is not known
    if (m?.at && o?.at) doc[k] = (m.at === o.at ? JSON.stringify(m) > JSON.stringify(o) : m.at > o.at) ? m : o;
    else if (sameText(m, o)) doc[k] = known && same(m, b) ? o : known && same(o, b) ? m : newest ? m : o;
    else if (known && sameText(m, b)) doc[k] = k === 'content' ? withPreviews(o, m, b) : o;
    else if (known && sameText(o, b)) doc[k] = k === 'content' ? withPreviews(m, o, b) : m;
    else if (k === 'content' && known) {
      const parts = mergeParts(...[b, m, o].map(v => v?.content || []));
      if (parts.every(p => p.pick)) doc[k] = { type: 'doc', content: parts.flatMap(p => p[p.pick]) };
      else { clash = true; doc[k] = m; }
    } else if (['title', 'content', 'sceneData', 'data'].includes(k)) { clash = true; doc[k] = m; }
    else doc[k] = newest ? m : o;
  }
  return { doc, clash };
}
