// The Far Margin's foes (cap 50, stage 4, 2026-12-01; D:/LQOnline/stage4/BRIEF_cap50_far_margin.md section 1.5, Scott's
// 24 h default): levels 46 to 50, placed in packs of 2 or 3 on the zone's camp spots by tools/maps/zone_far_margin.mjs
// (CAMP_FOES). In drafted ground every plain foe here is Unwritten (the ink rule, src/sim/margin_ink.js): once a fight
// it rises again at 30% when it drops (elites at 15%; rares and bosses never), until you ink that ground.
//
//   fm_eraser         pale casters in the drafted ground: Rub Out (a 2 s cast you can interrupt) hits and strips one of
//                     your buffs. The things that rub out what the surveyors drew
//   fm_salt_gull      fast flyers in packs of 3 over the pans and the shingle; a stoop from above
//   fm_half_drawn     outline shades of the sketched hamlet (`inkCalm`: once you have inked the ground they stand on,
//                     they do not notice you; they still fight back)
//   fm_copyist        the scriptorium's clerks out on errands, carrying pages (Fair Copies, quest #9)
//   fm_ink_copyist    a copyist who throws ink: a 2 s cast you can interrupt, a hit and a short slow
//   fm_blank_surveyor the elite (49) on the Last Headland: a survey chain swung wide in front (a ground warning first,
//                     every 12 s), and he un-inks the ground round his fight (`unInk`: within 10 tiles plain foes rise
//                     however well you inked it); at half health he calls two Erasers. Soloable at its level with a plan
//
// Plus the board's two named foes (src/data/far_margin.js FM_BOARD): Old Scold and the Smudge. Stats come from the one
// curve (src/data/mobs.js mobStats), registered onto MOBS the way src/data/lampfall_foes.js registers Lampfall's: the plain
// foes are the curve's normal kind (the 9 to 14 s band). Looks: live 2D atlases and retinted live creature-kit recipes
// (src/render3d/creature_recipes.js); nothing new is drawn or downloaded. Every name and line is a DRAFT. No em dashes.
import { MOBS, MOB_SPRITES, MOB_ABILITIES as WORLD_MOB_ABILITIES, mobStats } from './mobs.js';
import './band20.js';     // the band's abilities are on the world's mob abilities first

// ---------------------------------------------------------------- junk (sell to any vendor; value about the dropper's level)
const junk = (id, name, value) => Object.freeze({ id, name, rarity: 'common', kind: 'junk', slot: null, stack: 20, value, level: 1, reqLevel: 1, icon: 'slime_ink' });
export const FM_JUNK = {
  salt_gull_quill: junk('salt_gull_quill', 'Salt Gull Quill', 48), rubbed_out_crumb: junk('rubbed_out_crumb', 'Crumb of Rubbed-Out Paper', 49),
  fm_blotted_sheet: junk('fm_blotted_sheet', 'Blotted Copy Sheet', 49), outline_shard: junk('outline_shard', 'Shard of Outline', 49), surveyors_plumb: junk('surveyors_plumb', "Surveyor's Plumb Bob", 54),
};

