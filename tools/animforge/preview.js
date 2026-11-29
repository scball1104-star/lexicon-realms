// AnimForge preview (tools/animforge/preview.html): our clip on the left, today's move on the right, on the game's own
// dressed heroes. Clips are baked live from tools/animforge/clips/*.mjs (edit, reload); ?src=file uses the exported
// assets3d/anim/lr_clips.json instead. Both sides run the game's real path, stepped from the clip's start:
// ours = the mixer's base clip + the clip layer (src/render3d/anim_clips.js); before = the library clip + the anim
// kit's overlay where today's game fakes the move (src/render3d/anim_kit.js).
//
// URL: ?clip=LR_Bow_Draw&cls=wayfinder&cam=game&t=0.3&walk=1&onion=1&turn=1&src=file
// window.__af: { ready, names, set(clip, opts), sheet({ clips, n, cam, pw, ph, title }) -> dataURL } (stills.py)
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { createLoader } from '../../src/render3d/loader.js';
import { assemble } from '../../src/render3d/hero.js';
import { heroSpec, dress } from '../../src/render3d/gear.js';
import { ITEMS } from '../../src/data/items.js';
import { CLASSES } from '../../src/data/classes.js';
import { createAnimKit } from '../../src/render3d/anim_kit.js';
import { createClipLayer, decodeClips } from '../../src/render3d/anim_clips.js';
import { buildRig } from './rig.mjs';
import { createForge, encode } from './forge.mjs';
import { ALL } from './clips/index.mjs';
import { COMPARE } from './compare.mjs';

const q = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const W = 1600, H = 820;
const glc = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas: glc, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.setSize(W, H);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.autoClear = false;
const L = createLoader('../../assets3d/');
const info = (s) => { $('info').textContent = s; };

// ---------- stage ----------
function grassTex() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#5b7a3c'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(140,170,90,.25)' : 'rgba(30,55,22,.25)'; g.fillRect(Math.random() * 256, Math.random() * 256, 2, 3); }
  g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 1; for (let x = 0; x <= 256; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 256); g.moveTo(0, x); g.lineTo(256, x); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(20, 20); return t;
}
const GRASS = grassTex();
function stage() {
  const s = new THREE.Scene();
  s.background = new THREE.Color('#9fb8c8');
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ map: GRASS, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; s.add(ground);
  s.add(new THREE.HemisphereLight('#dfeeff', '#4a5a30', 1.25));
  const sun = new THREE.DirectionalLight('#fff0d6', 2.3); sun.position.set(4, 9, 7);
  sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
  const sc = sun.shadow.camera; sc.left = -3; sc.right = 3; sc.top = 3; sc.bottom = -3; sc.near = 1; sc.far = 25;
  s.add(sun, sun.target);
  return s;
}
const SA = stage(), SB = stage();
const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
function placeCam(mode, yaw = 0) {
  const tgt = new THREE.Vector3(0, mode === 'game' ? 0.9 : 1.0, 0);
  // game: the play camera (40 degrees down, fov 30, 13.3 m at zoom 1.5), seen from the hero's front-left
  const P = { close: [3.6, 0.3, 0.95], game: [13.3, 0.698, 0.95], side: [3.6, 0.15, Math.PI / 2], top: [3.6, 1.35, 0.3] }[mode] || [3.6, 0.3, 0.5];
  const [d, pitch, az] = P, a = az + yaw;
  cam.fov = mode === 'game' && placeCam.crop ? 10 : 30;
  cam.position.set(Math.sin(a) * Math.cos(pitch) * d, tgt.y + Math.sin(pitch) * d, Math.cos(a) * Math.cos(pitch) * d);
  cam.lookAt(tgt);
}

// ---------- clips: live bake (or the exported file) ----------
async function clipLibrary() {
  const lib = await L.clips();
  if (q.get('src') !== 'file') {
    const g = await (await fetch('../../assets3d/ubc/Superhero_Male_FullBody.gltf')).json();
    const rig = buildRig(THREE, g);
    const F = createForge(THREE, rig);
    const baked = ALL.map((d) => F.bake(d));
    window.__checks = Object.fromEntries(baked.map((b) => [b.name, b.checks]));
    const J = encode(THREE, baked, { pelvisLen: rig.pelvisLen });
    for (const [k, c] of decodeClips(THREE, J, lib.pelvisLen)) lib.set(k, c);
  }
  return lib;
}

