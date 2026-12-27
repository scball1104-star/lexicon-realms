// Species, slice 1 (BACKLOG 249; design D:/LQOnline/roadmap/notes/species/SPECIES_DESIGN.md sections 1 to 4). Behind
// ?species=1 only: main.js imports this file lazily and calls applySpecies(content), which returns a NEW content object
// with content.species (buildContent()'s own tables are never touched, the Under the Water pattern), so the flag off is
// today's game byte for byte (qa/world/underwater_flag_off.test.mjs's golden digest).
//
// EVERY player-facing string here is a DRAFT for Scott (names, pitches, trait names and lines, the picker's words): they
// all live in this one file, each entry marked `draft: true`, so a sign-off is one edit here.
//
// Traits are plain stats.mod entries (src/sim/stats.js): the six combat ones use keys the sim already reads; the four
// utility ones use four new keys, each read in exactly one place (src/sim/species.js speciesMod):
//   stoneCooldown (mul)  src/sim/travel.js useStone        the Lantern Stone's cooldown
//   gatherTime (mul)     src/sim/professions.js gather/skin mining, herbs, skinning cast time
//   craftExtra (add)     src/sim/professions.js finishCraft a stackable consumable comes out one extra (never gear)
//   wdoorFirst (add)     src/sim/worddoor.js lit            the slab lights its first letter that many wrong words sooner
// Looks (3D, first pass, code-built on the repo's own CC0 body): src/render3d/species_kit.js reads `look`.

export const SPECIES_IDS = ['hearthkin', 'inkborn', 'pageling', 'lampwing', 'wickfolk'];
export const DEFAULT_SPECIES = 'hearthkin';

/** The picker's own words (DRAFT). */
export const SPECIES_UI = Object.freeze({
  draft: true,
  tab: 'People',
  title: 'Who are you?',
  keep: 'Keep as I am',
  choose: 'Choose',
  utility: 'Utility',
  combat: 'Combat',
  note: 'Draft names and traits.',
  paused: 'Paused while we balance it.',
  card: 'Pick your people once. Keep as I am stays Hearthkin, the look you have today.',
  set: (name) => `You are one of the ${name}.`,
});

const mod = (stat, o) => ({ stat, ...o });

