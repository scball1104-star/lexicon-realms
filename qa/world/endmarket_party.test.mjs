// The Endmarket raid, party bot on more seeds (lane endseeds, BACKLOG row 57). qa/sim/raid.test.mjs runs the Drove Gate
// and Fair Streets party gates on seed 1 only, and seed 1 never showed the leash resets lane leashreset found (Old Shep
// and the Catchpole carried out of their rooms by line charges, the Mender sent to a stale Sold! stall). These seeds are
// ones that reset before that fix (Gate 13 and 14: Old Shep; Streets 9: the Catchpole) plus a clean one on each wing:
// four heroes at 30 clear the wing on the same gate as seed 1 (no wipe, at most 2 deaths, each boss 60 to 300 s), and no
// boss resets. Seeds 12 (Gate) and 15 (Streets) are already played by qa/sim/party_leash.test.mjs. Each wing and seed is
// its own test so each stays under the suite's time ceiling (about 4 to 6 s each).
import { partyRun, partyOk } from '../sim/party_bot.mjs';

const assert = (c, m) => { if (!c) throw new Error(m); };
const SEEDS = [9, 13, 14];
const WINGS = [['endmarket_gate', 'the Drove Gate'], ['endmarket_streets', 'the Fair Streets']];

export const tests = WINGS.flatMap(([place, label]) => SEEDS.map((seed) => ({
  name: `party bot seed ${seed}: four heroes clear ${label} (no wipe, deaths <= 2, bosses 60 to 300 s) and no boss resets`,
  fn() {
    const r = partyRun(place, { seed });
    assert(partyOk(r), `seed ${seed}: ${JSON.stringify(r)}`);
    assert(!Object.keys(r.resets).length, `seed ${seed} resets: ${JSON.stringify(r.resets)} bosses=${JSON.stringify(r.bosses)}`);
  },
})));
