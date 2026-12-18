// Gear fit (gearfit, 2026-12-17): weapons in the closed hand, skirts and capes that fit Strong and Stout builds.
//   grip_fit.js: the handle found from the held thing's own triangles and moved onto the wearer's fist (across the
//     handle only); a cut wider than a handle (a book) is left as authored; the hand closes each frame only while
//     what it holds is shown.
//   push.js: the leg push takes the bone back to its bind frame by the exact inverse, so a build's thickness-only
//     scale (custom_kit.js applyBuild) no longer puts a Strong or Stout thigh through the skirt (backlog 182). On a
//     uniform scale it is the old transpose / s^2 to float precision.
//   hero.js addCape: the cape's capsules take the wearer's measured bone thickness.
// Before / after numbers: D:\LQOnline\roadmap\done\gearfit.md.
import { assert } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';

function stubDocument() {
  if (globalThis.document) return;
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => grad : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
}
stubDocument();

/** A toy right hand: hand bone at the origin, four fingers of three joints and a leaf along +x, a thumb. */
function toyHand() {
  const o = new THREE.Group(), hand = new THREE.Bone(); hand.name = 'hand_r'; o.add(hand);
  const bones = { hand_r: hand };
  ['index', 'middle', 'ring', 'pinky', 'thumb'].forEach((f, i) => {
    let parent = hand;
    ['01', '02', '03', '04_leaf'].forEach((j, k) => {
      const b = new THREE.Bone(); b.name = `${f}_${j}_r`; b.position.set(k ? 0.03 : 0.09, 0, k ? 0 : (i - 1.5) * 0.02);
      parent.add(b); parent = b; bones[b.name] = b;
    });
  });
  o.updateMatrixWorld(true);
  const ch = { o, bones, post: [], socket: (n, { pos = [0, 0, 0], rot = [0, 0, 0] } = {}) => { const h = new THREE.Group(); h.position.set(...pos); h.rotation.set(...rot); bones[n].add(h); return h; } };
  return ch;
}

