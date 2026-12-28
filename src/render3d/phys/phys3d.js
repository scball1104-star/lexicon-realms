// Render-only physics (phys lane, 2026-12-26, BACKLOG 246, Scott 12/25 "OK Rapier"). Loaded only with ?phys=1 on a
// desktop (renderer3d.js imports this file behind physOn(); this file loads the vendored Rapier 0.21.0, -compat build
// with its wasm inside: src/vendor/rapier). Nothing here writes the sim or the snapshot: it moves drawn things only, so
// replays, spectate and co-op never see it.
//
//   const P = createPhys3d(THREE, { abilities })        Rapier loads in the background; until then nothing changes
//   P.corpse(a, e, deadT, now)   actors.js, every creature body each frame after its update: a fresh corpse of a solid
//                                body (phys_fit.js tumbleKind) falls and tumbles instead of its death pose, then fades as
//                                today (actors.js still fades it and removes it at CORPSE_SECS)
//   P.feed(events, now, at)      the sim's events: deaths and hits say where a blow came from; hits, deaths and area
//                                spells near loose props (barrels, crates, sacks) knock them over
//   P.step(dt, now, ctx)         ctx { zoneKey, zone, group, actors }: the fixed steps, then the bodies' poses onto the
//                                drawn things (actors: actors.js list(), the live bodies props bump into instead of through)
//   P.dev                        counts for drivers and tests: { ready, failed, corpses, props, bodies, stepMs, ... }
//
// Budget (phys_fit.js CAPS): at most 8 corpses (a 9th freezes the oldest one at rest, or keeps today's death if none is)
// and 16 props moving, 3 fixed steps of 1/60 s a frame; a prop asleep for 0.4 s (or moving 6 s) is frozen where it lies
// and its body removed; with nothing moving for 5 s the ground patches and walls go too. Ground: small heightfields
// sampled from the shown ground (ground_plan.js groundY) where bodies fall;
// walls: a box per solid map cell next to a falling body (not the cell under its centre; a body that starts overlapping
// one is moved out of it first, so it cannot fall into a wall; verify 12/27). Loose props on a solid cell are sim
// obstacles: they only rock in place and settle back (their collision stays where it is), and stand as fixed shapes for
// the others; props on an open cell are decorative and slide and tumble.
import { groundY } from '../ground_plan.js';
import { CAPS, GROUPS, tumbleKind, fitBody, propShape, knock, blastKick, areaOf, stepsFor } from './phys_fit.js';
import { makeRagdoll } from './phys_ragdoll.js';
import { RECIPES, EXTRA_RECIPES } from '../creature_recipes.js';

const PATCH = 16;          // m: ground patches on a 16 m grid, each sampled 1 m apart with 2 m of overlap
const PATCH_N = 20;        // cells per side (20 m)
const HIT_R = 1.4, DEATH_R = 2.0;   // m: how far a plain blow and a death reach loose props
const WOB = Object.freeze({ secs: 1.6, w: 11, decay: 3.2, max: 0.3 });   // an obstacle prop's rock: s, rad/s, 1/s, rad
const ACTOR_R = 0.3;       // m: a live body's capsule radius (props bump into it)
const ACTOR_NEAR = 2.5;    // m: live bodies this close to a moving prop get a (kinematic) capsule
const FRESH = 0.35;        // s: a corpse older than this when Rapier is ready keeps today's death pose
const LOOSE_BOUND = 3;     // m added to a moved prop mesh's bounding sphere (it never travels that far)
const NEIGHBOUR_R = 1.7;   // m: loose props this close to a kicked one get a body to be knocked into

