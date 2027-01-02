// Taming, slice 1 (BACKLOG 171, Peyton's request 6; design D:/LQOnline/roadmap/done/taming_report.md, Scott "go with recs"
// 2026-12-28). Behind ?tame=1 only: applyTaming(content) returns a NEW content object (buildContent()'s own tables are
// never touched), so with the flag off the game is today's game. Plain data; the rules live in src/sim/taming.js.
//
// What is in this slice (every name and player line is a DRAFT for Scott):
//   - the Wayfinder's fourth signature, Beast Bond: wear a wild wolf down below 30% health, then hold still 3 s while it
//     calms. It leaves its camp like a kill (the camp refills, quests count it, no loot) and fights beside you as a pet
//     that stays (the tested summon code, src/sim/combat.js keepPet), scaling with you. Its name is picked from a list.
//   - one companion place: the bonded beast and the Sand Kestrel share it; calling one sends the other home.
//   - a new named build, the Packfriend, that takes Beast Bond first.
//   - wolves only (the Wolf kind); never inside a dungeon or cave, never named, rare, elite, boss or quest-bound foes.
// The save keeps one optional field, `companion: { mob, kind, name }` (SAVE_VERSION stays 2).

import { createTaming } from '../sim/taming.js';   // the sim rules travel on content.taming.create (loaded only with ?tame=1)

export const TAME_ID = 'wayfinder_beast_bond';       // the signature skill
export const BEAST_ID = 'wayfinder_bonded_beast';    // the summon it calls (one object, `bond: true`)
export const CALM_AURA = 'wayfinder_calm';           // the 3 s calm on the wild beast

const lv = (base, perLevel) => ({ base, perLevel });
const rep = (x, n) => Array.from({ length: n }, () => x);
const F = (track, slug) => `b2_wayfinder_${track}_${slug}`;

// ------------------------------------------------------------------------------------------------ kinds
// One job per kind (taming_report: Wolf, Boar, Heavy, Cat, Other). Slice 1 builds the Wolf only: a fast biter whose bite
// slows the foe, so it runs down a fleeing one and holds it for your shots. Numbers start from the Sand Kestrel's damage a
// second, tuned on qa/sim/builds2.mjs (TAME=1): lv(2, 1.15) every 1.5 s puts the Packfriend beside the Falconer.
export const KINDS = {
  wolf: {
    name: 'Wolf',
    pet: { period: 1.5, range: 24, speed: 110, blow: 'a bite', effects: [
      { type: 'damage', amount: lv(2, 1.15), school: 'physical' },
      { type: 'aura', aura: { id: 'wayfinder_beast_hamstring', name: 'Hamstrung', icon: 'icon_slow', kind: 'debuff', duration: 2, flags: ['slow'], mods: [{ stat: 'slow', add: 0.3 }] } },
    ] },
  },
};
export const DEFAULT_KIND = 'wolf';
export const DEFAULT_LOOK = 'briar_wolf';             // an unknown mob id in a save is drawn as this wolf (a choice)

// The wild foes that can be bonded, and their kind. A foe must ALSO pass every rule in src/sim/taming.js (family beast,
// kind normal or weak, not rare, elite, boss or named, not a temporary or quest spawn, in an open field zone, at or below
// your level, under 30% health). Old Bramblejaw, Grimmet, Hollowfang and the "Old" camp bosses are not on the list.
export const TAMEABLE = {
  briar_wolf: 'wolf', thornback_wolf: 'wolf', mist_wolf: 'wolf', hollow_wolf: 'wolf', kt_knotwolf: 'wolf',
  ep_ash_hound: 'wolf', dr_hound: 'wolf', lf_dusk_hound: 'wolf',
};

// Names are picked from this list, never typed (co-op shows them to other players, and the player is young).
export const BEAST_NAMES = ['Fern', 'Moss', 'Bramble', 'Scout', 'Juniper', 'Rowan', 'Pepper', 'Clover', 'Hazel', 'Biscuit', 'Sunny', 'Tumble'];

export const RULES = {
  hpBelow: 0.3,          // wear it under 30% of its health
  calm: 3,               // s: hold still this long while it calms
  calmRange: 128,        // px: within 8 tiles
  failCooldown: 20,      // s: after a calm that breaks
};

// ------------------------------------------------------------------------------------------------ the skill
export const TAME_ABILITY = {
  id: TAME_ID, name: 'Beast Bond', icon: 'icon_leaf', cls: 'wayfinder', learnLevel: 10, school: 'nature',
  // castTime 3 is the calm. It is only used on a wild wolf you can bond; calling your beast is instant (src/sim/taming.js
  // castTimeMul). Moving breaks the calm, as it breaks any cast.
  cost: null, castTime: RULES.calm, cooldown: 1, gcd: true, range: null, target: 'none', threatMult: 0,
  effects: [{ type: 'summon', key: 'beast', object: { id: BEAST_ID, name: 'Beast', sprite: 'summon_beast', at: 'self', armTime: 0, stays: true, max: 1, bond: true,
    pet: KINDS.wolf.pet } }],
  text: 'Wear a wild wolf down below 30% health, then use this on it and hold still 3 s while it calms. It leaves its pack and fights beside you: it bites your target for {dmg} every 1.5 s and slows it 30% for 2 s. It stays until you send it away. Your beast and the Sand Kestrel share one place: calling one sends the other home. Use it again: your beast comes back. Use it out of combat with no foe targeted: it leaves.',
};
export const CALM_AURA_DEF = { id: CALM_AURA, name: 'Calm', icon: 'icon_charm', kind: 'debuff', duration: RULES.calm + 0.5, flags: ['stun'], breakOn: ['damage'], drFamily: null };

