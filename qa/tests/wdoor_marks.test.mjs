// Word doors on the maps and the hint at a shut slab (wdoorux lane, src/ui/wdoor_marks.js; Scott 2026-11-29: "The
// minimap says I can go up here but it's not letting me"). Plus the slab, a found letter and a riddle stone are used
// by a tap, a right-click, the Interact key and Talk (src/input/input.js usable).
import { assert, eq } from './_helpers.mjs';
import { createWorld, TILE } from '../../src/sim/index.js';
import { buildContent } from '../../src/data/maps/index.js';
import { buildRift } from '../../src/data/rift.js';
import { wordDoorMarks, drawDoorMarks, doorAhead, doorHintLine, createDoorHint } from '../../src/ui/wdoor_marks.js';
import { createInput, usable } from '../../src/input/input.js';
import { buildViewModel } from '../../src/core/viewmodel.js';
import { buildHudModel } from '../../src/ui/uivm.js';

const T = TILE;
const BASE = { ...buildContent(), spawns: [], nightSpawns: [] };
const DOOR = 'barrow_thirteenth';
const BARROW = BASE.zones.barrow;

function inBarrow(seed = 7) {
  const w = createWorld({ seed, content: BASE, day: 1 });
  const id = w.addPlayer({ name: 'Ash', cls: 'warden', level: 12, gearMode: 'design' });
  const p = w.get(id);
  const zid = w.internals.dungeons.enter(p, 'barrow');
  p.zone = zid; p.x = 42 * T + 128; p.y = (33 + 1) * T - 16; p.dir = 'up';
  for (let i = 0; i < 21; i++) w.step();
  return { w, p, zid };
}
/** A 2D context stand-in that records fillRect calls. */
function fakeCtx() {
  const calls = [];
  return { calls, fillStyle: '', strokeStyle: '', lineWidth: 1, fillRect(x, y, w, h) { calls.push([this.fillStyle, x, y, w, h]); },
    beginPath() {}, arc() {}, fill() { calls.push([this.fillStyle, 'fill']); }, stroke() {} };
}
const fakeTarget = () => ({ addEventListener() {}, getBoundingClientRect() { return { left: 0, top: 0, width: 1920, height: 1080 }; }, width: 1920, height: 1080 });
const snapAt = (tx, ty, dir, zone = 'barrow#x') => ({ x: tx * 16 + 8, y: (ty + 1) * 16 - 1, dir, zone });

