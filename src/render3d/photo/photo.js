// The photo slice (lane photoreal, 2026-12-30): one place, the Willowmere start square and the field edge south of it,
// drawn to look like a photograph. Only with ?gfx=hd&photo=1 on a desktop: renderer3d.js imports this file behind that
// flag (nothing in photo/ is fetched otherwise), so plain ?gfx=hd and the base tier draw exactly as before.
//
//   const P = createPhoto(THREE, { renderer, scene, camera, sun, hemi, q })   once, after the HD light
//   P.frame({ kit, zoneId, under, camera })   each frame after the HD light and the water (renderer3d.js), before render
//   P.dev                                     { ready, ms, sky, E, exposure, ground, houses, props } (window.__realms)
//   globalThis.__lrPhoto                      this module's hooks for zone3d.js (houses) and gfx_light.js (the sun's height)
//
// What it does, all render only (no sim, no collisions, no saves):
//  1. light (sky.js): the photographed sky (Poly Haven 4k, CC0) as the visible sky and the image-based light, its sun
//     cut out and given back as the sun light, so sun and sky sum to the photograph; the sky turned so its sun stands
//     where the game's sun is; one fixed exposure per light (no easing); AgX tone mapping.
//  2. ground (ground.js): the square, the lane and the field as real displaced ground with 2k PBR sets.
//  3. houses (house.js), props (props.js): see those files.
// Dev switches (?pk=a,b): nosky, noground, nohouse, noprops, noflora, nokit, nolens, nodof, lut, aces (A/B in one look-dev run).
import { createPhotoSky } from './sky.js';
import { createPhotoGround } from './ground.js';
import { loadPack } from './pack.js';
import { house, houseFrame } from './house.js';
import { createPhotoProps } from './props.js';
import { createPhotoFlora } from './flora.js';

export const SLICE = Object.freeze({ zone: 'world', x0: 146, z0: 132, x1: 186, z1: 170 });   // metres (tiles) of the slice

