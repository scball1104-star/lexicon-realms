// BACKLOG 219, the Long Descent, slice 1 (src/data/descent.js, src/sim/descent.js, carveFloor in src/data/rift.js): one
// stored run seed makes the whole run (floors, foes, chests and what is in them), so the same seed and class give the same
// run and two seeds differ; floor 1 of one seed is pinned (a generator change must bump DESCENT_VERSION); every floor can
// be walked from its arrival to the stair and to each chest; the door spot is open ground; a chest is chosen by walking up
// to it and the other two shut; the stair raises the run hero toward level 7 by floor 4; the floor 5 boss opens the way
// to a safe landing; falling or leaving ends the run. Slice 2: floors 6 to 10 are the Bone Floors (the Wethers' Barrow's
// foes, the second boss on 10), the floor 5 landing's stair leads on and the floor 10 landing's is shut. The save side is
// in descent_save.test.mjs; Deepfound, carrying in, keepsakes and the depth mark in descent_drop.test.mjs.
import { assert, eq, walkPath, tilePath } from './_helpers.mjs';
import { createWorld } from '../../src/sim/world.js';
import { buildContent } from '../../src/data/maps/index.js';
import { hashSeed } from '../../src/sim/rng.js';
import { DESCENT_RULES, DESCENT_VERSION, DESCENT_TEXT, parseDescentId, lookFor } from '../../src/data/descent.js';
import { RIFT_LOOKS } from '../../src/data/rift.js';
import { DESCENT_WORDS, nearDoor } from '../../src/ui/descent_ui.js';

const C = buildContent();
const TILE = 256;
function cleanup() {   // floors made here leave the shared tables as they were for the next test file
  for (const id of Object.keys(C.zones)) if (parseDescentId(id)) delete C.zones[id];
  for (const id of Object.keys(C.dungeons)) if (C.dungeons[id] && C.dungeons[id].descent) delete C.dungeons[id];
}
// a 'killer' system (coop.test.mjs): a kill lands inside a step, so its events are that tick's, as in play
const todo = [];
function world(seed = 7) {
  return createWorld({ seed, content: { ...C, spawns: [], nightSpawns: [] }, day: 20444, systems: [{ id: 'killer', tick: (w) => { while (todo.length) todo.shift()(w); } }] });
}
const kill = (w, m, by) => { todo.push((ww) => ww.internals.combat.kill(m, by)); return w.step(); };
function runHero(w, cls = 'warden', seed = 123456) {
  const d = C.descent.door;
  const id = w.addPlayer({ name: 'Ash', cls, look: 0, level: 1, zone: d.zone, x: d.x, y: d.y });
  assert(w.descent.start(id, { seed, landing: 1 }), 'the run starts');
  const ev = w.step();
  return { id, e: w.get(id), ev };
}
const objs = (w, zid, kind) => w.state.ents.filter((o) => o.zone === zid && o.kind === 'object' && o.dsc && (!kind || o.dsc.kind === kind));
const at = (e) => [Math.floor(e.x / TILE), Math.floor((e.y - 1) / TILE)];
function flood(z, from) {
  const seen = new Set([from.join(',')]), q = [from];
  while (q.length) {
    const [x, y] = q.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const X = x + dx, Y = y + dy, k = `${X},${Y}`;
      if (X < 0 || Y < 0 || X >= z.w || Y >= z.h || seen.has(k) || z.collision[Y][X] !== '.') continue;
      seen.add(k); q.push([X, Y]);
    }
  }
  return seen;
}
function killAll(w, zid, by) { for (const m of w.state.ents) if (m.kind === 'mob' && m.zone === zid && !m.dead) todo.push((ww) => ww.internals.combat.kill(m, by)); return w.step(); }
// the floor's foes fall (the stair waits while the hero is fighting), then the hero stands on the stair
function toStair(w, e) { killAll(w, e.zone, e); for (let i = 0; i < 12 && e.inCombat; i++) w.step(); const s = objs(w, e.zone, 'stair')[0]; e.x = s.x; e.y = s.y; const ev = []; for (let i = 0; i < 4; i++) ev.push(...w.step()); return ev; }
const PIN = { id: 'dsc_2n9c_1', w: 76, h: 67, layout: 'd7518a46', foes: 5, rooms: 3,
  first: 'oil_blot:1:44,39', finds: 'gear_plate_hands:magic,keep:ks_worn_boots,gear_plate_hands:magic' };   // slice 1's chests 0 and 2 unchanged
