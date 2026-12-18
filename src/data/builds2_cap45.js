// Cap 45 (stage 3, Lampfall and the Lampblack Mine; BRIEF_cap45_lampfall.md section 4, Scott's 24 h default applied
// 2026-11-29): five more points per named build for levels 41 to 45, on the build's own tracks, in the PAST_35 shape of
// src/data/builds2_cap40.js. The level 45 pick is src/data/builds2_l45.js. No new nodes. Gated by qa/sim/builds2.mjs at
// every level to 45.
import { rep, pathMaker } from './builds2_kit.js';

const W = pathMaker('warden'), M = pathMaker('mender'), S = pathMaker('scribe'), F = pathMaker('wayfinder'), I = pathMaker('inkblade');
export const PAST_40 = {
  // Warden
  shieldwheel: [...rep(W('stride', 'unstoppable'), 3), ...rep(W('stride', 'gate_charge'), 2)],
  forge_reaver: [W('cinder', 'bellows'), ...rep(W('bulwark', 'rebuke'), 4)],
  spellbreaker: [W('oathblade', 'keep_the_shield'), W('stride', 'long_stride'), ...rep(W('stride', 'gate_charge'), 2), W('sigilward', 'steady_will')],
  // wardencall (BACKLOG 170): the Iron Marshal (src/data/builds2_warden.js)
  iron_marshal: [...rep(W('bulwark', 'steady_shield'), 3), W('bulwark', 'rooted_stance'), W('bulwark', 'rebuke')],
  // Mender
  tidehammer: [...rep(M('hearth', 'overflow'), 3), M('hearth', 'many_names'), M('bell', 'ring_back')],
  lamplighter: [...rep(M('dawnbrand', 'lingering_brand'), 2), M('wardlight', 'blessed_cloth'), ...rep(M('wardlight', 'last_light'), 2)],
  battle_mender: [...rep(M('hearth', 'overflow'), 3), ...rep(M('wardlight', 'last_light'), 2)],
  // Scribe
  ellipsis_duelist: [S('shorthand', 'quick_hand'), ...rep(S('quill', 'underscore'), 2), ...rep(S('shorthand', 'hasty_note'), 2)],
  author_of_beasts: [...rep(S('margin', 'fine_print'), 3), ...rep(S('margin', 'comma'), 2)],
  wordstorm: [...rep(S('inkwell', 'deep_ink'), 2), ...rep(S('inkwell', 'reclaim'), 2), S('erasure', 'blotted_out')],
  // Wayfinder
  falconer: [F('trailcraft', 'forager'), ...rep(F('trailcraft', 'thick_hide'), 4)],
  stormcaller: [...rep(F('close', 'duelists_eye'), 5)],
  grapple_skirmisher: [...rep(F('close', 'duelists_eye'), 5)],
  // Inkblade
  night_letter: [...rep(I('spellcutter', 'throat_cut'), 3), ...rep(I('spellcutter', 'hunter_of_words'), 2)],
  fan_dancer: [...rep(I('edge', 'opening_line'), 3), I('inkbody', 'slippery'), I('inkbody', 'ink_leech')],
  venom_knife: [...rep(I('spellcutter', 'throat_cut'), 3), ...rep(I('inkbody', 'smear'), 2)],
};

/** Join the cap 45 points onto the class data (called once by src/data/builds2.js, after joinL45). */
export function joinCap45(BUILDS2) {
  for (const c of Object.values(BUILDS2)) for (const b of c.builds) if (PAST_40[b.id] && b.path.length === 40) b.path.push(...PAST_40[b.id]);
}
void rep; void W; void M; void S; void F; void I;
