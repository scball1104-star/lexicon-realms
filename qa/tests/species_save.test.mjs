// Species slice 1 (BACKLOG 249): the species is an optional field, on the stored hero (next to `app`) AND in its `state`
// (the sim's saveFields), so cloud sync sees it (accounts fpOf hashes state). Hero codes, account blobs and co-op carry the
// whole stored hero, so it rides along with no format change (SAVE_VERSION stays 2); a hero or code without it loads as
// today. The rollback check (a7c3ce6's own save.js and sim reading a save with the field) is in done/species1.md.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { encodeHero, decodeHero } from '../../src/ui/backup.js';
import { createCharStore, migrate, CHAR_KEY, SAVE_VERSION } from '../../src/ui/save.js';
import { fpOf, heroBlob, readBlob } from '../../src/net/accounts.js';
import { createWorld } from '../../src/sim/index.js';
import { buildContent } from '../../src/data/maps/index.js';
import { applySpecies, speciesOf } from '../../src/data/species.js';
import { speciesEntry, speciesTraitMods } from '../../src/sim/species.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = (p) => fs.readFileSync(path.join(here, '..', '..', p), 'utf8');
function fakeStorage(init = {}) { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m }; }
const J = (v) => JSON.stringify(v);
let C = null, CS = null;
const content = () => C || (C = buildContent());
const spContent = () => CS || (CS = applySpecies(content()));

/** A played hero as the game stores it: the record plus state from a real world (saveFields carries the species). */
function playedHero(species, cont = spContent()) {
  const w = createWorld({ seed: 2, content: cont });
  const id = w.addPlayer({ name: 'Wren', cls: 'mender', level: 7, ...(species ? { species } : {}) });
  const state = { v: 2, level: 7, xp: 10, gold: 3, zone: 'world', tx: 240, ty: 140, ...w.saveFields(id) };
  return { id: 1, name: 'Wren', cls: 'mender', look: 1, level: 7, xp: 10, zone: null, x: null, y: null, createdSeq: 1, lastPlayedSeq: 1, ...(species ? { species } : {}), state };
}

