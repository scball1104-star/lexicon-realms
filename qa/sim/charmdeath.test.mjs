// charmdeath (rift50 bot bug 1): Scribe Rewrite (src/sim/scripts_b2.js b2_rewrite) turns a foe to the hero's side. Its undo
// ran only on the aura's natural expiry, so when the Rewritten aura came off any other way (the foe was pulled into its
// pack's fight and leashed, a cancel, a dispel) the foe stayed on the player's side for good: it "fought" the hero, the
// hero could not hit it and never left combat. Every way the charm ends must hand the foe back to its own side.
import { assert, eq, duelWorld, addMob, stepN, castNow } from './_fixtures.mjs';

const tests = [];
const T = (name, fn) => tests.push({ name: `charmdeath: ${name}`, fn });

/** A level 15 Builds 2 Scribe with Rewrite on a brute (a), a second brute (b) beside it. */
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
  const rw = a.auras.find((x) => x.id === 'scribe_rewritten');
  assert(rw, 'Rewritten is on');
  return { w, p, C, a, b, rw, K: C.combat };
}
const back = (a, why) => {
  eq(a.faction, 'hostile', `${why}: back on its own side`);
  eq(a.charmedBy, null, `${why}: no longer charmed`);
  assert(a.ai.mode !== 'charmed', `${why}: not in charmed mode (${a.ai.mode})`);
  assert(!a.auras.some((x) => x.id === 'scribe_rewritten'), `${why}: aura gone`);
};

T('the rift50 case: the Scribe dies, the charmed foe is pulled into its pack and leashes: it goes back to its side', () => {
  const { w, p, C, a, b, K } = charmed();
  C.ai.engage(a, p, false);              // a packmate pulls the hero: the charmed foe is engaged with them (ai.js engage)
  K.kill(p, b);                            // the Scribe dies with Rewrite up
  stepN(w, 5);                            // its fight finds no target and resets (ai.js reset: every aura cancelled)
  back(a, 'caster death + reset');
  assert(K.isHostile(a, p), 'the hero can fight it again');
});

T('a cancel (any removal but expiry) restores the foe; it does not take the expiry ink hit', () => {
  const { a, rw, K } = charmed();
  const hp = a.hp;
  K.removeAura(a, rw, 'cancel');
  back(a, 'cancel');
  eq(a.hp, hp, 'no 20% ink on a cancel');
});

T('a dispel restores the foe', () => {
  const { a, rw, K } = charmed();
  K.removeAura(a, rw, 'dispel');
  back(a, 'dispel');
});

T('the Scribe dies and nothing else touches it: on expiry it goes back', () => {
  const { w, p, a, b, K } = charmed();
  K.kill(p, b);
  stepN(w, 260);
  back(a, 'caster death, expiry');
});

T('the Scribe leaves the zone: on expiry it goes back (no ink hit from afar)', () => {
  const { w, p, a } = charmed();
  p.zone = 'qa_elsewhere';
  const hp = a.hp;
  stepN(w, 260);
  back(a, 'caster gone');
  eq(a.hp, hp, 'no ink from another zone');
});

T('the foe dies charmed: it dies on its own side', () => {
  const { a, b, K } = charmed();
  K.kill(a, b);
  eq(a.faction, 'hostile'); eq(a.charmedBy, null);
});

T('natural expiry is unchanged: back to its side, fights her, 20% as ink', () => {
  const { w, a } = charmed();
  const ev = stepN(w, 260);
  back(a, 'expiry');
  eq(a.ai.mode, 'combat', 'fights her');
  assert(ev.some((e) => e.type === 'damage' && e.dst === a.id && e.ability === 'scribe_rewrite'), 'ink hit on expiry');
});

export { tests };
