// The List-Writer's Scriptorium in 3D (cap 50, stage 4, lane s4dun, 2026-12-01; D:/LQOnline/stage4/
// BRIEF_cap50_far_margin.md section 2 and still 2): the code-built props, from boxes, cylinders, capsules, cones and
// canvas textures only (no new pack files), grown from the approved still's mock (stage4-mock.diff margin3d.js) and its
// flaws fixed: more light (the zone's under3d, window light, candles), windows with stone frames and tracery instead of
// plain slabs, a rounder Hand (capsule fingers and knuckles, not boxes), the ledger cases are the live library bookcases.
// Loaded lazily by zone3d.js (loadZoneDress) only for a zone whose decor has sc_ ids, the way lampfall3d.js loads.
//
//   scriptoriumDecor(t, d) -> { g, lights: [{ pos, color, k, fire? }] } | null   one static prop, merged by zone3d.js
//
// Props: sc_porter_lamp the porter's standing lantern; sc_stool; sc_pages { n } loose pages on the floor; sc_desk { w } a
// slanted copy desk with a page, an ink pot and one candle; sc_lines { n, w } pages hung to dry overhead on a cord;
// sc_rubric_stand the Rubricator's stand (a long rule, a red pot); sc_red_pots; sc_ruled_floor { n } red ruled lines on the
// floor; sc_copy_desk the Fair Copy's desk, a stack of fresh copies; sc_lancet a tall pale lancet window on a wall face
// (it sinks with a cut wall, dungeon3d.js cutMat); sc_dais { w, h } three steps; sc_great_desk { w } the desk far too big
// for any clerk; sc_hand the Hand and its long quill, the nib burning cold blue; sc_list { len } the list pouring off the
// desk's front edge and across the floor (names in ink); sc_ink_well an ink-well pad on the floor (Listing: a lone hero
// blots their own line on it); sc_candle_stand a tall iron stand with a candle.
import * as THREE from '../vendor/three/three.module.min.js';
import { canvasTex, seeded, woodTex } from './textures.js';
import { cutMat } from './dungeon3d.js';

