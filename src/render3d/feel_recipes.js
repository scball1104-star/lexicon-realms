// Combat feel pass (wave 6, approved by Scott 2026-11-24): the weight layer played under the player's own hits, and
// the pure rules behind it (how heavy a hit is, how long its hit stop lasts, which spark size it gets). Render only:
// nothing here is read by the sim, and the 20 Hz sim never waits for a hit stop.
//
//   FEEL                         recipes for the FX kit: feel_s / feel_m / feel_l, each with a dimmed (_d) and a tinted
//                                (_p) body flash for pale bodies (a white flash washed a pale foe out to plain white)
//   createHitWeigher()           .weigh(amount, crit) -> 0.6 to 2.2 (x1.5 on a crit), against the player's own last 12
//                                non-crit hits
//   tierOf(w, crit, lite)        's' | 'm' | 'l' (lite: Low quality and phones always 's')
//   hitStopFor(w, { crit, auto }) seconds of body slow-down (30 to 75 ms by weight, 90 ms crit; autos lower)
//   flashOf(lum, size)           '' | '_d' | '_p' from a body's light (linear 0 to 1, bodyLight in fx3d.js) and size
//                                (height / 1.7 m, 1 to 1.7): a big body fills the view, so its flash is dimmed, and a
//                                pale or very big one gets a faint school-coloured flash instead of white
//   feelName(tier, flash)        the recipe name
// Same layer language as fx_recipes.js. The white body flash plays first, so it wins over the ability's own tint.

const bodyFlash = (color, mul, dur) => ({ type: 'hitflash', color, mul, dur });
const core = (size, life, mul) => ({ type: 'flash', where: 'to', tile: 'core', size, grow: 2.4, life, color: '#ffffff', mul });
const sparks = (n, speed, size, extra = {}) => ({ type: 'burst', where: 'to', n, tile: 'spark', cone: 'dir', spread: 1.25, speed, up: 1.0, grav: -11,
  drag: 2.2, life: [0.18, 0.4], size, stretch: 0.07, color: 'core', mul: 2.0, bounce: true, ...extra });
const shock = (size, grow, life, mul) => ({ type: 'ring', where: 'to', tile: 'shock', flat: false, size, grow, life, color: '#ffffff', mul, alpha: 'fade2' });

// [flash mul, flash dur, the rest of the layers]. The body flash is emissive: at 1.0 a body turns plain white (the
// prototype's Old Greybark washout), so it stays at 0.7 or under; the shock shell and core stay faint for the same reason
const TIERS = {
  s: [0.45, 0.07, () => [core(0.2, 0.07, 1.4), sparks(8, [3, 6], [0.03, 0.05])]],
  m: [0.6, 0.09, () => [core(0.3, 0.08, 1.7), sparks(16, [4, 8], [0.035, 0.06]), shock(0.35, 3.2, 0.16, 0.3)]],
  l: [0.7, 0.11, () => [core(0.26, 0.09, 1.2), sparks(28, [5, 11], [0.04, 0.07]), sparks(10, [7, 13], [0.05, 0.08], { cone: 'sphere', grav: -14 }),
    shock(0.4, 3.4, 0.18, 0.32), { type: 'light', where: 'to', dur: 0.12, k: 0.8, color: '#ffffff' }]],
};
// the body flash on a mid-light body: white, a little over half as strong; on a pale body: the school's main colour, faint
const FLASH = { '': (mul) => ['#ffffff', mul], _d: (mul) => ['#ffffff', mul * 0.55], _p: (mul) => ['main', mul * 0.35] };

export const FEEL = {};
for (const [t, [mul, dur, rest]] of Object.entries(TIERS)) {
  for (const [f, pick] of Object.entries(FLASH)) {
    const [color, m] = pick(mul);
    FEEL[`feel_${t}${f}`] = { layers: [bodyFlash(color, +m.toFixed(3), dur), ...rest()] };
  }
}

export const feelName = (tier, flash = '') => `feel_${tier}${flash}`;

/** Light of a body in linear units: under 0.28 takes the full white flash, up to 0.45 a dimmed one, above that tinted.
 *  Size: from 1.15 (a bear, a big rare) the flash is dimmed, from 1.45 tinted (the Old Greybark washout, wave 6 still 2). */
export const PALE = 0.45, MID = 0.28, BIG = 1.15, HUGE = 1.45;
export function flashOf(lum, size = 1) {
  const l = lum >= 0 ? lum : 0;
  if (l >= PALE || size >= HUGE) return '_p';
  if (l >= MID || size >= BIG) return '_d';
  return '';
}

