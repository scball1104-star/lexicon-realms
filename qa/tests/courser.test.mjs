// The Millrace Courser (cap 35, 2026-11-29; D:/LQOnline/courser/BRIEF_millrace_courser.md, approved 11/28 with its
// recommended defaults): the fourth mount at level 35, 2,500 gold, +120%; Wynn stocks it and Dace Millward sells only it
// at Ferrick's Mill, where one stands tied at the hitching rail by the Wet Wheel; the pace rule (you ride every mount you
// own at the pace of the fastest one); its icons and 2D colours; the wade aura under a rider in the Millrace shallows.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { createWorld } from '../../src/sim/index.js';
import { buildContent } from '../../src/data/maps/index.js';
import { MOUNTS, MOUNT_ORDER, MOUNT_NPC_SPAWNS, STABLE, MILL_HOOK, MILL_NPCS, MOUNT_ITEMS, MOUNT_ABILITIES, MOUNT_PACE } from '../../src/data/mounts.js';
import { rideable } from '../../src/sim/mounts.js';
import { spotFree } from '../../src/sim/collision.js';
import { LOOK2D } from '../../src/render/mount2d.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const C = buildContent();
const world = (content = C, seed = 7) => createWorld({ seed, content });
function run(w, n, pred = null) {
  const out = [];
  for (let i = 0; i < n; i++) { const ev = w.step(); out.push(...ev); if (pred && ev.some(pred)) break; }
  return out;
}
const npcOf = (w, template) => w.state.ents.find((e) => e.kind === 'npc' && e.template === template);
const ROAD = { zone: 'world', x: 160, y: 120 };
function rider(kinds, extra = {}, content = C) {
  const w = world(content);
  const id = w.addPlayer({ name: 'Rook', cls: 'warden', level: 35, gold: 0, ...ROAD, known: kinds.map((k) => MOUNTS[k].ability), ...extra });
  const e0 = w.get(id);
  for (const m of w.state.ents) if (m.kind === 'mob' && m.zone === e0.zone && (Math.hypot(m.x - e0.x, m.y - e0.y) < 40 * 256 || /^rare_/.test(m.template))) { m.dead = true; m.hp = 0; m.respawnAt = 1e9; }   // no foe within 40 tiles
  run(w, 25);
  return { w, id, e: w.get(id) };
}
function summon(w, id, kind = null) {
  w.enqueue(id, { t: 'mount', ...(kind ? { kind } : {}) });
  return run(w, 40, (x) => x.type === 'aura_add' && x.dst === id && /^mount_/.test(x.aura));
}
function pace(w, id) {
  const e = w.get(id), x0 = e.x;
  w.enqueue(id, { t: 'move', dx: 1, dy: 0 });
  run(w, 20);
  w.enqueue(id, { t: 'stop' }); w.step();
  return (e.x - x0) / 16;
}
const near = (a, b, tol, what) => assert(Math.abs(a - b) < tol, `${what}: ${a.toFixed(3)} vs ${b}`);

