// look1 (2026-12-01): the critic's three first-hour look items (rescore Top 10 items 1, 3 and 4).
//   1. no dither square at the spawn: low props (a well and its roof, carts, fences) stay solid round the hero and thin
//      only where they cover its upper body (src/render3d/cutaway.js, zone3d.js seeThrough and batcher)
//   3. the start tunic never reads as bare skin: the Warden's padded jerkin is a slate grey-blue with a dark edge
//      (src/render3d/outfit/catalog.js)
//   4. title framing: no prop within 40 px of the menu buttons on desktop and phone across the camera's drift (main.js
//      TITLE_TILE / TITLE_CAM, projected here the way renderer3d.js places the horizon camera)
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
  {
    name: 'look1 title: no prop within 40 px of the menu buttons on desktop or phone, anywhere in the camera\'s drift',
    fn() {
      const m = src('src/main.js');
      const tile = JSON.parse(m.match(/const TITLE_TILE = (\[[^\]]+\]);/)[1]);
      const TC = Function(`return (${m.match(/const TITLE_CAM = (\{.*\});/)[1]});`)();
      const W = WILLOWMERE;
      // props of the square (local tiles -> m), as zone3d.js places them: [x, z, half-width x, half-depth z, top]
      const props = [];
      for (const d of W.decor) {
        if (d.t === 'lamp_post') props.push([d.x + 0.5, d.y + 0.5, 0.35, 0.65, 3.1, d.t]);   // the lantern hangs 0.56 m south
        else if (/^market_stall/.test(d.t)) props.push([d.x + 1.5, d.y + 0.5, 1.4, 0.7, 2.4, d.t]);
        else if (d.t === 'well') props.push([d.x + 1, d.y + 0.5, 1.15, 1.15, 2.55, d.t]);
        else if (d.t === 'signboard') props.push([d.x + 0.5, d.y + 0.5, 0.45, 0.1, 1.6, d.t]);
        else if (d.t === 'bench') props.push([d.x + 1, d.y + 0.5, 0.9, 0.3, 0.6, d.t]);
        else if (/^tree_/.test(d.t)) props.push([d.x + 0.5, d.y + 0.5, 1.2, 1.2, 5.2, d.t]);
      }
      // the houses round the square hide what stands behind them (footprints from the tile data, walls 3 m)
      const OBJ = JSON.parse(src('assets/tiles/tiles.json')).objects;
      const houses = [];
      for (const d of W.decor) {
        const fp = OBJ[d.t] && OBJ[d.t].footprint;
        if (!Array.isArray(fp) || !Array.isArray(fp[0]) || !/house|inn|smithy|library|chapel|bakery|shop|home/.test(d.t)) continue;
        const xs = fp.map((q) => q[0]), ys = fp.map((q) => q[1]);
        houses.push(new THREE.Box3(new THREE.Vector3(d.x + Math.min(...xs), 0, d.y + Math.min(...ys)), new THREE.Vector3(d.x + Math.max(...xs) + 1, 4.5, d.y + Math.max(...ys) + 1)));
      }
      assert(houses.length >= 8, `the square's houses: ${houses.length}`);
      const ray = new THREE.Ray(), hit3 = new THREE.Vector3();
      const hidden = (cam, p) => { ray.origin.copy(cam.position); ray.direction.copy(p).sub(cam.position); const L = ray.direction.length(); ray.direction.divideScalar(L);
        return houses.some((b) => !b.containsPoint(p) && ray.intersectBox(b, hit3) && hit3.distanceTo(cam.position) < L - 0.05); };
      // the menu column (css px, measured on the welcome screen: no hero / with a saved hero's Continue and four buttons)
      // first visit (Begin your tale, Restore hero, Options: the critic's capture) with a 40 px margin; a returning
      // player's five buttons reach further down, over the square's near cobbles: there no prop may touch a button
      const VIEWS = [], desk = { ...TC }, touch = { ...TC, ...TC.touch };
      for (const [name, W0, H0, tc, lite, first, back] of [['desktop', 1600, 900, desk, false, [70, 265, 505, 420], [70, 265, 505, 557]],
        ['phone', 844, 390, touch, true, [21, 223, 235, 322], [21, 223, 235, 373]], ['phone (high)', 844, 390, touch, false, [21, 223, 235, 322], [21, 223, 235, 373]]]) {
        VIEWS.push({ name: `${name}, first visit`, W: W0, H: H0, tc, lite, rect: first, margin: 40 });
        VIEWS.push({ name: `${name}, a saved hero`, W: W0, H: H0, tc, lite, rect: back, margin: 0 });
      }
      const at = { x: tile[0] + 0.5, z: tile[1] + 15 / 16 };
      let checked = 0;
      for (const V of VIEWS) for (let dr = -V.tc.drift; dr <= V.tc.drift; dr += 1) {
        const tc = V.tc, a0 = tc.yaw * Math.PI / 180, fx = Math.sin(a0), fz = -Math.cos(a0);
        const focus = { x: at.x + fx * tc.fwd - fz * tc.side, z: at.z + fz * tc.fwd + fx * tc.side };
        const pitch = Math.max(tc.pitch, V.lite ? 10 : 3);
        const hp = horizonPose({ yaw: tc.yaw + dr, pitch, dist: tc.dist, lite: V.lite }, { lite: V.lite });
        const target = new THREE.Vector3(focus.x + Math.cos(hp.yaw) * hp.side, 0.9 + hp.lift, focus.z + Math.sin(hp.yaw) * hp.side);
        const hz = hp.dist * Math.cos(hp.pitch);
        const cam = new THREE.PerspectiveCamera(hp.fov, V.W / V.H, 0.1, 500);
        cam.position.set(target.x - Math.sin(hp.yaw) * hz, target.y + hp.dist * Math.sin(hp.pitch), target.z + Math.cos(hp.yaw) * hz);
        cam.lookAt(target); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
        const M = V.margin, [x0, y0, x1, y1] = [V.rect[0] - M, V.rect[1] - M, V.rect[2] + M, V.rect[3] + M];
        for (const [px, pz, hw, hd, top, t] of props) {
          let sx0 = Infinity, sx1 = -Infinity, sy0 = Infinity, sy1 = -Infinity, front = false;
          const pts = [];
          for (const [ox, oz] of [[-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd]]) for (const y of [0, top]) pts.push(new THREE.Vector3(px + ox, y, pz + oz));
          if (pts.every((p) => p.y === 0 || hidden(cam, p)) && hidden(cam, new THREE.Vector3(px, top, pz))) continue;   // behind a house
          for (const w of pts) {
            const v = w.clone().applyMatrix4(cam.matrixWorldInverse);
            if (v.z > -0.1) continue;      // behind the lens
            front = true;
            v.applyMatrix4(cam.projectionMatrix);
            const sx = (v.x + 1) / 2 * V.W, sy = (1 - v.y) / 2 * V.H;
            sx0 = Math.min(sx0, sx); sx1 = Math.max(sx1, sx); sy0 = Math.min(sy0, sy); sy1 = Math.max(sy1, sy);
          }
          if (!front || sx1 < 0 || sx0 > V.W || sy1 < 0 || sy0 > V.H) continue;
          const hit = sx0 < x1 && sx1 > x0 && sy0 < y1 && sy1 > y0;
          assert(!hit, `${V.name} drift ${dr}: ${t} at (${px}, ${pz}) on screen ${sx0.toFixed(0)}..${sx1.toFixed(0)} x ${sy0.toFixed(0)}..${sy1.toFixed(0)} is within ${M} px of the buttons`);
          checked++;
        }
        // the hero (a returning player's stand-in) stands in view, clear of the column and in front of every house
        const hv = new THREE.Vector3(at.x, 1.2, at.z);
        assert(!hidden(cam, hv), `${V.name} drift ${dr}: the hero is hidden`);
        const hs = hv.clone().project(cam), hx = (hs.x + 1) / 2 * V.W;
        assert(hx > V.rect[2] + 40 && hx < V.W - 40, `${V.name} drift ${dr}: the hero at x ${hx.toFixed(0)} sits right of the column`);
      }
      assert(checked > 20, `props in view were checked: ${checked}`);
      // nobody half hidden at the well: the elder's spot is cleared from the title frame
      assert(/const TITLE_WELL = \[23, 17\.5\], TITLE_WELL_R = ([\d.]+);/.test(m), 'the well clearing is set');
      const r = +m.match(/TITLE_WELL_R = ([\d.]+);/)[1];
      const mael = W.npcs.find((n) => n.npc === 'mael');
      assert(Math.hypot(mael.x + 0.5 - 23, mael.y + 0.5 - 17.5) < r, 'Elder Mael\'s spot at the well is cleared');
    },
  },
];