export const tests = [
  {
    name: 'species save: a new hero made with ?species=1 keeps its species; none stays none; junk is dropped; the save version is unchanged',
    fn() {
      const store = createCharStore(fakeStorage());
      const a = store.add({ name: 'Inka', cls: 'scribe', look: 0, species: 'inkborn' });
      assert(a.ok, a.reason); eq(a.char.species, 'inkborn');
      const b = store.add({ name: 'Plain', cls: 'scribe', look: 0 });
      assert(!('species' in b.char), 'none: no field');
      const c = store.add({ name: 'Junk', cls: 'scribe', look: 0, species: { x: 1 } });
      assert(!('species' in c.char), 'junk: no field');
      eq(SAVE_VERSION, 2);
    },
  },
  {
    name: 'species save: a v2 list with the field loads exactly as stored (state too); one without loads as today',
    fn() {
      const raw = { v: 2, nextId: 3, seq: 2, chars: [playedHero('lampwing'), { ...playedHero(null), id: 2, name: 'Old' }] };
      const r = migrate(J(raw));
      assert(!r.bad, 'loads');
      eq(r.data.chars[0].species, 'lampwing'); eq(r.data.chars[0].state.species, 'lampwing', 'in state');
      assert(!('species' in r.data.chars[1]) && !('species' in r.data.chars[1].state), 'the old hero has none');
      eq(J(r.data), J(raw), 'byte for byte as stored');
      const store = createCharStore(fakeStorage({ [CHAR_KEY]: J(raw) }));
      eq(store.get(1).species, 'lampwing');
    },
  },
  {
    name: 'species save: the sim restores the species from state, with the flag on and off (a flag-off game keeps it, plays none)',
    fn() {
      const h = playedHero('pageling');
      for (const cont of [spContent(), content()]) {
        const w = createWorld({ seed: 3, content: cont });
        const id = w.addPlayer({ name: h.name, cls: h.cls, level: h.state.level, species: h.state.species || h.species });
        eq(w.get(id).species, 'pageling');
        eq(w.saveFields(id).species, 'pageling', 'written back');
        eq(w.internals.data.talentInfo(w.get(id)).mods.some((m) => m.src === 'species'), cont === spContent(), 'traits only with the flag on');
      }
    },
  },
  {
    name: 'species save: hero codes round-trip the species (record and state) with and without the field, packed and plain',
    async fn() {
      for (const zip of [false, true]) {
        const withSp = await decodeHero(await encodeHero(playedHero('wickfolk'), { zip }));
        assert(withSp.ok, withSp.reason);
        eq(withSp.char.species, 'wickfolk'); eq(withSp.char.state.species, 'wickfolk');
        const without = await decodeHero(await encodeHero(playedHero(null), { zip }));
        assert(without.ok, without.reason);
        assert(!('species' in without.char) && !('species' in without.char.state), 'none stays none');
      }
      const odd = await decodeHero(await encodeHero({ ...playedHero(null), species: 'newfolk9', state: { ...playedHero(null).state, species: 'newfolk9' } }, { zip: false }));
      eq(odd.char.species, 'newfolk9', 'an id this build does not know is kept as it is');
    },
  },
  {
    name: 'species save: account blobs carry it, and the cloud fingerprint changes when the species does (it is in state)',
    fn() {
      const a = playedHero('inkborn'), b = playedHero('lampwing'), n = playedHero(null);
      const back = readBlob(heroBlob(a, 5));
      eq(back.char.species, 'inkborn'); eq(back.char.state.species, 'inkborn'); eq(back.sv, 2);
      assert(fpOf(a) !== fpOf(b), 'a different species is a different fingerprint');
      assert(fpOf(a) !== fpOf(n), 'a species set by the one-time card changes the fingerprint');
      eq(fpOf(n), fpOf(playedHero(null, content())), 'no species: the flag does not change the fingerprint');
    },
  },
  {
    name: 'species wiring: main.js specFor and the co-op hero blob and guest spec carry species; the store takes it at New Character',
    fn() {
      const main = src('src/main.js'), coop = src('src/net/coop.js'), ui = src('src/ui/ui.js');
      assert(/\.\.\.\(c\.species \? \{ species: c\.species \} : \{\}\)/.test(main), 'a new hero spec carries c.species');
      assert(/species: s\.species \|\| c\.species/.test(main), 'a restored hero spec carries the state species');
      assert(/heroBlob = \(c\) => \(\{[^\n]*species: c\.species/.test(coop), 'co-op hero blob');
      assert(/typeof hero\.species === 'string' \? \{ species: hero\.species \}/.test(coop), 'co-op guest spec');
      assert(/species: st\.species \|\| hooks\.species\.DEFAULT_SPECIES/.test(ui), 'New Character stores the pick (Hearthkin by default)');
    },
  },
  {
    name: 'species ids that are not peoples (constructor, toString, __proto__, a newer id) from a save, a hero code and a co-op friend play as Hearthkin, flag on, and never crash',
    async fn() {
      const odd = ['constructor', 'toString', 'hasownproperty', 'valueOf', '__proto__', 'newfolk9'];
      const hk = speciesTraitMods(spContent(), { kind: 'player', species: 'hearthkin' }).map((m) => m.stat).join(',');
      for (const id of odd) {
        eq(speciesOf(id).name, 'Hearthkin', `${id}: drawn as Hearthkin`);
        eq(speciesEntry(spContent(), { kind: 'player', species: id }).id, 'hearthkin', `${id}: plays as Hearthkin`);
        // a save: the stored hero (record and state) restored by the sim
        const h = { ...playedHero(null), species: id, state: { ...playedHero(null).state, species: id } };
        const r = migrate(J({ v: 2, nextId: 2, seq: 1, chars: [h] }));
        assert(!r.bad, `${id}: the list loads`);
        // a hero code
        const back = await decodeHero(await encodeHero(h, { zip: false }));
        assert(back && back.ok !== false, `${id}: the code decodes`);
        // the sim, as main.js specFor (restored) and coop.js spawnGuest (a friend's hero) hand it over
        for (const sp of [r.data.chars[0].species, (back.char || back.hero || back).species, h.species]) {
          const w = createWorld({ seed: 4, content: spContent() });
          const pid = w.addPlayer({ name: 'Odd', cls: 'warden', level: 9, ...(sp !== undefined ? { species: sp } : {}) });
          for (let i = 0; i < 40; i++) w.step();
          const e = w.get(pid);
          eq(w.internals.data.talentInfo(e).mods.filter((m) => m.src === 'species').map((m) => m.stat).join(','), hk, `${id}: Hearthkin's traits`);
          assert(w.snapshot().entities.some((x) => x.id === pid), `${id}: in the snapshot`);
          w.enqueue(pid, { t: 'set_species', species: id });
          for (let i = 0; i < 2; i++) w.step();
        }
      }
    },
  },
];