const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.9, ...o });
let MAT = null;
function mats() {
  if (MAT) return MAT;
  const page = canvasTex(128, 160, (g, w, h) => {
    const rr = seeded(8801);
    g.fillStyle = '#efe6cc'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(30,30,60,0.75)';
    for (let y = 14; y < h - 8; y += 9) { let x = 10; while (x < w - 14) { const lw = rr.R(6, 20); g.fillRect(x, y, Math.min(lw, w - 10 - x), 2.4); x += lw + rr.R(3, 6); } }
    g.fillStyle = '#8a1a1a'; g.fillRect(10, 10, 14, 16);
  });
  // the list: ruled lines and names in a careful hand (invented names, none of them anybody's)
  const names = canvasTex(256, 512, (g, w, h) => {
    const rr = seeded(8802);
    g.fillStyle = '#f0e8d0'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(90,110,160,0.45)'; g.lineWidth = 1;
    for (let y = 20; y < h; y += 22) { g.beginPath(); g.moveTo(10, y); g.lineTo(w - 10, y); g.stroke(); }
    g.strokeStyle = 'rgba(150,40,40,0.55)'; g.beginPath(); g.moveTo(28, 0); g.lineTo(28, h); g.stroke();
    g.fillStyle = 'rgba(20,22,48,0.9)'; g.font = 'italic 15px serif';
    const N = ['Ash', 'Mira', 'Quill', 'Fen', 'Ren', 'Tam', 'Ode', 'Wren', 'Hale', 'Ivo', 'Sela', 'Bryn', 'Cass', 'Dell', 'Lark', 'Pim'];
    for (let y = 18; y < h; y += 22) { let s = ''; const n = Math.floor(rr.R(2, 4.9)); for (let k = 0; k < n; k++) s += N[Math.floor(rr.R(0, N.length))] + '   '; g.fillText(s, 34, y - 4); }
  });
  const red = canvasTex(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(170,30,24,0.85)'; g.lineWidth = 3;
    for (let x = 8; x < w; x += 24) { g.beginPath(); g.moveTo(x, 4); g.lineTo(x + 3, h - 4); g.stroke(); }
    g.lineWidth = 2; for (let y = 16; y < h; y += 32) { g.beginPath(); g.moveTo(4, y); g.lineTo(w - 4, y + 2); g.stroke(); }
  });
  // a lancet's glass: pale leaded panes, brighter at the top
  const glass = canvasTex(64, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#f4f6ff'); gr.addColorStop(1, '#a8b4cc');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(40,44,56,0.75)'; g.lineWidth = 2;
    for (let y = 0; y < h; y += 22) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y + 10); g.stroke(); g.beginPath(); g.moveTo(w, y); g.lineTo(0, y + 10); g.stroke(); }
    g.lineWidth = 4; g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.stroke();
  });
  const ink = canvasTex(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(8,10,24,0.95)'); gr.addColorStop(0.7, 'rgba(14,18,44,0.9)'); gr.addColorStop(0.82, 'rgba(120,150,220,0.7)'); gr.addColorStop(0.9, 'rgba(14,18,44,0.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  MAT = {
    wood: std({ color: '#ffffff', map: woodTex('#3a2a20'), name: 'sc_wood' }),
    paleWood: std({ color: '#ffffff', map: woodTex('#6a5640'), name: 'sc_pale_wood' }),
    stone: std({ color: '#5a5a62', roughness: 0.95, flatShading: true, name: 'sc_stone' }),
    stoneLight: std({ color: '#7a7a84', roughness: 0.9, flatShading: true, name: 'sc_stone_light' }),
    iron: std({ color: '#26262c', roughness: 0.5, metalness: 0.7, name: 'sc_iron' }),
    brass: std({ color: '#a8884c', roughness: 0.4, metalness: 0.8, name: 'sc_brass' }),
    ink: std({ color: '#10142a', roughness: 0.15, metalness: 0.25, name: 'sc_ink' }),
    redInk: std({ color: '#7a1612', roughness: 0.25, metalness: 0.1, name: 'sc_red_ink' }),
    bone: std({ color: '#e0d6bc', roughness: 0.85, name: 'sc_bone' }),
    feather: std({ color: '#ece6d8', roughness: 0.9, side: THREE.DoubleSide, name: 'sc_feather' }),
    warm: new THREE.MeshStandardMaterial({ color: '#ffe2b0', emissive: '#ffa040', emissiveIntensity: 1.8, roughness: 0.3, name: 'sc_warm' }),
    cold: new THREE.MeshStandardMaterial({ color: '#cfdcff', emissive: '#5a88e8', emissiveIntensity: 1.4, roughness: 0.3, name: 'sc_cold' }),
    page: std({ color: '#ffffff', map: page, side: THREE.DoubleSide, roughness: 1, name: 'sc_page' }),
    names: std({ color: '#ffffff', map: names, side: THREE.DoubleSide, roughness: 1, emissive: '#2a2a30', emissiveIntensity: 0.25, emissiveMap: names, name: 'sc_names' }),
    ruled: new THREE.MeshBasicMaterial({ map: red, transparent: true, depthWrite: false, name: 'sc_ruled' }),
    well: new THREE.MeshBasicMaterial({ map: ink, transparent: true, depthWrite: false, name: 'sc_well' }),
    // the Hand: pale as vellum, a faint cold light under the skin
    hand: new THREE.MeshStandardMaterial({ color: '#e6e0d2', roughness: 0.55, emissive: '#5a6a9a', emissiveIntensity: 0.3, name: 'sc_hand' }),
    // the windows and their frames sink with a cut wall (dungeon3d.js, the wall cut south of the hero)
    glass: cutMat(new THREE.MeshStandardMaterial({ color: '#ffffff', map: glass, emissive: '#b8c4e0', emissiveIntensity: 0.7, emissiveMap: glass, roughness: 0.5, name: 'sc_lancet' }), 'hide'),
    frame: cutMat(std({ color: '#6a6a72', roughness: 0.95, flatShading: true, name: 'sc_frame' }), 'hide'),
  };
  return MAT;
}
const shade = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };
const box = (g, mat, w, h, d, x, y, z, ry = 0) => { const m = shade(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)); m.position.set(x, y, z); m.rotation.y = ry; g.add(m); return m; };
const cyl = (g, mat, r0, r1, h, x, y, z, seg = 10) => { const m = shade(new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, seg), mat)); m.position.set(x, y, z); g.add(m); return m; };
const flat = (g, mat, w, h, x, y, z, rz = 0) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.rotation.set(-Math.PI / 2, 0, rz); m.position.set(x, y, z); m.receiveShadow = true; g.add(m); return m; };
const candle = (g, x, y, z, s = 1) => {
  const M = mats();
  cyl(g, M.bone, 0.035 * s, 0.035 * s, 0.24 * s, x, y + 0.12 * s, z, 6);
  const fl = new THREE.Mesh(new THREE.SphereGeometry(0.04 * s, 6, 5), M.warm); fl.scale.set(1, 1.6, 1); fl.position.set(x, y + 0.3 * s, z); g.add(fl);
};

