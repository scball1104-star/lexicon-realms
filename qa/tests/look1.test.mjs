// look1 (2026-12-01): the critic's three first-hour look items (rescore Top 10 items 1, 3 and 4).
//   1. no dither square at the spawn: low props (a well and its roof, carts, fences) stay solid round the hero and thin
//      only where they cover its upper body (src/render3d/cutaway.js, zone3d.js seeThrough and batcher)
//   3. the start tunic never reads as bare skin: the Warden's padded jerkin is a slate grey-blue with a dark edge
//      (src/render3d/outfit/catalog.js)
//   4. title framing: HELD at the 2026-12-02 integration (the new title frame pulled extra NPC models: first load 8.36 MB
//      over the 8 MB line); the reworked title camera and its test live in qa/tests/titlecam.test.mjs (backlog titlecam)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { assert, eq } from './_helpers.mjs';
import { LOW, LOW_BLD, LOW_GLSL, disposeLowCopy, isLow, lowCopy, lowCover } from '../../src/render3d/cutaway.js';
import { horizonPose } from '../../src/render3d/horizon_cam.js';
import { outfitFor, PALETTES } from '../../src/render3d/outfit/catalog.js';
import { SKINS } from '../../src/data/appearance.js';
import { buildContent } from '../../src/data/maps/index.js';
import WILLOWMERE from '../../src/data/maps/willowmere.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// the well as zone3d.js well() builds it (ring, rim, two posts, the pyramid roof, the beam)
function wellGroup(x = 0, z = 0) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const add = (geo, px, py, pz) => { const m = new THREE.Mesh(geo); m.position.set(px, py, pz); g.add(m); return m; };
  add(new THREE.CylinderGeometry(0.75, 0.8, 0.8, 12, 1, true), 0, 0.4, 0);
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.12, 1.9, 0.12), sx * 0.7, 1.0, 0);
  add(new THREE.ConeGeometry(1.15, 0.7, 4), 0, 2.2, 0).rotation.y = Math.PI / 4;
  g.updateMatrixWorld(true);
  return g;
}
const boxOf = (h, y0 = 0) => new THREE.Box3(new THREE.Vector3(-0.5, y0, -0.5), new THREE.Vector3(0.5, y0 + h, 0.5));
// the town camera (renderer3d.js TOWN_PITCH 57 degrees) a typical 14 m from a hero at (0, 0): the focus is at 1.0 m
const P57 = 57 * Math.PI / 180, CAM = { x: 0, y: 1 + 14 * Math.sin(P57), z: 14 * Math.cos(P57) }, FOC = { x: 0, y: 1, z: 0 };
/** A point on the line of sight to the hero's body at height y, a fraction k of the way from the camera. */
const onSight = (y, k, dx = 0) => ({ x: CAM.x + (dx - CAM.x) * k, y: CAM.y + (y - CAM.y) * k, z: CAM.z + (0 - CAM.z) * k });

const hue = (h) => {
  const p = parseInt(h.slice(1), 16), r = ((p >> 16) & 255) / 255, g = ((p >> 8) & 255) / 255, b = (p & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d < 1e-6) return null;
  const H = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (H * 60 + 360) % 360;
};
const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
const lum = (h) => { const p = parseInt(h.slice(1), 16); return (0.2126 * ((p >> 16) & 255) + 0.7152 * ((p >> 8) & 255) + 0.0722 * (p & 255)) / 255; };
// the natural skin tones: the appearance table (wave 6) and gear.js's look skins (light, medium, dark); the fantasy
// Ashen and Lichen are a player's own pick of a grey or green skin
const SKIN_HEX = [...SKINS.filter((s) => !s.fantasy).map((s) => s.hex), '#fff0e4', '#d8a283', '#8f5d45'];