export const tests = [
  { name: 'courser data: level 35, 2,500 gold, +120%, epic; Wynn stocks four, her yard keeps its three; icons and 2D colours for every mount', fn() {
    const m = MOUNTS.millrace_courser;
    eq(`${m.name}/${m.level}/${m.price}/${m.speed}/${m.rarity}`, 'Millrace Courser/35/2500/1.2/epic', 'the approved numbers');
    eq(MOUNT_ORDER[3], 'millrace_courser', 'the fourth mount (the cap 45 Elk is the fifth)');
    eq(C.items.mount_millrace_courser.price, 2500, 'content price');
    eq(C.items.mount_millrace_courser.reqLevel, 35, 'content level');
    eq(C.abilities.mount_millrace_courser.castTime, 1.5, 'the same 1.5 s summon');
    eq(JSON.stringify(C.abilities.mount_millrace_courser.requires), JSON.stringify({ outOfCombat: true, rideable: true }), 'the same rules: out of a fight, outdoors');
    assert(m.look.model === 'horse' && m.look.courser, 'the shipped horse, the Courser look');
    eq(MOUNT_PACE, 'best', 'brief decision 1: the fastest mount you own');
    eq(C.npcs.wynn.vendor.items.length, 5, 'Wynn sells five (the Courser and, since cap 45, the Elk)');
    eq(STABLE.animals.map((a) => a.kind).join(','), 'bay_horse,grey_charger,moor_stag', 'her yard keeps the three (the Courser stands only at the mill)');
    for (const [size, file] of [[16, 'mounts16.json'], [24, 'mounts24.json']]) {
      const atlas = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'icons', file), 'utf8'));
      for (const k of MOUNT_ORDER) {
        const f = atlas.frames[MOUNTS[k].icon];
        assert(f && f[2] === size && f[3] === size, `${file} has ${MOUNTS[k].icon}`);
      }
    }
    for (const k of MOUNT_ORDER) assert(LOOK2D[k] && LOOK2D[k].coat && LOOK2D[k].blanket, `2D colours for ${k}`);
    const text = JSON.stringify([MOUNTS, MOUNT_ITEMS, MOUNT_ABILITIES, MILL_NPCS, MILL_HOOK]);
    assert(!/[\u2013\u2014]/.test(text), 'no em or en dashes');
  } },

  { name: 'the mill: Dace Millward sells only the Courser, beside the hitching rail by the Wet Wheel; the trough is on the plaza', fn() {
    const d = C.npcs.mr_dace;
    eq(d.name, 'Dace Millward', 'the brief\'s seller');
    eq(JSON.stringify(d.vendor.items.map((s) => s.item)), '["mount_millrace_courser"]', 'he sells only the Courser');
    eq(d.talk[0], 'She pulled the sacks up from the race for six years. Ride her gently through the wet; she knows where the stones are.', 'his one line (the brief)');
    const sp = C.spawns.find((s) => s.npc === 'mr_dace');
    assert(sp && sp.zone === 'millrace', 'he stands in the Millrace');
    const Z = C.zones.millrace, P = Z.spots.plaza;
    assert(spotFree(Z, sp.x, sp.y), 'his tile is walkable');
    assert(sp.x >= P.x0 && sp.x <= P.x1 && sp.y >= P.y0 && sp.y <= P.y1, 'on the plaza');
    eq(MILL_HOOK.zone, 'millrace', 'the hook is at the mill');
    eq(MILL_HOOK.animals.length, 1, 'one Courser stands tied');
    eq(MILL_HOOK.animals[0].kind, 'millrace_courser', 'and it is the Courser');
    const inn = Z.decor.find((x) => x.t === 'inn');
    for (const a of MILL_HOOK.animals) {
      assert(Math.hypot(a.x - sp.x, a.y - sp.y) < 4, 'Dace stands beside her');
      assert(inn && Math.abs(a.x - (inn.x + 4)) < 4 && a.y > inn.y && a.y - inn.y < 6, `by the inn: ${a.x},${a.y} inn ${inn && inn.x},${inn && inn.y}`);
      assert(spotFree(Z, Math.floor(a.x), Math.floor(a.y)), 'she stands on open plaza');
    }
    assert(MILL_HOOK.rail.x0 < MILL_HOOK.animals[0].x && MILL_HOOK.animals[0].x < MILL_HOOK.rail.x1, 'tied at the rail');
    for (const [t, x, y] of MILL_HOOK.decor) assert(Z.decor.some((q) => q.t === t && q.x === x && q.y === y), `hook decor ${t}`);
    // the inn door (the gap in the inn's wall) and the innkeeper keep a clear way
    const door = MILL_HOOK.animals[0];
    assert(door.x < 91.6, 'clear of the Wet Wheel door at x 92');
  } },

  { name: 'buying from Dace: level 35 and 2,500 gold, teaches the summon; refused when known; he is in range only at the mill', fn() {
    const w = world();
    const n = npcOf(w, 'mr_dace');
    assert(n, 'Dace spawned');
    const id = w.addPlayer({ name: 'Mill', cls: 'scribe', zone: 'millrace', x: 88, y: 43, level: 34, gold: 2600 });
    const e = w.get(id);
    run(w, 3);
    w.enqueue(id, { t: 'interact', id: n.id });
    const shop = run(w, 2).find((x) => x.type === 'interact' && x.src === id);
    assert(shop && shop.vendor, 'his shop window opens');
    eq(JSON.stringify(shop.vendor.items.map((x) => x.reqLevel)), '[35]', 'one item, level 35');
    const buy = () => { w.enqueue(id, { t: 'buy', npc: n.id, index: 0 }); return run(w, 1); };
    assert(buy().some((x) => x.type === 'inventory_fail' && x.reason === 'level'), 'level 34 cannot');
    w.setLevel(id, 35); e.gold = 2499;
    assert(buy().some((x) => x.type === 'inventory_fail' && x.reason === 'gold'), '2,499 gold is not enough');
    e.gold = 2600;
    const ev = buy();
    assert(ev.some((x) => x.type === 'mount_learn' && x.kind === 'millrace_courser'), 'mount_learn');
    eq(e.gold, 100, '2,500 gold');
    assert(e.known.includes('mount_millrace_courser') && !e.bag.some((s) => /^mount_/.test(s.item)), 'the summon, no bag item');
    eq(e.mountPick, 'millrace_courser', 'Z rides the last one bought');
    e.gold = 2600;
    assert(buy().some((x) => x.type === 'inventory_fail' && x.reason === 'known'), 'a second is refused');
    eq(e.gold, 2600, 'and costs nothing');
  } },

  { name: 'pace: the Courser rides at +120%; owning it, the Bay Horse and the Moor Stag ride at +120% too (the aura keeps its own kind)', fn() {
    let { w, id, e } = rider(['millrace_courser']);
    const walk = pace(w, id);
    summon(w, id);
    eq(w.internals.mounts.mountOf(e), 'millrace_courser', 'on the Courser');
    near(pace(w, id) / walk, 2.2, 0.08, 'Courser pace');
    ({ w, id, e } = rider(['bay_horse', 'millrace_courser']));
    summon(w, id, 'bay_horse');
    eq(w.internals.mounts.mountOf(e), 'bay_horse', 'on the Bay Horse');
    near(pace(w, id) / walk, 2.2, 0.08, 'the Bay Horse at the Courser\'s pace');
    eq(w.snapshot().entities.find((x) => x.id === id).mount, 'bay_horse', 'the snapshot still shows the Bay Horse');
    eq(w.internals.mounts.bestSpeed(e), 1.2, 'bestSpeed');
    // riding the stag when the Courser is bought: the pace lifts at once, no need to get off
    ({ w, id, e } = rider(['moor_stag']));
    summon(w, id);
    near(pace(w, id) / walk, 2.0, 0.08, 'the stag alone, +100%');
    e.known.push('mount_millrace_courser');
    w.step();
    eq(w.internals.mounts.mountOf(e), 'moor_stag', 'still the stag');
    near(pace(w, id) / walk, 2.2, 0.08, 'the stag at +120% once the Courser is owned');
    const a = e.auras.find((x) => x.id === 'mount_moor_stag');
    assert(a && a.def.flags.includes('mounted') && a.def.breakOn.includes('damage') && a.def.mount === 'moor_stag', 'the paced aura keeps its rules');
    // a hit still gets you off; summoning again is paced again
    w.internals.combat.dealDamage(e, e, 1, {});
    w.step();
    eq(w.internals.mounts.mountOf(e), null, 'a hit gets you off');
  } },

  { name: 'pace rule off (content.mounts.pace \'own\'): each mount at its own speed, as before', fn() {
    const C2 = buildContent();
    C2.mounts = { ...C2.mounts, pace: 'own' };
    const { w, id } = rider(['bay_horse', 'millrace_courser'], {}, C2);
    const walk = pace(w, id);
    summon(w, id, 'bay_horse');
    near(pace(w, id) / walk, 1.6, 0.06, 'the Bay Horse at +60%');
  } },

  { name: 'the Millrace: open land for riding; a rider in the shallows wades (the aura the 3D splash reads) and stays mounted', fn() {
    assert(rideable(C.zones.millrace), 'the Millrace is open land');
    const Z = C.zones.millrace;
    // a shallow tile with open ground round it, in the Flood Lanes
    let spot = null;
    const fl = Z.areas.find((a) => a.id === 'mr_flood');
    for (let y = fl.y + 2; y < fl.y + fl.h - 2 && !spot; y++) for (let x = fl.x + 2; x < fl.x + fl.w - 2 && !spot; x++) {
      if (Z.legend[Z.ground[y][x]] === 'shallow' && spotFree(Z, x, y) && spotFree(Z, x + 1, y)) spot = [x, y];
    }
    assert(spot, 'a shallow tile in the Flood Lanes');
    const { w, id, e } = rider(['millrace_courser'], { zone: 'millrace', x: spot[0], y: spot[1] });
    summon(w, id);
    run(w, 5);
    eq(w.internals.mounts.mountOf(e), 'millrace_courser', 'riding in the shallows');
    assert(e.auras.some((a) => a.id === 'realm_wading'), `wading: ${e.auras.map((a) => a.id)}`);
    const snap = w.snapshot().entities.find((x) => x.id === id);
    assert((snap.auras || []).some((a) => (a.id || a) === 'realm_wading'), 'the snapshot carries the wade aura (the splash reads it)');
  } },

  { name: 'saves: the Courser is kept, and an old save without it loads at its own pace', fn() {
    const { w, id, e } = rider(['bay_horse', 'millrace_courser']);
    summon(w, id, 'millrace_courser');
    const save = JSON.parse(JSON.stringify({ known: e.known, level: e.level, ...w.saveFields(id) }));
    eq(JSON.stringify(save.mounts), '["bay_horse","millrace_courser"]', 'saved');
    eq(save.mountPick, 'millrace_courser', 'pick saved');
    const w2 = world(C, 9);
    const id2 = w2.addPlayer({ name: 'Rook', cls: 'warden', ...ROAD, level: 35, mounts: save.mounts, mountPick: save.mountPick });
    assert(w2.get(id2).known.includes('mount_millrace_courser'), 'restored');
    const id3 = w2.addPlayer({ name: 'Old', cls: 'warden', ...ROAD, level: 20, mounts: ['bay_horse'] });
    eq(w2.internals.mounts.bestSpeed(w2.get(id3)), 0.6, 'an old save: the Bay Horse alone, +60%');
  } },
];