function porterLamp(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  cyl(g, M.iron, 0.05, 0.07, 1.9, 0, 0.95, 0, 6);
  box(g, M.iron, 0.4, 0.05, 0.4, 0, 1.92, 0);
  const pane = box(g, M.warm, 0.28, 0.4, 0.28, 0, 2.15, 0); pane.castShadow = false;
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.25, 4), M.iron); cap.rotation.y = Math.PI / 4; cap.position.y = 2.48; g.add(cap);
  return { g, lights: [{ pos: new THREE.Vector3(x, 2.2, z + 0.3), color: '#ffb868', k: 1.4 }] };
}
function stool(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  cyl(g, M.wood, 0.25, 0.25, 0.06, 0, 0.55, 0, 10);
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; const l = box(g, M.wood, 0.05, 0.56, 0.05, Math.cos(a) * 0.16, 0.27, Math.sin(a) * 0.16); l.rotation.z = Math.cos(a) * 0.12; }
  return g;
}
function loosePages(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  const rr = seeded(6600 + (d.x | 0) * 11 + (d.y | 0)), n = d.n || 6;
  for (let i = 0; i < n; i++) flat(g, M.page, 0.42, 0.56, rr.R(-1.2, 1.2), 0.02 + i * 0.002, rr.R(-1.2, 1.2), rr.R(0, 6.28));
  return g;
}
// a copy desk two cells wide: a slanted top with a page, an ink pot and a quill, one candle, a stool
function copyDesk(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  const W = (d.w || 2) - 0.25;
  const top = box(g, M.wood, W, 0.08, 0.8, 0, 1.0, 0); top.rotation.x = 0.32;
  box(g, M.wood, W, 0.06, 0.25, 0, 1.15, -0.42);
  for (const [sx, sz] of [[-W / 2 + 0.06, -0.32], [W / 2 - 0.06, -0.32], [-W / 2 + 0.06, 0.32], [W / 2 - 0.06, 0.32]]) box(g, M.wood, 0.07, 0.98, 0.07, sx, 0.49, sz);
  box(g, M.wood, W - 0.2, 0.05, 0.05, 0, 0.25, 0);
  const rr = seeded(7100 + (d.x | 0) * 7 + (d.y | 0));
  for (let i = 0; i < 2; i++) { const p = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.6), M.page); p.rotation.set(-Math.PI / 2 + 0.32, 0, rr.R(-0.1, 0.1)); p.position.set(-W / 4 + i * (W / 2), 1.055, 0.02); g.add(p); }
  cyl(g, M.ink, 0.05, 0.06, 0.1, W / 2 - 0.15, 1.24, -0.42, 8);
  const q = cyl(g, M.feather, 0.01, 0.02, 0.45, W / 2 - 0.13, 1.42, -0.42, 4); q.rotation.z = 0.3;
  candle(g, -W / 2 + 0.15, 1.18, -0.42);
  for (const sx of [-W / 4, W / 4]) { const st = stool(sx, 0.75); g.add(st); }
  // one desk in three carries a real light (the zone's light pool picks the nearest)
  const lit = ((d.x | 0) + (d.y | 0)) % 3 === 0;
  return { g, lights: lit ? [{ pos: new THREE.Vector3(x - W / 2 + 0.15, 1.6, z - 0.3), color: '#ffb868', k: 0.9, fire: true }] : [] };
}
// pages hung to dry on a cord across the nave, overhead
function dryLines(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  const len = d.w || 8, y = 2.9, n = Math.round((d.n || 6) * len / 6);
  const cord = box(g, M.iron, len, 0.02, 0.02, 0, y, 0); cord.castShadow = false;
  const rr = seeded(6500 + (d.x | 0) * 5 + (d.y | 0));
  for (let i = 0; i < n; i++) { const p = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.56), M.page); p.position.set(-len / 2 + (i + 0.5) * (len / n), y - 0.3, rr.R(-0.03, 0.03)); p.rotation.set(rr.R(-0.15, 0.15), rr.R(-0.3, 0.3), rr.R(-0.08, 0.08)); g.add(p); }
  for (const sx of [-len / 2, len / 2]) cyl(g, M.iron, 0.03, 0.03, y, sx, y / 2, 0, 5);
  return g;
}
function rubricStand(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  cyl(g, M.wood, 0.08, 0.12, 1.3, 0, 0.65, 0, 6);
  const top = box(g, M.wood, 0.9, 0.06, 0.6, 0, 1.35, 0); top.rotation.x = 0.4;
  const p = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.5), M.page); p.rotation.set(-Math.PI / 2 + 0.4, 0, 0); p.position.set(0, 1.39, 0.01); g.add(p);
  const rule = box(g, M.brass, 2.2, 0.05, 0.08, 0.3, 1.5, -0.1); rule.rotation.z = -0.5;
  cyl(g, M.redInk, 0.09, 0.1, 0.14, -0.35, 1.48, -0.18, 10);
  return g;
}
function redPots(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  for (const [px, pz, s] of [[0, 0, 1], [0.4, 0.2, 0.8], [-0.3, 0.3, 0.7]]) { cyl(g, M.stone, 0.18 * s, 0.22 * s, 0.4 * s, px, 0.2 * s, pz, 10); cyl(g, M.redInk, 0.15 * s, 0.15 * s, 0.02, px, 0.41 * s, pz, 10); }
  return g;
}
function ruledFloor(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  const s = (d.n || 4) * 0.9;
  flat(g, M.ruled, s, s, 0, 0.025, 0, ((d.x | 0) % 7) * 0.2).renderOrder = 2;
  return g;
}
// the Fair Copy's copy desk: broad, a stack of fresh copies, a lamp; where its ink copies are filed
function fairDesk(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  box(g, M.wood, 1.4, 0.1, 2.4, 0, 1.05, 0);
  for (const [sx, sz] of [[-0.6, -1.1], [0.6, -1.1], [-0.6, 1.1], [0.6, 1.1]]) box(g, M.wood, 0.1, 1.05, 0.1, sx, 0.52, sz);
  const rr = seeded(7300);
  for (let i = 0; i < 14; i++) { const p = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.66), M.page); p.rotation.set(-Math.PI / 2, 0, rr.R(-0.15, 0.15)); p.position.set(rr.R(-0.2, 0.2), 1.11 + i * 0.012, rr.R(-0.5, 0.5)); g.add(p); }
  cyl(g, M.ink, 0.08, 0.1, 0.16, 0.4, 1.18, 0.9, 10);
  candle(g, -0.45, 1.1, -0.9, 1.4);
  return { g, lights: [{ pos: new THREE.Vector3(x - 0.45, 1.7, z - 0.9), color: '#ffc480', k: 1.1, fire: true }] };
}
// a tall lancet window on the wall face of wall cell (d.x, d.y) toward the floor (face 's': local +z into the room)
function lancet(d) {
  const M = mats(), g = new THREE.Group();
  g.position.set(d.x + 0.5, 0, d.y + 1.0);
  const W = 0.9, H = 2.2, y0 = 0.55;
  const w = new THREE.Mesh(new THREE.PlaneGeometry(W, H), M.glass); w.position.set(0, y0 + H / 2, 0.03); g.add(w);
  const arch = new THREE.Mesh(new THREE.CircleGeometry(W / 2, 14, 0, Math.PI), M.glass); arch.position.set(0, y0 + H, 0.03); g.add(arch);
  // the frame: jambs, a sill, the arch's stones, a mullion and a small trefoil of tracery
  for (const sx of [-W / 2 - 0.08, W / 2 + 0.08]) box(g, M.frame, 0.16, H + 0.1, 0.12, sx, y0 + H / 2, 0.06);
  box(g, M.frame, W + 0.4, 0.14, 0.24, 0, y0 - 0.05, 0.1);
  for (let i = 0; i <= 6; i++) { const a = (i / 6) * Math.PI; box(g, M.frame, 0.16, 0.16, 0.12, Math.cos(a) * (W / 2 + 0.06), y0 + H + Math.sin(a) * (W / 2 + 0.06), 0.06, 0).rotation.z = a; }
  box(g, M.frame, 0.06, H, 0.08, 0, y0 + H / 2, 0.06);
  const tre = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.03, 5, 12), M.frame); tre.position.set(0, y0 + H + 0.16, 0.07); g.add(tre);
  return { g, lights: [{ pos: new THREE.Vector3(d.x + 0.5, 2.0, d.y + 2.2), color: '#d6e0ff', k: 0.9 }] };
}
// the dais: three stone steps under the great desk (w x h tiles at the base)
function dais(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  const W = d.w || 9, H = d.h || 5;
  for (let i = 0; i < 3; i++) box(g, i % 2 ? M.stoneLight : M.stone, W - i * 1.4, 0.18, H - i * 0.9, 0, 0.09 + i * 0.18, -i * 0.45);
  return g;
}
// the great desk: slanted, far too big for any clerk; ink wells and tall candles at its corners
function greatDesk(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0.54, z);
  const W = d.w || 7, D = 2.6;
  const top = box(g, M.wood, W, 0.3, D, 0, 2.2, 0); top.rotation.x = 0.28;
  box(g, M.wood, W, 0.9, 0.3, 0, 2.55, -D / 2);
  for (const [sx, sz] of [[-W / 2 + 0.3, -D / 2 + 0.2], [W / 2 - 0.3, -D / 2 + 0.2], [-W / 2 + 0.3, D / 2 - 0.25], [W / 2 - 0.3, D / 2 - 0.25]]) box(g, M.wood, 0.4, 2.1, 0.4, sx, 1.05, sz);
  box(g, M.wood, W - 0.6, 0.25, 0.25, 0, 0.5, D / 2 - 0.25);
  // the list on the desk
  const pg = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.55, D * 0.8), M.names); pg.rotation.set(-Math.PI / 2 + 0.28, 0, 0); pg.position.set(-0.3, 2.37, 0); g.add(pg);
  for (const sx of [-W / 2 + 0.6, W / 2 - 0.9]) cyl(g, M.ink, 0.32, 0.4, 0.42, sx, 2.75, -D / 2 + 0.3, 12);
  const lights = [];
  for (const [sx, sz] of [[-W / 2 - 0.6, -D / 2], [W / 2 + 0.6, -D / 2], [-W / 2 - 0.6, D / 2], [W / 2 + 0.6, D / 2]]) {
    cyl(g, M.iron, 0.1, 0.18, 2.6, sx, 1.3, sz, 8); cyl(g, M.iron, 0.2, 0.2, 0.05, sx, 2.62, sz, 10);
    candle(g, sx, 2.62, sz, 1.8);
    lights.push({ pos: new THREE.Vector3(x + sx, 3.7, z + sz), color: '#ffb868', k: 1.2, fire: true });
  }
  return { g, lights };
}
// the Hand: pale, huge, a cart's size, writing; a long quill whose nib burns cold blue
function hand(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0.54, z);
  const h = new THREE.Group(); h.position.set(0.9, 3.05, -0.1); h.rotation.set(0.15, -0.55, 0.2); g.add(h);
  // the palm: a flattened ellipsoid; the back of the hand lit a little cold
  const palm = shade(new THREE.Mesh(new THREE.SphereGeometry(0.85, 18, 12), M.hand)); palm.scale.set(1.0, 0.5, 1.15); h.add(palm);
  // the wrist and forearm, back over the desk and up into the dark behind it (one piece with the palm)
  const wrist = shade(new THREE.Mesh(new THREE.SphereGeometry(0.58, 14, 10), M.hand)); wrist.scale.set(1.0, 0.8, 1.0); wrist.position.set(0.1, 0.12, -0.85); h.add(wrist);
  const arm = shade(new THREE.Mesh(new THREE.CapsuleGeometry(0.52, 2.6, 6, 12), M.hand)); arm.rotation.x = Math.PI / 2 + 0.35; arm.position.set(0.12, 0.62, -2.35); h.add(arm);
  // four fingers in two joints, curled round the quill; knuckles
  for (let i = 0; i < 4; i++) {
    const fx = -0.48 + i * 0.32, k = shade(new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), M.hand)); k.position.set(fx, 0.06, 0.82); h.add(k);
    const f1 = shade(new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.48, 4, 10), M.hand)); f1.rotation.x = Math.PI / 2 - 0.7; f1.position.set(fx, -0.12, 1.12); h.add(f1);
    const f2 = shade(new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.32, 4, 10), M.hand)); f2.rotation.x = Math.PI / 2 - 1.6; f2.position.set(fx, -0.46, 1.32); h.add(f2);
  }
  const t1 = shade(new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.55, 4, 10), M.hand)); t1.rotation.set(Math.PI / 2 - 0.3, 0, 1.05); t1.position.set(-0.85, -0.1, 0.45); h.add(t1);
  const t2 = shade(new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.35, 4, 10), M.hand)); t2.rotation.set(Math.PI / 2 - 0.6, 0, 0.6); t2.position.set(-1.05, -0.32, 0.86); h.add(t2);
  // the quill: a long shaft, a broad pale vane swept back over the wrist, the nib cold and bright on the page
  const shaft = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.06, 4.4, 6), M.bone)); shaft.rotation.set(-0.85, 0, -0.25); shaft.position.set(-0.55, 0.55, 0.85); h.add(shaft);
  const vane = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 2.0, 1, 6), M.feather); vane.rotation.set(-0.85, 0.35, -0.25); vane.position.set(-0.3, 1.25, 0.15); vane.castShadow = true; h.add(vane);
  const nib = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.3, 6), M.cold); nib.rotation.set(Math.PI - 0.85, 0, -0.25); nib.position.set(-0.98, -0.95, 2.3); h.add(nib);
  const glow = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), M.cold); glow.position.set(-1.0, -1.05, 2.4); h.add(glow);
  const wp = new THREE.Vector3(); glow.updateWorldMatrix(true, false); glow.getWorldPosition(wp);
  return { g, lights: [{ pos: new THREE.Vector3(x + wp.x, 0.54 + wp.y, z + wp.z), color: '#8ab4ff', k: 1.4 }] };
}
// the list pouring off the desk's front edge, down the dais and across the floor toward the door
function list(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  const len = d.len || 12, W = 1.7;
  const fall = new THREE.Mesh(new THREE.PlaneGeometry(W, 2.4), M.names); fall.position.set(-0.4, 1.55, -1.6); fall.rotation.x = -0.2; g.add(fall);
  const step = new THREE.Mesh(new THREE.PlaneGeometry(W, 1.6), M.names); step.rotation.x = -Math.PI / 2 + 0.35; step.position.set(-0.4, 0.42, -0.2); g.add(step);
  const run = new THREE.Mesh(new THREE.PlaneGeometry(W, len, 1, 8), M.names); run.rotation.x = -Math.PI / 2; run.position.set(-0.5, 0.03, len / 2 + 0.5); run.receiveShadow = true; g.add(run);
  // the run curls a little at its end, still being written onto
  const curl = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, W, 12, 1, true, 0, Math.PI * 1.5), M.names); curl.rotation.z = Math.PI / 2; curl.position.set(-0.5, 0.22, len + 0.55); g.add(curl);
  return g;
}
function inkWell(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  flat(g, M.well, 1.8, 1.8, 0, 0.03, 0).renderOrder = 2;
  cyl(g, M.ink, 0.42, 0.5, 0.16, 0, 0.08, 0, 16);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.05, 6, 20), M.brass); rim.rotation.x = Math.PI / 2; rim.position.y = 0.16; g.add(rim);
  return g;
}
function candleStand(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  cyl(g, M.iron, 0.25, 0.32, 0.1, 0, 0.05, 0, 10);
  cyl(g, M.iron, 0.05, 0.07, 2.2, 0, 1.15, 0, 6);
  cyl(g, M.iron, 0.16, 0.16, 0.04, 0, 2.27, 0, 10);
  candle(g, 0, 2.28, 0, 1.6);
  return { g, lights: [{ pos: new THREE.Vector3(x, 2.8, z), color: '#ffb868', k: 1.0, fire: true }] };
}

