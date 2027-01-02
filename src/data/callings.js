// Epithets (BACKLOG 172, done/ascend_report.md "First slice"; docs/design/ASCENDING.md calls them Callings). Behind
// ?calling=1: src/main.js loads this file and applyCalling() adds content.callings; with the flag off nothing here is read
// and a stored build.calling / build.callingRanks rides along in the save untouched.
//
// The slice (Scott 12/28, "go with recs"): a sub-class tree at 40 that SHARES the hero's points from 41 (no new points:
// at 41 to 50 each point goes into the Epithet or the tracks, the player's choice, and at most level - 40 into the
// Epithet). Warden only, two Epithets, six nodes each (four small of 3 ranks, two big of 1; tiers need 2, 4 and 6 points
// in the Epithet). Each Epithet's skill change rides the link engine (src/sim/links.js): `links` on a node rank are read
// like any talent's. The Warden trainer offers the choice at 40; the first choice is free and gives one free respec;
// changing later costs today's respec price and refunds the Epithet's points (the tracks are kept).
//
// Code says "calling" (the design's word); the player reads "Epithet" ("callings" already means the classes on the title
// screen, src/ui/title.js). Every player-facing word here is a DRAFT for Scott.
import { ranks, pct, lv, mod, abl, dmgUp } from './builds2_kit.js';

export const CALLING_LEVEL = 40;        // offered at 40
export const CALLING_POINTS_FROM = 41;  // its points come from 41: at most level - 40 of them

const node = (calling, tier, slug, name, maxRanks, icon, text, byRank, extra = {}) =>
  ({ id: `b2_warden_ep_${calling}_${slug}`, cls: 'warden', calling, track: `ep_${calling}`, tier, maxRanks, name, icon, text, byRank, ...extra });

// ------------------------------------------------------------------------------------------------ the Ashen
// Deepens the fire forge (Forge Reaver's Embers, Slag Brand, Furnace Form, and Forge Temper in the range): fire hits and
// fire over time hit harder, fire hits leave ash, and the capstone turns Strike and Sweeping Blow to fire so the rest
// reaches his main blows.
const FORGED = ['warden_strike', 'warden_sweeping_blow'];
const ASHEN = [
  node('ashen', 1, 'kiln_heat', 'Kiln Heat', 3, 'icon_fire', 'Your fire damage over time ticks {r*6}% harder.',
    ranks(3, (r) => ({ links: [{ id: 'ep_kiln_heat', each: 'tick', school: 'fire', path: 'mult', mul: pct(1 + 0.06 * r), match: { tags: ['dot', 'school:fire'] } }] }))),
  node('ashen', 1, 'cinder_skin', 'Cinder Skin', 3, 'warden_bulwark_iron_skin', 'Armor +{r*2}%.',
    ranks(3, (r) => ({ mods: [mod('armor', { mul: pct(1 + 0.02 * r) })] }))),
  node('ashen', 2, 'ash_edge', 'Ash Edge', 3, 'warden_lantern_beacon', 'Your fire hits deal {r*3}% more.',
    ranks(3, (r) => ({ links: [{ id: 'ep_ash_edge', each: 'hit', school: 'fire', path: 'mult', mul: pct(1 + 0.03 * r), match: { tags: ['hit', 'school:fire'] } }] }))),
  node('ashen', 2, 'stoked', 'Stoked', 3, 'warden_oathblade_rising_wrath', 'Each hit you take gives {r*0.3} more Resolve.',
    ranks(3, (r) => ({ mods: [mod('hitResolve', { add: pct(0.3 * r) })] }))),
  node('ashen', 3, 'ashfall', 'Ashfall', 1, 'icon_burn', 'Every skill of yours that hits with fire also leaves ash: 1 + 0.15 x your level fire a second for 4 s.',
    [{ links: [{ id: 'ep_ashfall', each: 'add', school: 'fire', match: { tags: ['hit', 'school:fire'] },
      push: { type: 'aura', aura: { id: 'ep_ashfall', name: 'Ash', icon: 'icon_burn', kind: 'debuff', dispel: 'magic', duration: 4, period: 1, unique: 'per_caster',
        tick: [{ type: 'damage', amount: lv(1, 0.15), school: 'fire', canCrit: false }] } } }] }]),
  node('ashen', 4, 'forgeborn', 'Forgeborn', 1, 'warden_lantern_dawnbringer', 'Strike and Sweeping Blow hit with fire, not steel: past armor, but some foes resist fire. Those hits deal 8% less.',
    [{ modAbility: FORGED.map((id) => abl(id, 'effects.#hit.school', { set: 'fire' })), mods: [dmgUp(-0.08, { ability: FORGED })] }], { capstone: true }),
];

