// Quest Board (BACKLOG 236, behind ?questboard=1): with the flag off the game is exactly today's. This file was written
// FIRST, before any board code, and its golden (questboard_flag_off.golden.json) was taken from the int102 tip aef9f0e, re-pinned at the merge onto main 1b9f288 (knock2 changed dungeons)
// with nothing changed.
//
// What it checks:
//   1. buildContent() hashes key by key to the golden (every zone, quest, npc, item, foe, spawn).
//   2. A scripted flag-off world (quest givers, accepts, hand-ins, a range refusal, the bounty keeper, a walk and the
//      20-quest log refusal) gives the golden events tick by tick, snapshot (entities, HUD, npc markers), saves and hash.
//   3. Applying the board content to one content object changes nothing shared: a fresh build and a fresh trace are
//      still golden.
//   4. A flag-off world has no board: no board objects, no quest log number in the HUD, the log stays at 20.
//   5. The flag is ?questboard=1 in src/main.js, and the board modules load lazily only.
//
// Regenerate the golden (only when today's game changes on purpose, never for board work):
//   REALMS_QB_GOLDEN=1 node qa/run.mjs questboard_flag_off
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { assert, eq } from '../tests/_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createWorld } from '../../src/sim/world.js';
import { MAX_LOG } from '../../src/sim/quests.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..', '..');
const GOLDEN = path.join(here, 'questboard_flag_off.golden.json');
const diff = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].sort().filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
// the digests come from a fresh process (qa/world/questboard_digest.mjs): other tests here change shared tables on purpose
let fresh = null;
const digests = () => (fresh || (fresh = JSON.parse(execFileSync(process.execPath, [path.join(here, 'questboard_digest.mjs'), '--print'], { cwd: ROOT, timeout: 170000, maxBuffer: 1 << 24 }).toString())));
if (process.env.REALMS_QB_GOLDEN === '1') { const d = digests(); fs.writeFileSync(GOLDEN, JSON.stringify({ from: 'regenerated', content: d.content, trace: d.trace }, null, 1) + '\n'); }
const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'));

export const tests = [
  { name: 'questboard flag off: buildContent() is byte for byte today\'s content (golden from live main 1b9f288)', fn() {
    const d = diff(golden.content, digests().content);
    eq(d.length, 0, `content keys changed with the flag off: ${d.slice(0, 12).join(', ')}`);
    assert(Object.keys(golden.content).length > 60, 'the golden covers the whole content object');
  } },
  { name: 'questboard flag off: a scripted world (givers, hand-ins, bounties, the 20-quest log) is tick for tick today\'s', fn() {
    const d = diff(golden.trace, digests().trace);
    eq(d.length, 0, `the flag-off world changed: ${d.join(', ')}`);
  } },
  { name: 'questboard flag off: applying the board content to one object changes nothing shared (fresh build and trace still golden)', fn() {
    const { after } = digests();
    assert(after.board, 'the board content module exists and adds content.questBoard');
    eq(diff(golden.content, after.content).length, 0, 'shared content changed after applyQuestboard');
    eq(diff(golden.trace, after.trace).length, 0, 'the flag-off world changed after applyQuestboard');
  } },
  { name: 'questboard flag off: no board objects, no log number in the HUD, the quest log holds 20', fn() {
    const C = buildContent();
    eq(C.questBoard, undefined, 'no content.questBoard');
    const w = createWorld({ seed: 3, content: C });
    eq(w.state.ents.filter((e) => e.qboard).length, 0, 'no board objects');
    const id = w.addPlayer({ name: 'Plain', cls: 'warden' });
    w.step();
    const s = w.snapshot();
    assert(!('questMax' in s.hud[id]), 'no questMax in the HUD block');
    assert(!s.entities.some((e) => 'qboard' in e), 'no qboard field on any public entity');
    eq(MAX_LOG, 20, 'the log limit is 20');
  } },
  { name: 'questboard flag off: the flag is ?questboard=1 in src/main.js, and the board modules load lazily only', fn() {
    const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert(/q\.get\('questboard'\)\s*===\s*'1'/.test(read('src/main.js')), 'main.js reads ?questboard=1');
    for (const f of ['src/main.js', 'src/data/maps/index.js', 'src/sim/world.js', 'src/sim/quests.js', 'src/ui/ui.js', 'src/ui/dialog.js', 'src/ui/hud.js', 'src/ui/uivm.js', 'src/render3d/renderer3d.js', 'src/render3d/actors.js', 'src/input/input.js']) {
      const src = read(f);
      const statics = [...src.matchAll(/^\s*import\s[^;]*?from\s+['"]([^'"]+)['"]/gm)].map((x) => x[1]);
      const bad = statics.filter((s) => /questboard/.test(s));
      eq(bad.length, 0, `${f} imports a board module statically: ${bad.join(', ')}`);
    }
  } },
];