/** A scriptorium prop for decor id t (d is the decor entry); null for ids it does not know. */
export function scriptoriumDecor(t, d) {
  const x = d.x + 0.5, z = d.y + 0.5;
  const wrap = (r) => (r && r.g ? r : { g: r });
  switch (t) {
    case 'sc_porter_lamp': return porterLamp(x, z);
    case 'sc_stool': return wrap(stool(x, z));
    case 'sc_pages': return wrap(loosePages(x, z, d));
    case 'sc_desk': return copyDesk(d.x + (d.w || 2) / 2, z, d);
    case 'sc_lines': return wrap(dryLines(x, z, d));
    case 'sc_rubric_stand': return wrap(rubricStand(x, z));
    case 'sc_red_pots': return wrap(redPots(x, z));
    case 'sc_ruled_floor': return wrap(ruledFloor(x, z, d));
    case 'sc_copy_desk': return fairDesk(x, z);
    case 'sc_lancet': return lancet(d);
    case 'sc_dais': return wrap(dais(x, z, d));
    case 'sc_great_desk': return greatDesk(x, z, d);
    case 'sc_hand': return hand(x, z);
    case 'sc_list': return wrap(list(x, z, d));
    case 'sc_ink_well': return wrap(inkWell(x, z));
    case 'sc_candle_stand': return candleStand(x, z);
    default: return null;
  }
}
/** Every sc_ decor id this module draws (tests: each generated sc_ piece has a builder). */
export const SC_DECOR = Object.freeze(['sc_porter_lamp', 'sc_stool', 'sc_pages', 'sc_desk', 'sc_lines', 'sc_rubric_stand', 'sc_red_pots', 'sc_ruled_floor', 'sc_copy_desk',
  'sc_lancet', 'sc_dais', 'sc_great_desk', 'sc_hand', 'sc_list', 'sc_ink_well', 'sc_candle_stand']);
