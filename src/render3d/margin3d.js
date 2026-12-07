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
  // fmhamlet (lookscore50 #1, #14): blue-grey slate in rows (one 1 m tile, four courses of staggered slates, a shadow
  // under each course) and a mottled whitewash. UVs are baked in metres where these are used.
  const slateTex = canvasTex(256, 256, (g, w, h) => {
    const rr = seeded(6501);
    g.fillStyle = '#4c586c'; g.fillRect(0, 0, w, h);
    const rows = 4, rh = h / rows;
    for (let r = 0; r < rows; r++) {
      let x = (r % 2) * -24;
      while (x < w) {
        const sw = rr.R(38, 58), c = rr.R(-10, 10);
        g.fillStyle = `rgb(${Math.round(86 + c)},${Math.round(99 + c)},${Math.round(124 + c * 1.1)})`;
        g.fillRect(x + 1.5, r * rh + 1, sw - 3, rh - 6);
        g.fillStyle = 'rgba(200,214,236,0.14)'; g.fillRect(x + 1.5, r * rh + 1, sw - 3, 3);   // the lit top edge
        x += sw;
      }
      g.fillStyle = 'rgba(20,24,34,0.55)'; g.fillRect(0, (r + 1) * rh - 6, w, 5);            // the course's shadow line
    }
    for (let i = 0; i < 500; i++) { const c = Math.floor(rr.R(60, 140)); g.fillStyle = `rgba(${c},${c + 8},${c + 22},0.18)`; g.fillRect(rr.R(0, w), rr.R(0, h), rr.R(1, 3), rr.R(1, 3)); }
  }, { repeat: [1, 1] });
  const plaster = canvasTex(256, 256, (g, w, h) => {
    const rr = seeded(6502);
    g.fillStyle = '#dedad0'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) { const c = Math.floor(rr.R(196, 232)); g.fillStyle = `rgba(${c},${c - 3},${c - 12},0.35)`; g.beginPath(); g.ellipse(rr.R(0, w), rr.R(0, h), rr.R(8, 30), rr.R(6, 20), rr.R(0, 3), 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = 'rgba(120,112,98,0.25)'; g.lineWidth = 1;
    for (let i = 0; i < 6; i++) { let x = rr.R(0, w), y = rr.R(0, h); g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 3; k++) { x += rr.R(-12, 12); y += rr.R(4, 14); g.lineTo(x, y); } g.stroke(); }
  }, { repeat: [1, 1] });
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
    slate: std({ color: '#ffffff', map: slateTex, roughness: 0.75, flatShading: true, name: 'fm_slate' }),
    whitewash: std({ color: '#ffffff', map: plaster, roughness: 0.95, flatShading: true, name: 'fm_whitewash' }),
    glass: new THREE.MeshStandardMaterial({ color: '#e6d6b0', emissive: '#c08a48', emissiveIntensity: 0.5, roughness: 0.3, name: 'fm_glass' }),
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
/** UVs in metres from the vertex positions (geometry's own frame), so a tiled texture keeps its scale on any size: rows
 *  of the texture run along axis `along` ('x' or 'z'); a face whose normal is along that axis gets the other horizontal
 *  axis by height. Returns geo. */