export const tests = [
  { name: 'wdoorux: the Barrow door is a shut mark on the maps while shut, and open floor once open in this copy', fn() {
    const { w, p, zid } = inBarrow();
    let marks = wordDoorMarks(w.snapshot().entities, zid, w.content.zones[zid]);
    eq(marks.length, 1, 'one door with cells (no name-stone mark)');
    const m = marks[0];
    eq(m.id, DOOR); eq(m.shut, true, 'shut at first');
    eq(`${m.x0},${m.y0},${m.x1},${m.y1}`, '41,28,42,30', 'the passage cells');
    eq(m.vert, true, 'the passage runs north-south');
    eq(JSON.stringify(m.bar), JSON.stringify({ x: 41, y: 30, w: 2, h: 1 }), 'the bar lies across the passage at the slab end');
    // the mark covers exactly what the sim blocks
    const shut = w.internals.wordDoors.shutCells(zid);
    for (let y = m.y0; y <= m.y1; y++) for (let x = m.x0; x <= m.x1; x++) assert(shut.has(x + y * 4096), `cell ${x},${y} blocked by the sim`);
    const c1 = fakeCtx();
    eq(drawDoorMarks(c1, marks, 0, 0, 3, 1, 'flat'), 1, 'flat: one mark drawn');
    assert(c1.calls.some((c) => c[0] === '#f9d77a'), 'flat: the gilt lock dot');
    const c2 = fakeCtx();
    eq(drawDoorMarks(c2, marks, 0, 0, 6, 2, 'vellum'), 1, 'vellum: one mark drawn');
    w.state.copies[zid].wd[DOOR].open = true;
    marks = wordDoorMarks(w.snapshot().entities, zid, w.content.zones[zid]);
    eq(marks[0].shut, false, 'open in this copy');
    const c3 = fakeCtx();
    eq(drawDoorMarks(c3, marks, 0, 0, 3, 1, 'flat'), 0, 'nothing drawn: the baked floor shows');
    eq(c3.calls.length, 0);
    void p;
  } },
  { name: 'wdoorux: the HUD model carries the marks (a copy id reads its place zone); no slab yet = no mark', fn() {
    const { w, p, zid } = inBarrow();
    const snap = w.snapshot();
    const vm = buildViewModel(snap, p.id, { zoneNames: BASE.zoneNames });
    const m = buildHudModel(vm, snap, { zoneNames: BASE.zoneNames, zones: { barrow: BARROW } });
    eq(m.minimap.zone, zid);
    eq((m.minimap.wdoors || []).length, 1, 'zones has only "barrow": the copy reads it');
    eq(m.minimap.wdoors[0].shut, true);
    eq(wordDoorMarks([], zid, BARROW).length, 0, 'a copy with no slab in the snapshot: no mark');
    eq(wordDoorMarks(snap.entities, 'barrow#other', BARROW).length, 0, 'another copy\'s slab never marks this one');
    eq(wordDoorMarks(snap.entities, 'willowmere', BASE.zones.willowmere).length, 0, 'a place with no word doors');
  } },
  { name: 'wdoorux: every word door with cells gets a mark (the Barrow and a rift seal; a name-stone has none)', fn() {
    const withCells = Object.entries(BASE.zones).filter(([, z]) => z && z.dungeon && (z.dungeon.wordDoors || []).some((d) => d.cells && d.cells.length));
    assert(withCells.some(([id]) => id === 'barrow'), 'the Barrow');
    const stones = Object.values(BASE.zones).flatMap((z) => (z && z.dungeon && z.dungeon.wordDoors) || []).filter((d) => d.nameStone);
    for (const d of stones) eq((d.cells || []).length, 0, `${d.id}: a name-stone blocks nothing`);
    const rz = buildRift('TALLY', { level: 20 });
    const d = rz.dungeon.wordDoors[0];
    const ents = [{ zone: `${rz.id}#p1`, wdoor: { door: d.id, open: false } }];
    const ms = wordDoorMarks(ents, `${rz.id}#p1`, rz);
    eq(ms.length, 1, 'the rift seal'); eq(ms[0].shut, true);
    eq(ms[0].vert, true, 'the seal passage runs north-south');
    eq(ms[0].bar.y, ms[0].y1, 'the bar at the face end (the face is below)');
  } },
  { name: 'wdoorux: the hint fires facing the shut slab within 2 tiles, once per door per copy, again after 60 s', fn() {
    const marks = [{ id: DOOR, x0: 41, y0: 28, x1: 42, y1: 30, vert: true, bar: { x: 41, y: 30, w: 2, h: 1 }, shut: true }];
    assert(doorAhead(snapAt(42, 31, 'up'), marks), 'pressing against it');
    assert(doorAhead(snapAt(41, 32, 'up'), marks), '2 tiles off, facing it');
    assert(!doorAhead(snapAt(41, 33, 'up'), marks), '3 tiles off: no');
    assert(!doorAhead(snapAt(42, 31, 'left'), marks), 'walking past along the wall: no');
    assert(!doorAhead(snapAt(44, 31, 'up'), marks), 'beside the passage: no');
    assert(!doorAhead(snapAt(42, 31, 'up'), [{ ...marks[0], shut: false }]), 'an open door: no');
    const h = createDoorHint({ every: 60000 });
    assert(h.check(snapAt(42, 31, 'up'), marks, 1000), 'first time: said');
    assert(!h.check(snapAt(42, 31, 'up'), marks, 2000), 'not again at once');
    assert(!h.check(snapAt(42, 31, 'up'), marks, 60999), 'not before 60 s');
    assert(h.check(snapAt(42, 31, 'up', 'barrow#y'), marks, 3000), 'another copy says it once too');
    assert(h.check(snapAt(42, 31, 'up'), marks, 61000), 'again after 60 s');
    assert(!h.check(snapAt(42, 33, 'up'), marks, 200000), 'too far: nothing');
    const ph = doorHintLine(true), pc = doorHintLine(false, 'F');
    assert(/Tap it/.test(ph) && !/press/.test(ph), 'phone words');
    assert(/Right-click it, or press F/.test(pc), 'PC words, with the Interact key');
    const longDash = new RegExp(`[${String.fromCharCode(0x2013)}${String.fromCharCode(0x2014)}]`);
    for (const s of [ph, pc]) assert(!longDash.test(s), 'no long dashes');
  } },
  { name: 'wdoorux: the slab is used by a tap and by the Interact key (and the sim opens the panel event)', fn() {
    const { w, p, zid } = inBarrow();
    p.x = 42 * T + 128; p.y = (31 + 1) * T - 16;
    w.step();
    const snap = w.snapshot();
    const slab = snap.entities.find((e) => e.wdoor && e.zone === zid);
    assert(usable(slab), 'a slab is usable');
    assert(usable({ kind: 'object', wstone: { letter: 'A' } }) && usable({ kind: 'object', rstone: {} }), 'a found letter, a riddle stone');
    assert(!usable({ kind: 'mob' }) && !usable(null), 'not a foe');
    const inp = createInput(fakeTarget(), fakeTarget(), { abilities: BASE.abilities });
    inp.inject({ k: 'interact' });
    const out = inp.poll({ snap, playerId: p.id });
    const it = out.find((c) => c.t === 'interact');
    assert(it, `the Interact key interacts: ${JSON.stringify(out)}`);
    // the nearest usable thing is the slab or a found letter; the slab by a tap
    const inp2 = createInput(fakeTarget(), fakeTarget(), { abilities: BASE.abilities });
    inp2.inject({ k: 'tap', x: 1, y: 1 });
    const out2 = inp2.poll({ snap, playerId: p.id, pick: () => slab.id });
    assert(out2.some((c) => c.t === 'interact' && c.id === slab.id), `a tap on the slab interacts: ${JSON.stringify(out2)}`);
    assert(!out2.some((c) => c.t === 'target'), 'the slab is not targeted (like a chest)');
    w.enqueue(p.id, { t: 'interact', id: slab.id });
    const ev = w.step();
    assert(ev.some((e) => e.type === 'wdoor' && e.kind === 'look' && e.door === DOOR), 'the sim says look: the panel opens');
  } },
];
