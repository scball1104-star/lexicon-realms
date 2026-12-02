// Lampfall and the Lampblack Mine in 3D (cap 45, stage 3, 2026-11-29; D:/LQOnline/stage3/BRIEF_cap45_lampfall.md
// sections 1, 2 and 6): the code-built props, from boxes, cylinders, cones, rocks and canvas textures only (no new pack
// files), grown from the approved stills' mock. Loaded lazily by zone3d.js (loadZoneDress) only for a zone whose decor has
// lf_ ids, the way mill3d.js and terrace3d.js load.
//
//   stage3Decor(t, d)                 -> { g, lights: [{ pos, color, k }] } | null   one static prop, merged by zone3d.js
//   buildLampfall3d(zone, group, kit, groundMat)   once per zone build: the live parts kept on group.userData.lampfall:
//                                     each lamp cairn's lantern head (warm glass lit, soot-black guttered), its soft pool
//                                     of light on the ground (the rule's radius), a thread of smoke when out; in the
//                                     mine the four fight cages' glass and light, and the snuff rings. Returns { lights }
//                                     (light spots the zone's light pool picks from; their k is set every frame). With
//                                     groundMat (zone3d.js's ground material), outdoor Lampfall's moonlight floor (moonFloor)
//   tickLampfall3d(group, snap, now, zoneId, followId)   every frame for the shown zone (renderer3d.js): the glass, the
//                                     rings (scaled by the gutter), the lights and the smoke follow snap.lamps (src/sim/
//                                     lamps.js view); the cages follow their foes; the snuff rings follow their heroes;
//                                     the soot thrower's blind darkens the view for 3 s (a screen vignette)
//
// Props: lf_lamp { lamp, hub } a lamp cairn (stones and the iron post; the head is live); lf_beacon Last Lamp's beacon (a
// stone tower with a fire cage, seen from anywhere); lf_tor { s } a granite tor; lf_riser a stone riser across the road
// (the climb's read); lf_bank { s } a cut bank on the road's uphill side; lf_far_ridge the next ridge far off, dark, one
// cold blue light low on it (a lamp-like point, not a moon); lf_mine_door the adit in its rock face; lf_hitch the hitching
// post; lf_board Ysolde's board; lf_tent a scrapers' tent; lf_table their tally table; lf_soot_heap a heap of soot sacks;
// lf_cold_hearth the Unlisted Houses' cold hearth; lf_list_stone the stone with its names scraped flat; (the mine) lf_rack
// a rack of dead lamps; lf_vat the soot vat on its fire; lf_cage { n, fight } an iron cage of stolen lamps (a fight cage's
// light is live); lf_cage_lit { n } a cage that only lights the room; lf_soot { n } soot drifts and scraped glass.
import * as THREE from '../vendor/three/three.module.min.js';
import { canvasTex, seeded, woodTex, softDot } from './textures.js';

/** The lamp pool's opacity at t (0 at the cairn, 1 at the rule's radius): a soft radial falloff with no rim. It is
 *  highest at the centre, never rises outward, and eases to 0 at the radius (a wide smooth edge, not a line). */
