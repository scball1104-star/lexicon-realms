// lampyank (backlog 92): Grapple Line (src/sim/scripts_b2.js b2_grapple) counted any foe that is not elite and not heavy as
// "small" and dragged it to the Wayfinder, a stationary Watch Lamp too. A foe with speed 0 cannot walk home, so on leash
// reset it stayed in reset (evading, immune) for good and the Watchtower at 19 never cleared (Grapple Skirmisher, seed 13,
// done/lampyank.md). Now a foe that never moves is never pulled: she is pulled to it instead, as to a heavy foe.
import { assert, castNow, stepN } from './_fixtures.mjs';
import { fixtureContent } from './_fixtures.mjs';
import { createWorld } from '../../src/sim/index.js';
import { buildContent } from '../../src/data/maps/index.js';
import { MOBS } from '../../src/data/mobs.js';

const SUB = 16, TILE = 256;
const CONTENT = buildContent();
const tests = [];
const T = (name, fn) => tests.push({ name: `lampyank: ${name}`, fn });
const dpx = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / SUB;
const aura = (e, id) => e.auras.find((a) => a.id === id);

/** A level 18 Builds 2 Wayfinder who knows Grapple Line (wearing `wear`), with one foe `tpl` at tile (16, 15). */
function H(tpl, { wear = [] } = {}) {
  const content = { ...fixtureContent({ builds2: true, items: CONTENT.items }), classGear: CONTENT.classGear, armorTypes: CONTENT.armorTypes };
  content.mobs = { ...content.mobs, watch_lamp: { ...MOBS.watch_lamp, id: 'watch_lamp' } };
  const world = createWorld({ seed: 3, content });
  const pid = world.addPlayer({ name: 'Tester', cls: 'wayfinder', zone: 'arena', x: 10, y: 15, level: 18, gearMode: 'design' });
  const p = world.get(pid), C = world.internals;
  C.prog.learn(p, 'wayfinder_grapple_line');
  p.build.firstKill = true;
  if (wear.length) {
    p.gearMode = null; p.equip = {};
    for (const id of wear) { const d = CONTENT.items[id]; p.equip[d.slot] = { item: id, inst: { ilvl: d.level, rarity: d.rarity, affixes: [] } }; }
  }
  C.data.forget(p.id); C.stats.recalc(p);
  p.hp = p.hpMax; p.res.cur = p.res.max;
  const m = world.get(world.spawnMob({ mob: tpl, zone: 'arena', x: 16, y: 15, wander: 0 }));
  world.enqueue(pid, { t: 'target', id: m.id });
  world.step();
  return { world, pid, p, m, home: { x: m.x, y: m.y }, x0: p.x };
}
const grapple = (h) => { castNow(h.world, h.pid, 'wayfinder_grapple_line', h.m.id); stepN(h.world, 12); };
const offHome = (h) => Math.hypot(h.m.x - h.home.x, h.m.y - h.home.y) / SUB;

T('Grapple Line never pulls a stationary Watch Lamp off its post; she is pulled to it, and it leashes home', () => {
  const h = H('watch_lamp');
  grapple(h);
  assert(offHome(h) < 1, `the lamp stayed on its post (${offHome(h).toFixed(1)} px off)`);
  assert(h.p.x - h.x0 > 3 * TILE && dpx(h.p, h.m) <= 30, `she went to the lamp (${dpx(h.p, h.m).toFixed(0)} px)`);
  // she runs far off: the lamp leashes, and it is idle at home after, not stuck in reset
  h.p.x = h.home.x + 40 * TILE;
  stepN(h.world, 400);
  assert(h.m.ai.mode !== 'reset' && offHome(h) < 1, `lamp not stuck in reset (${h.m.ai.mode}, ${offHome(h).toFixed(1)} px off)`);
});

T('The Far Tether (anything but a boss is small) still never pulls or roots a Watch Lamp', () => {
  const h = H('watch_lamp', { wear: ['far_tether_bow'] });
  grapple(h);
  assert(offHome(h) < 1, `the lamp stayed on its post (${offHome(h).toFixed(1)} px off)`);
  assert(!aura(h.m, 'lg_far_tether_root'), 'not rooted');
  assert(dpx(h.p, h.m) <= 30, 'she went to it');
});

T('Other targets as before: a plain foe comes to her; a heavy and an elite foe pull her; the Far Tether drags a heavy one', () => {
  const plain = H('dummy_15'); grapple(plain);
  assert(dpx(plain.p, plain.m) <= 30 && Math.abs(plain.p.x - plain.x0) < TILE / 2, 'plain foe pulled to her');
  for (const tpl of ['heavy_15', 'elite_14']) {
    const h = H(tpl); grapple(h);
    assert(h.p.x - h.x0 > 3 * TILE && dpx(h.p, h.m) <= 30, `${tpl} pulls her to it (she moved ${((h.p.x - h.x0) / SUB).toFixed(0)} px)`);
  }
  const ft = H('heavy_15', { wear: ['far_tether_bow'] }); grapple(ft);
  assert(offHome(ft) > 3 * 16 && aura(ft.m, 'lg_far_tether_root'), 'Far Tether drags and roots the heavy foe');
});

export { tests };