export const TAME_SIGNATURE = { id: TAME_ID, name: 'Beast Bond', icon: 'icon_leaf', ready: true,
  text: 'Calm a worn-down wild wolf and it fights beside you. It slows what it bites and stays until you send it away. It shares a place with the Sand Kestrel.' };

// ------------------------------------------------------------------------------------------------ the Packfriend
// The partner build for the beast: Snare (traps and Thorn Garden), Trailcraft (her own heals) and Running (shots on the
// move). Beast Bond first; the Sand Kestrel is left out (one partner). Its first 47 points are the Falconer's tuned path
// (the other partner build); the level 30 pick takes the bow side (Drawn Cord), as Shared Hunt works only with the Kestrel.
// Tuning (qa/sim/builds2.mjs, TAME=1, 2026-12-28): Run to Ground in place of Thorn Garden killed 1.3x faster at 8 to 10;
// Quick Set past 3 ranks did the same at 48 to 50 (the wolf's slow and the trap together), so the last three points are
// Living off the Land, Hardy and one Point Blank.
const R = (track, slug, n = 1) => rep(F(track, slug), n);
export const PACKFRIEND = {
  id: 'packfriend', name: 'Packfriend', line: 'Your beast holds them while you shoot.', tracks: ['snare', 'trailcraft', 'running'],
  forks: ['thorn_garden', 'hardy'], keystone: 'hunters_ground', signature: TAME_ID, signatures: [TAME_ID, 'wayfinder_grapple_line', 'wayfinder_storm_quiver'],
  picks: { 1: 'wayfinder_briar_trap', 3: 'wayfinder_aimed_shot', 6: 'wayfinder_hunters_mark', 14: 'wayfinder_hush_arrow', 25: 'wayfinder_tanglewire', 30: 'wayfinder_drawn_cord', 45: 'wayfinder_planted_aim' },
  path: [
    // 1 to 15
    ...R('trailcraft', 'field_dressing', 2), ...R('snare', 'long_bramble', 3), ...R('snare', 'barbs', 2), ...R('snare', 'thorn_garden'), ...R('snare', 'quick_set', 2),
    ...R('snare', 'hunters_ground'), ...R('snare', 'barbs', 3), ...R('running', 'loose'),
    // 16 to 30
    ...R('snare', 'long_bramble', 2), ...R('running', 'loose'), ...R('running', 'snap_shot'), ...R('trailcraft', 'field_dressing'), ...R('running', 'loose', 3), ...R('running', 'snap_shot', 4),
    ...R('snare', 'quick_set'), ...R('trailcraft', 'field_dressing', 2),
    // 31 to 50
    ...R('running', 'agile_fingers', 3), ...R('trailcraft', 'forager', 2), ...R('running', 'dancing_bow'), ...R('running', 'agile_fingers', 2), ...R('trailcraft', 'forager', 3),
    ...R('trailcraft', 'thick_hide', 4), ...R('running', 'anchored'), ...R('trailcraft', 'thick_hide'), ...R('trailcraft', 'living_off_the_land'), ...R('trailcraft', 'hardy'), ...R('close', 'point_blank'),
  ],
};

/** The flag: a new content object with Beast Bond, the fourth Wayfinder signature and the Packfriend, and content.taming
 *  (the rules' tables). `content` itself and every table it shares with buildContent() are left as they were. */
export function applyTaming(content) {
  const b2 = content.builds2 || {};
  const classes = b2.classes || {};
  const wf = classes.wayfinder;
  if (!wf) return { ...content, taming: tamingTables() };
  const wayfinder = {
    ...wf,
    signatures: [...wf.signatures, TAME_SIGNATURE],
    signatureAxis: 'Partner vs Line vs Storm vs Beast',
    builds: [...wf.builds, PACKFRIEND],
  };
  return {
    ...content,
    builds2: { ...b2, classes: { ...classes, wayfinder }, abilities: { ...(b2.abilities || {}), [TAME_ID]: TAME_ABILITY } },
    taming: tamingTables(),
  };
}
function tamingTables() {
  return { create: createTaming, abilities: { [TAME_ID]: TAME_ABILITY }, kinds: KINDS, tameable: TAMEABLE, names: BEAST_NAMES, rules: RULES, calm: CALM_AURA_DEF,
    ids: { skill: TAME_ID, beast: BEAST_ID, calm: CALM_AURA, kestrel: 'wayfinder_sand_kestrel', bird: 'wayfinder_kestrel' }, defaultKind: DEFAULT_KIND, defaultLook: DEFAULT_LOOK };
}

/** Player-facing words new in this slice (the done file lists them under "Draft words for Scott"). */
export const TAME_STRINGS = {
  ask: (old) => `Send ${old} home and bond with this one?`,
  yes: 'Bond', no: 'Keep', done: 'Done',
  nameTitle: 'Name your friend',
  nameHint: 'Pick a name. To change it later, press the Friend line under your health bar.',
  sheet: (name, kind) => `Friend: ${name} (${kind})`,
  bonded: (name) => `${name} is your friend now.`,
  calmBroke: 'The calm broke. Try again in 20 s.',
  fail: {
    bond_none: 'Wear down a wild wolf below 30% health, then use Beast Bond on it.',
    bond_kind: 'Only wild wolves can be bonded for now.',
    bond_place: 'No bonding inside dungeons and caves.',
    bond_rank: 'This one will not bond.',
    bond_level: 'Too strong to bond. Try one at your level or lower.',
    bond_hp: 'Wear it down below 30% health first.',
    bond_range: 'Get closer to bond (8 tiles).',
    bond_busy: 'Someone is already calming that one.',
    bond_wait: 'The calm needs a moment. Try again soon.',
  },
};
