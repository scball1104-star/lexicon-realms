// Taming slice 1 (BACKLOG 171): with the flag off (no ?tame=1) the game is today's game.
//   1. buildContent() has no taming table and no Beast Bond; main.js imports the taming data lazily, and only for ?tame=1.
//   2. A flag-off world with a seeded command log (a Warden, a Wayfinder with her Kestrel) hashes to the goldens taken from
//      live main 0b1754c before any taming code (qa/world/taming_digest.mjs, a fresh process), and her save hashes the same.
//   3. Calling applyTaming leaves buildContent()'s own tables as they were: the flag-off digest after it is the same.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { assert, eq } from '../tests/_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..', '..');
// node qa/world/taming_digest.mjs --print on the clean 0b1754c worktree, 2026-12-28; the same three on main c7863c7 (2026-12-30) and a0c8729 (2027-01-01), git archive
const GOLDEN_0B1754C = { warden: 'ac57ab9d86bd0bf4', wf: '1d3ba39b8840a923', save: '955e05945f0085c2' };
let fresh = null;
const digests = () => (fresh || (fresh = JSON.parse(execFileSync(process.execPath, [path.join(here, 'taming_digest.mjs'), '--print'], { cwd: ROOT, timeout: 120000 }).toString())));
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

export const tests = [
  { name: 'taming flag off: buildContent() has no taming table or Beast Bond; main.js reads ?tame=1 and imports the data, the sim rules and the UI lazily; no file in src/ imports a taming module statically', fn() {
    const C = buildContent();
    assert(!('taming' in C), 'no content.taming');
    assert(!C.abilities.wayfinder_beast_bond && !(C.builds2.abilities || {}).wayfinder_beast_bond, 'no Beast Bond');
    eq(C.builds2.classes.wayfinder.signatures.length, 3, 'three Wayfinder signatures');
    const main = read('src/main.js');
    assert(/q\.get\('tame'\)\s*===\s*'1'/.test(main), 'main.js reads ?tame=1');
    assert(/import\('\.\/data\/taming\.js'\)/.test(main) && /\bawait Promise\.all\(\[import\('\.\/data\/taming/.test(main), 'main.js imports the taming data lazily');
    assert(/import\('\.\/ui\/tame_ui\.js'\)/.test(main), 'main.js imports the taming UI lazily');
    // strict (coordinator 12/30): with the flag off NO taming module loads. Over every file in src/, the only static import of
    // a taming module is data/taming.js -> sim/taming.js (both behind the lazy import above).
    const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((x) => x.isDirectory() ? walk(`${d}/${x.name}`) : x.name.endsWith('.js') ? [`${d}/${x.name}`] : []);
    const files = walk('src');
    assert(files.length > 50, `walked src/ (${files.length} files)`);
    const bad = [];
    for (const f of files) {
      const statics = [...read(f).matchAll(/^\s*(?:import|export)\s[^;]*?from\s+['"]([^'"]+)['"]/gm)].map((x) => x[1]);
      for (const s of statics) if (/(^|\/)(taming|tame_ui)\.js$/.test(s) && !(f === 'src/data/taming.js' && s === '../sim/taming.js')) bad.push(`${f} -> ${s}`);
    }
    eq(bad.join(', '), '', 'no static import of a taming module');
  } },
  { name: 'taming flag off: the Warden and Wayfinder worlds and her save hash to the 0b1754c goldens (fresh process), before and after applyTaming runs', fn() {
    const d = digests();
    eq(d.warden, GOLDEN_0B1754C.warden, 'the Warden world');
    eq(d.wf, GOLDEN_0B1754C.wf, 'the Wayfinder world (her Kestrel out)');
    eq(d.save, GOLDEN_0B1754C.save, 'her save');
    assert(d.after, `applyTaming ran (${d.err || ''})`);
    eq(JSON.stringify(d.after), JSON.stringify({ warden: d.warden, wf: d.wf, save: d.save }), 'buildContent() unchanged by applyTaming');
  } },
];
