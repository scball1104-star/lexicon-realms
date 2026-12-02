// The Far Margin in 3D (cap 50, stage 4, 2026-12-01; D:/LQOnline/stage4/BRIEF_cap50_far_margin.md sections 1.1, 1.3 and 10):
// the code-built fm_ props, from boxes, cylinders, cones, line rods and canvas textures only (no new pack files), grown from
// the approved stills' mock (D:/LQOnline/stage4/stage4-mock.diff, its palette kept: everything stays under the bloom
// threshold). Loaded lazily by zone3d.js (loadZoneDress) only for a zone with marks or fm_ decor, the way lampfall3d.js
// loads; the world and the title never load it.
//
//   marginDecor(t, d)                -> { g, lights } | null   one static prop, merged by zone3d.js (null for a live id)
//   buildMargin3d(zone, group, kit)  once per zone build: the live parts kept on group.userData.margin: each survey
//                                    mark's pillar (bare stone and a pencil cross, or ink bands, a blue ring and pennant),
//                                    each mark area's paper overlay (a ruled survey grid over the ground, a faint glow at
//                                    night), and the sketched props (hills, pines, houses, a well) as pencil outlines or
//                                    finished. Returns { lights }
//   tickMargin3d(group, snap, now, zoneId, followId)  every frame for the shown zone (renderer3d.js): reads the followed
//                                    hero's `margin` (src/sim/margin_ink.js publicOf) and floods colour into each newly
//                                    inked area over 2 s (the paper fades, the outlines turn into the finished props)
//
// Static props: fm_mark (the pillar's base, cap and brass vane; the shaft is live), fm_scriptorium (the hall on its rock
// shelf, lancets, the tower and its one cold light), fm_edge (the blank sheet past the north edge), fm_far_sea (the grey
// sea past the east edge), fm_map_table (under its sailcloth awning), fm_board (Odile's board), fm_bare_post (the post
// with no sign), fm_salt_boil (Ada's boiling pan), fm_saltpan { w, h } (white crust), fm_stakes { n, dx, dz } (survey
// stakes and string), fm_wreck { ry, s } (a survey boat's ribs), fm_kite_post (a kite on its line).
// Live props: fm_sketch_hill { s, area }, fm_sketch_tree { area }, fm_sketch_house { area, ry }, fm_sketch_well { area }.
import * as THREE from '../vendor/three/three.module.min.js';
import { mergeGeometries } from '../vendor/three/addons/utils/BufferGeometryUtils.js';
import { canvasTex, seeded, woodTex } from './textures.js';

