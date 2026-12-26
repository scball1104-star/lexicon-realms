// Summons stand apart (BACKLOG 224 and 240, the summons part; lanes petspace 2026-12-24 and summons 2026-12-25). Two Iron Muster fighters read as one and
// summons stood inside the hero: at rest every pet walked to one spot 20 px from its owner, so a pet called on her never
// moved off her. src/sim/combat.js petTick: each summon at rest has its own place beside and behind its owner (REST_PLACES),
// an Ashsworn called back with its friend's id parity takes the other side of the foe; petsGiveWay: summons give way to
// each other (walkers to walkers, fliers to fliers), never to or from a foe or a hero (foe spacing waits on a balance call).
import { createWorld, restoreWorld } from '../../src/sim/world.js';
import { buildContent } from '../../src/data/maps/index.js';
import { assert, eq, duelWorld, addMob, stepN, castNow, placePx } from './_fixtures.mjs';

const CONTENT = buildContent();
const MUSTER = 'warden_iron_muster', ASH = 'warden_ashsworn', LW = 'scribe_living_words', HOUND = 'scribe_ink_hound';
const SK = 'wayfinder_sand_kestrel', BIRD = 'wayfinder_kestrel';
const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / 16;
const mine = (w, pid, tpl) => w.state.ents.filter((o) => o.kind === 'object' && o.owner === pid && o.template === tpl);
const hardy = (e) => { e.hp = e.hpMax = 1e7; };
const APART = 10;   // px between two summons' centres: two bodies, not one
const free = (w, p) => { for (let i = 0; i < 400 && (w.tick < p.gcdUntil || p.cast); i++) w.step(); };
const castDone = (w, pid, ab) => { const p = w.get(pid); free(w, p); p.cd[ab] = 0; p.res.cur = p.res.max; castNow(w, pid, ab); for (let i = 0; i < 200 && p.cast; i++) w.step(); };

/** A fixture hero at px (480, 240) with her two summons out (one Iron Muster, or Living Words twice). */
function two(cls, ab, tpl) {
  const D = duelWorld({ cls, level: 15, learnAll: false, builds2: true });
  D.C.prog.learn(D.p, ab); placePx(D.p, 480, 240); stepN(D.world, 2);
  for (let i = 0; i < (ab === MUSTER ? 1 : 2); i++) castDone(D.world, D.pid, ab);
  stepN(D.world, 80);
  const pets = mine(D.world, D.pid, tpl);
  eq(pets.length, 2, `${tpl}: two out`);
  return { ...D, w: D.world, pets };
}
/** A hardy foe she targets and that fights her. */
function fight(D, x = 34, y = 15) {
  const m = addMob(D.w, 'brute_12', x, y); hardy(m); hardy(D.p);
  D.w.enqueue(D.pid, { t: 'target', id: m.id }); D.C.ai.engage(m, D.p, false);
  return m;
}
const restApart = (D, what) => {
  const [a, b] = mine(D.w, D.pid, D.pets[0].template);
  assert(d(a, b) >= APART, `${what}: ${d(a, b).toFixed(1)} px apart`);
  assert(d(a, D.p) >= APART && d(b, D.p) >= APART, `${what}: off their owner (${d(a, D.p).toFixed(1)}, ${d(b, D.p).toFixed(1)} px)`);
};

