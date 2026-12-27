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
//   P.step(dt, now, ctx)         ctx { zoneKey, zone, group }: the fixed steps, then the bodies' poses onto the drawn things
//   P.dev                        counts for drivers and tests: { ready, failed, corpses, props, bodies, stepMs, ... }
//
// Budget (phys_fit.js CAPS): at most 8 corpses and 16 props moving, 3 fixed steps of 1/60 s a frame; a prop asleep for
// 0.4 s (or moving 6 s) is frozen where it lies and its body removed; with nothing moving for 5 s the ground patches and
// walls go too. Ground: small heightfields sampled from the shown ground (ground_plan.js groundY) where bodies fall;
// walls: a box per solid map cell next to a falling body (not the props' own cells, not cells the body starts inside).
import { groundY } from '../ground_plan.js';
import { CAPS, GROUPS, tumbleKind, fitBody, propShape, knock, blastKick, areaOf, stepsFor } from './phys_fit.js';
import { makeRagdoll } from './phys_ragdoll.js';
import { RECIPES, EXTRA_RECIPES } from '../creature_recipes.js';

const PATCH = 16;          // m: ground patches on a 16 m grid, each sampled 1 m apart with 2 m of overlap
const PATCH_N = 20;        // cells per side (20 m)
const HIT_R = 1.2, DEATH_R = 2.0;   // m: how far a plain blow and a death reach loose props
const FRESH = 0.35;        // s: a corpse older than this when Rapier is ready keeps today's death pose
const LOOSE_BOUND = 3;     // m added to a moved prop mesh's bounding sphere (it never travels that far)
const NEIGHBOUR_R = 1.7;   // m: loose props this close to a kicked one get a body to be knocked into