const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.9, ...o });
let MAT = null;
function sheetTex(seed, { w = 512, h = 512, grid = 32, hatch = true, torn = true, base = '#c8bfa6', line = 'rgba(50,70,130,0.62)', lineW = 2.0 } = {}) {
  return canvasTex(w, h, (g, W, H) => {
    const rr = seeded(seed);
    g.fillStyle = base; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 900; i++) { const c = 170 + Math.floor(rr.R(0, 40)); g.fillStyle = `rgba(${c},${c - 8},${c - 30},0.25)`; g.fillRect(rr.R(0, W), rr.R(0, H), rr.R(1, 4), rr.R(1, 4)); }
    // the ruled grid of an unfinished survey
    g.strokeStyle = line; g.lineWidth = lineW;
    for (let x = 0; x <= W; x += grid) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    for (let y = 0; y <= H; y += grid) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    if (hatch) {
      // pencil contours and a few half drawn marks
      g.strokeStyle = 'rgba(60,58,64,0.45)'; g.lineWidth = 1.6;
      for (let i = 0; i < 9; i++) {
        const cx = rr.R(0, W), cy = rr.R(0, H), r0 = rr.R(30, 90);
        for (let k = 0; k < 4; k++) { g.beginPath(); g.ellipse(cx, cy, r0 + k * 14, (r0 + k * 14) * rr.R(0.5, 0.8), rr.R(0, 3), 0, Math.PI * rr.R(1.1, 1.9)); g.stroke(); }
      }
      g.lineWidth = 1;
      for (let i = 0; i < 40; i++) { const x = rr.R(0, W), y = rr.R(0, H); g.beginPath(); g.moveTo(x, y); g.lineTo(x + rr.R(6, 14), y - rr.R(6, 14)); g.stroke(); }
      g.fillStyle = 'rgba(60,58,64,0.5)'; g.font = 'italic 18px serif';
      for (let i = 0; i < 6; i++) g.fillText(['?', 'unk.', '...', 'here?', '~', 'x'][i % 6], rr.R(0, W - 40), rr.R(20, H));
    }
    if (torn) {
      // feather the sheet's edge so it lies on the ground like paper, not a tile
      const gr = g.createRadialGradient(W / 2, H / 2, W * 0.36, W / 2, H / 2, W * 0.52);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,1)');
      g.globalCompositeOperation = 'destination-out'; g.fillStyle = gr; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over';
    }
  });
}
function mats() {
  if (MAT) return MAT;
  const stoneTex = (base, seed) => canvasTex(128, 128, (g, w, h) => {
    const rr = seeded(seed);
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 240; i++) { const c = Math.floor(rr.R(120, 190)); g.fillStyle = `rgba(${c},${c},${c - 4},0.3)`; g.fillRect(rr.R(0, w), rr.R(0, h), rr.R(1, 3), rr.R(1, 3)); }
  });
  const inkBand = canvasTex(64, 256, (g, w, h) => {
    g.fillStyle = '#b4b0a6'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1a2450';
    for (let y = 12; y < h; y += 26) g.fillRect(0, y, w, 6);
    g.fillStyle = 'rgba(26,36,80,0.6)'; for (let y = 30; y < h; y += 26) g.fillRect(8, y, w - 16, 2);
  });
  const ring = canvasTex(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(60,110,220,0.22)'); gr.addColorStop(0.8, 'rgba(60,110,220,0.08)');
    gr.addColorStop(0.88, 'rgba(90,150,255,0.55)'); gr.addColorStop(0.93, 'rgba(60,110,220,0.0)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  const cross = canvasTex(128, 128, (g, w, h) => {
    g.strokeStyle = 'rgba(50,50,56,0.7)'; g.lineWidth = 3; g.setLineDash([10, 6]);
    g.beginPath(); g.arc(w / 2, h / 2, w * 0.42, 0, Math.PI * 2); g.stroke();
    g.setLineDash([]); g.lineWidth = 4;
    g.beginPath(); g.moveTo(w * 0.3, h * 0.3); g.lineTo(w * 0.7, h * 0.7); g.moveTo(w * 0.7, h * 0.3); g.lineTo(w * 0.3, h * 0.7); g.stroke();
  });
  const crust = canvasTex(256, 256, (g, w, h) => {
    const rr = seeded(7711);
    g.fillStyle = '#cfcdc6'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(140,140,135,0.7)'; g.lineWidth = 1.5;
    for (let i = 0; i < 70; i++) { let x = rr.R(0, w), y = rr.R(0, h); g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 4; k++) { x += rr.R(-30, 30); y += rr.R(-30, 30); g.lineTo(x, y); } g.stroke(); }
    const gr = g.createRadialGradient(w / 2, h / 2, w * 0.3, w / 2, h / 2, w * 0.5); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,1)');
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  const board = canvasTex(128, 96, (g, w, h) => {
    g.fillStyle = '#4a4036'; g.fillRect(0, 0, w, h);
    const rr = seeded(6205);
    for (let i = 0; i < 5; i++) { g.fillStyle = `rgba(${226 + i * 4},${222 + i * 4},${206 + i * 4},1)`; const x = 8 + i * 23 + rr.R(-2, 2), y = 10 + (i % 2) * 34 + rr.R(-2, 3); g.fillRect(x, y, 19, 26); g.fillStyle = 'rgba(26,36,80,0.7)'; for (let k = 0; k < 4; k++) g.fillRect(x + 3, y + 5 + k * 5, 13, 1); }
  });
  // the paper over drafted ground: a pale sheet with the ruled survey grid, tiled in world space (no torn edge)
  const paper = sheetTex(6100, { w: 512, h: 512, grid: 128, hatch: true, torn: false, base: '#d6cfb6', line: 'rgba(36,56,132,0.85)', lineW: 4 });
  paper.wrapS = paper.wrapT = THREE.RepeatWrapping;
  MAT = {
    stone: std({ color: '#ffffff', map: stoneTex('#a29e94', 5101), flatShading: true, name: 'fm_stone' }),
    stoneDark: std({ color: '#ffffff', map: stoneTex('#7a7a7e', 5102), flatShading: true, name: 'fm_stone_dark' }),
    inked: std({ color: '#ffffff', map: inkBand, name: 'fm_inked' }),
    brass: std({ color: '#b08a48', roughness: 0.4, metalness: 0.75, name: 'fm_brass' }),
    iron: std({ color: '#2a2a30', roughness: 0.5, metalness: 0.7, name: 'fm_iron' }),
    ring: new THREE.MeshBasicMaterial({ map: ring, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, name: 'fm_ring' }),
    cross: new THREE.MeshBasicMaterial({ map: cross, transparent: true, depthWrite: false, name: 'fm_cross' }),
    crust: std({ map: crust, transparent: true, depthWrite: false, roughness: 0.5, name: 'fm_crust' }),
    wash: std({ color: '#e8e0c8', roughness: 1, transparent: true, opacity: 0.5, depthWrite: false, name: 'fm_wash' }),
    pencil: new THREE.MeshBasicMaterial({ color: '#34343c', name: 'fm_pencil' }),
    ink: std({ color: '#141a34', roughness: 0.2, metalness: 0.2, name: 'fm_ink' }),
    inkGlow: new THREE.MeshStandardMaterial({ color: '#9ac0ff', emissive: '#3a70ff', emissiveIntensity: 1.6, roughness: 0.3, name: 'fm_ink_glow' }),
    wood: std({ color: '#ffffff', map: woodTex('#8a7a66'), name: 'fm_drift' }),
    darkWood: std({ color: '#ffffff', map: woodTex('#3a2a20'), name: 'fm_dark_wood' }),
    slate: std({ color: '#3c4048', roughness: 0.8, flatShading: true, name: 'fm_slate' }),
    whitewash: std({ color: '#d8d6d0', roughness: 0.95, flatShading: true, name: 'fm_whitewash' }),
    lancet: new THREE.MeshStandardMaterial({ color: '#c8ccd8', emissive: '#a8b0c8', emissiveIntensity: 0.45, roughness: 0.6, name: 'fm_lancet' }),
    lancetDim: new THREE.MeshStandardMaterial({ color: '#c8d0e0', emissive: '#8a9ab8', emissiveIntensity: 0.55, roughness: 0.6, name: 'fm_lancet_dim' }),
    cold: new THREE.MeshStandardMaterial({ color: '#dfe8ff', emissive: '#9ab8ff', emissiveIntensity: 2.2, roughness: 0.3, name: 'fm_cold' }),
    warm: new THREE.MeshStandardMaterial({ color: '#ffe2b0', emissive: '#ffa040', emissiveIntensity: 1.4, roughness: 0.3, name: 'fm_warm' }),
    door: new THREE.MeshBasicMaterial({ color: '#0a0a10', name: 'fm_door' }),
    canvas: std({ color: '#d8ccb0', roughness: 1, side: THREE.DoubleSide, name: 'fm_canvas' }),
    board: std({ color: '#ffffff', map: board, name: 'fm_board' }),
    sea: std({ color: '#5e6a74', roughness: 0.35, metalness: 0.1, name: 'fm_far_sea' }),
    hill: std({ color: '#6a7458', roughness: 1, flatShading: true, name: 'fm_hill' }),
    rock: std({ color: '#8a8880', roughness: 1, flatShading: true, name: 'fm_rock' }),
    pine: std({ color: '#3e5a3a', roughness: 0.95, flatShading: true, name: 'fm_pine' }),
    bark: std({ color: '#4a3a2c', roughness: 1, name: 'fm_bark' }),
    paper: std({ color: '#ffffff', map: paper, transparent: true, opacity: 0.8, depthWrite: false, roughness: 1, emissive: '#2c2a26', emissiveIntensity: 0.6, name: 'fm_paper', polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  };
  return MAT;
}
const mesh = (g, geo, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
const box = (g, mat, w, h, d, x, y, z, ry = 0) => mesh(g, new THREE.BoxGeometry(w, h, d), mat, x, y, z, ry);
const cyl = (g, mat, r0, r1, h, x, y, z, seg = 10) => mesh(g, new THREE.CylinderGeometry(r0, r1, h, seg), mat, x, y, z);
const flat = (g, mat, w, h, x, y, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.receiveShadow = true; g.add(m); return m; };

// ---------------------------------------------------------------- static props (merged by zone3d.js)
/** The mark's base, cap and brass vane (the shaft between is live: bare or inked). */
function markStatic(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  box(g, M.stoneDark, 1.1, 0.3, 1.1, 0, 0.15, 0);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.4, 4), M.stoneDark); cap.position.y = 3.0; cap.rotation.y = Math.PI / 4 + 0.1; cap.castShadow = true; g.add(cap);
  cyl(g, M.brass, 0.03, 0.03, 0.7, 0, 3.5, 0, 6);
  box(g, M.brass, 0.7, 0.05, 0.05, 0, 3.75, 0, 0.6);
  for (const s of [-1, 1]) box(g, M.brass, 0.05, 0.18, 0.12, s * 0.33 * Math.cos(0.6), 3.82, -s * 0.33 * Math.sin(0.6), 0.6);
  return g;
}
function saltpan(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  const w = d.w || 6, h = d.h || 4;
  const m = flat(g, M.crust, w, h, w / 2 - 0.5, 0.045, h / 2 - 0.5); m.castShadow = false;
  return g;
}
function stakes(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  const n = d.n || 5, dx = d.dx == null ? 2.2 : d.dx, dz = d.dz == null ? 0 : d.dz;
  for (let i = 0; i < n; i++) { box(g, M.wood, 0.08, 1.0, 0.08, i * dx, 0.5, i * dz); box(g, M.ink, 0.1, 0.12, 0.1, i * dx, 0.95, i * dz); }
  const len = Math.hypot(dx, dz) * (n - 1);
  const s = box(g, M.ink, len, 0.015, 0.015, (dx * (n - 1)) / 2, 0.82, (dz * (n - 1)) / 2, -Math.atan2(dz, dx));
  s.castShadow = false;
  return g;
}
function scriptorium(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  // the headland: a low rock shelf under the hall
  for (const [px, pz, r, sy] of [[-9, 1, 5, 0.5], [9, 2, 5, 0.6], [0, 4, 7, 0.45], [-4, -3, 5, 0.5], [6, -4, 5, 0.5]]) { const m = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), M.stoneDark); m.position.set(px, r * sy * 0.3, pz); m.scale.set(1.4, sy, 1.1); m.castShadow = true; m.receiveShadow = true; g.add(m); }
  // the nave: long, tall, a steep slate roof (a square prism turned on its edge: a gable at each end)
  box(g, M.stone, 8, 11, 20, 0, 5.5 + 1.4, 0);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(5.66, 5.66, 19.9), M.slate); roof.rotation.z = Math.PI / 4; roof.position.set(0, 12.4, 0); roof.castShadow = true; g.add(roof);
  // lancet windows down both sides, three tall lancets and a small round window on the south gable
  for (let i = 0; i < 6; i++) { const w = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 4.2), M.lancet); w.position.set(4.02, 6.2, -7.5 + i * 3); w.rotation.y = Math.PI / 2; g.add(w); const w2 = w.clone(); w2.position.x = -4.02; w2.rotation.y = -Math.PI / 2; g.add(w2); }
  for (const sx of [-2.2, 0, 2.2]) { const w = new THREE.Mesh(new THREE.PlaneGeometry(0.8, sx ? 3.6 : 4.6), M.lancetDim); w.position.set(sx, sx ? 7.6 : 8.1, 10.02); g.add(w); }
  const rose = new THREE.Mesh(new THREE.CircleGeometry(0.9, 16), M.lancetDim); rose.position.set(0, 13.0, 10.45); g.add(rose);
  const door = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 3.4), M.door); door.position.set(0, 3.1, 10.02); g.add(door);
  box(g, M.stoneDark, 3.0, 0.4, 0.6, 0, 4.95, 10.1);
  for (const sx of [-1.4, 1.4]) box(g, M.stoneDark, 0.5, 3.6, 0.5, sx, 3.2, 10.2);
  // the tower: square, then a spire, one cold light at the top window (the hand still writing)
  box(g, M.stone, 5, 22, 5, 3, 11 + 1.4, -9);
  const sp = new THREE.Mesh(new THREE.ConeGeometry(4.0, 8, 4), M.slate); sp.rotation.y = Math.PI / 4; sp.position.set(3, 23.4 + 4, -9); sp.castShadow = true; g.add(sp);
  const top = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 2.2), M.cold); top.position.set(3, 20, -6.48); g.add(top);
  // buttresses
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) box(g, M.stoneDark, 1.0, 7, 1.4, s * 4.5, 3.5 + 1.4, -7 + i * 4.5);
  return { g, lights: [{ pos: new THREE.Vector3(x + 3, 20, z - 5.5), color: '#9ab8ff', k: 2.4 }, { pos: new THREE.Vector3(x, 4.5, z + 11.5), color: '#ffc880', k: 1.0 }] };
}
function edge(x, z) {
  // the drawn world simply stops: a vast blank sheet running north to the white, ruled faintly, its near edge torn
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  const tex = sheetTex(6200, { w: 1024, h: 1024, grid: 24, hatch: false, torn: false });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(6, 6);
  const mat = std({ map: tex, roughness: 1, color: '#ffffff', name: 'fm_edge' });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(420, 260), mat); m.rotation.x = -Math.PI / 2; m.position.set(0, -0.015, -130.5); m.receiveShadow = false; g.add(m);   // just over the zone's apron (-0.03), so the map reads as stopping at the north edge
  // a torn lip: a row of pale paper flakes curling up at the seam
  const rr = seeded(6300);
  for (let i = 0; i < 70; i++) { const f = new THREE.Mesh(new THREE.PlaneGeometry(rr.R(1.5, 4), rr.R(0.6, 1.6)), M.canvas); f.position.set(-140 + i * 4 + rr.R(-1, 1), rr.R(0.0, 0.5), rr.R(-3, 0)); f.rotation.set(-rr.R(0.3, 1.1), rr.R(-0.4, 0.4), rr.R(-0.2, 0.2)); g.add(f); }
  return g;
}
function farSea(x, z) {
  // the grey sea runs on past the east edge to the sky
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(320, 420), M.sea); m.rotation.x = -Math.PI / 2; m.position.set(161, -0.25, 0); m.receiveShadow = false; g.add(m);
  return g;
}
function mapTable(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  box(g, M.wood, 3.6, 0.12, 2.2, 0, 0.95, 0);
  for (const [sx, sz] of [[-1.6, -0.9], [1.6, -0.9], [-1.6, 0.9], [1.6, 0.9]]) box(g, M.wood, 0.12, 0.95, 0.12, sx, 0.47, sz);
  const chart = std({ map: sheetTex(6400, { w: 256, h: 256, grid: 16 }), transparent: true, roughness: 1, name: 'fm_chart' });
  flat(g, chart, 3.2, 2.0, 0, 1.02, 0);
  // the inked half of the chart: a blue-black coast drawn over the pencil
  const coast = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.6), std({ color: '#2a3a6a', roughness: 0.6, transparent: true, opacity: 0.55, name: 'fm_chart_ink' })); coast.rotation.x = -Math.PI / 2; coast.position.set(-0.8, 1.025, 0); g.add(coast);
  cyl(g, M.ink, 0.06, 0.07, 0.12, 1.2, 1.07, 0.5, 8); box(g, M.brass, 0.5, 0.03, 0.06, 0.6, 1.04, -0.6, 0.3);
  // the awning: sailcloth on four poles
  for (const [sx, sz] of [[-2.2, -1.6], [2.2, -1.6], [-2.2, 1.6], [2.2, 1.6]]) cyl(g, M.wood, 0.06, 0.07, 2.9, sx, 1.45, sz, 6);
  const aw = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 3.6), M.canvas); aw.rotation.x = -Math.PI / 2 + 0.12; aw.position.y = 2.95; aw.castShadow = true; g.add(aw);
  return { g, lights: [{ pos: new THREE.Vector3(x, 2.2, z), color: '#ffd8a0', k: 0.6 }] };
}
function boardProp(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  for (const sx of [-0.75, 0.75]) box(g, M.darkWood, 0.14, 2.2, 0.14, sx, 1.1, 0);
  const b = box(g, M.board, 1.7, 1.2, 0.08, 0, 1.55, 0.02);
  b.material = M.board;
  box(g, M.slate, 1.9, 0.12, 0.4, 0, 2.25, 0);
  return g;
}
function barePost(x, z) {
  // a good post, planed and set deep, with an empty bracket arm and two nail holes where a sign should hang
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  box(g, M.wood, 0.22, 2.6, 0.22, 0, 1.3, 0);
  box(g, M.wood, 1.1, 0.12, 0.12, 0.5, 2.35, 0);
  for (const sx of [0.25, 0.85]) cyl(g, M.iron, 0.025, 0.025, 0.12, sx, 2.25, 0, 5);
  return g;
}
function saltBoil(x, z, d) {
  // Ada's boiling pan: a shallow iron pan on a low stone hearth, the white salt crusting at its rim
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  const w = d.w || 3, h = d.h || 2;
  box(g, M.stoneDark, w, 0.4, h, w / 2 - 0.5, 0.2, h / 2 - 0.5);
  box(g, M.iron, w - 0.3, 0.12, h - 0.3, w / 2 - 0.5, 0.46, h / 2 - 0.5);
  const salt = flat(g, M.crust, w - 0.5, h - 0.5, w / 2 - 0.5, 0.53, h / 2 - 0.5); salt.castShadow = false;
  return { g, lights: [{ pos: new THREE.Vector3(x + w / 2 - 0.5, 0.4, z + h / 2 - 0.5), color: '#ff9a50', k: 0.5, fire: true }] };
}
function wreck(x, z, d) {
  // a survey boat on its side in the shingle: a keel, ribs standing up like a cage, a few strakes left
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = d.ry || 0;
  const s = d.s || 1; g.scale.setScalar(s);
  box(g, M.wood, 4.6, 0.25, 0.3, 0, 0.12, 0);
  for (let i = 0; i < 7; i++) {
    const px = -2 + i * 0.66, hgt = 0.9 + Math.sin((i / 6) * Math.PI) * 0.7;
    for (const sz of [-1, 1]) { const r = box(g, M.wood, 0.12, hgt, 0.1, px, hgt / 2, sz * (0.5 + Math.sin((i / 6) * Math.PI) * 0.4)); r.rotation.x = sz * 0.35; }
  }
  for (const [y, sz] of [[0.4, -0.7], [0.75, -0.85], [0.4, 0.75]]) { const p = box(g, M.wood, 3.4, 0.12, 0.06, -0.2, y, sz); p.rotation.y = 0.05; }
  return g;
}
function kitePost(x, z) {
  // a kite post: a tall pole, a reel, a diamond kite on a line in the sea wind
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  cyl(g, M.wood, 0.08, 0.1, 4.2, 0, 2.1, 0, 6);
  cyl(g, M.iron, 0.18, 0.18, 0.3, 0, 1.2, 0.18, 8);
  const kite = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), M.canvas); kite.rotation.set(0.4, 0.3, Math.PI / 4); kite.position.set(-2.2, 6.4, 1.6); g.add(kite);
  const line = box(g, M.iron, 0.02, 0.02, 3.6, -1.1, 5.3, 0.8); line.lookAt(new THREE.Vector3(-2.2, 6.4, 1.6)); line.castShadow = false;
  return g;
}

