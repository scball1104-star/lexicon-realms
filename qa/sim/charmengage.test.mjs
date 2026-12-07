// charmengage (charmdeath bug 2): a foe under the Scribe's Rewrite (src/sim/scripts_b2.js b2_rewrite) is still a member of
// its pack and family. When a packmate pulled the hero, ai.js engage() pulled the charmed foe too: it left `charmed` mode,
// took threat on the hero and "fought" her (same side, every cast failed) for the rest of the charm. While the charm is up
// the old pack's pull must leave it alone; once the charm ends it is pulled like any other foe.
import { assert, eq, duelWorld, addMob, castNow } from './_fixtures.mjs';

const tests = [];
const T = (name, fn) => tests.push({ name: `charmengage: ${name}`, fn });

/** A level 15 Builds 2 Scribe with Rewrite on a brute (a); b is a brute of the same family (and, with pack, the same pack). */
function charmed({ pack = false } = {}) {
  const d = duelWorld({ cls: 'scribe', level: 15, x: 10, y: 15, learnAll: false, builds2: true });
  const { world: w, p, C } = d;
  C.prog.learn(p, 'scribe_rewrite');
  p.build.firstKill = true;
  C.data.forget(p.id); C.stats.recalc(p); C.b2.syncGrants(p);
  p.hp = p.hpMax; p.res.cur = p.res.max;
  const a = addMob(w, 'brute_15', 13, 15), b = addMob(w, 'brute_15', 15, 15);
  if (pack) for (const m of [a, b]) { m.spawn.pack = true; m.spawn.group = 'charmengage_g1'; }
  w.enqueue(d.pid, { t: 'target', id: a.id }); w.step();
  for (let i = 0; i < 400 && (w.tick < p.gcdUntil || p.cast); i++) w.step();
  castNow(w, d.pid, 'scribe_rewrite', a.id);
  for (let i = 0; i < 200 && p.cast; i++) w.step();
  eq(a.faction, 'player', 'charmed'); eq(a.charmedBy, p.id); eq(a.ai.mode, 'charmed');
  const rw = a.auras.find((x) => x.id === 'scribe_rewritten');
  assert(rw, 'Rewritten is on');
  // b may have noticed the hero already: put it back at rest so each test's pull is the first one
  b.ai.mode = 'idle'; b.ai.target = null; b.threat = {};
  return { w, p, C, a, b, rw, K: C.combat };
}
const stillCharmed = (a, p, why) => {
  eq(a.ai.mode, 'charmed', `${why}: still fighting for the hero`);
  eq(a.faction, 'player', `${why}: still on her side`);
  eq(a.charmedBy, p.id, `${why}: still charmed by her`);
  assert(!(a.threat && a.threat[p.id]), `${why}: no threat on the hero (${JSON.stringify(a.threat)})`);
};

T('a packmate pulls the hero: the charmed foe stays on her side', () => {
  const { C, p, a, b } = charmed({ pack: true });
  C.ai.engage(b, p);                         // b aggros on the hero (social pull on: pack, family and camp link)
  eq(b.ai.mode, 'combat', 'the packmate fights her');
  stillCharmed(a, p, 'pack pull');
});

T('a foe of the same family pulls the hero (no pack): the charmed foe stays on her side', () => {
  const { C, p, a, b } = charmed();
  C.ai.engage(b, p);
  eq(b.ai.mode, 'combat', 'the friend fights her');
  stillCharmed(a, p, 'family pull');
});

T('once the charm ends, the next pull takes the foe back into its pack fight as before', () => {
  const { C, p, a, b, rw, K } = charmed({ pack: true });
  K.removeAura(a, rw, 'cancel');            // charm over (charmdeath onEnd undo: hostile, idle)
  eq(a.faction, 'hostile', 'back on its side'); eq(a.charmedBy, null, 'not charmed');
  C.ai.engage(b, p);
  eq(a.ai.mode, 'combat', 'pulled with its pack');
  eq(a.ai.target, p.id, 'on the hero');
  assert(K.isHostile(a, p), 'the hero can fight it');
});

export { tests };
