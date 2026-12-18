// Level 45 skill pick (stage 3, cap 45; BRIEF_cap45_lampfall.md section 4, the plan's 7.2 axes; Scott's 24 h default on
// the brief applied 2026-11-29). Same shape as the level 30 pick (src/data/builds2_l30.js): two ready options on one
// axis. Plain data, joined in src/data/builds2.js:
//   PICKS_45        the level 45 skill pick for every class
//   L45_ABILITIES   the ten level 45 skills (all passives: they never sit on the bar and the bots need no new moves)
//   PICK_45_OF      the suggested level 45 pick per named build
// Buy-back of the other side is 800 gold (DRAFT, brief section 4). Names and numbers are DRAFT, first-pass design numbers
// gated by qa/sim/builds2.mjs.
//
// The axes were read against the picks a class already has, so no two picks sit on one axis:
//   Warden    the brief's "bank Resolve vs spend it fast". Level 14 is labelled "Bank vs Spend" but is Oath of Iron (a
//             guard cooldown) vs Anvil Drop (a big hit); this pick is about Resolve itself, so it is labelled "Hold vs
//             Pour". Neither side touches Strike's Oathbreaker rule (src/sim/scripts_b2.js), so an Oathbreaker Warden
//             gets at most a few percent (qa/tests/l45.test.mjs keeps every Warden build, with Oathbreaker, over 6 s).
//   Mender    "direct vs over time" for her DAMAGE (level 3 and 30 are her heals: Chorus vs Steady Name, Bite vs Well).
//   Scribe    "stand and cast vs move and cast" (level 30 is Hounds vs Hand).
//   Wayfinder "still for power vs move and shoot" (level 30 is Kestrel vs Bow).
//   Inkblade  "one target vs splash" (level 30 is Shade vs Wound; level 14 Assassin vs Ranged).
import { dmgUp, healUp, mod, abl } from './builds2_kit.js';

export const PICK_45_LEVEL = 45;

export const PICKS_45 = {
  warden: { level: 45, options: ['warden_deep_reserve', 'warden_quick_temper'], axis: 'Hold vs Pour', ready: true },
  mender: { level: 45, options: ['mender_bright_word', 'mender_slow_flame'], axis: 'Direct vs Over time', ready: true },
  scribe: { level: 45, options: ['scribe_steady_desk', 'scribe_walking_script'], axis: 'Stand vs Stride', ready: true },
  wayfinder: { level: 45, options: ['wayfinder_planted_aim', 'wayfinder_running_shot'], axis: 'Plant vs Run', ready: true },
  inkblade: { level: 45, options: ['inkblade_lone_mark', 'inkblade_ink_spray'], axis: 'One vs Splash', ready: true },
};

const PASSIVE = (id, name, icon, cls, school, passive, text) => ({
  id, name, icon, cls, learnLevel: 45, school, cost: null, castTime: 0, cooldown: 0, gcd: false, range: null, target: 'none', threatMult: 0,
  effects: [], passive, text,
});

const W_SPENDERS = ['warden_strike', 'warden_sweeping_blow', 'warden_gatewheel'];
const SHOTS = ['wayfinder_quick_shot', 'wayfinder_aimed_shot', 'wayfinder_pinning_shot', 'wayfinder_hush_arrow', 'wayfinder_scatter_shot'];

