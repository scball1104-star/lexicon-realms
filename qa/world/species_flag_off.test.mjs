// Species slice 1 (BACKLOG 249): with the flag off (no ?species=1) the game is today's game.
//   1. buildContent() has no species table, and the species data is imported lazily from main.js only for the sim's content.
//   2. A flag-off world with a seeded command log hashes to the golden taken from live main a7c3ce6 before any species code
//      (qa/world/species_digest.mjs, a fresh process). A hero that carries a stored species changes nothing else.
//   3. Flag off, a stored species is kept (the save writes it back) but plays no trait and is not drawn (no snapshot field).
// The underwater golden digest (underwater_flag_off.test.mjs) pins buildContent() bytes and must not move either.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { assert, eq } from '../tests/_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createWorld } from '../../src/sim/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..', '..');
const GOLDEN_A7C3CE6 = 'ac57ab9d86bd0bf4';   // node qa/world/species_digest.mjs --print on a `git archive a7c3ce6` copy, 2026-12-26
let fresh = null;
const digests = () => (fresh || (fresh = JSON.parse(execFileSync(process.execPath, [path.join(here, 'species_digest.mjs'), '--print'], { cwd: ROOT, timeout: 120000 }).toString())));

export const tests = [
  { name: 'species flag off: buildContent() has no species table; main.js reads ?species=1 and imports the data lazily', fn() {
    const C = buildContent();
    assert(!('species' in C), 'no content.species with the flag off');
    const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
    const main = read('src/main.js');
    assert(/q\.get\('species'\)\s*===\s*'1'/.test(main), 'main.js reads ?species=1');
    assert(/await import\('\.\/data\/species\.js'\)/.test(main), 'main.js imports the species data lazily');
    for (const f of ['src/main.js', 'src/data/maps/index.js', 'src/sim/world.js', 'src/sim/data.js']) {
      const statics = [...read(f).matchAll(/^\s*import\s[^;]*?from\s+['"]([^'"]+)['"]/gm)].map((x) => x[1]);
      eq(statics.filter((s) => /data\/species/.test(s)).length, 0, `${f} imports the species data statically`);
    }
  } },
  { name: 'species flag off: a seeded command log hashes to the a7c3ce6 golden; a stored species changes nothing else', fn() {
    const d = digests();
    eq(d.plain, GOLDEN_A7C3CE6, 'flag-off state hash (no species)');
    eq(d.stored, GOLDEN_A7C3CE6, 'flag-off state hash with a stored species (field deleted before hashing)');
  } },
  { name: 'species flag off: a stored species is kept through the save, plays no trait and is not in the snapshot', fn() {
    const w = createWorld({ seed: 5, content: buildContent() });
    const id = w.addPlayer({ name: 'Ink', cls: 'scribe', level: 10, species: 'inkborn' });
    const e = w.get(id);
    eq(e.species, 'inkborn', 'kept on the hero');
    eq(w.saveFields(id).species, 'inkborn', 'written back to the save');
    eq(w.internals.data.talentInfo(e).mods.filter((m) => m.src === 'species').length, 0, 'no trait');
    assert(!('species' in w.snapshot().entities.find((x) => x.id === id)), 'not drawn (no snapshot field)');
    const id2 = w.addPlayer({ name: 'Plain', cls: 'scribe', level: 10 });
    assert(!('species' in w.saveFields(id2)), 'a hero with none saves none');
  } },
];
