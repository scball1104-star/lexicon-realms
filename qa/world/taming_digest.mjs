// Taming slice 1 (BACKLOG 171, ?tame=1): the flag-off state and save hashes, computed in a FRESH node process
// (qa/world/taming_flag_off.test.mjs runs it; qa/run.mjs runs every test in one process and some tests change shared
// tables on purpose). Prints JSON:
//   warden   a flag-off world (buildContent()), a level 6 Warden, a seeded command log: the state hash
//   wf       the same with a level 20 Builds 2 Wayfinder who knows the Sand Kestrel: the state hash
//   save     the Wayfinder's save fields after the log, hashed as JSON text
//   after    the same three after applyTaming() was run on another content object (shared tables untouched)
// The golden was taken from live main 0b1754c (before any taming code) with this same script.
import { buildContent } from '../../src/data/maps/index.js';
import { createWorld } from '../../src/sim/index.js';
import { hashString } from '../../src/sim/hash.js';
import { scriptedLog, run } from '../tests/_helpers.mjs';

function one(cls, level, extra, ticks) {
  const content = buildContent();
  const w = createWorld({ seed: 1234, content, day: 1 });
  const pid = w.addPlayer({ name: 'Ash', cls, level, lanternStone: true, newHero: true, ...extra });
  const p = w.get(pid);
  const ids = w.state.ents.filter((e) => e.kind !== 'player' && e.zone === p.zone && Math.hypot(e.x - p.x, e.y - p.y) < 256 * 30).map((e) => e.id).slice(0, 12);
  run(w, pid, scriptedLog(77, ticks, ids), ticks);
  return { hash: w.hash(), save: hashString(JSON.stringify(w.saveFields(pid))) };
}
export function flagOffDigest(ticks = 1500) {
  const a = one('warden', 6, {}, ticks);
  const b = one('wayfinder', 20, { known: ['wayfinder_sand_kestrel'], gearMode: 'design' }, ticks);
  return { warden: a.hash, wf: b.hash, save: b.save };
}

if (process.argv[2] === '--print') {
  const out = flagOffDigest();
  try {
    const m = await import('../../src/data/taming.js');
    m.applyTaming(buildContent());
    out.after = flagOffDigest();
  } catch (e) { out.after = null; out.err = String(e && e.message); }
  process.stdout.write(JSON.stringify(out));
}
