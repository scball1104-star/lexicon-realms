// Entity lists by kind, kept in state.ents order (speed2 lane, 2026-11-28). Perf only: no rule reads anything here that
// a full walk of state.ents would not give, in the same order, so the sim's results (and its state hash) are unchanged.
//
//   touchEnts(ents)        call on every add or remove (world.js add / remove are the only places state.ents changes)
//   entsOfKind(ents, kind) the entities of that kind, in state.ents order; rebuilt only after a touch
//
// One world holds about 1,100 entities (794 foes, 185 objects, 111 npcs) and a handful of heroes, so a foe looking for a
// hero to aggro (ai.js scan) or a moving foe checking the blocking objects (world.js blockedByObject) walked every one of
// them. An entity's kind never changes; zone, position and death are still read live by the callers.
const meta = new WeakMap();   // the ents array -> { ver, lists: { kind: { ver, arr } } } (a restored world has a new array)

export function touchEnts(ents) {
  const m = meta.get(ents);
  if (m) m.ver++;
}

export function entsOfKind(ents, kind) {
  let m = meta.get(ents);
  if (!m) meta.set(ents, (m = { ver: 0, lists: Object.create(null) }));
  const l = m.lists[kind];
  if (l && l.ver === m.ver) return l.arr;
  const arr = [];
  for (const e of ents) if (e.kind === kind) arr.push(e);
  m.lists[kind] = { ver: m.ver, arr };
  return arr;
}
