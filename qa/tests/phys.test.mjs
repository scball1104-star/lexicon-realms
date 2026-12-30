// phys lane (2026-12-26, BACKLOG 246): render-only physics behind ?phys=1 (src/render3d/phys_flag.js physOn, desktop).
// Flag off: nothing of it is reached by a static import, and zone3d.js merges as before. On: Rapier 0.21.0 (vendored,
// hash as its README says) tumbles corpses onto the drawn ground and knocks loose props; the body caps hold; and a seeded
// fight hashes the same on every tick with the physics fed its events and stepped as without it (it never writes the sim).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { createWorld } from '../../src/sim/world.js';
import { buildContent } from '../../src/data/maps/index.js';
import { setGroundY } from '../../src/render3d/ground_plan.js';
import { CAPS, fitBody, knock, blastKick, stepsFor, tumbleKind, areaOf } from '../../src/render3d/phys/phys_fit.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let RAP = null;
async function rapier() {
  if (!RAP) { RAP = (await import('../../src/vendor/rapier/rapier3d-compat.min.js')).default; await RAP.init(); }
  return RAP;
}
async function phys(opts = {}) {
  const { createPhys3d } = await import('../../src/render3d/phys/phys3d.js');
  const P = createPhys3d(THREE, { R: await rapier(), ...opts });
  await P.ready;
  return P;
}
/** A foe body as actors.js holds it: a root (feet, yaw) and a kit creature whose o carries one mesh. */
function fakeFoe(scene, id, x, z, { body = 'quadruped', size = [0.5, 0.8, 1.2] } = {}) {
  const root = new THREE.Group(); root.position.set(x, 0, z); scene.add(root);
  const o = new THREE.Group();
  const m = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), new THREE.MeshBasicMaterial()); m.position.y = size[1] / 2; o.add(m);
  root.add(o);
  return { id, kind: 'mob', root, height: size[1], body: { type: 'creature', c: { o, family: 'kit', recipe: { body }, mats: [] } } };
}
/** A rigged human as foe_human.js builds it (the Universal Base bone names, metres, standing at its root). */
function fakeHuman(scene, id, x, z) {
  const root = new THREE.Group(); root.position.set(x, 0, z); scene.add(root);
  const o = new THREE.Group(); root.add(o);
  const B = (name, parent, p) => { const b = new THREE.Bone(); b.name = name; b.position.set(...p); (parent || o).add(b); return b; };
  const pel = B('pelvis', null, [0, 0.95, 0]), s1 = B('spine_01', pel, [0, 0.1, 0]), s2 = B('spine_02', s1, [0, 0.12, 0]), s3 = B('spine_03', s2, [0, 0.14, 0]);
  const nk = B('neck_01', s3, [0, 0.16, 0]); B('Head', nk, [0, 0.1, 0]);
  for (const [sd, k] of [['l', 1], ['r', -1]]) {
    const cl = B(`clavicle_${sd}`, s3, [0.06 * k, 0.1, 0]), ua = B(`upperarm_${sd}`, cl, [0.12 * k, 0, 0]), la = B(`lowerarm_${sd}`, ua, [0, -0.28, 0]); B(`hand_${sd}`, la, [0, -0.25, 0]);
    const th = B(`thigh_${sd}`, pel, [0.1 * k, -0.05, 0]), cf = B(`calf_${sd}`, th, [0, -0.42, 0]); B(`foot_${sd}`, cf, [0, -0.42, 0]);
  }
  return { id, kind: 'mob', root, height: 1.75, body: { type: 'creature', c: { o, family: 'human', mats: [] } } };
}
const run = (P, n, ctx, dt = 1 / 60, t0 = 0) => { for (let i = 0; i < n; i++) P.step(dt, t0 + i * dt, ctx); };

