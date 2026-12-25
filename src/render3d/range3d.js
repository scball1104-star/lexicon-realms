// The training range's fight picture in 3D (range3d lane, 2026-12-18; Scott: "Make sure the full graphic 3d option is
// available too"). When the game runs the 3D renderer, the range's stage is this: the player's real 3D hero (the same
// body, look and gear the creation screen's turntable builds, turntable.js heroBody), training dummies built from
// primitives where the engine stands them, the area rings on the ground at their real size, the hero's swing or cast
// when a skill lands, and the damage numbers on a 2D layer over it, still tapped for their math.
//
//   const st = createStage3D({ kit, g, onPick, iconOf })   kit: renderer3d.js kit3d ({ L, items, quality })
//   st.el  st.set(state, view)  st.clear(view)  st.draw(dt, held)  st.rings  st.dev  st.lost  st.dispose()
//   view: { cls, look, target, spot, equip, app }   (range_ui.js view(); the flat stage reads the same)
//
// Its own small WebGL canvas and scene (not the game's): the range is an HTML panel, so the game's canvas cannot show
// through it, and this way nothing of it runs while the range is closed or the flat view is picked (draw is never called).
// It shares the game's loader (models, textures and clips already in memory) and draws with its own renderer; dispose()
// frees the context. Reduced motion: the idle pose holds still, the dummies do not rock and the numbers do not drift;
// a swing or a cast still shows, as on the flat stage. Where things go is range3d_plan.js (pure, tested).
import * as THREE from '../vendor/three/three.module.min.js';
import { RoomEnvironment } from '../vendor/three/addons/environments/RoomEnvironment.js';
import { heroBody } from './turntable.js';
import { heroSpec, lightPos } from './gear.js';
const LP = new THREE.Vector3();   // visuals4: the body's place, for lightPos
import { LR_COMBAT_IDLE, attackClipFor, castClipFor, releaseClipFor } from './anim_clips.js';
import { whole } from '../ui/range_parts.js';
import { m, defaultPlace, dummyPlaces, heroYaw, ringShape, ringLabelAt, dashMask, frameStage, heroMove } from './range3d_plan.js';

const OFF = [-34, 6, 36, -12, 24, -40, 14];
const RING_LIFE = 1.4;               // seconds a ring stays (the flat stage's own)
const COMBAT_IDLE = { warden: 'Sword_Idle', mender: 'Idle_Torch_Loop', scribe: 'Spell_Simple_Idle_Loop', wayfinder: 'Pistol_Aim_Neutral', inkblade: 'Crouch_Idle_Loop' };   // actors.js CLASS_COMBAT
const SWING_LIB = { warden: 'Sword_Attack', inkblade: 'Punch_Jab', wayfinder: 'Pistol_Shoot' };
const COL = { wood: '#7a5634', bar: '#8a6a40', straw: '#b8955a', light: '#e2d3ad', red: '#9a2f22', rope: '#5e3f1c', gold: '#e8b84a', hit: '#ffb347', miss: '#f3ead2', zone: '#c9a6f0' };

