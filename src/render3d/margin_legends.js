// The List-Writer's Scriptorium legendaries' looks (stage 4 brief section 5 and still 5, approved by default 2026-11-30;
// lane s4legend). Code-built from primitives and canvas textures (Style B, no packs, no downloads), the way legend_kit.js
// builds the first five. legend_kit.js dressLegend calls dressMarginLegend for these five ids (its one branch); gear.js
// leaves out the plain off-hand prop when one of the three off-hand pieces is worn, and the helm, hood and hair under the
// Surveyor's Brim. Render only: nothing here reaches the sim.
//
//   margin_door      Warden, off hand (shield): a tall door-shield of pale wood ruled like a page, iron straps, an
//                    orange rim. Idle tell: the iron ring knocker swings.
//   last_desk_lamp   Mender, off hand (bell): a brass reading lamp on a short chain, a green glass shade, a warm bulb.
//                    Idle tell: a warm pool of light on the ground and a mote falling from the bulb.
//   the_fair_copy    Scribe, off hand (book): an open ink-blue book floating above the hand, gold clasps, an orange
//                    ring under it. Idle tell: the book bobs and letters lift off its pages.
//   surveyors_brim   Wayfinder, head: a wide felt hat, an ink-blue band, a brass lens on an arm over one eye, a plumb
//                    bob on a cord. Idle tell: the lens glints and the bob sways.
//   penknife         Inkblade, main hand (dagger): a long blade cut like a pen nib, a gold slit, a bone grip.
//                    Idle tell: ink drips from the tip.
//
// Budgets (legend_kit.js, qa/tests/legend_looks.test.mjs and margin_legends.test.mjs): each idle tell is at most 3
// particles and moves on High; on Low it is a flat orange tint (userData.tint surfaces), nothing moving, no particles,
// no light pool. Readability (brief risk 9): the lamp and the book are drawn about twice the size of a hand prop, the
// lamp lights a pool on the ground round the Mender, and the book floats a hand's breadth above her hand.
import * as THREE from '../vendor/three/three.module.min.js';
import { radial, canvasTex, woodTex } from './textures.js';
import { seatBrim } from './helm_fit.js';   // fit3: the brim seated on the head

export const MARGIN_LEGENDS = Object.freeze(['margin_door', 'last_desk_lamp', 'the_fair_copy', 'surveyors_brim', 'penknife']);
const LEG = '#ff8a2a';                   // the legendary orange (legend_kit.js LEGEND_ORANGE), unchanged
const DOOR_TURN = 0.8;                   // the door's ruled face turned a little forward, so it reads from the front and behind
const BOOK_TILT = -1.0;                  // the Fair Copy's open pages turned toward whoever faces her (stills: flat, it read as a slab)
const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.7, ...o });
const castAll = (g) => { g.traverse((m) => { if (m.isMesh) m.castShadow = true; }); return g; };
const tinted = (m) => { m.userData.tint = true; return m; };

