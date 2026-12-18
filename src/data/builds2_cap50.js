// Cap 50 (stage 4, the Far Margin; D:/LQOnline/stage4/BRIEF_cap50_far_margin.md section 6.4, Scott's 24 h default applied
// 2026-12-01): five more points per named build for levels 46 to 50, on the build's own tracks, in the PAST_35 shape of
// src/data/builds2_cap40.js. No new nodes and no new pick. By 50 most trees are nearly full: points go to ranks first;
// where a fork is already taken or only a keystone is left in reach, the build takes the keystone that keeps its plain
// fight in the band (a defensive or neutral one, never Oathbreaker, which made the Warden slower at 45). Gated by
// qa/sim/builds2.mjs at every level to 50.
import { rep, pathMaker } from './builds2_kit.js';

const W = pathMaker('warden'), M = pathMaker('mender'), S = pathMaker('scribe'), F = pathMaker('wayfinder'), I = pathMaker('inkblade');
export const PAST_45 = {
  // Warden
  shieldwheel: [...rep(W('stride', 'gate_charge'), 2), ...rep(W('stride', 'unstoppable'), 2), W('stride', 'battering_ram')],
  forge_reaver: [W('bulwark', 'rebuke'), ...rep(W('oathblade', 'finishing_cut'), 2), W('bulwark', 'rooted_stance'), W('bulwark', 'living_wall')],
  spellbreaker: [...rep(W('stride', 'unstoppable'), 5)],
  // wardencall (BACKLOG 170): the Iron Marshal (src/data/builds2_warden.js)
  iron_marshal: [...rep(W('bulwark', 'rebuke'), 4), W('bulwark', 'living_wall')],
  // Mender
  tidehammer: [...rep(M('bell', 'ring_back'), 4), M('bell', 'great_bell')],
  lamplighter: [...rep(M('wardlight', 'last_light'), 3), M('wardlight', 'moonward'), M('wardlight', 'unbroken')],
  battle_mender: [...rep(M('hearth', 'overflow'), 2), ...rep(M('wardlight', 'last_light'), 2), M('hearth', 'wellspring')],
  // Scribe
  ellipsis_duelist: [S('margin', 'long_hold'), ...rep(S('shorthand', 'hasty_note'), 3), S('quill', 'underscore')],
  author_of_beasts: [S('margin', 'full_sentence'), ...rep(S('margin', 'comma'), 3), S('margin', 'parenthesis')],
  wordstorm: [...rep(S('erasure', 'blotted_out'), 4), S('inkwell', 'spill_over')],
  // Wayfinder
  falconer: [F('running', 'anchored'), F('trailcraft', 'thick_hide'), ...rep(F('snare', 'quick_set'), 2), F('trailcraft', 'hardy')],
  stormcaller: [...rep(F('close', 'kick'), 5)],
  grapple_skirmisher: [...rep(F('close', 'kick'), 2), F('close', 'storm_arrows'), ...rep(F('windrunner', 'sand_rush'), 2)],
  // Inkblade
  night_letter: [...rep(I('spellcutter', 'hunter_of_words'), 3), I('spellcutter', 'silence'), I('spellcutter', 'unwritten')],
  fan_dancer: [...rep(I('inkbody', 'smear'), 5)],
  venom_knife: [...rep(I('spellcutter', 'throat_cut'), 2), ...rep(I('inkbody', 'smear'), 3)],
};

/** Join the cap 50 points onto the class data (called once by src/data/builds2.js, after joinCap45). */
export function joinCap50(BUILDS2) {
  for (const c of Object.values(BUILDS2)) for (const b of c.builds) if (PAST_45[b.id] && b.path.length === 45) b.path.push(...PAST_45[b.id]);
}
