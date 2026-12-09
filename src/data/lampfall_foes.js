// Lampfall's foes (cap 45, stage 3, 2026-11-29; D:/LQOnline/stage3/BRIEF_cap45_lampfall.md section 1.5, Scott's 24 h
// default): levels 41 to 44, placed in packs of 2 or 3 on the zone's camp spots by tools/maps/zone_lampfall.mjs
// (CAMP_FOES), the Unlisted also drifting between the lamps (DRIFTERS).
//
//   lf_dusk_hound    fast packs of 2 or 3 in the dark between the lamps; they see 1.5 times as far there (the lamp rule,
//                    src/sim/lamps.js, every foe's; the hounds are why it matters). Beasts: they do not run
//   lf_unlisted      shades of the sold-off: casters that drift between the lamps and put out the ones they pass
//                    (`snuffs`), and the lit ring does not keep them out (`lampProof`). They run at 15%
//   lf_scraper       the couriers' hired men: melee, a shoulder into you; humanoids run when hurt
//   lf_soot_thrower  a scraper who throws soot: a 2 s cast you can interrupt, a hit and a 3 s blind (your view darkens;
//                    your blows land a little lighter)
//   lf_the_snuffer   the elite (44), the scrapers' foreman on the Ridge: a snuffer pole (a wide sweep in front, a ground
//                    warning first, every 12 s) and he puts out every lamp near the fight when it starts and every 15 s
//                    (`snuffRadius`). Soloable at its level with a plan
//
// Plus the board's two named foes (src/data/lampfall_quests.js LF_BOARD): Old Smoke and Wick Annet. Stats come from the
// one curve (src/data/mobs.js mobStats), registered onto MOBS the way src/data/terrace_foes.js registers the Terrace's:
// the plain foes are the curve's normal kind (the 9 to 14 s band). Looks: live 2D atlases and retinted live
// creature-kit recipes (src/render3d/creature_recipes.js); nothing new is drawn or downloaded. Every name and line is a
// DRAFT. No em dashes.
import { MOBS, MOB_SPRITES, MOB_ABILITIES as WORLD_MOB_ABILITIES, mobStats } from './mobs.js';
import './band20.js';     // the band's abilities (mob_shoulder_barge) are on the world's mob abilities first

// ---------------------------------------------------------------- junk (sell to any vendor; value about the dropper's level)
const junk = (id, name, value) => Object.freeze({ id, name, rarity: 'common', kind: 'junk', slot: null, stack: 20, value, level: 1, reqLevel: 1, icon: 'slime_ink' });
export const LF_JUNK = {
  dusk_hound_fang: junk('dusk_hound_fang', 'Dusk Hound Fang', 44), cold_wick_end: junk('cold_wick_end', 'Cold Wick End', 45),
  soot_caked_rag: junk('soot_caked_rag', 'Soot-Caked Rag', 45), snuffer_cap: junk('snuffer_cap', "Snuffer's Brass Cap", 50),
};

// ---------------------------------------------------------------- abilities (the live shapes, new names)
const A = WORLD_MOB_ABILITIES;
export const LF_MOB_ABILITIES = {
  mob_dusk_lunge: { ...A.mob_wolf_lunge, id: 'mob_dusk_lunge', name: 'Out of the Dark' },
  // the Unlisted's cast: 2 s, interruptible, a cold hit and a short slow
  mob_unlisted_chill: { ...A.mob_chilling_touch, id: 'mob_unlisted_chill', name: 'Name Gone Cold', school: 'shadow' },
  mob_scraper_shoulder: { ...A.mob_shoulder_barge, id: 'mob_scraper_shoulder', name: 'Shoulder' },
  // the soot thrower: 2 s, interruptible, a hit and a 3 s blind (lf_soot_blind: the 3D view darkens, blows land lighter)
  mob_soot_throw: { ...A.mob_ink_spit, id: 'mob_soot_throw', name: 'Soot in the Eyes', school: 'physical', cooldown: 9,
    effects: [{ type: 'damage', mobHit: 1.3, canCrit: false, school: 'physical' },
      { type: 'aura', aura: { id: 'lf_soot_blind', name: 'Soot in the Eyes', kind: 'debuff', duration: 3, mods: [{ stat: 'damageDone', mul: 0.9 }] } }] },
  // the Snuffer's pole: a wide sweep in front, a ground warning first (every 12 s)
  mob_snuffer_sweep: { id: 'mob_snuffer_sweep', name: 'Snuffer Pole', school: 'physical', castTime: 1.8, telegraph: 'cone', cooldown: 12, gcd: true, target: 'enemy',
    range: { min: 0, max: 48 }, area: { shape: 'cone', radius: 64, angle: 120, at: 'self' }, effects: [{ type: 'damage', to: 'enemies', mobHit: 2.2, canCrit: false }] },
};
Object.assign(WORLD_MOB_ABILITIES, LF_MOB_ABILITIES);

