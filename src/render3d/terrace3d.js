// Keepers' Terrace and the Sealed Stacks in 3D (cap 40, stage 2, 2026-11-28; D:/LQOnline/stage2/BRIEF_cap40_terrace_stacks.md
// section 11): the code-built props, from boxes, cylinders, tubes and canvas textures only (no new pack files), grown
// from the approved stills' mock. Called from zone3d.js for decor ids starting kt_ (the Terrace) and ss_ (the Stacks).
//
//   stage2Decor(t, d)              -> { g, lights: [{ pos, color, k }] } | null   one static prop, merged by zone3d.js
//   buildTerrace3d(zone, group)    once per zone build: the root knots (zone decor kt_knot), kept on group.userData.terrace
//   tickTerrace3d(group, tick, now) every frame for the shown zone (renderer3d.js): each knot follows the root clock
//                                  (src/data/realm_cycles.js rootAt): across the path while shut, drawn back into the
//                                  ground while open, easing over 1.5 s; the Stacks' drip rings spread and fade (now, s)
//   buildStacksWet(zone, group)    once per zone build, only a zone with `wet3d` (the Sealed Stacks; s2polish
//                                  2026-11-29: its one-tile pools hid behind the shelf rows and read as a flat blue
//                                  ribbon): a shallow film of the pool's water round every pool, glossy look-only puddles on
//                                  the aisle floors, a few drip rings spreading on the water. Render only, no collision.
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
import { canvasTex, seeded, woodTex, softDot, waterNormal } from './textures.js';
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
// the door in the terrace wall under the Hour Garden (s2polish 2026-11-29: it read as a flat black rectangle): a deep
// doorway, not a hole. Stepped pilasters stand proud of the wall, a heavy lintel and a keystone carry a faint blue glyph
// (the watch-lamps' light), the jambs and soffit line a real reveal, and the dark beyond is a painted stair going down
// into a cold glow rather than flat black. A worn threshold, a flagged apron, two small warm lamps on brackets either
// side and a few wet pages blown out of the mouth. The wall cells either side are the zone's own kt_wall.
let DOOR = null;
function doorMats() {
  if (DOOR) return DOOR;
  // the way down: a stair falling away into the dark, lit faintly from below (unlit, so it never goes flat grey)
  const deep = canvasTex(64, 128, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#0b0d12'); gr.addColorStop(0.45, '#141a24'); gr.addColorStop(0.78, '#1c2836'); gr.addColorStop(1, '#0a0c10');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 7; i++) {   // the treads, closer together and dimmer as they fall away
      const y = h * (0.98 - i * 0.085 - i * i * 0.004), a = 0.5 - i * 0.06;
      g.fillStyle = `rgba(120,150,180,${Math.max(0.06, a)})`; g.fillRect(w * (0.08 + i * 0.03), y, w * (0.84 - i * 0.06), 1.6);
      g.fillStyle = `rgba(0,0,0,${0.35 + i * 0.05})`; g.fillRect(w * (0.08 + i * 0.03), y + 1.6, w * (0.84 - i * 0.06), 4);
    }
    const rg = g.createRadialGradient(w / 2, h * 0.58, 0, w / 2, h * 0.58, w * 0.6);
    rg.addColorStop(0, 'rgba(110,160,210,0.28)'); rg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = rg; g.fillRect(0, 0, w, h);
  });
  // the glyph cut in the lintel: the Stacks' rule as a row of worn marks with a ringed mark at its centre
  const glyph = canvasTex(256, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(200,232,255,1)'; g.lineWidth = 3; g.lineCap = 'round';
    const rr = seeded(7702);
    for (let i = 0; i < 14; i++) {
      if (i === 6 || i === 7) continue;
      const x = 14 + i * 17.5, y = h / 2;
      g.globalAlpha = rr.R(0.45, 0.85);
      g.beginPath(); g.moveTo(x, y - 9); g.lineTo(x + rr.R(-3, 3), y + 9); g.stroke();
      if (rr.r() < 0.6) { g.beginPath(); g.moveTo(x - 4, y + rr.R(-6, 6)); g.lineTo(x + 5, y + rr.R(-6, 6)); g.stroke(); }
    }
    g.globalAlpha = 1; g.lineWidth = 4;
    g.beginPath(); g.arc(w / 2, h / 2, 13, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(w / 2 - 8, h / 2); g.lineTo(w / 2 + 8, h / 2); g.stroke();
  }, { srgb: true });
  DOOR = {
    deep: new THREE.MeshBasicMaterial({ map: deep, name: 'kt_door_deep' }),
    reveal: std({ color: '#4a4c44', roughness: 1, name: 'kt_door_reveal' }),
    glyph: new THREE.MeshStandardMaterial({ color: '#2a3440', emissive: '#9ad0ff', emissiveIntensity: 1.3, emissiveMap: glyph, map: glyph, transparent: true, depthWrite: false, roughness: 0.8, name: 'kt_door_glyph' }),
    flag: std({ color: '#8a8c7e', roughness: 0.95, flatShading: true, name: 'kt_door_flag' }),
  };
  return DOOR;
}
function stacksDoor(x, z) {
  const M = mats(), D = doorMats(), g = new THREE.Group(); g.position.set(x, 0, z);
  // the reveal: jambs and soffit lining the opening right through the wall, the dark way down at its back
  for (const sx of [-0.47, 0.47]) box(g, D.reveal, 0.06, 2.1, 0.9, sx, 1.05, -0.02);
  box(g, D.reveal, 1.0, 0.06, 0.9, 0, 2.12, -0.02);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 2.12), D.deep); back.position.set(0, 1.06, -0.44); g.add(back);
  // the frame: stepped pilasters proud of the wall, plinths, a heavy lintel, a keystone, a cornice
  for (const sx of [-1, 1]) {
    box(g, M.stone, 0.36, 2.3, 1.05, sx * 0.66, 1.15, 0.06);
    box(g, M.stone, 0.22, 2.1, 0.2, sx * 0.88, 1.05, 0.5);
    box(g, M.cap, 0.5, 0.26, 0.4, sx * 0.74, 0.13, 0.42);
    box(g, M.cap, 0.44, 0.1, 0.32, sx * 0.74, 2.3, 0.5);
  }
  box(g, M.stone, 2.0, 0.46, 1.1, 0, 2.38, 0.06);
  box(g, M.cap, 2.2, 0.16, 1.24, 0, 2.69, 0.08);
  box(g, M.cap, 0.3, 0.3, 0.14, 0, 2.1, 0.63);   // keystone, proud of the lintel, under the glyph
  const gl = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.3), D.glyph); gl.position.set(0, 2.45, 0.615); g.add(gl);
  // threshold (worn, two treads falling in) and a flagged apron
  box(g, M.cap, 1.02, 0.08, 0.5, 0, 0.04, 0.45);
  box(g, D.reveal, 0.92, 0.06, 0.4, 0, -0.01, 0.0);
  const rr = seeded(7710);
  for (let i = 0; i < 9; i++) { const f = box(g, D.flag, rr.R(0.4, 0.6), 0.04, rr.R(0.35, 0.5), rr.R(-1.1, 1.1), 0.02, rr.R(0.85, 1.9)); f.rotation.y = rr.R(-0.25, 0.25); }
  // two small warm lamps on iron brackets either side
  for (const sx of [-1, 1]) {
    box(g, M.iron, 0.3, 0.05, 0.05, sx * 1.02, 1.9, 0.55);
    box(g, M.iron, 0.05, 0.3, 0.05, sx * 1.15, 1.76, 0.55);
    box(g, M.warm, 0.16, 0.22, 0.16, sx * 1.15, 1.74, 0.72);
    const c = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.14, 4), M.iron); c.rotation.y = Math.PI / 4; c.position.set(sx * 1.15, 1.92, 0.72); g.add(c);
  }
  // wet pages blown out of the mouth; moss on the cornice
  for (let i = 0; i < 4; i++) { const p = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.4), i % 2 ? M.paperWet : M.paper); p.rotation.set(-Math.PI / 2, 0, rr.R(0, 6.28)); p.position.set(rr.R(-0.5, 0.5), 0.05 + i * 0.004, rr.R(0.5, 1.4)); p.receiveShadow = true; g.add(p); }
  const v = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), M.moss); v.position.set(0.6, 2.76, 0.3); v.scale.set(1.8, 0.5, 1); g.add(v);
  const v2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), M.moss); v2.position.set(-0.86, 1.4, 0.6); v2.scale.set(0.5, 1.8, 0.5); g.add(v2);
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
    case 'kt_stacks_door': return { g: stacksDoor(x, z), lights: [{ pos: new THREE.Vector3(x, 2.0, z + 1.5), color: '#ffc78a', k: 1.1 }] };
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
export function tickTerrace3d(group, tick, now = 0) {
  const w = group && group.userData && group.userData.stacksWet;
  if (w) tickStacksWet(w, now);
  const h = group && group.userData && group.userData.terrace;
  if (!h) return;
  for (const kn of h.knots) {
    const k = rootAt(kn.gate, tick).k;
    kn.g.visible = k > 0.02;
    kn.g.scale.y = 0.6 * Math.max(0.05, k);
    kn.g.position.y = -0.4 * (1 - k);
  }
}