function metreUV(geo, along = 'x', k = 1) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  const A = along === 'x' ? 0 : 2, O = 2 - A;
  for (let i = 0; i < p.count; i++) {
    const c = [p.getX(i), p.getY(i), p.getZ(i)], nn = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
    const ax = nn[0] >= nn[1] && nn[0] >= nn[2] ? 0 : nn[1] >= nn[2] ? 1 : 2;   // the face's normal axis
    let u, v;
    if (ax === A) { u = c[O]; v = c[1]; } else { u = c[A]; v = ax === 1 ? c[O] : c[1]; }
    uv.setXY(i, u * k, -v * k);
  }
  uv.needsUpdate = true;
  return geo;
}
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
  const roof = new THREE.Mesh(metreUV(new THREE.BoxGeometry(5.66, 5.66, 19.9), 'z', 0.7), M.slate); roof.rotation.z = Math.PI / 4; roof.position.set(0, 12.4, 0); roof.castShadow = true; g.add(roof);
  // lancet windows down both sides, three tall lancets and a small round window on the south gable
  for (let i = 0; i < 6; i++) { const w = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 4.2), M.lancet); w.position.set(4.02, 6.2, -7.5 + i * 3); w.rotation.y = Math.PI / 2; g.add(w); const w2 = w.clone(); w2.position.x = -4.02; w2.rotation.y = -Math.PI / 2; g.add(w2); }
  for (const sx of [-2.2, 0, 2.2]) { const w = new THREE.Mesh(new THREE.PlaneGeometry(0.8, sx ? 3.6 : 4.6), M.lancetDim); w.position.set(sx, sx ? 7.6 : 8.1, 10.02); g.add(w); }
  const rose = new THREE.Mesh(new THREE.CircleGeometry(0.9, 16), M.lancetDim); rose.position.set(0, 13.0, 10.45); g.add(rose);
  const door = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 3.4), M.door); door.position.set(0, 3.1, 10.02); g.add(door);
  box(g, M.stoneDark, 3.0, 0.4, 0.6, 0, 4.95, 10.1);
  for (const sx of [-1.4, 1.4]) box(g, M.stoneDark, 0.5, 3.6, 0.5, sx, 3.2, 10.2);
  // the tower: square, then a spire, one cold light at the top window (the hand still writing)
  box(g, M.stone, 5, 22, 5, 3, 11 + 1.4, -9);
  const spGeo = new THREE.ConeGeometry(4.0, 8, 4); { const uv = spGeo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 14, uv.getY(i) * 6); }
  const sp = new THREE.Mesh(spGeo, M.slate); sp.rotation.y = Math.PI / 4; sp.position.set(3, 23.4 + 4, -9); sp.castShadow = true; g.add(sp);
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

