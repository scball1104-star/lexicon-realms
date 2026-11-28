// Keepers' Terrace's foes (cap 40, stage 2, 2026-11-28; D:/LQOnline/stage2/BRIEF_cap40_terrace_stacks.md section 4,
// Scott approved it the same day): levels 35 to 39, placed in packs of 2 or 3 on the zone's camp spots by
// tools/maps/zone_keepers_terrace.mjs (CAMP_FOES).
//
//   kt_tender       stone garden constructs that still weed and prune; tough and slow; they mend at the watch-lamps
//   kt_watch_lamp   blue-glassed lamps on posts: a stationary construct that mends the most hurt construct near it (a 3 s
//                   cast you can interrupt). Break the lamp first, then the Tender (the Watchtower's live lamp rule)
//   kt_knotwolf     beasts with root grown along their backs, packs of 2 or 3 on the High Beds; fast; they do not run
//   kt_crossed_off  spirits of names the Keepers crossed off: casters with a short silence ("you forget a word"), a 2 s
//                   cast you can interrupt; they run at 15% like the Ashen Crew's humanoids and call friends on the way
//   kt_pruner       the elite (39): the Crossing Yard's great Tender with shears. A cone cut every 12 s (a ground warning
//                   first); two watch-lamps beside it mend it unless you break them
//
// Plus the board's two named foes (src/data/terrace_quests.js KT_BOARD): Old Burr and the Weeder. Stats come from the
// one curve (src/data/mobs.js mobStats: health 835 + 58 x (L - 15) at kind normal), registered onto MOBS the way
// src/data/millrace_foes.js registers the Millrace's. Looks: live 2D atlases and retinted live creature-kit recipes
// (src/render3d/creature_recipes.js); nothing new is drawn or downloaded. Every name and line is a DRAFT. No em dashes.
import { MOBS, MOB_SPRITES, MOB_ABILITIES as WORLD_MOB_ABILITIES, mobStats } from './mobs.js';
import './band20.js';     // the band's abilities (mob_shoulder_barge) are on the world's mob abilities first

// ---------------------------------------------------------------- junk (sell to any vendor; value about the dropper's level)
const junk = (id, name, value) => Object.freeze({ id, name, rarity: 'common', kind: 'junk', slot: null, stack: 20, value, level: 1, reqLevel: 1, icon: 'slime_ink' });
export const KT_JUNK = {
  chipped_shear_blade: junk('chipped_shear_blade', 'Chipped Shear Blade', 38), cracked_lamp_glass: junk('cracked_lamp_glass', 'Cracked Lamp Glass', 38),
  knotted_burr: junk('knotted_burr', 'Knotted Burr', 39), faded_ink_wisp: junk('faded_ink_wisp', 'Faded Ink Wisp', 40),
  pruners_rivet: junk('pruners_rivet', "Pruner's Rivet", 44),
};

// ---------------------------------------------------------------- abilities (the live shapes, new names)
const A = WORLD_MOB_ABILITIES;
export const KT_MOB_ABILITIES = {
  // a Tender's snip: the band's barge (a short charge and a hit)
  mob_tender_snip: { ...A.mob_shoulder_barge, id: 'mob_tender_snip', name: 'Snip' },
  // a watch-lamp mends the most hurt construct within 8 tiles: 3 s, interruptible
  mob_kindle_tender: { ...A.mob_kindle_watch, id: 'mob_kindle_tender', name: 'Kindle the Tenders', school: 'light' },
  mob_knot_lunge: { ...A.mob_wolf_lunge, id: 'mob_knot_lunge', name: 'Knot Lunge' },
  // the Crossed-off's cast: 2 s, interruptible, a hit and a 2 s silence ("you forget a word")
  // (once every 10 s each, so two of them never lock a caster out: between, they cut with a plain paper cut)
  mob_forget_a_word: { ...A.mob_chilling_touch, id: 'mob_forget_a_word', name: 'Forget a Word', school: 'shadow', cooldown: 10,
    effects: [{ type: 'damage', mobHit: 1.4, canCrit: false, school: 'shadow' },
      { type: 'aura', aura: { id: 'forgot_a_word', name: 'Forgot a Word', kind: 'debuff', duration: 1.5, flags: ['silence'], mods: [] } }] },
  mob_struck_line: { ...A.mob_paper_cut, id: 'mob_struck_line', name: 'Struck Line' },
  // the Pruner's cone, a ground warning first (every 12 s)
  mob_pruning_cut: { id: 'mob_pruning_cut', name: 'Pruning Cut', school: 'physical', castTime: 1.8, telegraph: 'cone', cooldown: 12, gcd: true, target: 'enemy',
    range: { min: 0, max: 48 }, area: { shape: 'cone', radius: 64, angle: 110, at: 'self' }, effects: [{ type: 'damage', to: 'enemies', mobHit: 2.4, canCrit: false }] },
};
Object.assign(WORLD_MOB_ABILITIES, KT_MOB_ABILITIES);