export function createHitWeigher(n = 12) {
  let avg = 0, k = 0;
  return {
    weigh(amount, crit) {
      const amt = amount > 0 ? amount : 0;
      const w = avg > 0 ? amt / avg : 1;
      if (!crit && amt > 0) { k = Math.min(k + 1, n); avg += (amt - avg) / k; }
      return Math.max(0.6, Math.min(2.2, w)) * (crit ? 1.5 : 1);
    },
    get avg() { return avg; },
  };
}

export function tierOf(w, crit, lite = false) {
  if (lite) return 's';
  return crit || w >= 1.4 ? 'l' : w >= 0.9 ? 'm' : 's';
}

/** Seconds of hit stop: every hit you land, kept short. Autos (fast and many) get a lower cap. */
// feel2 (2026-11-28): crits stop a little longer (90 -> 110 ms, auto crits 60 -> 70 ms) so the crit reads as its own beat
export const STOP = { min: 0.03, max: 0.075, crit: 0.11, autoMax: 0.045, autoCrit: 0.07 };
export function hitStopFor(w, { crit = false, auto = false } = {}) {
  if (crit) return auto ? STOP.autoCrit : STOP.crit;
  const k = Math.max(0, Math.min(1, ((w || 0) - 0.6) / 1.6));      // weight 0.6 to 2.2 -> 30 to 75 ms
  const s = STOP.min + (STOP.max - STOP.min) * k;
  return auto ? Math.min(STOP.autoMax, s) : s;
}

/** The body animation rate while a hit stop runs (today's crit-only stop slowed it to 25%). */
export const STOP_RATE = 0.04;

// ---------------------------------------------------------------------------------------------------------------------
// Combat feel pass 2 (feel2 lane, 2026-11-28): the crit kick, foe tells, death moments and the loot moment. Render only,
// like everything above: the sim never reads this file, and no number here changes a fight.
//
//   kickFor({ crit, heavy, size })      -> { shake, punch }  camera jitter and a forward push (m) for the player's own blow
//   motionScale(off, reduce, phone)   -> 0 | 0.5 | 1         Settings Off or the system's reduce-motion -> 0; phones gentler
//   KILL                                the killing blow: a short extra hit stop, a kick by the foe's rank
//   tellName(kind, rank)                'tell_heavy' | 'tell_cast_elite' | 'tell_cast_boss' | null
//   deathName(kind, rank, rare)         'death_foe' | 'death_elite' | 'death_boss' | 'death_burst' (a hero)
//   lootLook(items, gold)               -> { name, rarity } | null: the best piece in one loot event picks the look
//   MOMENTS                             the recipes (same layer language as fx_recipes.js)

/** The player's own crit or heavy blow: shake (the jitter the renderer already draws) and a short push of the camera
 *  toward what it looks at (punch, metres). Bigger foes kick a little harder, as before. */
export const KICK = { crit: 0.34, heavy: 0.18, punchCrit: 0.55, punchHeavy: 0.22 };
export function kickFor({ crit = false, heavy = false, size = 1 } = {}) {
  const s = Math.max(1, Math.min(1.7, size || 1));
  if (crit) return { shake: KICK.crit * s, punch: KICK.punchCrit * s };
  if (heavy) return { shake: KICK.heavy * s, punch: KICK.punchHeavy * s };
  return { shake: 0, punch: 0 };
}
/** How much of the camera kick plays: none with "Screen shake and hit stop" Off or the system's reduce-motion setting,
 *  half on a phone (a small screen held close moves a lot for a little), all of it otherwise. The hit stop is not
 *  camera motion: only the Settings switch turns it off. */
export const PHONE_KICK = 0.5;
export function motionScale(off = false, reduce = false, phone = false) {   // positional: called once a frame, no object
  if (off || reduce) return 0;
  return phone ? PHONE_KICK : 1;
}

/** The killing blow on a foe the player killed: a short extra hit stop, and a kick for an elite or a boss. */
export const KILL = { stop: 0.06, shake: { normal: 0, weak: 0, elite: 0.14, boss: 0.36 }, punch: { normal: 0, weak: 0, elite: 0.18, boss: 0.45 } };

/** Which tell a foe gets. 'heavy': a heavy blow winding up (any foe); 'cast': only elites and bosses get the big tell
 *  (a plain foe's cast keeps its charge glow and cast bar). */
