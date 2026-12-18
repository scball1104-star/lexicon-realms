// Skill links, first piece (BACKLOG 199, docs/design/SKILL_LINKS.md). Plain data, joined into the Builds 2 ability table
// by src/data/builds2.js. The rules engine is src/sim/links.js; src/sim/data.js applies it.
//
// TONIGHT'S STATE (2026-12-17): range only. Each link is a passive (`passive: { links }`, the shape the level 25 to 45
// passive picks already use), but no skill pick, signature or trainer offers one, so no hero in the game can have one and
// no named build's numbers move. The training range lists every passive of the class, so a player can turn a link on
// there and see which skills it changes. How links are earned in the game (a Link slot at 20 and 40) is the next piece,
// after the bots measure them (SKILL_LINKS.md "Build order").
//
// Two kinds:
//   conversion  changes what named skills ARE (a talent-style `modAbility`: their hit becomes fire). Kept as a passive so
//               it can pair with links in the range. The game already has two: Pure Light (Mender) and Storm Arrows
//               (Wayfinder); links read both.
//   link        changes every skill that IS something (`links`, src/sim/links.js), so it works with conversions.
// Every number here is a DRAFT for the range, not gated by qa/sim/builds2.mjs: links are off the bots' paths.
import { lv, abl, dmgUp } from './builds2_kit.js';

export const LINK_LEVEL = 20;

const LINK = (id, name, icon, cls, kind, passive, text, pairs = []) => ({
  id, name, icon, cls, learnLevel: LINK_LEVEL, school: 'physical', cost: null, castTime: 0, cooldown: 0, gcd: false, range: null, target: 'none',
  threatMult: 0, effects: [], linkKind: kind, passive, text, pairs,   // pairs: what the tooltip suggests when it works with nothing yet
});

// ------------------------------------------------------------------------------------------------ Warden
// Forge Temper turns four steel blows to fire; Banked Coals adds a burn to fire hits; Long Burn makes fire burns last.
// Alone, Banked Coals and Long Burn barely touch a Warden (Slag Brand and the Embers fork are his only fire). With Forge
// Temper they reach his main blows: the "does it work with my skill" answer changes, and the range shows it.
const FORGE = ['warden_strike', 'warden_sweeping_blow', 'warden_anvil_drop', 'warden_gatewheel'];
const WARDEN_LINKS = {
  warden_link_forge_temper: LINK('warden_link_forge_temper', 'Forge Temper', 'icon_fire', 'warden', 'conversion', {
    modAbility: FORGE.map((id) => abl(id, 'effects.#hit.school', { set: 'fire' })),
    mods: [dmgUp(-0.1, { ability: FORGE })],
  }, 'Conversion. Strike, Sweeping Blow, Anvil Drop and Gatewheel hit with fire, not steel: past armor, but some foes resist fire. Those hits deal 10% less. Range only for now.'),
  warden_link_banked_coals: LINK('warden_link_banked_coals', 'Banked Coals', 'icon_burn', 'warden', 'link', {
    links: [{ id: 'banked_coals', each: 'add', school: 'fire', match: { tags: ['hit', 'school:fire'] },
      push: { type: 'aura', aura: { id: 'link_banked_coals', name: 'Coals', icon: 'icon_burn', kind: 'debuff', dispel: 'magic', duration: 4, period: 1, unique: 'per_caster',
        tick: [{ type: 'damage', amount: lv(1, 0.3), school: 'fire', canCrit: false }] } } }],
  }, 'Link. Every skill of yours that hits with fire also leaves coals: 1 + 0.3 x your level fire a second for 4 s. Works with any fire hit, so a conversion to fire brings it to more skills. Range only for now.', ['warden_link_forge_temper']),
  warden_link_long_burn: LINK('warden_link_long_burn', 'Long Burn', 'icon_fire', 'warden', 'link', {
    links: [{ id: 'long_burn', each: 'dot', school: 'fire', path: 'aura.duration', mul: 1.5, match: { tags: ['dot', 'school:fire'] } }],
  }, 'Link. Your fire damage over time lasts 50% longer: Slag, Embers, and Coals from Banked Coals. Range only for now.', ['warden_slag_brand', 'warden_link_banked_coals']),
};

// ------------------------------------------------------------------------------------------------ Mender
const MENDER_LINKS = {
  mender_link_quickened_verse: LINK('mender_link_quickened_verse', 'Quickened Verse', 'icon_haste', 'mender', 'link', {
    links: [{ id: 'quickened_verse', each: 'ability', path: 'castTime', add: -0.3, floor: 0.5, match: { tags: ['cast'] } }],
  }, 'Link. Every skill of yours with a cast is 0.3 s faster (never under 0.5 s): Kindle, Mend, Chorus, Sunlance and the rest. Range only for now.'),
  mender_link_echoing_bell: LINK('mender_link_echoing_bell', 'Echoing Bell', 'icon_lantern', 'mender', 'link', {
    links: [{ id: 'echoing_bell', each: 'ability', path: 'area.maxTargets', add: 2, match: { tags: ['area', 'heal'] } }],
  }, 'Link. Every area skill of yours that heals reaches 2 more friends. Range only for now.'),
  mender_link_searing_word: LINK('mender_link_searing_word', 'Searing Word', 'icon_burn', 'mender', 'link', {
    links: [{ id: 'searing_word', each: 'tick', school: 'light', path: 'mult', mul: 1.2, match: { tags: ['dot', 'school:light'] } }],
  }, 'Link. Your light damage over time ticks 20% harder (Brand). Range only for now.'),
};

