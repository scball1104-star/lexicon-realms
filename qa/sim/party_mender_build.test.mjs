// Lane partymenderbuild (backlog 135): partyRun plays a build per class (`builds`, default build 0 of each class, so every
// party test before this one plays the same heroes as before), and a melee Mender (the Battle Mender, `melee` in
// qa/sim/builds2.mjs) swings her rod and stands in melee. Before this the party bot only ever played build 0 (the Tidehammer
// Mender), and a Battle Mender in a party never swung and stood 110 px off the boss: at the Endmarket's Drove Gate at 30,
// seed 15, that party wiped on the Turnpike (3 deaths, 1 wipe, 241.7 s; done/partymenderswing.md). With the two lines it
// clears with no death (119.1 s / 104.7 s).
import { partyRun, partyOk, PARTY4 } from './party_bot.mjs';

const info = (r) => JSON.stringify({ builds: r.builds, cleared: r.cleared, deaths: r.deaths, wipes: r.wipes, resets: r.resets, bosses: r.bosses, low: r.low });

export const tests = [
  {
    name: 'party bot builds: a class plays the build it is given, every other class build 0, an unknown build throws',
    fn() {
      const r = partyRun('rootcellar', { level: 5, seed: 1, maxMin: 0, builds: { mender: 'battle_mender', inkblade: 1 } });
      const want = ['shieldwheel', 'battle_mender', 'falconer', 'fan_dancer'];
      if (PARTY4.join() !== 'warden,mender,wayfinder,inkblade' || (r.builds || []).join() !== want.join()) throw new Error(`builds ${r.builds}, want ${want}`);
      const d = partyRun('rootcellar', { level: 5, seed: 1, maxMin: 0 });
      if ((d.builds || []).join() !== 'shieldwheel,tidehammer,falconer,night_letter') throw new Error(`default builds ${d.builds}`);
      let threw = false;
      try { partyRun('rootcellar', { level: 5, seed: 1, maxMin: 0, builds: { mender: 'no_such_build' } }); } catch { threw = true; }
      if (!threw) throw new Error('an unknown build did not throw');
    },
  },
  {
    name: 'party bot Battle Mender: a party of four with a Battle Mender clears the Drove Gate at 30 (seed 15) with no wipe and no death',
    fn() {
      const r = partyRun('endmarket_gate', { level: 30, seed: 15, builds: { mender: 'battle_mender' } });
      if ((r.builds || [])[1] !== 'battle_mender') throw new Error(`the Mender is not a Battle Mender ${info(r)}`);
      if (!r.cleared || r.wipes || r.deaths) throw new Error(`not a clean clear (base bot: 3 deaths, 1 wipe, Turnpike 241.7 s) ${info(r)}`);
      if (!partyOk(r)) throw new Error(`partyOk false ${info(r)}`);
    },
  },
];