export function tellName(kind, rank) {
  if (kind === 'heavy') return 'tell_heavy';
  if (kind === 'cast') return rank === 'boss' ? 'tell_cast_boss' : rank === 'elite' ? 'tell_cast_elite' : null;
  return null;
}
/** Seconds before a big cast lands that the snap flash fires (the "now" beat of the tell). */
export const SNAP_LEAD = 0.3;
export const HEAVY_WINDUP = 0.6;   // src/sim/mob_rules.js windup.heavy (seconds); the tell is fitted to it

/** A hero's weapon blow: the swing clip starts a little before the sim's hit, so the impact (flash, flinch, and in 3D
 *  the hit sound, src/main.js) waits this many seconds for the blade (hitsound lane, backlog 41: one number for all). */
export const MELEE_LEAD = 0.17;
/** Classes whose auto attack is a weapon blow (the Wayfinder's is a shot). */
export const MELEE_CLASSES = new Set(['warden', 'inkblade', 'mender', 'scribe']);
/** Is this hero's hit a weapon blow? Melee autos, and the Warden's and Inkblade's strikes that are not projectiles.
 *  `abilities` is the ability table ({ id: { projectile? } }); fx3d.js and the hit sound delay both ask this. */
export function heroBlow(cls, ability, abilities) {
  const id = ability || 'auto';
  if (id === 'auto') return MELEE_CLASSES.has(cls);
  const ab = abilities && abilities[id];
  return (cls === 'warden' || cls === 'inkblade') && !(ab && ab.projectile);
}

export function deathName(kind, rank, rare = false) {
  if (kind !== 'mob') return 'death_burst';
  if (rank === 'boss') return 'death_boss';
  if (rank === 'elite' || rare) return 'death_elite';
  return 'death_foe';
}

// rarity order for the loot look (src/data/items.js RARITY; the same colours as DROP_LOOK in src/data/dloot.js)
export const LOOT_ORDER = ['common', 'magic', 'rare', 'epic', 'set', 'legendary'];
export const LOOT_COLOR = { common: '#fff1c8', magic: '#6f8cff', rare: '#ffd34d', epic: '#b45cff', set: '#3cdc6a', legendary: '#ff8a2a' };
export function lootLook(items, gold = 0) {
  let best = -1;
  for (const it of items || []) {
    const r = it && it.inst && it.inst.rarity ? Math.max(0, LOOT_ORDER.indexOf(it.inst.rarity)) : 0;
    if (r > best) best = r;
  }
  if (best < 0) return gold > 0 ? { name: 'loot_pop', rarity: 'common' } : null;
  const rarity = LOOT_ORDER[best];
  return { name: best === 0 ? 'loot_pop' : `loot_${rarity}`, rarity };
}

// ---- the recipes
const WARN = '#ff5a2a', WARM = '#ffb04a';
const closing = (size, life, extra = {}) => ({ type: 'ring', where: 'atFeet', anchor: true, off: [0, 0.04, 0], size, grow: 0.3, sizeEase: 'inQuad', life, alpha: 'inout', color: WARN, mul: 1.2, ...extra });
const pulses = (dur, rate, size, extra = {}) => ({ type: 'stream', where: 'atFeet', off: [0, 0.05, 0], dur, rate, tile: 'shock', flat: true, speed: [0, 0], size: [size, size],
  grow: 0.3, sizeEase: 'inQuad', life: [0.7, 0.7], color: WARN, mul: 1.0, alpha: 'bump', ...extra });
const rise = (dur, rate, radius, extra = {}) => ({ type: 'stream', where: 'atFeet', off: [0, 0.2, 0], dur, rate, radius, speed: [0, 0.2], up: [1.2, 2.2], life: [0.5, 0.8],
  tile: 'mote', size: [0.06, 0.1], color: 'main', mul: 1.6, alpha: 'bump', ...extra });
