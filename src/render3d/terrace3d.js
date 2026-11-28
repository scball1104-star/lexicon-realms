// Keepers' Terrace and the Sealed Stacks in 3D (cap 40, stage 2, 2026-11-28; D:/LQOnline/stage2/BRIEF_cap40_terrace_stacks.md
// section 11): the code-built props, from boxes, cylinders, tubes and canvas textures only (no new pack files), grown
// from the approved stills' mock. Called from zone3d.js for decor ids starting kt_ (the Terrace) and ss_ (the Stacks).
//
//   stage2Decor(t, d)              -> { g, lights: [{ pos, color, k }] } | null   one static prop, merged by zone3d.js
//   buildTerrace3d(zone, group)    once per zone build: the root knots (zone decor kt_knot), kept on group.userData.terrace
//   tickTerrace3d(group, tick)     every frame for the shown zone (renderer3d.js): each knot follows the root clock
//                                  (src/data/realm_cycles.js rootAt): across the path while shut, drawn back into the
//                                  ground while open, easing over 1.5 s
//
// Props: kt_column { broken } a cloister column; kt_arch { len, dir } a lintel between two; kt_wall { h, dir } a terrace
// retaining wall cell; kt_steps garden steps through a gap; kt_balustrade the garden's edge; kt_chime a chime post;
// kt_watchlamp a blue watch-lamp on a post (decor; the lamp foes are creatures); kt_kerb a bed's kerb; kt_hedge a clipped
// hedge cell; kt_dial the Hour Garden's broken dial; kt_roots the north path's roots (shut for good); kt_stile_post the
// Keepers' Stile's post, roots drawn back round it; kt_slate_table a stone table of slates; kt_board Hollis's board;
// kt_stacks_door the dark door in the terrace wall; kt_far_tower the Watchtower far off across the moor (a silhouette
// past the drop, never the real tower); ss_pages { n, ink } wet paper; ss_heap fallen books; ss_grate the sealed grate;
// ss_lectern a lectern with an unread book.
import * as THREE from '../vendor/three/three.module.min.js';
import { canvasTex, seeded, woodTex } from './textures.js';
import { rootAt } from '../data/realm_cycles.js';
import { millProp } from './mill3d.js';