// ---------- heroes ----------
const START = Object.fromEntries(Object.entries(CLASSES).map(([k, c]) => [k, c.startGear]));
const heroes = {};
async function hero(cls, side) {
  const key = cls + side;
  if (heroes[key]) return heroes[key];
  const spec = heroSpec(cls, 0, START[cls], ITEMS);
  const ch = await assemble(L, spec);
  const kit = createAnimKit(THREE, ch, { cls });       // bones still at rest
  const local = new THREE.Group();
  await dress(L, ch, spec, local);
  ch.o.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  const layer = createClipLayer(THREE, ch);
  return (heroes[key] = { cls, ch, kit, local, layer, spec });
}

// ---------- simulation: the game's path, stepped from before the clip's start to time t ----------
const DT = 1 / 60;
function playBase(h, name) {
  h.ch.mixer.stopAllAction();
  const c = h.ch.clip(name);
  if (!c) return null;
  const a = h.ch.mixer.clipAction(c); a.reset(); a.setLoop(THREE.LoopRepeat, Infinity); a.play();
  return a;
}
function simOurs(h, name, t, { walk = false } = {}) {
  const C = COMPARE[name] || {}, O = C.ours || {};
  const clip = lib.get(name);
  const loopIdle = clip && clip.userData && clip.userData.loop && !O.base;
  h.layer.reset();
  playBase(h, walk ? 'Walk_Loop' : loopIdle ? name : (O.base || 'Idle_Loop'));
  if (loopIdle && walk) h.layer.play(name, { fade: 0 });
  let T = -0.6, started = false, then = false;
  if (O.from) h.layer.play(O.from, { fade: 0 });
  const step = (dt) => { h.ch.mixer.update(dt); h.layer.update(dt, walk); };
  while (T < t - 1e-6) {
    const dt = Math.min(DT, t - T);
    if (!started && T + dt >= 0 && !loopIdle) {
      step(-T); T = 0; started = true;
      if (O.add) h.layer.add(name); else h.layer.play(name, { fade: O.from ? 0.06 : 0.12, hold: !!O.then });
      continue;
    }
    if (started && O.then && !then && clip && T >= clip.duration) { then = true; h.layer.play(O.then, { fade: 0.08 }); }
    step(dt); T += dt;
  }
  if (t <= 0 && !started && !loopIdle) step(0);
  h.ch.o.position.y = 0;
  h.ch.o.updateMatrixWorld(true); if (h.ch.applyPost) h.ch.applyPost();
}
function simBefore(h, name, t, { walk = false } = {}) {
  const C = COMPARE[name] || {}, B = C.before || { base: 'Idle_Loop' };
  h.ch.o.position.y = B.drop || 0;
  if (B.ual) {   // a sequence of library clips [name, seconds, ...]
    let T = 0, i = 0;
    const seq = B.ual;
    for (; i < seq.length; i += 2) { if (t < T + seq[i + 1] || i + 2 >= seq.length) break; T += seq[i + 1]; }
    const a = playBase(h, seq[i]); if (a) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
    h.ch.mixer.update(Math.max(0, t - T));
    if (seq[i] === 'Jump_Loop' || seq[i] === 'Jump_Start') h.ch.o.position.y = seq[i] === 'Jump_Loop' ? 4 * 0.6 * ((t - T) / 0.5) * (1 - (t - T) / 0.5) : 0;
    h.ch.o.updateMatrixWorld(true); if (h.ch.applyPost) h.ch.applyPost();
    return;
  }
  playBase(h, walk ? 'Walk_Loop' : B.base || 'Idle_Loop');
  h.kit.reset();
  const k = B.kit || null;
  let T = -0.6;
  const st = { t: 0, moving: walk, speed: walk ? 1.5 : 0, combat: true };
  while (T < t - 1e-6) {
    const dt = Math.min(DT, t - T);
    h.ch.mixer.update(dt); T += dt;
    if (k) {
      st.t = T; st.mirror = !!k.mirror; st.castDur = k.castDur || 2;
      for (const f of ['attackT', 'shotT', 'castT', 'releaseT', 'hurtT']) st[f] = k[f] != null ? k[f] : null;
      if (st.castT != null && st.releaseT == null && T < st.castT) st.castT = null;
      h.kit.overlay(dt, st);
    }
  }
  if (t <= 0) h.ch.mixer.update(0);
  h.ch.o.updateMatrixWorld(true); if (h.ch.applyPost) h.ch.applyPost();
}