// ---------------------------------------------------------------- abilities (the live shapes, new names)
const A = WORLD_MOB_ABILITIES;
export const FM_MOB_ABILITIES = {
  mob_gull_stoop: { ...A.mob_wolf_lunge, id: 'mob_gull_stoop', name: 'Stoop' },
  // the Eraser: 2 s, interruptible, a hit and one of your buffs rubbed out
  mob_rub_out: { ...A.mob_chilling_touch, id: 'mob_rub_out', name: 'Rub Out', school: 'shadow', cooldown: 6,
    effects: [{ type: 'damage', mobHit: 1.6, canCrit: false, school: 'shadow' }, { type: 'dispel', to: 'target', hostile: true, max: 1, kinds: ['magic'] }] },
  mob_outline_touch: { ...A.mob_chilling_touch, id: 'mob_outline_touch', name: 'Pencil Cold', school: 'shadow' },
  mob_ledger_blow: { ...A.mob_shoulder_barge, id: 'mob_ledger_blow', name: 'Ledger Blow' },
  // the ink copyist: 2 s, interruptible, a hit and a short slow (3 s)
  mob_ink_throw: { ...A.mob_ink_spit, id: 'mob_ink_throw', name: 'Thrown Ink', cooldown: 8,
    effects: [{ type: 'damage', mobHit: 1.4, canCrit: false, school: 'ink' }, { type: 'aura', aura: { id: 'fm_inked_slow', name: 'Ink in the Boots', kind: 'debuff', duration: 3, flags: ['slow'], mods: [{ stat: 'speed', mul: 0.7 }] } }] },
  // the Blank Surveyor's chain: a wide sweep in front, a ground warning first (every 12 s)
  mob_survey_sweep: { id: 'mob_survey_sweep', name: 'Survey Chain', school: 'physical', castTime: 1.8, telegraph: 'cone', cooldown: 12, gcd: true, target: 'enemy',
    range: { min: 0, max: 48 }, area: { shape: 'cone', radius: 64, angle: 120, at: 'self' }, effects: [{ type: 'damage', to: 'enemies', mobHit: 2.2, canCrit: false }] },
  // ... and at half health two Erasers come to rub out the ground round the fight
  mob_survey_call: { id: 'mob_survey_call', name: 'Call the Erasers', target: 'self', trigger: { hpBelow: 0.5, once: true }, yell: 'Rub it out. All of it. Start again.',
    effects: [{ type: 'summon', mob: 'fm_eraser', count: 2 }] },
};
Object.assign(WORLD_MOB_ABILITIES, FM_MOB_ABILITIES);