const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.9, ...o });
let MAT = null;
function mats() {
  if (MAT) return MAT;
  // dressed stone blocks: pale grey-green, mortar lines, a few mossy stains (seeded)
  const blocks = (base, moss, seed) => canvasTex(256, 256, (g, w, h) => {
    const rr = seeded(seed);
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    const rowH = 32;
    for (let row = 0; row < h / rowH; row++) {
      let x = row % 2 ? -24 : 0;
      while (x < w) {
        const bw = rr.R(40, 72), v = rr.R(-14, 14);
        g.fillStyle = `rgba(${128 + v},${130 + v},${118 + v},0.55)`; g.fillRect(x + 2, row * rowH + 2, bw - 4, rowH - 4);
        for (let i = 0; i < 18; i++) { const c = Math.floor(rr.R(80, 150)); g.fillStyle = `rgba(${c},${c},${c - 8},0.25)`; g.fillRect(x + rr.R(2, bw - 4), row * rowH + rr.R(2, rowH - 4), rr.R(1, 3), rr.R(1, 3)); }
        x += bw;
      }
      g.fillStyle = 'rgba(40,40,34,0.55)'; g.fillRect(0, row * rowH, w, 2);
    }
    for (let i = 0; i < 14; i++) { g.fillStyle = moss; g.globalAlpha = rr.R(0.18, 0.4); g.beginPath(); g.ellipse(rr.R(0, w), rr.R(h * 0.4, h), rr.R(10, 40), rr.R(6, 22), 0, 0, Math.PI * 2); g.fill(); }
    g.globalAlpha = 1;
  }, { repeat: [1, 1] });
  const paper = canvasTex(128, 128, (g, w, h) => {
    const rr = seeded(4011);
    g.fillStyle = '#d8cfb4'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(60,50,70,0.55)'; g.lineWidth = 1.2;
    for (let y = 14; y < h - 8; y += 9) { g.beginPath(); let x = 10; g.moveTo(x, y); while (x < w - 12) { x += rr.R(4, 10); g.lineTo(x, y + rr.R(-1, 1)); } g.stroke(); }
    g.fillStyle = 'rgba(90,80,60,0.35)'; for (let i = 0; i < 5; i++) { g.beginPath(); g.ellipse(rr.R(0, w), rr.R(0, h), rr.R(10, 30), rr.R(8, 20), 0, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = 'rgba(30,24,40,0.8)'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(14, 40); g.lineTo(w - 20, 42); g.stroke();   // a name crossed off
  });
  MAT = {
    stone: std({ color: '#ffffff', map: blocks('#8e9284', '#4a6a30', 811), name: 'kt_stone' }),
    stoneDark: std({ color: '#ffffff', map: blocks('#6e7064', '#3a5426', 812), name: 'kt_stone_dark' }),
    cap: std({ color: '#a4a696', roughness: 0.95, flatShading: true, name: 'kt_cap' }),
    moss: std({ color: '#4e6a32', roughness: 1, name: 'kt_moss' }),
    root: std({ color: '#4a3826', roughness: 0.95, flatShading: true, name: 'kt_root' }),
    rootPale: std({ color: '#8a7656', roughness: 0.95, flatShading: true, name: 'kt_root_pale' }),
    iron: std({ color: '#2c2a28', roughness: 0.5, metalness: 0.7, name: 'kt_iron' }),
    bronze: std({ color: '#7a6a3a', roughness: 0.4, metalness: 0.8, name: 'kt_bronze' }),
    glass: new THREE.MeshStandardMaterial({ color: '#d6f0ff', emissive: '#8ac8ff', emissiveIntensity: 1.1, roughness: 0.3, name: 'kt_lampglass' }),
    warm: new THREE.MeshStandardMaterial({ color: '#ffd9a0', emissive: '#ffae4a', emissiveIntensity: 1.0, roughness: 0.3, name: 'kt_warmglass' }),
    paper: std({ color: '#ffffff', map: paper, side: THREE.DoubleSide, roughness: 1, name: 'ss_paper' }),
    paperWet: std({ color: '#b8b098', map: paper, side: THREE.DoubleSide, roughness: 0.35, name: 'ss_paper_wet' }),
    wood: std({ color: '#ffffff', map: woodTex('#3a2a1c'), name: 'ss_wood' }),
    far: std({ color: '#6c7078', roughness: 1, flatShading: true, fog: true, name: 'kt_far' }),
    farRoof: std({ color: '#4a4440', roughness: 1, flatShading: true, name: 'kt_far_roof' }),
    hedge: std({ color: '#3e5a2a', roughness: 1, name: 'kt_hedge' }),
    hedgeTop: std({ color: '#4e6e32', roughness: 1, flatShading: true, name: 'kt_hedge_top' }),
    slate: std({ color: '#4a4e56', roughness: 0.6, name: 'kt_slate' }),
  };
  return MAT;
}
const box = (g, mat, w, h, d, x, y, z, ry = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
const cyl = (g, mat, r0, r1, h, x, y, z, seg = 10) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, seg), mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
const hsh = (a, b, s = 0) => { let h = (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663) ^ Math.imul(s, 83492791)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// a cloister column: plinth, shaft, capital; broken ones stop short with a ragged top
function column(x, z, { h = 3.4, broken = false, seed = 0 } = {}) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  box(g, M.cap, 0.78, 0.3, 0.78, 0, 0.15, 0);
  const sh = broken ? 0.8 + hsh(seed, 1) * 1.4 : h - 0.7;
  cyl(g, M.stone, 0.24, 0.27, sh, 0, 0.3 + sh / 2, 0, 12);
  if (!broken) { box(g, M.cap, 0.7, 0.18, 0.7, 0, 0.3 + sh + 0.09, 0); box(g, M.cap, 0.84, 0.2, 0.84, 0, 0.3 + sh + 0.28, 0); }
  else { const c = new THREE.Mesh(new THREE.DodecahedronGeometry(0.26, 0), M.stone); c.position.set(0.05, 0.3 + sh + 0.05, 0); c.scale.set(1, 0.5, 1); g.add(c); }
  // ivy up one side
  for (let i = 0; i < 4; i++) { const v = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16 + hsh(seed, i + 3) * 0.12, 0), M.moss); v.position.set(0.22 * Math.cos(i), 0.4 + i * (sh / 4), 0.22 * Math.sin(i)); g.add(v); }
  return g;
}
// an arch lintel between two columns d.len tiles apart (along x, or z when d.dir === 'z'); some have fallen (d.gone)
function arch(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  if (d.dir === 'z') g.rotation.y = Math.PI / 2;
  const L = d.len || 2, y = 3.25;
  box(g, M.stone, L + 0.6, 0.42, 0.5, 0, y + 0.21, 0);
  // the arch's soffit: three stepped voussoir blocks under the lintel
  for (const [ox, oy, w] of [[-L / 2 + 0.45, -0.22, 0.5], [L / 2 - 0.45, -0.22, 0.5], [-L / 2 + 0.7, -0.08, 0.35], [L / 2 - 0.7, -0.08, 0.35]]) box(g, M.stone, w, 0.3, 0.46, ox, y + oy, 0);
  box(g, M.cap, L + 0.7, 0.14, 0.58, 0, y + 0.48, 0);
  for (let i = 0; i < 3; i++) { const v = new THREE.Mesh(new THREE.DodecahedronGeometry(0.2, 0), M.moss); v.position.set(-L / 2 + i * L / 2, y + 0.56, 0.1); v.scale.set(1.4, 0.5, 1); g.add(v); }
  return g;
}
// a terrace retaining wall cell: dressed courses, a coping, moss along the top; d.face 'n' or 's' is the low side
function terraceWall(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  if (d.dir === 'z') g.rotation.y = Math.PI / 2;
  const h = d.h || 1.5;
  box(g, M.stoneDark, 1.02, h, 0.9, 0, h / 2, 0);
  box(g, M.cap, 1.06, 0.16, 1.0, 0, h + 0.08, 0);
  if (hsh(d.x, d.y, 5) < 0.6) { const v = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3, 0), M.moss); v.position.set((hsh(d.x, d.y, 6) - 0.5) * 0.6, h + 0.12, 0.25); v.scale.set(1.6, 0.45, 1); g.add(v); }
  if (hsh(d.x, d.y, 7) < 0.35) { const v = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), M.moss); v.position.set((hsh(d.x, d.y, 8) - 0.5) * 0.6, h * 0.5, 0.46); v.scale.set(1, 1.6, 0.4); g.add(v); }
  return g;
}
// garden steps up through a gap in a terrace wall (two low treads; the ground is level, so they read as a landing)
function steps(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  if (d.dir === 'z') g.rotation.y = Math.PI / 2;
  box(g, M.cap, 1.04, 0.14, 1.0, 0, 0.07, 0.0);
  box(g, M.cap, 1.04, 0.14, 0.6, 0, 0.21, -0.2);
  return g;
}
// a stone balustrade cell along the terrace's edge (the drop to the moor): rail, little pillars
function balustrade(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  if (d.dir === 'z') g.rotation.y = Math.PI / 2;
  box(g, M.stoneDark, 1.02, 0.3, 0.6, 0, 0.15, 0);
  for (const ox of [-0.3, 0, 0.3]) cyl(g, M.stone, 0.07, 0.1, 0.62, ox, 0.61, 0, 8);
  box(g, M.cap, 1.06, 0.14, 0.5, 0, 0.99, 0);
  return g;
}
// a Keepers' chime post: a stone pillar, an iron hoop, five hanging bronze tubes (they still try to mark the hours)
function chime(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  g.rotation.y = hsh(d.x, d.y, 2) * 6.28;
  box(g, M.cap, 0.6, 0.24, 0.6, 0, 0.12, 0);
  box(g, M.stone, 0.32, 2.5, 0.32, 0, 1.45, 0);
  box(g, M.cap, 0.5, 0.16, 0.5, 0, 2.76, 0);
  box(g, M.iron, 1.3, 0.07, 0.07, 0.3, 2.95, 0);
  const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.03, 6, 18), M.iron); hoop.rotation.x = Math.PI / 2; hoop.position.set(0.7, 2.86, 0); g.add(hoop);
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; cyl(g, M.bronze, 0.035, 0.035, 0.45 + i * 0.09, 0.7 + Math.cos(a) * 0.24, 2.62 - i * 0.045, Math.sin(a) * 0.24, 6); }
  return g;
}
// a Keepers' watch-lamp on a stone post (the constructs mend themselves from these): cold blue glass
function watchLamp(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  box(g, M.cap, 0.5, 0.2, 0.5, 0, 0.1, 0);
  cyl(g, M.stone, 0.14, 0.18, 1.9, 0, 1.15, 0, 8);
  box(g, M.iron, 0.36, 0.06, 0.36, 0, 2.12, 0);
  box(g, M.glass, 0.26, 0.36, 0.26, 0, 2.33, 0);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.24, 4), M.iron); cap.rotation.y = Math.PI / 4; cap.position.y = 2.63; g.add(cap);
  return { g, light: new THREE.Vector3(x, 2.3, z) };
}
// an overgrown bed's kerb cell: a low dressed kerb
function kerb(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  if (d.dir === 'z') g.rotation.y = Math.PI / 2;
  box(g, M.cap, 1.02, 0.32, 0.3, 0, 0.16, 0);
  return g;
}
// roots closing a path: thick roots out of the ground on both sides, arching and knotting across the way
function rootGate(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  if (d.dir === 'z') g.rotation.y = Math.PI / 2;
  const W = d.w || 6, rr = seeded(7000 + (d.x | 0) * 13 + (d.y | 0));
  const tube = (pts, r, mat) => {
    const c = new THREE.CatmullRomCurve3(pts.map(([a, b, c2]) => new THREE.Vector3(a, b, c2)));
    const m = new THREE.Mesh(new THREE.TubeGeometry(c, 20, r, 7, false), mat); m.castShadow = true; m.receiveShadow = true; g.add(m);
  };
  for (let i = 0; i < 22; i++) {   // the arching roots, two layers deep, some pale where the bark has split
    const x0 = -W / 2 + rr.R(-0.8, 1.2), x1 = W / 2 + rr.R(-1.2, 0.8), zz = rr.R(-0.9, 0.9), top = rr.R(1.2, 3.6);
    const [a, b] = i % 2 ? [x0, x1] : [x1, x0];
    const mid = rr.R(-W / 3, W / 3);
    tube([[a, -0.3, zz], [a * 0.75, top * 0.55, zz + rr.R(-0.5, 0.5)], [mid, top, zz + rr.R(-0.4, 0.4)], [b * 0.55, top * 0.7, zz + rr.R(-0.5, 0.5)], [b, -0.3, zz + rr.R(-0.4, 0.4)]], rr.R(0.06, 0.2), i % 4 === 0 ? M.rootPale : M.root);
  }
  for (let i = 0; i < 12; i++) {   // the knots low across the path, the ones that actually close it
    const xx = -W / 2 + (i + 0.5) * (W / 12), zz = rr.R(-0.7, 0.7);
    tube([[xx - rr.R(0.4, 0.9), -0.2, zz], [xx, rr.R(0.4, 1.3), zz + rr.R(-0.3, 0.3)], [xx + rr.R(0.4, 0.9), -0.2, zz + rr.R(-0.4, 0.4)]], rr.R(0.1, 0.22), i % 3 ? M.root : M.rootPale);
  }
  for (let i = 0; i < 8; i++) {   // shoots standing up out of the knot, a few still green at the tip
    const xx = rr.R(-W / 2, W / 2), zz = rr.R(-0.6, 0.6), hh = rr.R(1.4, 3.0);
    tube([[xx, -0.1, zz], [xx + rr.R(-0.3, 0.3), hh * 0.5, zz + rr.R(-0.3, 0.3)], [xx + rr.R(-0.5, 0.5), hh, zz + rr.R(-0.3, 0.3)]], rr.R(0.04, 0.08), M.root);
    const leaf = new THREE.Mesh(new THREE.DodecahedronGeometry(0.18, 0), M.moss); leaf.position.set(xx, hh, zz); g.add(leaf);
  }
  return g;
}
// the Watchtower seen from the Terrace, far off below the drop: a tall stone tower with a lit lamp room (silhouette)
function farTower(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x - 70, -6, z);   // far off and below: the drop to the moor
  g.scale.setScalar(1.25);
  cyl(g, M.far, 2.2, 2.8, 15, 0, 7.5, 0, 10);
  cyl(g, M.far, 2.6, 2.6, 0.6, 0, 15.3, 0, 10);
  cyl(g, M.warm, 1.6, 1.6, 1.6, 0, 16.4, 0, 10);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(2.6, 3.2, 10), M.farRoof); roof.position.y = 18.8; g.add(roof);
  box(g, M.far, 5, 3.2, 3, 3.8, 1.6, 0.5);   // the yard wall at its foot
  return { g, light: new THREE.Vector3(x - 70, 15, z) };
}
// wet paper on the floor: sodden sheets, a few curled, one book face down
function pages(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  const rr = seeded(5000 + (d.x | 0) * 31 + (d.y | 0)), n = d.n || 6;
  for (let i = 0; i < n; i++) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.42), rr.r() < 0.5 ? M.paperWet : M.paper);
    p.rotation.set(-Math.PI / 2 + rr.R(-0.15, 0.15), 0, rr.R(0, 6.28)); p.position.set(rr.R(-0.45, 0.45), 0.02 + i * 0.004, rr.R(-0.45, 0.45)); p.receiveShadow = true; g.add(p);
  }
  if (rr.r() < 0.5) { box(g, M.wood, 0.3, 0.07, 0.42, rr.R(-0.3, 0.3), 0.035, rr.R(-0.3, 0.3), rr.R(0, 6.28)); }
  return g;
}
// a heap of fallen books and paper against a shelf foot
function heap(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  const rr = seeded(5600 + (d.x | 0) * 17 + (d.y | 0));
  const cols = ['#5a2a22', '#2a3a4a', '#3a4a2a', '#6a5a2a', '#4a2a4a'];
  for (let i = 0; i < 9; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(rr.R(0.22, 0.34), rr.R(0.05, 0.09), rr.R(0.3, 0.42)), std({ color: cols[i % cols.length], roughness: 0.8 }));
    m.position.set(rr.R(-0.35, 0.35), 0.04 + Math.floor(i / 3) * 0.07, rr.R(-0.35, 0.35)); m.rotation.set(rr.R(-0.3, 0.3), rr.R(0, 6), rr.R(-0.3, 0.3)); m.castShadow = true; g.add(m);
  }
  for (let i = 0; i < 4; i++) { const p = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.4), M.paperWet); p.rotation.set(-Math.PI / 2 + rr.R(-0.6, 0.6), 0, rr.R(0, 6)); p.position.set(rr.R(-0.5, 0.5), 0.06, rr.R(-0.5, 0.5)); g.add(p); }
  return g;
}
// the sealed grate: the way on toward the main hall, an iron grate in a carved arch, shut, the seal on it unbroken
function sealedGrate(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  const W = d.w || 4, H = 3.2;
  for (const sx of [-1, 1]) box(g, M.stone, 0.7, H + 0.4, 0.7, sx * (W / 2 + 0.2), (H + 0.4) / 2, 0);
  box(g, M.stone, W + 1.4, 0.7, 0.8, 0, H + 0.6, 0);
  box(g, M.cap, W + 1.6, 0.18, 0.9, 0, H + 1.0, 0);
  const bar = std({ color: '#5a5650', roughness: 0.45, metalness: 0.6, emissive: '#2a2218', emissiveIntensity: 0.35, name: 'ss_grate_iron' });
  for (let i = 0; i <= 8; i++) cyl(g, bar, 0.06, 0.06, H, -W / 2 + (i * W) / 8, H / 2, 0.05, 6);
  for (const y of [0.5, 1.6, 2.7]) box(g, bar, W, 0.1, 0.12, 0, y, 0.05);
  // the seal: a bronze disc with a wax-red centre where the bars cross
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.08, 18), M.bronze); disc.rotation.x = Math.PI / 2; disc.position.set(0, 1.6, 0.08); g.add(disc);
  const wax = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.1, 12), std({ color: '#7a1e18', roughness: 0.5, name: 'ss_wax' })); wax.rotation.x = Math.PI / 2; wax.position.set(0, 1.6, 0.13); g.add(wax);
  // dark beyond the bars
  const back = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ color: '#0c0d12' })); back.position.set(0, H / 2, -0.3); g.add(back);
  return g;
}
// a reading lectern with an open, unread book (the Stacks' hub)
function lectern(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  box(g, M.wood, 0.5, 0.08, 0.5, 0, 0.04, 0);
  box(g, M.wood, 0.14, 1.0, 0.14, 0, 0.55, 0);
  const top = box(g, M.wood, 0.7, 0.06, 0.5, 0, 1.1, 0); top.rotation.x = -0.35;
  const pg = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.4), M.paper); pg.rotation.x = -Math.PI / 2 - 0.35; pg.position.set(0, 1.15, 0.0); g.add(pg);
  return g;
}