/** A Far Margin static prop for decor id t (d is the decor entry); null for an id it does not know or a live one. */
export function marginDecor(t, d) {
  const x = d.x + 0.5, z = d.y + 0.5;
  const wrap = (r) => (r && r.g ? r : { g: r });
  switch (t) {
    case 'fm_mark': return wrap(markStatic(x, z));
    case 'fm_saltpan': return wrap(saltpan(d.x, d.y, d));
    case 'fm_stakes': return wrap(stakes(x, z, d));
    case 'fm_scriptorium': return scriptorium(x, z);
    case 'fm_edge': return wrap(edge(x, z));
    case 'fm_far_sea': return wrap(farSea(x, z));
    case 'fm_map_table': return mapTable(x, z);
    case 'fm_board': return wrap(boardProp(x, z));
    case 'fm_bare_post': return wrap(barePost(x, z));
    case 'fm_salt_boil': return saltBoil(d.x, d.y, d);
    case 'fm_wreck': return wrap(wreck(x, z, d));
    case 'fm_kite_post': return wrap(kitePost(x, z));
    default: return null;     // fm_sketch_*: live (buildMargin3d)
  }
}

// ---------------------------------------------------------------- live parts
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const Z_AXIS = V3(0, 0, 1);
/** Pencil rods along every hard edge of geo, moved by m4, pushed into out (one merged mesh per area later). */
function pencilRods(out, geo, m4, w = 0.035) {
  const e = new THREE.EdgesGeometry(geo, 1).attributes.position, a = V3(0, 0, 0), b = V3(0, 0, 0);
  const q = new THREE.Quaternion(), mm = new THREE.Matrix4(), s = V3(1, 1, 1);
  for (let i = 0; i < e.count; i += 2) {
    a.fromBufferAttribute(e, i).applyMatrix4(m4); b.fromBufferAttribute(e, i + 1).applyMatrix4(m4);
    const len = a.distanceTo(b); if (len < 1e-3) continue;
    q.setFromUnitVectors(Z_AXIS, b.clone().sub(a).normalize());
    const rod = new THREE.BoxGeometry(w, w, len);
    rod.applyMatrix4(mm.compose(a.clone().add(b).multiplyScalar(0.5), q, s));
    out.push(rod);
  }
}
const placed = (geo, x, y, z, ry = 0, sc = 1) => geo.applyMatrix4(new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), ry), V3(sc, sc, sc)));
const mtx = (x, y, z, ry = 0) => new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), ry), V3(1, 1, 1));
const flatGeo = (geos) => {
  const list = geos.filter(Boolean).map((g) => { const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k); if (!n.attributes.uv) n.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2)); return n; });
  return list.length ? mergeGeometries(list, false) : null;
};

