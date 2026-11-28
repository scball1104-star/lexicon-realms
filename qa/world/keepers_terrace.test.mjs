// Keepers' Terrace (cap 40, stage 2, 2026-11-28; D:/LQOnline/stage2/BRIEF_cap40_terrace_stacks.md sections 1 to 3, Scott
// approved it with every default): the zone's shape (144 x 96, a field you can ride, style `cloister`, the brief's areas),
// both stiles (the Keepers' Stile from the moor at level 35, the Millrace Stile at 35 after Pages to the East), the
// kite to the Lower Cloister, the root clock (side paths only, 3 minutes shut and 2 open, the chime 10 s before, the
// nudge, the sim and render rules agree), the camps, and the Stacks door. Sim only, on the real content (a cap 40 copy
// where a hero past 35 is needed: qa/world/_cap40.mjs).
import { assert, eq, content, reachable } from './_harness.mjs';
import { content40, contentOnly, run, noDash } from './_cap40.mjs';
import { createWorld } from '../../src/sim/index.js';
import { ZONES } from '../../src/data/maps/index.js';
import { reach } from '../../tools/maps/kit.mjs';
import { rootAt as simRoot } from '../../src/sim/realm_mech.js';
import { rootAt as drawRoot } from '../../src/data/realm_cycles.js';
import { flightRoute } from '../../src/data/travel.js';
import { zoneGate } from '../../src/sim/gates.js';
import { KT_NPCS, KT_TRAVEL_NPCS, TERRACE_MIN_LEVEL } from '../../src/data/terrace.js';
import { W, H, STILE_MOOR, STILE_MILL, STACKS_DOOR, WALL_A, WALL_B, CLOISTER, HUB, ROOT_GATES, CAMPS, RING, DIAL } from '../../tools/maps/zone_keepers_terrace.mjs';
import { STILE } from '../../tools/maps/zone_millrace.mjs';

const TILE = 256, SUB = 16;
const tileOf = (e) => [Math.floor(e.x / TILE), Math.floor((e.y - 1) / TILE)];
const put = (e, zone, tx, ty) => { e.zone = zone; e.x = tx * TILE + TILE / 2; e.y = (ty + 1) * TILE - SUB; };
/** Walk a hero one way for n ticks (the real move command). */
function walk(w, id, dx, dy, n) { w.enqueue(id, { t: 'move', dx, dy }); const ev = run(w, n, (e) => e.type === 'zone' && e.id === id); w.enqueue(id, { t: 'stop' }); run(w, 1); return ev; }

