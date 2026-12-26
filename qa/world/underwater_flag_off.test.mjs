// Under the Water, slice 1 (D:/LQOnline/underwater/BRIEF.md): with the flag off (no ?underwater=1), the game's content is
// exactly today's. This file was written FIRST, before any underwater code, and its golden digest
// (underwater_flag_off.golden.json) was taken from the int100 tip 7bc0a8d with nothing changed.
//
// What it checks:
//   1. buildContent() hashes key by key (every zone's collision, ground, joins, doors, spawns; every quest, npc, item, foe)
//      to the golden digest.
//   2. Applying the underwater content to one content object changes nothing shared: a fresh buildContent() still hashes
//      to the golden digest (the swim and zone tests load in the same process as this one).
//   3. A flag-off world has no swim rules: deep water blocks a hero, no `swim` field in the snapshot or the save.
//   4. The flag is read in src/main.js only, as ?underwater=1, and the underwater modules are never imported statically
//      from the first load (src/main.js, src/data/maps/index.js, src/sim/world.js, src/ui/ui.js, src/render3d/zone3d.js).
//
// Regenerate the golden (only when today's content changes on purpose, never for underwater work):
//   REALMS_UW_GOLDEN=1 node qa/run.mjs underwater_flag_off
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { assert, eq } from '../tests/_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createWorld } from '../../src/sim/world.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..', '..');
const GOLDEN = path.join(here, 'underwater_flag_off.golden.json');

function diff(a, b) {
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  return keys.filter((k) => a[k] !== b[k]);
}
// the digests come from a fresh process (qa/world/underwater_digest.mjs): other tests here change shared tables on purpose
let fresh = null;
const digests = () => (fresh || (fresh = JSON.parse(execFileSync(process.execPath, [path.join(here, 'underwater_digest.mjs'), '--print'], { cwd: ROOT, timeout: 120000, maxBuffer: 1 << 24 }).toString())));
if (process.env.REALMS_UW_GOLDEN === '1') fs.writeFileSync(GOLDEN, JSON.stringify(digests().before, null, 1) + '\n');
const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'));

export const tests = [
  { name: 'underwater flag off: buildContent() is byte for byte today\'s content (golden digest from 7bc0a8d)', fn() {
    const d = diff(golden, digests().before);
    eq(d.length, 0, `content keys changed with the flag off: ${d.slice(0, 12).join(', ')}`);
    assert(Object.keys(golden).length > 60, 'the golden covers the whole content object');
  } },
  { name: 'underwater flag off: applying the underwater content to one object changes nothing shared (a fresh build is still golden)', fn() {
    const { after, onZones } = digests();
    eq(onZones.length, 8, 'the flag-on content has the eight underwater zones (slice 2)');
    const d = diff(golden, after);
    eq(d.length, 0, `shared content changed after applyUnderwater: ${d.slice(0, 12).join(', ')}`);
  } },
  { name: 'underwater flag off: no swim rules in the world (deep water blocks, no swim field in the snapshot or save)', fn() {
    const C = buildContent();
    const w = createWorld({ seed: 7, content: C });
    eq(w.internals.swim || null, null, 'no swim module without content.swim');
    // a hero on the Stone Bridge's south bank walks down into the river: the water stops him
    const z = C.zones.world;
    let sx = -1, sy = -1;
    for (let y = 146; y < 160 && sx < 0; y++) for (let x = 238; x < 256; x++) if (z.collision[y][x] === '~' && z.collision[y - 1][x] === '.') { sx = x; sy = y - 1; break; }
    assert(sx >= 0, 'a bank tile above the river');
    const id = w.addPlayer({ name: 'Dry', cls: 'warden', level: 22, zone: 'world', x: sx, y: sy });
    w.enqueue(id, { t: 'move', dx: 0, dy: 1 });
    for (let i = 0; i < 40; i++) w.step();
    const e = w.get(id);
    const ty = Math.floor((e.y - 1) / 256);
    eq(z.collision[ty][Math.floor(e.x / 256)], '.', 'still on dry ground');
    const pe = w.snapshot().entities.find((x) => x.id === id);
    assert(!('swim' in pe), 'no swim field on the public entity');
    assert(!('swim' in w.saveFields(id)), 'no swim field in the save');
  } },
  { name: 'underwater flag off: the flag is ?underwater=1 in src/main.js, and the underwater modules load lazily only', fn() {
    const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
    const main = read('src/main.js');
    assert(/q\.get\('underwater'\)\s*===\s*'1'/.test(main), 'main.js reads ?underwater=1');
    for (const f of ['src/main.js', 'src/data/maps/index.js', 'src/sim/world.js', 'src/ui/ui.js', 'src/ui/hud.js', 'src/render3d/zone3d.js', 'src/render3d/renderer3d.js', 'src/render3d/actors.js', 'src/input/input.js',
      'src/render3d/mount3d.js', 'src/sim/mounts.js', 'src/sim/combat.js', 'src/ui/prof_ui.js', 'src/ui/eventlog.js']) {   // slice 2: the seahorse, the medium, the recipe
      const src = read(f);
      const statics = [...src.matchAll(/^\s*import\s[^;]*?from\s+['"]([^'"]+)['"]/gm)].map((x) => x[1]);
      const bad = statics.filter((s) => /underwater|swim|breath|larchwater|under_bridge|seahorse/.test(s));
      eq(bad.length, 0, `${f} imports an underwater module statically: ${bad.join(', ')}`);
    }
  } },
];
