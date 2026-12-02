// The Vellum Grey (cap 50, stage 4, 2026-12-01; D:/LQOnline/stage4/BRIEF_cap50_far_margin.md section 4 and decision 9,
// Scott's 24 h default): the cap 50 mount look. +140% (the Elk's), level 50, never sold (price 0, in no vendor's stock,
// not in the stable's MOUNT_ORDER), earned per hero from the scriptorium chain or Renown Standing 3 through the reward
// hook (src/sim/mounts.js grant / grantRewardMount). Its 3D build (a horse under a ruled ink-blue caparison, a quill
// plume, an inkwell charm; the rider's legs outside the cloth) and the shared draw-call merge every mount now uses
// (mergeBody, mergeByMaterial with colours in the vertices: same triangles, same places, same colours).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import * as SkeletonUtils from '../../src/vendor/three/addons/utils/SkeletonUtils.js';
import { GLTFLoader } from '../../src/vendor/three/addons/loaders/GLTFLoader.js';
import { createWorld } from '../../src/sim/index.js';
import { createMounts, grantRewardMount } from '../../src/sim/mounts.js';
import { buildContent } from '../../src/data/maps/index.js';
import { MOUNTS, MOUNT_ORDER, MOUNT_KINDS, REWARD_MOUNTS, MOUNT_ITEMS, MOUNT_ABILITIES, MOUNT_NPCS, mountsContent } from '../../src/data/mounts.js';
import { drawMount2d } from '../../src/render/mount2d.js';
import { createMount, mergeBody, mergeByMaterial } from '../../src/render3d/mount3d.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const C = buildContent();
const ROAD = { zone: 'world', x: 160, y: 120 };
function run(w, n, pred = null) {
  const out = [];
  for (let i = 0; i < n; i++) { const ev = w.step(); out.push(...ev); if (pred && ev.some(pred)) break; }
  return out;
}
/** a level 45 hero (the live cap; s4sys raises it to 50) owning `kinds`, no foe within 40 tiles */
function hero(kinds = [], extra = {}) {
  const w = createWorld({ seed: 11, content: C });
  const id = w.addPlayer({ name: 'Vell', cls: 'warden', level: 45, gold: 0, ...ROAD, known: kinds.map((k) => MOUNTS[k].ability), ...extra });
  const e0 = w.get(id);
  for (const m of w.state.ents) if (m.kind === 'mob' && m.zone === e0.zone && (Math.hypot(m.x - e0.x, m.y - e0.y) < 40 * 256 || /^rare_/.test(m.template))) { m.dead = true; m.hp = 0; m.respawnAt = 1e9; }
  run(w, 25);
  return { w, id, e: w.get(id) };
}
function summon(w, id, kind = null) {
  w.enqueue(id, { t: 'mount', ...(kind ? { kind } : {}) });
  return run(w, 40, (x) => x.type === 'aura_add' && x.dst === id && /^mount_/.test(x.aura));
}
function pace(w, id) {
  const e = w.get(id), x0 = e.x;
  w.enqueue(id, { t: 'move', dx: 1, dy: 0 });
  run(w, 20);
  w.enqueue(id, { t: 'stop' }); w.step();
  return (e.x - x0) / 16;
}
const near = (a, b, tol, what) => assert(Math.abs(a - b) < tol, `${what}: ${a.toFixed(3)} vs ${b}`);
const readAb = (buf) => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const parseGlb = (buf) => new Promise((res, rej) => new GLTFLoader().parse(readAb(buf), '', res, rej));
let glbs = null;
async function L() {
  if (!glbs) { glbs = {}; for (const f of ['Horse', 'Stag']) glbs[`animals/${f}.glb`] = await parseGlb(fs.readFileSync(path.join(ROOT, 'assets3d', 'animals', `${f}.glb`))); }
  return { gltf: async (u) => glbs[u] };
}
/** Every drawn triangle corner under `root` as "x,y,z|r,g,b" (world place; colour = material colour x vertex colour). */
function soup(root) {
  root.updateMatrixWorld(true);
  const out = [], v = new THREE.Vector3();
  root.traverse((m) => {
    if (!m.isMesh || !m.visible) return;
    const p = m.geometry.attributes.position, c = m.geometry.attributes.color, idx = m.geometry.index;
    const n = idx ? idx.count : p.count;
    for (let k = 0; k < n; k++) {
      const i = idx ? idx.getX(k) : k;
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
      const col = m.material.color.clone();
      if (m.material.vertexColors && c) col.multiply(new THREE.Color(c.getX(i), c.getY(i), c.getZ(i)));
      out.push(`${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}|${col.r.toFixed(4)},${col.g.toFixed(4)},${col.b.toFixed(4)}`);
    }
  });
  return out.sort().join(';');
}
/** draws: meshes and sprites drawn (main pass), and those casting a shadow (the shadow pass) */
function draws(o) {
  let draw = 0, cast = 0;
  o.traverse((x) => { if ((x.isMesh || x.isSprite) && x.visible) { draw++; if (x.castShadow) cast++; } });
  return { draw, cast, total: draw + cast };
}

