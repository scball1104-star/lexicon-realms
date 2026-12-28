// gfxlook (2026-12-26): the HD look read hazy, grey and flat next to the base look (roadmap done/gfxlook.md). Measured
// causes and the changes, each checked here in node (the stills and their numbers are in the roadmap notes):
//   1. the aerial haze laid a veil of the bright horizon colour over the whole top-down frame: it now starts HAZE_CLEAR m
//      out (gfx_light.js hdHaze, the fog shader), so the game's own views are clear and long views still fade
//   2. the dusk (f 0.76) was lit by a blue moon key at the exposure cap, purple and dim once the haze stopped lighting it:
//      the blue hour's key is the afterglow's warm colour (hdGlowShare) and the camera opens further (EXP_MAX 2.6)
//   3. the night's edges, away from the lamps, sank to black: the camera opens further at night (EXP_NIGHT 2.8, the most gfxint F1 allows); the night
//      fill stays 0.8 (1.0 or more made f 0.74 brighter than 0.73 with EXP_MAX 2.6, gfxint F1)
//   4. the colour stayed under the base look's: the LUT's vibrance 0.10 -> 0.25 (dull colours only; greys stay grey)
// gfxlook2 (2026-12-27): the open field was still only about even with the base look (verify_gfxlook): the HD ground's
// detail gain and lift and the wider, brighter grass blades (world_hd.js HD_FIELD) are pinned here, and the dusk key's
// colour is pinned through hdKeyColor, the one helper frame() sets sun.color with (the verifier's F3: a changed frame()
// passed every test)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import * as PHYS from '../../src/render3d/sky_phys.js';
import { createSkyKit } from '../../src/render3d/sky_kit.js';
import { hdHaze, hdAerialShare, hdGlowShare, hdKeyLight, hdKeyColor, hdExposureWant } from '../../src/render3d/gfx_light.js';
import { gradeColor, CINEMATIC } from '../../src/render3d/post/hd_lut.js';
import { HD_FIELD, hdGroundSet, hdGrass } from '../../src/render3d/world_hd.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const sat = (c) => { const mx = Math.max(...c), mn = Math.min(...c); return mx > 0 ? (mx - mn) / mx : 0; };

// a point on the ground seen from a camera camY m up, at slant distance len (the ray drops camY m)
const ground = (hz, len, camY) => hdAerialShare(hz, len, camY, -camY);

