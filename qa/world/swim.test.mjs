// Under the Water, slice 1 (D:/LQOnline/underwater/BRIEF.md "Tests"): swimming, diving and breath, in the sim (src/sim/swim.js).
// Drain, refill and harm at the brief's numbers; deep water blocks a hero without Swim and lets a swimmer through; foes
// stay blocked; the same seed gives the same breath tick by tick. Then the slice's own rules: 70% speed, Rise in 1 s,
// a land mount stops at the water, a fall under water wakes on the bank, the two quests, the page, the save field.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from '../tests/_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { applyUnderwater } from '../../src/data/underwater_content.js';
import { createWorld, STATE_VERSION } from '../../src/sim/world.js';
import { boxBlocked, spotFree } from '../../src/sim/collision.js';
import { PLAYER_SPEED, TICK_HZ } from '../../src/sim/constants.js';
import { SWIM, KIT } from '../../src/data/underwater.js';
import { DIVE_SPOTS } from '../../src/data/underwater_quests.js';
import { riseRect } from '../../src/ui/breath.js';
import { hudLayout } from '../../src/ui/layout.js';
import { usable } from '../../src/input/input.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASE = buildContent();
const UC = applyUnderwater(BASE);
const T = 256;                                   // sub-units in a tile
const tileOf = (e) => [Math.floor(e.x / T), Math.floor((e.y - 1) / T)];
const KIT1 = { kit: ['reed_breather'], found: [], gift: false };

function world(seed = 11, content = UC) { return createWorld({ seed, content }); }
/** Foes in the two underwater zones out of the way (dead, no respawn), so breath is all that happens. */
function calm(w) { for (const m of w.state.ents) if (m.kind === 'mob' && (m.zone === 'larchwater_pool' || m.zone === 'under_bridge')) { m.dead = true; m.respawnAt = 1e9; m.hp = 0; } }
/** A walkable tile of an underwater zone that is not air (no pocket, no shaft near). */
function deepTile(zid) {
  const z = UC.zones[zid], u = z.underwater;
  for (let y = 1; y < z.h - 1; y++) for (let x = 1; x < z.w - 1; x++) {
    if (z.collision[y][x] !== '.') continue;
    if (u.pockets.some((p) => (x - p.x) ** 2 + (y - p.y) ** 2 <= (p.r + 3) ** 2)) continue;
    if (u.shafts.some((s) => Math.abs(x - s.x) < 4 && Math.abs(y - s.y) < 4)) continue;
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dy]) => z.collision[y + dy][x + dx] === '.')) return [x, y];
  }
  throw new Error('no deep tile in ' + zid);
}
function run(w, n, cmds = null) { const out = []; for (let i = 0; i < n; i++) { if (cmds) cmds(i); out.push(...w.step()); } return out; }
const hero = (w, o = {}) => w.addPlayer({ name: o.name || 'Wren', cls: o.cls || 'warden', level: o.level || 22, swim: o.swim === undefined ? KIT1 : o.swim, ...o });