export function poolAlpha(t) {
  if (!(t >= 0) || t >= 1) return 0;
  // warm at the lamp and a steady glow across the pool (on a phone no lamp light reaches the ground, so the pool itself
  // must show the safe radius), then a smoothstep out to nothing over the last quarter: an edge you can see, not a line
  const core = 0.19 + 0.19 * (1 - t * t) * (1 - t * t);
  const e = Math.min(1, Math.max(0, (t - 0.74) / 0.26)), edge = 1 - e * e * (3 - 2 * e);
  return core * edge;
}
/** The pool's colour at t: pale warm amber at the lamp, a deeper orange toward the edge (0..255 sRGB). */
export function poolColor(t) {
  const k = Math.min(1, Math.max(0, t));
  return [255, Math.round(200 - 40 * k), Math.round(130 - 50 * k)];
}
// Lampfall's moonlight floor (look3 lane, 2026-12-01): at its late-dusk light floor the Hound Heath read near-black
// (rclook: "near-black mush"). The zone's ground gets a dim cool fill: its own colour (the tile paint and the splat
// detail, so grass, peat and stone still read) times MOON, added after the lights, as a faint moon on the heath would.
// The lamps stay several times brighter and warm against it, which is Lampfall's point. One multiply-add in the ground
// shader, outdoor Lampfall only (a zone with a duskFloor); no new light, so no other material recompiles.
export const MOON = [0.24, 0.28, 0.38];
export function moonFloor(mat) {
  if (!mat || !mat.isMaterial || (mat.userData && mat.userData.lfMoon)) return false;
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey;
  const U = { value: new THREE.Color().setRGB(MOON[0], MOON[1], MOON[2]) };
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(mat, sh, r);
    sh.uniforms.uLfMoon = U;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uLfMoon;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += uLfMoon * diffuseColor.rgb;   // lampfall3d.js moonFloor');
  };
  mat.customProgramCacheKey = () => (key ? key.call(mat) : '') + '_lfmoon1';
  mat.userData.lfMoon = U;
  return true;
}
const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.9, ...o });
let MAT = null;
function mats() {
  if (MAT) return MAT;
  const granite = (base, seed) => canvasTex(128, 128, (g, w, h) => {
    const rr = seeded(seed);
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) { const c = Math.floor(rr.R(70, 170)); g.fillStyle = `rgba(${c},${c},${c + 6},0.35)`; g.fillRect(rr.R(0, w), rr.R(0, h), rr.R(1, 3), rr.R(1, 3)); }
    for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(90,110,70,0.25)'; g.beginPath(); g.ellipse(rr.R(0, w), rr.R(0, h), rr.R(6, 20), rr.R(4, 12), 0, 0, Math.PI * 2); g.fill(); }
  });
  // the pool of light on the ground (the rule's radius): a soft warm pool, brightest at the cairn and fading out to nothing
  // at the radius (poolAlpha below). It used to be a flat pool with a bright rim line at 0.92 that read as a painted
  // decal, not light (rclook 2026-12-01, Hound Heath). Painted per pixel with a little dither so the faint outer part
  // does not band into rings over the dark heath.
  const glow = canvasTex(256, 256, (g, w, h) => {
    const im = g.createImageData(w, h), rr = seeded(3201);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const t = Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2) / (w / 2), i = (y * w + x) * 4;
      const a = poolAlpha(t), [r, gg, b] = poolColor(t);
      im.data[i] = r; im.data[i + 1] = gg; im.data[i + 2] = b;
      im.data[i + 3] = a > 0 ? Math.max(0, Math.min(255, Math.round(a * 255 + rr.R(-0.5, 0.5)))) : 0;
    }
    g.putImageData(im, 0, 0);
  });
  // a snuff ring: a dark pool with a cold grey rim
  const dark = canvasTex(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(0,0,0,0.75)'); gr.addColorStop(0.8, 'rgba(0,0,0,0.6)'); gr.addColorStop(0.9, 'rgba(120,120,140,0.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  const board = canvasTex(128, 96, (g, w, h) => {
    g.fillStyle = '#3a2c20'; g.fillRect(0, 0, w, h);
    const rr = seeded(5205);
    for (let i = 0; i < 5; i++) { g.fillStyle = `rgba(${215 + i * 6},${200 + i * 5},${168 + i * 4},1)`; const x = 8 + i * 23 + rr.R(-2, 2), y = 10 + (i % 2) * 34 + rr.R(-2, 3); g.fillRect(x, y, 19, 26); g.fillStyle = 'rgba(60,40,30,0.7)'; for (let k = 0; k < 4; k++) g.fillRect(x + 3, y + 5 + k * 5, 13, 1); }
  });
  MAT = {
    stone: std({ color: '#ffffff', map: granite('#74767a', 3101), flatShading: true, name: 'lf_stone' }),
    stoneDark: std({ color: '#ffffff', map: granite('#4c4e53', 3102), flatShading: true, name: 'lf_stone_dark' }),
    iron: std({ color: '#26262a', roughness: 0.55, metalness: 0.7, name: 'lf_iron' }),
    soot: std({ color: '#151312', roughness: 1, transparent: true, opacity: 0.72, depthWrite: false, name: 'lf_soot' }),
    sootGlass: std({ color: '#1c1a18', roughness: 0.35, metalness: 0.2, name: 'lf_soot_glass' }),
    warm: new THREE.MeshStandardMaterial({ color: '#ffe2b0', emissive: '#ffa040', emissiveIntensity: 1.6, roughness: 0.3, name: 'lf_warm' }),
    fire: new THREE.MeshStandardMaterial({ color: '#ffd080', emissive: '#ff8a20', emissiveIntensity: 2.2, roughness: 0.5, name: 'lf_fire' }),
    cold: new THREE.MeshStandardMaterial({ color: '#cfe4ff', emissive: '#6aa8ff', emissiveIntensity: 1.6, roughness: 0.4, name: 'lf_cold' }),
    smoke: new THREE.MeshStandardMaterial({ color: '#3a3a3e', roughness: 1, transparent: true, opacity: 0.28, depthWrite: false, name: 'lf_smoke' }),
    ring: new THREE.MeshBasicMaterial({ map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, name: 'lf_ring' }),
    dark: new THREE.MeshBasicMaterial({ map: dark, transparent: true, depthWrite: false, name: 'lf_snuff' }),
    wood: std({ color: '#ffffff', map: woodTex('#3a2c20'), name: 'lf_wood' }),
    far: std({ color: '#22262f', roughness: 1, flatShading: true, fog: false, name: 'lf_far' }),
    farSnow: std({ color: '#4a505c', roughness: 1, flatShading: true, fog: false, name: 'lf_far_snow' }),
    farCold: new THREE.MeshBasicMaterial({ color: '#9cc8ff', fog: false, name: 'lf_far_cold' }),
    brass: std({ color: '#8a7444', roughness: 0.4, metalness: 0.8, name: 'lf_brass' }),
    black: new THREE.MeshStandardMaterial({ color: '#08080a', roughness: 0.15, metalness: 0.3, name: 'lf_lampblack' }),
    canvas: std({ color: '#5a5246', roughness: 1, side: THREE.DoubleSide, name: 'lf_canvas' }),
    board: std({ color: '#ffffff', map: board, name: 'lf_board' }),
    ash: std({ color: '#3a3634', roughness: 1, name: 'lf_ash' }),
    turf: std({ color: '#5a5640', roughness: 1, flatShading: true, name: 'lf_turf' }),
  };
  return MAT;
}
const shade = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };
const box = (g, mat, w, h, d, x, y, z, ry = 0) => { const m = shade(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)); m.position.set(x, y, z); m.rotation.y = ry; g.add(m); return m; };
const cyl = (g, mat, r0, r1, h, x, y, z, seg = 10) => { const m = shade(new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, seg), mat)); m.position.set(x, y, z); g.add(m); return m; };
const rock = (g, mat, r, x, y, z, sx = 1, sy = 1, sz = 1, ry = 0) => { const m = shade(new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), mat)); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.y = ry; g.add(m); return m; };

