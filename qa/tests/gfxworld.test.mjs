// gfxworld lane (2026-12-24): the HD world tier (src/render3d/world_hd.js, behind gfx_flag.js ?gfx=hd). With the flag
// off nothing changes (no kit extras, the same hills); with it on the hills stay flat wherever the walk is, the ground
// clutter keeps off roads, squares, water and props, and every shader patch finds its anchor in three's shaders and in
// zone3d.js / ground_kit.js / water_kit.js (a moved anchor would silently drop a layer).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { ZONES } from '../../src/data/maps/index.js';
import { groundMasks, heightField, terrainGrid } from '../../src/render3d/ground_plan.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TILES = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'tiles', 'tiles.json'), 'utf8'));
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const prep = (id) => { const z = ZONES[id], terr = terrainGrid(z, TILES); return { z, terr, masks: groundMasks(z, terr, { tilesDb: TILES }) }; };
// world_hd.js paints its textures through textures.js, which needs a canvas: a do-nothing one is enough in node
function withCanvas(fn) {
  const prev = globalThis.document;
  const ctx = new Proxy({}, { get: (o, k) => (k === 'createImageData' || k === 'getImageData' ? (w, h) => ({ data: new Uint8ClampedArray((w.width || w) * (h || w.height || 1) * 4) }) : o[k] !== undefined ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  return Promise.resolve().then(fn).finally(() => { globalThis.document = prev; });   // another test's stub is put back
}

export const tests = [
  {
    name: 'gfxworld: flag off (no ?gfx=hd) the kit has no HD extras and the same hills as before, and every hook is guarded',
    async fn() {
      const { HDW } = await import('../../src/render3d/world_hd.js');
      const { createGroundKit } = await import('../../src/render3d/ground_kit.js');
      eq(HDW.on, false, 'flag off in node');
      const { z, terr, masks } = prep('world');
      const kit = createGroundKit(z, { terr, quality: { low: false, grass: true, ground: true }, tilesDb: TILES });
      eq(kit.hd, null, 'no HD extras');
      const hf = heightField(z, masks);
      eq(kit.hf.h.length, hf.h.length, 'same grid');
      for (let i = 0; i < hf.h.length; i += 97) eq(kit.hf.h[i], hf.h[i], `same height ${i}`);
      // every call into world_hd.js from the shared modules sits behind the flag (or behind kit.hd, set only with it)
      for (const f of ['src/render3d/zone3d.js', 'src/render3d/ground_kit.js']) {
        const lines = src(f).split('\n').filter((l) => /\bhd[A-Z]\w*\(|tickWorldHD\(/.test(l.replace(/\/\/.*$/, '')) && !/^import /.test(l));
        assert(lines.length >= 3, `${f} has its HD hooks (${lines.length})`);
        for (const l of lines) assert(/HDW\.on|kit\.hd|kit && HDW\.on|hg \?/.test(l), `${f}: unguarded HD call: ${l.trim().slice(0, 140)}`);
      }
    },
  },
  {
    name: 'gfxworld: the HD hills are zero wherever the ground must stay flat (roads, squares, water, props, towns) and at the border',
    async fn() {
      const { hdHeightField } = await import('../../src/render3d/world_hd.js');
      for (const id of ['world', 'valewyn', 'emberpeak', 'valley']) {
        if (!ZONES[id]) continue;
        const { z, masks } = prep(id);
        const hf = hdHeightField(z, masks);
        if (!hf) continue;
        let bad = 0, max = 0;
        for (let y = 0; y < z.h; y++) for (let x = 0; x < z.w; x++) {
          if (masks.flat[y * z.w + x] > 0) continue;
          for (const [px, pz] of [[x + 0.5, y + 0.5], [x + 0.1, y + 0.1], [x + 0.9, y + 0.9]]) if (Math.abs(hf.at(px, pz)) > 0.06) bad++;
        }
        for (const v of hf.h) max = Math.max(max, Math.abs(v));
        eq(bad, 0, `${id}: no hill on a flat tile`);
        assert(max > 0.2 && max < 1.0, `${id}: some relief, under a metre (${max.toFixed(2)})`);
      }
    },
  },
  {
    name: 'gfxworld: ground clutter never lands on a road\'s middle, a square, water, a prop or a fence line, and is the same every build',
    async fn() {
      const { hdHeightField, hdZone, clutterChunk } = await import('../../src/render3d/world_hd.js');
      const { z, terr, masks } = prep('world');
      const H = { masks, hf: hdHeightField(z, masks), Z: hdZone(z, masks, terr, TILES) };
      let n = 0;
      for (let j = 0; j < Math.ceil(z.h / 16); j++) for (let i = 0; i < Math.ceil(z.w / 16); i++) {
        const a = clutterChunk(H, i, j, 16), b = clutterChunk(H, i, j, 16);
        for (const k of Object.keys(a)) {
          eq(a[k].length, b[k].length, 'deterministic');
          for (let q = 0; q < a[k].length; q += 6) {
            const tx = Math.floor(a[k][q]), tz = Math.floor(a[k][q + 2]), t = tz * z.w + tx;
            assert(!masks.busy[t] && !masks.plaza[t] && !H.Z.water[t] && masks.cls[t] !== 2, `${k} at ${tx},${tz}`);
            if (k !== 'pebble') assert(masks.cls[t] !== 1, `${k} on a road at ${tx},${tz}`);
            n++;
          }
        }
      }
      assert(n > 500, `the world has clutter (${n})`);
    },
  },
  {
    name: 'gfxworld: every HD shader patch finds its anchors (three r170 chunks, zone3d.js ground and water, ground_kit.js cobbles, water_kit.js sky)',
    fn() { return withCanvas(async () => {
      const THREE = await import('../../src/vendor/three/three.module.min.js');
      const W = await import('../../src/render3d/world_hd.js');
      const std = THREE.ShaderLib.standard;
      const z3 = src('src/render3d/zone3d.js'), gk = src('src/render3d/ground_kit.js'), wk = src('src/render3d/water_kit.js');
      assert(/vec3 det = texture2D\(tGrass, q\)[^\n]*\n\s*det \/= max\(0\.001, wg \+ w\.r \+ w\.g \+ w\.b\);/.test(z3), 'zone3d.js ground splat lines');
      assert(gk.includes('          col = mix(col, cob, pm);'), 'ground_kit.js cobble line');
      assert(z3.includes('float edge = smoothstep(0.32, 0.6, a);'), 'zone3d.js water edge line');
      assert(wk.includes('outgoingLight = mix(outgoingLight, skyc, F * k) + glint * k;'), 'water_kit.js sky line');
      const sh = (f = std.fragmentShader) => ({ vertexShader: std.vertexShader, fragmentShader: f, uniforms: {} });
      const g = W.hdGrass(new THREE.Texture(), 64, 64); g.mat.onBeforeCompile(sh());
      for (const kind of ['leaf', 'bark', 'plant', 'rock']) { const m = new THREE.MeshStandardMaterial(); W.hdPatchSceneMaterial(m, kind, new THREE.BoxGeometry(1, 2, 1)); m.onBeforeCompile(sh()); }
      // the ground and water patches run on the shader as zone3d.js leaves it: its anchors put back by hand here
      const gm = new THREE.MeshStandardMaterial();
      const kit = { hd: { aux: new THREE.Texture() } };
      W.hdGroundMaterial(gm, kit);
      gm.onBeforeCompile(sh(std.fragmentShader.replace('#include <map_fragment>', 'vec3 det = texture2D(tGrass, q).rgb;\n        det /= max(0.001, wg + w.r + w.g + w.b);\n          col = mix(col, cob, pm);')));
      W.hdWaterPatch(sh(std.fragmentShader.replace('#include <color_fragment>', 'float edge = smoothstep(0.32, 0.6, a);').replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, skyc, F * k) + glint * k;')));
      eq(JSON.stringify(W.HDW.stats.missing), '[]', 'no anchor missing');
    }); },
  },
  {
    name: 'gfxworld: render only (world_hd.js imports no sim, writes no map field) and the flag file is the shared one',
    fn() {
      const s = src('src/render3d/world_hd.js');
      assert(!/from '\.\.\/sim\//.test(s), 'no sim import');
      assert(!/zone\.(collision|ground|legend|decor|w|h)\s*=[^=]/.test(s) && !/zone\.(collision|ground)\[[^\]]*\]\s*=[^=]/.test(s), 'no write to the map');
      assert(src('src/render3d/gfx_flag.js').includes("get('gfx') === 'hd'"), 'gfx_flag.js reads ?gfx=hd');
    },
  },
];
