// The Far Margin, the zone (cap 50, stage 4, 2026-12-01; D:/LQOnline/stage4/BRIEF_cap50_far_margin.md sections 1.1, 1.3,
// 1.4 and 7, decisions 2, 3, 4 and 16). The zone's shape and places, its way in over Lampfall's Ridge (a level 45 join)
// and the kites, the ten survey marks (one per sub-area), the map and collision agreeing where the minimap draws drafted
// ground, the scriptorium's door spot for lane s4dun, the Wave B stubs staying inert, the node rows, the lazy 3D module.
import { assert, eq, content, reachable } from './_harness.mjs';
import { noDash } from './_cap50.mjs';
import { ZONES, PLACES } from '../../src/data/maps/index.js';
import { spotFree } from '../../src/sim/collision.js';
import { DUNGEONS } from '../../src/data/dungeons.js';
import { FM_POINTS, FAR_MARGIN_MIN_LEVEL, INK_RULES } from '../../src/data/far_margin.js';
import { NODE_AREAS } from '../../src/data/professions.js';
import { NODE_POINTS } from '../../src/data/prof_nodes.js';
import { marginRuns } from '../../src/ui/margin_marks.js';
import { AREAS, MARKS, KITE_POSTS, GATE, HUB, SCRIPT_DOOR, CAMPS, CAMP_FOES, SKETCH_HOUSES, SKETCH_HILLS } from '../../tools/maps/zone_far_margin.mjs';
import { MARGIN_ROAD } from '../../tools/maps/zone_lampfall.mjs';
import scriptoriumStub from '../../src/data/maps/scriptorium.js';
import tollhallStub from '../../src/data/maps/tollhall.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