// a lantern head: an iron frame, glass panes, a cap and a ring. `glass` is the material (warm, soot) or null for none
function lantern(g, glass, y, s = 1) {
  const M = mats();
  box(g, M.iron, 0.46 * s, 0.06, 0.46 * s, 0, y, 0);
  let pane = null;
  if (glass) { pane = box(g, glass, 0.34 * s, 0.48 * s, 0.34 * s, 0, y + 0.27 * s, 0); pane.castShadow = false; }
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(g, M.iron, 0.04, 0.52 * s, 0.04, sx * 0.19 * s, y + 0.27 * s, sz * 0.19 * s);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.34 * s, 0.3 * s, 4), M.iron); cap.rotation.y = Math.PI / 4; cap.position.y = y + 0.66 * s; g.add(cap);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.08 * s, 0.02, 5, 10), M.iron); ring.position.y = y + 0.86 * s; g.add(ring);
  return pane;
}
const HEAD = { x: 0.58, y: 1.92 };          // the lantern head, out on the post's arm
// a lamp cairn's static part: stacked stones and the iron post with its arm (the head is live, buildLampfall3d)
function cairn(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  const rr = seeded(4400 + (d.x | 0) * 13 + (d.y | 0));
  for (let i = 0; i < 9; i++) { const a = rr.R(0, 6.28), r = i < 6 ? 0.55 : 0.28; rock(g, i % 3 ? M.stone : M.stoneDark, rr.R(0.22, 0.34), Math.cos(a) * r, i < 6 ? 0.18 : 0.48, Math.sin(a) * r, 1.2, 0.7, 1.1, a); }
  cyl(g, M.iron, 0.06, 0.08, 2.6, 0, 1.5, 0, 6);
  box(g, M.iron, 0.7, 0.06, 0.06, 0.28, 2.72, 0);
  box(g, M.iron, 0.02, 0.2, 0.02, HEAD.x, 2.64, 0);
  if (d.hub) { for (let i = 0; i < 3; i++) { const a = i * 2.1; box(g, M.brass, 0.12, 0.05, 0.12, Math.cos(a) * 0.2, 2.86, Math.sin(a) * 0.2); } }   // the hub's: a brass collar
  return g;
}
// Last Lamp's beacon: a stone stack, an iron fire cage, a cap, a door and two lit windows
function beacon(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  cyl(g, M.stoneDark, 2.0, 2.4, 1.0, 0, 0.5, 0, 12);
  cyl(g, M.stone, 1.5, 1.9, 7.6, 0, 4.8, 0, 12);
  cyl(g, M.stoneDark, 1.85, 1.85, 0.5, 0, 8.85, 0, 12);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; box(g, M.iron, 0.1, 2.0, 0.1, Math.cos(a) * 1.3, 10.1, Math.sin(a) * 1.3); }
  const fire = cyl(g, M.fire, 1.05, 0.8, 1.3, 0, 9.8, 0, 12); fire.castShadow = false;
  cyl(g, M.iron, 1.5, 1.5, 0.12, 0, 9.15, 0, 16);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(1.7, 1.6, 8), M.iron); cap.position.y = 11.9; g.add(cap);
  box(g, M.wood, 1.0, 1.9, 0.2, 0, 1.45, 1.78); box(g, M.stoneDark, 1.4, 0.25, 0.3, 0, 2.5, 1.8);
  for (const y of [4.0, 6.4]) { const w = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.7), M.warm); w.position.set(0, y, 1.72); g.add(w); }
  return { g, lights: [{ pos: new THREE.Vector3(x, 10.2, z), color: '#ffa648', k: 3.4, fire: true }, { pos: new THREE.Vector3(x, 1.6, z + 2.6), color: '#ffb060', k: 1.2 }] };
}
function tor(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  const rr = seeded(4700 + (d.x | 0) * 7 + (d.y | 0)), s = d.s || 1;
  let y = 0;
  for (let i = 0; i < 4; i++) { const w = (2.4 - i * 0.45) * s, h = rr.R(0.55, 0.8) * s; rock(g, i % 2 ? M.stone : M.stoneDark, w * 0.5, rr.R(-0.2, 0.2), y + h * 0.5, rr.R(-0.2, 0.2), 1.3, h / w * 1.4, 1.0, rr.R(0, 3)); y += h * 0.85; }
  rock(g, M.stone, 0.7 * s, 1.6 * s, 0.4 * s, 0.6 * s, 1, 0.7, 1);
  return g;
}
// a stone riser across the road (the road climbs a step here) and a cut bank of turf and stone on the uphill side
function riser(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  const rr = seeded(5300 + (x | 0) * 11 + (z | 0));
  for (let i = -2; i <= 2; i++) { const s = rock(g, i % 2 ? M.stone : M.stoneDark, 0.42, i * 0.72, 0.08, rr.R(-0.06, 0.06), 1.1, 0.32, 0.7, rr.R(-0.2, 0.2)); s.receiveShadow = true; }
  box(g, M.turf, 4.2, 0.18, 0.5, 0, 0.09, -0.55);
  return g;
}
function bank(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  const rr = seeded(5400 + (d.x | 0) * 5 + (d.y | 0)), s = d.s || 1;
  // low and turf-coloured: a step of the ridge, not a black boulder
  rock(g, M.turf, 0.7 * s, 0, 0.18 * s, -0.2, 1.8, 0.45, 1.0, rr.R(0, 3));
  rock(g, M.stone, 0.32 * s, rr.R(-0.5, 0.5), 0.22 * s, 0.1, 1.2, 0.6, 1.0, rr.R(0, 3));
  return g;
}
// the next ridge far off to the north: dark peaks, a snow line, and one cold blue light low on the crest. Large-angle
// silhouettes, no fog, so they read at dusk; the light is a small point of cold blue among them (not a moon)
function farRidge(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, -4, z - 70); g.scale.set(1.6, 0.85, 1);
  const rr = seeded(4900);
  // a long ridge of low, broad shoulders (not single pyramids): many overlapping five-sided mounds
  for (let i = 0; i < 18; i++) {
    const px = -140 + i * 16 + rr.R(-6, 6), r = rr.R(16, 26), h = r * rr.R(0.55, 0.95);
    const c = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6), M.far); c.position.set(px, h / 2, rr.R(-10, 10)); c.rotation.y = rr.R(0, 3); g.add(c);
    const s = new THREE.Mesh(new THREE.ConeGeometry(r * 0.3, h * 0.3, 6), M.farSnow); s.position.set(px, h - h * 0.15 + 0.2, c.position.z); s.rotation.y = c.rotation.y; g.add(s);
  }
  // a low saddle between two peaks; the cold light sits in it, with a faint glow
  const cold = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 6), M.farCold); cold.position.set(10, 9, 14); g.add(cold);
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial({ map: softDot(), color: '#7ab0ff', transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
  halo.position.set(10, 9, 14.5); g.add(halo);
  return { g, light: new THREE.Vector3(x + 16, 8, z - 58) };
}
function mineDoor(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  for (const [px, py, r, sx, sy] of [[-2.2, 1.2, 1.6, 1.2, 1.3], [2.2, 1.1, 1.5, 1.1, 1.3], [0, 3.4, 2.0, 1.6, 0.8], [-1.4, 3.0, 1.4, 1, 0.9], [1.6, 3.1, 1.3, 1, 0.9]]) rock(g, M.stoneDark, r, px, py, -0.6, sx, sy, 1.0);
  for (const sx of [-0.75, 0.75]) box(g, M.wood, 0.24, 2.5, 0.24, sx, 1.25, 0.2);
  box(g, M.wood, 2.0, 0.26, 0.3, 0, 2.55, 0.2);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 2.4), new THREE.MeshBasicMaterial({ color: '#050506' })); back.position.set(0, 1.2, 0.05); g.add(back);
  const fan = new THREE.Mesh(new THREE.CircleGeometry(1.3, 12, 0, Math.PI), M.soot); fan.position.set(0, 2.6, 0.36); g.add(fan);
  const hg = new THREE.Group(); hg.position.set(0, 0, 0.5); g.add(hg); lantern(hg, M.sootGlass, 2.0, 0.8);
  return g;
}
function hitch(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  const len = d.len || 3;
  for (const px of [0.2, len - 0.2]) cyl(g, M.wood, 0.1, 0.12, 1.2, px, 0.6, 0, 7);
  const rail = box(g, M.wood, len - 0.1, 0.12, 0.14, len / 2, 1.05, 0); rail.castShadow = true;
  for (const px of [len * 0.35, len * 0.65]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.015, 5, 10), M.iron); r.position.set(px, 0.95, 0.08); g.add(r); }
  const trough = box(g, M.wood, 1.0, 0.35, 0.45, len / 2, 0.18, 0.7); trough.castShadow = true;
  return g;
}
function boardProp(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  for (const px of [-0.7, 0.7]) cyl(g, M.wood, 0.07, 0.08, 2.0, px, 1.0, 0, 6);
  box(g, M.wood, 1.7, 0.1, 0.2, 0, 2.0, 0);
  const b = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.1), M.board); b.position.set(0, 1.4, 0.06); g.add(b);
  const hg = new THREE.Group(); hg.position.set(0.75, 0.4, 0.2); g.add(hg); lantern(hg, M.warm, 1.55, 0.45);
  return { g, lights: [{ pos: new THREE.Vector3(x + 0.75, 2.2, z + 0.3), color: '#ffb35c', k: 0.7 }] };
}
function tent(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  const t = new THREE.Mesh(new THREE.ConeGeometry(1.6, 2.0, 4, 1, true), M.canvas); t.rotation.y = Math.PI / 4; t.position.y = 1.0; t.scale.set(1.3, 1, 1); shade(t); g.add(t);
  cyl(g, M.wood, 0.05, 0.05, 2.3, 0, 1.15, 0, 5);
  return g;
}
function table(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  box(g, M.wood, 1.6, 0.1, 0.8, 0, 0.8, 0);
  for (const [px, pz] of [[-0.7, -0.3], [0.7, -0.3], [-0.7, 0.3], [0.7, 0.3]]) box(g, M.wood, 0.08, 0.8, 0.08, px, 0.4, pz);
  box(g, std({ color: '#6a5a40' }), 0.4, 0.06, 0.3, -0.2, 0.88, 0);
  const hg = new THREE.Group(); hg.position.set(0.5, 0.85, 0); g.add(hg); lantern(hg, M.warm, 0, 0.4);
  return { g, lights: [{ pos: new THREE.Vector3(x + 0.5, 1.3, z), color: '#ffb35c', k: 0.6 }] };
}
function sootHeap(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  const sack = std({ color: '#2a2622', roughness: 1 });
  for (const [px, py, pz, s] of [[0, 0.3, 0, 1], [0.6, 0.25, 0.2, 0.85], [-0.5, 0.25, 0.25, 0.9], [0.1, 0.7, 0.1, 0.8]]) { const m = shade(new THREE.Mesh(new THREE.SphereGeometry(0.42 * s, 8, 6), sack)); m.scale.set(1, 0.75, 0.9); m.position.set(px, py, pz); g.add(m); }
  const pile = new THREE.Mesh(new THREE.CircleGeometry(1.4, 12), M.soot); pile.rotation.x = -Math.PI / 2; pile.position.y = 0.02; g.add(pile);
  return g;
}
function coldHearth(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; rock(g, M.stoneDark, 0.32, Math.cos(a) * 1.1, 0.2, Math.sin(a) * 1.1, 1, 0.7, 1, a); }
  const ash = new THREE.Mesh(new THREE.CircleGeometry(0.9, 12), M.ash); ash.rotation.x = -Math.PI / 2; ash.position.y = 0.05; g.add(ash);
  for (let i = 0; i < 4; i++) { const l = box(g, M.wood, 0.9, 0.12, 0.12, 0, 0.12, 0, i * 0.8); l.material = std({ color: '#1e1a16' }); }
  cyl(g, M.iron, 0.04, 0.04, 1.6, -0.8, 0.8, 0, 5); cyl(g, M.iron, 0.04, 0.04, 1.6, 0.8, 0.8, 0, 5); box(g, M.iron, 1.7, 0.05, 0.05, 0, 1.6, 0);
  return g;
}
function listStone(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  const s = box(g, M.stone, 1.1, 1.8, 0.35, 0, 0.9, 0);
  s.rotation.z = 0.04;
  for (let i = 0; i < 6; i++) box(g, M.stoneDark, 0.8, 0.06, 0.02, 0, 0.5 + i * 0.2, 0.18);   // the scraped-flat lines where the names were
  return g;
}
function rack(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  if (d.dir === 'z') g.rotation.y = Math.PI / 2;
  for (const sx of [-1.4, 1.4]) box(g, M.wood, 0.18, 2.6, 0.18, sx, 1.3, 0);
  for (const y of [1.4, 2.5]) box(g, M.wood, 3.0, 0.12, 0.12, 0, y, 0);
  for (let row = 0; row < 2; row++) for (let i = 0; i < 5; i++) { const hg = new THREE.Group(); hg.position.set(-1.1 + i * 0.55, row ? 1.55 : 0.45, 0); g.add(hg); lantern(hg, M.sootGlass, 0, 0.55); }
  return g;
}
function vat(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; rock(g, M.stoneDark, 0.4, Math.cos(a) * 2.0, 0.3, Math.sin(a) * 2.0, 1, 0.8, 1, a); }
  const f = cyl(g, M.fire, 1.6, 1.6, 0.25, 0, 0.35, 0, 16); f.castShadow = false;
  cyl(g, M.iron, 2.3, 1.9, 1.3, 0, 1.2, 0, 20);
  cyl(g, M.black, 2.15, 2.15, 0.06, 0, 1.82, 0, 20);
  for (let i = 0; i < 6; i++) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.5 + i * 0.2, 8, 6), M.smoke); s.position.set(Math.sin(i) * 0.4, 2.4 + i * 0.8, Math.cos(i) * 0.3); g.add(s); }
  const ladle = box(g, M.iron, 0.08, 0.08, 3.2, 1.7, 2.1, 0.4); ladle.rotation.x = 0.5;
  return { g, lights: [{ pos: new THREE.Vector3(x, 0.6, z + 2.4), color: '#ff7a28', k: 2.0, fire: true }] };
}
// an iron cage of stolen lamps (the frame and the lamps inside). `glass` warm (lit) or soot (drunk); returns the panes
function cageFrame(g, n, glass) {
  const M = mats();
  box(g, M.iron, 1.6, 0.1, 1.2, 0, 0.05, 0);
  box(g, M.iron, 1.6, 0.1, 1.2, 0, 1.9, 0);
  for (let i = 0; i <= 6; i++) for (const sz of [-0.6, 0.6]) cyl(g, M.iron, 0.03, 0.03, 1.85, -0.8 + i * (1.6 / 6), 0.97, sz, 5);
  for (let i = 0; i <= 4; i++) for (const sx of [-0.8, 0.8]) cyl(g, M.iron, 0.03, 0.03, 1.85, sx, 0.97, -0.6 + i * 0.3, 5);
  const panes = [];
  for (let i = 0; i < n; i++) { const hg = new THREE.Group(); hg.position.set(-0.5 + (i % 3) * 0.5, i < 3 ? 0.1 : 0.9, (i % 2 ? 0.2 : -0.2)); g.add(hg); const p = lantern(hg, glass, 0, 0.6); if (p) panes.push(p); }
  return panes;
}
function cageLit(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, d.wall ? 1.2 : 0, z);
  cageFrame(g, d.n || 4, M.warm);
  if (d.wall) { cyl(g, M.iron, 0.02, 0.02, 1.4, 0, 2.6, 0, 4); }
  return { g, lights: [{ pos: new THREE.Vector3(x, (d.wall ? 1.2 : 0) + 1.1, z + 0.9), color: '#ffa850', k: d.wall ? 1.7 : 1.5 }] };
}
function soot(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  const rr = seeded(5100 + (d.x | 0) * 17 + (d.y | 0)), n = d.n || 5;
  for (let i = 0; i < n; i++) { const m = new THREE.Mesh(new THREE.CircleGeometry(rr.R(0.3, 0.7), 9), M.soot); m.rotation.x = -Math.PI / 2; m.position.set(rr.R(-0.6, 0.6), 0.02 + i * 0.002, rr.R(-0.6, 0.6)); m.receiveShadow = true; g.add(m); }
  for (let i = 0; i < 3; i++) box(g, M.sootGlass, 0.22, 0.02, 0.3, rr.R(-0.5, 0.5), 0.03, rr.R(-0.5, 0.5), rr.R(0, 6));
  return g;
}

