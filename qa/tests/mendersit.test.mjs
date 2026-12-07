// Mender sit mana regen 6% to 9% of max a second (lane mendersit, backlog 30, Scott's go 2026-12-06). One number:
// CLASSES.mender.resource.sitPct. The Scribe keeps 6%, and sitting health regen (PROGRESSION.rest.sitPct) stays 6% for
// every class. Measurement: D:/LQOnline/roadmap/done/mendersit.md. Rule test at level 8: qa/sim/combat_rules.test.mjs.
import { eq } from './_helpers.mjs';
import { duelWorld, stepN, near } from '../sim/_fixtures.mjs';
import { CLASSES } from '../../src/data/classes.js';
import { PROGRESSION } from '../../src/data/progression.js';

/** Mana gained in 20 ticks (1 s) by a sitting, out-of-combat hero of `cls` at `level`, as a share of max mana. */
function sitShare(cls, level) {
  const { world, pid, p } = duelWorld({ cls, level });
  p.lastCombat = -99999; stepN(world, 2);
  world.enqueue(pid, { t: 'sit' }); stepN(world, 21);
  p.res.cur = 0; stepN(world, 20);
  return p.res.cur / p.res.max;
}

export const tests = [
  { name: 'mendersit: Mender sits at 9% mana a second, Scribe stays 6%, sitting health stays 6%', fn() {
    eq(CLASSES.mender.resource.sitPct, 0.09, 'Mender sitPct');
    eq(CLASSES.scribe.resource.sitPct, 0.06, 'Scribe sitPct');
    eq(PROGRESSION.rest.sitPct, 0.06, 'sitting health regen');
  } },
  { name: 'mendersit: a sitting level 40 Mender regains 9% of max mana a second, a level 40 Scribe 6%', fn() {
    near(sitShare('mender', 40), 0.09, 0.005, 'Mender L40');
    near(sitShare('scribe', 40), 0.06, 0.005, 'Scribe L40');
  } },
];