const deathBase = [
  { type: 'burst', where: 'atFeet', off: [0, 0.35, 0], n: 14, blend: 'ink', tile: 'smoke', cone: 'ring', speed: [0.8, 1.8], up: 0.4, drag: 2, life: [0.7, 1.1], size: [0.4, 0.6], grow: 2.2, color: '#b8b0a0', alpha0: 0.5 },
  { type: 'burst', where: 'atFeet', off: [0, 0.5, 0], n: 16, radius: 0.4, tile: 'mote', cone: 'up', speed: [0.1, 0.5], up: [0.8, 1.6], life: [0.6, 1.0], size: [0.05, 0.09], color: '#e8e0d0', mul: 1.2, alpha: 'bump' },
];
const glint = (color, size, t = 0.12, life = 0.9) => ({ type: 'flash', where: 'atFeet', off: [0, 0.45, 0], t, tile: 'star', size, grow: 1.3, life, alpha: 'flicker', color, mul: 1.8, spin: [-1.5, 1.5] });
const pop = (n, color) => ({ type: 'burst', where: 'atFeet', off: [0, 0.3, 0], t: 0.1, n, radius: 0.15, tile: 'spark', cone: 'up', speed: [0.4, 1.4], up: [2.6, 4.2], grav: -12, drag: 0.6, life: [0.5, 0.8], size: [0.035, 0.06], stretch: 0.05, color, mul: 2.0, bounce: true });
const lootRing = (color, size, mul = 1) => ({ type: 'ring', where: 'atFeet', off: [0, 0.04, 0], t: 0.1, size, grow: 3.2, life: 0.55, color, mul });
// k: how big the moment is (magic 0, rare 1, epic and set 1.4, legendary 2). The standing light column of a rare and up
// is the drop list's (dloot3d.js, wave 10); this is the moment it lands: a pop, a flash at its foot, a glint, a ring
const rarityLoot = (r, k) => ({ layers: [pop(Math.round(14 + 10 * k), LOOT_COLOR[r]), lootRing(LOOT_COLOR[r], 0.5, 1.2),
  ...(k ? [lootRing('#ffffff', 0.35, 0.7), { type: 'flash', where: 'atFeet', off: [0, 0.5, 0], t: 0.1, tile: 'glow', size: 0.9 + 0.3 * k, grow: 1.6, life: 0.35, color: LOOT_COLOR[r], mul: 1.2 }] : []),
  glint(LOOT_COLOR[r], 0.6 + 0.25 * k), rise(0.6 + 0.4 * k, 14 + 10 * k, 0.35, { t: 0.12, color: LOOT_COLOR[r] }),
  { type: 'light', where: 'atFeet', off: [0, 0.8, 0], t: 0.1, dur: 0.6 + 0.4 * k, k: 0.7 + 0.5 * k, alpha: 'bump', color: LOOT_COLOR[r] }] });