// ---------- state + UI ----------
const S = { clip: q.get('clip') || 'LR_Bow_Draw', cls: q.get('cls') || null, t: +(q.get('t') || 0), play: !q.has('t'), speed: 1, turn: q.get('turn') === '1', onion: q.get('onion') === '1', walk: q.get('walk') === '1', cam: q.get('cam') || 'close' };
let A = null, Bh = null, lib = null, durOf = () => 1;
const ghost = new THREE.MeshBasicMaterial({ color: '#7fd0ff', transparent: true, opacity: 0.18, depthWrite: false });
async function setHeroes() {
  const cls = S.cls || (COMPARE[S.clip] || {}).cls || 'wayfinder';
  for (const h of [A, Bh]) if (h) { h.ch.o.removeFromParent(); h.local.removeFromParent(); }
  A = await hero(cls, 'A'); Bh = await hero(cls, 'B');
  SA.add(A.ch.o, A.local); SB.add(Bh.ch.o, Bh.local);
  $('cls').value = cls;
}
function dur() { const c = lib && lib.get(S.clip); return c ? c.duration + (c.userData.loop ? 0 : 0.35) : 1; }
function panel(scene, h, x, w, hh, sim, opts = {}) {
  renderer.setViewport(x, 0, w, hh); renderer.setScissor(x, 0, w, hh); renderer.setScissorTest(true);
  cam.aspect = w / hh; cam.updateProjectionMatrix();
  renderer.setClearColor(scene.background); renderer.clear();
  if (opts.onion) {
    scene.overrideMaterial = ghost;
    const bg = scene.background; scene.background = null;
    for (const k of [3, 2, 1]) { sim(Math.max(0, S.t - k * 0.09)); ghost.opacity = 0.1 + 0.06 * (3 - k); renderer.render(scene, cam); }
    scene.overrideMaterial = null; scene.background = bg;
    renderer.clearDepth();
  }
  sim(S.t);
  const bg = scene.background; if (opts.onion) scene.background = null;
  renderer.render(scene, cam);
  scene.background = bg;
}
function draw(yaw = 0) {
  placeCam(S.cam, yaw);
  const o = { walk: S.walk };
  panel(SA, A, 0, W / 2, H, (t) => simOurs(A, S.clip, t, o), { onion: S.onion });
  panel(SB, Bh, W / 2, W / 2, H, (t) => simBefore(Bh, S.clip, t, o));
  renderer.setScissorTest(false);
}
let last = performance.now(), turnYaw = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (A && Bh) {
    if (S.play) { S.t += dt * S.speed; if (S.t > dur()) S.t = 0; }
    if (S.turn) turnYaw += dt * 0.6;
    draw(turnYaw);
    $('scrub').value = Math.round(S.t / dur() * 1000); $('tt').textContent = S.t.toFixed(2) + ' s';
  }
  requestAnimationFrame(frame);
}
function showInfo() {
  const c = lib.get(S.clip), ck = window.__checks ? window.__checks[S.clip] : null, B = (COMPARE[S.clip] || {}).before || {};
  $('btag').textContent = 'Before: ' + (B.kit ? 'anim kit fake over ' + B.base : B.ual ? B.ual.filter((x, i) => i % 2 === 0).join(' > ') : B.base || 'Idle_Loop');
  info(c ? `${S.clip}  ${c.duration.toFixed(2)} s  ${c.userData.loop ? 'loop' : 'one-shot'}  mask ${c.userData.mask}${c.userData.add ? '  additive' : ''}  tracks ${c.tracks.length}` + (ck ? `\nchecks: pop ${ck.pop} rad/s (${ck.popAt})  seam ${ck.seam}  foot slide ${ck.slide} m` : '') : `${S.clip}: not found`);
}
async function set(clip, o = {}) {
  Object.assign(S, { clip }, o);
  await setHeroes();
  $('clip').value = S.clip; $('cam').value = S.cam;
  showInfo();
}