export const tests = [
  {
    name: 'gfxlook 1: the HD haze leaves the game\'s top-down views clear and still fades the long views',
    fn() {
      const hz = hdHaze(0, 0);
      eq(hz[2], 35, 'clear for the first 35 m');
      // field camera (20 m out at 40 degrees: 12.9 m up), town camera (26 m at 57 degrees: 21.8 m up), phone (1.1 times
      // further): the frame's far corners are about 31 to 38 m away. None inside 35 m, under 1% at 38 m
      for (const camY of [12.9, 21.8, 14.2]) {
        for (let len = camY; len <= 35; len += 1) eq(ground(hz, len, camY), 0, `top-down ${camY} m up, ${len} m`);
        assert(ground(hz, 38, camY) < 0.01, `top-down ${camY} m up, 38 m: ${ground(hz, 38, camY).toFixed(4)}`);
      }
      // what it was: the same haze from the lens put 5 to 9% of the horizon colour on the top-down ground
      const old = [hz[0], hz[1], 0, hz[3]];
      assert(ground(old, 30, 21.8) > 0.05, `the old haze at 30 m: ${ground(old, 30, 21.8).toFixed(3)}`);
      // long views (the low camera, flight) still fade with distance, and never past the cap
      const low = (len) => hdAerialShare(hz, len, 6, -1);
      assert(low(150) > 0.2 && low(150) < hz[3] + 1e-9, `150 m along a low view: ${low(150).toFixed(3)}`);
      let prev = 0;
      for (let len = 0; len <= 400; len += 5) { const s = low(len); assert(s >= prev - 1e-12, `grows with distance at ${len} m`); prev = s; }
      // mist and rain bring the haze in to the lens (a misty day is hazy close up), and thicken it
      const mist = hdHaze(1, 0);
      eq(mist[2], 0, 'mist: no clear distance');
      assert(ground(mist, 30, 21.8) > 0.1, `mist at 30 m: ${ground(mist, 30, 21.8).toFixed(3)}`);
      assert(hdHaze(0, 1)[0] > hz[0], 'rain thickens it');
    },
  },
  {
    name: 'gfxlook 1: the fog shader and frame() use the clear distance (the GLSL and hdAerialShare agree)',
    fn() {
      // read from the source (installHdShaders patches three's chunks once per process, for the real renderer only)
      const src = read('src/render3d/gfx_light.js');
      const f = src.slice(src.indexOf('C.fog_fragment = `'), src.indexOf('#endif`;', src.indexOf('C.fog_fragment = `')));
      assert(f.includes('max( lrLen - lrHazeC.z, 0.0 )'), 'the aerial path starts at lrHazeC.z (the clear distance)');
      assert(f.includes('float lrH0 = max( cameraPosition.y, 0.0 );'), 'the height fog is measured from the ground (y 0)');
      assert(f.includes('min( 1.0 - exp( - lrHazeC.x * max( lrLen - lrHazeC.z, 0.0 ) * max( lrInt, 0.0 ) ), lrHazeC.w )'), 'the same formula as hdAerialShare');
      assert(/HAZE_C\.set\(hdHaze\(hs\.mist, hs\.rain\)\);/.test(src), 'frame() sets the haze from hdHaze');
    },
  },
  {
    name: 'gfxlook 2: the blue hour\'s key light is the warm afterglow, cooling to the moon as the night comes in',
    fn() {
      eq(hdGlowShare(0), 1); eq(hdGlowShare(0.55), 0); eq(hdGlowShare(1), 0); eq(hdGlowShare(-1), 1);
      let prev = 2;
      for (let k = 0; k <= 0.6; k += 0.02) { const g = hdGlowShare(k); assert(g <= prev + 1e-12, `falls with the night at ${k}`); prev = g; }
      // the handed-over key light's colour at the dusk (f 0.76) and in the night (f 0.9): hdKeyColor, the helper frame() sets sun.color with
      const scene = new THREE.Scene(); scene.fog = new THREE.Fog('#9fb4cc', 30, 70); scene.background = new THREE.Color('#9fb4cc');
      const kit = createSkyKit(THREE, scene, { tier: 'full', hd: true, phys: PHYS });
      const keyAt = (f) => {
        const hemi = new THREE.HemisphereLight('#c8d0ff', '#3a2e22', 1.0), sun = new THREE.DirectionalLight('#fff2dc', 2.0);
        const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.5, 74); camera.position.set(10, 13, 25);
        kit.frame({ f, sky: { lamps: 0, lum: 1 }, view: {}, zone: { id: 'world' }, area: null, now: 12, camera, focus: new THREE.Vector3(10, 0, 10), hemi, sun, dev: {} });
        const hs = kit.hdSky, k = hdKeyLight(hs), w = k.moonI / (k.moonI + k.sunI);
        return { c: hdKeyColor(THREE, new THREE.Color(), hs, k), w, I: k.sunI + k.moonI };
      };
      const dusk = keyAt(0.76), night = keyAt(0.9);
      assert(dusk.w > 0.9, `at f 0.76 the key is the handed-over one (w ${dusk.w.toFixed(2)})`);
      assert(dusk.c.r > dusk.c.b * 1.3, `dusk key warm: ${dusk.c.getHexString()}`);
      assert(night.c.b > night.c.r * 1.3, `night key the cool moon: ${night.c.getHexString()}`);
    },
  },
  {
    name: 'gfxlook 2 and 3: the camera opens to 2.6 at the dusk and 2.8 at night; noon and the fills are unchanged',
    fn() {
      assert(Math.abs(hdExposureWant(0.5, 0) - 2.6) < 1e-9, `dusk cap ${hdExposureWant(0.5, 0)}`);
      assert(Math.abs(hdExposureWant(0.3, 0.55) - 2.8) < 1e-9, `night cap ${hdExposureWant(0.3, 0.55)}`);
      assert(Math.abs(hdExposureWant(3.58, 0) - Math.pow(4.2 / 3.58, 0.8)) < 1e-9, 'a clear noon as before (about 1.14)');
      const night = hdKeyLight({ twK: 0.55, nightK: 0.55, sunG: { r: 0, g: 0, b: 0 }, cover: 0 });
      assert(Math.abs(night.hemiK - 0.8) < 1e-9, `night fill unchanged ${night.hemiK}`);
      const day = hdKeyLight({ twK: 0, nightK: 0, sunG: { r: 3, g: 3, b: 3 }, cover: 0 });
      assert(Math.abs(day.hemiK - 0.22) < 1e-9, `day fill unchanged ${day.hemiK}`);
    },
  },
  {
    name: 'gfxlook 4: the LUT lifts dull colours (vibrance 0.25), leaves rich ones and greys nearly alone',
    fn() {
      eq(CINEMATIC.vibrance, 0.25);
      const dull = [0.42, 0.48, 0.36], rich = [0.85, 0.2, 0.1];
      const was = (c) => gradeColor(...c, { ...CINEMATIC, vibrance: 0.10 });
      assert(sat(gradeColor(...dull)) > sat(was(dull)) + 0.02, `dull green gains: ${sat(was(dull)).toFixed(3)} -> ${sat(gradeColor(...dull)).toFixed(3)}`);
      assert(Math.abs(sat(gradeColor(...rich)) - sat(was(rich))) < 0.02, 'a rich red barely moves');
      for (let i = 0; i <= 16; i++) { const c = gradeColor(i / 16, i / 16, i / 16); assert(Math.max(...c) - Math.min(...c) < 0.04, `grey ${i} near neutral ${c}`); }
    },
  },
  {
    name: 'gfxlook2 1: the dusk key light\'s colour is pinned (warm afterglow), and frame() sets sun.color only through hdKeyColor',
    fn() {
      const scene = new THREE.Scene(); scene.fog = new THREE.Fog('#9fb4cc', 30, 70); scene.background = new THREE.Color('#9fb4cc');
      const kit = createSkyKit(THREE, scene, { tier: 'full', hd: true, phys: PHYS });
      const at = (f) => {
        const hemi = new THREE.HemisphereLight('#c8d0ff', '#3a2e22', 1.0), sun = new THREE.DirectionalLight('#fff2dc', 2.0);
        const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.5, 74); camera.position.set(10, 13, 25);
        kit.frame({ f, sky: { lamps: 0, lum: 1 }, view: {}, zone: { id: 'world' }, area: null, now: 12, camera, focus: new THREE.Vector3(10, 0, 10), hemi, sun, dev: {} });
        const hs = kit.hdSky, k = hdKeyLight(hs);
        return { hs, k, c: hdKeyColor(THREE, new THREE.Color(), hs, k) };
      };
      const near = (c, want, tag) => assert(Math.abs(c.r - want[0]) < 0.02 && Math.abs(c.g - want[1]) < 0.02 && Math.abs(c.b - want[2]) < 0.02,
        `${tag}: ${[c.r, c.g, c.b].map((v) => v.toFixed(3))} (pinned ${want})`);
      // linear rgb, measured 2026-12-27 (gfxlook2): noon the sun's own white, the game's dusk (f 0.76) the afterglow's orange,
      // the night the moon's blue
      near(at(0.5).c, [1.0, 0.922, 0.801], 'noon key');
      const dusk = at(0.76);
      near(dusk.c, [1.0, 0.419, 0.194], 'dusk key (f 0.76)');
      near(at(0.9).c, [0.275, 0.361, 1.0], 'night key (f 0.9)');
      // what the verifier's mutation gave (frame() back to the moon's colour alone, verify_gfxlook F3): this pin fails it
      const w = dusk.k.moonI / (dusk.k.moonI + dusk.k.sunI), s = Math.max(dusk.k.sunI, 1e-4);
      const old = new THREE.Color(dusk.hs.sunG.r / s, dusk.hs.sunG.g / s, dusk.hs.sunG.b / s).lerp(new THREE.Color('#8fa2ff'), w);
      assert(Math.abs(old.r - 1.0) > 0.2 && Math.abs(old.b - 0.194) > 0.2, `the moon-only dusk key would fail the pin: ${old.getHexString()}`);
      // frame(): in the key light's block sun.color is written only by hdKeyColor (the old mix written out there is gone)
      const src = read('src/render3d/gfx_light.js');
      const i0 = src.indexOf('// ---- the sun (or the moon) as the key light'), i1 = src.indexOf('if (areaSun > 0) {', i0);
      assert(i0 > 0 && i1 > i0, 'the key light block');
      const uses = src.slice(i0, i1).match(/[^\n;]*sun\.color[^\n;]*/g).map((l) => l.trim());
      eq(JSON.stringify(uses), JSON.stringify(['baseCol.copy(sun.color)', 'hdKeyColor(THREE, sun.color, hs, kl)']), 'sun.color in the key block');
    },
  },
  {
    name: 'gfxlook2 2: the HD field look (ground detail gain and lift, wider brighter blades) is pinned and reaches the shaders',
    async fn() {
      eq(JSON.stringify(HD_FIELD), JSON.stringify({ gain: 2.5, lift: 1.12, bladeW: [0.034, 0.055], bladeTip: 0.82, bladeLean: 0.15 }));
      const std = THREE.ShaderLib.standard;
      const sh = (f = std.fragmentShader) => ({ vertexShader: std.vertexShader, fragmentShader: f, uniforms: {} });
      // the ground: the splat on the shader as zone3d.js leaves it (its anchors put back by hand, as gfxworld does)
      const { hdGroundMaterial } = await import('../../src/render3d/world_hd.js');
      const gm = new THREE.MeshStandardMaterial(), g = sh(std.fragmentShader.replace('#include <map_fragment>', 'vec3 det = texture2D(tGrass, q).rgb;\n        det /= max(0.001, wg + w.r + w.g + w.b);'));
      hdGroundMaterial(gm, { hd: { aux: new THREE.Texture() } }); gm.onBeforeCompile(g);
      const f = g.fragmentShader;
      assert(f.includes('#define LR_GAIN 2.500') && f.includes('#define LR_LIFT 1.120'), 'the constants in the ground shader');
      assert(f.includes('c.rgb *= mix(1.0, max(0.47 + (lrLum - 0.47) * LR_GAIN, 0.05) / max(lrLum, 0.05), lrMul);'), 'the gain about the sets\' mean');
      assert(f.includes('return c.rgb * (0.5 / 0.47 * LR_LIFT);'), 'the lift');
      assert(f.includes('vec3 det = lrHdSplat(tc, w, wg, base, uv);'), 'the splat is in');
      assert(gm.customProgramCacheKey().endsWith('|lr_hdground2'), 'a new program key');
      // the gain on the grass set at the mip the game's camera samples (about 2): the value range nearly doubles, the mean holds
      const t = hdGroundSet().grass, n = t.image.width, d = t.image.data;
      let s0 = 0, s1 = 0, q0 = 0, q1 = 0, m = 0;
      for (let y = 0; y < n; y += 4) for (let x = 0; x < n; x += 4) {
        let L = 0; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const o = ((y + j) * n + x + i) * 4; L += (0.2126 * d[o] + 0.7152 * d[o + 1] + 0.0722 * d[o + 2]) / 255 / 16; }
        const L2 = Math.max(0.47 + (L - 0.47) * HD_FIELD.gain, 0.05);
        s0 += L; s1 += L2; q0 += L * L; q1 += L2 * L2; m++;
      }
      const sd0 = Math.sqrt(q0 / m - (s0 / m) ** 2), sd1 = Math.sqrt(q1 / m - (s1 / m) ** 2);
      assert(sd1 / sd0 > 2.4 && Math.abs(s1 / m - s0 / m) < 0.006, `grass detail at mip 2: std ${sd0.toFixed(3)} -> ${sd1.toFixed(3)}, mean ${(s0 / m).toFixed(3)} -> ${(s1 / m).toFixed(3)}`);
      // the blades: root width, tip brightness and the shading normal, from the clump the grass draws
      const prev = globalThis.document;
      const ctx = new Proxy({}, { get: (o, k) => (k === 'createImageData' || k === 'getImageData' ? (w, h) => ({ data: new Uint8ClampedArray((w.width || w) * (h || w.height || 1) * 4) }) : o[k] !== undefined ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
      globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
      let gr;
      try { gr = hdGrass(new THREE.Texture(), 64, 64); } finally { globalThis.document = prev; }
      const P = gr.geo.attributes.position, C = gr.geo.attributes.color;
      let wMin = 9, wMax = 0, tip = 0;
      for (let b = 0; b < 9; b++) {
        const i = b * 8, w = Math.hypot(P.getX(i) - P.getX(i + 1), P.getZ(i) - P.getZ(i + 1)) / 2;
        wMin = Math.min(wMin, w); wMax = Math.max(wMax, w); tip += C.getY(i + 6) / 9;
      }
      assert(wMin >= HD_FIELD.bladeW[0] - 1e-6 && wMax <= HD_FIELD.bladeW[1] + 1e-6 && wMin > 0.03, `blade root widths ${wMin.toFixed(3)} to ${wMax.toFixed(3)} m`);
      assert(tip > 1.2, `the tips average ${tip.toFixed(2)} times the ground colour (1.12 before gfxlook2)`);
      const v = sh(); gr.mat.onBeforeCompile(v);
      assert(v.vertexShader.includes('vec3 objectNormal = normalize(mix(vec3(0.0, 1.0, 0.0), lrBN, 0.150));'), 'the blades\' shading normal');
      eq(gr.mat.customProgramCacheKey(), 'lr_hd_grass2');
    },
  },
  {
    name: 'gfxlook2 3: the HD AA pass sharpens the luma where it finds no edge, held inside the neighbourhood (no halo)',
    async fn() {
      const { FXAA_FRAG } = await import('../../src/render3d/post/hd_shaders.js');
      assert(FXAA_FRAG.includes('#define SHARP 0.45'), 'the amount');
      assert(FXAA_FRAG.includes('float lS2 = clamp(lM + SHARP * (lM - 0.25 * (lN + lS + lE + lW)), mn, mx);'), 'clamped to the neighbours\' range');
      assert(FXAA_FRAG.includes('gl_FragColor = vec4(cM.rgb * (lS2 / max(lM, 1e-4)), 1.0); return;'), 'colour scaled by the luma (hue kept)');
      // the same in js: a flat patch is unchanged, a bump grows but never past its brightest neighbour
      const sharp = (m, n) => Math.min(Math.max(...n, m), Math.max(Math.min(...n, m), m + 0.45 * (m - n.reduce((a, b) => a + b) / 4)));
      eq(sharp(0.5, [0.5, 0.5, 0.5, 0.5]), 0.5);
      eq(sharp(0.6, [0.5, 0.5, 0.55, 0.5]), 0.6, 'a local peak is held at its own value (no overshoot)');
      const mid = sharp(0.53, [0.5, 0.5, 0.56, 0.5]);
      assert(mid > 0.535 && mid <= 0.56, `a mid value moves away from the mean, inside the range: ${mid}`);
    },
  },
];