export const tests = [
  {
    name: 'phys: flag off reaches no physics module or Rapier by a static import; the hooks are guarded and the vendored build is the hashed one',
    async fn() {
      const { physOn, PHYS_GATE } = await import('../../src/render3d/phys_flag.js');
      eq(physOn(), false, 'off in node (no ?phys=1)');
      eq(PHYS_GATE.on, false, 'the zone gate starts off');
      const seen = new Set(), todo = ['src/main.js', 'src/render3d/renderer3d.js'];
      while (todo.length) {
        const f = todo.pop();
        if (seen.has(f)) continue;
        seen.add(f);
        const s = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
        for (const m of s.matchAll(/^\s*(?:import|export)\s[^'";]*?from\s*['"](\.{1,2}\/[^'"]+)['"]|^\s*import\s*['"](\.{1,2}\/[^'"]+)['"]/gm)) {
          const to = path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1] || m[2]));
          if (to.endsWith('.js')) todo.push(to);
        }
      }
      assert(seen.size > 100, `the walk found the game (${seen.size} modules)`);
      eq([...seen].filter((f) => /render3d\/phys\/|vendor\/rapier/.test(f)).join(), '', 'no physics module behind a static import');
      const r = read('src/render3d/renderer3d.js');
      assert(/if \(physOn\(\) && !touchDev\) \{ PHYS_GATE\.on = true; import\('\.\/phys\/phys3d\.js'\)/.test(r), 'renderer3d.js: phys3d.js only by import() behind physOn() on a desktop');
      for (const l of r.split('\n').filter((x) => /\bphys\.(step|feed)\(/.test(x))) assert(/if \(phys\) phys\./.test(l), `renderer3d.js: guarded: ${l.trim().slice(0, 100)}`);
      assert(/if \(phys3d\) phys3d\.corpse\(a, e, st\.deadT, now\);/.test(read('src/render3d/actors.js')), 'actors.js: the corpse hook is guarded');
      const z = read('src/render3d/zone3d.js').split('\n').filter((x) => /physLoose/.test(x));
      eq(z.length, 1, 'zone3d.js: one hook line');
      assert(/^\s*if \(merge && PHYS_GATE\.on && /.test(z[0]) && /\bB\.instance\(pr, m, \{ tint \}\); .*return; \}/.test(z[0]), 'zone3d.js: only with the gate on, and the prop still drawn (as an instance)');
      assert(/import\('\.\.\/\.\.\/vendor\/rapier\/rapier3d-compat\.min\.js'\)|src = '\.\.\/\.\.\/vendor\/rapier\/rapier3d-compat\.min\.js'/.test(read('src/render3d/phys/phys3d.js')), 'phys3d.js loads the vendored build');
      const h = crypto.createHash('sha512').update(fs.readFileSync(path.join(ROOT, 'src/vendor/rapier/rapier3d-compat.min.js'))).digest('hex');
      assert(read('src/vendor/rapier/README.md').includes(h), 'the vendored file is the one its README hashes');
      assert(fs.existsSync(path.join(ROOT, 'src/vendor/rapier/LICENSE')) && /Apache License/.test(read('src/vendor/rapier/LICENSE')), 'Apache-2.0 LICENSE beside it');
      // the sim never reads the physics
      for (const f of fs.readdirSync(path.join(ROOT, 'src/sim'))) if (f.endsWith('.js')) assert(!/phys3d|phys_fit|rapier|physOn/.test(read(`src/sim/${f}`)), `src/sim/${f} knows nothing of the physics`);
    },
  },
  {
    name: 'phys: the pure part (shapes inside the box, a knock away from the blow, blast reach, area radius, the step budget)',
    fn() {
      const up = fitBody({ min: [-0.3, 0, -0.25], max: [0.3, 1.8, 0.25] });
      eq(up.length, 2); eq(up[0].axis, 'y'); assert(up[0].hh + up[0].r <= 0.9 + 1e-9, 'standing capsule inside the height');
      const low = fitBody({ min: [-0.25, 0, -0.6], max: [0.25, 0.8, 0.6] });
      eq(low[0].shape, 'rbox'); eq(low[1].axis, 'z'); eq(low[1].roll, 'z');
      assert(low[0].hz + low[0].b <= 0.6 && low[0].hx + low[0].b <= 0.25, 'rounded box inside the box');
      const k = knock([0, 0], [1, 0], 1, 3);
      assert(k.v[0] > 0 && Math.abs(k.v[2]) < 1e-9 && k.v[1] > 0, 'pushed away from the blow and up');
      assert(k.w[2] < 0, 'tips over away from the blow (top goes +x)');
      eq(blastKick({ at: [0, 0, 0], r: 2, k: 1 }, [3, 0, 0]), null, 'out of reach');
      const b = blastKick({ at: [0, 0, 0], r: 2, k: 1 }, [0.5, 0, 0], 1);
      assert(b && b.v[0] > 0 && b.v[1] > 0, 'kicked out and up');
      eq(areaOf({ area: { radius: 96, at: 'self' } }).r, 6); eq(areaOf({}), null);
      eq(stepsFor(0, 1 / 60).n, 1); eq(stepsFor(0, 0.25).n, CAPS.maxSteps, 'a slow frame runs at most the cap');
      assert(stepsFor(0, 0.25).acc < CAPS.step, 'and drops the rest');
      eq(tumbleKind({ type: 'creature', c: { family: 'kit', recipe: { body: 'blob' } } }), null, 'a blob keeps its splat');
      eq(tumbleKind({ type: 'creature', c: { family: 'kit', recipe: { body: 'humanoid', ghost: true } } }), null, 'a ghost keeps its fade');
      eq(tumbleKind({ type: 'creature', c: { family: 'human' } }, { body: 'humanoid' }), 'ragdoll', 'the rigged human foe: a ragdoll');
      eq(tumbleKind({ type: 'creature', c: { family: 'human' } }, { body: 'humanoid', ghost: 0.6 }), null, 'a human ghost keeps its fade');
      eq(tumbleKind({ type: 'creature', c: { family: 'kit', recipe: { body: 'quadruped' } } }), 'tumble');
    },
  },
  {
    name: 'phys: Rapier 0.21.0 runs; a corpse falls onto the drawn (sloped) ground, away from its killer, and lies there; undone if it lives again',
    async fn() {
      const R = await rapier();
      eq(R.version(), '0.21.0', 'the vendored version');
      setGroundY((x, z) => 0.3 * z - 0.05 * x);   // the heightfield must follow the drawn ground (x and z not swapped)
      try {
        const P = await phys();
        const scene = new THREE.Scene();
        const a = fakeFoe(scene, 7, 4, 3); a.root.position.y = 0.3 * 3 - 0.05 * 4;
        const at = (id) => (id === 1 ? new THREE.Vector3(2, 0, 3) : id === 7 ? a.root.position.clone() : null);
        P.feed([{ type: 'death', id: 7, killer: 1 }], 0, at);
        const e = { id: 7, dead: true };
        P.step(1 / 60, 0, { zoneKey: 'test' });
        P.corpse(a, e, 0, 0.01);
        eq(P.dev.corpses, 0, 'not before a step has run');
        P.step(1 / 60, 0.02, { zoneKey: 'test' });
        eq(P.dev.corpses, 1, 'the corpse has a body');
        for (let i = 0; i < 240; i++) { P.corpse(a, e, 0, i / 60); P.step(1 / 60, i / 60, { zoneKey: 'test' }); }
        const wp = new THREE.Vector3(); a.body.c.o.children[0].getWorldPosition(wp);   // the body's middle (its feet swing round in a roll)
        const piv = a.root.children.find((c) => c.name === 'phys_corpse');
        assert(piv, 'the body hangs from a pivot under its root');
        assert(wp.x > 4.15, `pushed away from the killer (x ${wp.x.toFixed(2)})`);
        // the lowest corner of the body's box sits on the drawn ground under that corner (a swapped x and z would not)
        const mesh = a.body.c.o.children[0]; mesh.updateMatrixWorld(true);
        const g = mesh.geometry; g.computeBoundingBox();
        let gap = Infinity;
        for (const cx of [g.boundingBox.min.x, g.boundingBox.max.x]) for (const cy of [g.boundingBox.min.y, g.boundingBox.max.y]) for (const cz of [g.boundingBox.min.z, g.boundingBox.max.z]) {
          const v = new THREE.Vector3(cx, cy, cz).applyMatrix4(mesh.matrixWorld); gap = Math.min(gap, v.y - (0.3 * v.z - 0.05 * v.x));
        }
        const upW = new THREE.Vector3(0, 1, 0).transformDirection(mesh.matrixWorld);
        if (process.env.PHYS_DEBUG) console.log('corpse', wp.toArray().map((v) => v.toFixed(2)), 'gap', gap.toFixed(3), 'up', upW.toArray().map((v) => v.toFixed(2)));
        assert(Math.abs(gap) < 0.1, `lies on the drawn ground (lowest corner ${gap.toFixed(3)} m off it)`);
        assert(upW.y < 0.7, `tipped over (its up now ${upW.y.toFixed(2)})`);
        e.dead = false; P.corpse(a, e, null, 5);
        assert(a.body.c.o.parent === a.root && !a.root.children.some((c) => c.name === 'phys_corpse'), 'a foe that lives again stands in its root');
        P.step(1 / 60, 5, { zoneKey: 'test' }); eq(P.dev.corpses, 0, 'and its body is gone');
      } finally { setGroundY(null); }
    },
  },
  {
    name: 'phys: a human foe falls as a ragdoll: eleven jointed capsules, the pelvis and head end on the ground, the bones follow',
    async fn() {
      const P = await phys();
      const scene = new THREE.Scene(), a = fakeHuman(scene, 9, 0, 0);
      const at = (id) => (id === 1 ? new THREE.Vector3(0, 0, -2) : id === 9 ? a.root.position.clone() : null);
      P.feed([{ type: 'death', id: 9, killer: 1 }], 0, at);
      P.step(1 / 60, 0, { zoneKey: 'rag' });
      P.corpse(a, { id: 9, dead: true, template: 'nh_watchman' }, 0, 0.01);
      P.step(1 / 60, 0.01, { zoneKey: 'rag' });
      eq(P.dev.corpses, 1); eq(P.dev.made.ragdolls, 1, 'made as a ragdoll');
      eq(P.world.bodies.len(), 11 + P.dev.patches + P.dev.walls, 'eleven bodies and the ground');
      for (let i = 0; i < 300; i++) P.step(1 / 60, i / 60, { zoneKey: 'rag' });
      a.root.updateMatrixWorld(true);
      const bone = (n) => { let b = null; a.body.c.o.traverse((x) => { if (x.name === n) b = x; }); return new THREE.Vector3().setFromMatrixPosition(b.matrixWorld); };
      const pel = bone('pelvis'), head = bone('Head');
      if (process.env.PHYS_DEBUG) console.log('rag', pel.toArray().map((v) => v.toFixed(2)), head.toArray().map((v) => v.toFixed(2)));
      assert(pel.y < 0.35 && head.y < 0.4, `lying down (pelvis ${pel.y.toFixed(2)}, head ${head.y.toFixed(2)})`);
      assert(pel.y > -0.05 && head.y > -0.05, 'not through the ground');
      assert(head.z > 0.3, `fell away from the killer (head z ${head.z.toFixed(2)})`);
      assert(Math.abs(bone('calf_l').distanceTo(bone('thigh_l')) - 0.42) < 0.03, 'the joints held (thigh length kept)');
    },
  },
  {
    name: 'phys: the caps hold (30 corpses at once: 8 move; a blast among 40 loose props: 16 move) and idle bodies are freed',
    async fn() {
      const P = await phys();
      const scene = new THREE.Scene(), at = (id) => new THREE.Vector3(id % 6, 0, Math.floor(id / 6));
      P.step(1 / 60, 0, { zoneKey: 'cap' });
      for (let id = 0; id < 30; id++) { const a = fakeFoe(scene, id, (id % 6) * 2, Math.floor(id / 6) * 2); P.corpse(a, { id, dead: true }, 0, 0.01); assert(P.dev.corpses <= CAPS.corpses || true); P.step(1 / 60, 0.01, { zoneKey: 'cap' }); assert(P.dev.corpses <= CAPS.corpses, `corpses ${P.dev.corpses}`); }
      eq(P.dev.corpses, CAPS.corpses, 'eight falling'); eq(P.dev.frozen + P.dev.kept, 22, 'the rest frozen at rest or (none at rest yet) kept today\'s death');
      // a zone group with 40 barrels kept as instances (as zone3d.js does with the gate on)
      const group = new THREE.Group(), geo = new THREE.CylinderGeometry(0.3, 0.3, 0.8), mat = new THREE.MeshBasicMaterial();
      const part = { geometry: geo, matrix: new THREE.Matrix4().makeTranslation(0, 0.4, 0), material: mat };
      const pr = { parts: [part], box: new THREE.Box3(new THREE.Vector3(-0.3, 0, -0.3), new THREE.Vector3(0.3, 0.8, 0.3)) };
      const im = new THREE.InstancedMesh(geo, mat, 40); group.add(im);
      group.userData.physLoose = [];
      for (let i = 0; i < 40; i++) {
        const m4 = new THREE.Matrix4().makeTranslation(30 + (i % 8) * 0.9, 0, 30 + Math.floor(i / 8) * 0.9);
        im.setMatrixAt(i, new THREE.Matrix4().multiplyMatrices(m4, part.matrix));
        group.userData.physLoose.push({ url: 'props/Barrel.gltf', pr, m4 });
      }
      im.computeBoundingSphere();
      const ctx = { zoneKey: 'cap', group };
      P.step(1 / 60, 1, ctx);
      eq(P.dev.mapped, 40, 'every loose prop found in its instanced mesh');
      const before = new THREE.Matrix4(); im.getMatrixAt(20, before);
      P.feed([{ type: 'damage', src: 1, dst: 2, ability: 'nova', amount: 50, result: 'hit' }, { type: 'damage', src: 1, dst: 3, ability: 'nova', amount: 50, result: 'hit' }], 1,
        (id) => (id === 1 ? new THREE.Vector3(33, 0, 32) : new THREE.Vector3(33.2 + id * 0.1, 0, 32.2)));
      P.step(1 / 60, 1.01, ctx);
      assert(P.dev.props > 0 && P.dev.props <= CAPS.props, `props moving ${P.dev.props}`);
      eq(P.dev.bodies <= CAPS.corpses + CAPS.props, true, 'never more bodies than both caps');
      run(P, 120, ctx, 1 / 60, 1.02);
      let moved = 0; const m = new THREE.Matrix4();
      for (let i = 0; i < 40; i++) { im.getMatrixAt(i, m); const p0 = group.userData.physLoose[i].m4.elements; if (Math.hypot(m.elements[12] - p0[12], m.elements[14] - p0[14]) > 0.05 || Math.abs(m.elements[5] - 1) > 0.05) moved++; }
      assert(moved >= 3 && moved <= CAPS.props, `the blast moved some props, no more than the cap (${moved})`);
      assert(P.dev.maxBodies <= CAPS.corpses + CAPS.props, `peak bodies ${P.dev.maxBodies}`);
      run(P, 60 * 12, ctx, 1 / 60, 3);
      eq(P.dev.props, 0, 'props asleep or past their life are frozen and their bodies freed');
    },
  },
  {
    name: 'phys: a death beside a wall never ends inside the wall (ragdoll and tumbling body, killer on the far side)',
    async fn() {
      // verify 12/27: the walls a body started overlapping were dropped, and a foe dying half a step from one fell into it
      const zone = { w: 24, h: 24, collision: Array.from({ length: 24 }, () => '.'.repeat(11) + '#' + '.'.repeat(12)) };   // solid column x 11..12
      const P = await phys();
      let worst = -Infinity, runs = 0;
      for (const x0 of [10.3, 10.5, 10.7]) for (let id = 2; id < 6; id++) {
        const ctx = { zoneKey: `wall${x0}_${id}`, zone }, scene = new THREE.Scene(), a = fakeHuman(scene, id, x0, 10.5);
        const at = (i) => (i === 1 ? new THREE.Vector3(x0 - 1.3, 0, 10.5) : i === id ? a.root.position.clone() : null);
        scene.updateMatrixWorld(true);   // (as a drawn frame leaves it)
        P.step(1 / 60, 0, ctx);
        P.feed([{ type: 'death', id, killer: 1 }], 0, at);
        P.corpse(a, { id, dead: true }, 0, 0.01);
        run(P, 180, ctx, 1 / 60, 0.02);
        a.root.updateMatrixWorld(true);
        let mx = -Infinity; a.root.traverse((b) => { if (b.isBone) mx = Math.max(mx, new THREE.Vector3().setFromMatrixPosition(b.matrixWorld).x); });
        worst = Math.max(worst, mx); runs++;
      }
      assert(worst < 11.05, `no ragdoll bone past the wall face at x 11 (worst ${worst.toFixed(3)} over ${runs} deaths)`);
      assert(P.dev.walls > 0, 'the wall stood as boxes');
      // a wide beast whose box starts 5 cm into the wall: moved out, then falls against it
      let worstB = -Infinity;
      for (let id = 20; id < 24; id++) {
        const ctx = { zoneKey: `wallB${id}`, zone }, scene = new THREE.Scene(), a = fakeFoe(scene, id, 10.6, 10.5, { size: [0.9, 1.0, 1.6] });
        const at = (i) => (i === 1 ? new THREE.Vector3(9.3, 0, 10.5) : i === id ? a.root.position.clone() : null);
        P.step(1 / 60, 0, ctx);
        P.feed([{ type: 'death', id, killer: 1 }], 0, at);
        P.corpse(a, { id, dead: true }, 0, 0.01);
        for (let i = 0; i < 180; i++) { P.corpse(a, { id, dead: true }, 0, 0.02 + i / 60); P.step(1 / 60, 0.02 + i / 60, ctx); }
        const mesh = a.body.c.o.children[0]; a.root.updateMatrixWorld(true);
        const g = mesh.geometry; g.computeBoundingBox();
        for (const cx of [g.boundingBox.min.x, g.boundingBox.max.x]) for (const cy of [g.boundingBox.min.y, g.boundingBox.max.y]) for (const cz of [g.boundingBox.min.z, g.boundingBox.max.z]) worstB = Math.max(worstB, new THREE.Vector3(cx, cy, cz).applyMatrix4(mesh.matrixWorld).x);
      }
      assert(P.dev.pushed >= 4, `the beasts that started in the wall were moved out (${P.dev.pushed})`);
      assert(worstB < 11.05, `no beast corner past the wall face (worst ${worstB.toFixed(3)})`);
    },
  },
  {
    name: 'phys: beasts of every size dying against the real town walls, corners and doorways (all angles) are never thrown and never end in a wall',
    async fn() {
      // verify 12/28: a 1.8 m beast started 0.76 m into the town wall (cell 167,149) and was thrown 7 m in node, 20 to 40 m
      // in the browser, ending inside solid cells
      const zone = buildContent().zones.world, C = zone.collision;
      const solid = (x, z) => (C[Math.floor(z)] || '')[Math.floor(x)] === '#';
      const open = (x, z) => (C[z] || '')[x] === '.';
      // sites: [x, z of the foe, the push toward the solid side]; the verifier's town wall spots first, then a scan
      const sites = [[167.86, 149.75, [1, 0]], [167.86, 148.75, [1, 0]], [167.86, 150.75, [1, 0]]];
      const found = { wall: 0, corner: 0, door: 0 };
      for (let z = 120; z < 175 && (found.wall + found.corner + found.door) < 9; z++) for (let x = 150; x < 215; x++) {
        if (!open(x, z)) continue;
        const E = !open(x + 1, z), W = !open(x - 1, z), N = !open(x, z - 1), S = !open(x, z + 1);
        if (found.corner < 3 && E && S && !W && !N) { sites.push([x + 0.8, z + 0.8, [0.7, 0.7]]); found.corner++; }
        else if (found.door < 3 && E && W && !N && !S) { sites.push([x + 0.5, z + 0.5, [0, 1]]); found.door++; }
        else if (found.wall < 3 && E && !W && !N && !S && open(x - 1, z) && open(x - 2, z)) { sites.push([x + 0.85, z + 0.5, [1, 0]]); found.wall++; }
      }
      assert(found.corner >= 2 && found.door >= 2 && found.wall >= 2, `the scan found sites ${JSON.stringify(found)}`);
      const P = await phys();
      const sizes = [[0.4, 0.5, 0.8], [0.5, 0.9, 1.4], [0.6, 1.0, 1.8], [0.9, 1.4, 2.4]];
      let n = 0, worst = 0, inWall = [], far = [];
      const trial = (spots, size, yaw, tag) => {
        const scene = new THREE.Scene(), ctx = { zoneKey: `beast${n++}`, zone };
        const F = spots.map(([x, z, d], i) => { const a = fakeFoe(scene, 10 + i, x, z, { size }); a.root.rotation.y = yaw + i * 0.7; return { a, x, z, d }; });
        scene.updateMatrixWorld(true);
        const start = F.map((f) => new THREE.Box3().setFromObject(f.a.body.c.o).getCenter(new THREE.Vector3()));
        P.feed(F.map((f) => ({ type: 'death', id: f.a.id, killer: 100 + f.a.id })), 0, (i) => { const f = F.find((g) => g.a.id === i || g.a.id + 100 === i); if (!f) return null; return f.a.id === i ? f.a.root.position.clone() : new THREE.Vector3(f.x - f.d[0] * 1.3, 0, f.z - f.d[1] * 1.3); });
        P.step(1 / 60, 0, ctx);
        for (let i = 0; i < 180; i++) { for (const f of F) P.corpse(f.a, { id: f.a.id, dead: true }, 0, 0.01 + i / 60); P.step(1 / 60, 0.02 + i / 60, ctx); }
        scene.updateMatrixWorld(true);
        F.forEach((f, i) => {
          const c = new THREE.Box3().setFromObject(f.a.body.c.o).getCenter(new THREE.Vector3()), d = Math.hypot(c.x - start[i].x, c.z - start[i].z);
          worst = Math.max(worst, d);
          if (d > 1.55) far.push(`${tag} ${d.toFixed(1)} m`);
          if (solid(c.x, c.z)) inWall.push(`${tag} (${c.x.toFixed(2)}, ${c.z.toFixed(2)})`);
        });
      };
      for (const size of sizes) {
        for (const [x, z, d] of sites) for (let k = 0; k < 8; k++) trial([[x, z, d]], size, k * Math.PI / 4, `${size[2]} m at ${x},${z} yaw ${k * 45}`);
        trial(sites.slice(0, 3).concat(sites.slice(0, 3).map(([x, z, d]) => [x - 0.6, z + 0.3, d])), size, 1.57, `${size[2]} m six at the town wall`);
      }
      if (process.env.PHYS_DEBUG) console.log('beasts', n, 'worst travel', worst.toFixed(2), 'netStops', P.dev.netStops, 'kept', P.dev.kept, 'pushed', P.dev.pushed);
      eq(CAPS.travel, 1.5, 'the travel cap'); eq(far.length, 0, `none travels past 1.5 m (worst ${worst.toFixed(2)} m): ${far.slice(0, 4).join('; ')}`);
      eq(inWall.length, 0, `none ends with its middle in a solid cell: ${inWall.slice(0, 4).join('; ')}`);
      assert(P.dev.pushed > 20, `bodies that started in a wall were moved out (${P.dev.pushed})`);
    },
  },
  {
    name: 'phys: the safety net: a corpse shot off (any kind) is slowed, and past 1.5 m it is let go into today\'s death at its last good spot',
    async fn() {
      const P = await phys(), scene = new THREE.Scene(), ctx = { zoneKey: 'net' };
      const h = fakeHuman(scene, 31, 5, 5), b = fakeFoe(scene, 32, 9, 5, { size: [0.6, 1.0, 1.8] });
      scene.updateMatrixWorld(true);
      P.step(1 / 60, 0, ctx);
      P.corpse(h, { id: 31, dead: true }, 0, 0.01); P.corpse(b, { id: 32, dead: true }, 0, 0.01);
      eq(P.dev.corpses, 0); P.step(1 / 60, 0.02, ctx); eq(P.dev.corpses, 2, 'both have bodies');
      for (const rb of h.lrPhys.rag.bodies) rb.setLinvel({ x: 40, y: 0, z: 0 }, true);
      b.lrPhys.rb.setLinvel({ x: 0, y: 0, z: 40 }, true);
      P.step(1 / 60, 0.04, ctx);
      const sp = (rb) => { const v = rb.linvel(); return Math.hypot(v.x, v.y, v.z); };
      if (h.lrPhys.rb) assert(Math.max(...h.lrPhys.rag.bodies.map(sp)) <= 8.01, 'the ragdoll slowed to 8 m/s');
      for (let i = 0; i < 60; i++) { P.corpse(h, { id: 31, dead: true }, 0, 0.05 + i / 60); P.corpse(b, { id: 32, dead: true }, 0, 0.05 + i / 60); P.step(1 / 60, 0.05 + i / 60, ctx); }
      eq(P.dev.netStops, 2, 'both let go'); eq(P.dev.corpses, 0, 'their bodies gone');
      eq(h.lrPhys.net, 'far'); eq(b.lrPhys.net, 'far');
      scene.updateMatrixWorld(true);
      const pel = new THREE.Vector3(); h.root.traverse((x) => { if (x.name === 'pelvis') x.getWorldPosition(pel); });
      assert(Math.hypot(pel.x - 5, pel.z - 5) < 0.05, `the ragdoll is back at its root for today's death (${pel.x.toFixed(2)}, ${pel.z.toFixed(2)})`);
      const c = new THREE.Box3().setFromObject(b.body.c.o).getCenter(new THREE.Vector3());
      assert(Math.hypot(c.x - 9, c.z - 5) <= 1.5 && Math.abs(c.z - 5) > 0.05, `the beast stands at its last good spot, within 1.5 m (${c.x.toFixed(2)}, ${c.z.toFixed(2)})`);
      const up = new THREE.Vector3(0, 1, 0).transformDirection(b.body.c.o.children[0].matrixWorld);
      assert(up.y > 0.99, 'upright on its pivot, for its own death pose');
    },
  },
  {
    name: 'phys: past the cap a ragdoll keeps the pose it fell in (held over the clip player) until its fade',
    async fn() {
      // verify 12/27: the 9th corpse froze the oldest, whose bones went back to the death clip (it stood up again)
      const P = await phys(), scene = new THREE.Scene(), ctx = { zoneKey: 'hold' };
      const clip = new THREE.AnimationClip('Death01', 2, [new THREE.VectorKeyframeTrack('pelvis.position', [0, 2], [0, 0.95, 0, 0, 0.5, 0])]);
      const all = []; let t = 0;
      const spawn = (id) => { const a = fakeHuman(scene, id, id * 3, 0); const mixer = new THREE.AnimationMixer(a.body.c.o); const act = mixer.clipAction(clip); act.setLoop(THREE.LoopOnce); act.clampWhenFinished = true; act.play(); scene.updateMatrixWorld(true); all.push({ a, id, mixer, t0: t }); };
      const py = (c) => { scene.updateMatrixWorld(true); let y; c.a.root.traverse((b) => { if (b.name === 'pelvis') y = new THREE.Vector3().setFromMatrixPosition(b.matrixWorld).y; }); return y; };
      const frame = () => { t += 1 / 60; for (const c of all) { c.mixer.update(1 / 60); P.corpse(c.a, { id: c.id, dead: true }, c.t0, t); } P.step(1 / 60, t, ctx); };
      P.step(1 / 60, 0, ctx);
      for (let id = 1; id <= 8; id++) spawn(id);
      for (let i = 0; i < 90; i++) frame();   // (about 1.3 s to come to rest; one still falling is never frozen)
      const before = all.map(py);
      for (let id = 9; id <= 12; id++) spawn(id);
      for (let i = 0; i < 60; i++) frame();
      const later = all.slice(0, 8).map(py);
      eq(P.dev.frozen, 4, 'four retired past the cap');
      eq(all.slice(0, 8).filter((c) => c.a.lrPhys && c.a.lrPhys.hold).length, 4, 'and their poses held');
      for (let i = 0; i < 8; i++) assert(later[i] < 0.3 && Math.abs(later[i] - before[i]) < 0.1, `corpse ${i + 1} stays down (pelvis ${before[i].toFixed(2)} -> ${later[i].toFixed(2)}; the clip alone would hold it at 0.5 or more)`);
    },
  },
  {
    name: 'phys: a prop on a solid (sim) cell only rocks in place and settles back; one on an open cell slides; props stop at a live body',
    async fn() {
      // verify 12/27: a knocked barrel left its sim collision behind (the hero blocked by an empty spot, through the barrel)
      const zone = { w: 40, h: 40, collision: Array.from({ length: 40 }, (_, z) => (z === 31 ? '.'.repeat(31) + '#' + '.'.repeat(8) : '.'.repeat(40))) };
      const P = await phys({ abilities: { quake: { id: 'quake', area: { radius: 48, at: 'target' } } } });
      const geo = new THREE.CylinderGeometry(0.3, 0.3, 0.8), mat = new THREE.MeshBasicMaterial();
      const part = { geometry: geo, matrix: new THREE.Matrix4().makeTranslation(0, 0.4, 0), material: mat };
      const pr = { parts: [part], box: new THREE.Box3(new THREE.Vector3(-0.3, 0, -0.3), new THREE.Vector3(0.3, 0.8, 0.3)) };
      const mkGroup = (spots) => {
        const group = new THREE.Group(), im = new THREE.InstancedMesh(geo, mat, spots.length); group.add(im); group.userData.physLoose = [];
        spots.forEach(([x, z], i) => { const m4 = new THREE.Matrix4().makeTranslation(x, 0, z); im.setMatrixAt(i, new THREE.Matrix4().multiplyMatrices(m4, part.matrix)); group.userData.physLoose.push({ url: 'props/Barrel.gltf', pr, m4 }); });
        im.computeBoundingSphere();
        return { group, im };
      };
      const { group, im } = mkGroup([[31.5, 31.5], [33.5, 31.5]]);
      const ctx = { zoneKey: 'obst', zone, group };
      P.step(1 / 60, 0, ctx);
      eq(P.dev.mapped, 2); eq(P.dev.obstacles, 1, 'the barrel on the solid cell is an obstacle');
      const start = new THREE.Matrix4(); im.getMatrixAt(0, start);
      // an area spell between them and a plain hit beside the obstacle
      P.feed([{ type: 'damage', src: 1, dst: 2, ability: 'quake', amount: 40, result: 'hit' }, { type: 'damage', src: 1, dst: 3, ability: 'quake', amount: 40, result: 'hit' }], 0.01,
        (id) => (id === 1 ? new THREE.Vector3(28, 0, 31.5) : id === 2 ? new THREE.Vector3(32.4, 0, 31.4) : new THREE.Vector3(32.6, 0, 31.6)));
      const m = new THREE.Matrix4(); let maxTilt = 0, outside = 0, bodied = 0;
      for (let i = 0; i < 180; i++) {
        P.step(1 / 60, 0.02 + i / 60, ctx);
        im.getMatrixAt(0, m);
        maxTilt = Math.max(maxTilt, Math.acos(Math.min(1, m.elements[5])));
        const fx = m.elements[12], fz = m.elements[14];
        if (fx < 31 || fx > 32 || fz < 31 || fz > 32) outside++;
        if (P.props.list[0].L) bodied++;
      }
      assert(maxTilt > 0.08, `the obstacle rocked (${maxTilt.toFixed(3)} rad)`);
      eq(outside, 0, 'never left its cell'); eq(bodied, 0, 'never a free body');
      im.getMatrixAt(0, m);
      assert(m.elements.every((v, k) => Math.abs(v - start.elements[k]) < 1e-6), 'and stands exactly where it stood');
      eq(P.dev.wobbles, 0, 'settled');
      im.getMatrixAt(1, m);
      assert(Math.hypot(m.elements[12] - 33.5, m.elements[14] - 31.5) > 0.3, `the decorative barrel slid off (${Math.hypot(m.elements[12] - 33.5, m.elements[14] - 31.5).toFixed(2)} m)`);
      // a live body 1.2 m down the kick: the barrel stops at it (and without it, goes past)
      const fly = async (withActor) => {
        const Q = await phys(), g = mkGroup([[10, 10]]), scene = new THREE.Scene();
        const npc = { id: 60, kind: 'npc', e: { id: 60, dead: false }, height: 1.8, root: new THREE.Group() }; npc.root.position.set(11.2, 0, 10); scene.add(npc.root);
        const c = { zoneKey: 'npc', group: g.group, actors: withActor ? () => [npc] : null };
        Q.step(1 / 60, 0, c);
        Q.feed([{ type: 'death', id: 50, killer: null }], 0.01, (id) => (id === 50 ? new THREE.Vector3(9.5, 0, 10) : null));
        let mx = -Infinity;
        for (let i = 0; i < 420; i++) { Q.step(1 / 60, 0.02 + i / 60, c); g.im.getMatrixAt(0, m); mx = Math.max(mx, m.elements[12]); }
        return { mx, actors: Q.dev.actors };
      };
      const free = await fly(false), blocked = await fly(true);
      assert(free.mx > 11.3, `the control: with no body there the barrel flies past x 11.3 (${free.mx.toFixed(2)})`);
      assert(blocked.mx < 11.0, `stopped at the live body at x 11.2 (barrel centre reached ${blocked.mx.toFixed(2)})`);
      eq(blocked.actors, 0, 'its capsule went when the barrel stopped moving (asleep or past its life)');
      // a zone change while a barrel is in the air: it is set down upright where it is (the old zone's group is kept)
      {
        const Q = await phys(), g = mkGroup([[10.5, 10.5]]), c = { zoneKey: 'za', group: g.group };
        Q.step(1 / 60, 0, c);
        Q.feed([{ type: 'death', id: 5, killer: null }], 0.01, (id) => (id === 5 ? new THREE.Vector3(9.8, 0, 10.5) : null));
        for (let i = 0; i < 18; i++) Q.step(1 / 60, 0.02 + i / 60, c);
        g.im.getMatrixAt(0, m); assert(m.elements[13] > 0.45, `in the air (${m.elements[13].toFixed(2)})`);
        Q.step(1 / 60, 0.4, { zoneKey: 'zb', group: new THREE.Group() });
        g.im.getMatrixAt(0, m);
        assert(Math.abs(m.elements[13] - 0.4) < 1e-6 && Math.abs(m.elements[5] - 1) < 1e-6, `set down upright (foot ${(m.elements[13] - 0.4).toFixed(2)}, up ${m.elements[5].toFixed(2)})`);
      }
    },
  },
  {
    name: 'phys: a seeded fight hashes the same on every tick with the physics fed its events and stepped (render only)',
    async fn() {
      const C0 = buildContent();
      const C = { ...C0, spawns: C0.spawns.filter((s) => s.mob === 'ink_slime').slice(0, 6), nightSpawns: [] };
      const fight = (P) => {
        const w = createWorld({ seed: 77, content: C, day: 2 });
        const first = w.state.ents.find((e) => e.kind === 'mob');
        const hero = w.addPlayer({ name: 'Ash', cls: 'warden', level: 20, gearMode: 'design', zone: first.zone, x: Math.floor(first.x / 256) - 2, y: Math.floor(first.y / 256) });
        const scene = P ? new THREE.Scene() : null, bodies = new Map(), hashes = [];
        const at = (id) => { const e = id != null ? w.get(id) : null; return e ? new THREE.Vector3(e.x / 256, 0, e.y / 256) : null; };
        let deaths = 0;
        for (let t = 1; t <= 900; t++) {
          const p = w.get(hero), mobs = w.state.ents.filter((e) => e.kind === 'mob' && !e.dead && e.zone === p.zone);
          const m = mobs.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
          if (m && t % 5 === 0) { w.enqueue(hero, { t: 'target', id: m.id }); w.enqueue(hero, { t: 'attack', id: m.id }); const d = Math.hypot(m.x - p.x, m.y - p.y) / 256; w.enqueue(hero, d > 1.2 ? { t: 'move', dx: Math.sign(m.x - p.x), dy: Math.sign(m.y - p.y) } : { t: 'move', dx: 0, dy: 0 }); }
          if (t % 12 === 0) w.enqueue(hero, { t: 'cast', slot: 1 + ((t / 12) % 3) });
          const ev = w.step();
          deaths += ev.filter((x) => x.type === 'death').length;
          if (P) {
            const now = t / 20;
            P.feed(ev, now, at);
            for (const x of ev) if (x.type === 'death' && !bodies.has(x.id)) { const e = w.get(x.id); if (e) bodies.set(x.id, { a: fakeFoe(scene, x.id, e.x / 256, e.y / 256), t: now }); }
            for (const [id, b] of bodies) { const e = w.get(id); P.corpse(b.a, { id, dead: !!(e && e.dead) }, b.t, now); }
            P.step(1 / 20, now, { zoneKey: 'fight' });
          }
          hashes.push(w.hash());
        }
        return { hashes, deaths };
      };
      const plain = fight(null);
      const P = await phys();
      const withPhys = fight(P);
      assert(plain.deaths >= 2, `the fight kills foes (${plain.deaths})`);
      assert(P.dev.made.corpses >= 2, `the physics made corpses (${P.dev.made.corpses})`);
      eq(withPhys.hashes.length, plain.hashes.length);
      for (let i = 0; i < plain.hashes.length; i++) if (plain.hashes[i] !== withPhys.hashes[i]) throw new Error(`state hash differs at tick ${i + 1}`);
    },
  },
];