/** A stage 3 prop for decor id t (d is the decor entry); null for ids it does not know (or the live ones). */
export function stage3Decor(t, d) {
  const x = d.x + 0.5, z = d.y + 0.5;
  switch (t) {
    case 'lf_lamp': return { g: cairn(x, z, d) };
    case 'lf_beacon': { const w = beacon(x, z); return { g: w.g, lights: w.lights }; }
    case 'lf_tor': return { g: tor(x, z, d) };
    case 'lf_riser': return { g: riser(x, z) };
    case 'lf_bank': return { g: bank(x, z, d) };
    case 'lf_far_ridge': { const w = farRidge(x, z); return { g: w.g, lights: [{ pos: w.light, color: '#7ab0ff', k: 1.2 }] }; }
    case 'lf_mine_door': return { g: mineDoor(x, z) };
    case 'lf_hitch': return { g: hitch(d.x, z, d) };
    case 'lf_board': { const w = boardProp(x, z); return { g: w.g, lights: w.lights }; }
    case 'lf_tent': return { g: tent(x, z) };
    case 'lf_table': { const w = table(x, z); return { g: w.g, lights: w.lights }; }
    case 'lf_soot_heap': return { g: sootHeap(x, z) };
    case 'lf_cold_hearth': return { g: coldHearth(x, z) };
    case 'lf_list_stone': return { g: listStone(x, z) };
    case 'lf_rack': return { g: rack(x, z, d) };
    case 'lf_vat': { const w = vat(x, z); return { g: w.g, lights: w.lights }; }
    case 'lf_cage': { const g = new THREE.Group(); g.position.set(x, 0, z); cageFrame(g, 0, null); return { g }; }   // the frame; the lamps inside are live
    case 'lf_cage_lit': { const w = cageLit(x, z, d); return { g: w.g, lights: w.lights }; }
    case 'lf_soot': return { g: soot(x, z, d) };
    default: return null;
  }
}