export const tests = [
  { name: 'vellum data: level 50, +140% (the Elk\'s), price 0, never in a shop, its own icon, the same summon rules; no dashes', fn() {
    const m = MOUNTS.vellum_grey;
    eq(`${m.name}/${m.level}/${m.price}/${m.speed}`, 'Vellum Grey/50/0/1.4', 'brief section 4: +140%, earned not bought');
    eq(m.speed, MOUNTS.lampfall_elk.speed, 'the same speed as the Elk (a look, not a faster ride)');
    assert(m.look.model === 'horse' && m.look.vellum, 'the shipped horse model, the Vellum look');
    assert(!MOUNT_ORDER.includes('vellum_grey'), 'not in the stable\'s stock');
    eq(MOUNT_ORDER.join(','), 'bay_horse,moor_stag,grey_charger,millrace_courser,lampfall_elk', 'the stable is unchanged');
    eq(MOUNT_KINDS[MOUNT_KINDS.length - 1], 'vellum_grey', 'every mount: the stable, then the earned one');
    eq(JSON.stringify(REWARD_MOUNTS.vellum_grey.sources), '["scriptorium_chain","renown_standing"]', 'decision 9: the chain or Standing 3');
    eq(JSON.stringify(mountsContent().order), JSON.stringify(MOUNT_KINDS), 'content.mounts.order lists it (owned, saved, paced)');
    // no vendor anywhere stocks it, and its item says it is earned
    for (const [id, n] of Object.entries(C.npcs)) assert(!((n.vendor && n.vendor.items) || []).some((s) => s.item === m.item), `${id} must not sell the Vellum Grey`);
    eq(JSON.stringify(C.npcs.wynn.vendor.items.map((s) => s.item)), JSON.stringify(MOUNT_ORDER.map((k) => MOUNTS[k].item)), 'Wynn still sells the five');
    const it = C.items.mount_vellum_grey;
    assert(it && it.kind === 'mount' && it.reward === true && it.price === 0 && it.reqLevel === 50, 'a reward item, price 0, level 50');
    assert(MOUNT_ITEMS.mount_lampfall_elk.reward === undefined, 'a stable mount carries no reward flag');
    const ab = C.abilities.mount_vellum_grey;
    eq(ab.castTime, 1.5, 'the same 1.5 s summon');
    eq(JSON.stringify(ab.requires), JSON.stringify({ outOfCombat: true, rideable: true }), 'outdoors only, off in a fight');
    const strip = (a) => JSON.stringify({ ...a, id: 0, name: 0, icon: 0, text: 0, learnLevel: 0, mount: 0, effects: a.effects.map((f) => ({ ...f, aura: { ...f.aura, id: 0, name: 0, icon: 0, mount: 0 } })) });
    eq(strip(MOUNT_ABILITIES.mount_vellum_grey), strip(MOUNT_ABILITIES.mount_lampfall_elk), 'the Elk\'s summon, aura and speed exactly');
    assert(/140% faster/.test(ab.text) && /140% faster/.test(m.text) && /never sold/i.test(m.text), 'the texts say +140% and earned');
    for (const [size, file] of [[16, 'mounts16.json'], [24, 'mounts24.json']]) {
      const atlas = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'icons', file), 'utf8'));
      const f = atlas.frames[m.icon];
      assert(f && f[2] === size && f[3] === size, `${file} has ${m.icon}`);
      assert(m.icon !== MOUNTS.grey_charger.icon, 'its own icon (the mock reused the Grey Charger\'s)');
      eq(Object.keys(atlas.frames).length, MOUNT_KINDS.length, `${file}: one icon per mount`);
    }
    let n = 0;
    const g = { set fillStyle(v) { n++; }, fillRect() {} };
    for (const d of ['left', 'right', 'up', 'down']) for (const part of ['under', 'over']) drawMount2d(g, 50, 50, 'vellum_grey', d, 0.3, true, part);
    assert(n > 20, `the frozen 2D view still draws a horse under a Vellum rider (${n} fills)`);
    const text = JSON.stringify([MOUNTS, MOUNT_ITEMS, MOUNT_ABILITIES, MOUNT_NPCS, REWARD_MOUNTS]);
    assert(!/[\u2013\u2014]/.test(text), 'no em or en dashes');
  } },

  { name: 'vellum is never sold: a vendor buy is refused (not_sold), no gold taken, nothing learned', fn() {
    const { w, e } = hero([], { gold: 99999 });
    const M = w.internals.mounts;
    eq(M.buy(e, C.items.mount_vellum_grey), 'not_sold', 'buy refuses an earned mount');
    assert(!e.known.includes('mount_vellum_grey'), 'not learned');
    eq(e.gold, 99999, 'no gold taken');
    eq(M.buy(e, C.items.mount_bay_horse), null, 'a stable mount still sells');
  } },

  { name: 'vellum reward hook: the chain or Standing 3 teaches it once (per hero, no level gate); other sources and stable mounts are refused', fn() {
    const { w, id, e } = hero(['bay_horse']);
    const M = w.internals.mounts;
    eq(M.grant(e, 'vellum_grey', 'gold'), 'source', 'an unknown source is refused');
    eq(M.grant(e, 'lampfall_elk', 'renown_standing'), 'not_reward', 'a stable mount is never handed out');
    eq(M.grant(e, 'no_such', 'renown_standing'), 'no_mount', 'an unknown mount');
    assert(!e.known.includes('mount_vellum_grey'), 'nothing learned yet');
    eq(grantRewardMount(w.internals, e, 'vellum_grey', 'renown_standing'), null, 'Standing 3 teaches it (a level 45 hero: the source is the gate)');
    assert(e.known.includes('mount_vellum_grey') && !e.bag.some((s) => /^mount_/.test(s.item)), 'the summon, no bag item');
    eq(e.mountPick, 'vellum_grey', 'Z rides it next');
    eq(M.grant(e, 'vellum_grey', 'scriptorium_chain'), 'known', 'the second source finds it known (whichever comes first)');
    // the event (a caller grants inside a step, so the event ships with that tick): the pure rules with their own emit
    const evs = [];
    const P = createMounts({ content: C, emit: (x) => evs.push(x) });
    const e3 = { id: 77, known: [], bar: [] };
    eq(P.grant(e3, 'vellum_grey', 'scriptorium_chain'), null, 'taught');
    eq(P.grant(e3, 'vellum_grey', 'renown_standing'), 'known', 'once');
    eq(evs.length, 1, 'one event');
    const learn = evs[0];
    assert(learn.type === 'mount_learn' && learn.id === 77 && learn.kind === 'vellum_grey' && learn.source === 'scriptorium_chain' && learn.name === 'Vellum Grey' && learn.ability === 'mount_vellum_grey', `mount_learn with its source: ${JSON.stringify(learn)}`);
    eq(JSON.stringify(M.owned(e)), '["bay_horse","vellum_grey"]', 'owned');
    eq(grantRewardMount(null, e, 'vellum_grey', 'scriptorium_chain'), 'no_mounts', 'a context without mount rules');
    // the other hero in the same world does not get it (per hero)
    const id2 = w.addPlayer({ name: 'Other', cls: 'mender', level: 45, ...ROAD });
    assert(!w.get(id2).known.includes('mount_vellum_grey'), 'per hero');
    eq(grantRewardMount(w.internals, w.get(id2), 'vellum_grey', 'scriptorium_chain'), null, 'the chain teaches a hero with no mount at all');
    assert(w.get(id2).known.includes('mount_vellum_grey'), 'the chain\'s grant');
  } },

  { name: 'vellum ridden: summoned like any mount at +140% (2.4x walk), lifts every owned mount to it, off at a hit', fn() {
    const { w, id, e } = hero([]);
    const walk = pace(w, id);
    w.internals.mounts.grant(e, 'vellum_grey', 'scriptorium_chain');
    summon(w, id, 'vellum_grey');
    eq(w.internals.mounts.mountOf(e), 'vellum_grey', 'on the Vellum Grey');
    eq(w.snapshot().entities.find((x) => x.id === id).mount, 'vellum_grey', 'the snapshot shows it (the 3D view reads it)');
    near(pace(w, id) / walk, 2.4, 0.08, 'the Vellum Grey alone');
    const { w: w2, id: id2, e: e2 } = hero(['bay_horse']);
    const walk2 = pace(w2, id2);
    w2.internals.mounts.grant(e2, 'vellum_grey', 'renown_standing');
    summon(w2, id2, 'bay_horse');
    near(pace(w2, id2) / walk2, 2.4, 0.08, 'the Bay Horse at the Vellum Grey\'s pace (MOUNT_PACE best)');
    eq(w2.internals.mounts.bestSpeed(e2), 1.4, 'best owned speed');
    w2.internals.mounts.dismount(e2, 'damage');
    eq(w2.internals.mounts.mountOf(e2), null, 'off');
  } },

  { name: 'vellum saves: kept per hero in the mounts list, restored; an old save loads without it (no SAVE_VERSION change)', fn() {
    const { w, id, e } = hero(['bay_horse']);
    w.internals.mounts.grant(e, 'vellum_grey', 'renown_standing');
    summon(w, id, 'vellum_grey');
    const save = JSON.parse(JSON.stringify({ known: e.known, level: e.level, ...w.saveFields(id) }));
    eq(JSON.stringify(save.mounts), '["bay_horse","vellum_grey"]', 'saved');
    eq(save.mountPick, 'vellum_grey', 'pick saved');
    const w2 = createWorld({ seed: 9, content: C });
    const id2 = w2.addPlayer({ name: 'Vell', cls: 'warden', ...ROAD, level: 45, mounts: save.mounts, mountPick: save.mountPick });
    assert(w2.get(id2).known.includes('mount_vellum_grey'), 'restored');
    eq(w2.get(id2).mountPick, 'vellum_grey', 'pick restored');
    const id3 = w2.addPlayer({ name: 'Old', cls: 'warden', ...ROAD, level: 45, mounts: ['bay_horse', 'lampfall_elk'], mountPick: 'lampfall_elk' });
    assert(!w2.get(id3).known.includes('mount_vellum_grey'), 'an Elk-era save: no free Vellum Grey');
    eq(w2.internals.mounts.bestSpeed(w2.get(id3)), 1.4, 'and the Elk still +140%');
  } },

  { name: 'vellum 3D: a pale horse, an ink-blue ruled caparison with gold and red, a plume above the ears, an inkwell; the legs outside the cloth', async fn() {
    const m = await createMount(await L(), 'vellum_grey');
    m.o.updateMatrixWorld(true);
    let own = 0; m.o.traverse((x) => { if (x.isLight) own++; });
    eq(own, 0, 'no light of its own');
    eq(m.lights.length, 0, 'no light requests');
    // colours on the drawn triangles (vertex colours included)
    const cols = new Set(soup(m.o).split(';').map((s) => s.split('|')[1]));
    const has = (hex, what) => { const c = new THREE.Color(hex); assert(cols.has(`${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)}`), `${what} (${hex}) is drawn`); };
    has(MOUNTS.vellum_grey.look.blanket, 'the ink-blue caparison');
    has(MOUNTS.vellum_grey.look.trim, 'the gold margin');
    has('#9a1c1c', 'the red capital');
    has('#d6d0c0', 'the pale rules');
    has('#b0a898', 'the pale coat');
    has('#2c3c84', 'the ink-blue mane');
    // the plume: above the ears, swept back (behind its socket)
    let ear = -Infinity; const v = new THREE.Vector3();
    m.o.traverse((b) => { if (b.isBone && /^Ear4/.test(b.name)) ear = Math.max(ear, b.getWorldPosition(v).y); });
    const pale = new THREE.Color('#eee6d2'), pts = [];
    m.o.traverse((x) => {
      if (!x.isMesh || !x.material.vertexColors || !x.geometry.attributes.color) return;
      const p = x.geometry.attributes.position, c = x.geometry.attributes.color;
      for (let i = 0; i < p.count; i++) if (Math.abs(c.getX(i) - pale.r) < 1e-4 && Math.abs(c.getZ(i) - pale.b) < 1e-4) pts.push(v.fromBufferAttribute(p, i).applyMatrix4(x.matrixWorld).clone());
    });
    assert(pts.length > 20, 'the plume\'s vane is drawn');
    const tipY = Math.max(...pts.map((p) => p.y)), low = pts.reduce((a, p) => (p.y < a.y ? p : a)), tip = pts.reduce((a, p) => (p.y > a.y ? p : a));
    assert(ear > 0 && tipY > ear + 0.15, `the plume (top ${tipY.toFixed(2)}) stands well above the ears (${ear.toFixed(2)}): the mock's read as an ear`);
    assert(tip.z < low.z - 0.1, `swept back: the tip z ${tip.z.toFixed(2)} behind its base ${low.z.toFixed(2)}`);
    // the seat and the legs (createRider: hips at seatY, a thigh and a calf of about 0.42 m each, aimed by m.leg)
    const z = m.seatZ, body = [];
    m.o.traverse((x) => { if (!x.isSkinnedMesh) return; const p = x.geometry.attributes.position; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(x.matrixWorld); if (Math.abs(v.z - z) < 0.2) body.push(v.clone()); } });
    const halfAt = (y) => Math.max(0, ...body.filter((q) => Math.abs(q.y - y) < 0.06).map((q) => Math.abs(q.x)));
    const top = Math.max(...body.map((q) => q.y));
    assert(m.seatY > top, `the seat ${m.seatY.toFixed(2)} sits on the back ${top.toFixed(2)}, not in it`);
    const G = m.leg;
    assert(G, 'its own leg pose');
    const dir = (x, y, zz) => new THREE.Vector3(x, y, zz).normalize();
    const hip = new THREE.Vector3(0.1, m.seatY, 0);
    const knee = hip.clone().addScaledVector(dir(G.splay, -G.pitch, 0.75), 0.42);
    const ankle = knee.clone().addScaledVector(dir(G.calfOut, -1, G.calf), 0.42);
    // the caparison's side drop: its widest code-built point at the hanging height (the cloth, not the stirrups)
    const cloth = [];
    m.o.traverse((x) => { if (!x.isMesh || x.isSkinnedMesh || x.parent === m.o || !x.material.vertexColors) return; const p = x.geometry.attributes.position, c = x.geometry.attributes.color; const ink = new THREE.Color(MOUNTS.vellum_grey.look.blanket); for (let i = 0; i < p.count; i++) if (Math.abs(c.getX(i) - ink.r) < 1e-4 && Math.abs(c.getZ(i) - ink.b) < 1e-4) cloth.push(v.fromBufferAttribute(p, i).applyMatrix4(x.matrixWorld).clone()); });
    assert(cloth.length > 0, 'the caparison found');
    const clothX = Math.max(...cloth.map((q) => Math.abs(q.x)));
    for (const [nm, p] of [['knee', knee], ['ankle', ankle]]) assert(p.x > halfAt(p.y) + 0.03, `the ${nm} (x ${p.x.toFixed(2)} at y ${p.y.toFixed(2)}) is outside the barrel (${halfAt(p.y).toFixed(2)})`);
    assert(ankle.x > clothX + 0.03, `the ankle (x ${ankle.x.toFixed(2)}) hangs outside the caparison (${clothX.toFixed(2)})`);
    const lowCloth = Math.min(...cloth.map((q) => q.y));
    assert(lowCloth < m.seatY - 0.6 && lowCloth > 0.35, `a long caparison down the flanks (its hem at ${lowCloth.toFixed(2)} m)`);
    // the mock still 4's flaw for contrast: the default horse pose leaves the ankle inside the caparison
    const k0 = hip.clone().addScaledVector(dir(0.35, -0.8, 0.75), 0.42), a0 = k0.clone().addScaledVector(dir(0.18, -1, -0.05), 0.42);
    assert(a0.x < clothX, 'the horse pose would put the leg in the cloth');
    m.setOpacity(0.5); assert(m.mats.every((x) => x.opacity === 0.5), 'every material fades with the summon (merged ones too)');
    m.dispose();
  } },

  { name: 'vellum draws: fewer than the Courser\'s, ridden; every mount now draws fewer meshes than before the merge, with a body of 1 to 3 skinned meshes', async fn() {
    const Lx = await L();
    const d = {};
    for (const k of MOUNT_KINDS) { const m = await createMount(Lx, k); d[k] = draws(m.o); let sk = 0; m.o.traverse((x) => { if (x.isSkinnedMesh) sk++; }); d[k].skinned = sk; m.dispose(); }
    assert(d.vellum_grey.total <= d.millrace_courser.total, `the Vellum Grey ${d.vellum_grey.total} draws vs the Courser ${d.millrace_courser.total}`);
    // before this lane (origin/main 06ae4a2), main + shadow pass: Bay 26, Stag 22, Charger 29, Courser 50, Elk 33
    const before = { bay_horse: 26, moor_stag: 22, grey_charger: 29, millrace_courser: 50, lampfall_elk: 33 };
    for (const [k, n] of Object.entries(before)) assert(d[k].total < n, `${k}: ${d[k].total} draws, was ${n}`);
    for (const k of MOUNT_KINDS) assert(d[k].skinned >= 1 && d[k].skinned <= 3, `${k}: ${d[k].skinned} skinned body meshes`);
    eq(d.millrace_courser.skinned, 3, 'the Courser: the wet coat, the dry hair and hooves, the eyes');
  } },

  { name: 'shared merge keeps every look: mergeBody and mergeByMaterial(root, mats) put the same triangles in the same places with the same colours', async fn() {
    const g = (await L());
    for (const [file, tint] of [['animals/Horse.glb', null], ['animals/Stag.glb', '#9c7448']]) {
      const src = await g.gltf(file);
      const inner = SkeletonUtils.clone(src.scene);
      inner.traverse((m) => { if (m.isMesh) { m.material = m.material.clone(); if (tint && m.material.name === 'Material') m.material.color.set(tint); } });
      const before = soup(inner);
      let n0 = 0; inner.traverse((m) => { if (m.isSkinnedMesh) n0++; });
      const mats = [];
      const geos = mergeBody(inner, mats);
      let n1 = 0; inner.traverse((m) => { if (m.isSkinnedMesh) { n1++; assert(m.skeleton && m.skeleton.bones.length > 10, 'bound to the skeleton'); } });
      eq(n1, 1, `${file}: one skinned body mesh (was ${n0})`);
      eq(geos.length, 1, 'one new geometry to free');
      eq(mats.length, 1, 'its material listed (fade and dispose reach it)');
      eq(soup(inner), before, `${file}: the same triangles, places and colours`);
      // a source geometry the loader shares is left alone
      src.scene.traverse((m) => { if (m.isSkinnedMesh) assert(!m.geometry.attributes.color, 'the shared source geometry is untouched'); });
    }
    // the code-built tack: two leathers, a cloth and a metal; different looks never merge, differing colours do
    const root = new THREE.Group(); root.position.set(0.4, 1.2, -0.3); root.rotation.set(0.2, 0.4, 0);
    const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, ...o });
    const lt = std('#5a3820'), dk = std('#4a2c18'), cl = std('#2f5a8a', { roughness: 0.95 }), me = std('#c8a050', { metalness: 0.5 });
    const add = (geo, mat, x, r) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, r, -x); m.rotation.set(r, r * 2, 0); m.castShadow = true; root.add(m); return m; };
    add(new THREE.BoxGeometry(0.2, 0.1, 0.3), lt, 0.1, 0.2); add(new THREE.BoxGeometry(0.1, 0.1, 0.1), dk, 0.3, 0.5); add(new THREE.TorusGeometry(0.1, 0.02, 5, 9), lt, -0.2, 1);
    add(new THREE.BoxGeometry(0.4, 0.04, 0.4), cl, 0, 0); add(new THREE.SphereGeometry(0.05, 6, 4), me, 0.2, 0.3);
    const before = soup(root);
    const mats = [];
    eq(mergeByMaterial(root, mats).length, 1, 'only the two leathers merge (the cloth and the metal are alone)');
    eq(soup(root), before, 'the same triangles, places and colours');
    let n = 0; root.traverse((m) => { if (m.isMesh) { n++; assert(m.castShadow, 'shadows kept'); } });
    eq(n, 3, 'leather (both), cloth, metal');
    eq(mats.length, 1, 'the merged material is listed');
  } },
];
