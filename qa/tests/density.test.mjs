// density lane (BACKLOG 247, 2026-12-26): denser HD worlds (src/render3d/density/, behind gfx_flag.js ?gfx=hd and the
// desktop high tier). Flag off nothing is fetched or drawn; the scatter is the same every visit; it keeps roads, doors,
// NPCs, nodes, signs, squares and the arrival clear; solid-looking props stand only where the sim already blocks or
// hug a building's wall; and the instance ceilings hold.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { ZONES } from '../../src/data/maps/index.js';
import { groundMasks, terrainGrid } from '../../src/render3d/ground_plan.js';
import { CAPS, CLUTTER_KINDS, CLUTTER_R, LEVELS, LOW_H, TOWN_H, WALL_SPAN, denseClutterChunk, denseGrassChunk, denseKeep, denseProps, densityOn, dungeonClutter, questSpots, _test as PT } from '../../src/render3d/density/plan.js';
import { densityLevel } from '../../src/render3d/density/setting.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TILES = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'tiles', 'tiles.json'), 'utf8'));
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const prep = (id) => { const z = ZONES[id], terr = terrainGrid(z, TILES); return { z, terr, masks: groundMasks(z, terr, { tilesDb: TILES }) }; };
const HDQ = { low: false, grass: true, ground: true, hd: { name: 'hd' } };
const OUT = ['world', 'valewyn', 'emberpeak', 'millrace', 'saffron', 'rootbound', 'far_margin'].filter((id) => ZONES[id]);
function withCanvas(fn) {
  const prev = globalThis.document;
  const ctx = new Proxy({}, { get: (o, k) => (k === 'createImageData' || k === 'getImageData' ? (w, h) => ({ data: new Uint8ClampedArray((w.width || w) * (h || w.height || 1) * 4) }) : o[k] !== undefined ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  return Promise.resolve().then(fn).finally(() => { globalThis.document = prev; });
}

export const tests = [
  {
    name: 'density: flag off, a phone or Low quality draws nothing new (no module fetched, every hook guarded, the tier gate)',
    async fn() {
      const { DN } = await import('../../src/render3d/density/index.js');
      eq(DN, null, 'flag off in node: density3d.js not fetched');
      eq(densityLevel(), 'high', 'default level');
      assert(densityOn(HDQ) === LEVELS.high, 'desktop HD: on');
      eq(densityOn({ ...HDQ, hd: undefined }), null, 'HD flag off');
      eq(densityOn({ ...HDQ, low: true, grass: false, ground: false }), null, 'phone / Low quality (renderer3d.js: low on touch)');
      eq(densityOn({ ...HDQ, ground: false }), null, '?ground=off');
      eq(densityOn(HDQ, 'off'), null, 'level Off');
      for (const f of ['src/render3d/zone3d.js', 'src/render3d/ground_kit.js']) {
        const lines = src(f).split('\n').filter((l) => /\bDN\.\w+\(/.test(l.replace(/\/\/.*$/, '')));
        assert(lines.length >= 1, `${f} has its density hooks`);
        for (const l of lines) assert(/&& DN\)/.test(l), `${f}: unguarded density call: ${l.trim().slice(0, 140)}`);
      }
      // the Settings row shows only with HD on (and never on a phone)
      assert(/if \(!touch && gfxHD\(\)\) choice\([^\n]*'gfxdensity'/.test(src('src/ui/menus.js')), 'menus.js density row gated');
      // render only: no sim import, no write to the map
      for (const f of ['plan.js', 'density3d.js', 'index.js', 'setting.js']) {
        const s = src(`src/render3d/density/${f}`);
        assert(!/from '\.\.\/\.\.\/sim\//.test(s), `${f}: no sim import`);
        assert(!/zone\.(collision|ground|legend|decor|w|h)\s*=[^=]/.test(s) && !/zone\.(collision|ground)\[[^\]]*\]\s*=[^=]/.test(s), `${f}: no write to the map`);
      }
    },
  },
  {
    name: 'density: the scatter is the same every build (props, fill grass, clutter, dungeon) and differs between zones',
    fn() {
      const { z, terr, masks } = prep('world');
      const a = denseProps(z, terr, masks, TILES, LEVELS.high), b = denseProps(z, terr, masks, TILES, LEVELS.high);
      eq(JSON.stringify(a), JSON.stringify(b), 'props deterministic');
      assert(a.length > 200, `the world has props (${a.length})`);
      // the build takes it a band of rows at a time (zone3d.js yields between bands): the same props
      const st = {}, banded = [];
      for (let y0 = 0; y0 < z.h; y0 += 32) banded.push(...denseProps(z, terr, masks, TILES, LEVELS.high, null, [y0, y0 + 32], st));
      eq(JSON.stringify(banded), JSON.stringify(a), 'banded = whole');
      const K = denseKeep(z, terr, masks, TILES);
      for (const [i, j] of [[10, 9], [6, 4], [12, 6]]) {
        eq(denseGrassChunk(K, masks, null, i, j, 16, LEVELS.high).join(), denseGrassChunk(K, masks, null, i, j, 16, LEVELS.high).join(), 'grass deterministic');
        const c1 = denseClutterChunk(K, masks, null, null, z, terr, i, j, 16, LEVELS.high), c2 = denseClutterChunk(K, masks, null, null, z, terr, i, j, 16, LEVELS.high);
        for (const k of CLUTTER_KINDS) eq(c1[k].join(), c2[k].join(), `clutter ${k} deterministic`);
      }
      const d1 = dungeonClutter(ZONES.barrow, LEVELS.high), d2 = dungeonClutter(ZONES.barrow, LEVELS.high);
      eq(d1.rubble.join(), d2.rubble.join(), 'dungeon deterministic');
      assert(d1.rubble.length > 0, 'the barrow has rubble');
      // a lower level is a subset in count
      assert(denseProps(z, terr, masks, TILES, LEVELS.low).length < a.length, 'low has fewer props');
    },
  },
  {
    name: 'density: props keep off roads, squares, doors, NPCs, nodes, signs, water and decor; solid ones only on blocked tiles or a wall',
    fn() {
      for (const id of OUT) {
        const { z, terr, masks } = prep(id);
        const K = denseKeep(z, terr, masks, TILES), W = z.w;
        const P = denseProps(z, terr, masks, TILES, LEVELS.high);
        const cell = new Map();
        for (const p of P) {
          const tx = Math.floor(p.x), ty = Math.floor(p.z), i = ty * W + tx, t = terr[ty][tx];
          assert(!K.keep[i] && !K.road[i] && !K.door[i] && !K.bld[i] && !masks.busy[i] && !masks.plaza[i], `${id}: ${p.kind} on a kept tile ${tx},${ty}`);
          assert(!/^(water|shallow|x1_tarn|ink)$/.test(t), `${id}: ${p.kind} in water ${tx},${ty}`);
          if (K.walk[i]) {
            assert(p.wall, `${id}: ${p.kind} on a walkable tile away from a wall ${tx},${ty}`); assert(p.h <= 0.85, `${id}: a tall prop on a walkable tile`);
            // never in a passage: the open ground across the prop's tile is at least WALL_SPAN tiles (a 2-tile gap stays bare)
            const along = K.bld[i - 1] || K.bld[i + 1] ? [1, 0] : [0, 1];
            let n = 1;
            for (let k = 1; n < WALL_SPAN && K.walk[(ty - along[1] * k) * W + tx - along[0] * k]; k++) n++;
            for (let k = 1; n < WALL_SPAN && K.walk[(ty + along[1] * k) * W + tx + along[0] * k]; k++) n++;
            assert(n >= WALL_SPAN, `${id}: ${p.kind} in a ${n}-tile passage ${tx},${ty}`);
          }
          if (TOWN_H[p.kind]) assert(p.h <= TOWN_H[p.kind] * 1.1 + 1e-9, `${id}: ${p.kind} ${p.h} m is taller than a real one`);
          if (p.kind === 'bucket') assert(p.h <= 0.4, `${id}: a bucket ${p.h} m tall`);
          if (p.kind !== 'lamp' && p.kind !== 'fence' && ((ty > 0 && K.walk[i - W]) || (ty > 1 && K.walk[i - 2 * W]))) assert(p.h <= LOW_H + 1e-9, `${id}: ${p.kind} ${p.h} m on the camera side of a path ${tx},${ty}`);
          const ck = `${Math.floor(p.x / 48)},${Math.floor(p.z / 48)}`; cell.set(ck, (cell.get(ck) || 0) + 1);
        }
        assert(P.length <= CAPS.props, `${id}: props cap (${P.length})`);
        for (const [k, n] of cell) assert(n <= CAPS.propsCell, `${id}: cell ${k} cap (${n})`);
        // and nothing within reach of a click target or a door
        for (const o of [...(z.npcs || []), ...(z.nodes || []), ...(z.signs || [])]) for (const p of P) assert(Math.hypot(p.x - (o.x + 0.5), p.z - (o.y + 0.5)) > 1.4, `${id}: ${p.kind} at a click target ${o.x},${o.y}`);
        for (const j of [...(z.joins || []), ...(z.doors || [])]) for (const p of P) assert(!(p.x > j.x - 2 && p.x < j.x + (j.w || 1) + 2 && p.z > j.y - 2 && p.z < j.y + (j.h || 1) + 2), `${id}: ${p.kind} at a door or join`);
        // quest spots (explore objectives): no prop within 2 tiles
        for (const [qx, qy] of questSpots().get(id) || []) for (const p of P) { const dx = Math.floor(p.x) - Math.floor(qx), dy = Math.floor(p.z) - Math.floor(qy); assert(dx * dx + dy * dy > PT.QUEST_KEEP_R ** 2, `${id}: ${p.kind} at a quest spot ${qx},${qy}`); }
      }
      // the Far Margin road spot the verifier found a crate beside (64, 74) is in the list
      assert((questSpots().get('far_margin') || []).some(([x, y]) => Math.floor(x) === 64 && Math.floor(y) === 74), 'Far Margin quest spot 64,74 read');
    },
  },
  {
    name: 'density: fill grass only on grass, clutter never on a road, square, water, decor or kept spot, dungeon rubble only on floor by the walls',
    fn() {
      for (const id of OUT) {
        const { z, terr, masks } = prep(id);
        const K = denseKeep(z, terr, masks, TILES), W = z.w;
        let ng = 0, nc = 0;
        for (let j = 0; j < Math.ceil(z.h / 16); j += 3) for (let i = 0; i < Math.ceil(z.w / 16); i += 3) {
          const g = denseGrassChunk(K, masks, null, i, j, 16, LEVELS.high);
          for (let q = 0; q < g.length; q += 6) { const t = Math.floor(g[q + 2]) * W + Math.floor(g[q]); assert(masks.grass[t], `${id}: fill grass off the grass`); ng++; }
          const c = denseClutterChunk(K, masks, null, null, z, terr, i, j, 16, LEVELS.high);
          for (const k of CLUTTER_KINDS) for (let q = 0; q < c[k].length; q += 8) {
            const tx = Math.floor(c[k][q]), ty = Math.floor(c[k][q + 2]), t = ty * W + tx;
            assert(!K.road[t] && !K.keep[t] && !K.bld[t] && !K.door[t] && !masks.busy[t] && !masks.plaza[t], `${id}: ${k} on a kept tile ${tx},${ty}`);
            assert(!/^(water|shallow|x1_tarn|ink)$/.test(terr[ty][tx]), `${id}: ${k} in water`);
            nc++;
          }
        }
        assert(ng > 0 || id === 'saffron' || id === 'emberpeak', `${id}: some fill grass (${ng})`);
        assert(nc > 0, `${id}: some clutter (${nc})`);
      }
      for (const id of ['barrow', 'watchtower', 'rootcellar', 'tollhall'].filter((k) => ZONES[k])) {
        const z = ZONES[id], d = dungeonClutter(z, LEVELS.high);
        for (const k of ['rubble', 'bone']) {
          assert(d[k].length / 8 <= CAPS.dungeon, `${id}: ${k} cap`);
          for (let q = 0; q < d[k].length; q += 8) {
            const tx = Math.floor(d[k][q]), ty = Math.floor(d[k][q + 2]);
            eq(z.collision[ty][tx], '.', `${id}: ${k} on the floor`);
            for (const j of [...(z.joins || []), ...(z.doors || [])]) assert(!(tx >= j.x - 2 && tx < j.x + (j.w || 1) + 2 && ty >= j.y - 2 && ty < j.y + (j.h || 1) + 2), `${id}: ${k} at an exit`);
            // chests and word doors (closed cells, face, stones, its chest) stay bare
            const D = z.dungeon || {}, near = (x, y) => Math.abs(tx - x) <= 1 && Math.abs(ty - y) <= 1;
            for (const c of D.chests || []) assert(!near(c.x, c.y), `${id}: ${k} at chest ${c.id}`);
            for (const wd of D.wordDoors || []) {
              for (const [cx, cy] of wd.cells || []) assert(!near(cx, cy), `${id}: ${k} in word door ${wd.id}`);
              for (const [sx, sy] of wd.stones || []) assert(!near(sx, sy), `${id}: ${k} at a stone of ${wd.id}`);
              if (wd.chest) assert(!near(wd.chest.x, wd.chest.y), `${id}: ${k} at ${wd.chest.id}`);
            }
          }
        }
      }
    },
  },
  {
    name: 'density: the instance caps hold (fill grass and clutter within reach anywhere in a big zone; the meshes never pass CAPS)',
    fn() { return withCanvas(async () => {
      const W3 = await import('../../src/render3d/world_hd.js');
      const D3 = await import('../../src/render3d/density/density3d.js');
      const THREE = await import('../../src/vendor/three/three.module.min.js');
      for (const id of ['world', 'valewyn']) {
        const { z, terr, masks } = prep(id);
        const hf = W3.hdHeightField(z, masks), Z = W3.hdZone(z, masks, terr, TILES);
        const kit = { masks, hf, h: hf ? hf.at : () => 0, hd: { Z } };
        const group = new THREE.Group();
        const d = D3.attachDense(kit, group, { quality: HDQ, groundTex: null, zone: z, terr, tilesDb: TILES, CH: 16 });
        assert(d, `${id}: attached`);
        let maxC = 0;
        for (let k = 0; k < 14; k++) {
          const x = 20 + ((k * 97) % Math.max(1, z.w - 40)), y = 20 + ((k * 61) % Math.max(1, z.h - 40));
          d.cull(x, y, 1);
          for (const kind of CLUTTER_KINDS) { assert(d.meshes[kind].count <= CAPS.clutter, `${id}: ${kind} cap`); maxC = Math.max(maxC, d.meshes[kind].count); }
          // the fill grass within its reach stays under its cap (so the cap never cuts a near chunk)
          let ng = 0;
          for (let j = Math.floor((y - LEVELS.high.grassR) / 16); j <= Math.floor((y + LEVELS.high.grassR) / 16); j++) for (let i = Math.floor((x - LEVELS.high.grassR) / 16); i <= Math.floor((x + LEVELS.high.grassR) / 16); i++) if (i >= 0 && j >= 0) ng += denseGrassChunk(d.K, masks, null, i, j, 16, LEVELS.high).length / 6;
          assert(ng <= CAPS.grass, `${id}: fill grass within reach under the cap (${ng})`);
        }
        assert(maxC > 0, `${id}: clutter drawn`);
        d.cull(60, 60, 0.5);   // a Quality step down: fewer
        d.dispose();
        assert(CLUTTER_R < 36, 'clutter reach inside the grass ring');
      }
    }); },
  },
  {
    name: 'density: the shader patches find their anchors (world_hd.js grass fade, three r170 color_vertex and begin_vertex)',
    fn() { return withCanvas(async () => {
      const THREE = await import('../../src/vendor/three/three.module.min.js');
      const W3 = await import('../../src/render3d/world_hd.js');
      const D3 = await import('../../src/render3d/density/density3d.js');
      const std = THREE.ShaderLib.standard;
      const sh = () => ({ vertexShader: std.vertexShader, fragmentShader: std.fragmentShader, uniforms: {} });
      const hg = W3.hdGrass(new THREE.Texture(), 64, 64);
      const m = D3._test.fillGrassMat(hg, { uDnR: { value: new THREE.Vector3() } });
      const s1 = sh(); m.onBeforeCompile(s1);
      assert(s1.vertexShader.includes('uDnR.z * 0.55'), 'fill grass fade patched');
      assert(s1.uniforms.uHdT, 'the wind clock is shared');
      eq(JSON.stringify(D3.DSTATS.missing), '[]', 'no anchor missing');
      const cm = D3._test.clutterMat(THREE.DoubleSide, D3._test.UD);
      const s2 = sh(); cm.onBeforeCompile(s2);
      assert(s2.vertexShader.includes('lrTint') && s2.vertexShader.includes('uDnC.z * 0.6'), 'clutter patched');
      assert(!s2.vertexShader.includes('#include <color_vertex>'), 'color_vertex replaced');
      // the bucket's matte copy: no metal left (a full-metal trim renders black without reflections), its own batch key
      const metal = new THREE.MeshStandardMaterial({ metalness: 1, roughness: 0.3, name: 'MI_Trim_Metal' }); metal.metalnessMap = new THREE.Texture();
      const pr = { url: 'props/Bucket_Wooden_1.gltf', box: new THREE.Box3(), parts: [{ geometry: new THREE.BufferGeometry(), material: metal, matrix: new THREE.Matrix4() }] };
      const mp = D3._test.matteProto(pr);
      eq(mp.parts[0].material.metalness, 0, 'matte'); eq(mp.parts[0].material.metalnessMap, null, 'no metal map'); eq(metal.metalness, 1, 'the shared material untouched');
      assert(mp.url !== pr.url && D3._test.matteProto(pr) === mp, 'own key, cached');
      for (const k of [...CLUTTER_KINDS, 'rubble', 'bone']) { const g = D3._test.GEO[k](); assert(g.attributes.lrTint && g.attributes.lrSway && g.attributes.color, `${k} attributes`); assert(g.attributes.position.count < 2000, `${k} is light (${g.attributes.position.count})`); }
    }); },
  },
];
