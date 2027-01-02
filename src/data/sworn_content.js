// wardencall2 (wardencall_report item 4, Scott 12/28 "go with recs"): the Sworn Company talent, behind ?sworn=1 (default off).
// A third option on the Warden's Oathkeeper tier 3 fork, beside Challenge and Kept Name. It is a trade that costs the
// Warden real power: his own damage drops, his Ashsworn get more health, and Taunt calls a fallen one back at half health.
// The Iron Marshal takes it where he took Challenge (his level 25 point, src/data/builds2_cap30.js); no other build changes.
//
// applySworn(content) returns a NEW content object: content.builds2 and the Warden's class data are copied, never written
// (buildContent()'s own tables and src/data/builds2.js's BUILDS2 are untouched, so the flag-off game is today's). main.js
// loads this module only with ?sworn=1 (a dynamic import). The sim rule for the recall is src/sim/scripts_b2.js
// (`b2_sworn_company`, a no-op unless a hero holds this node). The talents window reads the new class data through
// src/ui/talents2.js setB2Classes. Every player-facing word here is a draft for Scott (done/wardencall2.md).
import { mod, abl, pct } from './builds2_kit.js';

export const SWORN_NODE_ID = 'b2_warden_oathkeeper_sworn_company';
export const SWORN = {
  health: 0.25,      // each Ashsworn's share of the Warden's health (0.20 without it): +25%
  recallAt: 0.5,     // Taunt calls one fallen Ashsworn back at this share of its health
  damage: 0.9,       // the cost: the Warden's own damage x0.9 (his Ashsworn's cuts are their own numbers and do not drop)
};
export const SWORN_TEXT = `Your Ashsworn have 25% more health, and Taunt calls back one that fell, at half health. You deal ${Math.round((1 - SWORN.damage) * 100)}% less damage.`;

/** The node, in the shape src/data/builds2_kit.js nodeMaker gives (fork 'c': the third side of the tier 3 fork). */
export function swornNode() {
  return {
    id: SWORN_NODE_ID, cls: 'warden', track: 'oathkeeper', tier: 3, maxRanks: 1, name: 'Sworn Company', icon: 'warden_bulwark_shieldbearers_vow',
    text: SWORN_TEXT, fork: 'c',
    byRank: [{ script: 'b2_sworn_company', mods: [mod('damageDone', { mul: pct(SWORN.damage) })],
      modAbility: [abl('warden_iron_muster', 'effects.0.object.hpPct', { set: SWORN.health }), abl('warden_iron_muster', 'effects.1.object.hpPct', { set: SWORN.health })] }],
  };
}

const CHALLENGE = 'b2_warden_oathkeeper_challenge';
/** The content with Sworn Company on (a new object; nothing shared is written). */
export function applySworn(content) {
  const b2 = content.builds2;
  if (!b2 || !b2.classes || !b2.classes.warden) return content;
  const w = b2.classes.warden;
  const node = swornNode();
  const builds = w.builds.map((b) => (b.id !== 'iron_marshal' ? b : {
    ...b,
    forks: b.forks.map((f) => (f === 'challenge' ? 'sworn_company' : f)),
    path: b.path.map((id) => (id === CHALLENGE ? SWORN_NODE_ID : id)),
  }));
  const tracks = w.tracks.map((t) => (t.id === 'oathkeeper' ? { ...t, chip: 'Pack, Friend, Sworn' } : t));
  const warden = { ...w, tracks, nodes: { ...w.nodes, [SWORN_NODE_ID]: node }, builds };
  return { ...content, sworn: true, builds2: { ...b2, classes: { ...b2.classes, warden } } };
}
