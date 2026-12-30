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
// Dev switches (?pk=a,b): nosky, noground, nohouse, noprops, noflora, nokit, aces (A/B in one look-dev run).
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
  let swapped = false, rockDone = false;
  const WHITE = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); WHITE.needsUpdate = true;
  function rockSwap() {
    if (rockDone || !pack.man || !pack.ready()) return;
    // kit set -> [pack set, target albedo (linear)]
    const SWAP = { 'stone:tri': ['old_stone_wall', [0.24, 0.2, 0.15]], 'MI_RockTrim': ['old_stone_wall', [0.24, 0.2, 0.15]], 'wood:tri': ['weathered_brown_planks', [0.11, 0.075, 0.05]] };
    let n = 0;
    scene.traverse((o) => {
      const m = o.isMesh && o.material;
      const sw = m && !Array.isArray(m) && !m.userData.pkSwapped && (SWAP[m.name] || SWAP[m.userData.hd]);
      if (!sw) return;
      const u = renderer.properties.get(m).uniforms;
      if (!u || !u.hdC) return;
      const set = pack.set(sw[0]), t = pack.man.tex[sw[0]], a = sw[1];
      u.hdC.value = set.c; u.hdN.value = set.n; u.hdO.value = set.m; u.hdH.value = set.m;
      u.hdScale.value = 1 / t.size; u.hdTint.value.setRGB(a[0] / t.mean[0], a[1] / t.mean[1], a[2] / t.mean[2]);
      u.hdK.value.set(0.8, 1, 1, 1); u.hdRm.value = 1; u.hdNs.value = 1;
      if (m.map) m.map = WHITE; m.normalMap = null; m.flatShading = false; m.color.set('#ffffff'); m.userData.pkSwapped = true; m.needsUpdate = true; n++;
    });
  }
  let rockTries = 0;
  function kitSwap() {
    if (!rockDone && pack.ready() && rockTries++ % 20 === 0) { rockSwap(); if (rockTries > 600) rockDone = true; }   // pieces stream in for a while; then stop looking
    if (swapped || !pack.man || !pack.ready()) return;
    const set = pack.set('clay_roof_tiles'), S = pack.man.tex.clay_roof_tiles.size;
    scene.traverse((o) => {
      const m = o.isMesh && o.material;
      if (!m || m.name !== 'lr_wellroof' || m.userData.pkSwapped) return;
      const rep = (t) => { const c = t.clone(); c.repeat.set(0.8 / S, 0.6 / S); c.needsUpdate = true; return c; };
      m.map = rep(set.c); m.normalMap = rep(set.n); m.roughnessMap = rep(set.m); m.color.set('#ffffff'); m.roughness = 1;
      m.userData.pkSwapped = true; m.needsUpdate = true; swapped = true;
    });
  }
  const P = { dev, api };
  P.frame = ({ kit, zoneId, under, camera: cam }) => {
    const t0 = performance.now();
    const inSlice = zoneId === SLICE.zone && !under;
    try {
      if (sky) dev.sky = sky.frame({ kit, on: inSlice, camera: cam || camera });
      if (ground) dev.ground = ground.frame({ on: inSlice });
      if (props) dev.props = props.frame({ on: inSlice });
      if (flora) dev.flora = flora.frame({ on: inSlice, t: performance.now() / 1000, sunDir: sunDir.copy(sun.position).sub(sun.target.position).normalize() });
      if (inSlice && !off.has('nokit')) kitSwap();
      houseFrame(sun.position.clone().sub(sun.target.position).normalize().y);
    } catch (e) { if (dev.errors.length < 4) dev.errors.push(String(e && e.message || e)); }
    dev.ready = pack.ready() && (!sky || sky.ready()) && (!ground || ground.ready()) && (!props || props.ready()) && (!flora || flora.ready());
    dev.ms = +(performance.now() - t0).toFixed(2);
    return dev;
  };
  return P;
}
