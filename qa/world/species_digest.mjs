// Species slice 1: the flag-off state hash, computed in a FRESH node process (qa/world/species_flag_off.test.mjs runs it;
// qa/run.mjs runs every test in one process and some tests change shared tables on purpose). Prints JSON:
//   plain   a flag-off world (buildContent()), one hero with no species, a seeded command log, the state hash
//   stored  the same with the hero carrying species: 'inkborn' (the flag off keeps it, applies nothing); the field is
//           deleted before hashing, so any other change it made would show
// The golden `plain` was taken from live main a7c3ce6 (before any species code) with this same script.
import { buildContent } from '../../src/data/maps/index.js';
import { createWorld } from '../../src/sim/index.js';
import { scriptedLog, run } from '../tests/_helpers.mjs';

export function flagOffHash(species = null, ticks = 1500) {
  const content = buildContent();
  const w = createWorld({ seed: 1234, content, day: 1 });
  const pid = w.addPlayer({ name: 'Ash', cls: 'warden', level: 6, lanternStone: true, newHero: true, ...(species ? { species } : {}) });
  const p = w.get(pid);
  const ids = w.state.ents.filter((e) => e.kind !== 'player' && e.zone === p.zone && Math.hypot(e.x - p.x, e.y - p.y) < 256 * 30).map((e) => e.id).slice(0, 12);
  run(w, pid, scriptedLog(77, ticks, ids), ticks);
  if (species) delete w.get(pid).species;
  return w.hash();
}

if (process.argv[2] === '--print') process.stdout.write(JSON.stringify({ plain: flagOffHash(null), stored: flagOffHash('inkborn') }));