export const tests = [
  {
    name: 'keepers terrace: its own outdoor zone, 144 x 96, field, mounts, levels 35 to 40, style cloister; the brief`s areas, a safe hub, five lanterns',
    fn() {
      const Z = ZONES.keepers_terrace;
      assert(Z, 'the zone');
      eq(`${Z.w}x${Z.h}`, `${W}x${H}`); eq(`${W}x${H}`, '144x96');
      eq(Z.kind, 'field'); eq(Z.mounts, true); eq(Z.style, 'cloister'); eq(Z.music, 'high_moor'); eq(Z.levels.join(), '35,40');
      const names = new Set(Z.areas.filter((a) => a.banner !== false).map((a) => a.name));
      for (const n of ['The Lower Cloister', 'The Hour Garden', 'The High Beds', 'The Crossing Yard', 'The Balustrade', 'The Lower Beds']) assert(names.has(n), `area ${n}`);
      const hub = Z.areas.find((a) => a.id === 'kt_cloister');
      assert(hub.safe, 'the cloister is safe');
      eq(Z.lanterns.length, 5, 'five lanterns');
      const ok = reachable('keepers_terrace');
      for (const l of Z.lanterns) assert(ok(l.x, l.y), `lantern ${l.id} reachable`);
      for (const a of Z.areas) for (const lv of a.levels) assert(lv >= 35 && lv <= 40, `${a.id} levels ${a.levels}`);
      assert(Z.flavour && noDash(Z.flavour), 'a loading line');
      // the hub: Hollis by his board, the inn, the kitemaster, the lantern and the chime post inside the cloister's box
      const C = content();
      const npc = (t) => C.spawns.find((s) => s.npc === t && s.zone === 'keepers_terrace');
      for (const t of ['kt_hollis', 'kt_vendor', 'kt_ward', 'kt_innkeeper', 'kt_kitemaster']) { const s = npc(t); assert(s && ok(s.x, s.y), `${t} placed and reachable`); }
      const h = npc('kt_hollis');
      assert(Math.hypot(h.x - HUB.board[0], h.y - HUB.board[1]) <= 3, 'Hollis stands by his board');
      const [lx, ly] = HUB.lantern;
      assert(lx > CLOISTER.x0 && lx < CLOISTER.x1 && ly > CLOISTER.y0 && ly < CLOISTER.y1, 'the lantern in the courtyard');
      for (const n of [...Object.values(KT_NPCS), ...Object.values(KT_TRAVEL_NPCS)]) for (const t of n.talk) assert(noDash(t), `${n.id}: no dashes`);
    },
  },
  {
    name: 'keepers terrace: the Keepers` Stile on the moor is a level 35 gate (the closed hook is gone): 34 is held at the roots, 35 walks in and back out',
    fn() {
      const C = content40(), Wd = C.zones.world;
      assert(!Wd.hooks.some((h) => h.to === 'x1_terrace' && h.region === 'moor'), 'the moor`s closed hook is gone');
      assert(Wd.hooks.some((h) => h.to === 'x1_terrace' && h.region === 'valley'), 'the valley cleft stays closed (decision 4)');
      const j = Wd.joins.find((x) => x.to === 'keepers_terrace');
      assert(j && j.minLevel === TERRACE_MIN_LEVEL, 'the stile join, level 35');
      eq(`${j.tx},${j.ty}`, STILE_MOOR.arrive.join(), 'it lands by the balustrade');
      eq(zoneGate(C.zones, 'keepers_terrace'), 35, 'the zone`s gate is 35');
      const w = createWorld({ seed: 3, content: contentOnly() });
      const lo = w.addPlayer({ name: 'Lo', cls: 'warden', zone: 'world', x: j.x - 2, y: j.y + 1, level: 34 });
      const ev = walk(w, lo, 1, 0, 60);
      eq(w.get(lo).zone, 'world', 'level 34 stays on the moor');
      assert(ev.some((e) => e.type === 'door_locked' && e.door === 'keepers_terrace' && e.need === 35), 'told why');
      const hi = w.addPlayer({ name: 'Hi', cls: 'warden', zone: 'world', x: j.x - 2, y: j.y + 1, level: 35 });
      walk(w, hi, 1, 0, 60);
      const p = w.get(hi);
      eq(p.zone, 'keepers_terrace', 'level 35 crosses');
      eq(tileOf(p).join(), STILE_MOOR.arrive.join(), 'by the balustrade');
      walk(w, hi, -1, 0, 60);
      eq(p.zone, 'world', 'and back out the stile');
      eq(tileOf(p).join(), STILE_MOOR.back.join(), 'onto the moor, by the stile');
    },
  },
  {
    name: 'keepers terrace: the Millrace Stile opens at 35 after Pages to the East; a hero without it is told so; the stile lands below the cloister',
    fn() {
      const C = content40();
      const j = C.zones.millrace.joins.find((x) => x.to === 'keepers_terrace');
      assert(j && j.minLevel === 35 && j.needs === 'mr_pages_to_the_east' && noDash(j.notYet), 'the stile join: 35 and the Millrace`s last quest');
      eq(`${j.x},${j.y}`, `${STILE.x},${STILE.y}`);
      const w = createWorld({ seed: 4, content: contentOnly() });
      const at = [STILE.x - 3, STILE.y + 1];
      const a = w.addPlayer({ name: 'NoPages', cls: 'mender', zone: 'millrace', x: at[0], y: at[1], level: 35 });
      const ev = walk(w, a, 1, 0, 60);
      eq(w.get(a).zone, 'millrace', 'without Pages to the East the roots stay');
      assert(ev.some((e) => e.type === 'mob_emote' && /roots/.test(e.text)), 'told why');
      const lo = w.addPlayer({ name: 'Lo', cls: 'mender', zone: 'millrace', x: at[0], y: at[1], level: 34, questsDone: ['mr_pages_to_the_east'] });
      walk(w, lo, 1, 0, 60);
      eq(w.get(lo).zone, 'millrace', 'level 34 stays');
      const b = w.addPlayer({ name: 'Pages', cls: 'mender', zone: 'millrace', x: at[0], y: at[1], level: 35, questsDone: ['mr_pages_to_the_east'] });
      walk(w, b, 1, 0, 60);
      const p = w.get(b);
      eq(p.zone, 'keepers_terrace', 'with it, level 35 crosses');
      eq(tileOf(p).join(), STILE_MILL.arrive.join(), 'below the cloister');
      walk(w, b, 0, 1, 60);
      eq(p.zone, 'millrace', 'and back to the mill');
      eq(tileOf(p).join(), STILE.arrive.join(), 'on the stile spur');
    },
  },
  {
    name: 'keepers terrace: talking to Lark unlocks the Lower Cloister; from Ferrick`s Mill, Thornfold and the Ridge Path it flies there for a level 35 hero, not below',
    fn() {
      const C = content40();
      const pt = C.travel.flight.points.lower_cloister;
      assert(pt && pt.zone === 'keepers_terrace' && pt.minLevel === 35, 'the point');
      for (const from of ['ferricks_mill', 'thornfold', 'ridge_path']) {
        const r = flightRoute(from, 'lower_cloister');
        assert(r && r.legs.length, `a route from ${from}`);
        eq(r.legs[r.legs.length - 1].zone, 'keepers_terrace', `${from}: the last leg is the Terrace`);
      }
      const w = createWorld({ seed: 5, content: contentOnly() });
      const id = w.addPlayer({ name: 'Kite', cls: 'scribe', zone: 'keepers_terrace', x: pt.land[0], y: pt.land[1], level: 35, gold: 100 });
      const lark = w.state.ents.find((e) => e.kind === 'npc' && e.template === 'kt_kitemaster');
      w.enqueue(id, { t: 'interact', id: lark.id }); run(w, 2);
      assert((w.get(id).flights || []).includes('lower_cloister'), 'unlocked');
      const lo = w.addPlayer({ name: 'Lo', cls: 'scribe', zone: 'world', x: 82, y: 136, level: 34, gold: 100, flights: ['thornfold', 'lower_cloister'] });
      const ev = (() => { const fm = w.state.ents.find((e) => e.kind === 'npc' && e.template === 'fm_thornfold'); w.enqueue(lo, { t: 'fly', npc: fm.id, to: 'lower_cloister' }); return run(w, 3); })();
      assert(ev.some((e) => e.type === 'flight_fail' && e.reason === 'dest_level'), 'level 34 is refused');
      const hi = w.addPlayer({ name: 'Hi', cls: 'scribe', zone: 'world', x: 82, y: 136, level: 35, gold: 100, flights: ['thornfold', 'lower_cloister'] });
      const fm = w.state.ents.find((e) => e.kind === 'npc' && e.template === 'fm_thornfold');
      w.enqueue(hi, { t: 'fly', npc: fm.id, to: 'lower_cloister' });
      run(w, 20 * 120, (evs) => evs.type === 'flight_end');
      const p = w.get(hi);
      eq(p.zone, 'keepers_terrace', 'flew to the Terrace');
      eq(tileOf(p).join(), pt.land.join(), 'landed by Lark');
    },
  },
  {
    name: 'root clock: four knots on side paths, 3 minutes shut and 2 open; the sim and the renderers keep the same rule; with every knot shut the hub, lanterns, npcs, camps, nodes, areas, both stiles and the Stacks door are still reachable',
    fn() {
      const Z = ZONES.keepers_terrace;
      eq(Z.rootGates.length, 4, 'four knots');
      for (const g of Z.rootGates) {
        eq(`${g.closed},${g.open}`, '180,120', `${g.id}: 3 minutes shut, 2 open`);
        for (const [x, y] of g.cells) assert(Z.collision[y][x] === '.', `${g.id}: its cells are open in the data (the clock shuts them)`);
        let shut = 0;
        for (let t = 0; t < 300 * 20; t++) {
          const a = simRoot(g, t), b = drawRoot(g, t);
          if (a.closed !== b.closed || Math.abs(a.left - b.left) > 1e-9 || Math.abs(a.k - b.k) > 1e-9) throw new Error(`${g.id}: the rules differ at tick ${t}`);
          if (a.closed) shut++;
        }
        eq(shut, 180 * 20, `${g.id}: shut 180 s of every 300`);
        const chime = Z.decor.find((d) => d.t === 'kt_chime' && d.knot === g.id);
        assert(chime && Math.hypot(chime.x - g.cells[0][0], chime.y - g.cells[0][1]) <= 6, `${g.id}: its chime post stands by it`);
      }
      // everything with every knot shut
      const shut = new Set(Z.rootGates.flatMap((g) => g.cells.map(([x, y]) => `${x},${y}`)));
      const zs = { ...Z, collision: Z.collision.map((r, y) => r.split('').map((c, x) => (shut.has(`${x},${y}`) ? '#' : c)).join('')) };
      const seen = reach(zs, Z.arrival[0], Z.arrival[1]);
      const ok = (x, y) => seen[y * Z.w + x] === 1;
      for (const s of [...Z.spawns, ...Z.npcs, ...Z.nodes, ...Z.lanterns, ...Z.camps]) assert(ok(s.x, s.y), `${s.mob || s.npc || s.id} at ${s.x},${s.y} with the knots shut`);
      for (const j of Z.joins) assert(ok(j.x, j.y) || ok(j.x, j.y + 1), `join to ${j.to} with the knots shut`);
      assert(ok(STACKS_DOOR.x, STACKS_DOOR.y) && ok(...STACKS_DOOR.out), 'the Stacks door with the knots shut');
      for (const [x, y] of RING) { let near = false; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (ok(x + dx, y + dy)) near = true; assert(near, `the ring post at ${x},${y}`); }
      // and the knots matter: each one shortens a walk while open (a side path, not a dead end)
      const open = reach(Z, Z.arrival[0], Z.arrival[1]);
      for (const g of Z.rootGates) for (const [x, y] of g.cells) assert(open[y * Z.w + x] === 1, `${g.id}: walkable while open`);
    },
  },
  {
    name: 'root clock: a shut knot blocks a hero; open, they walk through; the chime post rings 10 s before it moves; a hero standing in it as it shuts is nudged to the open side',
    fn() {
      const Z = ZONES.keepers_terrace;
      const g = Z.rootGates.find((x) => x.id === 'kt_knot_garden');      // in wall B: heroes cross it north to south
      const [kx, ky] = g.cells[0];
      const w = createWorld({ seed: 6, content: contentOnly() });
      const id = w.addPlayer({ name: 'Knot', cls: 'warden', zone: 'keepers_terrace', x: kx, y: ky + 2, level: 36 });
      const p = w.get(id);
      // run to a moment the knot is shut with 30 s left, then try to walk north through it
      const until = (pred) => { for (let i = 0; i < 20 * 400 && !pred(); i++) w.step(); };
      until(() => { const r = simRoot(g, w.state.tick); return r.closed && r.left < 60 && r.left > 30; });
      put(p, 'keepers_terrace', kx, ky + 2);
      walk(w, id, 0, -1, 40);
      assert(tileOf(p)[1] > ky, `shut: held south of the knot (at ${tileOf(p)})`);
      // the chime 10 s before it opens
      const evs = [];
      for (let i = 0; i < 20 * 70; i++) { const ev = w.step(); evs.push(...ev.map((e) => ({ ...e, at: w.state.tick }))); if (!simRoot(g, w.state.tick).closed) break; }
      const ch = evs.find((e) => e.type === 'root_chime' && e.gate === g.id);
      const op = evs.find((e) => e.type === 'root_gate' && e.gate === g.id && e.closed === false);
      assert(ch && op && op.at - ch.at === 200, `the chime 10 s before (${ch && ch.at}, ${op && op.at})`);
      assert(evs.some((e) => e.type === 'quest_hook' && e.id === id && /chime/.test(e.lines[0])), 'the hero nearby hears it');
      put(p, 'keepers_terrace', kx, ky + 2);
      walk(w, id, 0, -1, 40);
      assert(tileOf(p)[1] < ky, `open: walked north through (at ${tileOf(p)})`);
      // stand in the knot as it shuts: nudged out to the open side (south)
      until(() => { const r = simRoot(g, w.state.tick); return !r.closed && r.left < 3; });
      put(p, 'keepers_terrace', kx, ky);
      run(w, 20 * 4);
      assert(simRoot(g, w.state.tick).closed, 'shut now');
      eq(tileOf(p).join(), `${kx + g.side[0]},${ky + g.side[1]}`, 'nudged out to the open side');
    },
  },
  {
    name: 'keepers terrace: the Stacks door is a dark door in the retaining wall under the Hour Garden (walkable, reachable, the zone draws it); the Hour Garden`s ring of seven chime posts round the dial; camp spots 8 to 12 tiles apart',
    fn() {
      const C = content(), Z = C.zones.keepers_terrace, ok = reachable('keepers_terrace');
      eq(STACKS_DOOR.y, WALL_A, 'the door is in wall A');
      assert(WALL_B < STACKS_DOOR.y && DIAL[1] > WALL_B && DIAL[1] < WALL_A, 'the Hour Garden is the terrace above it');
      const dr = Z.doors.find((d) => d.id === 'sealed_stacks');
      assert(dr && dr.mouth === false && dr.minLevel === 37 && dr.label === 'Dungeon, levels 37 to 40', 'the door entry');
      assert(ok(STACKS_DOOR.x, STACKS_DOOR.y) && ok(...STACKS_DOOR.out), 'walkable and reachable');
      assert(Z.decor.some((d) => d.t === 'kt_stacks_door' && d.x === STACKS_DOOR.x && d.y === STACKS_DOOR.y), 'the terrace draws its door');
      eq(Z.decor.filter((d) => d.t === 'kt_chime' && d.ring).length, 7, 'seven ring posts');
      for (const c of Z.camps) {
        let near = 1e9;
        for (const o of Z.camps) if (o !== c) { const d = Math.hypot(o.x - c.x, o.y - c.y); assert(d >= 8, `${c.id} and ${o.id} ${d.toFixed(1)} apart`); near = Math.min(near, d); }
        assert(near <= 12, `${c.id}: nearest camp ${near.toFixed(1)}`);
        assert(c.level >= 35 && c.level <= 39, `${c.id} level ${c.level}`);
        assert(ok(c.x, c.y), `${c.id} reachable`);
      }
      eq(CAMPS.length, Z.camps.length);
    },
  },
];
