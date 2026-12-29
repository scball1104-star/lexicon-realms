// Skill link slots, slice 1 (BACKLOG 199; D:/LQOnline/roadmap/done/skilllinks_report.md, Scott 12/28 "go with recs").
// Behind ?links=1 only: main.js imports this file lazily and calls applyLinkSlots(content), which returns a NEW content
// object with content.linkSlots (buildContent()'s own tables are never touched, the species pattern), so the flag off is
// today's game: the sim reads build.links only when content.linkSlots is there, and keeps a stored list as it is.
//
// The rules (report "How players get and slot links", recommended options): two slots, the first open at level 20 and
// the second at 40. Each holds one of the class's links (src/data/builds2_links.js, the 12 built 12/17: a link changes
// every skill of a kind, a conversion changes what named skills are). Slotted, swapped or emptied free, out of combat,
// at a lantern (command b2_link, src/sim/builds2.js setLink). Saved as `build.links` ([id | null, id | null], optional:
// a hero who never slots one has no field).
//
// EVERY player-facing string here is a DRAFT for Scott (LINK_WORDS); the links' own names and lines are the 12/17 data.
import { LINK_ABILITIES } from './builds2_links.js';

export const LINK_SLOT_LEVELS = Object.freeze([20, 40]);
const CLASSES = ['warden', 'mender', 'scribe', 'wayfinder', 'inkblade'];

/** The class's links in data order. */
export const linksOfClass = (cls) => Object.values(LINK_ABILITIES).filter((a) => a.cls === cls).map((a) => a.id);

/**
 * Each named build's suggested link (report "Balance": the gate runs every build with it, from level 20; a suggested link
 * moves a build at most 10%). Chosen from the paired-seed slot sweep at 20, 30, 40 and 50
 * (D:/LQOnline/roadmap/notes/progression/sweep.mjs): a link that suits the build and keeps its one-foe time within 10% at
 * every level, and that works with at least one of the build's own skills (notes/progression/works.mjs; a conversion
 * counts). Quickened Verse is 16 to 23% faster for Tidehammer and Lamplighter, so neither suggests it. Banked Coals and
 * Long Burn need fire, so the Iron Marshal suggests Forge Temper (1 to 6% slower, it opens the fire links at 40); the
 * Shieldwheel and the Spellbreaker suggest none (Forge Temper put the Shieldwheel at 14.0 to 14.7 s at 20 to 23, over
 * the 14 s band, and the Spellbreaker 10.4% slower at 50; the other two change none of their skills), and the Falconer
 * none (neither Wayfinder link changes a Falconer's skills: its damage is the falcon's). The Ellipsis Duelist suggests
 * Blotting, not Heavy Hand: Heavy Hand made it 1% faster at 35, which put the Scribes' slowest / fastest at 1.25x (the
 * gate, 12/29). null: no link. The bots
 * slot it in the first slot at 20 (qa/sim/builds2.mjs --links).
 */
export const SUGGESTED_LINKS = Object.freeze({
  // Mender
  tidehammer: 'mender_link_searing_word', lamplighter: 'mender_link_searing_word', battle_mender: 'mender_link_searing_word',
  // Warden
  shieldwheel: null, forge_reaver: 'warden_link_long_burn', spellbreaker: null, iron_marshal: 'warden_link_forge_temper',
  // Scribe
  ellipsis_duelist: 'scribe_link_blotting', author_of_beasts: 'scribe_link_long_ink', wordstorm: 'scribe_link_blotting',
  // Wayfinder
  falconer: null, stormcaller: 'wayfinder_link_thornbite', grapple_skirmisher: 'wayfinder_link_wide_spread',
  // Inkblade
  night_letter: 'inkblade_link_open_wounds', fan_dancer: 'inkblade_link_open_wounds', venom_knife: 'inkblade_link_open_wounds',
});

/** The talents window's and the range's words (DRAFT, every one). */
export const LINK_WORDS = Object.freeze({
  draft: true,
  tab: 'Links',
  picksTab: 'Skill picks',
  title: 'Skill links',
  slot: 'Link',
  worksWith: 'Works with:',
  changedBy: 'Changed by:',
  swapRule: 'Swap at a lantern, out of combat.',
  empty: 'Empty',
  opensAt: 'Opens at level {n}',
  slotIt: 'Slot',
  remove: 'Remove',
  inSlot: 'In your level {n} slot.',
  pickOne: 'Choose a link for this slot.',
  clickSlot: 'Click to slot it.',
  clickRemove: 'Click to take it out.',
  tapSlot: 'Tap Slot to put it in.',
  tapRemove: 'Tap Remove to take it out.',
  hostOff: 'This game\'s host has skill links off. Yours wait for your own game.',
  slotted: '{name} is in your level {n} slot.',
  emptied: 'Link slot emptied.',
  stripHint: 'One link per slot. A link changes every skill of a kind.',
  fail: Object.freeze({
    off: 'Skill links are off in this game.', level: 'That link slot opens later.', lantern: 'Stand by a lantern to change links.',
    combat: 'Not while in combat.', unknown: 'You cannot use that link.', same: 'That link is already there.',
  }),
});
/** "Range only for now." ends each 12/17 link line (the range-only stage); the slots drop it where they show the line. */
export const linkLine = (text) => String(text || '').replace(/\s*Range only for now\.\s*$/, '');

export function applyLinkSlots(content) {
  return { ...content, linkSlots: { levels: [...LINK_SLOT_LEVELS], byClass: Object.fromEntries(CLASSES.map((c) => [c, linksOfClass(c)])), suggested: { ...SUGGESTED_LINKS } } };
}

/** Every new player-facing string, for the done report and the DRAFT test. */
export function linkStrings() {
  const out = [];
  for (const [k, v] of Object.entries(LINK_WORDS)) {
    if (k === 'draft') continue;
    if (typeof v === 'string') out.push([`links.${k}`, v]);
    else for (const [k2, v2] of Object.entries(v)) out.push([`links.${k}.${k2}`, v2]);
  }
  return out;
}
