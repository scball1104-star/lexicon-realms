// gfxlight (2026-12-24): the HD tier's physical sky numbers (sky_phys.js), the HD dome (sky_kit.js with hd), and that
// with the flag off nothing of it runs (renderer3d.js only builds the HD light behind gfxHD(), the kit keeps its dome).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import * as PHYS from '../../src/render3d/sky_phys.js';
import { airmass, transmittance, skyRadiance, horizonFog, GLSL_ATMOS, HD_SUN_E } from '../../src/render3d/sky_phys.js';
import { sunDir } from '../../src/render3d/sky_rig.js';
import { createSkyKit } from '../../src/render3d/sky_kit.js';
import { gfxHD } from '../../src/render3d/gfx_flag.js';
import { parseRGBE, analyseSky, pickSkies, HDRI_SET, hdriUrl } from '../../src/render3d/gfx_hdri.js';

/** A Radiance file in memory (new-style run-length scanlines when w >= 8, flat otherwise), for the parser tests. */
function rgbeFile(w, h, px) {
  const head = `#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${h} +X ${w}\n`, out = [...head].map((c) => c.charCodeAt(0));
  const enc = (r, g, b) => { const m = Math.max(r, g, b); if (m < 1e-32) return [0, 0, 0, 0]; const e = Math.ceil(Math.log2(m)); const f = 256 / Math.pow(2, e); return [Math.min(255, Math.floor(r * f)), Math.min(255, Math.floor(g * f)), Math.min(255, Math.floor(b * f)), e + 128]; };
  for (let y = 0; y < h; y++) {
    const row = []; for (let x = 0; x < w; x++) row.push(enc(...px(x, y)));
    if (w < 8) { for (const q of row) out.push(...q); continue; }
    out.push(2, 2, w >> 8, w & 255);
    for (let c = 0; c < 4; c++) {
      let x = 0;
      while (x < w) {                                 // a run where 3 or more repeat, else a dump up to the next run
        let n = 1; while (x + n < w && n < 127 && row[x + n][c] === row[x][c]) n++;
        if (n >= 3) { out.push(128 + n, row[x][c]); x += n; continue; }
        let k = 0; const st = x; while (x < w && k < 128) { let r = 1; while (x + r < w && r < 3 && row[x + r][c] === row[x][c]) r++; if (r >= 3) break; x++; k++; }
        out.push(k); for (let i = st; i < st + k; i++) out.push(row[i][c]);
      }
    }
  }
  return new Uint8Array(out).buffer;
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

function frame(kit, scene, f, o = {}) {
  const hemi = new THREE.HemisphereLight('#c8d0ff', '#3a2e22', 1.0), sun = new THREE.DirectionalLight('#fff2dc', 2.0);
  const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.5, 74); camera.position.set(10, 13, 25);
  const st = kit.frame({ f, sky: { lamps: 0, lum: 1 }, view: {}, zone: { id: 'world' }, area: null, now: 12, camera, focus: new THREE.Vector3(10, 0, 10), hemi, sun, dev: {}, ...o });
  return { st, hemi, sun };
}