const findKey = (x) => (x.kind === 'keep' ? `keep:${x.id}` : `${x.item}:${x.inst.rarity}`);
const FLOORS = Array.from({ length: DESCENT_RULES.floors }, (_, i) => i + 1);

export const tests = [
  {
    name: 'descent: one seed makes the run: same seed and class give the same floors, foes and chests; two seeds differ; floor 1 pinned',
    fn() {
      try {
        const plan = (w, seed, cls) => FLOORS.map((f) => { w.descent.ensure(C.descent.floorId(seed, f)); return JSON.stringify(w.descent.planOf(seed, cls, f)); });
        const a = plan(world(1), 123456, 'warden');
        cleanup();                                             // a second build from nothing: the zone maker again
        const C2 = buildContent();
        const w2 = createWorld({ seed: 99, content: { ...C2, spawns: [], nightSpawns: [] }, day: 1 });
        const b = FLOORS.map((f) => { w2.descent.ensure(C2.descent.floorId(123456, f)); return JSON.stringify(w2.descent.planOf(123456, 'warden', f)); });
        for (let f = 0; f < FLOORS.length; f++) eq(b[f], a[f], `floor ${f + 1}: the same seed gives the same floor on another world and content build`);
        const c = plan(world(1), 654321, 'warden');
        for (let f = 0; f < FLOORS.length; f++) assert(c[f] !== a[f], `floor ${f + 1}: two seeds give different floors`);
        const m = plan(world(1), 123456, 'mender');
        for (let f = 0; f < FLOORS.length; f++) {
          const A = JSON.parse(a[f]), M = JSON.parse(m[f]);
          eq(M.layout, A.layout, 'the class never changes the floor'); eq(M.foes.join(), A.foes.join(), 'nor the foes');
        }
        // the pin (a generator change must bump DESCENT_VERSION and this pin)
        eq(DESCENT_VERSION, 1, 'DESCENT_VERSION');
        const z = C.zones[PIN.id];
        assert(z, 'floor 1 of seed 123456 is dsc_2n9c_1');
        const p1 = JSON.parse(a[0]);
        eq(`${z.w}x${z.h}`, `${PIN.w}x${PIN.h}`, 'pinned size');
        eq((hashSeed(p1.layout) >>> 0).toString(16), PIN.layout, 'pinned layout');
        eq(p1.foes.length, PIN.foes, 'pinned foe count'); eq(p1.foes[0], PIN.first, 'pinned first foe');
        eq(p1.finds.map(findKey).join(), PIN.finds, 'pinned finds (slice 2: one chest of three holds a keepsake; the gear chests\' streams are slice 1\'s)');
        // one keepsake chest a floor, never the same keepsake twice in a run
        const ks = a.map((x) => JSON.parse(x).finds.filter((y) => y.kind === 'keep'));
        assert(ks.every((k) => k.length === DESCENT_RULES.keepChests), 'one keepsake chest on every floor');
        eq(new Set(ks.flat().map((k) => k.id)).size, FLOORS.length, 'ten different keepsakes on ten floors');
        eq(z.floorPlan.rooms.length, PIN.rooms, 'pinned rooms');
      } finally { cleanup(); }
    },
  },
  {
    name: 'descent: every floor 1 to 10 of 12 seeds is 3 or 4 rooms, its look\'s foes, the stair and each chest walkable and reachable, a boss on 5 and 10',
    fn() {
      try {
        const w = world(3);
        const bossesSeen = new Set();
        for (let s = 0; s < 12; s++) {
          const seed = (hashSeed(`seed${s}`) >>> 0);
          for (let f = 1; f <= DESCENT_RULES.floors; f++) {
            const id = C.descent.floorId(seed, f);
            w.descent.ensure(id);
            const z = C.zones[id];
            const n = z.floorPlan.rooms.length;
            assert(n >= DESCENT_RULES.rooms[0] && n <= DESCENT_RULES.rooms[1], `${id}: ${n} rooms`);
            const reach = flood(z, z.arrival);
            const ok = ([x, y], what) => { eq(z.collision[y][x], '.', `${id}: the ${what} is on open floor`); assert(reach.has(`${x},${y}`), `${id}: the ${what} is reachable`); };
            ok(z.descent.stair, 'stair');
            z.descent.chests.forEach((c, k) => ok(c, `chest ${k}`));
            const bosses = z.spawns.filter((sp) => sp.boss);
            const DL = lookFor(f), look = RIFT_LOOKS[DL.look];
            eq(z.kind, look.kind, `${id}: the ${f <= 5 ? 'Root' : 'Bone'} Floors look`);
            for (const sp of z.spawns) {
              assert([...(DL.trash || look.trash), ...(DL.guardians || look.guardians)].includes(sp.mob), `${id}: ${sp.mob} is a ${f <= 5 ? 'Root' : 'Bone'} Floors foe`);
              assert(C.mobs[sp.mob], `${id}: ${sp.mob} exists`);
              assert(reach.has(`${sp.x},${sp.y}`), `${id}: ${sp.mob} can be reached`);
            }
            if (f === 5 || f === 10) { eq(bosses.length, 1, `${id}: one boss`); eq(bosses[0].level, DESCENT_RULES.bossLevel[f], 'the boss level'); bossesSeen.add(bosses[0].mob); }
            else eq(bosses.length, 0, `${id}: no boss`);
            for (const sp of z.spawns) if (!sp.boss) assert(sp.level >= DESCENT_RULES.foeLevel[f] && sp.level <= DESCENT_RULES.foeLevel[f] + 1, `${id}: foe level ${sp.level}`);
          }
          // the landings
          for (const lf of [5, 10]) {
            const L = C.descent.landingId(seed, lf);
            w.descent.ensure(L);
            const lz = C.zones[L];
            eq(lz.spawns.length, 0, 'no foes on the landing');
            assert(flood(lz, lz.arrival).has(lz.descent.stair.join(',')), 'the landing stair is reachable');
            eq(lz.descent.shut, lf === 10, `the floor ${lf} landing's stair ${lf === 10 ? 'is shut' : 'leads on'}`);
          }
        }
        assert(bossesSeen.size >= 4, `the bosses vary by seed: ${[...bossesSeen].join()}`);
      } finally { cleanup(); }
    },
  },
  {
    name: 'descent: the door is open ground beside the Barrow doorway, apart from every dungeon door card, and only a hero there sees it',
    fn() {
      const d = C.descent.door;
      assert(d && d.zone === C.worldId, 'the door is on the world map');
      const z = C.zones[d.zone];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) eq(z.collision[d.y + dy][d.x + dx], '.', 'the door and the tiles round it are open');
      assert(Math.max(Math.abs(d.x - d.barrow[0]), Math.abs(d.y - d.barrow[1])) <= 8, 'beside the Barrow doorway');
      for (const o of z.doors) assert(Math.max(Math.abs(d.x - o.out[0]), Math.abs(d.y - o.out[1])) > 3 + C.descent.rules.doorTiles, `never with ${o.id}'s door card`);
      const me = (tx, ty, zone = d.zone) => ({ zone, x: tx * 16 + 8, y: ty * 16 + 15 });
      assert(nearDoor(d, me(d.x, d.y), 2), 'at the door');
      assert(nearDoor(d, me(d.x + 2, d.y - 1), 2), 'two tiles off');
      assert(!nearDoor(d, me(d.x + 3, d.y), 2), 'three tiles off is too far');
      assert(!nearDoor(d, me(d.x, d.y, 'willowmere'), 2), 'another zone');
    },
  },
  {
    name: 'descent: the run hero walks up to a chest, takes it (worn at once), the other two shut; the finds come from the seed',
    fn() {
      try {
        const w = world(5);
        const { id, e, ev } = runHero(w, 'warden', 123456);
        eq(e.zone.split('#')[0], 'dsc_2n9c_1', 'on floor 1');
        assert(ev.some((x) => x.type === 'zone' && x.to === e.zone), 'the zone event arrives on the next step (the loading card)');
        assert(ev.some((x) => x.type === 'descent' && x.kind === 'start'), 'the start event');
        const chests = objs(w, e.zone, 'chest');
        eq(chests.length, 3, 'three chests');
        eq(objs(w, e.zone, 'stair').length, 1, 'one stair');
        const want = w.descent.findsOf(123456, 1, 'warden');
        chests.forEach((c, k) => eq(findKey(c.dsc.find), findKey(want[k]), `chest ${k} holds the seed's find`));
        const G = want.findIndex((x) => x.kind === 'gear');   // a gear chest (one of the three holds a keepsake)
        // far away: no chest card, and a take is refused
        const far = w.descent.hudOf(e);
        eq(far.chest, null, 'no chest card from the arrival');
        w.enqueue(id, { t: 'interact', id: chests[G].id });
        assert(w.step().some((x) => x.type === 'interact_fail' && x.reason === 'range'), 'out of reach');
        // walk up to chest 1 (a real walk: the floor's own path)
        const z = C.zones[e.zone.split('#')[0]];
        const goal = z.descent.chests[G];
        killAll(w, e.zone, e);
        const path = tilePath(z, at(e), (x, y) => x === goal[0] && y === goal[1] + 1);
        assert(path, 'a path to the chest');
        assert(walkPath(w, id, path, 6000).done, 'walked to the chest');
        const h = w.descent.hudOf(e);
        assert(h.chest && h.chest.id === chests[G].id && h.chest.choosing, 'the near chest shows its card');
        assert(h.chest.find.name && h.chest.find.slot, 'the card names the find and its slot');
        w.enqueue(id, { t: 'interact', id: chests[G].id });
        const ev2 = w.step();
        assert(ev2.some((x) => x.type === 'descent' && x.kind === 'find'), 'found');
        eq(ev2.filter((x) => x.type === 'despawn' && x.reason === 'shut').length, 2, 'the other two shut');
        const slot = C.items[want[G].item].slot;
        eq(e.equip[slot] && e.equip[slot].item, want[G].item, 'worn at once');
        w.enqueue(id, { t: 'interact', id: chests[G].id });
        assert(w.step().some((x) => x.type === 'descent_fail' && x.reason === 'taken'), 'one find per floor');
        const h2 = w.descent.hudOf(e);
        assert(h2.chest && h2.chest.taken && !h2.chest.choosing, 'the card says it was taken');
      } finally { cleanup(); }
    },
  },
  {
    name: 'descent: the stair lifts the run hero to 3, 5, 7, 8 on floors 2 to 5 and 9 to 13 on 6 to 10; each boss opens the way to its landing; the floor 10 landing is shut',
    fn() {
      try {
        const w = world(9);
        const { id, e } = runHero(w, 'scribe', 424242);
        const seen = [];
        for (let f = 2; f <= 5; f++) {
          const ev = toStair(w, e);
          const fe = ev.find((x) => x.type === 'descent' && x.kind === 'floor');
          assert(fe && fe.floor === f, `went down to floor ${f}`);
          seen.push(e.level);
          eq(e.hp, e.hpMax, 'healed on the stair');
        }
        eq(seen.join(), '3,5,7,8', 'levels by floor');
        assert(e.level >= 7 && e.descent.deepest === 5, 'about level 7 by floor 4');
        eq(objs(w, e.zone, 'stair').length, 0, 'floor 5: no stair until the boss falls');
        const boss = w.state.ents.find((m) => m.kind === 'mob' && m.zone === e.zone && m.spawn && m.spawn.boss);
        assert(boss, 'the boss is there');
        const ev = kill(w, boss, e);
        assert(ev.some((x) => x.type === 'descent' && x.kind === 'boss'), 'the boss event');
        eq(objs(w, e.zone, 'chest').length, 3, 'three chests after the boss');
        assert(!ev.some((x) => x.type === 'loot'), 'no dungeon loot in a run (the finds are the run seed\'s)');
        killAll(w, e.zone, e);
        const ev2 = toStair(w, e);
        assert(ev2.some((x) => x.type === 'descent' && x.kind === 'landing' && !x.resumed), 'the landing');
        assert(w.descent.hudOf(e).landing, 'the HUD knows');
        eq(w.state.ents.filter((m) => m.kind === 'mob' && m.zone === e.zone).length, 0, 'no foes on the landing');
        const st5 = objs(w, e.zone, 'stair')[0];
        assert(st5 && !st5.dsc.shut, 'the floor 5 landing stair leads on');
        // on through the Bone Floors
        const seen2 = [];
        for (let f = 6; f <= 10; f++) {
          const ev3 = toStair(w, e);
          const fe = ev3.find((x) => x.type === 'descent' && x.kind === 'floor');
          assert(fe && fe.floor === f, `went down to floor ${f}`);
          seen2.push(e.level);
          eq(C.zones[e.zone.split('#')[0]].kind, 'dungeon', `floor ${f}: old stone halls`);
        }
        eq(seen2.join(), '9,10,11,12,13', 'levels by floor 6 to 10');
        const boss10 = w.state.ents.find((m) => m.kind === 'mob' && m.zone === e.zone && m.spawn && m.spawn.boss);
        assert(boss10 && DESCENT_RULES && lookFor(10).guardians.includes(boss10.template), 'the second boss: one of the Wethers\' Barrow\'s');
        kill(w, boss10, e);
        killAll(w, e.zone, e);
        assert(toStair(w, e).some((x) => x.type === 'descent' && x.kind === 'landing' && x.floor === 10), 'the floor 10 landing');
        const st = objs(w, e.zone, 'stair')[0];
        assert(st && st.dsc.shut, 'the floor 10 landing stair is shut');
        e.x = st.x; e.y = st.y + 100;
        w.enqueue(id, { t: 'interact', id: st.id });
        assert(w.step().some((x) => x.type === 'descent_fail' && x.reason === 'not_yet'), 'deeper floors are the next piece');
        eq(e.descent.floor, 10, 'still on 10');
        eq(e.descent.deepest, 10, 'deepest 10');
      } finally { cleanup(); }
    },
  },
  {
    name: 'descent: a run hero who falls ends the run once; one who is anywhere but the floors has walked out',
    fn() {
      try {
        const w = world(11);
        const { e } = runHero(w, 'wayfinder', 77);
        const ev = kill(w, e, null);
        eq(ev.filter((x) => x.type === 'descent' && x.kind === 'end').length, 1, 'one end');
        eq(e.descent.over, 'fell', 'fell');
        for (let i = 0; i < 4; i++) assert(!w.step().some((x) => x.type === 'descent' && x.kind === 'end'), 'never twice');
        const w2 = world(12);
        const r = runHero(w2, 'inkblade', 78);
        r.e.zone = C.worldId;   // moved off the floors by anything at all
        const ev2 = [...w2.step(), ...w2.step()];
        assert(ev2.some((x) => x.type === 'descent' && x.kind === 'end' && x.reason === 'out'), 'walked out');
      } finally { cleanup(); }
    },
  },
  {
    name: 'descent: foes on the floors use the run tuning and give no loot; the run is never started twice on one hero',
    fn() {
      try {
        const w = world(13);
        const { id, e } = runHero(w, 'mender', 5150);
        const m = w.state.ents.find((x) => x.kind === 'mob' && x.zone === e.zone);
        assert(m, 'a foe');
        assert(!w.descent.start(id, { seed: 1, landing: 1 }), 'a second start is refused');
        const ev = kill(w, m, e);
        assert(!ev.some((x) => x.type === 'loot' && x.id === e.id), 'no loot drop from a run foe');
      } finally { cleanup(); }
    },
  },
  {
    name: 'descent: the cards\' words are plain (no em dashes) and every floor name and line is there',
    fn() {
      const all = [];
      for (const v of Object.values(DESCENT_WORDS)) all.push(typeof v === 'function' ? v(3, true) : v);
      for (const v of Object.values(DESCENT_TEXT)) all.push(typeof v === 'function' ? v(5, true) : v);
      for (const s of all) { assert(typeof s === 'string' && s.length, 'a line'); assert(!s.includes('\u2014'), `no em dash: ${s}`); }
    },
  },
];