// a clipped hedge cell (the hedge between the Balustrade walk and the Hour Garden)
function hedge(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  box(g, M.hedge, 1.02, 1.15, 0.9, 0, 0.58, 0);
  for (let i = 0; i < 3; i++) { const v = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), M.hedgeTop); v.position.set(-0.32 + i * 0.32, 1.12 + hsh(d.x, d.y, i) * 0.1, (hsh(d.y, d.x, i) - 0.5) * 0.3); v.scale.set(1, 0.6, 1.2); g.add(v); }
  return g;
}
// the Hour Garden's broken dial: a round plinth, a tilted face with the hour marks, the gnomon snapped off
function dial(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  cyl(g, M.cap, 0.9, 1.0, 0.3, 0, 0.15, 0, 16);
  cyl(g, M.stone, 0.45, 0.55, 0.8, 0, 0.7, 0, 12);
  const face = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.12, 24), M.cap); face.position.set(0, 1.16, 0); face.rotation.x = 0.12; g.add(face);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; box(g, M.bronze, 0.05, 0.03, 0.2, Math.cos(a) * 0.68, 1.24, Math.sin(a) * 0.68, -a); }
  const gn = box(g, M.bronze, 0.06, 0.5, 0.3, 0.05, 1.38, 0); gn.rotation.z = 0.3;
  const shard = box(g, M.bronze, 0.06, 0.25, 0.22, 1.2, 0.05, 0.4); shard.rotation.z = 1.3;
  return g;
}
// the Keepers' Stile's post: a dressed stone post, the roots drawn back and wound round it
function stilePost(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  box(g, M.cap, 0.7, 0.24, 0.7, 0, 0.12, 0);
  box(g, M.stoneDark, 0.5, 1.9, 0.5, 0, 1.1, 0);
  box(g, M.cap, 0.62, 0.16, 0.62, 0, 2.1, 0);
  const rr = seeded(9100 + (d.x | 0) * 7 + (d.y | 0));
  for (let i = 0; i < 5; i++) {
    const pts = []; const a0 = rr.R(0, 6.28), up = rr.R(1.2, 2.1);
    for (let k = 0; k <= 8; k++) { const a = a0 + k * 0.9, h = (k / 8) * up; pts.push(new THREE.Vector3(Math.cos(a) * 0.33, h, Math.sin(a) * 0.33)); }
    pts.unshift(new THREE.Vector3(Math.cos(a0) * rr.R(0.6, 1.1), -0.2, Math.sin(a0) * rr.R(0.6, 1.1)));
    const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, rr.R(0.05, 0.1), 6, false), i % 2 ? M.root : M.rootPale); m.castShadow = true; g.add(m);
  }
  return g;
}
// a stone table in the Crossing Yard with slates laid out on it, a few stacked, one fallen
function slateTable(x, z, d) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  for (const sx of [-0.7, 0.7]) box(g, M.stone, 0.3, 0.7, 0.5, sx, 0.35, 0);
  box(g, M.cap, 2.0, 0.14, 0.8, 0, 0.77, 0);
  const rr = seeded(9300 + (d.x | 0) * 11 + (d.y | 0));
  for (let i = 0; i < 6; i++) { const s = box(g, M.slate, 0.32, 0.03, 0.24, -0.75 + i * 0.3, 0.86 + (i % 3 === 0 ? 0.03 : 0), rr.R(-0.2, 0.2)); s.rotation.y = rr.R(-0.3, 0.3); }
  const f = box(g, M.slate, 0.32, 0.03, 0.24, rr.R(-0.6, 0.6), 0.02, 0.6); f.rotation.y = rr.R(0, 3);
  return g;
}
// the door in the terrace wall under the Hour Garden: a dressed frame, a lintel with a worn line of letters, the dark
// beyond, two steps going down; the wall cells either side are the zone's own kt_wall
function stacksDoor(x, z) {
  const M = mats(), g = new THREE.Group(); g.position.set(x, 0, z);
  for (const sx of [-0.62, 0.62]) box(g, M.stone, 0.32, 2.3, 0.95, sx, 1.15, 0);
  box(g, M.stone, 1.6, 0.4, 0.95, 0, 2.3, 0);
  box(g, M.cap, 1.75, 0.16, 1.05, 0, 2.58, 0);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 2.1), new THREE.MeshBasicMaterial({ color: '#07070a' })); back.position.set(0, 1.05, -0.25); g.add(back);
  for (let i = 0; i < 2; i++) box(g, M.cap, 0.95, 0.1, 0.3, 0, 0.05 - i * 0.12, 0.25 - i * 0.3);
  const v = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), M.moss); v.position.set(0.5, 2.6, 0.3); v.scale.set(1.8, 0.5, 1); g.add(v);
  return g;
}