/** The grass under the yard: the flat stage's own greens, softened for a 3D ground. */
function grassTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const k = c.getContext('2d');
  k.fillStyle = '#39503a'; k.fillRect(0, 0, 256, 256);
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
    const r = ((i * 73856093 ^ j * 19349663) >>> 0) % 9;
    if (r < 3) { k.globalAlpha = 0.45; k.filter = 'blur(8px)'; k.fillStyle = ['#3f5940', '#354a37', '#445f43'][r]; k.fillRect(i * 32 - 4, j * 32 - 4, 40, 40); }
    k.globalAlpha = 1; k.filter = 'none';
  }
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
    const r = ((i * 73856093 ^ j * 19349663) >>> 0) % 9;
    if (r === 5 || r === 7) { k.fillStyle = '#5f7f55'; k.fillRect(i * 32 + 10, j * 32 + 16, 2, 6); k.fillRect(i * 32 + 16, j * 32 + 14, 2, 8); k.fillRect(i * 32 + 22, j * 32 + 18, 2, 5); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

/** The parts every dummy shares (one geometry and material each, freed in dispose). */
function dummyKit() {
  const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, ...o });
  const M = { wood: mat(COL.wood), bar: mat(COL.bar), straw: mat(COL.straw, { roughness: 1 }), light: mat(COL.light, { roughness: 1 }), red: mat(COL.red, { roughness: 0.8 }), rope: mat(COL.rope), gold: mat(COL.gold, { metalness: 0.7, roughness: 0.35 }) };
  const G = {
    post: new THREE.CylinderGeometry(0.05, 0.06, 1.1, 8).translate(0, 0.55, 0),
    foot: new THREE.BoxGeometry(0.62, 0.08, 0.12).translate(0, 0.04, 0),
    bar: new THREE.BoxGeometry(0.86, 0.08, 0.08),
    arm: new THREE.CylinderGeometry(0.075, 0.085, 0.3, 8).rotateZ(Math.PI / 2),
    body: new THREE.CylinderGeometry(0.21, 0.24, 0.6, 12),
    band: new THREE.TorusGeometry(0.225, 0.018, 6, 20).rotateX(Math.PI / 2),
    head: new THREE.SphereGeometry(0.16, 14, 10),
    disc: new THREE.CylinderGeometry(0.15, 0.15, 0.02, 20).rotateX(Math.PI / 2),
    ring: new THREE.CylinderGeometry(0.1, 0.1, 0.024, 20).rotateX(Math.PI / 2),
    bull: new THREE.CylinderGeometry(0.045, 0.045, 0.028, 14).rotateX(Math.PI / 2),
    spike: new THREE.ConeGeometry(0.035, 0.14, 6),
    crown: new THREE.TorusGeometry(0.11, 0.022, 6, 16).rotateX(Math.PI / 2),
  };
  return { M, G };
}
/** A training dummy at scale 1: a post on a foot, a crossbar with straw arms, a straw body with rope bands and a red
 *  and white target disc on its chest, a straw head; the boss dummy wears a gold crown. Front is +z. Top at DUMMY_H. */
function makeDummy({ M, G }, boss) {
  const o = new THREE.Group(), add = (g, mt, x, y, z) => { const e = new THREE.Mesh(g, mt); e.position.set(x, y, z); e.castShadow = true; e.receiveShadow = true; o.add(e); return e; };
  add(G.foot, M.wood, 0, 0, 0); add(G.foot, M.wood, 0, 0, 0).rotation.y = Math.PI / 2;
  add(G.post, M.wood, 0, 0, 0);
  add(G.bar, M.bar, 0, 1.08, 0);
  add(G.arm, M.straw, -0.34, 1.08, 0); add(G.arm, M.straw, 0.34, 1.08, 0);
  add(G.body, M.straw, 0, 1.0, 0);
  add(G.band, M.rope, 0, 0.8, 0); add(G.band, M.rope, 0, 1.2, 0);
  add(G.disc, M.red, 0, 1.02, 0.225); add(G.ring, M.light, 0, 1.02, 0.228); add(G.bull, M.red, 0, 1.02, 0.231);
  add(G.head, M.straw, 0, 1.46, 0);
  if (boss) { add(G.crown, M.gold, 0, 1.6, 0); for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; add(G.spike, M.gold, Math.cos(a) * 0.1, 1.67, Math.sin(a) * 0.1); } }
  return o;
}