// ------------------------------------------------------------------------------------------------ the Lanternward
// Borrows from the Mender (the report's "a Warden who heals on a block"): blocks and area blows heal him, and the big
// nodes carry the heal to friends near him.
const LANTERNWARD = [
  node('lanternward', 1, 'warm_shield', 'Warm Shield', 3, 'warden_bulwark_steady_shield', 'Each block heals you {r*0.4}% of your max health.',
    ranks(3, (r) => ({ procs: [{ on: 'block', effects: [{ type: 'heal', to: 'self', pctMaxHp: pct(0.004 * r), canCrit: false, noThreat: true, ability: 'ep_warm_shield' }] }] }))),
  // tuned 2026-12-28 (epsweep.mjs): a little Strike, so a build that spends 41 to 47 here instead of on its tracks keeps
  // the 25% spread (Spellbreaker ran 1.28x the Iron Marshal at 47 with Block chance here)
  node('lanternward', 1, 'lamplit_strike', 'Lamplit Strike', 3, 'warden_lantern_steady_flame', 'Strike deals {r*3}% more.',
    ranks(3, (r) => ({ mods: [dmgUp(0.03 * r, { ability: 'warden_strike' })] }))),
  node('lanternward', 2, 'kindly_blow', 'Kindly Blow', 3, 'warden_lantern_warm_light', 'Every area skill of yours that hits also heals you {r*0.4}% of your max health.',
    ranks(3, (r) => ({ links: [{ id: 'ep_kindly_blow', each: 'add', match: { tags: ['area', 'hit'] },
      push: { type: 'heal', to: 'self', pctMaxHp: pct(0.004 * r), canCrit: false, noThreat: true } }] }))),
  node('lanternward', 2, 'lamp_oil', 'Lamp Oil', 3, 'warden_lantern_lantern_glow', 'Damage taken -{r*1}%.',
    ranks(3, (r) => ({ mods: [mod('damageTaken', { mul: pct(1 - 0.01 * r) })] }))),
  node('lanternward', 3, 'shared_light', 'Shared Light', 1, 'warden_lantern_hearthward', 'Each block also heals friends within 4 tiles for 1% of their max health.',
    [{ procs: [{ on: 'block', effects: [{ type: 'heal', to: 'allies_near', radius: 64, pctMaxHp: 0.01, canCrit: false, noThreat: true, ability: 'ep_shared_light' }] }] }]),
  node('lanternward', 4, 'lantern_oath', 'Lantern Oath', 1, 'warden_lantern_the_lantern_holds', 'Every area skill of yours that hits also heals friends within 4 tiles for 1% of their max health.',
    [{ links: [{ id: 'ep_lantern_oath', each: 'add', match: { tags: ['area', 'hit'] },
      push: { type: 'heal', to: 'allies_near', radius: 64, pctMaxHp: 0.01, canCrit: false, noThreat: true } }] }], { capstone: true }),
];

const P = (calling, slug) => `b2_warden_ep_${calling}_${slug}`;
const rep = (id, n) => Array.from({ length: n }, () => id);

/** The Epithets by class. `path`: the order the gold star (and the bots) spend in, 10 points from 41 to 50. */
export const CALLINGS = Object.freeze({
  warden: [
    { id: 'ashen', cls: 'warden', name: 'the Ashen', icon: 'icon_fire', line: 'Deepens the fire forge: fire hits and burns hit harder, and your blows turn to fire.',
      nodes: ASHEN, path: [...rep(P('ashen', 'kiln_heat'), 3), ...rep(P('ashen', 'ash_edge'), 3), P('ashen', 'ashfall'), P('ashen', 'forgeborn'), ...rep(P('ashen', 'cinder_skin'), 2)] },
    { id: 'lanternward', cls: 'warden', name: 'the Lanternward', icon: 'warden_lantern_hearthward', line: 'Borrows the Mender\'s light: blocks and area blows heal you, then your friends.',
      nodes: LANTERNWARD, path: [...rep(P('lanternward', 'lamplit_strike'), 3), ...rep(P('lanternward', 'kindly_blow'), 3), P('lanternward', 'shared_light'), P('lanternward', 'lantern_oath'), ...rep(P('lanternward', 'warm_shield'), 2)] },
  ],
});