/** A stage 2 prop for decor id t (d is the decor entry). Null for ids it does not know (kt_knot is built by buildTerrace3d). */
export function stage2Decor(t, d) {
  const x = d.x + 0.5, z = d.y + 0.5;
  switch (t) {
    case 'kt_column': return { g: column(x, z, { broken: !!d.broken, seed: d.x * 7 + d.y }) };
    case 'kt_arch': return { g: arch(x + (d.dir === 'z' ? 0 : (d.len || 2) / 2 - 0.5), z + (d.dir === 'z' ? (d.len || 2) / 2 - 0.5 : 0), d) };
    case 'kt_wall': return { g: terraceWall(x, z, d) };
    case 'kt_steps': return { g: steps(x, z, d) };
    case 'kt_balustrade': return { g: balustrade(x, z, d) };
    case 'kt_chime': return { g: chime(x, z, d) };
    case 'kt_watchlamp': { const w = watchLamp(x, z); return { g: w.g, lights: [{ pos: w.light, color: '#9ad0ff', k: 1.3 }] }; }
    case 'kt_kerb': return { g: kerb(x, z, d) };
    case 'kt_hedge': return { g: hedge(x, z, d) };
    case 'kt_dial': return { g: dial(x, z) };
    case 'kt_roots': return { g: rootGate(x, z, d) };
    case 'kt_stile_post': return { g: stilePost(x, z, d) };
    case 'kt_slate_table': return { g: slateTable(x, z, d) };
    case 'kt_board': return { g: millProp({ t: 'mr_board', x: d.x, y: d.y }) };
    case 'kt_stacks_door': return { g: stacksDoor(x, z), lights: [{ pos: new THREE.Vector3(x, 2.2, z + 1.4), color: '#9ad0ff', k: 0.8 }] };
    case 'kt_far_tower': { const w = farTower(x, z); return { g: w.g, lights: [{ pos: w.light, color: '#ffc46b', k: 2.0 }] }; }
    case 'ss_pages': return { g: pages(x, z, d) };
    case 'ss_heap': return { g: heap(x, z, d) };
    case 'ss_grate': return { g: sealedGrate(x, z, d), lights: [{ pos: new THREE.Vector3(x - 1.6, 2.6, z + 1.4), color: '#ffc46b', k: 1.6 }, { pos: new THREE.Vector3(x + 1.6, 2.6, z + 1.4), color: '#ffc46b', k: 1.6 }] };
    case 'ss_lectern': return { g: lectern(x, z) };
    default: return null;
  }
}