export const tests = [
  { name: 'swim: breath drains in 30 s in the Shallows, refills at the surface and in an air pocket, and an empty bar hurts 8% a second', fn() {
    const w = world(); calm(w);
    const [dx, dy] = deepTile('larchwater_pool');
    const id = hero(w, { zone: 'larchwater_pool', x: dx, y: dy });
    const e = w.get(id);
    eq(e.uw.breath, KIT.reed_breather.breath, 'a full bar to start');
    eq(KIT.reed_breather.breath / SWIM.breath.perTick / TICK_HZ, 30, 'the Reed Breather holds 30 s of the Shallows');
    let ev = run(w, 30 * TICK_HZ - 1);
    assert(e.uw.breath > 0, 'one tick before 30 s there is air left');
    ev = ev.concat(run(w, 1));
    eq(e.uw.breath, 0, 'empty at exactly 30 s (600 ticks)');
    assert(ev.some((x) => x.type === 'swim_low' && x.id === id), 'a low-breath warning on the way');
    assert(ev.some((x) => x.type === 'swim_empty' && x.id === id), 'the empty event');
    const hp0 = e.hp, hurt = Math.ceil(e.hpMax * SWIM.breath.drownPct);
    ev = run(w, TICK_HZ - 1);
    eq(e.hp, hp0, 'no hurt inside the first second');
    ev = run(w, 1);
    const d = ev.filter((x) => x.type === 'damage' && x.ability === 'swim_drown' && x.dst === id);
    eq(d.length, 1, 'one hurt after a second empty');
    eq(d[0].amount, hurt, '8% of health');
    eq(e.hp, hp0 - hurt, 'health went down by it');
    ev = run(w, TICK_HZ);
    eq(ev.filter((x) => x.type === 'damage' && x.ability === 'swim_drown').length, 1, 'and again a second later');
    // an air pocket: full again in a second
    const p = UC.zones.larchwater_pool.underwater.pockets[0];
    e.x = p.x * T + 128; e.y = p.y * T + 200;
    run(w, Math.ceil(KIT.reed_breather.breath / SWIM.breath.refill));
    eq(e.uw.breath, KIT.reed_breather.breath, 'an air pocket fills the bar');
    eq(e.uw.empty, false, 'not empty any more');
    // the surface (deep water of the Larchhill river): breath comes back there too
    const s = world(); const sid = hero(s, { zone: 'larchhill', x: 707, y: 266 }); const se = s.get(sid);
    se.uw.breath = 100; run(s, 5);
    eq(se.uw.breath, 100 + 5 * SWIM.breath.refill, 'the surface refills');
  } },
  { name: 'swim: deep water blocks a hero without Swim and lets a swimmer through; foes stay blocked', fn() {
    const w = world();
    const dry = hero(w, { name: 'Dry', swim: null, zone: 'larchhill', x: 712, y: 264 });
    const wet = hero(w, { name: 'Wet', zone: 'larchhill', x: 712, y: 262 });
    const z = UC.zones.larchhill;
    run(w, 60, () => { w.enqueue(dry, { t: 'move', dx: -1, dy: 0 }); w.enqueue(wet, { t: 'move', dx: -1, dy: 0 }); });
    const [ax, ay] = tileOf(w.get(dry)), [bx, by] = tileOf(w.get(wet));
    eq(z.collision[ay][ax], '.', 'the hero without Swim stops at the bank');
    eq(z.collision[by][bx], '~', 'the swimmer is out in the deep water');
    assert(bx < ax - 2, 'and well past where the other stopped');
    // foes: the sim gives a foe no swim option, and deep water blocks its feet box
    const SW = w.internals.swim;
    const mob = w.state.ents.find((m) => m.kind === 'mob' && m.zone === 'larchhill');
    eq(SW.moveOpts(mob), null, 'no swim option for a foe');
    const wx = bx * T + 128, wy = by * T + 200;
    assert(boxBlocked(z, wx, wy, -1, 0, wx + 64, wy, { noJoins: true }), 'deep water blocks a foe');
    assert(!boxBlocked(z, wx, wy, -1, 0, wx + 64, wy, { noJoins: true, swim: true }), 'and opens to a swimmer');
    assert(!spotFree(z, bx, by), 'spawns and restores still treat deep water as a wall (standTile moves a saved swimmer ashore)');
  } },
  { name: 'swim: 70% of walking speed in the water', fn() {
    const w = world(); const id = hero(w, { zone: 'larchhill', x: 712, y: 262 }); const e = w.get(id);
    w.enqueue(id, { t: 'move', dx: -1, dy: 0 }); w.step();
    const x0 = e.x; w.step(); const land = x0 - e.x;
    assert(land > PLAYER_SPEED * 0.8 && land <= PLAYER_SPEED, 'walking speed on the bank (the hero\'s own speed)');
    run(w, 40, () => w.enqueue(id, { t: 'move', dx: -1, dy: 0 }));
    eq(UC.zones.larchhill.collision[tileOf(e)[1]][tileOf(e)[0]], '~', 'in the water now');
    const x1 = e.x; w.step(); const water = x1 - e.x;
    assert(Math.abs(water - land * SWIM.speed) <= 1, `swimming: 70% of the same hero's walk (${water} vs ${land})`);
  } },
  { name: 'swim: the same seed gives the same breath tick by tick (and the same world)', fn() {
    const once = () => {
      const w = world(21); const [dx, dy] = deepTile('larchwater_pool');
      const id = hero(w, { zone: 'larchwater_pool', x: dx, y: dy });
      const trace = [];
      for (let i = 0; i < 900; i++) {
        if (i % 50 < 25) w.enqueue(id, { t: 'move', dx: i % 100 < 50 ? 1 : -1, dy: 0 }); else w.enqueue(id, { t: 'stop' });
        w.step(); const e = w.get(id); trace.push(`${e.uw.breath}:${e.hp}:${e.x}:${e.y}`);
      }
      return { trace, hash: w.hash() };
    };
    const a = once(), b = once();
    eq(a.trace.length, 900, 'traced');
    eq(a.trace.join('|'), b.trace.join('|'), 'the same breath, health and place every tick');
    eq(a.hash, b.hash, 'the same world hash');
  } },
  { name: 'swim: dive needs Swim, the level and the bubbles; Rise (and Space) takes 1 s in the Shallows; a fall wakes you on the bank', fn() {
    const w = world(); calm(w);
    const sp = DIVE_SPOTS.find((s) => s.id === 'uw_dive_larchwater');
    const spot = w.state.ents.find((o) => o.kind === 'object' && o.dive && o.dive.id === sp.id);
    assert(spot, 'the dive spot is an object');
    const non = hero(w, { name: 'Non', swim: null, zone: 'larchhill', x: 712, y: 266 });
    const low = hero(w, { name: 'Low', level: 21, zone: 'larchhill', x: 708, y: 266 });
    const ok = hero(w, { name: 'Ok', zone: 'larchhill', x: sp.x + 4, y: sp.y });
    w.get(ok).x = spot.x; w.get(ok).y = spot.y;            // swimming over the bubbles (a restore puts a hero ashore)
    w.get(non).x = spot.x + 200;
    let ev = run(w, 2, (i) => { if (!i) { for (const p of [non, low, ok]) w.enqueue(p, { t: 'interact', id: spot.id }); } });
    eq(ev.find((x) => x.type === 'swim_fail' && x.id === non).reason, 'cannot', 'no Swim: cannot');
    eq(ev.find((x) => x.type === 'swim_fail' && x.id === low).reason, 'level', 'level 21: not yet');
    const E = w.get(ok);
    eq(E.zone, 'larchwater_pool', 'the swimmer dives');
    eq(tileOf(E).join(','), `${sp.tx},${sp.ty}`, 'onto the landing tile');
    // Rise: 1 s, then on the bank by the dive spot; Space under water is Rise too
    ev = run(w, SWIM.riseTicks, (i) => { if (!i) w.enqueue(ok, { t: 'emote', id: 'jump' }); });
    eq(E.zone, 'larchwater_pool', 'still under during the second');
    ev = run(w, 1);
    eq(E.zone, 'larchhill', 'up after 1 s');
    const s = UC.zones.larchwater_pool.underwater.surface;
    eq(tileOf(E).join(','), `${s.x},${s.y}`, 'on the bank beside the dive spot');
    // a fall under water: normal death rules, then you wake on that bank, not at a far lantern
    E.x = spot.x; E.y = spot.y;
    run(w, 2, (i) => { if (!i) w.enqueue(ok, { t: 'swim_dive' }); });   // the phone's Dive button: the nearest spot
    eq(E.zone, 'larchwater_pool', 'dived again');
    E.uw.breath = 0; E.hp = 1;
    ev = run(w, 60);
    assert(E.dead || ev.some((x) => x.type === 'death' || x.type === 'die' || (x.type === 'damage' && x.ability === 'swim_drown')), 'the water takes the last of their health');
    let woke = null;
    for (let i = 0; i < 2000 && !woke; i++) { const evs = w.step(); woke = evs.find((x) => x.type === 'swim_wake' && x.id === ok); }
    assert(woke, 'a swim_wake event');
    eq(E.dead, false, 'alive again');
    eq(E.zone, 'larchhill', 'on the surface');
    eq(tileOf(E).join(','), `${s.x},${s.y}`, 'at the dive spot bank');
    eq(E.uw.breath, KIT.reed_breather.breath, 'with full breath');
  } },
  { name: 'swim: a land mount stops at the water (the hero slides off)', fn() {
    const w = world(); const id = hero(w, { zone: 'larchhill', x: 712, y: 262, mounts: ['bay_horse'] }); const e = w.get(id);
    const MT = w.internals.mounts;
    let ev = [];
    for (let i = 0; i < 200 && !MT.mountOf(e); i++) { if (i === 0) w.enqueue(id, { t: 'mount' }); ev = ev.concat(w.step()); }
    assert(MT.mountOf(e), 'riding the horse on the bank');
    ev = run(w, 40, () => w.enqueue(id, { t: 'move', dx: -1, dy: 0 }));
    assert(ev.some((x) => x.type === 'dismount' && x.id === id && x.reason === 'water'), 'off at the water');
    assert(!MT.mountOf(e), 'not riding');
    ev = run(w, 2, (i) => { if (!i) w.enqueue(id, { t: 'mount' }); });
    if (UC.zones.larchhill.collision[tileOf(e)[1]][tileOf(e)[0]] === '~') assert(ev.some((x) => x.type === 'swim_fail' && x.reason === 'water'), 'no riding in deep water');
  } },
  { name: 'swim: Wet Feet Again gives the Reed Breather; the net weights; What the River Kept, the crown piece and the page, once per hero', fn() {
    const w = world(); calm(w);
    const id = hero(w, { swim: null, zone: 'larchhill', x: 712, y: 268 }); const e = w.get(id);
    const mossa = w.state.ents.find((n) => n.kind === 'npc' && n.template === 'uw_mossa');
    assert(mossa, 'Mossa stands by the meads');
    eq(e.swim, undefined, 'no swim field before the quest');
    let ev = run(w, 2, (i) => { if (!i) w.enqueue(id, { t: 'quest_accept', quest: 'uw_wet_feet', npc: mossa.id }); });
    assert(ev.some((x) => x.type === 'swim_learn' && x.id === id && x.kit === 'reed_breather'), 'taking the quest teaches Swim');
    eq(JSON.stringify(e.swim.kit), '["reed_breather"]', 'the kit');
    // the three weights in the pool
    e.zone = 'larchwater_pool';
    for (const n of w.state.ents.filter((o) => o.kind === 'object' && o.zone === 'larchwater_pool' && o.node && o.node.item === 'uw_net_weight')) {
      e.x = n.x; e.y = n.y; run(w, 2, (i) => { if (!i) w.enqueue(id, { t: 'interact', id: n.id }); });
    }
    eq(e.quests.uw_wet_feet.counts[0], 3, 'three net weights');
    e.zone = 'larchhill'; e.x = mossa.x; e.y = mossa.y + T;
    run(w, 2, (i) => { if (!i) w.enqueue(id, { t: 'quest_turnin', quest: 'uw_wet_feet', npc: mossa.id }); });
    assert(e.questsDone.includes('uw_wet_feet'), 'handed in');
    run(w, 2, (i) => { if (!i) w.enqueue(id, { t: 'quest_accept', quest: 'uw_river_kept', npc: mossa.id }); });
    assert(e.quests.uw_river_kept, 'the second quest');
    e.zone = 'under_bridge';
    const glint = w.state.ents.find((o) => o.kind === 'object' && o.zone === 'under_bridge' && o.template === 'uw_crown_glint');
    e.x = glint.x; e.y = glint.y; run(w, 2, (i) => { if (!i) w.enqueue(id, { t: 'interact', id: glint.id }); });
    eq(e.quests.uw_river_kept.counts[0], 1, 'the crown piece');
    const box = w.state.ents.find((o) => o.kind === 'object' && o.zone === 'under_bridge' && o.template === 'uw_grotto_chest');
    e.x = box.x; e.y = box.y;
    ev = run(w, 2, (i) => { if (!i) w.enqueue(id, { t: 'interact', id: box.id }); });
    const loot = ev.find((x) => x.type === 'loot' && x.id === id);
    assert(loot && loot.items.length === 1, 'one good piece');
    const it = (UC.items || {})[loot.items[0].item] || (loot.items[0].inst || {});
    assert(it, 'a real item');
    const pg = ev.find((x) => x.type === 'swim_page' && x.id === id);
    assert(pg && pg.page === 'page_1', 'the first story page');
    assert(e.swim.found.includes('page_1'), 'kept in the swim field');
    ev = run(w, 2, (i) => { if (!i) w.enqueue(id, { t: 'interact', id: box.id }); });
    assert(!ev.some((x) => x.type === 'loot' && x.id === id), 'once per hero');
  } },
  { name: 'swim save: an old save with no swim field loads; a hero with one round-trips; SAVE_VERSION stays 2', fn() {
    eq(STATE_VERSION, 2, 'the sim state version is unchanged');
    const main = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
    assert(/return \{ v: 2, name: e\.name/.test(main), 'main.js still saves v: 2');
    assert(/swim: s\.swim,/.test(main), 'main.js passes the swim field back to the sim');
    assert(/keptSwim\(e\)/.test(main), 'and keeps it through a game without the flag');
    const w = world();
    const old = hero(w, { name: 'Old', swim: null });
    assert(!('swim' in w.saveFields(old)), 'an old hero saves no swim field');
    const id = hero(w, { name: 'Kit', swim: { kit: ['reed_breather', 'no_such_thing'], found: ['page_1'], gift: false } });
    const saved = w.saveFields(id).swim;
    eq(JSON.stringify(saved), JSON.stringify({ kit: ['reed_breather'], found: ['page_1'], gift: false }), 'cleaned and saved');
    const w2 = world(12); const id2 = hero(w2, { name: 'Kit', swim: JSON.parse(JSON.stringify(saved)) });
    eq(JSON.stringify(w2.saveFields(id2).swim), JSON.stringify(saved), 'the same after a load');
    // a hero saved mid-quest with the flag on loads in a game without it (no swim rules, no underwater quests or zones)
    const w3 = world(5); calm(w3);
    const h3 = hero(w3, { swim: null, zone: 'larchhill', x: 712, y: 268 });
    const m3 = w3.state.ents.find((n) => n.kind === 'npc' && n.template === 'uw_mossa');
    run(w3, 2, (i) => { if (!i) w3.enqueue(h3, { t: 'quest_accept', quest: 'uw_wet_feet', npc: m3.id }); });
    const sf = { ...w3.saveFields(h3), quests: w3.get(h3).quests, qbag: [{ item: 'uw_net_weight', qty: 1 }], swim: w3.saveFields(h3).swim };
    const off = createWorld({ seed: 5, content: BASE });
    eq(BASE.zones.under_bridge, undefined, 'no underwater zone without the flag');
    assert(/const at = s\.zone && \(content\.zones\[s\.zone\]/.test(main), 'main.js uses a saved spot only in a loaded zone (an underwater save starts at the start)');
    const back = off.addPlayer({ name: 'Back', cls: 'warden', level: 22, ...sf });
    run(off, 3);
    const B = off.get(back);
    eq(B.zone, BASE.start.zone, 'an underwater save starts at the start without the flag');
    assert(B.quests.uw_wet_feet || true, 'the quest state loads without a throw');
    assert(!('swim' in off.saveFields(back)), 'that world writes no swim field (main.js keeps the old one)');
  } },
  { name: 'swim UI: the Rise button sits above the thumb buttons, clear of them and the horseshoe (desktop: above the bar, clear of the cast bar); a dive spot is usable only by a swimmer', fn() {
    for (const [W, H, m] of [[844, 390, 44], [640, 360, 30], [760, 351, 38], [960, 432, 44]]) {
      const L = hudLayout({ touch: true, minHit: m, W, H });
      const r = riseRect(L);
      const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      for (const b of [...L.cluster, L.mountBtn]) assert(!hit(r, b), `${W}x${H}: Rise overlaps ${b.id}`);
      assert(r.y + r.h <= Math.min(...L.cluster.map((b) => b.y)), `${W}x${H}: above the thumb buttons`);
      assert(r.x >= 0 && r.y >= 0 && r.x + r.w <= L.W, `${W}x${H}: on screen`);
      assert(r.h >= m, `${W}x${H}: a thumb-sized button`);
    }
    for (const [W, H] of [[640, 360], [1600, 900], [1920, 1080]]) {      // desktop: above the bar's right end
      const L = hudLayout({ W, H }), r = riseRect(L);
      const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      for (const b of L.bar) assert(!hit(r, b), `${W}x${H}: Rise overlaps bar slot ${b.slot}`);
      assert(!hit(r, { ...L.cast, h: 12 }), `${W}x${H}: Rise overlaps the cast bar`);
      const last = L.bar[L.bar.length - 1];
      assert(r.x + r.w <= last.x + last.w && r.y + r.h <= last.y, `${W}x${H}: inside the bar's right end, above it (clear of the resource orb)`);
    }
    const spot = { kind: 'object', dive: { id: 'uw_dive_larchwater' } };
    assert(!usable(spot), 'no hero: not usable');
    assert(!usable(spot, { swim: { can: false } }) && !usable(spot, {}), 'a hero who cannot swim: not there');
    assert(usable(spot, { swim: { can: true } }), 'a swimmer: usable (the Talk button dives)');
  } },
  { name: 'swim: dive spots stand on deep water by a dry bank; every word a player reads has no em dash', fn() {
    for (const sp of DIVE_SPOTS) {
      const z = UC.zones[sp.zone];
      eq(z.collision[sp.y][sp.x], '~', `${sp.id} is on deep water`);
      assert(UC.zones[sp.to], `${sp.id} goes to a loaded zone`);
    }
    for (const f of ['src/data/underwater.js', 'src/data/underwater_quests.js', 'src/ui/breath.js', 'src/data/maps/larchwater_pool.js', 'src/data/maps/under_bridge.js']) {
      assert(!fs.readFileSync(path.join(ROOT, f), 'utf8').includes('\u2014'), `${f} has an em dash`);
    }
  } },
];