// ---------------------------------------------------------------- foes
const T = (o) => o;
export const KT_MOBS = {
  kt_tender: T({ name: 'Tender', level: [35, 39], family: 'construct', kind: 'normal', traits: ['heavy'], behavior: 'aggressive', aggroRadius: 72, speed: 52, wander: 1, flee: null,
    abilities: [{ id: 'mob_tender_snip' }],
    loot: { junk: 'chipped_shear_blade', table: [{ item: 'kt_tender_cog', chance: 0.55, quest: 'bounty_kt_cogs' }] } }),
  kt_watch_lamp: T({ name: 'Watch-Lamp', level: [36, 39], family: 'construct', kind: 'caster', behavior: 'aggressive', aggroRadius: 112, speed: 0, wander: 0, flee: null, stationary: true,
    respawnInFight: false, abilities: [{ id: 'mob_kindle_tender' }], loot: { junk: 'cracked_lamp_glass', table: [] } }),
  kt_knotwolf: T({ name: 'Knotwolf', level: [37, 38], family: 'beast', kind: 'normal', traits: ['fast'], behavior: 'aggressive', aggroRadius: 80, speed: 76, wander: 2, flee: null, social: true,
    abilities: [{ id: 'mob_knot_lunge', chance: 1, cooldown: 8 }],
    loot: { junk: 'knotted_burr', table: [{ item: 'kt_knot_burr', chance: 0.6, quest: 'bounty_kt_burrs' }] } }),
  kt_crossed_off: T({ name: 'Crossed-off', level: [35, 39], family: 'spirit', kind: 'caster', behavior: 'aggressive', aggroRadius: 96, speed: 60, wander: 1, flee: 0.15, flying: true,
    abilities: [{ id: 'mob_forget_a_word' }, { id: 'mob_struck_line' }], loot: { junk: 'faded_ink_wisp', table: [] } }),
  kt_pruner: T({ name: 'The Pruner', level: [39, 39], family: 'construct', kind: ['elite'], elite: true, behavior: 'elite', aggroRadius: 96, speed: 50, wander: 0, leash: 320, flee: null, attackSpeed: 2.6,
    card: 'THE PRUNER. The Crossing Yard\'s great Tender. It was made to cut back what had grown too long. It is still cutting names.',
    deathLine: 'The shears close one last time, on nothing. In the yard, a root stops growing.',
    abilities: [{ id: 'mob_pruning_cut' }],
    fight: { phases: [{ at: 0.5, yell: 'THE LIST IS TOO LONG. CUT IT BACK.' }] },
    // sets lane: 1 in 5 kills, the hands or feet of the killer's Watchtower class set at ilvl 39 (src/sim/loot.js rollKill)
    loot: { junk: 'pruners_rivet', table: [{ item: 'kt_master_slate', chance: 1.0, quest: 'kt_whose_list' }], gear: 'elite',
      setPiece: { tier: 'watchtower', slots: ['hands', 'feet'], chance: 0.2, ilvl: 39 } } }),
  // ---- the board's named foes (one each, a fixed spot, the `tough` trait, like the other boards')
  kt_old_burr: T({ name: 'Old Burr', level: [37, 37], family: 'beast', kind: 'normal', traits: ['fast', 'tough'], behavior: 'aggressive', aggroRadius: 80, speed: 78, wander: 2, flee: null,
    abilities: [{ id: 'mob_knot_lunge', chance: 1, cooldown: 7 }], loot: { junk: 'knotted_burr', table: [] } }),
  kt_the_weeder: T({ name: 'The Weeder', level: [38, 38], family: 'construct', kind: 'normal', traits: ['heavy', 'tough'], behavior: 'aggressive', aggroRadius: 80, speed: 52, wander: 2, flee: null,
    abilities: [{ id: 'mob_tender_snip' }], loot: { junk: 'chipped_shear_blade', table: [] } }),
};
// the open-world elite is soloable at its level with a plan (the Weir-Count's knobs, src/data/millrace_foes.js MR_TUNE)
const KT_TUNE = { kt_pruner: { hpMult: 0.55, dmgMult: 0.42 } };
// 2D: the closest live atlases (the 3D bodies are their own retinted recipes)
export const KT_MOB_SPRITES = {
  kt_tender: { sprite: 'tower_sentinel', lq: 'glass_sentinel' },
  kt_watch_lamp: { sprite: 'watch_lamp', lq: 'glint_wisp' },
  kt_knotwolf: { sprite: 'mist_wolf', lq: 'mist_wolf' },
  kt_crossed_off: { sprite: 'page_wraith', lq: 'page_wraith' },
  kt_pruner: { sprite: 'sentinel_long_watch', lq: 'echo_warden' },
  kt_old_burr: { sprite: 'mist_wolf', lq: 'mist_wolf' },
  kt_the_weeder: { sprite: 'tower_sentinel', lq: 'glass_sentinel' },
};
// register the templates the way src/data/millrace_foes.js does (stats from the curve at the low level; the sim scales by spawn)
for (const [id, m] of Object.entries(KT_MOBS)) {
  MOB_SPRITES[id] = KT_MOB_SPRITES[id];
  MOBS[id] = m;
  m.id = id; m.sprite = KT_MOB_SPRITES[id].sprite; m.spriteLq = KT_MOB_SPRITES[id].lq; m.faction = 'hostile'; m.school = 'physical';
  m.elite = !!m.elite; m.leash = m.leash || 640;
  if (m.flee === undefined) m.flee = null;
  if (KT_TUNE[id]) Object.assign(m, KT_TUNE[id]);
  m.xp = null;
  const st = mobStats(id, m.level[0]);
  Object.assign(m, { hp: st.hp, damage: st.damage, attackSpeed: st.attackSpeed, armor: st.armor });
  m.loot.gold = st.gold;
  m.respawn = m.elite ? 360 : m.kind === 'weak' ? 60 : 90;
}