/** The root knots of a zone with rootGates (Keepers' Terrace): one group each, animated by tickTerrace3d. */
export function buildTerrace3d(zone, group) {
  const gates = (zone && zone.rootGates) || [];
  if (!gates.length) return null;
  const root = new THREE.Group(); root.name = 'terrace_knots';
  const knots = [];
  for (const d of zone.decor || []) {
    if (d.t !== 'kt_knot') continue;
    const gate = gates.find((g) => g.id === d.gate);
    if (!gate) continue;
    const vertical = (d.h || 1) > (d.w || 1);
    const g = rootGate(d.x + (d.w || 1) / 2, d.y + (d.h || 1) / 2, { x: d.x, y: d.y, w: Math.max(d.w || 1, d.h || 1) + 2, dir: vertical ? 'z' : 'x' });
    g.scale.set(1, 0.6, 0.55);
    root.add(g);
    knots.push({ g, gate });
  }
  group.add(root);
  const h = { root, knots };
  group.userData.terrace = h;
  return h;
}
export function tickTerrace3d(group, tick) {
  const h = group && group.userData && group.userData.terrace;
  if (!h) return;
  for (const kn of h.knots) {
    const k = rootAt(kn.gate, tick).k;
    kn.g.visible = k > 0.02;
    kn.g.scale.y = 0.6 * Math.max(0.05, k);
    kn.g.position.y = -0.4 * (1 - k);
  }
}