// ---------- the Sealed Stacks' standing water (s2polish 2026-11-29) ----------
// zone.wet3d = { sheen: '#rrggbb', puddles: 0..1, drips: n, films: [[x, y, w, h]] }. Cells come from the collision map ('~' water, '.' floor);
// nothing lands on a decor cell (shelves, pages, heaps), so the sheen and puddles only show on open, walkable floor.
let WET = null;
function wetMats(sheen) {
  if (WET) return WET;
  const N = waterNormal();
  const ring = canvasTex(64, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h); g.strokeStyle = 'rgba(255,255,255,1)'; g.lineWidth = 3;
    g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 4, 0, Math.PI * 2); g.stroke();
    g.globalAlpha = 0.45; g.lineWidth = 2; g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 14, 0, Math.PI * 2); g.stroke();
  });
  const off = (m) => { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; return m; };
  WET = {
    // a shallow film spreading out of a pool onto the floor: the pool's own grey-green, glossy, soft edged (the dot's
    // alpha), so a one-tile pool reads about two tiles across (dark stains read as dirt, not water: tried first)
    sheen: off(new THREE.MeshStandardMaterial({ color: sheen || '#4a5e58', roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.72, alphaMap: softDot(), depthWrite: false, normalMap: N, normalScale: new THREE.Vector2(0.3, 0.3), name: 'ss_wet_sheen' })),
    // a puddle on the aisle floor: the same water, a little clearer, catching the lamps
    puddle: off(new THREE.MeshStandardMaterial({ color: sheen || '#4a5e58', roughness: 0.06, metalness: 0.15, transparent: true, opacity: 0.55, alphaMap: softDot(), depthWrite: false, normalMap: N, normalScale: new THREE.Vector2(0.35, 0.35), name: 'ss_puddle' })),
    ring: new THREE.MeshBasicMaterial({ color: '#b8d0d0', map: ring, transparent: true, opacity: 0.5, depthWrite: false, name: 'ss_drip_ring' }),
  };
  return WET;
}
export function buildStacksWet(zone, group) {
  const cfg = zone && zone.wet3d;
  if (!cfg) return null;
  const W = zone.w, H = zone.h, col = zone.collision || [];
  const ch = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? '#' : (col[y] || '')[x] || '#');
  const busy = new Set();
  for (const d of zone.decor || []) busy.add(`${d.x},${d.y}`);
  const M = wetMats(cfg.sheen);
  const sheen = [], puddles = [], waterCells = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = ch(x, y);
    if (c === '~') { waterCells.push([x, y]); sheen.push([x + 0.5, y + 0.5, 2.2 + hsh(x, y, 30) * 0.8, 2.4 + hsh(x, y, 32) * 0.6, (hsh(x, y, 31) - 0.5) * 0.5]); continue; }
    if (c !== '.' || busy.has(`${x},${y}`)) continue;
    let nearW = false;
    for (let dy = -1; dy <= 1 && !nearW; dy++) for (let dx = -1; dx <= 1; dx++) if (ch(x + dx, y + dy) === '~') { nearW = true; break; }
    if (nearW) { if (hsh(x, y, 33) < 0.55) puddles.push([x + 0.5 + (hsh(x, y, 34) - 0.5) * 0.6, y + 0.5 + (hsh(x, y, 35) - 0.5) * 0.6, 0.6 + hsh(x, y, 36) * 0.5, 0.45 + hsh(x, y, 37) * 0.35, hsh(x, y, 38) * 6.28]); continue; }
    // the open aisle floor: a few puddles where the water has crept between the rows (never at a shelf's foot)
    const shelfBeside = ch(x - 1, y) === '#' || ch(x + 1, y) === '#' || ch(x, y - 1) === '#' || ch(x, y + 1) === '#';
    if (!shelfBeside && hsh(x, y, 39) < (cfg.puddles ?? 0.06)) puddles.push([x + 0.5, y + 0.5, 0.7 + hsh(x, y, 40) * 0.9, 0.5 + hsh(x, y, 41) * 0.6, hsh(x, y, 42) * 6.28]);
  }
  // films: shallow standing water laid over open floor where the brief wants it seen (the cross aisle between the lamps,
  // the Drip Stair), walkable, look only: overlapping soft sheets, one per cell, ragged at the edge
  const filmCells = [];
  for (const [fx, fy, fw, fh] of cfg.films || []) for (let y = fy; y < fy + fh; y++) for (let x = fx; x < fx + fw; x++) {
    if (ch(x, y) !== '.') continue;
    const edge = x === fx || y === fy || x === fx + fw - 1 || y === fy + fh - 1;
    if (edge && hsh(x, y, 43) < 0.35) continue;
    filmCells.push([x, y]);
    sheen.push([x + 0.5 + (hsh(x, y, 44) - 0.5) * 0.5, y + 0.5 + (hsh(x, y, 45) - 0.5) * 0.5, 1.8 + hsh(x, y, 46) * 0.8, 1.6 + hsh(x, y, 47) * 0.8, hsh(x, y, 48) * 6.28]);
  }
  const root = new THREE.Group(); root.name = 'stacks_wet';
  const plane = new THREE.PlaneGeometry(1, 1); plane.rotateX(-Math.PI / 2);
  const inst = (list, mat, yy) => {
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(plane, mat, list.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    list.forEach(([x, z, sx, sz, ry], i) => { q.setFromAxisAngle(up, ry); m4.compose(new THREE.Vector3(x, yy, z), q, new THREE.Vector3(sx, 1, sz)); im.setMatrixAt(i, m4); });
    im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.receiveShadow = true; root.add(im);
    return im;
  };
  inst(sheen, M.sheen, 0.012);
  inst(puddles, M.puddle, 0.018);
  // drip rings: a few spots on the pools where water falls from above, each ring spreading and fading in turn
  const drips = [];
  const dripCells = waterCells.concat(filmCells);
  const nd = Math.min(cfg.drips ?? 10, dripCells.length);
  for (let i = 0; i < nd; i++) {
    const [x, y] = dripCells[Math.floor(hsh(i, nd, 51) * dripCells.length)];
    const m = new THREE.Mesh(plane, M.ring.clone()); m.position.set(x + 0.5 + (hsh(i, 1, 52) - 0.5) * 0.4, 0.05, y + 0.5 + (hsh(i, 2, 53) - 0.5) * 0.3); m.renderOrder = 2; root.add(m);
    drips.push({ m, period: 1.6 + hsh(i, 3, 54) * 1.8, phase: hsh(i, 4, 55) });
  }
  group.add(root);
  const h = { root, drips, n: { sheen: sheen.length, puddles: puddles.length, drips: drips.length } };
  group.userData.stacksWet = h;
  return h;
}
function tickStacksWet(h, now) {
  for (const d of h.drips) {
    const t = ((now / d.period) + d.phase) % 1;
    const s = 0.12 + t * 0.85;
    d.m.scale.set(s, 1, s);
    d.m.material.opacity = 0.55 * (1 - t) * (1 - t);
  }
}