export const tests = [
  { name: 'petspace: two Iron Muster fighters stand apart at rest and off the Warden, apart in a fight, and one called back with its friend\'s id parity takes the other side', fn() {
    const D = two('warden', MUSTER, ASH);
    restApart(D, 'at rest');
    const m = fight(D);
    const hit = new Set();
    stepN(D.w, 160, (ev) => { for (const e of ev) if (e.type === 'damage' && e.dst === m.id) hit.add(e.src); });
    const [a, b] = D.pets;
    assert(d(a, b) >= APART, `in the fight ${d(a, b).toFixed(1)} px apart`);
    assert(hit.has(a.id) && hit.has(b.id), 'both fighters land blows');
    b.id = a.id + 2;   // a fighter called back after a fall can get its friend's id parity
    stepN(D.w, 60);
    assert(d(a, b) >= 20, `same parity: ${d(a, b).toFixed(1)} px apart, one each side of the foe`);
  } },
  { name: 'petspace: two Ink Hounds stand apart at rest and off the Scribe, and apart in a fight, where both still bite', fn() {
    const D = two('scribe', LW, HOUND);
    restApart(D, 'at rest');
    const m = fight(D);
    const hit = new Set();
    stepN(D.w, 200, (ev) => { for (const e of ev) if (e.type === 'damage' && e.dst === m.id) hit.add(e.src); });
    const [a, b] = D.pets;
    assert(d(a, b) >= APART, `in the fight ${d(a, b).toFixed(1)} px apart`);
    assert(hit.has(a.id) && hit.has(b.id), 'both hounds bite');
  } },
  { name: 'petspace: at rest the summons keep their places when she turns, and take new ones behind her when she walks', fn() {
    const D = two('scribe', LW, HOUND);
    const at = D.pets.map((o) => [o.x, o.y].join()).join('|');
    D.p.dir = 'left'; stepN(D.w, 20);
    eq(D.pets.map((o) => [o.x, o.y].join()).join('|'), at, 'a turn on the spot moves nobody');
    D.w.enqueue(D.pid, { t: 'move', dx: 1, dy: 0 }); stepN(D.w, 30); D.w.enqueue(D.pid, { t: 'move', dx: 0, dy: 0 }); stepN(D.w, 60);
    assert(D.pets.every((o) => o.x < D.p.x), `walking right, they follow behind: ${D.pets.map((o) => ((o.x - D.p.x) / 16).toFixed(1))}`);
    restApart(D, 'after the walk');
  } },
  { name: 'petspace: the Sand Kestrel perches beside the Wayfinder, not on her; it gives way to no foe and no foe to it', fn() {
    const W = duelWorld({ cls: 'wayfinder', level: 15, learnAll: false, builds2: true });
    W.C.prog.learn(W.p, SK); placePx(W.p, 480, 240); stepN(W.world, 2);
    castDone(W.world, W.pid, SK); stepN(W.world, 80);
    const [k] = mine(W.world, W.pid, BIRD);
    assert(k, 'a kestrel');
    assert(d(k, W.p) >= APART, `beside her: ${d(k, W.p).toFixed(1)} px`);
    const m = addMob(W.world, 'brute_10', 34, 15); placePx(m, k.x / 16, k.y / 16); m.ai.mode = 'combat';
    m.ai.target = null;
    const at = [k.x, k.y, m.x, m.y].join();
    W.C.combat.tickWorld();
    eq([k.x, k.y, m.x, m.y].join(), at, 'a foe on the kestrel\'s spot: neither is moved by the other');
  } },
  { name: 'petspace: a world saved mid-fight goes on the same after a restore, summons apart (two Ashsworn, two Ink Hounds)', fn() {
    for (const [cls, ab, tpl] of [['warden', MUSTER, ASH], ['scribe', LW, HOUND]]) {
      const run = () => { const D = two(cls, ab, tpl); fight(D); stepN(D.w, 40); return D; };
      const a = run(), b = run();
      eq(a.w.hash(), b.w.hash(), `${tpl}: deterministic`);
      const c = restoreWorld(a.w.serialize(), a.content);
      stepN(a.w, 80); stepN(c, 80);
      eq(a.w.hash(), c.hash(), `${tpl}: same after the restore`);
      const [x, y] = mine(c, a.pid, tpl);
      assert(d(x, y) >= APART, `${tpl} restored: ${d(x, y).toFixed(1)} px apart`);
    }
  } },
  { name: 'petspace: a hero saved with two Ink Hounds or two Ashsworn out loads with both back, apart and off her', fn() {
    const W = () => createWorld({ seed: 5, content: { ...CONTENT, spawns: [], nightSpawns: [] } });
    const spec = (cls, known) => ({ name: 'Tess', cls, level: 20, gearMode: 'design', known, zone: 'world', x: 160, y: 120 });
    for (const [cls, ab, tpl] of [['scribe', LW, HOUND], ['warden', MUSTER, ASH]]) {
      const w = W(), pid = w.addPlayer(spec(cls, [ab]));
      stepN(w, 25);
      for (let i = 0; i < (ab === MUSTER ? 1 : 2); i++) castDone(w, pid, ab);
      stepN(w, 80);
      eq(mine(w, pid, tpl).length, 2, `${tpl}: two out`);
      const save = JSON.parse(JSON.stringify({ ...w.saveFields(pid), known: w.get(pid).known, bar: w.get(pid).bar }));
      const v = W(), id = v.addPlayer({ ...spec(cls, save.known), ...save });
      stepN(v, 80);
      const back = mine(v, id, tpl), p = v.get(id);
      eq(back.length, 2, `${tpl}: both back`);
      assert(d(back[0], back[1]) >= APART, `${tpl} after the load: ${d(back[0], back[1]).toFixed(1)} px apart`);
      assert(back.every((o) => d(o, p) >= APART), `${tpl} after the load: off her`);
    }
  } },
];
