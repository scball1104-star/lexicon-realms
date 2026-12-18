// Cap 40 (stage 2, Keepers' Terrace and the Sealed Stacks; BRIEF_cap40_terrace_stacks.md section 7, Scott approved
// 2026-11-28): five more points per named build for levels 36 to 40, on the build's own tracks. The third keystone slot
// at 40 needs no data here: RULES.keystoneSlots is already [[10, 1], [25, 2], [40, 3]]. Where a keystone the build does
// not hold is in reach it is taken (paid for on the other end of its axis, BUILDS_2 7.1); a build that already holds two
// takes its third as the 40th point, when the slot opens. Where none is in reach, or one would break the band, the points
// go to ranks. No new skills. Gated by qa/sim/builds2.mjs at every level to 40.
import { rep, pathMaker } from './builds2_kit.js';

const W = pathMaker('warden'), M = pathMaker('mender'), S = pathMaker('scribe'), F = pathMaker('wayfinder'), I = pathMaker('inkblade');
export const PAST_35 = {
  // Warden
  shieldwheel: [...rep(W('oathkeeper', 'retribution'), 2), ...rep(W('stride', 'long_stride'), 2), W('stride', 'gate_charge')],
  forge_reaver: [W('cinder', 'furnace_heart'), ...rep(W('cinder', 'wide_arc'), 2), ...rep(W('cinder', 'bellows'), 2)],
  spellbreaker: [W('stride', 'long_stride'), W('stride', 'iron_comet'), W('oathblade', 'momentum'), W('oathblade', 'finishing_cut'), W('sigilward', 'steady_will')],
  // wardencall (BACKLOG 170): the Iron Marshal (src/data/builds2_warden.js)
  iron_marshal: [W('oathkeeper', 'retribution'), ...rep(W('oathblade', 'finishing_cut'), 2), ...rep(W('bulwark', 'steady_shield'), 2)],
  // Mender
  tidehammer: [M('sunfire', 'dawnfall'), ...rep(M('sunfire', 'sunburst'), 2), ...rep(M('hearth', 'overflow'), 2)],
  lamplighter: [M('dawnbrand', 'radiance'), ...rep(M('dawnbrand', 'lingering_brand'), 3), M('wardlight', 'blessed_cloth')],
  battle_mender: [M('wardlight', 'unbroken'), M('hearth', 'quick_words'), ...rep(M('dawnbrand', 'lingering_brand'), 2), M('wardlight', 'last_light')],
  // Scribe
  // the Duelist takes the fork she left open, Running Hand (cast while you walk, casts 15% slower): she fell under 9 s at 36
  ellipsis_duelist: [S('shorthand', 'running_hand'), S('margin', 'parenthesis'), ...rep(S('margin', 'comma'), 3)],
  // Bottomless Well (no mana, spells cost health) cost her 2 s at 40 and Margin's keystone is out of reach: ranks only
  author_of_beasts: [...rep(S('inkwell', 'spill_over'), 2), S('margin', 'long_pause'), ...rep(S('margin', 'fine_print'), 2)],
  wordstorm: [S('erasure', 'redacted'), ...rep(S('erasure', 'strike_through'), 3), S('inkwell', 'reclaim')],
  // Wayfinder
  falconer: [F('running', 'dancing_bow'), ...rep(F('running', 'agile_fingers'), 2), ...rep(F('trailcraft', 'forager'), 2)],
  stormcaller: [F('running', 'dancing_bow'), ...rep(F('running', 'agile_fingers'), 2), F('running', 'snap_shot'), F('close', 'point_blank')],
  grapple_skirmisher: [...rep(F('close', 'point_blank'), 2), ...rep(F('windrunner', 'sand_rush'), 2), F('close', 'kick_and_shoot')],
  // Inkblade
  // Five Marks (marks cap at 5, Nick costs more) cost her 2.6 s a plain fight (13.9 s at 40, the band's edge): ranks only
  night_letter: [I('edge', 'ruthless'), ...rep(I('spellcutter', 'quick_cut'), 2), ...rep(I('spellcutter', 'throat_cut'), 2)],
  // Five Marks (the spend side) on a spread build cost her half a second; Afterimage is the safety keystone in reach
  fan_dancer: [I('edge', 'ruthless'), ...rep(I('edge', 'opening_line'), 2), I('splatter', 'spreading_ink'), I('inkbody', 'afterimage')],
  venom_knife: [I('spellcutter', 'unwritten'), ...rep(I('spellcutter', 'hunter_of_words'), 2), ...rep(I('inkbody', 'ink_leech'), 2)],
};

/** Join the cap 40 points onto the class data (called once by src/data/builds2.js, after joinCap35). */
export function joinCap40(BUILDS2) {
  for (const c of Object.values(BUILDS2)) for (const b of c.builds) if (PAST_35[b.id] && b.path.length === 35) b.path.push(...PAST_35[b.id]);
}
