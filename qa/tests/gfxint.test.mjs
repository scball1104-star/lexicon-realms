// gfxint fix 1 (2026-12-25): the three findings of the merged HD branch's verify (roadmap notes/verify_gfxint.md).
//   F1: with the flag on the light falls smoothly from the afternoon to the night (the game's own dusk, f 0.76, was
//       darker than the night: the sun set before the night fill came in).
//   F2: an HD shader patch runs once per program, also on a clone that copied an already patched hook (zone3d.js
//       tintMat), which declared 'uHdT' twice and dropped the leaves at 844x390.
//   F3: with the flag off no HD code module is fetched: every one is reached only through gfx_hd.js's import().
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import * as PHYS from '../../src/render3d/sky_phys.js';
import { createSkyKit } from '../../src/render3d/sky_kit.js';
import { moonDir } from '../../src/render3d/sky_rig.js';
import { hdKeyLight, hdSceneE, hdExposureWant } from '../../src/render3d/gfx_light.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
// world_hd.js paints its textures through textures.js, which needs a canvas: a do-nothing one is enough in node
function withCanvas(fn) {
  const prev = globalThis.document;
  const ctx = new Proxy({}, { get: (o, k) => (k === 'createImageData' || k === 'getImageData' ? (w, h) => ({ data: new Uint8ClampedArray((w.width || w) * (h || w.height || 1) * 4) }) : o[k] !== undefined ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  return Promise.resolve().then(fn).finally(() => { globalThis.document = prev; });
}

/** The HD light on the scene at day fraction f, as gfx_light.js frame() sets it: the key (sun and moon handed over by
 *  strength, never lower than 0.3), the sky, the fill, and the exposure for it. L = E * exposure, the brightness proxy. */
function lightAt(kit, scene, f) {
  const hemi = new THREE.HemisphereLight('#c8d0ff', '#3a2e22', 1.0), sun = new THREE.DirectionalLight('#fff2dc', 2.0);
  const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.5, 74); camera.position.set(10, 13, 25);
  kit.frame({ f, sky: { lamps: 0, lum: 1 }, view: {}, zone: { id: 'world' }, area: null, now: 12, camera, focus: new THREE.Vector3(10, 0, 10), hemi, sun, dev: {} });
  const hs = kit.hdSky, k = hdKeyLight(hs), m = moonDir();
  const w = k.moonI > 0 ? k.moonI / (k.moonI + k.sunI) : 0;
  const keyY = Math.max(hs.sun[1], 0.3) * (1 - w) + m[1] * w;
  const E = hdSceneE(k.sunI + k.moonI, keyY, hs.skyUp, k.hemiK);
  return { twK: hs.twK, nightK: hs.nightK, k, E, L: E * hdExposureWant(E, hs.nightK) };   // kit.hdSky is one object, rewritten each frame
}

export const tests = [
  {
    name: 'gfxint F1: with the flag on the light falls smoothly from the afternoon into the night (no hole at the dusk, f 0.76)',
    fn() {
      const scene = new THREE.Scene(); scene.fog = new THREE.Fog('#9fb4cc', 30, 70); scene.background = new THREE.Color('#9fb4cc');
      const kit = createSkyKit(THREE, scene, { tier: 'full', hd: true, phys: PHYS });
      const at = {};
      for (let i = 60; i <= 85; i++) at[i] = lightAt(kit, scene, i / 100);
      for (let i = 61; i <= 85; i++) assert(at[i].L <= at[i - 1].L * 1.01, `never brighter later in the evening: f 0.${i} ${at[i].L.toFixed(3)} after ${at[i - 1].L.toFixed(3)}`);
      for (let i = 61; i <= 85; i++) assert(at[i].L >= at[i - 1].L * 0.75, `no sudden drop: f 0.${i} ${at[i].L.toFixed(3)} after ${at[i - 1].L.toFixed(3)}`);
      assert(at[76].L >= at[80].L, `the dusk is at least as bright as the night (${at[76].L.toFixed(3)} vs ${at[80].L.toFixed(3)})`);
      // the afternoon and the night are what they were: the twilight weight is nothing up to f 0.73 and all of the night after
      for (let i = 60; i <= 73; i++) assert(at[i].twK < 0.002 && at[i].k.moonI < 0.002, `the afternoon unchanged at f 0.${i}`);
      for (let i = 80; i <= 85; i++) eq(at[i].twK, at[i].nightK, `the night unchanged at f 0.${i}`);
      // the dawn mirrors it: brighter every step from the night to the morning
      let prev = lightAt(kit, scene, 0.2).L;
      for (let i = 21; i <= 32; i++) { const L = lightAt(kit, scene, i / 100).L; assert(L >= prev * 0.99, `the dawn never dims: f 0.${i}`); prev = L; }
    },
  },
  {
    name: 'gfxint F2: an HD scene or ground patch runs once, also on a clone that copied an already patched hook (zone3d.js tintMat)',
    fn() { return withCanvas(async () => {
      const W = await import('../../src/render3d/world_hd.js');
      const std = THREE.ShaderLib.standard;
      const sh = () => ({ vertexShader: std.vertexShader, fragmentShader: std.fragmentShader, uniforms: {} });
      const count = (s, t) => s.split(t).length - 1;
      for (const kind of ['leaf', 'bark', 'plant', 'rock']) {
        const geo = new THREE.BoxGeometry(1, 2, 1);
        const m = new THREE.MeshStandardMaterial({ name: kind === 'leaf' ? 'Leaves_TwistedTree' : kind });
        W.hdPatchSceneMaterial(m, kind, geo);
        const one = sh(); m.onBeforeCompile(one);
        // zone3d.js tintMat on a dyed material: a clone that keeps the patched hook and its key; the batcher patches it again
        const c = m.clone(); c.color.multiply(new THREE.Color('#c0d0a0')); c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey;
        W.hdPatchSceneMaterial(c, kind, geo);
        const two = sh(); c.onBeforeCompile(two);
        eq(count(two.vertexShader, W.HD_MARK_SCENE), 1, `${kind}: one mark`);
        eq(two.vertexShader, one.vertexShader, `${kind}: the clone's vertex shader is the original's`);
        eq(two.fragmentShader, one.fragmentShader, `${kind}: and its fragment shader`);
        if (kind !== 'rock') eq(count(two.vertexShader, 'uniform float uHdT;'), 1, `${kind}: uHdT declared once`);
        else eq(count(two.vertexShader, 'varying vec3 vHdWP;'), 1, 'rock: vHdWP declared once');
        assert(two.uniforms.uHdT || kind === 'rock', `${kind}: the uniforms are still bound`);
      }
      // the ground: a material handed through hdGroundMaterial twice keeps one patch
      // (on the shader as zone3d.js leaves it, its anchors put back by hand as gfxworld's test does: a missing anchor is
      // recorded in the shared HDW.stats.missing, which that test reads after this one)
      const gsh = () => ({ vertexShader: std.vertexShader, fragmentShader: std.fragmentShader.replace('#include <map_fragment>', 'vec3 det = texture2D(tGrass, q).rgb;\n        det /= max(0.001, wg + w.r + w.g + w.b);\n          col = mix(col, cob, pm);'), uniforms: {} });
      const gm = new THREE.MeshStandardMaterial(), kit = { hd: { aux: new THREE.Texture() } };
      W.hdGroundMaterial(gm, kit);
      const g1 = gsh(); gm.onBeforeCompile(g1);
      W.hdGroundMaterial(gm, kit);
      const g2 = gsh(); gm.onBeforeCompile(g2);
      eq(count(g2.vertexShader, W.HD_MARK_GROUND), 1, 'ground: one mark');
      eq(g2.vertexShader, g1.vertexShader, 'ground: patched once');
      eq(count(g2.vertexShader, 'varying float vHdY;'), 1, 'ground: vHdY declared once');
      eq(JSON.stringify(W.HDW.stats.missing), '[]', 'every anchor found (nothing left in the shared list for the tests after)');
    }); },
  },
  {
    name: 'gfxint F3: flag off no HD code module is fetched (none is reached by a static import; gfx_hd.js loads them only with the flag)',
    async fn() {
      const HDMOD = /(?:^|\/)render3d\/(gfx_light|gfx_tier|gfx_hdri|world_hd|sky_phys|materials_hd)\.js$|(?:^|\/)render3d\/post\//;
      // every module the game loads with the flag off: main.js and the 3D renderer (main.js imports it on the 3D path),
      // their static imports and re-exports, all the way down
      const seen = new Set(), todo = ['src/main.js', 'src/render3d/renderer3d.js'];
      while (todo.length) {
        const f = todo.pop();
        if (seen.has(f)) continue;
        seen.add(f);
        const s = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
        for (const m of s.matchAll(/^\s*(?:import|export)\s[^'";]*?from\s*['"](\.{1,2}\/[^'"]+)['"]|^\s*import\s*['"](\.{1,2}\/[^'"]+)['"]/gm)) {
          const to = path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1] || m[2]));
          if (to.endsWith('.js')) todo.push(to);
        }
      }
      assert(seen.size > 100, `the walk found the game (${seen.size} modules)`);
      const hd = [...seen].filter((f) => HDMOD.test(f));
      eq(hd.join(), '', 'no HD code module behind a static import');
      assert(seen.has('src/render3d/gfx_hd.js') && seen.has('src/render3d/gfx_flag.js') && seen.has('src/render3d/gfx_setting.js'), 'the loader, the flag and the Settings row are the small HD files a flag-off load reads');
      // the loader fetches the four only behind the flag
      const g = read('src/render3d/gfx_hd.js');
      assert(/const on = gfxHD\(\);/.test(g) && /= on\s*\n?\s*\? await Promise\.all\(\[import\('\.\/gfx_light\.js'\), import\('\.\/gfx_tier\.js'\), import\('\.\/world_hd\.js'\), import\('\.\/sky_phys\.js'\)\]\)/.test(g), 'gfx_hd.js: import() only when gfxHD()');
      const { HD } = await import('../../src/render3d/gfx_hd.js');
      eq(HD.on, false, 'off in node');
      eq(HD.light, null); eq(HD.phys, null);
      eq(HD.world.HDW.on, false, 'world stub: off');
      eq(HD.tier.gfxTier(), null, 'tier stub: no HD tier');
      // the Settings row still works with the flag off (its own small module), and gfx_tier.js still offers it
      const T = await import('../../src/render3d/gfx_tier.js'), S = await import('../../src/render3d/gfx_setting.js');
      assert(T.hdMenuShown === S.hdMenuShown && T.setHd === S.setHd && T.hdNoteSeen === S.hdNoteSeen, 'gfx_tier.js re-exports the Settings row');
      assert(/import \{ hdMenuShown, setHd \} from '\.\.\/render3d\/gfx_setting\.js';/.test(read('src/ui/menus.js')), 'menus.js reads the small module');
    },
  },
];