export function createPhys3d(THREE, { abilities = null, R = null, src = '../../vendor/rapier/rapier3d-compat.min.js' } = {}) {
  let RAP = null, world = null;
  const dev = { ready: false, failed: null, corpses: 0, props: 0, bodies: 0, stepMs: 0, steps: 0, patches: 0, walls: 0, made: { corpses: 0, props: 0 }, frozen: 0, maxBodies: 0, loose: 0, mapped: 0 };
  const ready = (R ? Promise.resolve(R) : import(src).then((m) => m.default || m))
    .then(async (M) => { await M.init(); RAP = M; dev.ready = true; })
    .catch((e) => { dev.failed = String(e && e.message || e); console.warn('Lexicon Realms phys: Rapier did not load; deaths and props stay as they are', e); });

  const live = [];              // { kind: 'corpse' | 'prop', rb, a?, prop?, t0, rest }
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
    patches.clear(); walls.clear(); live.length = 0;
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
  /** Solid map cells round x, z (2 tiles) become 3 m boxes, except the loose props' own cells and any the body starts in. */
  function wallsNear(x, z, start) {
    if (!zone || !zone.collision) return;
    const tx = Math.floor(x), tz = Math.floor(z);
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      const cx = tx + dx, cz = tz + dz, k = `${cx},${cz}`;
      if (walls.has(k) || cz < 0 || cx < 0 || cz >= zone.h || cx >= zone.w) continue;
      if (zone.collision[cz][cx] !== '#') continue;
      if (props && props.cells.has(k)) continue;
      if (start && cx + 0.95 > start.min.x && cx + 0.05 < start.max.x && cz + 0.95 > start.min.z && cz + 0.05 < start.max.z) continue;
      const gy = groundY(cx + 0.5, cz + 0.5);
      const rb = world.createRigidBody(RAP.RigidBodyDesc.fixed().setTranslation(cx + 0.5, gy + 1.0, cz + 0.5));
      world.createCollider(RAP.ColliderDesc.cuboid(0.47, 1.5, 0.47).setFriction(0.6), rb);
      walls.set(k, rb);
    }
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
  function makeCorpse(a, e, kind) {
    const o = a.body.c.o;
    if (live.filter((L) => L.kind === 'corpse').length >= CAPS.corpses) {   // the oldest falling corpse is frozen where it lies
      const old = live.find((L) => L.kind === 'corpse');
      if (old) { remove(old); dev.frozen++; }
    }
    const d = deaths.get(e.id), h = hits.get(e.id);
    const from = (d && d.from) || (h && h.from) || null;
    if (kind === 'ragdoll') {
      const p = a.root.position, kv = knock(from, [p.x, p.z], (d && d.k) || (h && h.k) || 1, e.id);
      const rag = makeRagdoll(RAP, THREE, world, o, a.root, { v: kv.v, w: [kv.w[0] * 0.6, kv.w[1] * 0.6, kv.w[2] * 0.6], groups: GROUPS.rag });
      if (!rag) { a.lrPhysNo = true; return null; }
      a.root.updateMatrixWorld(true);
      ground(p.x, p.z);
      for (const [ox, oz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) ground(p.x + ox, p.z + oz);
      wallsNear(p.x, p.z, new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(p.x, p.y + 1, p.z), new THREE.Vector3(1.2, 2, 1.2)));
      const L = { kind: 'corpse', rag, rb: rag.bodies[0], a, o, t0: lastNow };
      a.lrPhys = L; live.push(L); dev.made.corpses++; dev.made.ragdolls = (dev.made.ragdolls || 0) + 1;
      return L;
    }
    // the death pose's tip and sink come off; the pose the body had alive stays (kit bodies stand at y 0)
    const rest = { p: o.position.clone(), r: o.rotation.clone() };
    rest.r.z = 0; if (a.body.c.family === 'kit') rest.p.y = 0;
    o.position.copy(rest.p); o.rotation.copy(rest.r);
    o.updateMatrixWorld(true);
    const b = rootBox(a, o);
    const shapes = fitBody({ min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z] });
    const p = a.root.position, rq = a.root.quaternion;
    const piv = new THREE.Group(); piv.name = 'phys_corpse';
    a.root.add(piv); piv.add(o);
    const rb = world.createRigidBody(RAP.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setRotation({ x: rq.x, y: rq.y, z: rq.z, w: rq.w })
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
    // the ground and walls where it falls (world box of the start shape, so a body against a wall is not shot out)
    const wb = new THREE.Box3().copy(b).applyMatrix4(a.root.matrixWorld);
    ground(p.x, p.z);
    for (const [ox, oz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) ground(p.x + ox, p.z + oz);
    wallsNear(p.x, p.z, wb);
    const L = { kind: 'corpse', rb, a, o, piv, rest, t0: lastNow };
    a.lrPhys = L;
    live.push(L);
    dev.made.corpses++;
    return L;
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
      if (L.rag) return;                             // the bones are posed after the step
      if (L.o.parent !== L.piv) return;              // the body was rebuilt: leave it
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
    const out = { list: [], cells: new Set(), group, n: list.length }, tmp = new THREE.Matrix4(), got = new THREE.Matrix4();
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
      out.list.push({ i: idx, url: rec.url, parts, pos, quat, scl, size, ctr, shape: propShape(rec.url, [size.x, size.y, size.z]), L: null });
      out.cells.add(`${Math.floor(pos.x)},${Math.floor(pos.z)}`);
    });
    dev.loose = list.length; dev.mapped = out.list.length;
    return out;
  }
  function drawProp(P) {
    m4.compose(P.pos, P.quat, P.scl);
    for (const pt of P.parts) { pt.im.setMatrixAt(pt.idx, m5.multiplyMatrices(m4, pt.pm)); pt.im.instanceMatrix.needsUpdate = true; }
  }
  function wakeProp(P, kick) {
    if (P.L) { if (kick) { const m = P.L.rb.mass() * 0.5; P.L.rb.applyImpulse({ x: kick.v[0] * m, y: kick.v[1] * m, z: kick.v[2] * m }, true); } return true; }
    if (live.filter((L) => L.kind === 'prop').length >= CAPS.props) return false;
    // the body sits at the collider's centre (the model's root is at its foot)
    v3.copy(P.ctr).applyQuaternion(P.quat).add(P.pos);
    const rb = world.createRigidBody(RAP.RigidBodyDesc.dynamic().setTranslation(v3.x, v3.y, v3.z).setRotation({ x: P.quat.x, y: P.quat.y, z: P.quat.z, w: P.quat.w })
      .setLinearDamping(0.25).setAngularDamping(0.6).setCanSleep(true));
    world.createCollider(collider(P.shape).setFriction(0.8).setRestitution(0.2).setDensity(0.6).setCollisionGroups(GROUPS.solid), rb);
    if (kick) { rb.setLinvel({ x: kick.v[0], y: kick.v[1], z: kick.v[2] }, true); rb.setAngvel({ x: kick.w[0], y: kick.w[1], z: kick.w[2] }, true); } else rb.sleep();   // a neighbour: still until something hits it
    ground(v3.x, v3.z);
    wallsNear(v3.x, v3.z, null);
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
    for (const K of kicked) for (const P of props.list) if (!P.L && P.pos.distanceTo(K.pos) < NEIGHBOUR_R) wakeProp(P, null);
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
        if (d) sources.push({ at: [d.x, d.y, d.z], r: HIT_R, k: ev.crit ? 0.6 : 0.35, t: now });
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
      newWorld(); zoneKey = ctx.zoneKey; props = null; sources = []; acc = 0;
    }
    zone = ctx.zone || null;
    // (a big zone is built in passes: map again when it has more loose props, once none is moving)
    const nLoose = ctx.group && ctx.group.userData.physLoose ? ctx.group.userData.physLoose.length : 0, kids = ctx.group ? ctx.group.children.length : 0;
    if (ctx.group && (!props || props.group !== ctx.group || ((props.n !== nLoose || props.kids !== kids) && !live.some((L) => L.kind === 'prop')))) {
      props = nLoose ? mapProps(ctx.group) : { list: [], cells: new Set(), group: ctx.group, n: 0 };
      props.kids = kids;
    }
    knockProps();
    // corpses whose actor is gone (faded out, out of reach, the zone left) lose their body
    for (const L of [...live]) if (L.kind === 'corpse' && (!L.a.root.parent || L.a.lrPhys !== L)) remove(L);
    const t0 = performance.now();
    const s = stepsFor(acc, dt);
    acc = s.acc;
    for (let i = 0; i < s.n; i++) world.step();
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
    dev.corpses = nC; dev.props = live.length - nC; dev.bodies = live.length; dev.maxBodies = Math.max(dev.maxBodies, live.length);
    idleT = live.length ? 0 : idleT + dt;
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
    props: props ? props.list.slice(0, 60).map((P) => [P.url.replace(/^props\//, '').replace('.gltf', ''), f2(P.pos.x), f2(P.pos.y), f2(P.pos.z), !!P.L]) : null,
    knocks: lastKnocks.slice(-12),
    missed: missed.slice(),
  });
  return { corpse, feed, step, dev, ready, get on() { return !!RAP; }, get world() { return world; }, get props() { return props; } };
}