// ---------- contact sheets (stills.py) ----------
async function sheet({ clips, n = 5, cam: cm = 'close', pw = 200, ph = 250, title = '', before = true, game = true }) {
  const sc = $('sheet'), lab = 150, gw = game ? Math.round(pw * 0.8) : 0;
  const rows = clips.length * (before ? 2 : 1);
  sc.width = lab + n * pw + (game ? gw + 10 : 0); sc.height = 40 + rows * ph + clips.length * 8;
  const g = sc.getContext('2d');
  g.fillStyle = '#15161b'; g.fillRect(0, 0, sc.width, sc.height);
  g.fillStyle = '#e8e6df'; g.font = 'bold 18px system-ui'; g.fillText(title, 12, 26);
  let y = 40;
  for (const name of clips) {
    await set(name, { cam: cm, walk: false, onion: false, turn: false, cls: null });
    const c = lib.get(name); if (!c) continue;
    const loop = c.userData.loop, d = c.duration;
    const times = Array.from({ length: n }, (_, i) => (loop ? (i / n) * d : (i / (n - 1)) * d * 0.98));
    const ev = c.userData.ev || {}, peak = ev.full ?? ev.hit ?? ev.loose ?? d * 0.45;
    const passes = before ? [['ours', A, SA, simOurs], ['before', Bh, SB, simBefore]] : [['ours', A, SA, simOurs]];
    for (const [tag, h, scn, sim] of passes) {
      g.fillStyle = tag === 'ours' ? '#e0b25a' : '#9a98a0'; g.font = 'bold 13px system-ui';
      g.fillText(tag === 'ours' ? name.replace('LR_', '') : 'before', 10, y + 20);
      g.font = '11px system-ui'; g.fillStyle = '#9a98a0';
      if (tag === 'ours') g.fillText(`${d.toFixed(2)} s ${loop ? 'loop' : ''}`, 10, y + 36);
      else g.fillText(((COMPARE[name] || {}).before || {}).kit ? 'kit fake' : 'library', 10, y + 36);
      renderer.setScissorTest(false);
      for (let i = 0; i < n; i++) {
        placeCam(cm); renderer.setSize(pw, ph, false); renderer.setViewport(0, 0, pw, ph); cam.aspect = pw / ph; cam.updateProjectionMatrix();
        S.t = times[i]; sim(h, name, S.t, {});
        renderer.setClearColor(scn.background); renderer.clear(); renderer.render(scn, cam);
        g.drawImage(glc, 0, 0, pw, ph, lab + i * pw, y, pw - 2, ph - 2);
        g.fillStyle = '#e8e6df'; g.font = '11px system-ui'; g.fillText(times[i].toFixed(2) + ' s', lab + i * pw + 4, y + ph - 8);
      }
      if (game) {
        placeCam.crop = true; placeCam('game'); placeCam.crop = false; renderer.setSize(gw, ph, false); renderer.setViewport(0, 0, gw, ph); cam.aspect = gw / ph; cam.updateProjectionMatrix();
        sim(h, name, peak, {}); renderer.setClearColor(scn.background); renderer.clear(); renderer.render(scn, cam);
        g.drawImage(glc, 0, 0, gw, ph, lab + n * pw + 10, y, gw - 2, ph - 2);
        g.fillStyle = '#e8e6df'; g.fillText('game camera, 3x crop ' + peak.toFixed(2) + ' s', lab + n * pw + 14, y + ph - 8);
      }
      y += ph;
    }
    y += 8;
  }
  renderer.setSize(W, H, false);
  return sc.toDataURL('image/png');
}

// ---------- boot ----------
(async () => {
  try {
    lib = await clipLibrary();
    const names = [...lib.keys()].filter((k) => k.startsWith('LR_'));
    $('clip').innerHTML = names.map((n) => `<option>${n}</option>`).join('');
    await set(S.clip, {});
    $('turn').checked = S.turn; $('onion').checked = S.onion; $('walk').checked = S.walk;
    $('clip').onchange = (e) => set(e.target.value, { cls: null, t: 0 });
    $('cls').onchange = (e) => set(S.clip, { cls: e.target.value });
    $('play').onclick = () => { S.play = !S.play; $('play').textContent = S.play ? 'Pause' : 'Play'; };
    $('scrub').oninput = (e) => { S.play = false; $('play').textContent = 'Play'; S.t = e.target.value / 1000 * dur(); };
    $('speed').onchange = (e) => { S.speed = +e.target.value; };
    $('turn').onchange = (e) => { S.turn = e.target.checked; };
    $('onion').onchange = (e) => { S.onion = e.target.checked; };
    $('walk').onchange = (e) => { S.walk = e.target.checked; };
    $('cam').onchange = (e) => { S.cam = e.target.value; };
    window.__af = { ready: true, names, set, sheet, S, checks: window.__checks, draw: () => draw(0) };
    requestAnimationFrame(frame);
  } catch (e) { info('error: ' + (e && e.stack || e)); console.error(e); window.__af = { ready: false, error: String(e) }; }
})();
