// The Deepfound drop writer (BACKLOG 219): the ONLY code path that may change the REAL hero while a Long Descent run is
// live. Everything else in a run touches only the temporary run hero (src/descent/flow.js), and the hero's slot is locked
// (src/ui/save.js createCharStore lock): update() refuses it, so only writeLocked() with the run's own token gets through.
//
// Slice 2 (row 219, piece 1): its first real use. The flow calls it when the sim says a boss floor gave an award
// (src/sim/descent.js, event descent { kind: 'deep' }):
//   award = { id, floor, item?, inst?, mark? }
//     id     the drop id '<run id>:<floor>': written ONCE. The hero keeps the ids it has taken (state.deep.taken), so a
//            replayed boss (a reload before the landing was saved, then the same floor again) never writes it twice
//     item   a Deepfound piece (inst.deep set by the sim): it goes to the hero's loot waiting strip (state.pendingLoot,
//            the game's own path for loot that did not fit the bag), so the bag, the tooltip and taking it work as for
//            any other piece; falling never loses it (it is written the moment the boss falls)
//     mark   a depth mark (10): state.deep.marks and state.deep.best, and the floor's title (src/data/titles.js
//            deep_tenth), owned once and shown if the hero shows none
//   state.deep = { taken: [ids], cleared: [boss floors ever beaten], best, marks: [floors] }   (optional; missing = none)
//
// Crash safety: one call is one writeLocked(), and writeLocked() puts the old hero list aside first (save.js WAL_KEY):
// a tab that dies before, inside or after the write leaves the hero without the award (the next boss kill of the same
// run writes it) or with it once. qa/tests/descent_drop.test.mjs kills the tab at every write and tears every write.
import { DESCENT_RULES } from '../data/descent.js';
import { TITLES } from '../data/titles.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** A hero state's depth record, clean (missing = none). */
export function deepOf(state) {
  const d = state && isObj(state.deep) ? state.deep : {};
  const ints = (a) => (Array.isArray(a) ? a.filter((x) => Number.isInteger(x) && x > 0) : []);
  return { taken: Array.isArray(d.taken) ? d.taken.filter((x) => typeof x === 'string') : [], cleared: ints(d.cleared), best: Number.isInteger(d.best) ? d.best : 0, marks: ints(d.marks) };
}
/** The state with the award in it (pure; the caller has checked the id is new). */
export function applyAward(state, award) {
  const d = deepOf(state);
  const keep = DESCENT_RULES.deep.keepIds;
  const deep = {
    taken: [...d.taken, award.id].slice(-keep),
    cleared: [...new Set([...d.cleared, award.floor | 0])].filter((x) => x > 0).sort((a, b) => a - b),
    best: Math.max(d.best, award.mark ? award.mark | 0 : 0),
    marks: award.mark && !d.marks.includes(award.mark | 0) ? [...d.marks, award.mark | 0].sort((a, b) => a - b) : d.marks,
  };
  const out = { ...state, deep };
  if (award.item) out.pendingLoot = [...(Array.isArray(state.pendingLoot) ? state.pendingLoot : []), { item: award.item, qty: 1, inst: award.inst || null, from: null, at: 0 }];
  const tid = award.mark ? DESCENT_RULES.marks[award.mark] : null;
  if (tid && TITLES[tid]) {
    const own = Array.isArray(state.titles) ? state.titles : [];
    if (!own.includes(tid)) out.titles = [...own, tid];
    if (!state.title) out.title = tid;
  }
  return out;
}

/** Give the real hero `charId` one award, once. `token` is the run's lock token (flow.js keeps it).
 *  Returns 'written' | 'already' | 'refused' (no lock, a forged token, a bad award, or storage refused: nothing changed). */
export function writeDeepfound(store, charId, token, award) {
  if (!store || !isObj(award) || typeof award.id !== 'string' || !award.id || !(award.floor > 0)) return 'refused';
  if (award.item && (typeof award.item !== 'string' || !isObj(award.inst) || !isObj(award.inst.deep))) return 'refused';
  const c = store.get(charId);
  if (!c || !isObj(c.state)) return 'refused';
  if (deepOf(c.state).taken.includes(award.id)) return 'already';
  const ok = store.writeLocked(charId, token, (h) => { h.state = applyAward(h.state, award); });
  return ok ? 'written' : 'refused';
}
