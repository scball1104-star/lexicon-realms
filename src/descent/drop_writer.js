// The Deepfound drop writer (BACKLOG 219): the ONLY code path that may change the REAL hero while a Long Descent run is
// live. Everything else in a run touches only the temporary run hero (src/descent/flow.js), and the hero's slot is locked
// (src/ui/save.js createCharStore lock): update() refuses it, so only writeLocked() with the run's own token gets through.
//
// TODO(row 219, piece 1, slice 2): Deepfound pieces. Not used in slice 1: nothing calls it, and no drop is written yet.
// What slice 2 must keep (the brief, "APPROVED with changes"):
//   - a piece is made for the real hero (item level = real level + 3 at floors 1 to 5, + 4 at 6 to 10, + 5 deeper; its own
//     wear level), from the run seed's own stream (content.descent.rng(seed, 'deep<floor>'));
//   - it goes to the real hero the moment it is found and survives a crash or reload, written ONCE: the piece carries a
//     drop id (seed, floor, boss) and the hero keeps the ids it has taken, so a replayed landing never writes it twice;
//   - falling never loses it; it is bound (no trade, low sell price).
// Test it the way qa/tests/descent_save.test.mjs tests the run: a tab that dies at every write, and a torn write.

/** Give the real hero `charId` one Deepfound piece, once. `token` is the run's lock token (flow.js keeps it). Returns
 *  'written' | 'already' | 'refused'. Slice 1: not wired. */
export function writeDeepfound(store, charId, token, drop) {
  if (!store || !drop || typeof drop.id !== 'string' || !drop.item) return 'refused';
  let out = 'refused';
  const ok = store.writeLocked(charId, token, (c) => {
    if (!c.state) return;
    const taken = Array.isArray(c.state.deepTaken) ? c.state.deepTaken : [];
    if (taken.includes(drop.id)) { out = 'already'; return; }
    c.state = { ...c.state, deepTaken: [...taken, drop.id], pendingLoot: [...(c.state.pendingLoot || []), { item: drop.item, qty: 1, inst: drop.inst || null, from: null, at: 0 }] };
    out = 'written';
  });
  return ok ? out : 'refused';
}