/** The live parts: marks, the paper over each drafted area, the sketched props. Returns { lights } or null. */
export function buildMargin3d(zone, group, kit = null) {
  const marks = (zone && zone.marks) || [];
  if (!marks.length) return null;
  const M = mats();
  const root = new THREE.Group(); root.name = 'margin_live';
  const hAt = (x, z) => (kit && kit.h ? kit.h(x, z) : 0);
  const lights = [];
  const areaById = new Map((zone.areas || []).map((a) => [a.id, a]));
  const areas = new Map();          // area id -> { paper, outline, finished, k, want, t0 }
  const W = zone.w, H = zone.h, coll = zone.collision || [];
  // ---- the paper over each mark's area: one quad per cell (not over the sea), lifted to the visible ground
  for (const m of marks) {
    const a = areaById.get(m.area);
    if (!a || areas.has(a.id)) continue;
    const pos = [], uv = [];
    for (let y = a.y; y < Math.min(H, a.y + a.h); y++) for (let x = a.x; x < Math.min(W, a.x + a.w); x++) {
      if (!coll[y] || coll[y][x] === '~') continue;
      const c = [[x, y], [x + 1, y + 1], [x + 1, y], [x, y], [x, y + 1], [x + 1, y + 1]];   // wound to face up (y up, z south)
      for (const [cx, cz] of c) { pos.push(cx, hAt(cx, cz) + 0.07, cz); uv.push(cx / 8, -cz / 8); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    const mat = M.paper.clone(); mat.name = `fm_paper_${a.id}`;
    const paper = new THREE.Mesh(geo, mat); paper.name = `fm_paper:${a.id}`; paper.renderOrder = 1; paper.receiveShadow = true;
    root.add(paper);
    areas.set(a.id, { id: a.id, paper, base: mat.opacity, outline: null, finished: null, k: 0, want: 0 });
  }
  // ---- the sketched props, per area: pencil outlines (one rods mesh, one wash mesh) and the finished props (merged by
  // material): hills, pines, houses, the well
  const per = new Map();
  const bucket = (id) => { if (!per.has(id)) per.set(id, { rods: [], wash: [], hill: [], rock: [], pine: [], bark: [], wall: [], roof: [], door: [] }); return per.get(id); };
  for (const d of zone.decor || []) {
    if (!/^fm_sketch_/.test(d.t) || !d.area) continue;
    const B = bucket(d.area), x = d.x + 0.5, z = d.y + 0.5, y0 = hAt(x, z);
    if (d.t === 'fm_sketch_hill') {
      const s = d.s || 1;
      const cone = new THREE.ConeGeometry(1.8 * s, 2.4 * s, 7, 1);
      pencilRods(B.rods, cone, mtx(x, y0 + 1.2 * s, z, (d.x * 13) % 6));
      B.wash.push(placed(cone.clone(), x, y0 + 1.2 * s, z, (d.x * 13) % 6));
      B.hill.push(placed(new THREE.ConeGeometry(1.8 * s, 2.4 * s, 7, 1), x, y0 + 1.2 * s, z, (d.x * 13) % 6));
      B.rock.push(placed(new THREE.DodecahedronGeometry(0.6 * s, 0), x + 0.7 * s, y0 + 0.3 * s, z - 0.5 * s, d.y));
    } else if (d.t === 'fm_sketch_tree') {
      const s = 0.8 + ((d.x * 7 + d.y * 13) % 5) * 0.1;
      const c1 = new THREE.ConeGeometry(0.9 * s, 2.6 * s, 5, 1), c2 = new THREE.ConeGeometry(0.7 * s, 1.8 * s, 5, 1), tr = new THREE.CylinderGeometry(0.08, 0.1, 0.8 * s, 4, 1);
      pencilRods(B.rods, c1, mtx(x, y0 + 1.9 * s, z)); pencilRods(B.rods, c2, mtx(x, y0 + 2.9 * s, z, 0.4)); pencilRods(B.rods, tr, mtx(x, y0 + 0.4 * s, z));
      B.pine.push(placed(c1.clone(), x, y0 + 1.9 * s, z), placed(c2.clone(), x, y0 + 2.9 * s, z, 0.4));
      B.bark.push(placed(new THREE.CylinderGeometry(0.1, 0.14, 0.8 * s, 6, 1), x, y0 + 0.4 * s, z));
    } else if (d.t === 'fm_sketch_house') {
      // a 3 x 3 cottage: whitewashed walls, a steep slate roof (a prism), a dark door
      const ry = d.ry ? Math.PI / 2 : 0;
      const walls = new THREE.BoxGeometry(2.8, 2.2, 2.6), roof = new THREE.CylinderGeometry(1.75, 1.75, 2.9, 3, 1);
      const roofM = new THREE.Matrix4().compose(V3(x, y0 + 2.2 + 0.85, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, Math.PI / 2)), V3(1, 0.62, 1));
      pencilRods(B.rods, walls, mtx(x, y0 + 1.1, z, ry)); pencilRods(B.rods, roof, roofM);
      B.wall.push(placed(walls.clone(), x, y0 + 1.1, z, ry));
      B.roof.push(roof.clone().applyMatrix4(roofM));
      const door = new THREE.PlaneGeometry(0.7, 1.3); placed(door, 0, 0, 0);
      B.door.push(door.applyMatrix4(new THREE.Matrix4().compose(V3(x + (ry ? 1.42 : 0), y0 + 0.65, z + (ry ? 0 : 1.31)), new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), ry ? Math.PI / 2 : 0), V3(1, 1, 1))));
    } else if (d.t === 'fm_sketch_well') {
      const ring = new THREE.CylinderGeometry(0.7, 0.75, 0.8, 10, 1, true), post = new THREE.BoxGeometry(0.1, 1.6, 0.1), beam = new THREE.BoxGeometry(1.6, 0.1, 0.1);
      pencilRods(B.rods, new THREE.CylinderGeometry(0.7, 0.75, 0.8, 10, 1), mtx(x, y0 + 0.4, z));
      for (const sx of [-0.7, 0.7]) { pencilRods(B.rods, post, mtx(x + sx, y0 + 0.8, z)); B.bark.push(placed(post.clone(), x + sx, y0 + 0.8, z)); }
      pencilRods(B.rods, beam, mtx(x, y0 + 1.6, z)); B.bark.push(placed(beam.clone(), x, y0 + 1.6, z));
      B.rock.push(placed(ring.clone(), x, y0 + 0.4, z));
    }
  }
  for (const [id, B] of per) {
    const A = areas.get(id);
    if (!A) continue;
    const outline = new THREE.Group(), finished = new THREE.Group();
    outline.name = `fm_outline:${id}`; finished.name = `fm_finished:${id}`;
    const add = (grp, geos, mat, cast = true) => { const g = flatGeo(geos); if (!g) return; g.computeVertexNormals(); const m = new THREE.Mesh(g, mat); m.castShadow = cast; m.receiveShadow = true; grp.add(m); };
    add(outline, B.rods, M.pencil, false); add(outline, B.wash, M.wash, false);
    add(finished, B.hill, M.hill); add(finished, B.rock, M.rock); add(finished, B.pine, M.pine); add(finished, B.bark, M.bark);
    add(finished, B.wall, M.whitewash); add(finished, B.roof, M.slate); add(finished, B.door, M.door, false);
    finished.visible = false;
    root.add(outline); root.add(finished);
    A.outline = outline; A.finished = finished;
  }
  // ---- each mark's shaft: bare stone and a pencil cross, or ink bands, a blue ring, the glow on the vane and a pennant
  const markParts = [];
  for (const m of marks) {
    const x = m.x + 0.5, z = m.y + 0.5, y0 = hAt(x, z);
    const bare = new THREE.Group(), inked = new THREE.Group();
    bare.position.set(x, y0, z); inked.position.set(x, y0, z);
    box(bare, M.stone, 0.55, 2.5, 0.55, 0, 1.55, 0, 0.1);
    flat(bare, M.cross, 3.4, 3.4, 0, 0.06, 0).castShadow = false;
    box(inked, M.inked, 0.55, 2.5, 0.55, 0, 1.55, 0, 0.1);
    flat(inked, M.ring, 8, 8, 0, 0.08, 0).castShadow = false;
    const gl = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), M.inkGlow); gl.position.y = 3.6; inked.add(gl);
    cyl(inked, M.iron, 0.025, 0.025, 1.6, 0.75, 0.8, 0.0, 5);
    const pen = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.3), M.ink); pen.position.set(1.05, 1.45, 0); inked.add(pen);
    inked.visible = false;
    root.add(bare); root.add(inked);
    const light = { pos: V3(x, y0 + 3.4, z), color: '#6a9cff', k: 0, markId: m.id };
    lights.push(light);
    markParts.push({ id: m.id, area: m.area, bare, inked, light, on: false });
  }
  group.add(root);
  group.userData.margin = { areas, marks: markParts, inked: null, t: 0 };
  return { lights };
}

