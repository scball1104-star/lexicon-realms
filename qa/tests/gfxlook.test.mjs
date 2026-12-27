// gfxlook (2026-12-26): the HD look read hazy, grey and flat next to the base look (roadmap done/gfxlook.md). Measured
// causes and the changes, each checked here in node (the stills and their numbers are in the roadmap notes):
//   1. the aerial haze laid a veil of the bright horizon colour over the whole top-down frame: it now starts HAZE_CLEAR m
//      out (gfx_light.js hdHaze, the fog shader), so the game's own views are clear and long views still fade
//   2. the dusk (f 0.76) was lit by a blue moon key at the exposure cap, purple and dim once the haze stopped lighting it:
//      the blue hour's key is the afterglow's warm colour (hdGlowShare) and the camera opens further (EXP_MAX 2.6)
//   3. the night's edges, away from the lamps, sank to black: the camera opens further at night (EXP_NIGHT 2.4); the night
//      fill stays 0.8 (1.0 or more made f 0.74 brighter than 0.73 with EXP_MAX 2.6, gfxint F1)
//   4. the colour stayed under the base look's: the LUT's vibrance 0.10 -> 0.25 (dull colours only; greys stay grey)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import * as PHYS from '../../src/render3d/sky_phys.js';
import { createSkyKit } from '../../src/render3d/sky_kit.js';
import { hdHaze, hdAerialShare, hdGlowShare, hdKeyLight, hdExposureWant } from '../../src/render3d/gfx_light.js';
import { gradeColor, CINEMATIC } from '../../src/render3d/post/hd_lut.js';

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
      // the handed-over key light's colour at the dusk (f 0.76) and in the night (f 0.9), as frame() mixes it
      const scene = new THREE.Scene(); scene.fog = new THREE.Fog('#9fb4cc', 30, 70); scene.background = new THREE.Color('#9fb4cc');
      const kit = createSkyKit(THREE, scene, { tier: 'full', hd: true, phys: PHYS });
      const keyAt = (f) => {
        const hemi = new THREE.HemisphereLight('#c8d0ff', '#3a2e22', 1.0), sun = new THREE.DirectionalLight('#fff2dc', 2.0);
        const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.5, 74); camera.position.set(10, 13, 25);
        kit.frame({ f, sky: { lamps: 0, lum: 1 }, view: {}, zone: { id: 'world' }, area: null, now: 12, camera, focus: new THREE.Vector3(10, 0, 10), hemi, sun, dev: {} });
        const hs = kit.hdSky, k = hdKeyLight(hs), w = k.moonI / (k.moonI + k.sunI);
        const c = new THREE.Color(hs.sunG.r / Math.max(k.sunI, 1e-4), hs.sunG.g / Math.max(k.sunI, 1e-4), hs.sunG.b / Math.max(k.sunI, 1e-4));
        return { c: c.lerp(new THREE.Color('#8fa2ff').lerp(new THREE.Color('#ffb07c'), hdGlowShare(hs.nightK)), w), w, I: k.sunI + k.moonI };
      };
      const dusk = keyAt(0.76), night = keyAt(0.9);
      assert(dusk.w > 0.9, `at f 0.76 the key is the handed-over one (w ${dusk.w.toFixed(2)})`);
      assert(dusk.c.r > dusk.c.b * 1.3, `dusk key warm: ${dusk.c.getHexString()}`);
      assert(night.c.b > night.c.r * 1.3, `night key the cool moon: ${night.c.getHexString()}`);
    },
  },
  {
    name: 'gfxlook 2 and 3: the camera opens to 2.6 at the dusk and 2.4 at night; noon and the fills are unchanged',
    fn() {
      assert(Math.abs(hdExposureWant(0.5, 0) - 2.6) < 1e-9, `dusk cap ${hdExposureWant(0.5, 0)}`);
      assert(Math.abs(hdExposureWant(0.3, 0.55) - 2.4) < 1e-9, `night cap ${hdExposureWant(0.3, 0.55)}`);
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
];