// ---------------------------------------------------------------- the live parts
/** The lamp heads, their rings and smoke, the fight cages' lamps, the snuff rings. Returns { lights } or null. */
export function buildLampfall3d(zone, group, kit = null, groundMat = null) {
  if (zone && zone.duskFloor) moonFloor(groundMat);   // the Hound Heath's moonlight floor (outdoor Lampfall)
  const lampsZ = (zone && zone.lamps) || [];
  const fightCages = ((zone && zone.decor) || []).filter((d) => d.t === 'lf_cage' && d.fight);
  if (!lampsZ.length && !fightCages.length) return null;
  const M = mats();
  const root = new THREE.Group(); root.name = 'lampfall_live';
  const hAt = (x, z) => (kit && kit.h ? kit.h(x, z) : 0);
  const lamps = [], lights = [];
  // a ground ring that follows the visible ground (the kit's gentle hills), so it never hides under a mound
  function ringMesh(cx, cz, r) {
    const geo = new THREE.CircleGeometry(r, 40, 0, Math.PI * 2);
    geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, hAt(cx + p.getX(i), cz + p.getZ(i)) + 0.06);
    const m = new THREE.Mesh(geo, M.ring); m.position.set(cx, 0, cz); m.renderOrder = 2; m.frustumCulled = true;
    return m;
  }
  for (const l of lampsZ) {
    if (l.id === 'lf_lamp_beacon') continue;
    const cx = l.x + 0.5, cz = l.y + 0.5;
    const head = new THREE.Group(); head.position.set(cx + HEAD.x, 0, cz); root.add(head);
    const warm = lantern(head, M.warm, HEAD.y, 1.0);
    const dark = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.49, 0.35), M.sootGlass); dark.position.set(0, HEAD.y + 0.27, 0); head.add(dark);
    const smoke = new THREE.Group(); head.add(smoke);
    for (let i = 0; i < 4; i++) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.1 + i * 0.05, 7, 6), M.smoke); s.position.set(i * 0.05, 2.72 + i * 0.22, i * 0.03); smoke.add(s); }
    const ring = ringMesh(cx, cz, l.r);
    root.add(ring);
    const light = { pos: new THREE.Vector3(cx + HEAD.x, 2.2, cz), color: '#ffb050', k: 1.7, fire: true, lampId: l.id };
    lights.push(light);
    lamps.push({ id: l.id, hub: !!l.hub, warm, dark, smoke, ring, light, base: 1.7, k: -1 });
  }
  // the mine's fight cages: their lamps inside, warm or drunk, and a light each
  const cages = [];
  for (const d of fightCages) {
    const g = new THREE.Group(); g.position.set(d.x + 0.5, 0, d.y + 0.5); root.add(g);
    const lit = new THREE.Group(), drunk = new THREE.Group(); g.add(lit); g.add(drunk);
    for (let i = 0; i < (d.n || 5); i++) {
      const pos = [-0.5 + (i % 3) * 0.5, i < 3 ? 0.1 : 0.9, (i % 2 ? 0.2 : -0.2)];
      const a = new THREE.Group(); a.position.set(...pos); lit.add(a); lantern(a, M.warm, 0, 0.6);
      const b = new THREE.Group(); b.position.set(...pos); drunk.add(b); lantern(b, M.sootGlass, 0, 0.6);
    }
    const light = { pos: new THREE.Vector3(d.x + 0.5, 1.1, d.y + 1.4), color: '#ffa850', k: 1.8 };
    lights.push(light);
    cages.push({ x: d.x + 0.5, z: d.y + 0.5, lit, drunk, light, base: 1.8 });
  }
  // the snuff rings (a few, reused)
  const snuffs = [];
  for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), M.dark); m.rotation.x = -Math.PI / 2; m.visible = false; m.renderOrder = 3; root.add(m); snuffs.push(m); }
  group.add(root);
  group.userData.lampfall = { lamps, cages, snuffs, kit };
  return { lights };
}