export const tests = [
  {
    name: 'look1 cutaway: a well with its roof, a stall, a fence or a barrel is a low prop; a lamp post, a gate or a tree is not',
    fn() {
      const w = wellGroup(301, 208.5);
      const wb = new THREE.Box3().setFromObject(w);
      assert(Math.abs(wb.max.y - 2.55) < 0.01, `the well's roof tops out at 2.55 m: ${wb.max.y}`);
      assert(isLow(wb), 'the well and its roof are low');
      for (const h of [2.4, 1.6, 1.0, 0.8, 0.5]) assert(isLow(boxOf(h)), `a ${h} m prop is low`);
      assert(isLow(boxOf(1.2, -0.15)), 'a rock sunk 15 cm is measured by its own height');
      for (const h of [3.1, 4.4, 5.0]) assert(!isLow(boxOf(h)), `a ${h} m prop keeps the cone`);
      assert(!isLow(null) && !isLow(new THREE.Box3()), 'no box: not low');
      eq(LOW_BLD, -1, 'the low mark is below every building slot (1 and up) and the plain 0');
    },
  },
  {
    name: 'look1 cutaway: a low prop stays solid over the hero\'s legs and round it, thins only over the upper body, never behind',
    fn() {
      for (const k of [0.5, 0.75, 0.9]) {
        eq(lowCover(onSight(0.5, k), CAM, FOC), 1, `over the knees (${k} of the way): solid`);
        eq(lowCover(onSight(0.2, k), CAM, FOC), 1, `over the feet (${k}): solid`);
        assert(Math.abs(lowCover(onSight(1.4, k), CAM, FOC) - LOW.floor) < 1e-6, `over the chest (${k}): thinned to the floor`);
        assert(Math.abs(lowCover(onSight(1.7, k), CAM, FOC) - LOW.floor) < 1e-6, `over the head (${k}): thinned to the floor`);
        eq(lowCover(onSight(1.4, k, 1.2), CAM, FOC), 1, `1.2 m to the side of the chest (${k}): solid`);
      }
      // the soft edge: coverage rises with the distance from the body, no step
      let last = 0;
      for (let dx = 0; dx <= 0.5; dx += 0.02) { const c = lowCover(onSight(1.4, 0.9, dx), CAM, FOC); assert(c >= last - 1e-9, `monotone at ${dx.toFixed(2)}`); last = c; }
      eq(last, 1, 'solid again half a metre off the body');
      // behind the hero (further from the camera than the hero): never thinned
      eq(lowCover({ x: 0, y: 1.4, z: -1.0 }, CAM, FOC), 1, 'behind the hero');
      // the Emberpeak spawn: the hero 1 m north of the well's centre, under the roof's eave; the roof's far edge over
      // the hero's head thins, its near corners and the ring stay solid (the old cone cut the whole roof and ring)
      const foc = { x: 300.5, y: 1, z: 207.5 }, cam = { x: 300.5, y: 1 + 14 * Math.sin(P57), z: 207.5 + 14 * Math.cos(P57) };
      eq(lowCover({ x: 301.8, y: 1.86, z: 209.3 }, cam, foc), 1, 'the roof corner on the camera side');
      eq(lowCover({ x: 301.0, y: 0.8, z: 209.3 }, cam, foc), 1, 'the ring rim');
      eq(lowCover({ x: 302.2, y: 2.0, z: 208.5 }, cam, foc), 1, 'the roof\'s east side, clear of the hero');
    },
  },
  {
    name: 'look1 cutaway: the shader takes lrLow for low props (the GLSL matches LOW), the dither line and building cut unchanged',
    fn() {
      const z = src('src/render3d/zone3d.js');
      assert(z.includes("import { LOW_BLD, LOW_GLSL, disposeLowCopy, isLow, lowCopy } from './cutaway.js';"), 'zone3d imports the low helpers');
      assert(z.includes('${LOW_GLSL}'), 'the fragment function is the module\'s');
      assert(z.includes('float lrC = vLrBld < -0.5 ? lrLow(vLrW) : min(lrCover(vLrW, uFocus, uSeeR), lrCover(vLrW, uFocus2, uSeeR2));'), 'low props branch to lrLow');
      assert(z.includes('if (lrC < 0.999 && lrC <= lrBayer(gl_FragCoord.xy) + 0.001) discard;'), 'the dither line lod_kit.js strips is unchanged');
      assert(z.includes('if (vLrBld > 0.5) {'), 'the building cut still reads only slots 1 and up');
      assert(/lrW = instanceMatrix \* lrW; vLrBld = min\(lrBld, 0\.0\);/.test(z), 'instances read their own mark, never a stray positive');
      assert(/const low = isLow\(proto\.box \? lowBox\.copy\(proto\.box\)\.applyMatrix4\(m4\) : null\);/.test(z), 'instances are measured');
      assert(/if \(!bld && proto\.box && isLow\(lowBox\.copy\(proto\.box\)\.applyMatrix4\(m4\)\)\) bld = LOW_BLD;/.test(z), 'merged models are measured (never a building\'s pieces)');
      assert(/const bld = isLow\(lowBox\.setFromObject\(g\)\) \? LOW_BLD : 0;/.test(z), 'code-built groups (the well) are measured');
      assert(/disposeLowCopy\(m\.geometry\)/.test(z), 'the zone frees its low copies');
      for (const v of [LOW.floor, LOW.r0, LOW.r1]) assert(LOW_GLSL.includes(v.toFixed(2)), `GLSL carries ${v}`);
      assert(LOW_GLSL.includes(`uFocus.y + ${(LOW.lo - 1).toFixed(2)}`) && LOW_GLSL.includes(`uFocus.y + ${(LOW.hi - 1).toFixed(2)}`), 'GLSL body span is LOW.lo..hi');
    },
  },
  {
    name: 'look1 cutaway: a low copy shares the model\'s buffers, marks each instance, and frees only its own mark',
    fn() {
      const geo = new THREE.BoxGeometry(1, 1, 1);
      const c = lowCopy(geo, [0, -1, -1, 0]);
      assert(c.attributes.position === geo.attributes.position && c.index === geo.index, 'buffers shared, not copied');
      assert(c.attributes.lrBld.isInstancedBufferAttribute, 'per instance');
      eq(JSON.stringify([...c.attributes.lrBld.array]), '[0,-1,-1,0]', 'marks in instance order');
      assert(!geo.attributes.lrBld, 'the cached model is not touched');
      let freed = null, modelFreed = false;
      c.addEventListener('dispose', (e) => { freed = Object.keys(e.target.attributes); });
      geo.addEventListener('dispose', () => { modelFreed = true; });
      disposeLowCopy(c);
      eq(JSON.stringify(freed), '["lrBld"]', 'only the mark goes with the copy');
      assert(!modelFreed && geo.attributes.position && geo.index, 'the model keeps its buffers');
      disposeLowCopy(geo); assert(!modelFreed, 'a plain geometry is never freed by it');
    },
  },
  {
    name: 'look1 tunic: the Warden\'s start chest is cloth, not skin (hue over 30 degrees from every skin tone, a dark collar edge)',
    fn() {
      const C = buildContent();
      for (const base of ['male', 'female']) {
        const o = outfitFor({ cls: 'warden', base, equip: C.classes.warden.startGear, items: C.items });
        eq(o.tiers.chest, 'starter', 'the padded jerkin is the starter tier');
        const d = o.dyes.chest, h = hue(d.primary);
        for (const s of SKIN_HEX) assert(h != null && hueGap(h, hue(s)) > 30, `jerkin ${d.primary} (hue ${h && h.toFixed(0)}) vs skin ${s} (hue ${hue(s).toFixed(0)})`);
        assert(lum(d.trim) < lum(d.primary) * 0.6, `the collar, cuff and hem edge ${d.trim} reads as a dark line on ${d.primary}`);
        const torso = o.pieces.find((p) => p.slot === 'chest' && p.shape === 'torso');
        assert(torso && torso.neck === 'crew' && torso.trim !== 0, 'a crew neck with its edge trim (the collar line)');
      }
      eq(PALETTES.warden.starter.primary, '#56657a', 'slate grey-blue');
    },
  },
  {
    name: 'look1 tunic: every class\'s start chest reads as clothing (its torso colour is not skin-hued, or it is a long robe)',
    fn() {
      const C = buildContent();
      for (const cls of ['warden', 'mender', 'scribe', 'wayfinder', 'inkblade']) {
        const o = outfitFor({ cls, base: 'male', equip: C.classes[cls].startGear, items: C.items });
        const d = o.dyes.chest, h = hue(d.primary);
        const skinHued = SKIN_HEX.some((s) => hueGap(h, hue(s)) <= 30);
        if (!skinHued) continue;
        // the Mender's cream robe: a skirt to below the knee makes it a robe at a glance, in any light (the critic: "reads at once")
        const skirt = o.pieces.find((p) => p.slot === 'chest' && p.shape === 'skirt');
        assert(cls === 'mender' && skirt && skirt.len >= 0.5, `${cls} start chest ${d.primary} is skin-hued and not a long robe`);
      }
    },
  },
];