// ---------------------------------------------------------------- textures (canvas, cached)
let ruledTex = null, coverTex = null, poolTex = null;
/** A ruled page: pale vellum, blue rules, a red margin line and lines of tiny ink writing. */
function ruled() {
  if (ruledTex) return ruledTex;
  ruledTex = canvasTex(128, 192, (g, w, h) => {
    g.fillStyle = '#ddd2b4'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(40,60,120,0.7)'; g.lineWidth = 2;
    for (let y = 22; y < h - 10; y += 12) { g.beginPath(); g.moveTo(14, y); g.lineTo(w - 10, y); g.stroke(); }
    g.strokeStyle = '#8a1a1a'; g.lineWidth = 3; g.beginPath(); g.moveTo(24, 6); g.lineTo(24, h - 6); g.stroke();
    g.fillStyle = 'rgba(20,24,50,0.85)';
    for (let y = 19; y < h - 20; y += 12) { let x = 30; while (x < w - 22) { const lw = 4 + ((x * 7 + y) % 13); g.fillRect(x, y - 4, lw, 2); x += lw + 4; } }
    g.fillStyle = '#8a1a1a'; g.fillRect(30, 8, 9, 11);                                      // a red capital
  });
  return ruledTex;
}
/** The Fair Copy's cover: ink-blue cloth with a gold rule round the edge. */
function cover() {
  if (coverTex) return coverTex;
  coverTex = canvasTex(64, 96, (g, w, h) => {
    g.fillStyle = '#1e2a58'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(${i % 2 ? '120,140,220' : '0,0,20'},0.08)`; g.fillRect((i * 37) % w, (i * 53) % h, 2, 2); }
    g.strokeStyle = '#d8b060'; g.lineWidth = 3; g.strokeRect(6, 6, w - 12, h - 12);
  });
  return coverTex;
}
/** The lamp's pool of light on the ground: warm in the middle, gone at the edge. */
function pool() {
  if (poolTex) return poolTex;
  poolTex = canvasTex(64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,214,140,0.85)'); gr.addColorStop(0.45, 'rgba(255,176,90,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  });
  return poolTex;
}

// ---------------------------------------------------------------- 1. The Margin Door (Warden, off hand)
/** A tall door-shield: pale wood, its face a ruled page, three iron straps, a round head, an orange rim behind, a ring knocker. */
export function marginDoor() {
  const g = new THREE.Group();
  const wood = std({ color: '#d0c4a6', map: woodTex('#c9bc9a'), roughness: 0.85 });
  const iron = std({ color: '#2a2a30', metalness: 0.7, roughness: 0.45 });
  const brass = std({ color: '#c8a050', metalness: 0.8, roughness: 0.3 });
  const face = std({ map: ruled(), roughness: 0.9, emissive: LEG, emissiveIntensity: 0.04 });
  const slab = tinted(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.82, 0.05), wood)); g.add(slab);
  const page = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.74), face); page.position.z = 0.027; g.add(page);
  const arch = tinted(new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.05, 16, 1, false, -Math.PI / 2, Math.PI), wood));
  arch.rotation.x = Math.PI / 2; arch.rotation.z = Math.PI / 2; arch.position.y = 0.41; g.add(arch);
  for (const y of [-0.3, 0.0, 0.3]) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.53, 0.04, 0.065), iron); s.position.y = y; g.add(s); }
  // the orange rim: a thin frame round the door's edge (sides, foot and the round head), so the back reads as wood
  const rimMat = std({ color: LEG, emissive: LEG, emissiveIntensity: 0.45 });
  for (const [w, h, x, y] of [[0.03, 0.84, -0.265, -0.01], [0.03, 0.84, 0.265, -0.01], [0.56, 0.03, 0, -0.425]]) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.064), rimMat); r.position.set(x, y, 0); r.userData.keepColor = true; g.add(r);
  }
  const rimArch = new THREE.Mesh(new THREE.TorusGeometry(0.265, 0.016, 6, 20, Math.PI), rimMat); rimArch.position.set(0, 0.41, 0); rimArch.userData.keepColor = true; g.add(rimArch);
  // the back: three planks' seams and two battens, so the door reads as a door from behind too
  const back = std({ color: '#b8aa88', map: woodTex('#b3a481'), roughness: 0.9 });
  const backFace = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 0.8), back); backFace.rotation.y = Math.PI; backFace.position.z = -0.026; g.add(backFace);
  for (const y of [-0.2, 0.22]) { const bt = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.02), std({ color: '#8a7a5a', roughness: 0.9 })); bt.position.set(0, y, -0.035); g.add(bt); }
  const knock = new THREE.Group(); knock.position.set(0, 0.12, 0.06); g.add(knock);       // hung from a brass boss
  const boss = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), brass); knock.add(boss);
  const ring = tinted(new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.013, 8, 18), iron)); ring.position.y = -0.065; knock.add(ring);
  Object.assign(g.userData, { legend: 'margin_door', knock });
  return castAll(g);
}

// ---------------------------------------------------------------- 2. The Last Desk Lamp (Mender, off hand)
/** A brass reading lamp hung on a short chain: a ring to hold, the chain, a green glass shade, a warm bulb under it. */
export function lastDeskLamp() {
  const g = new THREE.Group();
  const brass = std({ color: '#c8a050', metalness: 0.8, roughness: 0.3 });
  const green = std({ color: '#2f7050', roughness: 0.25, transparent: true, opacity: 0.94, emissive: '#2a8a54', emissiveIntensity: 0.8, side: THREE.DoubleSide });
  const grip = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.006, 6, 14), brass); g.add(grip);
  const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.08, 4), brass); chain.position.y = -0.07; g.add(chain);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.03, 0.04, 10), brass); cap.position.y = -0.12; g.add(cap);
  const shade = tinted(new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.1, 18, 1, true), green)); shade.position.y = -0.18; g.add(shade);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.008, 5, 20), brass); lip.rotation.x = Math.PI / 2; lip.position.y = -0.23; g.add(lip);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 10), new THREE.MeshStandardMaterial({ color: '#fff2cc', emissive: '#ffc060', emissiveIntensity: 3.0 }));
  bulb.position.y = -0.215; bulb.userData.keepColor = true; g.add(bulb);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: radial('rgba(255,236,190,0.9)', 'rgba(255,170,70,0.3)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  halo.scale.setScalar(0.4); halo.position.y = -0.22; g.add(halo);
  Object.assign(g.userData, { legend: 'last_desk_lamp', bulb, halo });
  castAll(g); bulb.castShadow = false;
  return g;
}

// ---------------------------------------------------------------- 3. The Fair Copy (Scribe, off hand)
/** An open book floating above the hand: ink-blue boards, ruled pages, gold clasps, an orange ring under it. */
export function fairCopy() {
  const g = new THREE.Group();
  const board = std({ map: cover(), roughness: 0.6, emissive: LEG, emissiveIntensity: 0.03 });
  const gold = std({ color: '#d0a850', metalness: 0.85, roughness: 0.3 });
  const pages = std({ map: ruled(), roughness: 0.9, side: THREE.DoubleSide, emissive: '#fff2d0', emissiveIntensity: 0.03 });
  const book = new THREE.Group(); book.position.y = 0.22; book.rotation.x = BOOK_TILT; g.add(book);   // tipped up toward the viewer, like a lectern
  for (const s of [-1, 1]) {
    const c = tinted(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.012, 0.28), board)); c.position.set(s * 0.1, 0, 0); c.rotation.z = -s * 0.2; book.add(c);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.185, 0.265), pages); p.rotation.x = -Math.PI / 2; p.rotation.y = -s * 0.2; p.position.set(s * 0.095, 0.014, 0); book.add(p);
    const cl = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.016, 0.06), gold); cl.position.set(s * 0.205, -0.002, 0); cl.rotation.z = -s * 0.2; book.add(cl);
  }
  const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.28, 6), gold); spine.rotation.x = Math.PI / 2; spine.position.y = -0.006; book.add(spine);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.008, 6, 28), std({ color: LEG, emissive: LEG, emissiveIntensity: 1.3 }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.08; ring.userData.keepColor = true; g.add(ring);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: radial('rgba(200,215,255,0.3)', 'rgba(120,150,255,0.1)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  glow.scale.setScalar(0.42); glow.position.y = -0.04; book.add(glow);
  Object.assign(g.userData, { legend: 'the_fair_copy', book, ring });
  return castAll(g);
}

// ---------------------------------------------------------------- 4. The Surveyor's Brim (Wayfinder, head)
/** A wide felt hat: brim, crown, an ink-blue band with an orange pin, a brass lens on an arm over the right eye, and a
 *  plumb bob on a cord from the brim at the back left. */
export function surveyorsBrim() {
  const g = new THREE.Group();
  const felt = std({ color: '#4a4030', roughness: 0.95 }), band = std({ color: '#1e2a58', roughness: 0.7 });
  const brass = std({ color: '#c8a050', metalness: 0.85, roughness: 0.25 });
  // fit3: the brim is a ring and the crown and band are open below (closed discs cut through the skull once the hat
  // sits on the head: helm_fit.js seatBrim)
  const ring = [[0.112, -0.009], [0.28, -0.009], [0.27, 0.009], [0.112, 0.009], [0.112, -0.009]].map(([r, y]) => new THREE.Vector2(r, y));
  const brim = tinted(new THREE.Mesh(new THREE.LatheGeometry(ring, 28), felt)); brim.position.y = 0.02; g.add(brim);
  const crown = tinted(new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.125, 0.13, 20, 1, true), felt)); crown.position.y = 0.09; g.add(crown);
  const dent = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), felt); dent.scale.y = 0.25; dent.position.y = 0.155; g.add(dent);
  const b = new THREE.Mesh(new THREE.CylinderGeometry(0.127, 0.127, 0.032, 20, 1, true), band); b.position.y = 0.045; g.add(b);
  const pin = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.032, 0.012), std({ color: LEG, emissive: LEG, emissiveIntensity: 0.9 })); pin.position.set(0, 0.048, 0.128); pin.userData.keepColor = true; g.add(pin);
  // the brass lens on an arm over the right eye
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.09, 0.01), brass); arm.position.set(0.075, -0.025, 0.165); arm.rotation.z = 0.25; g.add(arm);
  const lens = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.007, 6, 16), brass); lens.position.set(0.058, -0.078, 0.19); g.add(lens);
  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.03, 16), new THREE.MeshStandardMaterial({ color: '#c8e0ff', emissive: '#8ab8ff', emissiveIntensity: 0.5, transparent: true, opacity: 0.75 }));
  glass.position.set(0.058, -0.078, 0.191); glass.userData.keepColor = true; g.add(glass);
  // the plumb bob: a cord from the brim's edge at the back left, a brass cone at its end
  const bobPivot = new THREE.Group(); bobPivot.position.set(-0.19, 0.012, -0.12); g.add(bobPivot);
  const line = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.15, 3), band); line.position.y = -0.075; bobPivot.add(line);
  const bob = tinted(new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.045, 8), brass)); bob.rotation.x = Math.PI; bob.position.y = -0.165; bobPivot.add(bob);
  Object.assign(g.userData, { legend: 'surveyors_brim', bobPivot, glass, lens, arm });
  return castAll(g);
}

// ---------------------------------------------------------------- 5. The Penknife (Inkblade, main hand)
/** A long blade cut like a pen nib (a gold slit and a breather hole), a gold ferrule and a bone grip. */
export function penknife() {
  const g = new THREE.Group();
  const steel = std({ color: '#262a3c', metalness: 0.9, roughness: 0.22, emissive: LEG, emissiveIntensity: 0.06 });
  const gold = std({ color: '#d0a850', metalness: 0.85, roughness: 0.3 });
  const L = 0.42;
  const shape = new THREE.Shape();
  shape.moveTo(-0.034, 0); shape.lineTo(0.034, 0); shape.quadraticCurveTo(0.038, L * 0.55, 0.0, L); shape.quadraticCurveTo(-0.038, L * 0.55, -0.034, 0);
  const blade = tinted(new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.004, bevelSegments: 1 }), steel));
  blade.position.set(0, 0.022, -0.003); g.add(blade);
  const slit = new THREE.Mesh(new THREE.BoxGeometry(0.005, L * 0.5, 0.016), gold); slit.position.set(0, 0.022 + L * 0.66, 0); g.add(slit);
  const hole = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.0035, 6, 12), gold); hole.position.set(0, 0.022 + L * 0.38, 0); g.add(hole);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.15, 8), std({ color: '#e0d4b6', roughness: 0.7 })); grip.position.y = -0.06; g.add(grip);
  const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.024, 10), gold); ferrule.position.y = 0.012; g.add(ferrule);
  const tip = new THREE.Object3D(); tip.position.y = 0.022 + L; g.add(tip);
  Object.assign(g.userData, { legend: 'penknife', tip });
  return castAll(g);
}

// ---------------------------------------------------------------- dressing
/** Mark a socket as the off-hand (gear.js seatStow hides what it holds in the chair sit). */
function offHand(ch, s) { s.userData.offHand = true; (ch.offHand || (ch.offHand = [])).push(s); return s; }

/**
 * legend_kit.js dressLegend's branch for the five scriptorium ids: the piece on the body, its light, its idle tell.
 * kit = { low, wield, upright, layer, tell(id, particles, moving), motes, flatTint } from legend_kit.js.
 */
export function dressMarginLegend(id, ch, out, kit) {
  const { low, wield, upright, layer, tell, motes, flatTint } = kit;
  if (id === 'margin_door') {
    const d = marginDoor(); d.scale.setScalar(1.05);
    const s = offHand(ch, ch.socket('lowerarm_l', { pos: [0.0, 0.16, 0.0] })); s.add(d); d.rotation.set(0, Math.PI + DOOR_TURN, 0);
    out.lights.push({ obj: d, color: LEG, k: 0.6 });
    if (low) { flatTint(d); tell(id, 0, false); return; }
    ch.fx.push((dt, c, now) => { d.userData.knock.rotation.x = Math.sin(now * 1.7) * 0.4; d.userData.knock.rotation.z = Math.sin(now * 1.1) * 0.12; });
    tell(id, 0, true);
  } else if (id === 'last_desk_lamp') {
    const l = lastDeskLamp(); l.scale.setScalar(2.0);
    const s = offHand(ch, wield(ch, l, 'R', { pos: [0.03, 0.06, 0.03], rot: [0, 0, 0] })); upright(ch, s, 0);
    out.lights.push({ obj: l.userData.bulb, color: '#ffc870', k: 3.0, lantern: true });
    if (low) { flatTint(l); l.userData.halo.visible = false; tell(id, 0, false); return; }
    // the pool: a warm disc on the ground round her (not a particle; one transparent plane, High and Medium only)
    const p = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4), new THREE.MeshBasicMaterial({ map: pool(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55 }));
    p.rotation.x = -Math.PI / 2; p.position.set(0.15, 0.03, 0.1); p.renderOrder = 2; p.userData.legendPool = true; ch.o.add(p);
    const m = motes(l.userData.bulb, layer, { n: 1, color: '#ffe2a0', size: 0.07, vel: [0, -0.3, 0], spread: 0.01, life: 2.0, fade: [0.1, 0.45], seed: 41 });
    ch.fx.push((dt, c, now) => { const k = 0.5 + 0.06 * Math.sin(now * 2.3); p.material.opacity = k; l.userData.halo.scale.setScalar(0.38 + 0.04 * Math.sin(now * 2.3)); m.step(dt); });
    tell(id, m.count, true);
  } else if (id === 'the_fair_copy') {
    const b = fairCopy(); b.scale.setScalar(1.7);
    const s = offHand(ch, wield(ch, b, 'R', { pos: [0.02, 0.06, 0.0], rot: [0, 0, 0] })); upright(ch, s, 0);
    out.lights.push({ obj: b.userData.book, color: '#9ab8ff', k: 0.6 });
    if (low) { flatTint(b); tell(id, 0, false); return; }
    const m = motes(b.userData.book, layer, { n: 3, color: '#24308a', blend: 'normal', size: 0.065, vel: [0, 0.32, 0], spread: 0.09, life: 1.5, fade: [0.15, 0.45], seed: 42 });
    ch.fx.push((dt, c, now) => { b.userData.book.position.y = 0.22 + Math.sin(now * 2.0) * 0.025; b.userData.ring.rotation.z = now * 0.8; m.step(dt); });
    tell(id, m.count, true);
  } else if (id === 'surveyors_brim') {
    const h = surveyorsBrim(); ch.socket('Head', { pos: seatBrim(h, kit.headFit) }).add(h);   // fit3: seated on the head
    h.traverse((m) => { if (m.isMesh && !out.gearMats.includes(m.material)) out.gearMats.push(m.material); });
    if (low) { flatTint(h, 0.5); tell(id, 0, false); return; }
    ch.fx.push((dt, c, now) => {
      h.userData.bobPivot.rotation.z = Math.sin(now * 1.6) * 0.3; h.userData.bobPivot.rotation.x = Math.sin(now * 1.1) * 0.12;
      const gl = Math.max(0, Math.sin(now * 0.9)) ** 12;                   // a glint every few seconds
      h.userData.glass.material.emissiveIntensity = 0.45 + 2.2 * gl;
    });
    tell(id, 0, true);
  } else if (id === 'penknife') {
    const k = penknife(); wield(ch, k, 'R');
    out.lights.push({ obj: k, color: LEG, k: 0.7 });
    if (low) { flatTint(k); tell(id, 0, false); return; }
    const m = motes(k.userData.tip, layer, { n: 2, color: '#0a0c1c', blend: 'normal', size: 0.045, vel: [0, -0.6, 0], spread: 0.004, life: 1.1, fade: [0.05, 0.4], seed: 43 });
    ch.fx.push((dt) => m.step(dt));
    tell(id, m.count, true);
  }
}