export function createPhoto(THREE, { renderer, scene, camera, sun, hemi, q }) {
  const off = new Set(String((q && q.get('pk')) || '').split(',').filter(Boolean));
  const dev = { ready: false, ms: 0, off: [...off], sky: null, ground: null, houses: 0, props: 0, errors: [] };
  const pack = loadPack(THREE, renderer, 'assets3d/photo/');
  const sky = off.has('nosky') ? null : createPhotoSky(THREE, { renderer, scene, sun, hemi, pack, q, off });
  const ground = off.has('noground') ? null : createPhotoGround(THREE, { scene, pack, slice: SLICE, off });
  const props = off.has('noprops') ? null : createPhotoProps(THREE, { scene, pack, slice: SLICE });
  const flora = off.has('noflora') ? null : createPhotoFlora(THREE, { scene, pack, slice: SLICE });
  const sunDir = new THREE.Vector3();
  if (!q.has('tm')) renderer.toneMapping = off.has('aces') ? THREE.ACESFilmicToneMapping : THREE.AgXToneMapping;
  const api = {
    // gfx_light.js: the sun's height before the cascades are fitted (photo: the photographed sun's low angle at dusk)
    key: sky ? (dirV, s) => sky.key(dirV, s) : null,
    houses: !off.has('nohouse'),
    slice: SLICE,
    pack,
    THREE,
    dev,
  };
  api.house = (o) => house(api, o).catch((e) => { if (dev.errors.length < 4) dev.errors.push('house: ' + String(e && e.message || e)); return null; });
  globalThis.__lrPhoto = api;
  // the kit's own pieces that stay in the slice, re-surfaced (render only, photo flag only): the well's canvas roof
  // tiles become the clay tile set
  // and the kit's rock trim (the gate piers, the low walls: a soft painted rock) takes the rubble stone set through the
  // HD layer's own triplanar uniforms (materials_hd.js: the set, its scale and tint; the kit's painted map made white)
  let swapped = false;
  const WHITE = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); WHITE.needsUpdate = true;
  function rockSwap() {
    if (!pack.man || !pack.ready()) return;
    // kit set -> [pack set, target albedo (linear)]
    const SWAP = { 'stone:tri': ['old_stone_wall', [0.24, 0.2, 0.15]], 'MI_RockTrim': ['old_stone_wall', [0.24, 0.2, 0.15]], 'wood:tri': ['weathered_brown_planks', [0.11, 0.075, 0.05]],
      // the kit's furniture and trim (benches, stalls, carts: a candy orange trim sheet) as weathered oak
      'MI_Trim_Furniture': ['weathered_brown_planks', [0.13, 0.1, 0.075]], 'MI_WoodTrim': ['weathered_brown_planks', [0.12, 0.09, 0.065]] };
    let n = 0, pend = 0;
    scene.traverse((o) => {
      const m = o.isMesh && o.material;
      const sw = m && !Array.isArray(m) && !m.userData.pkSwapped && (SWAP[m.name] || SWAP[m.userData.hd]);
      if (!sw) return;
      const u = renderer.properties.get(m).uniforms;
      if (!u || !u.hdC) { pend++; return; }   // not compiled yet (a cell first drawn later): the next look takes it
      const set = pack.set(sw[0]), t = pack.man.tex[sw[0]], a = sw[1];
      u.hdC.value = set.c; u.hdN.value = set.n; u.hdO.value = set.m; u.hdH.value = set.m;
      u.hdScale.value = 1 / t.size; u.hdTint.value.setRGB(a[0] / t.mean[0], a[1] / t.mean[1], a[2] / t.mean[2]);
      const tint = [a[0] / t.mean[0], a[1] / t.mean[1], a[2] / t.mean[2]];
      if (String(m.userData.hd).endsWith(':detail')) {
        // a trim sheet (detail mode: the shader multiplies the material's own map): the set's albedo becomes that map,
        // tinted by the colour, and the HD layer adds relief only. So the see-through twins (plain clones, made later,
        // without the HD hook) show the same wood, not a white map
        m.map = set.c; m.color.setRGB(tint[0], tint[1], tint[2]);
        u.hdC.value = set.c; u.hdN.value = set.n; u.hdO.value = set.m; u.hdH.value = set.m; u.hdScale.value = 1 / t.size;
        u.hdTint.value.setRGB(1, 1, 1); u.hdK.value.set(0.5, 1, 0, 1); u.hdRm.value = 1; u.hdNs.value = 1;
        m.normalMap = null; m.flatShading = false; m.userData.pkSwapped = true; m.needsUpdate = true; n++;
        return;
      }
      u.hdK.value.set(0.8, 1, 1, 1); u.hdRm.value = 1; u.hdNs.value = 1;
      if (m.map) m.map = WHITE; m.normalMap = null; m.flatShading = false; m.color.set('#ffffff'); m.userData.pkSwapped = true; m.needsUpdate = true; n++;
    });
    dev.rock = { swapped: (dev.rock ? dev.rock.swapped : 0) + n, pending: pend };
  }
  // the town gate's piers wear wooden pyramid caps in the kit; an English gate pier has a stone cap, so the caps take
  // the stone
  let gateDone = false;
  function gateStone() {
    let stone = null;
    scene.traverse((o) => { const m = o.isMesh && o.material; if (!stone && m && !Array.isArray(m) && m.userData.hd === 'stone:tri' && m.userData.pkSwapped) stone = m; });
    if (!stone) return;
    // the cell's wood is one merged mesh: the gate's triangles are lifted out into a stone mesh of their own and left
    // degenerate in the wood (world-space triplanar stone needs only positions and normals)
    // the caps only, over each pier (a rubble lintel across 2 m would not stand: the timber lintel stays)
    const near = (v, px) => v.y > 2.5 && Math.abs(v.x - px) < 1.1 && v.z > 155.3 && v.z < 158.7;
    const capTri = (t) => t.every((q) => near(q, 163.05)) || t.every((q) => near(q, 167.05));
    const hits = [];
    scene.traverse((o) => { const m = o.isMesh && o.material; if (m && !Array.isArray(m) && m.userData.hd === 'wood:tri' && !o.userData.pkGate) hits.push(o); });
    const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (const o of hits) {
      o.updateWorldMatrix(true, false);
      const g = o.geometry, pos = g.attributes.position, nor = g.attributes.normal, idx = g.index;
      const n = idx ? idx.count : pos.count, P = [], N = [];
      for (let t = 0; t < n; t += 3) {
        const ii = [0, 1, 2].map((k) => (idx ? idx.getX(t + k) : t + k));
        ii.forEach((i, k) => v[k].fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld));
        if (!capTri(v)) continue;
        for (const i of ii) { P.push(pos.getX(i), pos.getY(i), pos.getZ(i)); if (nor) N.push(nor.getX(i), nor.getY(i), nor.getZ(i)); }
        if (idx) { idx.setX(t + 1, ii[0]); idx.setX(t + 2, ii[0]); } else for (const k of [1, 2]) pos.setXYZ(t + k, pos.getX(t), pos.getY(t), pos.getZ(t));
      }
      o.userData.pkGate = true;
      if (!P.length) continue;
      if (idx) idx.needsUpdate = true; else pos.needsUpdate = true;
      const ng = new THREE.BufferGeometry();
      ng.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      if (N.length) ng.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); else ng.computeVertexNormals();
      const sm = new THREE.Mesh(ng, stone); sm.name = 'photo:gateStone'; sm.castShadow = o.castShadow; sm.receiveShadow = o.receiveShadow;
      sm.matrixAutoUpdate = false; sm.matrix.copy(o.matrix); o.parent.add(sm);
      dev.gateStone = (dev.gateStone || 0) + P.length / 9;
    }
    gateDone = true;
  }
  // the kit's zone-wide ground overlay (one transparent plane at 3.5 cm: wear, stains, painted flowers) is cut out over
  // the slice, where the slice's own ground is (it lay over the paving's joints as a haze); everywhere else it stays
  let overlayDone = false;
  function overlayCut() {
    scene.traverse((o) => {
      const m = o.isMesh && o.material;
      if (overlayDone || !m || Array.isArray(m) || !m.transparent || m.depthWrite || o.geometry.attributes.position.count !== 4) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const b = o.geometry.boundingBox;
      if (b.max.y - b.min.y > 0.01 || b.max.y > 0.1 || b.max.x - b.min.x < SLICE.x1 - SLICE.x0) return;
      const prev = m.onBeforeCompile, own = Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey') ? m.customProgramCacheKey.bind(m) : null;
      m.onBeforeCompile = function (sh, r) {
        if (prev) prev.call(this, sh, r);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vPkXZ;').replace('#include <project_vertex>', '#include <project_vertex>\n  vPkXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vPkXZ;')
          .replace('void main() {', `void main() {\n  if (vPkXZ.x > ${SLICE.x0.toFixed(1)} && vPkXZ.x < ${SLICE.x1.toFixed(1)} && vPkXZ.y > ${SLICE.z0.toFixed(1)} && vPkXZ.y < ${SLICE.z1.toFixed(1)}) discard;`);
      };
      m.customProgramCacheKey = () => (own ? own() : String(prev)) + '|pk_slicecut';
      m.needsUpdate = true; overlayDone = true; dev.overlayCut = true;
    });
  }
  let rockTries = 0;
  // the kit's last cartoon colours on the square: the well's water (a flat blue: now dark, still and glossy, so it shows
  // the sky), the well roof's red trim (weathered timber) and the stalls' bright cloth (faded canvas, its weave kept)
  let propsDone = false, propTries = 0;
  function propSwap() {
    const seen = dev.kitProps || (dev.kitProps = { water: 0, trim: 0, cloth: 0 });
    scene.traverse((o) => {
      const m = o.isMesh && o.material;
      if (!m || Array.isArray(m) || m.userData.pkProp) return;
      const hex = m.color && m.color.getHexString();
      if (!m.map && hex === '3d6f8c') { m.color.set(0x0c1214); m.roughness = 0.03; m.metalness = 0; m.userData.pkProp = 1; m.needsUpdate = true; seen.water++; }
      else if (!m.map && hex === '8a3a2a') { m.color.set(0x4e3a2c); m.roughness = 0.85; m.userData.pkProp = 1; seen.trim++; }
      else if (m.name === 'MI_Banner') {
        const prev = m.onBeforeCompile, own = Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey') ? m.customProgramCacheKey.bind(m) : null;
        m.onBeforeCompile = function (sh, r) {
          if (prev) prev.call(this, sh, r);
          sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), diffuseColor.rgb, 0.3) * vec3(1.15, 1.08, 0.92);');
        };
        m.customProgramCacheKey = () => (own ? own() : String(prev)) + '|pk_canvas';
        m.userData.pkProp = 1; m.needsUpdate = true; seen.cloth++;
      }
    });
    if (++propTries > 30) propsDone = true;
  }
  function kitSwap() {
    if (!overlayDone && rockTries % 20 === 0) overlayCut();
    // pieces stream in and compile as they are first drawn: every 20 frames at first, then every 240 for good (a cell
    // first seen late, the field after a long wait, still takes the stone; a missed swap showed the kit rock, 12/30)
    if (pack.ready() && rockTries++ % (rockTries > 600 ? 240 : 20) === 0) { rockSwap(); if (!gateDone) gateStone(); }
    if (!propsDone && rockTries % 20 === 1) propSwap();
    if (swapped || !pack.man || !pack.ready()) return;
    const set = pack.set('clay_roof_tiles'), S = pack.man.tex.clay_roof_tiles.size;
    scene.traverse((o) => {
      const m = o.isMesh && o.material;
      if (!m || m.name !== 'lr_wellroof' || m.userData.pkSwapped) return;
      const rep = (t) => { const c = t.clone(); c.repeat.set(0.8 / S, 0.6 / S); c.needsUpdate = true; return c; };
      m.map = rep(set.c); m.normalMap = rep(set.n); m.roughnessMap = rep(set.m); m.color.setRGB(0.85, 0.74, 0.66); m.roughness = 1;   // older, browner clay than the set
      m.userData.pkSwapped = true; m.needsUpdate = true; swapped = true;
    });
  }
  const P = { dev, api };
  // the lens (render only, the slice only): a photograph's grade is its light's, so the game's mood tint and the
  // cinematic LUT step aside (?pk=lut keeps the LUT); a real lens's light fall-off, not a game vignette; a hair of lateral
  // chromatic aberration toward the corners and a fine grain; at the near camera a little depth of field (the HD post's
  // own, focused on the hero)
  let lensPatched = false;
  function lensFrame(composer, on, nearK, dist, lensBusy) {
    if (!composer || !composer.hd || !composer.grade) return;
    const g = composer.grade, o = composer.dev && composer.dev.opts;
    if (!lensPatched && !off.has('nolens')) {
      g.fragmentShader = g.fragmentShader
        .replace('uniform vec3 tint;', 'uniform vec3 tint;\nuniform float pkCA, pkGrain;')
        .replace('vec3 c = texture2D(tColor, vUv).rgb;', `vec2 pkD = vUv - 0.5;
  vec3 c = vec3(texture2D(tColor, vUv - pkD * pkCA).r, texture2D(tColor, vUv).g, texture2D(tColor, vUv + pkD * pkCA).b);`)
        .replace('c += (ign(gl_FragCoord.xy) - 0.5) / 255.0;', `c += (ign(gl_FragCoord.xy) - 0.5) / 255.0;
  { float gn = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5; c += gn * pkGrain * (0.6 + 0.4 * (1.0 - l)); }`);
      g.uniforms.pkCA = { value: 0 }; g.uniforms.pkGrain = { value: 0 };
      g.needsUpdate = true; lensPatched = true;
    }
    if (g.uniforms.pkCA) { g.uniforms.pkCA.value = on ? 0.0016 : 0; g.uniforms.pkGrain.value = on ? 0.018 : 0; }
    if (!on) return;
    g.uniforms.desat.value = 0; g.uniforms.tint.value.set(1, 1, 1); g.uniforms.vig.value = 0.45;
    if (o) { o.lut = off.has('lut'); if (nearK > 0.01 && !off.has('nodof')) o.dof = true; }
    if (!lensBusy && nearK > 0.01 && !off.has('nodof')) composer.lens(nearK * 0.3, dist);
  }
  P.frame = ({ kit, zoneId, under, camera: cam, composer, nearK, dist, lensBusy }) => {
    const t0 = performance.now();
    const inSlice = zoneId === SLICE.zone && !under;
    try {
      if (sky) dev.sky = sky.frame({ kit, on: inSlice, camera: cam || camera });
      if (ground) dev.ground = ground.frame({ on: inSlice });
      if (props) dev.props = props.frame({ on: inSlice });
      if (flora) dev.flora = flora.frame({ on: inSlice, t: performance.now() / 1000, sunDir: sunDir.copy(sun.position).sub(sun.target.position).normalize(), camera: cam || camera });
      if (inSlice && !off.has('nokit')) kitSwap();
      lensFrame(composer, inSlice, nearK || 0, dist || 10, lensBusy);
      houseFrame(sun.position.clone().sub(sun.target.position).normalize().y);
    } catch (e) { if (dev.errors.length < 4) dev.errors.push(String(e && e.message || e)); }
    dev.ready = pack.ready() && (!sky || sky.ready()) && (!ground || ground.ready()) && (!props || props.ready()) && (!flora || flora.ready());
    dev.ms = +(performance.now() - t0).toFixed(2);
    return dev;
  };
  return P;
}
