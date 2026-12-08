// fleecharm (BACKLOG row 53, follow-up of charmengage): a foe under the Scribe's Rewrite is still a member of its family.
// The two flee paths in src/sim/ai.js picked family members with no charmedBy check: combat() flee start ran to the nearest
// family friend and engage()d it, and fleeCalls() engage()d the friends it passed on the run. Either one pulled a charmed foe
// out of `charmed` mode onto the hero. A fleeing foe must not recruit a charmed ally; uncharmed friends still answer.
import { assert, eq, duelWorld, addMob, castNow } from './_fixtures.mjs';

const tests = [];
const T = (name, fn) => tests.push({ name: `fleecharm: ${name}`, fn });

/** A level 15 Builds 2 Scribe with Rewrite on a brute (a); b is a brute of the same family, set to flee at half health. */
function charmed() {
  const d = duelWorld({ cls: 'scribe', level: 15, x: 10, y: 15, learnAll: false, builds2: true });
  const { world: w, p, C } = d;
  C.prog.learn(p, 'scribe_rewrite');
  p.build.firstKill = true;
  C.data.forget(p.id); C.stats.recalc(p); C.b2.syncGrants(p);
  p.hp = p.hpMax; p.res.cur = p.res.max;
  const a = addMob(w, 'brute_15', 13, 15), b = addMob(w, 'brute_15', 15, 15);
  w.enqueue(d.pid, { t: 'target', id: a.id }); w.step();
  for (let i = 0; i < 400 && (w.tick < p.gcdUntil || p.cast); i++) w.step();
  castNow(w, d.pid, 'scribe_rewrite', a.id);
  for (let i = 0; i < 200 && p.cast; i++) w.step();
  eq(a.faction, 'player', 'charmed'); eq(a.charmedBy, p.id); eq(a.ai.mode, 'charmed');
  // this world's brute template flees at half health (fixture content is built per world); a charmed foe never thinks
  // in combat(), so only b can flee
  C.content.mobs.brute_15 = { ...C.content.mobs.brute_15, flee: 0.5 };
  b.ai.mode = 'idle'; b.ai.target = null; b.threat = {};
  return { w, p, C, a, b };
}
const stillCharmed = (a, p, why) => {
  eq(a.ai.mode, 'charmed', `${why}: still fighting for the hero`);
  eq(a.faction, 'player', `${why}: still on her side`);
  eq(a.charmedBy, p.id, `${why}: still charmed by her`);
  assert(!(a.threat && a.threat[p.id]), `${why}: no threat on the hero (${JSON.stringify(a.threat)})`);
};

T('flee start: the fleeing foe does not run to and pull its charmed family member', () => {
  const { w, C, p, a, b } = charmed();
  C.ai.engage(b, p);
  eq(b.ai.mode, 'combat', 'b fights the hero');
  b.hp = Math.floor(b.hpMax * 0.4);
  for (let i = 0; i < 20 && b.ai.mode !== 'flee'; i++) w.step();
  eq(b.ai.mode, 'flee', 'b flees');
  stillCharmed(a, p, 'flee start');
});

T('on the run: fleeCalls passes the charmed foe by and still calls an uncharmed friend', () => {
  const { w, p, a, b } = charmed();
  // the chase runs 30 tiles from the hero, past every aggro radius, so only fleeCalls can put the control friend (c) in combat
  b.x = 40 * 256; b.y = 15 * 256;
  const c = addMob(w, 'brute_15', 40, 16);
  b.threat = { [p.id]: 1 }; b.ai.target = p.id;
  b.ai.fled = true; b.ai.mode = 'flee'; b.ai.until = w.tick + 400;
  b.ai.fleeFrom = p.id; b.ai.called = 0; b.ai.fleeTo = { x: 50 * 256, y: 15 * 256 };
  // the charmed foe and the friend are kept half a tile from b each tick (b runs), well inside callRadius / 2; 8 ticks
  // cover two of fleeCalls' every-4th-tick windows
  for (let i = 0; i < 8; i++) { a.x = b.x + 128; a.y = b.y; c.x = b.x; c.y = b.y + 128; w.step(); }
  eq(c.ai.mode, 'combat', 'the uncharmed friend answers the call');
  eq(c.ai.target, p.id, 'the friend goes for the hero');
  stillCharmed(a, p, 'flee call');
});

export { tests };
