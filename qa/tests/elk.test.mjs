// The Lampfall Elk (cap 45, stage 3, 2026-11-29; D:/LQOnline/stage3/BRIEF_cap45_lampfall.md section 3, Scott's 24 h
// default with the recommended answers): the fifth mount and the last speed step, level 45, 16,000 gold since goldsink40 (8,000 in the brief), +140%; Wynn and
// Brannoch (Last Lamp, Lampfall) sell it; the pace rule lifts every mount you own to +140%; its antler lanterns are a
// look only (decision 6: never a lit lamp ring); its 3D build (the lanterns' light requests, a tack shaped to the barrel,
// the rider's legs outside it). The live cap is 40 until the cap 45 lane lands, so these tests lift the hero to 45 by hand
// (a test-level override: setLevel clamps at the cap).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { GLTFLoader } from '../../src/vendor/three/addons/loaders/GLTFLoader.js';
import { createWorld } from '../../src/sim/index.js';
import { buildContent } from '../../src/data/maps/index.js';
import { MOUNTS, MOUNT_ORDER, MOUNT_NPC_SPAWNS, LAMP_NPC_SPAWNS, MOUNT_NPCS, MOUNT_ITEMS, MOUNT_ABILITIES, BRANNOCH_SPOT } from '../../src/data/mounts.js';
import { spotFree } from '../../src/sim/collision.js';
import { LOOK2D, drawMount2d } from '../../src/render/mount2d.js';
import { createMount } from '../../src/render3d/mount3d.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const C = buildContent();
const world = (content = C, seed = 7) => createWorld({ seed, content });
function run(w, n, pred = null) {
  const out = [];
  for (let i = 0; i < n; i++) { const ev = w.step(); out.push(...ev); if (pred && ev.some(pred)) break; }
  return out;
}
const npcOf = (w, template) => w.state.ents.find((e) => e.kind === 'npc' && e.template === template);
const ROAD = { zone: 'world', x: 160, y: 120 };
/** a level 45 rider (the test-level override: the live cap is 40) owning `kinds`, no foe within 40 tiles */
function rider(kinds, extra = {}) {
  const w = world();
  const id = w.addPlayer({ name: 'Rook', cls: 'warden', level: 40, gold: 0, ...ROAD, known: kinds.map((k) => MOUNTS[k].ability), ...extra });
  const e0 = w.get(id);
  e0.level = 45;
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

export const tests = [
  { name: 'elk data: level 45, 16,000 gold (goldsink40), +140%, epic, the fifth and last mount; Wynn stocks five; icons and 2D colours; no dashes', fn() {
    const m = MOUNTS.lampfall_elk;
    eq(`${m.name}/${m.level}/${m.price}/${m.speed}/${m.rarity}`, 'Lampfall Elk/45/16000/1.4/epic', 'the plan\'s numbers (brief decision 7), price 8,000 to 16,000 by goldsink40');
    eq(MOUNT_ORDER[MOUNT_ORDER.length - 1], 'lampfall_elk', 'the last speed step');
    eq(Math.max(...MOUNT_ORDER.map((k) => MOUNTS[k].speed)), 1.4, 'the fastest mount');
    eq(C.items.mount_lampfall_elk.price, 16000, 'content price');
    eq(C.items.mount_lampfall_elk.reqLevel, 45, 'content level');
    eq(C.abilities.mount_lampfall_elk.castTime, 1.5, 'the same 1.5 s summon');
    eq(C.abilities.mount_lampfall_elk.learnLevel, 45, 'learn level 45');
    eq(JSON.stringify(C.abilities.mount_lampfall_elk.requires), JSON.stringify({ outOfCombat: true, rideable: true }), 'the same rules: out of a fight, outdoors');
    assert(/140% faster/.test(C.abilities.mount_lampfall_elk.text) && /140% faster/.test(m.text), 'the texts say +140%');
    assert(m.look.model === 'stag' && m.look.elk, 'the shipped Stag model, the Elk look');
    eq(JSON.stringify(C.npcs.wynn.vendor.items.map((s) => s.item)), JSON.stringify(MOUNT_ORDER.map((k) => MOUNTS[k].item)), 'Wynn sells all five (brief: and by Wynn in Willowmere)');
    for (const [size, file] of [[16, 'mounts16.json'], [24, 'mounts24.json']]) {
      const atlas = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'icons', file), 'utf8'));
      const f = atlas.frames[m.icon];
      assert(f && f[2] === size && f[3] === size, `${file} has ${m.icon}`);
      assert(m.icon !== MOUNTS.moor_stag.icon, 'its own icon (the mock reused the Stag\'s)');
    }
    assert(LOOK2D.lampfall_elk && LOOK2D.lampfall_elk.antlers && LOOK2D.lampfall_elk.blanket, '2D colours with antlers');
    let n = 0;
    const g = { set fillStyle(v) { n++; }, fillRect() {} };
    for (const d of ['left', 'right', 'up', 'down']) for (const part of ['under', 'over']) drawMount2d(g, 50, 50, 'lampfall_elk', d, 0.3, true, part);
    assert(n > 20, `the 2D fallback draws the Elk (${n} fills)`);
    const text = JSON.stringify([MOUNTS, MOUNT_ITEMS, MOUNT_ABILITIES, MOUNT_NPCS]);
    assert(!/[\u2013\u2014]/.test(text), 'no em or en dashes');
  } },

  { name: 'Brannoch: an elk herder who sells only the Elk, at Last Lamp in Lampfall (his spot is checked once Lampfall is in the tree)', fn() {
    const b = C.npcs.lf_brannoch;
    assert(b, 'Brannoch is in content.npcs');
    eq(b.name, 'Brannoch', 'the brief\'s seller');
    eq(JSON.stringify(b.vendor.items.map((s) => s.item)), '["mount_lampfall_elk"]', 'he sells only the Elk');
    assert(b.roles.includes('vendor') && b.talk.length >= 1, 'a vendor with a line');
    const row = LAMP_NPC_SPAWNS.filter((s) => s.npc === 'lf_brannoch');
    eq(row.length, 1, 'one Brannoch spawn row');
    const sp = row[0];
    eq(`${sp.zone} ${sp.x},${sp.y} ${sp.dir}`, 'lampfall 85,86 up', 'at Last Lamp by the hitching post (lane s3zone spot)');
    eq(`${sp.x},${sp.y}`, `${BRANNOCH_SPOT.x},${BRANNOCH_SPOT.y}`, 'at BRANNOCH_SPOT');
    assert(!MOUNT_NPC_SPAWNS.some((s) => s.npc === 'lf_brannoch'), 'not in the always-on spawn list');
    if (C.zones.lampfall) {
      // the integration check: with the zone merged and LAMP_NPC_SPAWNS wired into buildContent, his tile is open
      // ground, he is in content.spawns and he spawns
      assert(C.spawns.some((s) => s.npc === 'lf_brannoch' && s.zone === 'lampfall'), 'LAMP_NPC_SPAWNS is wired into buildContent (src/data/maps/index.js)');
      assert(spotFree(C.zones.lampfall, sp.x, sp.y), `Brannoch's tile ${sp.x},${sp.y} is walkable in Lampfall`);
      assert(npcOf(world(), 'lf_brannoch'), 'he spawns');
    } else {
      // Lampfall is not in this tree: no spawn row in content, and the world boots without him
      assert(!C.spawns.some((s) => s.npc === 'lf_brannoch'), 'no spawn row for an unloaded zone');
      const w = world();
      assert(!npcOf(w, 'lf_brannoch'), 'no Brannoch without Lampfall');
      assert(npcOf(w, 'wynn'), 'and the rest of the world still spawns');
    }
  } },

  { name: 'buying the Elk from Wynn: level 45 and 16,000 gold, teaches the summon, no bag item; refused when known', fn() {
    const w = world();
    const n = npcOf(w, 'wynn');
    const id = w.addPlayer({ name: 'Buy', cls: 'mender', zone: 'world', x: 181, y: 142, level: 40, gold: 17000 });
    const e = w.get(id);
    run(w, 3);
    w.enqueue(id, { t: 'interact', id: n.id });
    const shop = run(w, 2).find((x) => x.type === 'interact' && x.src === id);
    assert(shop && shop.vendor, 'her shop window opens');
    const index = shop.vendor.items.findIndex((x) => x.item === 'mount_lampfall_elk');
    assert(index >= 0, 'the Elk is in her window');
    eq(shop.vendor.items[index].reqLevel, 45, 'shown at level 45');
    const buy = () => { w.enqueue(id, { t: 'buy', npc: n.id, index }); return run(w, 1); };
    e.level = 44;
    assert(buy().some((x) => x.type === 'inventory_fail' && x.reason === 'level'), 'level 44 cannot');
    e.level = 45; e.gold = 15999;
    assert(buy().some((x) => x.type === 'inventory_fail' && x.reason === 'gold'), '15,999 gold is not enough');
    e.gold = 17000;
    const ev = buy();
    assert(ev.some((x) => x.type === 'mount_learn' && x.kind === 'lampfall_elk'), 'mount_learn');
    eq(e.gold, 1000, '16,000 gold');
    assert(e.known.includes('mount_lampfall_elk') && !e.bag.some((s) => /^mount_/.test(s.item)), 'the summon, no bag item');
    eq(e.mountPick, 'lampfall_elk', 'Z rides the last one bought');
    e.gold = 17000;
    assert(buy().some((x) => x.type === 'inventory_fail' && x.reason === 'known'), 'a second is refused');
    eq(e.gold, 17000, 'and costs nothing');
  } },

  { name: 'pace: the Elk rides at +140%; owning it, the Bay Horse and the Courser ride at +140% too; a hit still gets you off', fn() {
    let { w, id, e } = rider(['lampfall_elk']);
    const walk = pace(w, id);
    summon(w, id);
    eq(w.internals.mounts.mountOf(e), 'lampfall_elk', 'on the Elk');
    near(pace(w, id) / walk, 2.4, 0.08, 'Elk pace');
    eq(w.snapshot().entities.find((x) => x.id === id).mount, 'lampfall_elk', 'the snapshot shows the Elk (the 3D view reads it)');
    ({ w, id, e } = rider(['bay_horse', 'millrace_courser', 'lampfall_elk']));
    summon(w, id, 'bay_horse');
    near(pace(w, id) / walk, 2.4, 0.08, 'the Bay Horse at the Elk\'s pace');
    eq(w.internals.mounts.bestSpeed(e), 1.4, 'bestSpeed');
    w.internals.combat.dealDamage(e, e, 1, {});
    w.step();
    eq(w.internals.mounts.mountOf(e), null, 'a hit gets you off');
    ({ w, id, e } = rider(['millrace_courser']));
    summon(w, id);
    near(pace(w, id) / walk, 2.2, 0.08, 'without the Elk the Courser stays at +120%');
  } },

  { name: 'the antler lanterns are a look only (brief decision 6): the Elk\'s summon is the same speed aura as every mount, nothing a lamp ring could read', fn() {
    const strip = (a) => JSON.stringify({ ...a, id: 0, name: 0, icon: 0, text: 0, learnLevel: 0, mount: 0, effects: a.effects.map((f) => ({ ...f, aura: { ...f.aura, id: 0, name: 0, icon: 0, mount: 0, mods: f.aura.mods.map((m) => m.stat) } })) });
    eq(strip(MOUNT_ABILITIES.mount_lampfall_elk), strip(MOUNT_ABILITIES.mount_millrace_courser), 'the same shape as the Courser\'s summon, only the speed differs');
    const elkData = JSON.stringify(MOUNTS.lampfall_elk.look);
    assert(!/lamp|light|ring|radius/i.test(elkData), `the look carries no light or ring field: ${elkData}`);
    // ridden: the hero's sim state gains only the riding aura (no light, lamp or ring field)
    const { w, id, e } = rider(['lampfall_elk']);
    const before = new Set(Object.keys(e));
    const snap0 = JSON.stringify(Object.keys(w.snapshot().entities.find((x) => x.id === id)).filter((k) => /lamp|light|ring/i.test(k)));
    summon(w, id);
    const added = Object.keys(e).filter((k) => !before.has(k));
    assert(!added.some((k) => /lamp|light|ring/i.test(k)), `no lamp state on the rider: ${added}`);
    const snap = w.snapshot().entities.find((x) => x.id === id);
    eq(JSON.stringify(Object.keys(snap).filter((k) => /lamp|light|ring/i.test(k))), snap0, 'no new lamp field in the snapshot');
    const a = e.auras.find((x) => x.id === 'mount_lampfall_elk');
    eq(JSON.stringify(a.def.mods), JSON.stringify([{ stat: 'speed', add: 1.4 }]), 'the riding aura changes speed only');
  } },

  { name: 'saves: the Elk is kept, and an old save from before it loads (no SAVE_VERSION change)', fn() {
    const { w, id, e } = rider(['bay_horse', 'lampfall_elk']);
    summon(w, id, 'lampfall_elk');
    const save = JSON.parse(JSON.stringify({ known: e.known, level: e.level, ...w.saveFields(id) }));
    eq(JSON.stringify(save.mounts), '["bay_horse","lampfall_elk"]', 'saved');
    eq(save.mountPick, 'lampfall_elk', 'pick saved');
    const w2 = world(C, 9);
    const id2 = w2.addPlayer({ name: 'Rook', cls: 'warden', ...ROAD, level: 40, mounts: save.mounts, mountPick: save.mountPick });
    assert(w2.get(id2).known.includes('mount_lampfall_elk'), 'restored');
    eq(w2.get(id2).mountPick, 'lampfall_elk', 'pick restored');
    // a Courser-era save (four mounts known, the Courser picked)
    const id3 = w2.addPlayer({ name: 'Old', cls: 'warden', ...ROAD, level: 35, mounts: ['bay_horse', 'millrace_courser'], mountPick: 'millrace_courser' });
    eq(w2.internals.mounts.bestSpeed(w2.get(id3)), 1.2, 'an old save: the Courser, +120%');
    assert(!w2.get(id3).known.includes('mount_lampfall_elk'), 'and no free Elk');
  } },

  { name: 'elk 3D: two antler lanterns ask for warm pool lights (no PointLight of its own), tack in few draws, the rider\'s legs outside the barrel', async fn() {
    const m = await createMount(await L(), 'lampfall_elk');
    eq(m.lights.length, 2, 'two lanterns');
    for (const l of m.lights) assert(l.obj && l.lantern && l.k > 0 && /^#/.test(l.color), 'a light request in the gear.js shape');
    let own = 0, code = 0, sprites = 0;
    m.o.traverse((x) => { if (x.isLight) own++; if (x.isMesh && !x.isSkinnedMesh && x.parent !== m.o) code++; if (x.isSprite) sprites++; });
    eq(own, 0, 'no light of its own (a new light would recompile every lit material)');
    eq(sprites, 2, 'a glow at each lantern');
    assert(code <= 16, `the Elk's code-built meshes: ${code} (the Courser's limit is 20)`);
    m.o.updateMatrixWorld(true);
    const lp = m.lights.map((l) => l.obj.getWorldPosition(new THREE.Vector3()));
    assert(lp[0].x * lp[1].x < 0 && Math.abs(lp[0].y - lp[1].y) < 0.1 && Math.abs(Math.abs(lp[0].x) - Math.abs(lp[1].x)) < 0.2, 'one each side, hung level');
    assert(lp.every((p) => p.y > m.seatY + 0.6), 'up at the antlers, above the rider\'s seat');
    // the barrel round the seat: the body's points a hand either side of where the rider sits
    const z = m.seatZ, v = new THREE.Vector3(), pts = [];
    m.o.traverse((x) => { if (!x.isSkinnedMesh || /Horns/.test(x.name)) return; const p = x.geometry.attributes.position; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(x.matrixWorld); if (Math.abs(v.z - z) < 0.2) pts.push(v.clone()); } });
    const halfAt = (y) => Math.max(0, ...pts.filter((q) => Math.abs(q.y - y) < 0.06).map((q) => Math.abs(q.x)));
    const top = Math.max(...pts.map((q) => q.y));
    assert(m.seatY > top, `the seat ${m.seatY.toFixed(2)} sits on the back ${top.toFixed(2)}, not in it`);
    // the rider's legs (createRider: hips at seatY, a thigh and a calf of about 0.42 m each, aimed by m.leg)
    const G = m.leg;
    assert(G, 'the Elk has its own leg pose');
    const dir = (x, y, zz) => new THREE.Vector3(x, y, zz).normalize();
    const hip = new THREE.Vector3(0.1, m.seatY, 0);
    const knee = hip.clone().addScaledVector(dir(G.splay, -G.pitch, 0.75), 0.42);
    const ankle = knee.clone().addScaledVector(dir(G.calfOut, -1, G.calf), 0.42);
    for (const [nm, p] of [['knee', knee], ['ankle', ankle]]) assert(p.x > halfAt(p.y) + 0.03, `the ${nm} (x ${p.x.toFixed(2)} at y ${p.y.toFixed(2)}) is outside the barrel (half width ${halfAt(p.y).toFixed(2)} there)`);
    // the mock's flaw, for contrast: the horse's leg pose on the Elk puts the knee inside the barrel
    const k0 = hip.clone().addScaledVector(dir(0.35, -0.8, 0.75), 0.42);
    assert(k0.x < halfAt(k0.y), 'the horse pose would sink (the mock still 3 flaw)');
    m.dispose();
  } },
];