export function createPhys3d(THREE, { abilities = null, R = null, src = '../../vendor/rapier/rapier3d-compat.min.js' } = {}) {
  let RAP = null, world = null;
  const dev = { ready: false, failed: null, corpses: 0, props: 0, bodies: 0, stepMs: 0, steps: 0, patches: 0, walls: 0, made: { corpses: 0, props: 0, wobbles: 0 }, frozen: 0, kept: 0, netStops: 0, maxBodies: 0, loose: 0, mapped: 0, obstacles: 0, wobbles: 0, actors: 0, pushed: 0 };
  const ready = (R ? Promise.resolve(R) : import(src).then((m) => m.default || m))
    .then(async (M) => { await M.init(); RAP = M; dev.ready = true; })
    .catch((e) => { dev.failed = String(e && e.message || e); console.warn('Lexicon Realms phys: Rapier did not load; deaths and props stay as they are', e); });

  const live = [];              // { kind: 'corpse' | 'prop', rb, a?, prop?, t0, rest }
  const wobbles = [];           // obstacle props rocking in place (no body)
  const actorRb = new Map();    // live actor -> its kinematic capsule (only while a prop moves near it)
  const patches = new Map(), walls = new Map();
  const deaths = new Map(), hits = new Map();   // id -> { from: [x, z], k, t }
  let sources = [];             // knocks waiting for the next step: { at: [x, y, z], r, k, t }
  const lastKnocks = [], missed = [];   // the last knocks, loose props not found among the instances (dev.look)
  let acc = 0, zoneKey = null, zone = null, props = null, idleT = 0, lastNow = 0;
  const v3 = new THREE.Vector3(), q = new THREE.Quaternion(), qi = new THREE.Quaternion(), m4 = new THREE.Matrix4(), m5 = new THREE.Matrix4();
  const sc = new THREE.Vector3(), box = new THREE.Box3(), mb = new THREE.Box3();

  const abil = (id) => { if (!abilities || id == null) return null; if (abilities instanceof Map) return abilities.get(id) || null; if (Array.isArray(abilities)) return abilities.find((x) => x && x.id === id) || null; return abilities[id] || null; };

  function newWorld() {
    if (world) world.free();
    world = new RAP.World({ x: 0, y: CAPS.gravity, z: 0 });
    patches.clear(); walls.clear(); live.length = 0; actorRb.clear();
  }
  function freeStatic() {
    for (const rb of patches.values()) world.removeRigidBody(rb);
    for (const rb of walls.values()) world.removeRigidBody(rb);
    patches.clear(); walls.clear();
  }
  /** The ground under x, z: a 20 m heightfield on the 16 m grid (built once while bodies move there). */
  function ground(x, z) {
    const i = Math.floor(x / PATCH), j = Math.floor(z / PATCH), k = `${i},${j}`;
    if (patches.has(k)) return;
    const cx = (i + 0.5) * PATCH, cz = (j + 0.5) * PATCH, n = PATCH_N, span = PATCH + 4, sp = span / n;
    const hs = new Float32Array((n + 1) * (n + 1));
    // Rapier's heights are column-major: column = x, row = z, centred on the body (tested in qa/tests/phys.test.mjs)
    for (let c = 0; c <= n; c++) for (let r = 0; r <= n; r++) hs[c * (n + 1) + r] = groundY(cx - span / 2 + c * sp, cz - span / 2 + r * sp);
    const rb = world.createRigidBody(RAP.RigidBodyDesc.fixed().setTranslation(cx, 0, cz));
    world.createCollider(RAP.ColliderDesc.heightfield(n, n, hs, { x: span, y: 1, z: span }).setFriction(0.9), rb);
    patches.set(k, rb);
  }
  const solidAt = (cx, cz) => !!(zone && zone.collision && cz >= 0 && cx >= 0 && cz < zone.h && cx < zone.w && zone.collision[cz][cx] === '#');
  /** A solid cell that stands as a whole-cell box (not one under a loose prop). */
  const wallBox = (cx, cz) => solidAt(cx, cz) && !(props && (props.cells.has(`${cx},${cz}`) || props.obst.has(`${cx},${cz}`)));
  /** Solid map cells round x, z (2 tiles) become 3 m boxes filling the cell, except the cell under x, z itself; a cell
   *  under obstacle props gets their own shapes (fixed), a decorative prop's cell nothing (the prop moves). */
  function wallsNear(x, z) {
    if (!zone || !zone.collision) return;
    const tx = Math.floor(x), tz = Math.floor(z);
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      const cx = tx + dx, cz = tz + dz, k = `${cx},${cz}`;
      if (walls.has(k) || !solidAt(cx, cz) || (dx === 0 && dz === 0)) continue;
      if (props && props.cells.has(k)) continue;
      if (props && props.obst.has(k)) {
        const rb = world.createRigidBody(RAP.RigidBodyDesc.fixed());
        for (const P of props.obst.get(k)) {
          const W = P.W || null, pos = W ? W.pos0 : P.pos, quat = W ? W.quat0 : P.quat;
          v3.copy(P.ctr).applyQuaternion(quat).add(pos);
          world.createCollider(collider(P.shape).setTranslation(v3.x, v3.y, v3.z).setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w }).setFriction(0.8), rb);
        }
        walls.set(k, rb);
        continue;
      }
      const gy = groundY(cx + 0.5, cz + 0.5);
      const rb = world.createRigidBody(RAP.RigidBodyDesc.fixed().setTranslation(cx + 0.5, gy + 1.0, cz + 0.5));
      world.createCollider(RAP.ColliderDesc.cuboid(0.5, 1.5, 0.5).setFriction(0.6), rb);
      walls.set(k, rb);
    }
  }
  /** Does world box b (moved by sx, sz) overlap a wall cell other than (c0x, c0z)? (the overlap of the first, or null) */
  function wallHit(b, sx, sz, c0x, c0z) {
    const x0 = b.min.x + sx, x1 = b.max.x + sx, z0 = b.min.z + sz, z1 = b.max.z + sz;
    for (let cz = Math.floor(z0); cz <= Math.floor(z1 - 1e-6); cz++) for (let cx = Math.floor(x0); cx <= Math.floor(x1 - 1e-6); cx++) {
      if ((cx === c0x && cz === c0z) || !wallBox(cx, cz)) continue;
      const o = [x1 - cx, cx + 1 - x0, z1 - cz, cz + 1 - z0];
      if (o.every((v) => v > 1e-4)) return o;
    }
    return null;
  }
  /** How far to move a body whose world box b starts overlapping wall cells (all but the cell under its root, the sim's
   *  own open cell, at cx, cz): { x, z, left }, at most `cap` m. left: still overlapping after the move (the caller
   *  then keeps today's death). The whole box counts, so a long beast across a wall is moved its full length out (a
   *  1.8 m beast started 0.76 m into the town wall and was thrown 7 to 40 m, verify 12/28). */
  function pushOut(b, cx, cz, cap = 1.2) {
    if (!zone || !zone.collision || !wallHit(b, 0, 0, cx, cz)) return { x: 0, z: 0, left: false };
    // the shortest move that clears every wall cell at once (rings of 5 cm, 16 ways round; one cell at a time could
    // push a body from one wall cell into the next and back)
    for (let r = 0.05; r <= cap + 1e-6; r += 0.05) for (let k = 0; k < 16; k++) {
      const a = k * Math.PI / 8, x = Math.round(Math.cos(a) * r * 1000) / 1000, z = Math.round(Math.sin(a) * r * 1000) / 1000;
      if (!wallHit(b, x, z, cx, cz)) return { x, z, left: false };
    }
    return { x: 0, z: 0, left: true };
  }
  const capsule = (s) => { const c = RAP.ColliderDesc.capsule(s.hh, s.r); if (s.axis === 'x') c.setRotation(quatOf(0, 0, Math.PI / 2)); else if (s.axis === 'z') c.setRotation(quatOf(Math.PI / 2, 0, 0)); return c; };
  function quatOf(x, y, z) { q.setFromEuler(new THREE.Euler(x, y, z)); return { x: q.x, y: q.y, z: q.z, w: q.w }; }
  function collider(s) {
    if (s.shape === 'capsule') return capsule(s);
    if (s.shape === 'rbox') return RAP.ColliderDesc.roundCuboid(s.hx, s.hy, s.hz, s.b);
    if (s.shape === 'cyl') return RAP.ColliderDesc.cylinder(s.hh, s.r);
    return RAP.ColliderDesc.cuboid(s.hx, s.hy, s.hz);
  }
  function remove(L) {
    const i = live.indexOf(L);
    if (i >= 0) live.splice(i, 1);
    if (L.rag) { if (world) L.rag.free(); } else if (L.rb && world) world.removeRigidBody(L.rb);
    L.rb = null;
  }

  // ---------- corpses ----------
  /** The body's box in its root's space, meshes only (glow sprites and auras would swell it). */
  function rootBox(a, o) {
    const root = a.root;
    root.updateMatrixWorld(true);
    m4.copy(root.matrixWorld).invert();
    box.makeEmpty();
    o.traverse((m) => {
      if (!m.isMesh || m.isSprite || !m.visible) return;
      const g = m.geometry; if (!g) return;
      if (!g.boundingBox) g.computeBoundingBox();
      mb.copy(g.boundingBox).applyMatrix4(m5.multiplyMatrices(m4, m.matrixWorld));
      box.union(mb);
    });
    if (box.isEmpty() || !isFinite(box.min.x)) { const h = a.height || 1; box.min.set(-0.3, 0, -0.3); box.max.set(0.3, h, 0.3); }
    box.min.y = Math.max(box.min.y, 0);
    if (box.max.y - box.min.y < 0.15) box.max.y = box.min.y + 0.15;
    return box;
  }
  /** On the ground and all but still (every body under 0.5 m/s), or asleep. */
  const slow = (rb) => { const v = rb.linvel(); return rb.isSleeping() || Math.hypot(v.x, v.y, v.z) < 0.5; };
  const settled = (L) => (L.rag ? L.rag.bodies.every(slow) : slow(L.rb));
  /** A corpse past the cap: its body goes, its pose stays (a ragdoll's bones are held in it until the fade). */
  function retire(L) {
    if (L.rag) L.hold = L.rag.bake();
    remove(L);
    dev.frozen++;
  }
  function makeCorpse(a, e, kind) {
    const o = a.body.c.o;
    const fall = live.filter((L) => L.kind === 'corpse');
    if (fall.length >= CAPS.corpses) {   // the oldest corpse that has come to rest is frozen where it lies
      const old = fall.find(settled);
      if (!old) { a.lrPhysNo = true; dev.kept++; return null; }   // all still falling: this one keeps today's death (a body frozen mid-fall hung in the air, browser 12/28)
      retire(old);
    }
    const d = deaths.get(e.id), h = hits.get(e.id);
    const from = (d && d.from) || (h && h.from) || null;
    if (kind === 'ragdoll') {
      const p = a.root.position, kv = knock(from, [p.x, p.z], (d && d.k) || (h && h.k) || 1, e.id);
      a.root.updateMatrixWorld(true);   // the root may have moved since the last draw: the bodies start where it stands now
      const rag = makeRagdoll(RAP, THREE, world, o, a.root, { v: kv.v, w: [kv.w[0] * 0.6, kv.w[1] * 0.6, kv.w[2] * 0.6], groups: GROUPS.rag });
      if (!rag) { a.lrPhysNo = true; return null; }
      a.root.updateMatrixWorld(true);
      ground(p.x, p.z);
      for (const [ox, oz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) ground(p.x + ox, p.z + oz);
      wallsNear(p.x, p.z);
      // the bones' box (with the capsules' radius): out of any wall it starts in
      const bb = new THREE.Box3(); o.traverse((x) => { if (x.isBone) bb.expandByPoint(wp.setFromMatrixPosition(x.matrixWorld)); });
      let s = { x: 0, z: 0, left: false };
      if (!bb.isEmpty()) s = pushOut(bb.expandByScalar(0.12), Math.floor(p.x), Math.floor(p.z));
      if (s.left) { rag.free(); rag.restore(); a.lrPhysNo = true; dev.kept++; return null; }   // no room: today's death
      if (s.x || s.z) { rag.shift(s.x, s.z); dev.pushed++; }
      const c0 = rag.bodies[0].translation();
      const L = { kind: 'corpse', rag, rb: rag.bodies[0], a, o, t0: lastNow, start: [c0.x - s.x, c0.z - s.z], ok: null };
      a.lrPhys = L; live.push(L); dev.made.corpses++; dev.made.ragdolls = (dev.made.ragdolls || 0) + 1;
      return L;
    }
    // the death pose's tip and sink come off; the pose the body had alive stays (kit bodies stand at y 0)
    const was = { p: o.position.clone(), r: o.rotation.clone() };
    const rest = { p: o.position.clone(), r: o.rotation.clone() };
    rest.r.z = 0; if (a.body.c.family === 'kit') rest.p.y = 0;
    o.position.copy(rest.p); o.rotation.copy(rest.r);
    o.updateMatrixWorld(true);
    const b = rootBox(a, o);
    const p = a.root.position, rq = a.root.quaternion;
    // the walls where it falls, and the body's whole start box (its full length) out of them before the first step
    const wb = new THREE.Box3().copy(b).applyMatrix4(a.root.matrixWorld);
    wallsNear(p.x, p.z);
    const sh = pushOut(wb, Math.floor(p.x), Math.floor(p.z));
    if (sh.left) { o.position.copy(was.p); o.rotation.copy(was.r); a.lrPhysNo = true; dev.kept++; return null; }   // no room: today's death
    const shapes = fitBody({ min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z] });
    const piv = new THREE.Group(); piv.name = 'phys_corpse';
    a.root.add(piv); piv.add(o);
    const rb = world.createRigidBody(RAP.RigidBodyDesc.dynamic().setTranslation(p.x + sh.x, p.y, p.z + sh.z).setRotation({ x: rq.x, y: rq.y, z: rq.z, w: rq.w })
      .setLinearDamping(0.35).setAngularDamping(0.9).setCanSleep(true));
    for (const s of shapes) world.createCollider(collider(s).setTranslation(s.at[0], s.at[1], s.at[2]).setFriction(0.95).setRestitution(0.12).setDensity(1).setCollisionGroups(GROUPS.solid), rb);
    const kv = knock(from, [p.x, p.z], (d && d.k) || (h && h.k) || 1, e.id);
    rb.setLinvel({ x: kv.v[0], y: kv.v[1], z: kv.v[2] }, true);
    const rollS = shapes.find((x) => x.roll);
    if (rollS) {   // a beast: rolled about its spine onto the side away from the blow (omega x up along the push)
      const ax = new THREE.Vector3(rollS.roll === 'x' ? 1 : 0, 0, rollS.roll === 'z' ? 1 : 0).applyQuaternion(rq);
      const push = new THREE.Vector3(kv.v[0], 0, kv.v[2]), side = new THREE.Vector3().crossVectors(ax, new THREE.Vector3(0, 1, 0));
      const wr = 5.5 * (side.dot(push) >= 0 ? 1 : -1);
      rb.setAngvel({ x: ax.x * wr + kv.w[0] * 0.3, y: kv.w[1], z: ax.z * wr + kv.w[2] * 0.3 }, true);
    } else rb.setAngvel({ x: kv.w[0], y: kv.w[1], z: kv.w[2] }, true);
    ground(p.x, p.z);
    for (const [ox, oz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) ground(p.x + ox, p.z + oz);
    if (sh.x || sh.z) dev.pushed++;
    const cOff = new THREE.Vector3().addVectors(b.min, b.max).multiplyScalar(0.5);   // the box centre from the root (root frame)
    const L = { kind: 'corpse', rb, a, o, piv, rest, t0: lastNow, cOff, start: [(wb.min.x + wb.max.x) / 2, (wb.min.z + wb.max.z) / 2], ok: null };
    a.lrPhys = L;
    live.push(L);
    dev.made.corpses++;
    return L;
  }
  // ---------- the safety net (verify 12/28): no corpse flies, travels far or ends in a wall ----------
  const VMAX = 8;   // m/s: no corpse body moves faster
  /** The corpse's middle now: the ragdoll's pelvis, or the tumbling body's box centre. */
  function middle(L, out) {
    const t = L.rb.translation();
    if (L.rag) return out.set(t.x, t.y, t.z);
    const r = L.rb.rotation();
    return out.copy(L.cOff).applyQuaternion(q.set(r.x, r.y, r.z, r.w)).add(v3.set(t.x, t.y, t.z));
  }
  function capSpeed(rb) {
    const v = rb.linvel(), n = Math.hypot(v.x, v.y, v.z);
    if (n > VMAX) rb.setLinvel({ x: v.x * VMAX / n, y: v.y * VMAX / n, z: v.z * VMAX / n }, true);
  }
  /** After each step: too fast is slowed; past CAPS.travel from where it died, or its middle in a solid cell, the
   *  physics lets it go and it plays today's death pose at the last good spot (a ragdoll: at its root, the sim's spot). */
  function guard(L) {
    for (const rb of L.rag ? L.rag.bodies : [L.rb]) capSpeed(rb);
    const c = middle(L, wp);
    const far = Math.hypot(c.x - L.start[0], c.z - L.start[1]) > CAPS.travel;
    if (far || solidAt(Math.floor(c.x), Math.floor(c.z))) { letGo(L, far ? 'far' : 'wall'); return false; }
    L.ok = [c.x, c.z];
    return true;
  }
  function letGo(L, why) {
    remove(L);
    L.net = why; dev.netStops++;
    if (L.rag) { L.rag.restore(); return; }
    // the pivot back upright at the last good spot (where it started if none yet); the creature's own update poses the death
    const root = L.a.root, ok = L.ok || L.start;
    const dx = ok[0] - L.start[0], dz = ok[1] - L.start[1];
    qi.copy(root.quaternion).invert();
    L.piv.quaternion.identity();
    L.piv.position.set(dx, groundY(root.position.x + dx, root.position.z + dz) - root.position.y, dz).applyQuaternion(qi);   // (the root only turns about y)
  }
  function undoCorpse(a) {
    const L = a.lrPhys; if (!L) return;
    remove(L);
    if (L.rag) L.rag.restore();
    else { if (L.piv.parent) { L.piv.parent.add(L.o); L.piv.parent.remove(L.piv); } L.o.position.copy(L.rest.p); L.o.rotation.copy(L.rest.r); }
    a.lrPhys = null;
  }
  function corpse(a, e, deadT, now) {
    if (!RAP || !world || !a || !a.body || a.kind !== 'mob') return;
    const L = a.lrPhys;
    if (!e.dead) { if (L) undoCorpse(a); return; }
    if (L) {
      if (L.rag) { if (L.hold) L.hold(); return; }   // the bones are posed after the step (held, past the cap)
      if (L.o.parent !== L.piv || L.net) return;     // the body was rebuilt, or the net stopped it (today's death pose)
      L.o.position.copy(L.rest.p); L.o.rotation.copy(L.rest.r);   // the creature's update tipped it again: undo
      return;
    }
    if (a.lrPhysNo || deadT == null || now - deadT > FRESH) return;
    const kind = tumbleKind(a.body, RECIPES[e.template] || EXTRA_RECIPES[e.template] || null);
    if (!kind) { a.lrPhysNo = true; return; }
    makeCorpse(a, e, kind);
  }

  // ---------- loose props (zone3d.js keeps them as instances with the flag on) ----------
  /** Find each loose prop's instances in the shown zone (by shared geometry and the exact instance matrix). */
  function mapProps(group) {
    const list = group.userData.physLoose || [];
    const byPos = new Map();
    group.traverse((m) => { if (m.isInstancedMesh && m.geometry && m.geometry.attributes.position) { const k = m.geometry.attributes.position; if (!byPos.has(k)) byPos.set(k, []); byPos.get(k).push(m); } });
    const out = { list: [], cells: new Set(), obst: new Map(), group, n: list.length }, tmp = new THREE.Matrix4(), got = new THREE.Matrix4();
    missed.length = 0;
    list.forEach((rec, idx) => {
      const pr = rec.pr, parts = [];
      for (const part of pr.parts) {
        const cand = byPos.get(part.geometry.attributes.position) || [];
        tmp.multiplyMatrices(rec.m4, part.matrix);
        let hit = null, best = Infinity;
        for (const im of cand) {
          for (let i = 0; i < im.count && !hit; i++) {
            im.getMatrixAt(i, got);
            let d = 0;
            for (let k = 0; k < 16; k++) d = Math.max(d, Math.abs(got.elements[k] - tmp.elements[k]));
            if (d < best) best = d;
            if (d <= 1e-4 && !parts.some((x) => x.im === im && x.idx === i)) hit = { im, idx: i, pm: part.matrix };
          }
          if (hit) break;
        }
        if (!hit) { if (missed.length < 12) missed.push([rec.url.replace(/^props\//, ''), +rec.m4.elements[12].toFixed(1), +rec.m4.elements[14].toFixed(1), cand.length, +best.toFixed(4)]); return; }   // not found: the prop stays put
        parts.push(hit);
      }
      const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3();
      rec.m4.decompose(pos, quat, scl);
      const size = new THREE.Vector3().subVectors(pr.box.max, pr.box.min).multiply(scl);
      const ctr = new THREE.Vector3().addVectors(pr.box.min, pr.box.max).multiplyScalar(0.5).multiply(scl);   // box centre from the root, in the root's (unrotated) frame
      for (const pt of parts) if (!pt.im.userData.lrPhysBound) { pt.im.userData.lrPhysBound = true; if (!pt.im.boundingSphere && pt.im.computeBoundingSphere) pt.im.computeBoundingSphere(); if (pt.im.boundingSphere) pt.im.boundingSphere.radius += LOOSE_BOUND; }   // once (a zone may be mapped again)
      // on a solid cell the sim walks round it: an obstacle (rocks in place only), else decorative (slides and tumbles)
      const ck = `${Math.floor(pos.x)},${Math.floor(pos.z)}`, obst = solidAt(Math.floor(pos.x), Math.floor(pos.z));
      const P = { i: idx, url: rec.url, parts, pos, quat, scl, size, ctr, shape: propShape(rec.url, [size.x, size.y, size.z]), L: null, obst, W: null, r: Math.max(size.x, size.z) / 2, y0: pos.y, q0: quat.clone() };
      out.list.push(P);
      if (obst) { if (!out.obst.has(ck)) out.obst.set(ck, []); out.obst.get(ck).push(P); } else out.cells.add(ck);
    });
    dev.loose = list.length; dev.mapped = out.list.length; dev.obstacles = out.list.filter((P) => P.obst).length;
    return out;
  }
  function drawProp(P) {
    m4.compose(P.pos, P.quat, P.scl);
    for (const pt of P.parts) { pt.im.setMatrixAt(pt.idx, m5.multiplyMatrices(m4, pt.pm)); pt.im.instanceMatrix.needsUpdate = true; }
  }
  /** An obstacle prop rocks in place: tipped away from the kick about its foot's edge, swinging back and settling
   *  where it stood (its sim collision never moves, so neither does it). */
  function wobble(P, kick) {
    const hx = kick.v[0], hz = kick.v[2], hv = Math.hypot(hx, hz);
    if (hv < 1e-3) return false;
    const A = Math.min(WOB.max, 0.05 + 0.06 * hv);
    if (P.W) {
      if (A > P.W.A * Math.exp(-WOB.decay * (lastNow - P.W.t0))) { P.W.A = A; P.W.t0 = lastNow; P.W.dir.set(hx / hv, 0, hz / hv); }
      return true;
    }
    if (live.filter((L) => L.kind === 'prop').length + wobbles.length >= CAPS.props) return false;
    P.W = { t0: lastNow, A, dir: new THREE.Vector3(hx / hv, 0, hz / hv), pos0: P.pos.clone(), quat0: P.quat.clone(), r: Math.max(0.05, Math.min(P.size.x, P.size.z) / 2) };
    wobbles.push(P);
    dev.made.wobbles++;
    return true;
  }
  const wAx = new THREE.Vector3(), wQ = new THREE.Quaternion(), wPv = new THREE.Vector3();
  function settle(P) { P.pos.copy(P.W.pos0); P.quat.copy(P.W.quat0); drawProp(P); P.W = null; const i = wobbles.indexOf(P); if (i >= 0) wobbles.splice(i, 1); }
  function rock(now) {
    for (const P of [...wobbles]) {
      const W = P.W, t = now - W.t0;
      if (t >= WOB.secs || t < 0) { settle(P); continue; }
      const th = W.A * Math.exp(-WOB.decay * t) * Math.sin(WOB.w * t);
      wAx.set(W.dir.z, 0, -W.dir.x); wQ.setFromAxisAngle(wAx, th);   // up x dir: the top goes the way of the kick
      wPv.copy(W.dir).multiplyScalar(th >= 0 ? W.r : -W.r).add(W.pos0);   // about the foot's edge it leans over
      P.pos.copy(W.pos0).sub(wPv).applyQuaternion(wQ).add(wPv);
      P.quat.copy(wQ).multiply(W.quat0);
      drawProp(P);
    }
  }
  /** Live bodies near a moving prop stand as kinematic capsules (so a prop stops at a foe instead of passing through);
   *  none is made round a body a prop is already inside (it would be shot out), and all go when no prop moves. */
  function actorBodies(ctx) {
    const moving = live.filter((L) => L.kind === 'prop'), keep = new Set();
    const list = moving.length && ctx.actors ? (typeof ctx.actors === 'function' ? ctx.actors() : ctx.actors) : null;
    if (list) for (const a of list) {
      if (!a || !a.root || !a.root.parent || (a.e && a.e.dead) || a.lrPhys) continue;
      const p = a.root.position;
      let near = false, inside = false;
      for (const L of moving) { const t = L.rb.translation(), d = Math.hypot(t.x - p.x, t.z - p.z); if (d < ACTOR_NEAR) near = true; if (d < ACTOR_R + L.prop.r) inside = true; }
      if (!near) continue;
      const h = Math.max(0.6, Math.min(3, a.height || 1.7));
      let rb = actorRb.get(a);
      if (!rb) {
        if (inside) continue;
        rb = world.createRigidBody(RAP.RigidBodyDesc.kinematicPositionBased().setTranslation(p.x, p.y + h / 2, p.z));
        world.createCollider(RAP.ColliderDesc.capsule(Math.max(0.05, h / 2 - ACTOR_R), ACTOR_R).setFriction(0.5).setCollisionGroups(GROUPS.solid), rb);
        actorRb.set(a, rb);
      } else { const t = rb.translation(); if (Math.abs(t.x - p.x) + Math.abs(t.y - p.y - h / 2) + Math.abs(t.z - p.z) > 1e-3) rb.setNextKinematicTranslation({ x: p.x, y: p.y + h / 2, z: p.z }); }   // (set only when it moved: setting it wakes what leans on it)
      keep.add(a);
    }
    for (const [a, rb] of actorRb) if (!keep.has(a)) { world.removeRigidBody(rb); actorRb.delete(a); }
    dev.actors = actorRb.size;
  }
  function wakeProp(P, kick) {
    if (P.obst) return kick ? wobble(P, kick) : false;   // a sim obstacle never leaves its cell
    if (P.L) { if (kick) { const m = P.L.rb.mass() * 0.5; P.L.rb.applyImpulse({ x: kick.v[0] * m, y: kick.v[1] * m, z: kick.v[2] * m }, true); } return true; }
    if (live.filter((L) => L.kind === 'prop').length >= CAPS.props) return false;
    // the body sits at the collider's centre (the model's root is at its foot)
    v3.copy(P.ctr).applyQuaternion(P.quat).add(P.pos);
    const rb = world.createRigidBody(RAP.RigidBodyDesc.dynamic().setTranslation(v3.x, v3.y, v3.z).setRotation({ x: P.quat.x, y: P.quat.y, z: P.quat.z, w: P.quat.w })
      .setLinearDamping(0.25).setAngularDamping(0.6).setCanSleep(true));
    world.createCollider(collider(P.shape).setFriction(0.8).setRestitution(0.2).setDensity(0.6).setCollisionGroups(GROUPS.solid), rb);
    if (kick) { rb.setLinvel({ x: kick.v[0], y: kick.v[1], z: kick.v[2] }, true); rb.setAngvel({ x: kick.w[0], y: kick.w[1], z: kick.w[2] }, true); } else rb.sleep();   // a neighbour: still until something hits it
    ground(v3.x, v3.z);
    wallsNear(v3.x, v3.z);
    P.L = { kind: 'prop', rb, prop: P, t0: lastNow, sleepT: 0 };
    live.push(P.L);
    dev.made.props++;
    return true;
  }
  function knockProps() {
    for (const s of sources) lastKnocks.push([f2(s.at[0]), f2(s.at[1]), f2(s.at[2]), s.r, s.k]);
    if (lastKnocks.length > 40) lastKnocks.splice(0, lastKnocks.length - 40);
    if (!props || !sources.length) { sources = []; return; }
    const kicked = [];
    for (const s of sources) {
      for (const P of props.list) {
        const kick = blastKick(s, [P.pos.x, P.pos.y, P.pos.z], P.i);
        if (kick && wakeProp(P, kick)) kicked.push(P);
      }
    }
    // the props beside a kicked one get a (sleeping) body too, so it knocks into them instead of through them
    for (const K of kicked) if (!K.obst) for (const P of props.list) if (!P.L && !P.obst && P.pos.distanceTo(K.pos) < NEIGHBOUR_R) wakeProp(P, null);
    sources = [];
  }

  // ---------- events ----------
  function feed(events, now, at) {
    if (!events || !events.length || !at) return;
    const groups = new Map();
    for (const ev of events) {
      if (ev.type === 'death') {
        const k = at(ev.killer, 'feet'), p = at(ev.id, 'feet');
        deaths.set(ev.id, { from: k ? [k.x, k.z] : null, k: 1.3, t: now });
        if (p) sources.push({ at: [p.x, p.y, p.z], r: DEATH_R, k: 1.3, t: now });
      } else if (ev.type === 'damage' && ev.amount > 0 && ev.result !== 'immune' && !ev.periodic) {
        const s = at(ev.src, 'feet'), d = at(ev.dst, 'feet');
        hits.set(ev.dst, { from: s ? [s.x, s.z] : null, k: ev.crit ? 1.6 : 1, t: now });
        if (d) sources.push({ at: [d.x, d.y, d.z], r: HIT_R, k: ev.crit ? 0.8 : 0.5, t: now });   // (0.35 / 0.6 barely moved a prop; verify 12/27)
        const ar = areaOf(abil(ev.ability));
        if (ar) { const key = `${ev.src}|${ev.ability}`; if (!groups.has(key)) groups.set(key, { ar, src: s, dst: [] }); if (d) groups.get(key).dst.push(d); }
      }
    }
    // an area spell: one blast at its centre (the caster for a self-centred one, else the middle of what it hit)
    for (const g of groups.values()) {
      const c = g.ar.self && g.src ? g.src : g.dst.length ? g.dst.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / g.dst.length) : null;
      if (c) sources.push({ at: [c.x, c.y, c.z], r: Math.min(6, g.ar.r + 0.8), k: 1.9, t: now });
    }
    if (deaths.size > 64) for (const [k, v] of deaths) if (now - v.t > 10) deaths.delete(k);
    if (hits.size > 128) for (const [k, v] of hits) if (now - v.t > 10) hits.delete(k);
  }

  // ---------- the frame ----------
  function step(dt, now, ctx = {}) {
    lastNow = now;
    if (!RAP) return;
    if (!world || ctx.zoneKey !== zoneKey) {   // a new place: a fresh world (the old zone's bodies went with its actors)
      if (world) for (const L of live) if (L.kind === 'corpse' && L.a) L.a.lrPhys = null;
      for (const P of [...wobbles]) settle(P);
      for (const L of live) if (L.kind === 'prop') { const P = L.prop; P.pos.y = P.y0; P.quat.copy(P.q0); drawProp(P); P.L = null; }   // one in the air is set down upright where it is (verify 12/28)
      newWorld(); zoneKey = ctx.zoneKey; props = null; sources = []; acc = 0;
    }
    zone = ctx.zone || null;
    // (a big zone is built in passes: map again when it has more loose props, once none is moving)
    const nLoose = ctx.group && ctx.group.userData.physLoose ? ctx.group.userData.physLoose.length : 0, kids = ctx.group ? ctx.group.children.length : 0;
    if (ctx.group && (!props || props.group !== ctx.group || ((props.n !== nLoose || props.kids !== kids) && !live.some((L) => L.kind === 'prop') && !wobbles.length))) {
      for (const P of [...wobbles]) settle(P);
      props = nLoose ? mapProps(ctx.group) : { list: [], cells: new Set(), obst: new Map(), group: ctx.group, n: 0 };
      props.kids = kids;
    }
    knockProps();
    // corpses whose actor is gone (faded out, out of reach, the zone left) lose their body
    for (const L of [...live]) if (L.kind === 'corpse' && (!L.a.root.parent || L.a.lrPhys !== L)) remove(L);
    const t0 = performance.now();
    actorBodies(ctx);
    rock(now);
    const s = stepsFor(acc, dt);
    acc = s.acc;
    for (let i = 0; i < s.n; i++) { world.step(); for (const L of [...live]) if (L.kind === 'corpse') guard(L); }
    dev.steps = s.n;
    // poses onto the drawn things
    for (const L of [...live]) {
      const rb = L.rb, t = rb.translation(), r = rb.rotation();
      if (L.rag) L.rag.pose();
      else if (L.kind === 'corpse') {
        const root = L.a.root;
        qi.copy(root.quaternion).invert();
        L.piv.position.set(t.x - root.position.x, t.y - root.position.y, t.z - root.position.z).applyQuaternion(qi);
        L.piv.quaternion.copy(qi).multiply(q.set(r.x, r.y, r.z, r.w));
      } else {
        const P = L.prop;
        P.quat.set(r.x, r.y, r.z, r.w);
        P.pos.set(t.x, t.y, t.z).sub(v3.copy(P.ctr).applyQuaternion(P.quat));
        drawProp(P);
        L.sleepT = rb.isSleeping() ? L.sleepT + dt : 0;
        if (L.sleepT > CAPS.restAfter || now - L.t0 > CAPS.propLife) { remove(L); P.L = null; }
      }
    }
    const nC = live.filter((L) => L.kind === 'corpse').length;
    dev.corpses = nC; dev.props = live.length - nC; dev.bodies = live.length; dev.maxBodies = Math.max(dev.maxBodies, live.length); dev.wobbles = wobbles.length;
    idleT = live.length || wobbles.length ? 0 : idleT + dt;
    if (idleT > CAPS.idleFree && (patches.size || walls.size)) freeStatic();
    dev.patches = patches.size; dev.walls = walls.size;
    const ms = performance.now() - t0;
    dev.stepMs = dev.stepMs + (ms - dev.stepMs) * 0.1;
  }

  // dev only (?dev=1 probes): where the live bodies and the loose props are, and the last knocks
  const f2 = (x) => Math.round(x * 100) / 100, wp = new THREE.Vector3();
  dev.look = () => ({
    corpses: live.filter((L) => L.kind === 'corpse').map((L) => {
      const t = L.rb.translation(), r = L.a.root.position;
      let bone = null; if (L.rag) { L.o.traverse((b) => { if (!bone && b.isBone && b.name === 'pelvis') bone = b; }); }
      const bw = bone ? bone.getWorldPosition(wp) : null;
      let meshes = 0, shown = 0; L.o.traverse((m) => { if (m.isMesh) { meshes++; let v = true; for (let x = m; x; x = x.parent) if (!x.visible) v = false; if (v) shown++; } });
      return { id: L.a.id, rag: !!L.rag, body: [f2(t.x), f2(t.y), f2(t.z)], root: [f2(r.x), f2(r.y), f2(r.z)], pelvisBone: bw && [f2(bw.x), f2(bw.y), f2(bw.z)], meshes, shown, inScene: !!L.a.root.parent, asleep: L.rag ? L.rag.asleep() : L.rb.isSleeping() };
    }),
    props: props ? props.list.slice(0, 60).map((P) => [P.url.replace(/^props\//, '').replace('.gltf', ''), f2(P.pos.x), f2(P.pos.y), f2(P.pos.z), !!P.L, P.obst ? 'obstacle' : 'decor', !!P.W]) : null,
    knocks: lastKnocks.slice(-12),
    missed: missed.slice(),
  });
  return { corpse, feed, step, dev, ready, get on() { return !!RAP; }, get world() { return world; }, get props() { return props; } };
}