/** Every frame for the shown zone (renderer3d.js): the followed hero's own map. */
export function tickMargin3d(group, snap, now = 0, zoneId = null, followId = null) {
  const h = group && group.userData && group.userData.margin;
  if (!h) return;
  const me = snap && followId != null ? (snap.entities || []).find((e) => e.id === followId) : null;
  const list = (me && me.zone === zoneId && me.margin) || (me ? me.margin || [] : []);
  const key = list.join(',');
  const t = now || 0;
  const first = h.inked == null;
  if (key !== h.inked) {
    h.inked = key;
    const set = new Set(list);
    for (const mp of h.marks) {
      const on = set.has(mp.id);
      mp.on = on;
      mp.bare.visible = !on; mp.inked.visible = on; mp.light.k = on ? 1.1 : 0;
      const A = h.areas.get(mp.area);
      if (A) { A.want = on ? 1 : 0; if (first) A.k = A.want; A.t0 = t; }
    }
  }
  // the colour floods in over 2 s: the paper fades out, the outlines turn into the finished props half way
  const dt = Math.max(0, Math.min(0.1, t - (h.t || t)));
  h.t = t;
  for (const A of h.areas.values()) {
    if (A.k !== A.want) A.k = A.want > A.k ? Math.min(A.want, A.k + dt / 2) : Math.max(A.want, A.k - dt / 2);
    const k = A.k;
    A.paper.visible = k < 0.999;
    A.paper.material.opacity = A.base * (1 - k);
    if (A.outline) A.outline.visible = k < 0.5;
    if (A.finished) A.finished.visible = k >= 0.5;
  }
}
