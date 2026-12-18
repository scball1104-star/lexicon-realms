// inkbladespill (2026-12-16, backlog 153): the Inkblade bot (BOTS2.inkblade in qa/sim/builds2.mjs, the one the questing bot
// plays) waits for the Focus to Spill at full marks. Inkflood makes Spill cost 35; with 25 to 34 Focus the bot used to answer
// null, and the questing bot then fell back to its old rotation, which spent the marks on a Bleed Line late in the fight.
import { assert, eq } from './_helpers.mjs';
import { makeHero, botView, BOTS2, NAMED_ALL } from '../sim/builds2.mjs';
import { addMob } from '../sim/_fixtures.mjs';

const SUB = 16, SPILL = 'inkblade_spill';
const BUILD = Object.fromEntries(NAMED_ALL.inkblade.map((b) => [b.id, b]));

/** A level 47 Inkblade beside one foe at `hp` of its health, with `marks` on it and `focus` in hand, every other skill on cooldown. */
function setup(build, { marks = 3, focus = 30, hp = 0.5 } = {}) {
  const { world, pid, p } = makeHero(BUILD[build], 47, 1);
  for (let i = 0; i < 25; i++) world.step();
  const m = addMob(world, 'brute_47', 42, 15);
  world.internals.stats.recalc(m);
  m.x = p.x + 24 * SUB; m.y = p.y; m.hp = Math.round(m.hpMax * hp);
  m.threat[pid] = 1; m.ai.mode = 'combat'; m.ai.target = pid; m.target = pid; p.target = m.id;
  for (const id of p.known) if (![SPILL, 'inkblade_nick', 'inkblade_bleed_line'].includes(id)) p.cd[id] = world.tick + 10000;
  p.combo = marks ? { target: m.id, n: marks, until: world.tick + 400 } : null;
  p.res.cur = focus;
  return { world, pid, p, m, pick: () => BOTS2.inkblade(world, p, m, botView(world, p, [m]), BUILD[build]) };
}

export const tests = [
  { name: 'inkblade bot: Inkflood makes Spill cost 35, and at full marks on a hurt foe she asks for Spill at any Focus', fn() {
    const c = setup('fan_dancer');
    eq(botView(c.world, c.p, [c.m]).cost(SPILL), 35, 'Spill cost with Inkflood');
    for (const hp of [0.65, 0.5, 0.2, 0.05]) for (let focus = 0; focus <= 100; focus += 5) {
      const k = setup('fan_dancer', { focus, hp }).pick();
      eq(k && k.ab, SPILL, `${focus} Focus, foe at ${hp * 100}%`);
    }
  } },
  { name: 'inkblade bot: the wait is only for full marks in reach; Bleed Line still opens on a healthy foe', fn() {
    eq((setup('fan_dancer', { marks: 2, focus: 30 }).pick() || {}).ab, 'inkblade_nick', 'two marks: build the third');
    eq((setup('fan_dancer', { marks: 3, focus: 30, hp: 0.95 }).pick() || {}).ab, 'inkblade_bleed_line', 'a healthy foe gets the line first');
    const far = setup('fan_dancer', { marks: 3, focus: 30 });
    far.m.x = far.p.x + 90 * SUB;
    eq(far.pick(), null, 'out of reach there is nothing to wait for');
  } },
  { name: 'inkblade bot: a Spill asked for too early costs nothing (no global cooldown, marks or Focus)', fn() {
    const { world, pid, p, m } = setup('fan_dancer', { focus: 20 });
    const gcd = p.gcdUntil, focus = p.res.cur;
    world.enqueue(pid, { t: 'cast', ability: SPILL, target: m.id });
    const ev = world.step();
    assert(ev.some((e) => e.type === 'cast_fail' && e.src === pid && e.ability === SPILL && e.reason === 'resource'), 'the ask did not fail on Focus');
    eq(p.gcdUntil, gcd, 'global cooldown');
    eq(p.combo && p.combo.n, 3, 'marks');
    assert(p.res.cur >= focus, 'Focus was spent');
  } },
];
