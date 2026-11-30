// Lampfall, the zone and the lamp rule (cap 45, stage 3, 2026-11-29; D:/LQOnline/stage3/BRIEF_cap45_lampfall.md sections
// 1.3 and 1.4, decisions 2, 4 and 5). The zone's shape and places, its way in from the Watchtower's outer yard (a level
// 40 road gate) and the kites, the lamp cairns and their rings, and the rule itself played in the sim: a lit ring keeps
// plain foes out (they do not notice you, stop at the rim and leash there; one already at your side follows you in), the
// dark makes every foe see 1.5 times as far, a relight holds 5 minutes then gutters over 30 s, the state is shared, the
// hub never gutters, the Unlisted and the Snuffer put lamps out, Ysolde relights them, the save field, the dusk floor.
// Sim only, on a cap 45 copy of the content (qa/world/_cap45.mjs).
import { assert, eq, content, reachable } from './_harness.mjs';
import { content45, contentOnly45, run, noDash } from './_cap45.mjs';
import { createWorld } from '../../src/sim/index.js';
import { ZONES } from '../../src/data/maps/index.js';
import { spotFree } from '../../src/sim/collision.js';
import { lampAt, LAMP_DEFAULTS } from '../../src/sim/lamps.js';
import { LAMP_RULES, duskTod, LF_POINTS, LAMPFALL_MIN_LEVEL } from '../../src/data/lampfall.js';
import { LAMPS, CAMPS, HUB, GATE, MINE_DOOR, ROAD_LAMPS, DRIFTERS } from '../../tools/maps/zone_lampfall.mjs';
import { LAMPFALL_GATE } from '../../tools/maps/zone_moor.mjs';
import { SAVE_VERSION } from '../../src/ui/save.js';
import fs from 'node:fs';

const SUBT = 256;
const at = (e, tx, ty) => { e.x = tx * SUBT + 128; e.y = (ty + 1) * SUBT - 16; };
function world(seed = 3, level = 43) {
  const w = createWorld({ seed, content: contentOnly45('lampfall') });
  const id = w.addPlayer({ name: 'Ysa', cls: 'warden', zone: 'lampfall', x: GATE.arrive[0], y: GATE.arrive[1] });
  w.setLevel(id, level);
  run(w, 3);
  return { w, id, e: w.get(id), LP: w.internals.lamps, A: w.internals.ai };
}
const lamp = (id) => LAMPS.find((l) => l.id === id);
const objOf = (w, id) => w.state.ents.find((o) => o.kind === 'object' && o.node && o.node.lamp === id);

