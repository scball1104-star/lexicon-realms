// look3 lane (2026-12-01, rclook re-score: "Lampfall PHONE" 1 of 3, "Lampfall Hound Heath" 2 of 3, Top 10 items 6 and 10).
// At Low quality (phones) a stone plaza is drawn by the ground shader (no more dark, blurred brick tiles: Lampfall's yard
// was a black stair-stepped void at dusk), only a plank plaza keeps its tiles, exactly where the ground kit draws planks;
// Lampfall's lamp pools fall off softly with no bright rim; the Hound Heath gets a dim moonlight floor on its ground only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { ZONES } from '../../src/data/maps/index.js';
import { PLANK_STYLES, plazaTilesWithoutKit } from '../../src/render3d/low_ground.js';
import { MOON, buildLampfall3d, moonFloor, poolAlpha, poolColor } from '../../src/render3d/lampfall3d.js';
import * as THREE from '../../src/vendor/three/three.module.min.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

export const tests = [
  {
    name: 'look3: the Low tier keeps plaza tiles only for a plank plaza, the same styles the ground kit draws as planks',
    fn() {
      const m = src('src/render3d/ground_plan.js').match(/const PLANK_PLAZA = new Set\(\[([^\]]*)\]\)/);
      assert(m, 'ground_plan.js has its PLANK_PLAZA set');
      const kit = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).sort();
      eq(JSON.stringify([...PLANK_STYLES].sort()), JSON.stringify(kit), 'low_ground.js PLANK_STYLES = ground_plan.js PLANK_PLAZA');
      let stone = 0;
      for (const [id, z] of Object.entries(ZONES)) {
        if (!z || z.kind === 'dungeon' || z.kind === 'cave') continue;
        const has = z.ground.some((row, y) => [...row].some((c, x) => z.legend[c] === 'plaza')) || (z.overlays || []).some((o) => o.t === 'plaza');
        if (!has) continue;
        eq(plazaTilesWithoutKit(z), PLANK_STYLES.has(z.style), `${id}: plaza tiles at Low quality only for a plank plaza`);
        if (!plazaTilesWithoutKit(z)) stone++;
      }
      assert(stone >= 8, `most towns draw their plaza with the ground shader at Low quality (${stone})`);
      assert(!plazaTilesWithoutKit(ZONES.lampfall), 'Lampfall: no tiles (the ground shader draws the yard)');
      assert(plazaTilesWithoutKit(ZONES.millrace), 'the Millrace keeps its plank tiles');
      assert(!plazaTilesWithoutKit(null), 'no zone: no tiles');
    },
  },
  {
    name: 'look3: zone3d.js draws a Low tier stone plaza with the ground shader (class stone) and skips its tiles',
    fn() {
      const z = src('src/render3d/zone3d.js');
      assert(/import \{ plazaTilesWithoutKit \} from '\.\/low_ground\.js'/.test(z), 'zone3d.js imports low_ground.js');
      assert(/terr\[y\]\[x\] === 'plaza' \? !\(kit && kit\.cobbles\) && plazaTiles :/.test(z), 'plaza tiles need the kit off AND a plank plaza');
      assert(/const plazaTiles = plazaTilesWithoutKit\(zone\);/.test(z), 'decided once per zone build');
      const cls = z.match(/const CLASS = \{([\s\S]*?)\};/);
      assert(cls && /\bplaza: 2\b/.test(cls[1]), 'the plaza is painted as stone (class 2) in the ground shader');
      assert(/buildLampfall3d\(zone, group, kit \? kit : null, gmat\)/.test(z), 'zone3d.js hands Lampfall its ground material');
    },
  },
  {
    name: 'look3: a Lampfall lamp pool falls off softly from the cairn to its radius, with no bright rim',
    fn() {
      const N = 512;
      let prev = poolAlpha(0), maxStep = 0;
      assert(prev > 0.3 && prev < 0.5, `warm at the lamp (${prev})`);
      for (let i = 1; i <= N; i++) {
        const a = poolAlpha(i / N);
        assert(a <= prev + 1e-9, `never brighter outward (t ${(i / N).toFixed(3)}: ${a} > ${prev})`);
        maxStep = Math.max(maxStep, prev - a); prev = a;
      }
      assert(maxStep < 0.01, `no hard edge or line (largest step ${maxStep.toFixed(4)} per 1/${N} of the radius)`);
      eq(poolAlpha(1), 0, 'nothing at the radius'); eq(poolAlpha(1.3), 0, 'nothing past it'); eq(poolAlpha(-1), 0, 'nothing for a bad t');
      assert(poolAlpha(0.6) > 0.15, `the pool still shows most of its radius (t 0.6: ${poolAlpha(0.6)})`);
      assert(poolAlpha(0.85) > 0.04 && poolAlpha(0.85) < poolAlpha(0.6) * 0.75, `the edge is a soft fade (t 0.85: ${poolAlpha(0.85)})`);
      const c0 = poolColor(0), c1 = poolColor(1);
      assert(c0[0] === 255 && c0[1] > c1[1] && c0[2] > c1[2], 'pale warm at the lamp, deeper amber at the edge');
      const s = src('src/render3d/lampfall3d.js');
      assert(!/addColorStop\(0\.92/.test(s), 'the old bright rim stop is gone');
    },
  },
  {
    name: 'look3: the Hound Heath moonlight floor lifts outdoor Lampfall\'s ground only, once, as a fill below the lamps',
    fn() {
      assert(MOON.every((v) => v > 0.05 && v < 0.5), `a dim fill, well below a lamp (${MOON})`);
      assert(MOON[2] >= MOON[1] && MOON[1] >= MOON[0], 'cool (blue-leaning) against the warm lamps');
      const mat = new THREE.MeshStandardMaterial();
      let prevRan = 0;
      mat.onBeforeCompile = () => { prevRan++; };
      mat.customProgramCacheKey = () => 'lr_ground2';
      assert(moonFloor(mat), 'applied');
      assert(!moonFloor(mat), 'only once');
      eq(mat.customProgramCacheKey(), 'lr_ground2_lfmoon1', 'its own program key');
      const sh = { uniforms: {}, fragmentShader: '#include <common>\nvoid main() {\n#include <emissivemap_fragment>\n}' };
      mat.onBeforeCompile(sh, null);
      eq(prevRan, 1, 'the ground shader\'s own patch still runs');
      assert(sh.uniforms.uLfMoon && sh.uniforms.uLfMoon.value.isColor, 'the moon uniform');
      assert(/#include <emissivemap_fragment>\n {2}totalEmissiveRadiance \+= uLfMoon \* diffuseColor\.rgb;/.test(sh.fragmentShader), 'added after the emissive, from the ground\'s own colour');
      // outdoor Lampfall (a dusk floor) only; the Lampblack Mine and other zones keep their ground
      const lf = new THREE.MeshStandardMaterial(), mine = new THREE.MeshStandardMaterial();
      eq(buildLampfall3d({ duskFloor: ZONES.lampfall.duskFloor, lamps: [], decor: [] }, new THREE.Group(), null, lf), null, 'no lamps: no live parts');
      assert(lf.userData.lfMoon, 'Lampfall: moonlight floor');
      buildLampfall3d({ lamps: [], decor: [] }, new THREE.Group(), null, mine);
      assert(!mine.userData.lfMoon, 'a zone without a dusk floor: untouched');
      assert(ZONES.lampfall.duskFloor, 'Lampfall has its dusk floor');
    },
  },
];