// ---------------------------------------------------------------- foes
const T = (o) => o;
export const LF_MOBS = {
  lf_dusk_hound: T({ name: 'Dusk Hound', level: [41, 44], family: 'beast', kind: 'normal', traits: ['fast'], behavior: 'aggressive', aggroRadius: 80, speed: 78, wander: 1, flee: null, social: true,
    abilities: [{ id: 'mob_dusk_lunge', chance: 1, cooldown: 8 }],
    loot: { junk: 'dusk_hound_fang', table: [{ item: 'lf_hound_hide', chance: 0.55, quest: 'bounty_lf_hides' }] } }),
  // aggroRadius 80, not the casters' 96 (lane lampfalldeaths, backlog 76): 1 v 1 the Unlisted is the zone's softest foe, but it
  // noticed and joined other fights (68% of Lampfall bot deaths); 20 same-seed pairs at 42 to 44: deaths 5.9 to 4.5 an hour
  lf_unlisted: T({ name: 'Unlisted', level: [42, 44], family: 'spirit', kind: 'caster', behavior: 'aggressive', aggroRadius: 80, speed: 56, wander: 1, flee: 0.15, flying: true,
    snuffs: true, lampProof: true, snuffLine: 'One of the Unlisted drifts past a lamp. The glass goes black.',
    abilities: [{ id: 'mob_unlisted_chill' }], loot: { junk: 'cold_wick_end', table: [] } }),
  lf_scraper: T({ name: 'Scraper', level: [42, 44], family: 'humanoid', kind: 'normal', behavior: 'aggressive', aggroRadius: 80, speed: 56, wander: 1,
    abilities: [{ id: 'mob_scraper_shoulder' }],
    loot: { junk: 'soot_caked_rag', table: [{ item: 'lf_soot_sack', chance: 0.55, quest: 'bounty_lf_soot' }] } }),
  lf_soot_thrower: T({ name: 'Soot Thrower', level: [42, 44], family: 'humanoid', kind: 'caster', behavior: 'aggressive', aggroRadius: 88, speed: 54, wander: 1,
    abilities: [{ id: 'mob_soot_throw' }],
    loot: { junk: 'soot_caked_rag', table: [{ item: 'lf_soot_sack', chance: 0.55, quest: 'bounty_lf_soot' }] } }),
  lf_the_snuffer: T({ name: 'The Snuffer', level: [44, 44], family: 'humanoid', kind: ['elite'], elite: true, behavior: 'elite', aggroRadius: 96, speed: 52, wander: 0, leash: 320, flee: null, attackSpeed: 2.6,
    card: 'THE SNUFFER. The scrapers\' foreman. He carries a brass cap on a long pole, and every lamp he walks past goes out.',
    deathLine: 'The pole falls. The brass cap rolls into the heather, and somewhere down the road a lamp you lit stays lit.',
    snuffRadius: 12, snuffEvery: 15, snuffYell: 'Lights out. All of them.',
    abilities: [{ id: 'mob_snuffer_sweep' }],
    fight: { phases: [{ at: 0.5, yell: 'You keep lighting them. I keep putting them out. I am paid by the lamp.' }] },
    loot: { junk: 'snuffer_cap', table: [], gear: 'elite' } }),
  // ---- the board's named foes (one each, a fixed spot, the `tough` trait, like the other boards')
  lf_old_smoke: T({ name: 'Old Smoke', level: [42, 42], family: 'beast', kind: 'normal', traits: ['fast', 'tough'], behavior: 'aggressive', aggroRadius: 80, speed: 80, wander: 2, flee: null,
    abilities: [{ id: 'mob_dusk_lunge', chance: 1, cooldown: 7 }], loot: { junk: 'dusk_hound_fang', table: [] } }),
  lf_wick_annet: T({ name: 'Wick Annet', level: [43, 43], family: 'spirit', kind: 'caster', traits: ['tough'], behavior: 'aggressive', aggroRadius: 96, speed: 56, wander: 2, flee: null, flying: true,
    snuffs: true, lampProof: true, abilities: [{ id: 'mob_unlisted_chill' }], loot: { junk: 'cold_wick_end', table: [] } }),
};
// the open-world elite is soloable at its level with a plan (the Pruner's knobs, src/data/terrace_foes.js KT_TUNE)
const LF_TUNE = { lf_the_snuffer: { hpMult: 0.55, dmgMult: 0.42 } };
// 2D: the closest live atlases (the 3D bodies are their own retinted recipes)
export const LF_MOB_SPRITES = {
  lf_dusk_hound: { sprite: 'mist_wolf', lq: 'mist_wolf' },
  lf_unlisted: { sprite: 'barrow_shade', lq: 'barrow_shade' },
  lf_scraper: { sprite: 'tower_sentinel', lq: 'glass_sentinel' },
  lf_soot_thrower: { sprite: 'tower_sentinel', lq: 'glass_sentinel' },
  lf_the_snuffer: { sprite: 'sentinel_long_watch', lq: 'echo_warden' },
  lf_old_smoke: { sprite: 'mist_wolf', lq: 'mist_wolf' },
  lf_wick_annet: { sprite: 'barrow_shade', lq: 'barrow_shade' },
};
// register the templates the way src/data/terrace_foes.js does (stats from the curve at the low level; the sim scales by spawn)
for (const [id, m] of Object.entries(LF_MOBS)) {
  MOB_SPRITES[id] = LF_MOB_SPRITES[id];
  MOBS[id] = m;
  m.id = id; m.sprite = LF_MOB_SPRITES[id].sprite; m.spriteLq = LF_MOB_SPRITES[id].lq; m.faction = 'hostile'; m.school = 'physical';
  m.elite = !!m.elite; m.leash = m.leash || 640;
  if (m.flee === undefined) m.flee = null;
  if (LF_TUNE[id]) Object.assign(m, LF_TUNE[id]);
  m.xp = null;
  const st = mobStats(id, m.level[0]);
  Object.assign(m, { hp: st.hp, damage: st.damage, attackSpeed: st.attackSpeed, armor: st.armor });
  m.loot.gold = st.gold;
  m.respawn = m.elite ? 360 : m.kind === 'weak' ? 60 : 90;
}