export const tests = [
  {
    name: 'gearfit: handleAt finds a handle centre and width from a cut of the triangles',
    async fn() {
      const { handleAt } = await import('../../src/render3d/grip_fit.js');
      const g = new THREE.CylinderGeometry(0.015, 0.015, 0.4, 8, 1, true).translate(0.05, 0, -0.02).toNonIndexed();
      const P = g.attributes.position, tris = [];
      for (let i = 0; i < P.count; i += 3) tris.push([0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(P, i + k)));
      const h = handleAt(tris, new THREE.Vector3(0, 0.05, 0), new THREE.Vector3(0, 1, 0));
      assert(h, 'a cut');
      assert(Math.hypot(h.c.x - 0.05, h.c.z + 0.02) < 0.002, `centre on the axis (${h.c.x.toFixed(4)}, ${h.c.z.toFixed(4)})`);
      assert(Math.abs(h.w - 0.03) < 0.004, `width about 30 mm (${(h.w * 1000).toFixed(1)})`);
      assert(handleAt(tris, new THREE.Vector3(0, 0.5, 0), new THREE.Vector3(0, 1, 0)) === null, 'past the end: no cut');
    },
  },
  {
    name: 'gearfit: holdInHand puts the handle through the fist, keeps the angle, leaves a wide thing alone',
    async fn() {
      const { holdInHand, fistCentre } = await import('../../src/render3d/grip_fit.js');
      const ch = toyHand();
      // a 30 mm staff along the socket's y, socketed 5 cm off where the fist will be
      const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.2, 8), new THREE.MeshBasicMaterial());
      const s = ch.socket('hand_r', { pos: [0.03, 0.09, 0.03], rot: [0.3, 0, 0] }); s.add(staff);
      const q0 = s.quaternion.clone();
      const rec = holdInHand(ch, s, staff, 'r');
      assert(rec && rec.seated, 'seated');
      assert(rec.moved > 0.01, `moved onto the fist (${rec.moved})`);
      assert(s.quaternion.equals(q0), 'the authored angle is kept');
      // the fist, with the hand closed as the post hook closes it
      for (const f of ch.post) f(ch);
      ch.o.updateMatrixWorld(true);
      const F = ch.bones.hand_r.localToWorld(fistCentre(ch, 'r'));
      const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(s.getWorldQuaternion(new THREE.Quaternion()));
      const c = s.getWorldPosition(new THREE.Vector3());
      const d = F.clone().sub(c); d.addScaledVector(axis, -d.dot(axis));
      assert(d.length() < 0.004, `fist on the staff's axis (${(d.length() * 1000).toFixed(1)} mm)`);
      // a book-wide thing (12 cm cut) is not a handle: left where authored
      const ch2 = toyHand();
      const book = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.2, 0.03), new THREE.MeshBasicMaterial());
      const s2 = ch2.socket('hand_r', { pos: [0.02, 0.1, -0.06] }); s2.add(book);
      const r2 = holdInHand(ch2, s2, book, 'r');
      assert(!r2.seated && s2.position.x === 0.02 && s2.position.z === -0.06, 'book left as authored');
    },
  },
  {
    name: 'gearfit: the hand closes only while what it holds is shown (weapons away and the chair-sit stow leave it)',
    async fn() {
      const { holdInHand } = await import('../../src/render3d/grip_fit.js');
      const ch = toyHand();
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.3, 8), new THREE.MeshBasicMaterial());
      const s = ch.socket('hand_r', { pos: [0.08, 0, 0] }); s.add(m);
      holdInHand(ch, s, m, 'r');
      const b = ch.bones.middle_02_r, rest = b.quaternion.clone();
      m.visible = false; for (const f of ch.post) f(ch);
      assert(b.quaternion.equals(rest), 'hidden prop: fingers untouched');
      m.visible = true; for (const f of ch.post) f(ch);
      assert(b.quaternion.angleTo(rest) > 0.5, `shown prop: the finger curls (${b.quaternion.angleTo(rest).toFixed(2)} rad)`);
    },
  },
  {
    name: 'gearfit: the leg push is unchanged on a uniform scale and follows a build-thickened thigh',
    async fn() {
      const { applyPush } = await import('../../src/render3d/outfit/push.js');
      // one bone (index 0) rotated and uniformly scaled: inverse == transpose / s^2, so the old maths and the new agree
      const rig = { bones: [0, 0, 0, 0], axes: [0, 1, 2, 3].map(() => ({ h: [0, 0, 0], u: [0, -1, 0], len: 0.45, s0: -1, s1: -0.9, past: 0 })) };
      const R = new Float32Array([0.08, 0, 0, 0]);
      const M = new THREE.Matrix4().compose(new THREE.Vector3(0.1, 0.9, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, 0.2, 0)), new THREE.Vector3(1.06, 1.06, 1.06));
      const v = new THREE.Vector3(0.03, -0.2, 0.02).applyMatrix4(M), out = [v.x, v.y, v.z];
      applyPush(out, M.elements, R, 0, rig);
      const back = new THREE.Vector3(...out).applyMatrix4(M.clone().invert());
      assert(Math.abs(Math.hypot(back.x, back.z) - 0.08) < 1e-5, `uniform: out to the floor in the bind frame (${Math.hypot(back.x, back.z).toFixed(5)})`);
      // a Stout thigh: x and z scaled 1.12, y 1: the vertex lands on the scaled floor (0.08 x 1.12 across)
      const S = new THREE.Matrix4().makeScale(1.12, 1, 1.12);
      const v2 = new THREE.Vector3(0.03, -0.2, 0).applyMatrix4(S), o2 = [v2.x, v2.y, v2.z];
      applyPush(o2, S.elements, R, 0, rig);
      assert(Math.abs(Math.hypot(o2[0], o2[2]) - 0.08 * 1.12) < 1e-5, `build: floor scaled with the thigh (${Math.hypot(o2[0], o2[2]).toFixed(5)})`);
    },
  },
  {
    name: 'gearfit: Stout skirts stay out of the thighs walking and running (backlog 182, male and female inkblade and mender)',
    async fn() {
      const { checkOutfit } = await import('../../tools/outfitforge/clipcheck.mjs');
      const { outfitFor } = await import('../../src/render3d/outfit/catalog.js');
      const { equipFor } = await import('../../tools/outfitforge/looks.js');
      const { buildContent } = await import('../../src/data/maps/index.js');
      const { BUILDS } = await import('../../src/data/appearance.js');
      const items = buildContent().items;
      // before this lane (push.js transpose / s^2): male inkblade Stout 46 of 352, male mender Stout 109 of 2640 sunk
      // after: 0 and 3. Ceilings: 1% of the skirt vertices.
      for (const [cls, base] of [['inkblade', 'male'], ['mender', 'male']]) {
        const o = outfitFor({ cls, base, equip: equipFor(cls, 'band3', items), items, lk: {} });
        const r = await checkOutfit(base, o, { clips: ['Walk_Loop', 'Jog_Fwd_Loop'], samples: 4, build: BUILDS[3] });
        let n = 0, k = 0; for (const p of r.pieces) if (p.shape === 'skirt' || p.open === 'tassets') { n += p.verts; k += p.sunk; }
        assert(n > 0 && k / n <= 0.01, `${base} ${cls} Stout skirt sunk ${k} of ${n}`);
      }
    },
  },
];