/** Each Warden named build's suggested Epithet (the bots take it at 41 to 50; any build may take either). */
export const SUGGESTED_CALLINGS = Object.freeze({ forge_reaver: 'ashen', iron_marshal: 'ashen', shieldwheel: 'lanternward', spellbreaker: 'lanternward' });

/** The talents window's, the trainer's and the toasts' words (DRAFT, every one). */
export const CALLING_WORDS = Object.freeze({
  draft: true,
  tab: 'Epithet',
  title: 'Epithet',
  heroTitle: '{cls}, {name}',                        // "Warden, the Ashen"
  opensAt: 'Your Epithet opens at level {n}.',
  offer: 'At level {n} your trainer offers an Epithet.',
  choose: 'Choose an Epithet at your trainer.',
  chooseHere: 'Choose an Epithet',
  points: 'Epithet points: {spent} of {cap}',
  shared: 'From level 41 each point goes into your Epithet or your tracks.',
  firstFree: 'The first choice is free and gives you one free respec.',
  change: 'Change Epithet',
  changeCost: 'Change for {cost} gold. Its points come back.',
  changeFree: 'Change for free. Its points come back.',
  chosen: 'You are now {title}.',
  changed: 'You are now {title}. Your Epithet points are back.',
  trainerLine: 'You have stood long enough to earn a name. Choose one.',
  tracksTab: 'Tracks',
  chooseOpt: 'Choose an Epithet.',
  changeOpt: 'Change my Epithet.',
  chooseBtn: 'Choose',
  yours: 'Yours',
  notYours: 'Not chosen',
  freeNote: 'Your Epithet gave you one free respec.',
  learnFoot: 'Click to learn it (1 point).',
  learnFootTouch: 'Tap Learn to take it (1 point).',
  otherFoot: 'This is not your Epithet. Change it at your trainer.',
  tierSub: '{name}  Tier {n}',
  rangeNone: 'None',
  rangeHint: 'Choose one to try it. Its points come from the same pool as the tracks, at most one a level from 41.',
  capstone: 'Capstone',
  needs: 'Needs {n} points in this Epithet.',
  hostOff: 'This game\'s host has Epithets off. Yours waits for your own game.',
  fail: {
    off: 'Epithets are off in this game.',
    level: 'Your Epithet opens at level 40.',
    range: 'Talk to your trainer to choose an Epithet.',
    combat: 'Not while in combat.',
    gold: 'Not enough gold to change your Epithet.',
    same: 'That is already your Epithet.',
    unknown: 'You cannot take that Epithet.',
    calling: 'Choose an Epithet first.',
    epithet: 'No Epithet points left: you get one more each level from 41.',
  },
});

/** Content with Epithets on (main.js, ?calling=1). */
export function applyCalling(content) {
  const byClass = {}, nodes = {}, byId = {};
  for (const [cls, list] of Object.entries(CALLINGS)) {
    byClass[cls] = list.map((c) => c.id);
    for (const c of list) { byId[c.id] = { id: c.id, cls, name: c.name, path: [...c.path], nodes: c.nodes.map((n) => n.id) }; for (const n of c.nodes) nodes[n.id] = n; }
  }
  return { ...content, callings: { level: CALLING_LEVEL, pointsFrom: CALLING_POINTS_FROM, tierStep: 2, byClass, byId, nodes, suggested: { ...SUGGESTED_CALLINGS } } };
}

/** An Epithet's data by id (the UI's names, lines and nodes). */
export const callingById = (id) => Object.values(CALLINGS).flat().find((c) => c.id === id) || null;

/** The Epithet a node belongs to. */
export const callingOfNode = (id) => Object.values(CALLINGS).flat().find((c) => c.nodes.some((n) => n.id === id)) || null;

/** "Warden, the Ashen". */
export const callingTitle = (clsName, c) => CALLING_WORDS.heroTitle.replace('{cls}', clsName).replace('{name}', c ? c.name : '');

/** Every new player-facing string, for the done report and the DRAFT test. */
export function callingStrings() {
  const out = [];
  for (const [k, v] of Object.entries(CALLING_WORDS)) {
    if (k === 'draft') continue;
    if (typeof v === 'string') out.push([`calling.${k}`, v]);
    else for (const [k2, v2] of Object.entries(v)) out.push([`calling.${k}.${k2}`, v2]);
  }
  for (const list of Object.values(CALLINGS)) for (const c of list) {
    out.push([`calling.${c.id}.name`, c.name], [`calling.${c.id}.line`, c.line]);
    for (const n of c.nodes) out.push([`calling.${n.id}.name`, n.name], [`calling.${n.id}.text`, n.text]);
  }
  return out;
}