// ------------------------------------------------------------------------------------------------ Scribe
// Blotting gives area hits a slow, which makes them control skills; Heavy Hand then hits harder with control skills. The
// two passes in src/sim/links.js make that chain work (Exclamation: no slow, then a slow, then +10%).
const SCRIBE_LINKS = {
  scribe_link_blotting: LINK('scribe_link_blotting', 'Blotting', 'inkbolt', 'scribe', 'link', {
    links: [{ id: 'blotting', each: 'add', match: { tags: ['area', 'hit'] },
      push: { type: 'aura', aura: { id: 'link_blotted', name: 'Blotted', icon: 'icon_haste', kind: 'debuff', duration: 2, flags: ['slow'], mods: [{ stat: 'slow', add: 0.2 }] } } }],
  }, 'Link. Every area skill of yours that hits also blots the foes: 20% slower for 2 s. That makes them control skills. Range only for now.'),
  scribe_link_heavy_hand: LINK('scribe_link_heavy_hand', 'Heavy Hand', 'inkbolt', 'scribe', 'link', {
    links: [{ id: 'heavy_hand', each: 'hit', path: 'mult', mul: 1.1, match: { tags: ['hit', 'control'] } }],
  }, 'Link. Every skill of yours that slows, roots or stops a foe hits 10% harder (Scrawl, Full Stop, and more with Blotting). Range only for now.'),
  scribe_link_long_ink: LINK('scribe_link_long_ink', 'Long Ink', 'inkbolt', 'scribe', 'link', {
    links: [{ id: 'long_ink', each: 'dot', school: 'ink', path: 'aura.duration', add: 2, match: { tags: ['dot', 'school:ink'] } }],
  }, 'Link. Your ink damage over time lasts 2 s longer (Underline, Bracket). Range only for now.'),
};

// ------------------------------------------------------------------------------------------------ Wayfinder
// Thornbite works with nature hits. A Wayfinder's shots are steel, so alone it reaches nothing; with the Storm Arrows
// fork (a conversion the game already has) every shot is nature and Thornbite reaches them all.
const WAYFINDER_LINKS = {
  wayfinder_link_thornbite: LINK('wayfinder_link_thornbite', 'Thornbite', 'icon_poison', 'wayfinder', 'link', {
    links: [{ id: 'thornbite', each: 'add', school: 'nature', match: { tags: ['hit', 'school:nature'] },
      push: { type: 'aura', aura: { id: 'link_thornbite', name: 'Thorns', icon: 'icon_poison', kind: 'debuff', dispel: 'poison', duration: 4, period: 1, unique: 'per_caster',
        tick: [{ type: 'damage', amount: lv(1, 0.25), school: 'nature', canCrit: false }] } } }],
  }, 'Link. Every skill of yours that hits with nature also leaves thorns: 1 + 0.25 x your level nature a second for 4 s. With Storm Arrows every shot is nature. Range only for now.', ['b2_wayfinder_close_storm_arrows']),
  wayfinder_link_wide_spread: LINK('wayfinder_link_wide_spread', 'Wide Spread', 'icon16_bow', 'wayfinder', 'link', {
    links: [{ id: 'wide_spread', each: 'ability', path: 'area.radius', add: 16, match: { tags: ['area', 'hit'] } }],
  }, 'Link. Every area skill of yours that hits reaches 1 tile wider (Volley, Scatter Shot). Range only for now.'),
};

// ------------------------------------------------------------------------------------------------ Inkblade
const INKBLADE_LINKS = {
  inkblade_link_open_wounds: LINK('inkblade_link_open_wounds', 'Open Wounds', 'icon_poison', 'inkblade', 'link', {
    links: [{ id: 'open_wounds', each: 'tick', path: 'mult', mul: 1.15, match: { tags: ['dot'] } }],
  }, 'Link. All your damage over time ticks 15% harder, bleed or poison (Bleed Line, Quiet Wire, Envenom). Range only for now.'),
  inkblade_link_short_shadow: LINK('inkblade_link_short_shadow', 'Short Shadow', 'icon_haste', 'inkblade', 'link', {
    links: [{ id: 'short_shadow', each: 'ability', path: 'cooldown', add: -1.5, floor: 1, match: { tags: ['move'] } }],
  }, 'Link. Every skill of yours that moves you is ready 1.5 s sooner (Inkstep). Range only for now.'),
};

export const LINK_ABILITIES = { ...WARDEN_LINKS, ...MENDER_LINKS, ...SCRIBE_LINKS, ...WAYFINDER_LINKS, ...INKBLADE_LINKS };