export function createStage3D({ kit, g, onPick, iconOf }) {
  const { L, items = null, quality = {} } = kit;
  const low = !!quality.low, shadows = !!quality.shadows;
  const still = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const el = document.createElement('div');
  el.className = 'stage s3d';
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', 'Your hero in 3D and the target dummies, with a ring on the ground for each area skill that lands. The last hits are also listed below.');
  el.style.position = 'relative'; el.style.overflow = 'hidden'; el.style.background = '#1b2333';
  const glc = document.createElement('canvas'), ov = document.createElement('canvas');
  for (const c of [glc, ov]) { c.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;display:block;'; el.append(c); }
  glc.setAttribute('aria-hidden', 'true'); ov.setAttribute('aria-hidden', 'true');
  const renderer = new THREE.WebGLRenderer({ canvas: glc, antialias: !low, powerPreference: 'default' });   // throws: the caller keeps the flat stage
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = shadows; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const dev = { built: 0, sig: null, building: false, frames: 0, dummies: 0, rings: 0, failed: null, cam: null, move: 'idle', clip: null, pops: [] };
  let lost = false;
  glc.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; });

  // ---- the yard
  const scene = new THREE.Scene();
  const SKY = new THREE.Color('#1d2738');
  scene.background = SKY; scene.fog = new THREE.Fog(SKY, 16, 42);
  { const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.25; pm.dispose(); }
  scene.add(new THREE.HemisphereLight('#c8d0ff', '#3a2e22', 1.1));
  const sun = new THREE.DirectionalLight('#fff2dc', 2.4);
  sun.castShadow = shadows; sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);
  const rim = new THREE.DirectionalLight('#9fb4ff', 0.9); scene.add(rim);
  const lamp = new THREE.PointLight('#ffc46b', 0, 3, 2); scene.add(lamp);    // a mender's lantern, a glowing blade
  const grass = grassTexture(); grass.repeat.set(20, 20);
  const groundMat = new THREE.MeshStandardMaterial({ map: grass, roughness: 1 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2), groundMat); ground.receiveShadow = true; scene.add(ground);
  const yardMat = new THREE.MeshStandardMaterial({ color: '#6a5a40', roughness: 1, transparent: true, opacity: 0.55, depthWrite: false });
  const yard = new THREE.Mesh(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), yardMat); yard.position.y = 0.004; yard.receiveShadow = true; yard.renderOrder = 1; scene.add(yard);
  const fence = new THREE.Group(); scene.add(fence);
  const fenceMat = new THREE.MeshStandardMaterial({ color: '#5e4630', roughness: 0.95 });
  const fencePost = new THREE.BoxGeometry(0.12, 0.9, 0.12).translate(0, 0.45, 0), fenceRail = new THREE.BoxGeometry(1, 0.08, 0.06);
  let fenceKey = '';
  const DK = dummyKit();
  const dummies = []; let dummyKey = '';
  const cam = new THREE.PerspectiveCamera(30, 2, 0.1, 80);
  const holder = new THREE.Group(); scene.add(holder);

  // ---- the engine's picture
  let S = null, V = null, pops = [], swing = 0, rings = [], seen = new Set(), place = null, zoneKey = '', zones = null;
  const ringMats = new Map();   // colour + kind -> material (shared, freed in dispose)
  const ringMat = (col, fill) => { const key = col + (fill ? 'f' : 'l'); if (!ringMats.has(key)) ringMats.set(key, new THREE.MeshBasicMaterial({ color: col, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, opacity: fill ? 0.16 : 1 })); return ringMats.get(key); };
  /** A ring's shape on the ground: the fan fill and the outline as a flat strip (dashed when it hit nothing). */
  function ringMesh(r, col, { fill = true, dashed = false, width = 0.07, y = 0.02 } = {}) {
    const { cx, cy, pts } = ringShape(r), o = new THREE.Group();
    if (fill) {
      const pos = [];
      for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; pos.push(m(cx), y, m(cy), m(b[0]), y, m(b[1]), m(a[0]), y, m(a[1])); }
      const gf = new THREE.BufferGeometry(); gf.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const f = new THREE.Mesh(gf, ringMat(col, true).clone()); f.renderOrder = 2; o.add(f); o.userData.fill = f;
    }
    const on = dashMask(pts, dashed), pos = [], w = width / 2;
    for (let i = 0; i < pts.length; i++) {
      if (!on[i]) continue;
      const a = pts[i], b = pts[(i + 1) % pts.length], ax = m(a[0]), az = m(a[1]), bx = m(b[0]), bz = m(b[1]);
      const L2 = Math.hypot(bx - ax, bz - az) || 1, nx = (-(bz - az) / L2) * w, nz = ((bx - ax) / L2) * w;
      pos.push(ax - nx, y + 0.003, az - nz, bx - nx, y + 0.003, bz - nz, bx + nx, y + 0.003, bz + nz, ax - nx, y + 0.003, az - nz, bx + nx, y + 0.003, bz + nz, ax + nx, y + 0.003, az + nz);
    }
    const gl = new THREE.BufferGeometry(); gl.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const l = new THREE.Mesh(gl, ringMat(col, false).clone()); l.renderOrder = 3; o.add(l); o.userData.line = l;
    return o;
  }
  const freeGroup = (o) => { if (!o) return; if (o.parent) o.parent.remove(o); o.traverse((x) => { if (x.isMesh) { x.geometry.dispose(); x.material.dispose(); } }); };

  // ---- the hero: built as the turntable builds it, on demand and in the background
  let body = null, want = null, building = null, acts = new Map(), cur = null, curName = null, onceT = 0, jab = { lrCombo: 0, lrComboT: null }, wasCast = 0;
  const specOf = (v) => ({ cls: v.cls, look: v.look || 0, equip: v.equip || {}, app: v.app || null });
  function free(b) {
    if (!b) return;
    holder.remove(b.ch.o); if (b.local.parent) b.local.parent.remove(b.local);
    b.ch.mixer.stopAllAction();
    for (const x of b.ch.mats) x.dispose();
    b.local.traverse((x) => { if (x.isMesh || x.isPoints) { x.geometry.dispose(); x.material.dispose(); } });
  }
  function ask(v) {
    const st = specOf(v), sig = heroSpec(st.cls, st.look, st.equip, items, st.app).sig;
    want = sig;
    if (building || (body && body.sig === sig)) return;
    dev.building = true;
    building = heroBody(L, st, { items, quality, sig }).then(async (b) => {
      // compile its shaders before it shows, so the first frame with it does not stall the page
      try { if (!gone && renderer.compileAsync) await renderer.compileAsync(b.ch.o, cam, scene); } catch { /* compiled on first draw instead */ }
      building = null; dev.building = false;
      if (gone || b.sig !== want) { free(b); return; }
      free(body); body = b; dev.sig = b.sig; dev.built++;
      acts = new Map(); cur = null; curName = null;
      holder.add(b.ch.o); scene.add(b.local);
      play(idleName(), { now: true });
    }).catch((err) => { building = null; dev.building = false; want = null; dev.failed = String(err && err.message || err); console.warn('Lexicon Realms 3D: range hero', err); });
  }
  const has = (n) => !!(n && body && act(n));
  function act(n) {
    if (!acts.has(n)) { const c = body.ch.clip(n); acts.set(n, c ? body.ch.mixer.clipAction(c) : null); }
    return acts.get(n);
  }
  const idleName = () => { if (body.idle === undefined) { const c = body.spec.cls; body.idle = [LR_COMBAT_IDLE[c], COMBAT_IDLE[c], 'Idle_Loop'].find(has) || null; } return body.idle; };
  /** Cross-fade to a clip; once: play it through and hold its last frame until the next pick. */
  function play(n, { once = false, ts = 1, hold = false, now = false } = {}) {
    if (!n) return false;
    const a = act(n);
    if (!a) return false;
    if (cur === a && !once) return true;
    a.reset(); a.enabled = true; a.setEffectiveTimeScale(ts); a.setEffectiveWeight(1);
    a.setLoop(once || hold ? THREE.LoopOnce : THREE.LoopRepeat, once || hold ? 1 : Infinity); a.clampWhenFinished = once || hold;
    a.play();
    if (cur && cur !== a && !now) cur.crossFadeTo(a, 0.1, false); else if (cur && cur !== a) cur.stop();
    cur = a; curName = n; onceT = once ? a.getClip().duration / ts : 0;
    dev.clip = n;
    return true;
  }
  function animate(dt, now) {
    if (!body) { blow = false; return; }
    const c = body.spec.cls, hero = S && S.hero, move = heroMove(hero, swing);
    dev.move = move;
    if (onceT > 0) onceT -= dt;
    if (move === 'dead') { if (curName !== 'Death01') play('Death01', { hold: true }); }
    else if (blow) {
      // a fresh blow (a hit that was not over time or a summon's): the class's own cut, a shot after a cast, or the
      // library's; a blow that lands while the last one is still early in its swing does not restart it
      // (visuals3: a Mender's or a Scribe's auto, no cast before it: its own staff or quill blow, as in the game)
      const lr = c === 'warden' || c === 'inkblade' ? attackClipFor(c, swingSkill, jab, now, !!body.ch.twoHand)
        : ((c === 'mender' || c === 'scribe') && !(wasCast > 0) && attackClipFor(c, swingSkill, jab, now)) || releaseClipFor(c, wasCast > 0);
      const n = [lr, SWING_LIB[c], 'Spell_Simple_Shoot'].find(has);
      if (onceT <= 0.25 || curName !== n) play(n, { once: true, ts: 1.3 });
    } else if (move === 'cast') { wasCast = 0.5; const n = [castClipFor(c, 'cast'), c === 'wayfinder' ? 'Pistol_Aim_Neutral' : 'Spell_Simple_Idle_Loop'].find(has); if (curName !== n) play(n, { hold: n === 'LR_Bow_Draw' }); }
    else if (curName === 'Death01' || (onceT <= 0 && curName !== idleName())) play(idleName());
    blow = false;
    wasCast = Math.max(0, wasCast - dt);
    const idle = curName === idleName() && onceT <= 0;
    if (body.ch.twoHand) { const on = onceT > 0 || curName === 'Death01' ? 1 : 0, was = body.ch.armBusy || 0; body.ch.armBusy = was + (on - was) * Math.min(1, dt * 14); body.ch.oneHand = curName === 'Death01'; }   // greatbag: a cut leads the arms, the stance after it
    body.ch.mixer.update(still && idle ? 0 : dt);           // reduced motion: the idle pose holds; a swing still shows
    body.ch.applyPost();
    for (const f of body.ch.fx) { try { f(dt, body.ch, now); } catch { /* an effect that needs the world */ } }
    const l = body.lights[0];
    if (l && l.obj) { l.obj.updateMatrixWorld(true); lightPos(l, body.ch.o.getWorldPosition(LP), lamp.position); lamp.color.set(l.color); lamp.intensity = l.k * 0.6; } else lamp.intensity = 0;   // visuals4: lightPos (the staff's light off the face)
  }
  let swingSkill = null, gone = false, blow = false;

  // ---- the dummies, the yard and the fence follow the engine's place
  function placeDummies(P) {
    const D = dummyPlaces(P), key = D.map((d) => `${d.boss ? 'B' : 'd'}${d.k}`).join();
    if (key !== dummyKey) {
      dummyKey = key;
      for (const d of dummies) holder.remove(d.o);
      dummies.length = 0;
      for (const d of D) { const o = makeDummy(DK, d.boss); o.rotation.order = 'YXZ'; holder.add(o); dummies.push({ o, rock: 0, rockV: 0 }); }
      dev.dummies = dummies.length;
    }
    D.forEach((d, i) => { const x = dummies[i]; x.o.position.set(d.x, 0, d.z); x.o.scale.setScalar(d.k); x.o.rotation.y = d.yaw; x.d = d; });
    // the packed earth under the hero and the targets, and a fence behind them
    const xs = [m(P.hero.x), ...D.map((d) => d.x)], zs = [m(P.hero.y), ...D.map((d) => d.z)];
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    yard.position.set((x0 + x1) / 2, 0.004, (z0 + z1) / 2); yard.scale.set((x1 - x0) / 2 + 2.2, 1, (z1 - z0) / 2 + 1.8);
    const fk = `${Math.round(x0)},${Math.round(x1)},${Math.round(z0)}`;
    if (fk !== fenceKey) {
      fenceKey = fk;
      for (const c of [...fence.children]) fence.remove(c);
      const fz = Math.round(z0) - 3.2, a = Math.floor(x0) - 24, b = Math.ceil(x1) + 24;
      for (let x = a; x <= b; x += 1.8) { const p = new THREE.Mesh(fencePost, fenceMat); p.position.set(x, 0, fz); p.castShadow = true; fence.add(p); }
      for (const y of [0.42, 0.74]) { const r = new THREE.Mesh(fenceRail, fenceMat); r.scale.x = b - a; r.position.set((a + b) / 2, y, fz + 0.07); fence.add(r); }
    }
    return D;
  }
  /** Zones she put out (not pets): a dashed purple ring each, rebuilt when the set changes. */
  function placeZones(P) {
    const list = (P.objects || []).filter((o) => o.radius && !o.pet), key = JSON.stringify(list.map((o) => [o.x, o.y, o.radius]));
    if (key === zoneKey) return;
    zoneKey = key; freeGroup(zones); zones = new THREE.Group();
    for (const o of list) zones.add(ringMesh({ shape: 'circle', x: o.x, y: o.y, radius: o.radius, dx: 1, dy: 0 }, COL.zone, { fill: false, dashed: true, width: 0.05, y: 0.015 }));
    scene.add(zones);
  }

  // ---- the 2D layer over it: health bars, the numbers (tap one for its math), ring counts, the cast bar, summons
  const k = ov.getContext('2d');
  ov.addEventListener('click', (e) => {
    const r = ov.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let best = null, bd = 34;
    for (const f of pops) if (f.x != null) { const d = Math.hypot((f.x - x) * 0.7, f.y - 8 - y); if (d < bd) { bd = d; best = f; } }
    if (best) onPick(best.hit.id);
  });
  const v3 = new THREE.Vector3();
  let W = 0, H = 0;
  const toScreen = (x, y, z) => { v3.set(x, y, z).project(cam); return [(v3.x + 1) / 2 * W, (1 - v3.y) / 2 * H]; };

  function overlay(D, now) {
    const d = Math.min(2, window.devicePixelRatio || 1);
    k.setTransform(d, 0, 0, d, 0, 0); k.clearRect(0, 0, W, H);
    // health bars over the heads
    D.forEach((x, i) => {
      const hp = S && S.foes[i], share = hp ? hp.hp / hp.hpMax : 1, [sx, sy] = toScreen(x.x, x.h + 0.22, x.z), bw = Math.round((x.boss ? 54 : 36) * Math.min(1.3, Math.max(0.7, x.k)));
      k.fillStyle = '#07060d'; k.fillRect(Math.round(sx - bw / 2 - 1), Math.round(sy - 3), bw + 2, 6);
      k.fillStyle = share < 0.35 ? '#e07a62' : '#8cc283'; k.fillRect(Math.round(sx - bw / 2), Math.round(sy - 2), Math.round(bw * share), 4);
    });
    const hero = S && S.hero, hx = m(place.hero.x), hz = m(place.hero.y), cast = hero && hero.cast;
    if (cast) { const [sx, sy] = toScreen(hx, 0, hz); k.fillStyle = '#07060d'; k.fillRect(sx - 22, sy + 6, 44, 6); k.fillStyle = '#ffb347'; k.fillRect(sx - 21, sy + 7, 42 * Math.max(0, Math.min(1, 1 - cast.left / Math.max(0.05, cast.total))), 4); }
    if (!body) { const [sx, sy] = toScreen(hx, 0.9, hz); k.font = '600 13px RealmRange,Georgia,serif'; k.textAlign = 'center'; k.lineJoin = 'round'; k.lineWidth = 4; k.strokeStyle = '#07060d'; const t = dev.failed ? 'Your hero could not be drawn' : 'Dressing your hero...'; k.strokeText(t, sx, sy); k.fillStyle = '#f3ead2'; k.fillText(t, sx, sy); }
    // summons: their icons between the hero and the first target, as on the flat stage
    let o = 0; const f0 = D[0];
    if (f0) for (const s of S ? S.summons : []) for (let i = 0; i < Math.min(3, s.out); i++, o++) {
      const a = now * 1.4 + o * 2, [sx, sy] = toScreen((hx + f0.x) / 2 - 0.4 - o * 0.9, 1.5, Math.min(hz, f0.z) - 0.4), px = sx + (still ? 0 : Math.sin(a) * 3), py = sy + (still ? 0 : Math.cos(a) * 3);
      k.fillStyle = 'rgba(255,244,200,.22)'; k.beginPath(); k.arc(px, py, 16, 0, 7); k.fill();
      g.iconIn(k, iconOf(s.id), px - 12, py - 12, 24, 24);
    }
    // how many each ring hit
    k.font = '700 14px RealmRange,Georgia,serif'; k.textAlign = 'center'; k.lineJoin = 'round';
    for (const x of rings) {
      if (!x.r.hurts) continue;
      const at = ringLabelAt(x.r), [sx, sy] = toScreen(m(at[0]), 0, m(at[1])), t = `${x.r.hit} hit`, tx = Math.max(24, Math.min(W - 24, sx)), ty = Math.max(14, Math.min(H - 4, sy + 4));
      k.globalAlpha = Math.max(0.3, 1 - x.age / RING_LIFE);
      k.lineWidth = 4; k.strokeStyle = '#07060d'; k.strokeText(t, tx, ty); k.fillStyle = x.r.hit ? '#ffb347' : '#f3ead2'; k.fillText(t, tx, ty);
    }
    k.globalAlpha = 1;
    // the numbers: over the dummy each one hit, rising (still: they hold), tap one for its math
    for (const f of pops) {
      const p = f.hit, at = D[Math.max(0, p.foe)] || f0;
      if (!at) continue;
      const [sx, sy] = toScreen(at.x, at.h + 0.35, at.z), t = whole(p.dealt) + (p.crit ? '!' : '');
      f.x = sx + f.off * 0.9; f.y = Math.max(20 + f.row * 16, sy - 6 - (still ? 0 : f.age * 22) - f.row * 17);
      k.globalAlpha = Math.min(1, (2 - f.age) * 2);
      k.font = `${p.crit ? '700 24px' : p.periodic ? '600 15px' : '700 18px'} RealmRange,Georgia,serif`;
      k.lineWidth = 4; k.strokeStyle = '#07060d'; k.strokeText(t, f.x, f.y);
      k.fillStyle = p.crit ? '#ffb347' : p.summon ? '#8cc283' : p.periodic ? '#c9a6f0' : '#fff4c8'; k.fillText(t, f.x, f.y);
    }
    k.globalAlpha = 1;
    dev.pops = pops.filter((f) => f.x != null).map((f) => [Math.round(f.x), Math.round(f.y), f.hit.id]);   // drivers: where to tap
  }

  return {
    el,
    get lost() { return lost; },
    dev,
    set(state, view) {
      if (view) V = view;
      S = state;
      for (const p of state ? state.pops : []) {
        if (p.incoming) continue;
        pops.push({ hit: p, age: 0, off: OFF[p.id % 7], row: p.id % 3 });
        if (!p.periodic && !p.summon) { swing = 0.25; swingSkill = p.skill; blow = true; }
        if (!still && p.foe >= 0) { const x = dummies[p.foe]; if (x) x.rockV += p.crit ? 2.2 : 1.2; }
      }
      if (pops.length > 16) pops = pops.slice(-16);
      for (const r of state ? state.rings || [] : []) {
        const old = rings.find((x) => x.r.n === r.n);
        if (old) { if ((old.r.hit > 0) !== (r.hit > 0)) { freeGroup(old.o); old.o = null; } old.r = r; }
        else if (!seen.has(r.n)) { seen.add(r.n); rings.push({ r, age: 0, o: null }); }
      }
      while (rings.length > 8) freeGroup(rings.shift().o);
    },
    clear(view) { pops = []; swing = 0; S = null; for (const x of rings) freeGroup(x.o); rings = []; seen = new Set(); if (view) V = view; },
    get rings() { return rings.map((x) => ({ ...x.r, age: x.age })); },
    draw(dt, held) {
      const w = el.clientWidth, h = el.clientHeight;
      if (!w || !h || !V || lost || gone) return;
      const d = Math.min(low ? 1.5 : 2, window.devicePixelRatio || 1), now = performance.now() / 1000;
      if (w !== W || h !== H || renderer.getPixelRatio() !== d) {
        W = w; H = h; renderer.setPixelRatio(d); renderer.setSize(w, h, false);
        ov.width = Math.round(w * Math.min(2, window.devicePixelRatio || 1)); ov.height = Math.round(h * Math.min(2, window.devicePixelRatio || 1));
      }
      ask(V);
      place = (S && S.place) || defaultPlace(V);
      const D = placeDummies(place);
      placeZones(place);
      // the camera frames the hero and every dummy; the light follows it
      const F = frameStage(place, w / h, { pitch: h < 170 ? 34 : 38, pad: 46 / w });   // 46 px each side: half a boss's bar and a number's spread
      cam.aspect = w / h; cam.fov = 30; cam.position.set(...F.pos); cam.lookAt(...F.target); cam.updateProjectionMatrix();
      dev.cam = { dist: +F.dist.toFixed(2), target: F.target.map((x) => +x.toFixed(2)) };
      sun.position.set(F.target[0] + 4, 9, F.target[2] + 6); sun.target.position.set(F.target[0], 0, F.target[2]);
      { const c = sun.shadow.camera, e = Math.max(4, F.dist * 0.7); c.left = c.bottom = -e; c.right = c.top = e; c.near = 1; c.far = 30; c.updateProjectionMatrix(); }
      rim.position.set(F.target[0] - 5, 5, F.target[2] - 6);
      // the hero where the engine has it, facing the first target
      if (body) { body.ch.o.position.set(m(place.hero.x), 0, m(place.hero.y)); body.ch.o.rotation.y = heroYaw(place); }
      swing = Math.max(0, swing - (held ? 0 : dt));
      animate(held ? 0 : dt, now);
      // dummies rock when struck (a spring back to upright; reduced motion: they stand still)
      for (const x of dummies) {
        if (still || held) { x.o.rotation.x = 0; continue; }
        x.rockV += (-x.rock * 60 - x.rockV * 7) * dt; x.rock = Math.max(-0.35, Math.min(0.35, x.rock + x.rockV * dt));
        x.o.rotation.x = -x.rock * 0.25;
      }
      // the rings of the last areas, fading
      for (const x of rings) if (!held) x.age += dt;
      for (const x of rings.filter((r) => r.age >= RING_LIFE)) freeGroup(x.o);
      rings = rings.filter((x) => x.age < RING_LIFE);
      for (const x of rings) {
        const hit = x.r.hit > 0;
        if (!x.o) { x.o = ringMesh(x.r, hit ? COL.hit : COL.miss, { dashed: !hit }); scene.add(x.o); }
        const life = Math.max(0, 1 - x.age / RING_LIFE), a = 0.25 + 0.75 * life;
        x.o.userData.fill.material.opacity = (hit ? 0.2 : 0.1) * a; x.o.userData.line.material.opacity = 0.95 * a;
      }
      dev.rings = rings.length;
      try { renderer.render(scene, cam); } catch (e) { lost = true; console.warn('Lexicon Realms 3D: range stage', e); return; }
      if (!held) for (const f of pops) f.age += dt;
      pops = pops.filter((f) => f.age < 2);
      overlay(D, now);
      dev.frames++;
    },
    dispose() {
      gone = true;
      free(body); body = null;
      for (const x of rings) freeGroup(x.o);
      rings = []; freeGroup(zones); zones = null;
      for (const x of Object.values(DK.G)) x.dispose();
      for (const x of Object.values(DK.M)) x.dispose();
      for (const x of ringMats.values()) x.dispose();
      for (const x of [ground.geometry, yard.geometry, fencePost, fenceRail]) x.dispose();
      for (const x of [groundMat, yardMat, fenceMat]) x.dispose();
      grass.dispose();
      if (scene.environment) scene.environment.dispose();
      // a hero still compiling keeps three's compile poll alive: free the renderer only after it settles (verify_range3d.md)
      const end = () => { renderer.dispose(); renderer.forceContextLoss(); };
      if (building) building.then(end, end); else end();
      el.remove();
    },
  };
}