// ---------------------------------------------------------------- foes
const T = (o) => o;
export const FM_MOBS = {
  fm_eraser: T({ name: 'Eraser', level: [47, 50], family: 'spirit', kind: 'caster', behavior: 'aggressive', aggroRadius: 88, speed: 56, wander: 1, flee: null, flying: true,
    abilities: [{ id: 'mob_rub_out' }],
    loot: { junk: 'rubbed_out_crumb', table: [{ item: 'fm_rubbed_page', chance: 0.55, quest: 'bounty_fm_pages' }] } }),
  fm_salt_gull: T({ name: 'Salt Gull', level: [46, 48], family: 'beast', kind: 'normal', traits: ['fast'], behavior: 'aggressive', aggroRadius: 80, speed: 82, wander: 2, flee: null, flying: true, social: true,
    abilities: [{ id: 'mob_gull_stoop', chance: 1, cooldown: 8 }],
    loot: { junk: 'salt_gull_quill', table: [{ item: 'fm_gull_feather', chance: 0.55, quest: 'bounty_fm_feathers' }] } }),
  fm_half_drawn: T({ name: 'Half-Drawn', level: [48, 48], family: 'spirit', kind: 'normal', behavior: 'aggressive', aggroRadius: 80, speed: 52, wander: 1, flee: null,
    inkCalm: true, abilities: [{ id: 'mob_outline_touch' }], loot: { junk: 'outline_shard', table: [] } }),
  fm_copyist: T({ name: 'Copyist', level: [48, 50], family: 'humanoid', kind: 'normal', behavior: 'aggressive', aggroRadius: 80, speed: 56, wander: 1,
    abilities: [{ id: 'mob_ledger_blow' }],
    loot: { junk: 'fm_blotted_sheet', table: [{ item: 'fm_fair_copy', chance: 0.6, quest: 'fm_fair_copies' }] } }),
  fm_ink_copyist: T({ name: 'Ink-Throwing Copyist', level: [48, 50], family: 'humanoid', kind: 'caster', behavior: 'aggressive', aggroRadius: 88, speed: 54, wander: 1,
    abilities: [{ id: 'mob_ink_throw' }],
    loot: { junk: 'fm_blotted_sheet', table: [{ item: 'fm_fair_copy', chance: 0.6, quest: 'fm_fair_copies' }] } }),
  fm_blank_surveyor: T({ name: 'The Blank Surveyor', level: [49, 49], family: 'humanoid', kind: ['elite'], elite: true, behavior: 'elite', aggroRadius: 96, speed: 52, wander: 0, leash: 320, flee: null, attackSpeed: 2.6,
    card: 'THE BLANK SURVEYOR. He walks the headland with a chain and a pot of spirit, and where he walks the ground goes back to pencil.',
    deathLine: 'The chain goes slack. Round his feet, the pencil lines fill in with ink again, one by one.',
    unInk: 10,
    abilities: [{ id: 'mob_survey_sweep' }, { id: 'mob_survey_call' }],
    fight: { phases: [{ at: 0.5, yell: 'You inked it. I will rub it out. You will ink it again. That is the work.' }] },
    loot: { junk: 'surveyors_plumb', table: [], gear: 'elite' } }),
  // ---- the board's named foes (one each, a fixed spot, the `tough` trait, like the other boards')
  fm_old_scold: T({ name: 'Old Scold', level: [47, 47], family: 'beast', kind: 'normal', traits: ['fast', 'tough'], behavior: 'aggressive', aggroRadius: 80, speed: 84, wander: 2, flee: null, flying: true,
    abilities: [{ id: 'mob_gull_stoop', chance: 1, cooldown: 7 }], loot: { junk: 'salt_gull_quill', table: [] } }),
  fm_the_smudge: T({ name: 'The Smudge', level: [48, 48], family: 'spirit', kind: 'caster', traits: ['tough'], behavior: 'aggressive', aggroRadius: 88, speed: 56, wander: 2, flee: null, flying: true,
    abilities: [{ id: 'mob_rub_out' }], loot: { junk: 'rubbed_out_crumb', table: [] } }),
};
// the open-world elite is soloable at its level with a plan (the Snuffer's knobs, src/data/lampfall_foes.js LF_TUNE)
const FM_TUNE = { fm_blank_surveyor: { hpMult: 0.55, dmgMult: 0.42 } };
// 2D: the closest live atlases (the 3D bodies are their own retinted recipes)
export const FM_MOB_SPRITES = {
  fm_eraser: { sprite: 'page_wraith', lq: 'page_wraith' },
  fm_salt_gull: { sprite: 'gorse_crow', lq: 'lost_page' },
  fm_half_drawn: { sprite: 'barrow_shade', lq: 'barrow_shade' },
  fm_copyist: { sprite: 'tower_sentinel', lq: 'glass_sentinel' },
  fm_ink_copyist: { sprite: 'tower_sentinel', lq: 'glass_sentinel' },
  fm_blank_surveyor: { sprite: 'sentinel_long_watch', lq: 'echo_warden' },
  fm_old_scold: { sprite: 'gorse_crow', lq: 'lost_page' },
  fm_the_smudge: { sprite: 'page_wraith', lq: 'page_wraith' },
};
// register the templates the way src/data/lampfall_foes.js does (stats from the curve at the low level; the sim scales by spawn)
for (const [id, m] of Object.entries(FM_MOBS)) {
  MOB_SPRITES[id] = FM_MOB_SPRITES[id];
  MOBS[id] = m;
  m.id = id; m.sprite = FM_MOB_SPRITES[id].sprite; m.spriteLq = FM_MOB_SPRITES[id].lq; m.faction = 'hostile'; m.school = 'physical';
  m.elite = !!m.elite; m.leash = m.leash || 640;
  if (m.flee === undefined) m.flee = null;
  if (FM_TUNE[id]) Object.assign(m, FM_TUNE[id]);
  m.xp = null;
  const st = mobStats(id, m.level[0]);
  Object.assign(m, { hp: st.hp, damage: st.damage, attackSpeed: st.attackSpeed, armor: st.armor });
  m.loot.gold = st.gold;
  m.respawn = m.elite ? 360 : m.kind === 'weak' ? 60 : 90;
}