export const MOMENTS = {
  // a heavy blow winding up (0.6 s): a warning ring closing in under the foe and a star growing over its head
  tell_heavy: { layers: [closing(2.6, HEAVY_WINDUP), closing(1.8, HEAVY_WINDUP, { t: 0.15, mul: 0.8 }),
    { type: 'flash', where: 'at', anchor: true, off: [0, 0.35, 0], tile: 'star', size: 0.35, grow: 2.2, sizeEase: 'inQuad', life: HEAVY_WINDUP, alpha: 'hold', color: WARM, mul: 1.6 },
    { type: 'light', where: 'at', dur: HEAVY_WINDUP, k: 0.7, alpha: 'inout', color: WARN }] },
  // (the tells' rings are anchored: they follow the foe, as a charge's glow does)
  // an elite's cast (fitted to its cast bar): its school's rune, warning pulses closing in, motes rising
  tell_cast_elite: { layers: [
    { type: 'ring', where: 'atFeet', anchor: true, tile: 'rune', size: 2.4, grow: 1.1, sizeEase: 'outBack', life: 2, alpha: 'inout', color: 'edge', mul: 1.4, spin: -0.8 },
    pulses(2, 2.5, 2.0), rise(2, 14, 0.6),
    { type: 'light', where: 'at', dur: 2, k: 0.8, alpha: 'inout', color: 'main' }] },
  // a boss's cast: the same, bigger, with a glow over it that swells to the end
  tell_cast_boss: { layers: [
    { type: 'ring', where: 'atFeet', anchor: true, tile: 'rune', size: 3.6, grow: 1.1, sizeEase: 'outBack', life: 2, alpha: 'inout', color: 'edge', mul: 1.5, spin: -0.6 },
    { type: 'ring', where: 'atFeet', anchor: true, tile: 'rune', size: 2.2, grow: 1.05, sizeEase: 'outBack', life: 2, alpha: 'inout', color: WARN, mul: 1.0, spin: 0.9 },
    pulses(2, 3, 3.0, { mul: 1.2 }), rise(2, 24, 1.0),
    { type: 'flash', where: 'at', anchor: true, off: [0, 0.6, 0], tile: 'glow', size: 0.6, grow: 3, sizeEase: 'inQuad', life: 2, alpha: 'hold', color: 'main', mul: 1.2 },
    { type: 'light', where: 'at', dur: 2, k: 1.1, alpha: 'inout', color: 'main' }] },
  // the "now" beat, SNAP_LEAD before a big cast lands
  tell_snap: { layers: [
    { type: 'flash', where: 'at', off: [0, 0.45, 0], tile: 'star', size: 1.0, grow: 1.8, life: 0.2, color: '#ffe0b8', mul: 1.8 },
    { type: 'ring', where: 'atFeet', off: [0, 0.05, 0], size: 0.6, grow: 4.4, life: 0.3, color: WARN, mul: 1.2 },
    { type: 'light', where: 'at', dur: 0.22, k: 1.2, color: WARN }] },
  // deaths: a plain foe gets a pale body flash and a soul of motes; an elite or rare more; a boss a full release
  death_foe: { layers: [{ type: 'hitflash', color: '#fff4e0', mul: 0.45, dur: 0.3 }, ...deathBase,
    { type: 'flash', where: 'atFeet', off: [0, 0.6, 0], tile: 'glow', size: 0.9, grow: 1.8, life: 0.3, color: '#fff0d8', mul: 0.9 },
    { type: 'ring', where: 'atFeet', off: [0, 0.04, 0], size: 0.5, grow: 4.2, life: 0.5, color: '#f4ecd8', mul: 1.0 },
    rise(0.6, 34, 0.4, { t: 0.06, color: '#f4ecd8', mul: 1.8, size: [0.07, 0.12] }),
    { type: 'light', where: 'atFeet', off: [0, 0.7, 0], dur: 0.3, k: 0.6, alpha: 'pop', color: '#fff0d8' }] },
  death_elite: { layers: [{ type: 'hitflash', color: '#fff4e0', mul: 0.5, dur: 0.35 }, ...deathBase,
    { type: 'ring', where: 'atFeet', off: [0, 0.04, 0], size: 0.7, grow: 4.6, life: 0.6, color: '#ffe2b0', mul: 0.9 },
    { type: 'burst', where: 'atFeet', off: [0, 0.7, 0], n: 18, tile: 'spark', cone: 'sphere', speed: [2, 4.5], grav: -6, drag: 2, life: [0.3, 0.55], size: [0.035, 0.06], stretch: 0.05, color: '#ffe2b0', mul: 1.8 },
    rise(0.8, 30, 0.5, { t: 0.08, color: '#f4ecd8' }),
    { type: 'light', where: 'atFeet', off: [0, 0.8, 0], dur: 0.6, k: 1.0, alpha: 'pop', color: '#ffe2b0' }] },
  death_boss: { layers: [{ type: 'hitflash', color: '#fff4e0', mul: 0.55, dur: 0.45 }, ...deathBase,
    { type: 'ring', where: 'atFeet', off: [0, 0.04, 0], size: 0.9, grow: 6.5, life: 0.8, color: '#ffe2b0', mul: 1.0 },
    { type: 'ring', where: 'atFeet', off: [0, 0.05, 0], t: 0.15, size: 0.8, grow: 5, life: 0.7, color: '#ffd27a', mul: 0.8 },
    { type: 'ring', where: 'atFeet', tile: 'rune', size: 3.2, grow: 1.2, sizeEase: 'outBack', life: 1.6, alpha: 'inout', color: '#ffd27a', mul: 1.2, spin: 0.5 },
    { type: 'burst', where: 'atFeet', off: [0, 1.0, 0], n: 32, tile: 'spark', cone: 'sphere', speed: [3, 6.5], grav: -6, drag: 1.6, life: [0.4, 0.7], size: [0.04, 0.07], stretch: 0.06, color: '#ffe2b0', mul: 2.0 },
    rise(1.6, 40, 1.0, { t: 0.1, color: '#ffe8b8', up: [1.6, 3.2], life: [0.8, 1.2] }),
    { type: 'light', where: 'atFeet', off: [0, 1.2, 0], dur: 1.2, k: 1.8, alpha: 'bump', color: '#ffe2b0' }] },
  // the loot moment at the fallen foe: a pop of sparks up and back down, a ring, a glint; magic and up in its colour,
  // rare and up bigger, with a flash at the foot of the drop list's light column
  loot_pop: { layers: [pop(10, LOOT_COLOR.common), lootRing('#ffd27a', 0.4, 0.8), glint('#ffe6a0', 0.45, 0.1, 0.6)] },
  loot_magic: rarityLoot('magic', 0),
  loot_rare: rarityLoot('rare', 1),
  loot_epic: rarityLoot('epic', 1.4),
  loot_set: rarityLoot('set', 1.4),
  loot_legendary: rarityLoot('legendary', 2),
};