export const tests = [
  {
    name: 'far margin: 144 x 96, a field you can ride, levels 45 to 50, style salt, the world clock (no light floor); Unmarked, the Salt Pans, the Pencil Reach, the Drafted Hamlet, the Shingle, the Last Headland; everything reachable; no dashes',
    fn() {
      const Z = ZONES.far_margin;
      eq(Z.w, 144); eq(Z.h, 96); eq(Z.kind, 'field'); eq(Z.levels.join(), '45,50'); eq(Z.style, 'salt');
      assert(Z.mounts, 'a field you can ride');
      assert(!Z.duskFloor, 'decision 16: the Far Margin follows the world clock');
      for (const n of ['Unmarked', 'The Salt Pans', 'The Pencil Reach', 'The Drafted Hamlet', 'The Shingle', 'The Last Headland']) assert(Z.areas.some((a) => a.name === n), `area ${n}`);
      assert(Z.areas.find((a) => a.id === 'fm_unmarked').safe, 'Unmarked is safe');
      for (const a of AREAS.filter((x) => x.id !== 'fm_unmarked')) assert(a.levels[0] >= 46 && a.levels[1] <= 50, `${a.id}: levels 46 to 50 (${a.levels})`);
      const ok = reachable('far_margin');
      for (const list of [Z.spawns, Z.npcs, Z.lanterns]) for (const p of list) assert(ok(p.x, p.y), `${p.mob || p.npc || p.id} at ${p.x},${p.y} reachable`);
      for (const s of Z.signs) assert(noDash(s.text), `${s.id}: no dashes`);
      assert(noDash(Z.flavour) && noDash(Z.name), 'flavour and name');
      // the hub: the map table, the board, the bare post (no sign on the road), the inn, the lantern
      for (const k of ['table', 'board', 'post']) assert(Z.decor.some((d) => d.x === HUB[k][0] && d.y === HUB[k][1] && /^fm_/.test(d.t)), `the ${k} drawn`);
      assert(Z.decor.some((d) => d.t === 'inn') && Z.lanterns.some((l) => l.id === 'fm_unmarked'), 'the Blank House and Unmarked`s lantern');
      assert(!Z.signs.some((s) => s.x === GATE.x && s.y >= 85), 'no sign on the road in');
      // the scriptorium on the headland, the map's end past it, the sea along the east
      assert(Z.decor.some((d) => d.t === 'fm_scriptorium') && Z.decor.some((d) => d.t === 'fm_edge'), 'the scriptorium and the end of the map');
      for (let y = 0; y < Z.h; y += 8) assert(Z.collision[y][Z.w - 1] === '~', `the sea on the east edge (row ${y})`);
    },
  },
  {
    name: 'far margin: the way in is a level 45 road over Lampfall`s Ridge (and back); the kites from Unmarked, Last Lamp and three marks; one way in',
    fn() {
      const C = content();
      const L = ZONES.lampfall, Z = ZONES.far_margin;
      const j = L.joins.find((x) => x.to === 'far_margin');
      assert(j, 'a join in Lampfall');
      eq(j.minLevel, 45, 'level 45'); eq(FAR_MARGIN_MIN_LEVEL, 45);
      eq(j.y, 0, 'Lampfall`s north rim'); assert(j.x >= 66 && j.x <= 78, 'at the top of the Lamp Road (the Ridge Top)');
      eq(`${j.tx},${j.ty}`, GATE.arrive.join(), 'lands at Unmarked`s south road');
      assert(spotFree(Z, j.tx, j.ty) && reachable('far_margin')(j.tx, j.ty), 'a free, reachable cell');
      const back = Z.joins.find((x) => x.to === 'lampfall');
      eq(`${back.tx},${back.ty}`, MARGIN_ROAD.back.join(), 'and back below the Ridge Top');
      assert(spotFree(L, back.tx, back.ty) && reachable('lampfall')(back.tx, back.ty), 'a free, reachable cell in Lampfall');
      eq(Object.values(ZONES).filter((z) => z.kind !== 'cave' && z.kind !== 'dungeon').flatMap((z) => (z.joins || []).filter((x) => x.to === 'far_margin')).length, 1, 'one way in');
      // the Lampfall map changed only where the road opens (the top cells) and by the join
      assert(L.decor.some((d) => d.t === 'lf_far_ridge'), 'Lampfall`s far ridge prop is still there');
      // kites: Unmarked, three marks, all level 45, each with its kitemaster; routed to Last Lamp and the outer yard
      for (const p of Object.values(FM_POINTS)) {
        eq(p.minLevel, 45, `${p.id}: level 45`);
        const s = C.spawns.find((x) => x.npc === p.npc);
        assert(s && s.zone === 'far_margin' && Math.hypot(s.x - p.x, s.y - p.y) <= 1, `${p.id}: ${p.npc} stands there`);
        assert(spotFree(Z, p.land[0], p.land[1]), `${p.id}: lands on a free cell`);
      }
      eq(MARKS.filter((m) => m.kite).length, 3, 'three marks are kite points');
      for (const m of MARKS.filter((x) => x.kite)) { assert(FM_POINTS[m.kite] && KITE_POSTS[m.kite], `${m.id}: ${m.kite}`); assert(Math.hypot(KITE_POSTS[m.kite][0] - m.x, KITE_POSTS[m.kite][1] - m.y) <= 4, `${m.kite} beside its mark`); }
      const R = C.travel.routes;
      for (const k of ['unmarked>last_lamp', 'last_lamp>unmarked', 'unmarked>outer_yard', 'fm_kite_headland>last_lamp', 'unmarked>fm_kite_shingle']) assert(R[k], `a route ${k}`);
      eq(R['unmarked>outer_yard'].legs.map((l) => l.zone).join('>'), 'far_margin>lampfall>world', 'down over the Ridge, Lampfall, the moor');
      eq(C.travel.inns.fm_innkeeper.id, 'blank_house', 'the Blank House is an inn');
    },
  },
  {
    name: 'far margin: ten survey marks, one per sub-area, the areas tile the zone without overlap; each pillar blocks and its use cell is free and reachable; no camp spawns on a mark; the ink rule`s numbers',
    fn() {
      const Z = ZONES.far_margin, ok = reachable('far_margin');
      eq(Z.marks.length, 10, 'about 10 (decision 3)');
      eq(new Set(Z.marks.map((m) => m.id)).size, 10, 'ids unique');
      eq(new Set(Z.marks.map((m) => m.area)).size, 10, 'one mark per area');
      const cover = new Uint8Array(Z.w * Z.h);
      for (const a of AREAS) for (let y = a.y; y < a.y + a.h; y++) for (let x = a.x; x < a.x + a.w; x++) cover[y * Z.w + x]++;
      assert(cover.every((c) => c === 1), 'the eleven areas tile the zone, no gaps, no overlaps');
      for (const m of Z.marks) {
        const a = Z.areas.find((x) => x.id === m.area);
        assert(a && m.x >= a.x && m.y >= a.y && m.x < a.x + a.w && m.y < a.y + a.h, `${m.id} inside ${m.area}`);
        eq(Z.collision[m.y][m.x], '#', `${m.id}: the pillar blocks`);
        assert(spotFree(Z, m.x, m.y + 1) && ok(m.x, m.y + 1), `${m.id}: its use cell (south) is free and reachable`);
        assert(Z.decor.some((d) => d.t === 'fm_mark' && d.x === m.x && d.y === m.y && d.mark === m.id), `${m.id}: drawn`);
        for (const s of Z.spawns) assert(Math.hypot(s.x - m.x, s.y - m.y) >= 3, `${s.mob} at ${s.x},${s.y} on top of ${m.id}`);
      }
      assert(!Z.areas.find((a) => a.id === 'fm_unmarked').mark, 'the hub has no mark (it is never drafted)');
      eq(INK_RULES.cast, 3); eq(INK_RULES.rise, 0.3); eq(INK_RULES.riseElite, 0.15); eq(INK_RULES.fade, 2);
      eq(content().inkRules.cast, 3, 'on the content');
    },
  },
  {
    name: 'far margin: the minimap papers over drafted ground only on walkable cells (map and collision agree), and drops an area the moment its mark is inked',
    fn() {
      const Z = ZONES.far_margin;
      const runs = marginRuns(Z, []);
      let cells = 0;
      for (const [y, x0, x1] of runs) for (let x = x0; x <= x1; x++) { eq(Z.collision[y][x], '.', `paper over a blocked cell at ${x},${y}`); cells++; }
      // every walkable cell of every mark area is papered, the hub never
      const hub = AREAS.find((a) => a.id === 'fm_unmarked');
      let want = 0;
      for (const a of AREAS.filter((x) => x.id !== 'fm_unmarked')) for (let y = a.y; y < a.y + a.h; y++) for (let x = a.x; x < a.x + a.w; x++) if (Z.collision[y][x] === '.') want++;
      eq(cells, want, 'all of the drafted walkable ground');
      for (const [y, x0, x1] of runs) assert(y < hub.y || x1 < hub.x || x0 >= hub.x + hub.w, 'never the hub');
      const one = marginRuns(Z, ['fm_mark_pans_w']);
      const pw = AREAS.find((a) => a.id === 'fm_pans_w');
      assert(one.length < runs.length && !one.some(([y, x0]) => y >= pw.y && y < pw.y + pw.h && x0 >= pw.x && x0 < pw.x + pw.w), 'the inked area is the baked map again');
      eq(marginRuns(Z, Z.marks.map((m) => m.id)).length, 0, 'all inked: nothing drawn');
      eq(marginRuns(ZONES.lampfall, []).length, 0, 'a zone without marks: nothing');
    },
  },
  {
    name: 'far margin: camps of 2 or 3 at their area`s levels (gulls in threes, the Blank Surveyor alone), reachable; the sketched hills and houses block what they show',
    fn() {
      const Z = ZONES.far_margin, ok = reachable('far_margin');
      for (const c of CAMPS) {
        const here = Z.spawns.filter((s) => s.group === c.id), want = CAMP_FOES[c.id];
        assert(want && here.length === want.length, `${c.id}: foes`);
        if (c.elite) { eq(here.length, 1, 'the Surveyor alone'); continue; }
        assert(want.length >= 2 && want.length <= 3, `${c.id}: 2 or 3`);
        const a = AREAS.find((x) => x.id === c.area);
        assert(c.level >= a.levels[0] && c.level <= a.levels[1], `${c.id}: level ${c.level} in ${a.levels}`);
        assert(c.x >= a.x && c.y >= a.y && c.x < a.x + a.w && c.y < a.y + a.h, `${c.id} inside ${c.area}`);
        for (const s of here) { eq(s.level, c.level); assert(ok(s.x, s.y), `${s.mob} at ${s.x},${s.y}`); }
      }
      for (const s of Z.spawns.filter((x) => x.mob === 'fm_salt_gull' && x.pack)) eq(s.pack >= 2, true);
      for (const [x, y] of SKETCH_HOUSES) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) eq(Z.collision[y + dy][x + dx], '#', `house ${x},${y} blocks`);
      for (const [x, y] of SKETCH_HILLS) eq(Z.collision[y][x], '#', `hill ${x},${y} blocks`);
      for (const d of Z.decor.filter((x) => /^fm_sketch_/.test(x.t))) { assert(d.area && Z.marks.some((m) => m.area === d.area), `${d.t} at ${d.x},${d.y} names a mark area`); eq(Z.collision[d.y][d.x], '#', `${d.t} at ${d.x},${d.y} blocks`); }
    },
  },
  {
    name: 'far margin: the scriptorium`s door cell for lane s4dun (walkable, reachable, its step in front free); the scriptorium and the Tollhall are inert stubs until their DUNGEONS entries exist',
    fn() {
      const Z = ZONES.far_margin, ok = reachable('far_margin');
      const d = Z.spots.scriptoriumDoor;
      eq(`${d.x},${d.y}`, `${SCRIPT_DOOR.x},${SCRIPT_DOOR.y}`);
      eq(d.minLevel, 47, 'min level 47 (brief section 2)');
      assert(ok(d.x, d.y) && ok(d.out[0], d.out[1]) && spotFree(Z, d.out[0], d.out[1]), 'the door cell and its step');
      eq(Z.collision[d.y][d.x - 1] + Z.collision[d.y][d.x + 1], '##', 'a notch in the gable wall, not a gap');
      for (const [id, stub] of [['scriptorium', scriptoriumStub], ['tollhall', tollhallStub]]) {
        eq(stub.id, id); eq(stub.kind, 'dungeon');
        assert(!DUNGEONS[id] || PLACES[id], `${id}: registered when (and only when) DUNGEONS has it`);
        if (!DUNGEONS[id]) { assert(!PLACES[id] && !ZONES[id], `${id}: not a place yet`); }
      }
      const idx = read('src/data/maps/index.js');
      assert(/import scriptorium from '\.\/scriptorium\.js'/.test(idx) && /import tollhall from '\.\/tollhall\.js'/.test(idx), 'index.js imports both stubs (Wave B touches no shared file)');
    },
  },
  {
    name: 'far margin: Keeper (tier 7) seams and beds, 30 each, on the zone`s own walkable, reachable cells, clear of the hub, the marks and the camps',
    fn() {
      const Z = ZONES.far_margin, ok = reachable('far_margin');
      const A = NODE_AREAS.far_margin;
      assert(A && A.zone === 'far_margin' && A.ore === 'lampstone_seam' && A.herb === 'wickreed_bed', 'tier 7 kinds (decision 15: no new rank)');
      const P = NODE_POINTS.far_margin;
      eq(P.ore.length, 30); eq(P.herb.length, 30);
      const hub = AREAS.find((a) => a.id === 'fm_unmarked');
      for (const [x, y] of [...P.ore, ...P.herb]) {
        assert(ok(x, y) && Z.collision[y][x] === '.', `node ${x},${y} walkable`);
        assert(!(x >= hub.x - 2 && y >= hub.y - 2 && x < hub.x + hub.w + 2 && y < hub.y + hub.h + 2), `node ${x},${y} in the hub`);
        for (const m of Z.marks) assert(Math.max(Math.abs(m.x - x), Math.abs(m.y - y)) > 3, `node ${x},${y} by ${m.id}`);
      }
    },
  },
  {
    name: 'far margin: the 3D module (margin3d.js) loads lazily through zone3d.js like lampfall3d.js; nothing imports it up front; its props are code-built (no new pack files)',
    fn() {
      const z = read('src/render3d/zone3d.js');
      assert(/import\('\.\/margin3d\.js'\)/.test(z), 'zone3d.js loads margin3d.js with import()');
      for (const dir of ['src/render3d', 'src/ui', 'src/sim', 'src/data', 'src']) {
        for (const f of fs.readdirSync(path.join(ROOT, dir)).filter((x) => x.endsWith('.js'))) {
          const s = read(`${dir}/${f}`);
          assert(!/^\s*import\s[^;]*?from\s+['"][^'"]*\/margin3d\.js['"]/m.test(s), `${dir}/${f} imports margin3d.js up front`);
        }
      }
      const m = read('src/render3d/margin3d.js');
      assert(!/\.(glb|gltf|fbx|obj)['"]/.test(m), 'no model files');
      const r = read('src/render3d/renderer3d.js');
      assert(/import \{ tickMargin3d \} from '\.\/zone3d\.js';/.test(r), 'the renderer ticks it through zone3d.js');
    },
  },
];
