// Species slice 1 (BACKLOG 249): the data file. Every player-facing string lives in src/data/species.js and is a DRAFT
// for Scott (each entry carries draft: true until he signs off); applySpecies never edits the content it is given.
import { assert, eq } from './_helpers.mjs';
import { SPECIES, SPECIES_IDS, SPECIES_UI, DEFAULT_SPECIES, applySpecies, speciesStrings, speciesOf, cleanSpecies } from '../../src/data/species.js';

export const tests = [
  {
    name: 'species data: five peoples, Hearthkin first and the default with no look of its own; every entry and the picker words are DRAFT',
    fn() {
      eq(SPECIES_IDS.join(), 'hearthkin,inkborn,pageling,lampwing,wickfolk');
      eq(DEFAULT_SPECIES, 'hearthkin');
      eq(SPECIES.hearthkin.look, null, 'Hearthkin: today\'s heroes, unchanged');
      for (const id of SPECIES_IDS) {
        const s = SPECIES[id];
        eq(s.id, id); eq(s.draft, true, `${id} is a DRAFT`);
        assert(s.look === null || (s.look.parts.length >= 2 && /^#[0-9a-f]{6}$/.test(s.look.skin)), `${id} look`);
      }
      eq(SPECIES_UI.draft, true, 'the picker words are a DRAFT');
    },
  },
  {
    name: 'species data: every string is in one list, non-empty, plain (no em dashes), and short enough for the panel',
    fn() {
      const all = speciesStrings();
      assert(all.length >= 5 * 7 + 8, `all strings listed (${all.length})`);
      for (const [k, v] of all) {
        assert(typeof v === 'string' && v.trim().length > 0, `${k} has text`);
        assert(!v.includes(String.fromCharCode(0x2014)) && !v.includes(String.fromCharCode(0x2013)), `${k}: no em or en dash`);
        assert(v.length <= 110, `${k} fits (${v.length})`);
      }
    },
  },
  {
    name: 'species data: applySpecies returns a new object and never edits the one it is given; ids are cleaned, unknown plays as Hearthkin',
    fn() {
      const c = { zones: {}, items: { a: 1 } };
      const before = JSON.stringify(c);
      const on = applySpecies(c);
      eq(JSON.stringify(c), before, 'input untouched');
      assert(on !== c && on.items === c.items, 'a new object over the same tables');
      eq(on.species.ids.join(), SPECIES_IDS.join()); eq(on.species.def, 'hearthkin');
      on.species.list.inkborn.traits[1].mods[0].add = 99;
      eq(SPECIES.inkborn.traits[1].mods[0].add, 0.08, 'the table is copied, not shared');
      eq(cleanSpecies('inkborn'), 'inkborn'); eq(cleanSpecies('new_people2'), 'new_people2');
      eq(cleanSpecies('Ink'), null); eq(cleanSpecies(3), null); eq(cleanSpecies(''), null);
      eq(speciesOf('nope').id, 'hearthkin'); eq(speciesOf(undefined).id, 'hearthkin');
    },
  },
];