export const L45_ABILITIES = {
  // ---- Warden: Hold vs Pour (Resolve kept high, or Resolve spent fast)
  warden_deep_reserve: PASSIVE('warden_deep_reserve', 'Deep Reserve', 'icon_shield', 'warden', 'physical', {
    mods: [
      mod('damageTaken', { mul: 0.94 }, { when: { resAbove: 30 } }),
      dmgUp(0.06, { ability: 'warden_strike', when: { resAbove: 30 } }),
    ],
  }, 'Passive. While you hold 30 Resolve or more, you take 6% less damage and Strike deals 6% more.'),
  warden_quick_temper: PASSIVE('warden_quick_temper', 'Quick Temper', 'icon16_sword', 'warden', 'physical', {
    mods: [mod('cost', { mul: 0.85 }, { ability: W_SPENDERS })],
  }, 'Passive. Strike, Sweeping Blow and Gatewheel cost 15% less Resolve.'),

  // ---- Mender: Direct vs Over time (her damage)
  mender_bright_word: PASSIVE('mender_bright_word', 'Bright Word', 'icon_magic', 'mender', 'light', {
    mods: [dmgUp(0.06, { direct: true })],
  }, 'Passive. Your direct damage (Kindle, Sunlance, your hammers and your rod) deals 6% more.'),
  mender_slow_flame: PASSIVE('mender_slow_flame', 'Slow Flame', 'icon_regen', 'mender', 'light', {
    mods: [dmgUp(0.12, { periodic: true }), healUp(0.06, { periodic: true })],
  }, 'Passive. Your damage over time deals 12% more, and your heals over time heal 6% more.'),

  // ---- Scribe: Stand vs Stride
  scribe_steady_desk: PASSIVE('scribe_steady_desk', 'Steady Desk', 'icon_quill', 'scribe', 'ink', {
    mods: [dmgUp(0.06, { school: 'spell', when: { still: 1 } })],
  }, 'Passive. Once you have stood still for 1 s, your spells deal 6% more.'),
  scribe_walking_script: PASSIVE('scribe_walking_script', 'Walking Script', 'icon_letter', 'scribe', 'ink', {
    mods: [mod('castMove', { add: 0.5 }), dmgUp(0.1, { ability: ['scribe_scrawl', 'scribe_ink_lash'] })],
  }, 'Passive. You can cast while you walk, at half speed (at full speed with Running Hand). Scrawl and Ink Lash deal 10% more.'),

  // ---- Wayfinder: Plant vs Run
  wayfinder_planted_aim: PASSIVE('wayfinder_planted_aim', 'Planted Aim', 'aimed_shot', 'wayfinder', 'physical', {
    mods: [dmgUp(0.06, { ability: SHOTS, when: { still: 1 } })],
  }, 'Passive. Once you have stood still for 1 s, your shots deal 6% more.'),
  wayfinder_running_shot: PASSIVE('wayfinder_running_shot', 'Running Shot', 'icon_feather', 'wayfinder', 'physical', {
    // no damage on this side: with Quick Shot +6% as well the Grapple Skirmisher fell to 9.0 s at 45 (20 runs)
    mods: [mod('castMove', { add: 0.5 }), mod('speed', { mul: 1.04 })],
  }, 'Passive. You can loose Aimed Shot while you walk, at half speed, and you move 4% faster.'),

  // ---- Inkblade: One vs Splash
  inkblade_lone_mark: PASSIVE('inkblade_lone_mark', 'Lone Mark', 'bleed_line', 'inkblade', 'physical', {
    mods: [dmgUp(0.08, { ability: ['inkblade_nick', 'inkblade_spill'], when: { targetAlone: 48 } })],
  }, 'Passive. Nick and Spill deal 8% more to a foe with no other foe within 3 tiles.'),
  inkblade_ink_spray: PASSIVE('inkblade_ink_spray', 'Ink Spray', 'fade', 'inkblade', 'shadow', {
    procs: [{ on: 'hit', ability: 'inkblade_spill', direct: true, effects: [
      { type: 'damage', to: 'enemies_near_holder', radius: 48, excludeHolder: true, pctOfDamage: 0.4, canCrit: false, school: 'shadow', ability: 'inkblade_ink_spray' },
    ] }],
  }, 'Passive. Spill also splashes 40% of its hit onto every other foe within 3 tiles.'),
};

// The suggested level 45 pick per named build (the side that matches the build's play).
export const PICK_45_OF = {
  shieldwheel: 'warden_deep_reserve', forge_reaver: 'warden_quick_temper', spellbreaker: 'warden_quick_temper', iron_marshal: 'warden_quick_temper',
  tidehammer: 'mender_bright_word', lamplighter: 'mender_slow_flame', battle_mender: 'mender_slow_flame',
  // the Duelist already walks and casts (Running Hand); the other two stand
  ellipsis_duelist: 'scribe_walking_script', author_of_beasts: 'scribe_steady_desk', wordstorm: 'scribe_steady_desk',
  // the Grapple Skirmisher never stands still
  falconer: 'wayfinder_planted_aim', stormcaller: 'wayfinder_planted_aim', grapple_skirmisher: 'wayfinder_running_shot',
  night_letter: 'inkblade_lone_mark', fan_dancer: 'inkblade_ink_spray', venom_knife: 'inkblade_lone_mark',
};

/** Join the level 45 pick onto the class data (called once by src/data/builds2.js, after joinCap40). */
export function joinL45(BUILDS2, SKILL_PICKS) {
  for (const [cls, p] of Object.entries(PICKS_45)) if (SKILL_PICKS[cls] && !SKILL_PICKS[cls].some((x) => x.level === p.level)) SKILL_PICKS[cls].push(p);
  for (const c of Object.values(BUILDS2)) for (const b of c.builds) {
    if (PICK_45_OF[b.id]) b.picks = { ...b.picks, 45: PICK_45_OF[b.id] };
  }
}
void abl;