export const tests = [
  {
    name: 'gfxlight: the flag file is the shared one, and off by default (no location, no storage)',
    fn() {
      const s = read('src/render3d/gfx_flag.js');
      assert(s.startsWith("// HD graphics flag (gfx lanes, 2026-12-24). On with ?gfx=hd, or localStorage lr_gfx = 'hd'.\nexport function gfxHD() {"), 'gfx_flag.js is the brief\'s exact file');
      eq(gfxHD(), false);
    },
  },
  {
    name: 'gfxlight: air mass and the sun through the air (redder and dimmer toward the horizon)',
    fn() {
      assert(Math.abs(airmass(1) - 1) < 0.01, 'one air mass at the zenith');
      assert(airmass(0) > 30 && airmass(0) < 45, 'about 38 at the horizon');
      const hi = transmittance(1), lo = transmittance(0.1);
      for (const v of [...hi, ...lo]) assert(v > 0 && v <= 1, 'a share');
      assert(hi[0] > 0.8 && hi[2] > 0.6, 'a high sun is nearly white');
      assert(lo[0] / lo[2] > hi[0] / hi[2] * 3, 'a low sun is much redder');
      assert(lum(lo) < lum(hi) * 0.6, 'and dimmer');
    },
  },
  {
    name: 'gfxlight: the clear sky is blue overhead at noon, bright at the horizon, glows toward the sun, dark at night',
    fn() {
      const noon = sunDir(0.5), night = sunDir(0.95);
      const z = skyRadiance([0, 1, 0], noon, { E: HD_SUN_E });
      assert(z[2] > z[0] * 1.3, `the zenith is blue (${z.map((v) => v.toFixed(3))})`);
      const h = horizonFog(noon, { E: HD_SUN_E });
      assert(lum(h.base) > lum(z), 'the horizon is brighter than the zenith');
      assert(lum(h.mie) > 0, 'there is a sun glow');
      const nz = skyRadiance([0, 1, 0], night, { E: HD_SUN_E });
      assert(lum(nz) < 1e-3, 'no sunlit sky at night (the rig\'s night gradient lights it)');
      const dusk = horizonFog(sunDir(0.735), { E: HD_SUN_E });
      assert(dusk.mie[0] > dusk.mie[2] * 2, 'the dusk glow is warm');
      for (let f = 0; f < 1; f += 0.02) for (const v of skyRadiance([0.3, 0.5, 0.81], sunDir(f), { E: HD_SUN_E })) assert(Number.isFinite(v) && v >= 0 && v < 20, `finite at ${f}`);
      assert(/vec3 lrSky\(vec3 d, vec3 s, vec3 E, float turb, float gain\)/.test(GLSL_ATMOS) && /lrTrans/.test(GLSL_ATMOS), 'the GLSL side has the same functions');
    },
  },
  {
    name: 'gfxlight: the HD dome builds, shares its numbers with the light (kit.hdSky) and leaves the lights to it',
    fn() {
      const scene = new THREE.Scene(); scene.fog = new THREE.Fog('#9fb4cc', 30, 70); scene.background = new THREE.Color('#9fb4cc');
      const kit = createSkyKit(THREE, scene, { tier: 'full', hd: true, phys: PHYS });   // sky_phys.js: HD.phys only with the flag on
      assert(kit.hd === true, 'the HD kit');
      assert(/lrSky/.test(kit.objects[0].material.fragmentShader), 'the dome is the physical one');
      const n = frame(kit, scene, 0.5);
      const hs = kit.hdSky;
      assert(hs && hs.sun[1] > 0.8 && hs.E === HD_SUN_E, 'the sun and its strength');
      const g0 = frame(kit, scene, 0.7);
      eq(g0.sun.intensity, 2.0, 'the kit leaves the sun to gfx_light.js');
      assert(g0.sun.color.equals(new THREE.Color('#fff2dc')), 'its colour too');
      eq(n.hemi.intensity, 1.0, 'and the hemisphere fill');
      assert(scene.fog.color.equals(hs.fog), 'the fog takes the physical horizon');
      const g = frame(kit, scene, 0.735), hg = kit.hdSky;
      assert(hg.sunG.r > hg.sunG.b * 2, 'the low sun is warm on the ground');
      frame(kit, scene, 0.5, { view: { weather: 'storm' } });
      assert(kit.hdSky.dark > 0.5 && kit.hdSky.sunG.r < hg.sunG.r + 3, 'a storm darkens it');
      frame(kit, scene, 0.5, { under: true });
      eq(kit.hdSky, null, 'nothing underground');
    },
  },
  {
    name: 'gfxlight: flag off is today exactly (the base dome, no HD light built, the hooks behind gfxHD())',
    fn() {
      const scene = new THREE.Scene(); scene.fog = new THREE.Fog('#9fb4cc', 30, 70); scene.background = new THREE.Color('#9fb4cc');
      const kit = createSkyKit(THREE, scene, { tier: 'full' });
      assert(kit.hd === false && !/lrSky/.test(kit.objects[0].material.fragmentShader), 'the flag-off dome is today\'s');
      const { sun } = frame(kit, scene, 0.7);
      assert(sun.intensity !== 2.0 && !sun.color.equals(new THREE.Color('#fff2dc')), 'and the kit still moves today\'s lights');
      eq(kit.hdSky, null);
      const r = read('src/render3d/renderer3d.js');
      assert(/const hdLight = gfxHD\(\) \? createGfxLight\(/.test(r), 'the HD light is built only with the flag');
      const uses = r.split('\n').filter((l) => /hdLight/.test(l));
      for (const l of uses) assert(/const hdLight = gfxHD\(\)|if \(hdLight\)/.test(l), `every use is guarded: ${l.trim()}`);
      assert(uses.length === 3, `three hooks (${uses.length})`);
    },
  },
  {
    name: 'gfxlight: the photographed skies: Radiance files parse (run-length and flat), the sun is found and clipped, the hour picks the sky',
    fn() {
      // a 64x32 sky: blue rising to the zenith, a one-pixel sun at u 0.27, v 0.30, ground below
      const w = 64, h = 32, sunX = 17, sunY = 9;
      const px = (x, y) => (x === sunX && y === sunY) ? [500, 480, 450] : y < h / 2 ? [0.2, 0.3 + y * 0.01, 0.6] : [0.05, 0.04, 0.03];
      const img = parseRGBE(rgbeFile(w, h, px));
      eq(`${img.w}x${img.h}`, `${w}x${h}`);
      const at = (x, y) => img.data.slice((y * w + x) * 3, (y * w + x) * 3 + 3);
      for (const [x, y] of [[3, 2], [40, 12], [10, 25], [sunX, sunY]]) {
        const a = at(x, y), b = px(x, y);
        for (let c = 0; c < 3; c++) assert(Math.abs(a[c] - b[c]) <= b[c] * 0.025 + 0.004, `pixel ${x},${y} channel ${c}: ${a[c]} vs ${b[c]}`);
      }
      const flat = parseRGBE(rgbeFile(4, 2, (x, y) => [x + 1, y + 1, 0.5]));
      assert(Math.abs(flat.data[3 * 5] - 2) < 0.02 && Math.abs(flat.data[3 * 5 + 1] - 2) < 0.02, 'flat scanlines read');
      let threw = 0; for (const bad of [new TextEncoder().encode('P6 nonsense').buffer, rgbeFile(64, 32, px).slice(0, 200)]) { try { parseRGBE(bad); } catch { threw++; } }
      eq(threw, 2, 'a wrong or short file is refused, never half read');
      const a = analyseSky(img, THREE.DataUtils.toHalfFloat);
      assert(Math.abs(a.sunU - (sunX + 0.5) / w) < 2 / w && Math.abs(a.sunV - (sunY + 0.5) / h) < 2 / h, `the sun is found (${a.sunU}, ${a.sunV})`);
      const sunPx = THREE.DataUtils.fromHalfFloat(a.px[(sunY * w + sunX) * 4 + 1]);
      assert(sunPx < 50 && sunPx > 1, `and clipped (${sunPx}): the sun light gives the sun`);
      assert(a.mean > 0.2 && a.mean < 0.8, `the upper sky's mean without the sun (${a.mean})`);
      // the hour and the weather pick the skies
      const all = { day: 1, dusk: 1, overcast: 1, night: 1 };
      eq(pickSkies(all, { sunY: 0.8, nightK: 0, cover: 0.2 }).map((e) => e.slot).join(), 'day');
      eq(pickSkies(all, { sunY: 0.05, nightK: 0, cover: 0.2 })[0].slot, 'dusk');
      eq(pickSkies(all, { sunY: 0.7, nightK: 0, cover: 0.95 })[0].slot, 'overcast');
      eq(pickSkies(all, { sunY: -0.4, nightK: 0.6, cover: 0.2 })[0].slot, 'night');
      const mix = pickSkies(all, { sunY: 0.22, nightK: 0, cover: 0.2 });
      assert(mix.length === 2 && Math.abs(mix[0].w + mix[1].w - 1) < 1e-9, 'between two hours two skies, weights summing to 1');
      eq(pickSkies({}, { sunY: 0.8 }).length, 0, 'none loaded: none used (the physical sky alone, as before)');
      eq(pickSkies({ day: 1 }, { sunY: -0.4, nightK: 0.6 }).length, 0, 'a day sky never stands in for the night');
      eq(HDRI_SET.length, 4); for (const { id } of HDRI_SET) assert(/^assets3d\/tex_hd\/cc0\/polyhaven\/[a-z0-9_]+\/[a-z0-9_]+_1k\.hdr$/.test(hdriUrl(id)), hdriUrl(id));
    },
  },
];