export const tests = [
  {
    name: 'lampfall: 144 x 96, a field you can ride, levels 40 to 45, style croft, a dusk floor; Last Lamp, the Lamp Road, Scraper`s Cut, the Unlisted Houses, the Ridge; everything reachable; no dashes',
    fn() {
      const Z = ZONES.lampfall;
      eq(Z.w, 144); eq(Z.h, 96); eq(Z.kind, 'field'); eq(Z.levels.join(), '40,45'); eq(Z.style, 'croft');
      assert(Z.mounts, 'a field you can ride');
      assert(Z.duskFloor && Z.duskFloor.from >= 0.76 && Z.duskFloor.to <= 0.85, 'a late-dusk light floor');
      for (const id of ['lf_last_lamp', 'lf_lamp_road', 'lf_scrapers_cut', 'lf_unlisted_houses', 'lf_the_ridge']) assert(Z.areas.some((a) => a.id === id), `area ${id}`);
      assert(Z.areas.find((a) => a.id === 'lf_last_lamp').safe, 'Last Lamp is safe');
      const ok = reachable('lampfall');
      for (const list of [Z.spawns, Z.npcs, Z.nodes, Z.lanterns]) for (const p of list) assert(ok(p.x, p.y), `${p.mob || p.npc || p.id} at ${p.x},${p.y} reachable`);
      for (const s of Z.signs) assert(noDash(s.text), `${s.id}: no dashes`);
      assert(noDash(Z.flavour), 'flavour');
      // the hub: the beacon, the inn, provisions, the board, Ysolde, the kitemaster, the lantern, the hitching post
      for (const k of ['beacon', 'board', 'hitch']) assert(Z.decor.some((d) => d.x === HUB[k][0] && d.y === HUB[k][1] && /^lf_/.test(d.t)), `the ${k} drawn`);
      assert(Z.lanterns.some((l) => l.id === 'lf_last_lamp'), 'Last Lamp has a lantern');
      // Brannoch's spot (lane s3elk, mounts.js): walkable, in the hub, nothing standing on it
      const [bx, by] = Z.spots.brannoch;
      assert(spotFree(Z, bx, by) && ok(bx, by), 'Brannoch`s spot is free and reachable');
      assert(!Z.spawns.some((s) => Math.abs(s.x - bx) <= 1 && Math.abs(s.y - by) <= 1) && !Z.npcs.some((n) => n.x === bx && n.y === by), 'nobody on it');
      assert(Math.abs(Z.spots.hitch[1] - by) <= 2, 'beside the hitching post');
      assert(fs.existsSync('D:/LQOnline/roadmap/notes/s3_brannoch_spot.txt'), 'the spot is written down for lane s3elk');
    },
  },
  {
    name: 'lampfall: the way in is a level 40 road gate in the Watchtower`s outer yard on the moor (and back), the kites from the outer yard and the Terrace once you have met Fenn; the mine`s adit at Scraper`s Cut',
    fn() {
      const C = content();
      const W = ZONES.world, Z = ZONES.lampfall;
      const j = W.joins.find((x) => x.to === 'lampfall');
      assert(j, 'a join on the world');
      eq(j.minLevel, 40, 'level 40');
      eq(j.x, LAMPFALL_GATE.x); eq(j.y, 0, 'the moor`s north rim, above the tower yard');
      assert(j.x > 140 && j.x < 156, 'east of the Watchtower (117, 7), in its outer yard');
      eq(`${j.tx},${j.ty}`, GATE.arrive.join(), 'lands at Last Lamp`s south gate');
      const back = Z.joins.find((x) => x.to === 'world');
      eq(`${back.tx},${back.ty}`, LAMPFALL_GATE.back.join(), 'and back below the gate');
      assert(spotFree(W, back.tx, back.ty), 'a free cell on the moor');
      // only one way in (decision 4: not the north-cliff cleft)
      eq(Object.values(ZONES).filter((z) => z.kind !== 'cave' && z.kind !== 'dungeon').flatMap((z) => (z.joins || []).filter((x) => x.to === 'lampfall')).length, 1, 'one way into Lampfall (the mine`s exit aside)');
      // the kites: Last Lamp and the outer yard, both level 40, routed to each other and to the Lower Cloister
      eq(LF_POINTS.last_lamp.minLevel, LAMPFALL_MIN_LEVEL); eq(LF_POINTS.outer_yard.minLevel, LAMPFALL_MIN_LEVEL);
      const R = C.travel.routes;
      for (const k of ['outer_yard>last_lamp', 'last_lamp>outer_yard', 'lower_cloister>last_lamp', 'last_lamp>lower_cloister']) assert(R[k], `a route ${k}`);
      const fenn = C.spawns.find((s) => s.npc === 'lf_kitemaster'), wyl = C.spawns.find((s) => s.npc === 'lf_yard_kitemaster');
      assert(fenn && fenn.zone === 'lampfall' && wyl && wyl.zone === 'world', 'Fenn at Last Lamp, Wyl in the outer yard');
      assert(Math.hypot(wyl.x - LAMPFALL_GATE.x, wyl.y - LAMPFALL_GATE.y) < 10, 'Wyl stands by the gate');
      // the mine's door
      const D = C.dungeons.lampblack_mine.door;
      eq(D.zone, 'lampfall'); eq(`${D.x},${D.y}`, `${MINE_DOOR.x},${MINE_DOOR.y}`); eq(D.minLevel, 40);
    },
  },
  {
    name: 'lampfall: 25 to 35 lamp cairns, radius about 5, the hub`s three never gutter; every cairn can be reached; no camp stands in a ring; the Unlisted drift past lamps',
    fn() {
      const Z = ZONES.lampfall, ok = reachable('lampfall');
      assert(Z.lamps.length >= 25 && Z.lamps.length <= 35, `${Z.lamps.length} lamps`);
      eq(new Set(Z.lamps.map((l) => l.id)).size, Z.lamps.length, 'ids unique');
      eq(Z.lamps.filter((l) => l.hub).length, 3, 'three hub lamps (the beacon and the two yard gates)');
      for (const l of Z.lamps) {
        assert(l.hub ? l.r >= 5 : l.r === 5, `${l.id}: radius ${l.r}`);
        let side = false; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (ok(l.x + dx, l.y + dy)) side = true;
        assert(side, `${l.id}: a cell beside it`);
      }
      eq(ROAD_LAMPS.length, 8, 'eight on the Lamp Road');
      for (const s of Z.spawns.filter((x) => !x.patrol && !/snuffer/.test(x.mob))) for (const l of Z.lamps) assert(Math.hypot(s.x - l.x, s.y - l.y) > l.r + 1, `${s.mob} at ${s.x},${s.y} in ${l.id}'s ring`);
      for (const c of CAMPS) assert(ok(c.x, c.y), `${c.id} reachable`);
      eq(Z.spawns.filter((s) => s.patrol).length, DRIFTERS.length, 'the drifters walk their roads');
      for (const s of Z.spawns.filter((x) => x.patrol)) eq(s.mob, 'lf_unlisted', 'only the Unlisted drift');
    },
  },
  {
    name: 'the lamp rule`s numbers: a 5 minute hold, a 30 s gutter (the ring shrinks), a 2 s relight, the dark x1.5; lampAt follows them; the hub never gutters',
    fn() {
      eq(LAMP_RULES.hold, 300); eq(LAMP_RULES.gutter, 30); eq(LAMP_RULES.relight, 2); eq(LAMP_RULES.dark, 1.5);
      eq(content45().lampRules.hold, 300, 'on the content');
      const R = LAMP_DEFAULTS, l = { id: 'x', r: 5 };
      const rec = { until: 1000 };
      eq(lampAt(rec, l, 0, R).lit, true); eq(lampAt(rec, l, 0, R).k, 1);
      const g = lampAt(rec, l, 1000 + 300, R);
      assert(g.lit && g.gutter && Math.abs(g.k - 0.5) < 0.01, `half way through the gutter: ${g.k}`);
      eq(lampAt(rec, l, 1000 + 600, R).lit, false, 'out after the gutter');
      eq(lampAt(null, l, 5, R).lit, false, 'never lit: dark');
      eq(lampAt(null, { ...l, hub: true }, 1e9, R).k, 1, 'the hub never gutters');
    },
  },
  {
    name: 'the lamp rule: in the dark a foe sees 1.5 times as far; a plain foe does not notice a hero standing in a lit ring; the Unlisted and elites still do',
    fn() {
      const { w, e, LP, A } = world();
      const hound = w.state.ents.find((m) => m.kind === 'mob' && m.template === 'lf_dusk_hound' && m.spawn.group === 'lf_camp_rd_a');
      at(e, Math.floor(hound.x / SUBT) - 6, Math.floor(hound.y / SUBT));
      assert(!LP.ringAt(e), 'the hero stands in the dark');
      const dark = A.aggroRadius(hound, e);
      const saved = w.internals.lamps; w.internals.lamps = null;
      const plain = A.aggroRadius(hound, e);
      w.internals.lamps = saved;
      assert(Math.abs(dark - plain * 1.5) < 0.01, `x1.5 in the dark (${plain} -> ${dark})`);
      const r1 = lamp('lf_lamp_road_1');
      at(e, r1.x - 1, r1.y);
      assert(LP.ringAt(e), 'now inside the first road lamp`s ring');
      eq(A.aggroRadius(hound, e), 0, 'a plain foe cannot notice her in the light');
      const un = w.state.ents.find((m) => m.kind === 'mob' && m.template === 'lf_unlisted');
      assert(A.aggroRadius(un, e) > 0, 'the Unlisted do');
      const sn = w.state.ents.find((m) => m.kind === 'mob' && m.template === 'lf_the_snuffer');
      assert(A.aggroRadius(sn, e) > 0, 'and the elite');
      // a hound five tiles off, outside the rim: two seconds of scans and it never comes
      const before = hound.ai.mode;
      for (let i = 0; i < 40; i++) w.step();
      eq(hound.ai.mode === 'combat', false, `the hound stays put (${before} -> ${hound.ai.mode})`);
    },
  },
  {
    name: 'the lamp rule: a pulled plain foe stops at a lit ring`s rim and leashes there within a few seconds; one already at your side follows you in and keeps hitting',
    fn() {
      const { w, id, e, LP, A } = world(4);
      const r1 = lamp('lf_lamp_road_1');
      const hound = w.state.ents.find((m) => m.kind === 'mob' && m.template === 'lf_dusk_hound' && m.spawn.group === 'lf_camp_rd_a');
      at(e, Math.floor(hound.x / SUBT) - 4, Math.floor(hound.y / SUBT));
      hound.tagger = id; A.engage(hound, e, false);
      at(e, r1.x - 1, r1.y);
      let entered = false;
      for (let i = 0; i < 20 * 8 && hound.ai.mode === 'combat'; i++) { w.step(); if (LP.ringAt(hound)) entered = true; }
      eq(entered, false, 'it never stepped into the ring');
      assert(hound.ai.mode !== 'combat', `it gave up at the rim (${hound.ai.mode})`);
      // the other one: at her side when she steps in
      const { w: w2, id: id2, e: e2, LP: LP2, A: A2 } = world(5);
      const h2 = w2.state.ents.find((m) => m.kind === 'mob' && m.template === 'lf_dusk_hound' && m.spawn.group === 'lf_camp_rd_a');
      at(e2, r1.x - 4, r1.y); h2.x = e2.x + 20 * 16; h2.y = e2.y;
      h2.tagger = id2; A2.engage(h2, e2, false);
      e2.x = (r1.x - 3) * SUBT + 128;   // one step: the edge of the ring, the hound at her side
      let hits = 0;
      for (let i = 0; i < 20 * 6; i++) { for (const ev of w2.step()) if (ev.type === 'damage' && ev.src === h2.id && ev.dst === id2) hits++; }
      assert(LP2.ringAt(e2), 'she stands in the light');
      assert(h2.ai.mode === 'combat' && hits > 0, `the hound at her side kept fighting (${h2.ai.mode}, ${hits} hits)`);
    },
  },
  {
    name: 'the lamp rule: a relight is a 2 s use broken by moving; it lights the lamp for everyone in the zone (the object hides), holds 5 minutes, gutters over 30 s (the object comes back), then goes out',
    fn() {
      const w = createWorld({ seed: 6, content: contentOnly45('lampfall') });
      const a = w.addPlayer({ name: 'Ann', cls: 'mender', zone: 'lampfall', x: 71, y: 92 }), b = w.addPlayer({ name: 'Bo', cls: 'warden', zone: 'lampfall', x: 71, y: 92 });
      w.setLevel(a, 42); w.setLevel(b, 42);
      const A = w.get(a), B = w.get(b), LP = w.internals.lamps;
      run(w, 3);
      const l = lamp('lf_lamp_road_7'), o = objOf(w, l.id);   // (no Unlisted drifts past this one)
      assert(o && !o.dead, 'a dark lamp`s object is out');
      at(A, l.x - 1, l.y);
      w.enqueue(a, { t: 'interact', id: o.id }); run(w, 10);
      w.enqueue(a, { t: 'move', dx: 1, dy: 0 }); run(w, 3); w.enqueue(a, { t: 'stop' }); run(w, 2);
      eq(w.snapshot().lamps.lampfall.lamps[l.id], 0, 'moving broke it: still dark');
      at(A, l.x - 1, l.y);
      w.enqueue(a, { t: 'interact', id: o.id }); const ev = run(w, 45);
      assert(ev.some((x) => x.type === 'lamp' && x.lamp === l.id && x.what === 'lit' && x.by === a), 'lit, by Ann');
      eq(w.snapshot().lamps.lampfall.lamps[l.id], 1, 'the ring at full');
      assert(o.dead, 'a lit lamp cannot be used: its object hides');
      // Bo, standing in it, is in the light: one state for the zone
      at(B, l.x, l.y + 2);
      assert(LP.ringAt(B), 'Bo is in the ring Ann lit');
      run(w, 20 * 300);
      const k = w.snapshot().lamps.lampfall.lamps[l.id];
      assert(k > 0 && k < 1, `guttering after 5 minutes (${k})`);
      assert(!o.dead, 'a guttering lamp can be relit');
      run(w, 20 * 31);
      eq(w.snapshot().lamps.lampfall.lamps[l.id], 0, 'out');
      // the hub
      eq(w.snapshot().lamps.lampfall.lamps.lf_lamp_beacon, 1, 'the beacon never gutters');
    },
  },
  {
    name: 'the lamp rule: the Unlisted put out a lit lamp they pass (after its grace), the Snuffer every lamp near his fight, Ysolde (the escort) relights the lamps she walks past',
    fn() {
      const { w, id, e, LP } = world(7, 44);
      const l = lamp('lf_lamp_road_4');
      LP.light('lampfall', l, null);
      w.state.lamps.lampfall[l.id].at = w.tick - 20 * 60;   // burned a minute: past the grace
      const un = w.state.ents.find((m) => m.kind === 'mob' && m.template === 'lf_unlisted' && m.spawn.patrol && m.spawn.patrol.id === 'lf_drift_road');
      un.x = (l.x - 1) * SUBT + 128; un.y = (l.y + 1) * SUBT - 16;
      const ev = run(w, 10);
      assert(ev.some((x) => x.type === 'lamp' && x.lamp === l.id && x.what === 'snuffed'), 'snuffed as it passed');
      eq(w.snapshot().lamps.lampfall.lamps[l.id], 0, 'dark');
      // a fresh relight is not undone under your hands
      LP.light('lampfall', l, e);
      run(w, 10);
      eq(w.snapshot().lamps.lampfall.lamps[l.id], 1, 'within its grace it stays lit');
      // the Snuffer
      const sn = w.state.ents.find((m) => m.kind === 'mob' && m.template === 'lf_the_snuffer');
      for (const id2 of ['lf_lamp_snuffer_w', 'lf_lamp_snuffer_e']) LP.light('lampfall', lamp(id2), e);
      at(e, Math.floor(sn.x / SUBT) - 3, Math.floor(sn.y / SUBT));
      sn.tagger = id; w.internals.ai.engage(sn, e, false);
      const ev2 = run(w, 10);
      eq(ev2.filter((x) => x.type === 'lamp' && x.what === 'snuffed' && /snuffer/.test(x.lamp)).length, 2, 'both of his lamps go out as the fight starts');
      // Ysolde on the road: a dark lamp she walks past is lit
      const l8 = lamp('lf_lamp_road_8');
      const ys = w.state.ents.find((x) => x.kind === 'npc' && x.template === 'lf_ysolde');
      eq(w.snapshot().lamps.lampfall.lamps[l8.id], 0, 'the top lamp is dark');
      ys.template = 'lf_ysolde_escort'; ys.x = (l8.x + 1) * SUBT + 128; ys.y = (l8.y + 1) * SUBT - 16;
      run(w, 10);
      eq(w.snapshot().lamps.lampfall.lamps[l8.id], 1, 'Ysolde lit it');
      ys.template = 'lf_ysolde';
    },
  },
  {
    name: 'the lamp rule`s save field: `lamps` lists the holds left; a new world takes them back (never longer than a relight); a broken one is ignored; SAVE_VERSION unchanged and main.js passes it through',
    fn() {
      const { w, id, LP } = world(8);
      LP.light('lampfall', lamp('lf_lamp_road_6'), w.get(id));
      run(w, 20 * 10);
      const s = w.saveFields(id);
      assert(s.lamps && s.lamps.lampfall && s.lamps.lampfall.lf_lamp_road_6 >= 285 && s.lamps.lampfall.lf_lamp_road_6 <= 291, `saved ${JSON.stringify(s.lamps)}`);
      assert(!('lf_lamp_beacon' in s.lamps.lampfall), 'the hub is not saved');
      const w2 = createWorld({ seed: 9, content: contentOnly45('lampfall') });
      const id2 = w2.addPlayer({ name: 'Ysa', cls: 'warden', zone: 'lampfall', x: 71, y: 92, lamps: { lampfall: { ...s.lamps.lampfall, lf_lamp_road_7: 99999, nope: 50 }, nowhere: { x: 3 } } });
      run(w2, 3);
      const L = w2.snapshot().lamps.lampfall.lamps;
      eq(L.lf_lamp_road_6, 1, 'restored lit');
      eq(L.lf_lamp_road_7, 1, 'a too-long hold is cut to a relight');
      const left = w2.saveFields(id2).lamps.lampfall.lf_lamp_road_7;
      assert(left <= 300, `held at most 300 s (${left})`);
      const w3 = createWorld({ seed: 9, content: contentOnly45('lampfall') });
      w3.addPlayer({ name: 'Z', cls: 'warden', zone: 'lampfall', x: 71, y: 92, lamps: 'broken' }); run(w3, 3);
      eq(SAVE_VERSION, 2, 'SAVE_VERSION unchanged');
      assert(/lamps: s\.lamps/.test(fs.readFileSync('src/main.js', 'utf8')), 'main.js passes the field back to addPlayer');
    },
  },
  {
    name: 'lampfall`s dusk floor (decision 5): the clock`s day and deep night are held to late dusk; inside the band it runs',
    fn() {
      const F = ZONES.lampfall.duskFloor;
      eq(duskTod(0.5, F), F.from, 'noon: late dusk');
      eq(duskTod(0.3, F), F.from, 'morning: late dusk');
      eq(duskTod(0.95, F), F.to, 'night: the last light');
      eq(duskTod(0.05, F), F.to, 'after midnight: the last light');
      eq(duskTod(0.8, F), 0.8, 'inside the band');
      eq(duskTod(0.5, null), 0.5, 'no floor: unchanged');
      assert(/duskTod\(dayFraction\(snap, view\), zone\.duskFloor\)/.test(fs.readFileSync('src/render3d/renderer3d.js', 'utf8')), 'the 3D renderer holds the light to it');
    },
  },
];