/** A pine tier: a cone whose skirt is ragged (every other rim point pulled in and up), so it reads as boughs, not a cone. */
function skirtCone(r, h, seg = 10) {
  const g = new THREE.ConeGeometry(r, h, seg, 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const px = p.getX(i), pz = p.getZ(i);
    if (p.getY(i) > -h / 2 + 1e-4 || Math.hypot(px, pz) < 1e-4) continue;
    const k = Math.round(Math.atan2(pz, px) / (Math.PI * 2 / seg));
    if (k % 2) { p.setXYZ(i, px * 0.7, -h / 2 + h * 0.14, pz * 0.7); }
  }
  return g;
}
/** The roof's outline for the drafted house: a gable prism (w along x, half depth hz, rise) standing on y = 0. */
function gablePrism(w, hz, rise) {
  const s = new THREE.Shape([new THREE.Vector2(-hz, 0), new THREE.Vector2(hz, 0), new THREE.Vector2(0, rise)]);
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false });
  g.rotateY(Math.PI / 2); g.translate(-w / 2, 0, 0);
  return g;
}
/** One inked cottage into bucket B, in the frame m4 (front, the door's side, is +z; the ridge runs along x). */
function cottage(B, m4, variant = 0) {
  const W = 2.8, D = 2.6, hx = W / 2, hz = D / 2, WALL = 2.2, RISE = 1.35, EAVE = 0.3, T = 0.1;
  const L = (geo, lx, ly, lz, ry = 0, rx = 0) => geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(m4, new THREE.Matrix4().compose(V3(lx, ly, lz), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0, 'YXZ')), V3(1, 1, 1))));
  const bx = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  // walls and the stone base course round their foot
  B.wall.push(L(metreUV(bx(W, WALL, D), 'x', 0.5), 0, WALL / 2, 0));
  B.rock.push(L(metreUV(bx(W + 0.14, 0.42, D + 0.14), 'x', 0.6), 0, 0.21, 0));
  // gable ends: whitewash triangles up to the slates
  const a = Math.atan2(RISE, hz), lift = T / Math.cos(a), ridgeY = WALL + RISE + lift;
  for (const sx of [-1, 1]) {
    const tri = new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-hz, 0), new THREE.Vector2(hz, 0), new THREE.Vector2(0, RISE + lift)]));
    const uv = tri.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.5, -uv.getY(i) * 0.5);
    B.wall.push(L(tri, sx * hx, WALL, 0, sx * Math.PI / 2));
  }
  // the slate roof: two slabs from the ridge out past the walls (courses run along the ridge), a ridge cap
  const run = hz + EAVE, len = run / Math.cos(a) + 0.06;
  for (const sz of [-1, 1]) {
    const slab = metreUV(bx(W + 2 * EAVE * 0.8, T, len), 'x', 1.1);
    B.roof.push(L(slab, 0, ridgeY - (run / 2) * Math.tan(a) - T / 2, sz * (run / 2), 0, sz * a));
  }
  B.rock.push(L(bx(W + 2 * EAVE * 0.8 + 0.06, 0.12, 0.24), 0, ridgeY + 0.02, 0));
  // the chimney on one gable end
  const cx = (variant ? -1 : 1) * (hx - 0.35);
  B.rock.push(L(metreUV(bx(0.5, 1.4, 0.55), 'x', 0.6), cx, ridgeY - 0.25, -0.35), L(bx(0.62, 0.1, 0.66), cx, ridgeY + 0.5, -0.35));
  // a framed window: glass, frame, cross bars, a stone sill (local wall frame: the face at z = 0, out of it +z)
  const win = (lx, ly, lz, ry, w = 0.62, h = 0.72) => {
    B.glass.push(L(new THREE.PlaneGeometry(w, h), lx + Math.sin(ry) * 0.015, ly, lz + Math.cos(ry) * 0.015, ry));
    const o = (d) => [lx + Math.sin(ry) * d, lz + Math.cos(ry) * d];
    const [fx, fz] = o(0.04), f = 0.08;
    const put = (geo, dx, dy) => B.trim.push(L(geo, fx + Math.cos(ry) * dx, ly + dy, fz - Math.sin(ry) * dx, ry));
    put(bx(w + 2 * f, f, f), 0, h / 2 + f / 2); put(bx(w + 2 * f, f, f), 0, -h / 2 - f / 2);
    put(bx(f, h, f), -w / 2 - f / 2, 0); put(bx(f, h, f), w / 2 + f / 2, 0);
    put(bx(0.05, h, 0.05), 0, 0); put(bx(w, 0.05, 0.05), 0, 0.06);
    const [sx2, sz2] = o(0.07);
    B.rock.push(L(bx(w + 0.26, 0.07, 0.16), sx2, ly - h / 2 - f - 0.035, sz2, ry));
  };
  const WY = 1.32;
  win(-0.88, WY, hz, 0); win(0.88, WY, hz, 0);                       // the front, either side of the door
  win(-0.72, WY, -hz, Math.PI); win(0.72, WY, -hz, Math.PI);         // the back
  win(hx, WY, 0, Math.PI / 2); win(-hx, WY, 0, -Math.PI / 2);         // each gable end
  win(hx, WALL + 0.55, 0, Math.PI / 2, 0.36, 0.42); win(-hx, WALL + 0.55, 0, -Math.PI / 2, 0.36, 0.42);   // a loft light under each gable
  // the door: planks in a frame under a lintel, a stone step
  B.trim.push(L(bx(0.72, 1.4, 0.05), 0, 0.12 + 0.7, hz + 0.03));
  B.trim.push(L(bx(0.1, 1.56, 0.12), -0.42, 0.78, hz + 0.04), L(bx(0.1, 1.56, 0.12), 0.42, 0.78, hz + 0.04), L(bx(1.06, 0.14, 0.14), 0, 1.6, hz + 0.05));
  B.rock.push(L(bx(1.1, 0.12, 0.42), 0, 0.06, hz + 0.24));
}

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
  const bucket = (id) => { if (!per.has(id)) per.set(id, { rods: [], wash: [], hill: [], rock: [], pine: [], bark: [], wall: [], roof: [], trim: [], glass: [] }); return per.get(id); };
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
      // inked: one of two pines on a bare trunk, tiers with ragged drooping skirts (fmhamlet; lookscore50 #1)
      const slim = (d.x * 5 + d.y * 3) % 2 === 1, spin = (d.x * 0.37 + d.y * 0.61) % 6.28;
      const tiers = slim ? [[0.78, 1.3, 1.75], [0.64, 1.15, 2.35], [0.48, 1.0, 2.9], [0.3, 0.85, 3.4]] : [[1.08, 1.5, 1.5], [0.84, 1.3, 2.25], [0.56, 1.1, 2.95]];
      tiers.forEach(([r, hh, yy], i) => B.pine.push(placed(skirtCone(r * s, hh * s, slim ? 9 : 11), x, y0 + yy * s, z, spin + i * 0.37)));
      const th = (slim ? 1.5 : 1.15) * s;
      B.bark.push(placed(new THREE.CylinderGeometry(0.07 * s, (slim ? 0.12 : 0.16) * s, th, 7, 1), x, y0 + th / 2, z));
    } else if (d.t === 'fm_sketch_house') {
      // a 3 x 3 cottage (the Willowmere cottage's parts, code-built): whitewashed walls on a stone base course, a steep
      // blue-grey slate roof in courses over gable ends, framed lit windows on every wall, a plank door in a frame on a
      // step, a stone chimney (fmhamlet; lookscore50 #1)
      const ry = d.ry ? Math.PI / 2 : 0;
      const walls = new THREE.BoxGeometry(2.8, 2.2, 2.6);
      pencilRods(B.rods, walls, mtx(x, y0 + 1.1, z, ry)); pencilRods(B.rods, gablePrism(2.8, 1.3, 1.45), mtx(x, y0 + 2.2, z, ry));
      cottage(B, mtx(x, y0, z, ry), (d.x * 7 + d.y * 3) % 2);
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
    const add = (grp, geos, mat, cast = true, norms = true) => { const g = flatGeo(geos); if (!g) return; if (norms) g.computeVertexNormals(); const m = new THREE.Mesh(g, mat); m.castShadow = cast; m.receiveShadow = true; grp.add(m); };
    add(outline, B.rods, M.pencil, false); add(outline, B.wash, M.wash, false);
    add(finished, B.hill, M.hill); add(finished, B.pine, M.pine); add(finished, B.bark, M.bark);
    add(finished, B.wall, M.whitewash, true, false); add(finished, B.roof, M.slate, true, false); add(finished, B.rock, M.rock);
    add(finished, B.trim, M.darkWood, true, false); add(finished, B.glass, M.glass, false, false);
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

// Unmarked's houses are the village kit's (zone3d.js buildHouse, style 'salt'), roofed with the kit's round clay tiles.
// The style's roof tint (#4a5462) MULTIPLIES that orange texture (mean RGB 178,84,48), which can only darken it: the
// roofs rendered near-black brown (lookscore50 #14, crop mean ~48,34,28). Once the zone's houses are built, each tinted
// clay-tile material in this zone's group (a clone owned by this zone's build, never the shared kit material) gets the
// same tile texture recoloured by its own luminance onto blue-grey slate, and a white colour: the courses and relief
// stay, the hue becomes slate. One canvas per source texture.
const SLATE_RGB = [92, 106, 132];   // the slate at the clay texture's mean luminance (~108)
const slateOf = new WeakMap();
function slateFromTiles(src) {
  if (slateOf.has(src)) return slateOf.get(src);
  const img = src && src.image;
  if (!img || !img.width || typeof document === 'undefined') return null;
  const w = Math.min(512, img.width), h = Math.min(512, img.height);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h), p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const l = (p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11) / 108;
    p[i] = Math.min(255, SLATE_RGB[0] * l); p[i + 1] = Math.min(255, SLATE_RGB[1] * l); p[i + 2] = Math.min(255, SLATE_RGB[2] * l);
  }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.flipY = src.flipY; t.wrapS = src.wrapS; t.wrapT = src.wrapT;
  t.repeat.copy(src.repeat); t.offset.copy(src.offset); t.rotation = src.rotation; t.anisotropy = src.anisotropy; t.channel = src.channel || 0;
  slateOf.set(src, t);
  return t;
}
/** Re-roofs the tinted clay-tile materials under group as slate. Returns how many materials it changed. */
export function slateRoofs(group) {
  let n = 0;
  group.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m || m.name !== 'MI_RoundTiles' || !m.map || (m.userData && m.userData.fmSlate)) continue;
      if (m.color.getHex() === 0xffffff) continue;   // untinted: the shared kit material itself, never touched
      const t = slateFromTiles(m.map);
      if (!t) continue;
      m.map = t; m.color.set('#ffffff'); m.userData.fmSlate = true; n++;
    }
  });
  return n;
}

/** Every frame for the shown zone (renderer3d.js): the followed hero's own map. */
export function tickMargin3d(group, snap, now = 0, zoneId = null, followId = null) {
  const h = group && group.userData && group.userData.margin;
  if (!h) return;
  // re-roof Unmarked as slate whenever the zone group has grown (its parts build in steps), at most once a second
  if (h.roofN !== group.children.length && (now - (h.roofT || -9)) >= 1) { h.roofN = group.children.length; h.roofT = now; h.slated = (h.slated || 0) + slateRoofs(group); }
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