/** The five peoples. Text: DRAFT. traits[].mods: stats.mod entries. look: the 3D first pass (species_kit.js). */
export const SPECIES = Object.freeze({
  hearthkin: {
    id: 'hearthkin', draft: true, name: 'Hearthkin', one: 'Hearthkin',
    pitch: 'The people of the lantern towns. Stubborn, and always find their way home.',
    traits: [
      { kind: 'utility', name: 'Home Fires', line: 'Your Lantern Stone is ready again in 20 minutes, not 30.', mods: [mod('stoneCooldown', { mul: 2 / 3 })] },
      { kind: 'combat', name: 'Hold the Line', line: 'Below 35% health you take 4% less damage.', mods: [mod('damageTaken', { mul: 0.96, when: { selfHpBelow: 0.35 } })] },
    ],
    look: null,                       // today's heroes, unchanged
  },
  inkborn: {
    id: 'inkborn', draft: true, name: 'Inkborn', one: 'Inkborn',
    pitch: 'Poured, not born. They came out of the old inkwells and remember every word they touched.',
    traits: [
      { kind: 'utility', name: 'Well-Read', line: 'At a word door, the slab lights its first letter one wrong word sooner.', mods: [mod('wdoorFirst', { add: 1 })] },
      { kind: 'combat', name: 'Ink in the Veins', line: 'You shrug off 8% more ink and shadow damage on average.', mods: [mod('resist', { add: 0.08, school: 'ink' }), mod('resist', { add: 0.08, school: 'shadow' })] },
    ],
    look: { skin: '#262b4d', ink: '#15131c', sheen: '#35577f', eye: '#c89a2c', eyes: 5, scale: 0.95, build: 3, hair: 'ink_crown', parts: ['ink_crown', 'ink_ring'], tint2d: '#35577f' },
  },
  pageling: {
    id: 'pageling', draft: true, name: 'Pagelings', one: 'Pageling',
    pitch: 'Folded from the margins of old books. Light, quick, and hard to pin down.',
    traits: [
      { kind: 'utility', name: 'Quick Fingers', line: 'Mining, herb gathering and skinning take 20% less time.', mods: [mod('gatherTime', { mul: 0.8 })] },
      { kind: 'combat', name: 'Edge-On', paused: '12/27 balance: W19 Stormcaller deaths +29% after one shrink (0.02 to 0.01)', line: '+1% chance to dodge attacks from the front.', mods: [mod('dodge', { add: 0.01 })] },
    ],
    look: { skin: '#e8e4da', lines: '#2a4f9a', ribbon: '#a8401e', scale: 1.03, build: 0, hair: 'paper_crest', parts: ['paper_crest', 'ribbon'], tint2d: '#e8e4da' },
  },
  lampwing: {
    id: 'lampwing', draft: true, name: 'Lampwings', one: 'Lampwing',
    pitch: 'Moth-folk who follow the lamps. Soft-footed, fast on the road, first into a fight.',
    traits: [
      { kind: 'utility', name: 'Lamp-Led', paused: '12/27 balance: 12-seed deaths +33% and W19 Stormcaller +57% after one shrink (0.05 to 0.025)', line: 'Out of combat you move 2.5% faster, on foot and mounted.', mods: [mod('speed', { add: 0.025, when: { outOfCombat: true } })] },
      { kind: 'combat', name: 'Flutter In', paused: '12/27 balance: builds2 gate still FAIL (Mender Tidehammer L5 8.8 s) after one shrink (1.05 to 1.025)', line: 'The first 4 seconds of a fight, you deal 2.5% more damage.', mods: [mod('damageDone', { mul: 1.025, when: { combatUnder: 4 } })] },
    ],
    look: { skin: '#a7957a', fur: '#c9b48c', dust: '#6a4a2a', spot: '#c89a2c', scale: 1, build: 0, hair: 'antennae', parts: ['antennae', 'fur_collar', 'wings'], tint2d: '#c9b48c' },
  },
  wickfolk: {
    id: 'wickfolk', draft: true, name: 'Wickfolk', one: 'Wickfolk',
    pitch: 'Candle-folk. Broad and warm, and their flame comes back however often it gutters.',
    traits: [
      { kind: 'utility', name: 'Steady Hands', line: 'Food, potions and bandages you make come out one extra 10% of the time (never gear).', mods: [mod('craftExtra', { add: 0.1 })] },
      { kind: 'combat', name: 'Slow Burn', paused: '12/27 balance: 0.002 cut Tarn deaths 52% (two-sided bar); after one shrink to 0.0005, 12-seed deaths +16% and W19 Stormcaller +57%', line: 'In combat you heal 0.05% of your health every second.', mods: [mod('hpRegenPct', { add: 0.0005 })] },
    ],
    look: { skin: '#ecc7a8', flame: '#f2c060', scale: 1, build: 2, hair: 'wick', parts: ['wick', 'wax_drips'], tint2d: '#ecc7a8' },
  },
});

/** A stored species id, kept as it is (an unknown, newer id is never lost on an older build); null when not an id. */
export function cleanSpecies(raw) { return typeof raw === 'string' && /^[a-z][a-z0-9_]{0,23}$/.test(raw) ? raw : null; }
/** The people a stored id plays and draws as: an unknown or missing id is Hearthkin. */
export function speciesOf(id) { return typeof id === 'string' && Object.hasOwn(SPECIES, id) ? SPECIES[id] : SPECIES[DEFAULT_SPECIES]; }   // own keys only

/** ?species=1: a new content object with the species table (the sim reads content.species). Never edits `content`. */
export function applySpecies(content) {
  return { ...content, species: { ids: [...SPECIES_IDS], def: DEFAULT_SPECIES, list: Object.fromEntries(SPECIES_IDS.map((id) => [id, { id, traits: SPECIES[id].traits.filter((t) => !t.paused).map((t) => ({ kind: t.kind, mods: t.mods.map((m) => ({ ...m })) })) }])) } };
}

/** Every player-facing string, for the done report and the DRAFT test (qa/tests/species_data.test.mjs). */
export function speciesStrings() {
  const out = [];
  for (const id of SPECIES_IDS) {
    const s = SPECIES[id];
    out.push([`${id}.name`, s.name], [`${id}.one`, s.one], [`${id}.pitch`, s.pitch]);
    for (const t of s.traits) out.push([`${id}.${t.kind}.name`, t.name], [`${id}.${t.kind}.line`, t.line]);
  }
  for (const k of ['tab', 'title', 'keep', 'choose', 'utility', 'combat', 'note', 'paused', 'card']) out.push([`ui.${k}`, SPECIES_UI[k]]);
  out.push(['ui.set', SPECIES_UI.set('<people>')]);
  return out;
}