let blindEl = null, blindK = 0;
function blindVeil(k) {
  if (typeof document === 'undefined') return;
  if (!blindEl && k <= 0.01) return;
  if (!blindEl) {
    blindEl = document.createElement('div');
    blindEl.id = 'lf_soot_blind';
    Object.assign(blindEl.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '5', opacity: '0', transition: 'none',
      background: 'radial-gradient(ellipse at center, rgba(10,8,6,0.35) 0%, rgba(10,8,6,0.78) 55%, rgba(4,3,2,0.95) 100%)' });
    document.body.appendChild(blindEl);
  }
  blindEl.style.opacity = String(Math.max(0, Math.min(1, k)).toFixed(3));
}

/** Every frame for the shown zone (renderer3d.js). snap.lamps[zoneId] is src/sim/lamps.js view(). */
export function tickLampfall3d(group, snap, now = 0, zoneId = null, followId = null) {
  const h = group && group.userData && group.userData.lampfall;
  // the soot thrower's blind: the followed hero's aura darkens the view (eased in and out)
  let want = 0;
  if (snap && followId != null) { const me = (snap.entities || []).find((e) => e.id === followId); if (me && (me.auras || []).some((a) => a.id === 'lf_soot_blind')) want = 1; }
  blindK += (want - blindK) * (want > blindK ? 0.3 : 0.08);
  if (blindEl || want) blindVeil(blindK * 0.85);
  if (!h) return;
  const v = snap && snap.lamps && zoneId != null ? snap.lamps[zoneId] : null;
  const L = (v && v.lamps) || {};
  for (const lp of h.lamps) {
    const k = lp.hub ? 1 : (L[lp.id] ?? 0);
    if (k === lp.k) continue;
    lp.k = k;
    const lit = k > 0.001;
    if (lp.warm) lp.warm.visible = lit;
    lp.dark.visible = !lit;
    lp.smoke.visible = !lit;
    lp.ring.visible = lit;
    lp.ring.scale.set(Math.max(0.01, k), 1, Math.max(0.01, k));
    lp.light.k = lit ? lp.base * (0.35 + 0.65 * k) : 0;
  }
  // the smoke drifts up from a dead lamp
  const t = now || 0;
  for (const lp of h.lamps) if (lp.smoke.visible) lp.smoke.children.forEach((s, i) => { s.position.y = 2.72 + ((i * 0.22 + t * 0.25) % 0.9); s.position.x = i * 0.05 + Math.sin(t + i) * 0.05; });
  // the fight cages: lit (full or freed) or drunk; matched to their foes by place
  if (h.cages.length) {
    const cs = (v && v.cages) || [];
    for (const c of h.cages) {
      const f = cs.find((q) => Math.abs(q.x / 16 - c.x) < 1.2 && Math.abs(q.y / 16 - (c.z + 0.5)) < 1.6);
      const lit = f ? f.lit : true;
      c.lit.visible = lit; c.drunk.visible = !lit; c.light.k = lit ? c.base : 0;
    }
  }
  // the snuff rings under their heroes, growing to the burst
  const sn = (v && v.snuff) || [];
  h.snuffs.forEach((m, i) => {
    const s = sn[i];
    m.visible = !!s;
    if (!s) return;
    const r = 1.0 + 2.2 * s.k;
    m.scale.set(r * 2, r * 2, 1);
    m.position.set(s.x / 16, (h.kit && h.kit.h ? h.kit.h(s.x / 16, s.y / 16) : 0) + 0.07, s.y / 16);
  });
}
