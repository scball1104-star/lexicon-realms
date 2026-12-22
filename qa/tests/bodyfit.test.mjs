// Body fit (bodyfit, 2026-12-21). Playtest 12/21, with two measured fit passes already live: "weapons aren't in hands,
// clothing not where it's supposed to be", "in game weapons go through your own body". These tests hold the faults that
// were found by looking: thumbs that stood up from a closed fist, a bow laid along the fingers, a bell with its handle
// inside it, a quill that was a white blade, boots with toes, skin showing under the cloth's shape, and a blade or a
// shield passing through a leg. Pictures and depths before and after: D:\LQOnline\roadmap\notes\bodyfit.
import { assert } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import fs from 'node:fs';
import { loadBody } from '../../tools/outfitforge/clipcheck.mjs';

function stubDocument() {
  if (globalThis.document) return;
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => grad : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
}
stubDocument();
const analysis = async (base) => (await loadBody(base)).A;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const box = (o) => { o.updateMatrixWorld(true); return new THREE.Box3().setFromObject(o); };
/** a toy left arm in the T-pose: along +x, palm down, knuckles index forward (+z) */
function toyArm() {
  const o = new THREE.Group(), lo = new THREE.Bone(), hand = new THREE.Bone(); hand.position.set(0.25, 0, 0); lo.add(hand); o.add(lo);
  const bones = { lowerarm_l: lo, hand_l: hand };
  ['index', 'middle', 'ring', 'pinky'].forEach((f, i) => { let p = hand; ['01', '02', '03', '04_leaf'].forEach((j, k) => { const b = new THREE.Bone(); b.position.set(k ? 0.03 : 0.09, 0, k ? 0 : (1.5 - i) * 0.02); p.add(b); p = b; bones[`${f}_${j}_l`] = b; }); });
  { let p = hand; ['01', '02', '03', '04_leaf'].forEach((j, k) => { const b = new THREE.Bone(); b.position.set(k ? 0.02 : 0.03, 0, k ? 0.018 : 0.03); p.add(b); p = b; bones[`thumb_${j}_l`] = b; }); }
  o.updateMatrixWorld(true);
  return { o, bones, post: [], fx: [], socket: (n, { pos = [0, 0, 0], rot = [0, 0, 0] } = {}) => { const h = new THREE.Group(); h.position.set(...pos); h.rotation.set(...rot); bones[n].add(h); return h; } };
}
const run = (ch) => { ch.o.updateMatrixWorld(true); for (const f of ch.post) f(ch); ch.o.updateMatrixWorld(true); };

export const tests = [
  {
    name: 'bodyfit: a closed hand folds its thumb under the palm, over the fingers (it stood straight up)',
    async fn() {
      const { holdInHand } = await import('../../src/render3d/grip_fit.js');
      const ch = toyArm(), s = ch.socket('hand_l'), m = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 8), new THREE.MeshBasicMaterial()); s.add(m);
      holdInHand(ch, s, m, 'l'); run(ch);
      const tip = ch.bones.thumb_04_leaf_l.getWorldPosition(V()), root = ch.bones.thumb_01_l.getWorldPosition(V());
      assert(tip.y < root.y - 0.01, `thumb tip under the palm (${((tip.y - root.y) * 1000).toFixed(0)} mm)`);
      assert(tip.x > root.x + 0.015, 'and across towards the fingers');
    },
  },
  {
    name: 'bodyfit: a bow lies across the palm, and the draw stands it upright with the fist in line with the arm',
    async fn() {
      const { wield, bow, BOW_GRIP } = await import('../../src/render3d/gear.js');
      const ch = toyArm(), s = wield(ch, bow({}), 'L', { grip: BOW_GRIP });
      const kn = () => ch.bones.index_01_l.getWorldPosition(V()).sub(ch.bones.pinky_01_l.getWorldPosition(V())).normalize();
      const up = () => V().setFromMatrixColumn(s.matrixWorld, 1).normalize();
      ch.aimW = 1; run(ch);
      assert(up().dot(kn()) > 0.97, `limbs along the knuckles (${up().dot(kn()).toFixed(2)})`);
      assert(up().y > 0.97, `upright in the draw (${up().y.toFixed(2)})`);
      const again = up(); run(ch); assert(up().distanceTo(again) < 1e-3, 'the wrist turn does not add up when the hooks run again');
      ch.aimW = 0; run(ch); assert(up().z > 0.3 && up().dot(kn()) > 0.97, 'carried: the upper limb forward, still in the fist');
    },
  },
  {
    name: 'bodyfit: the bell has a handle to hold, the quill is a feather, the book is pinched by its spine',
    async fn() {
      const { handBell, quillPen, bookInHand } = await import('../../src/render3d/gear.js');
      const { handleAt } = await import('../../src/render3d/grip_fit.js');
      const tris = (o) => { const T = []; o.updateMatrixWorld(true); o.traverse((m) => { if (!m.isMesh) return; const P = m.geometry.attributes.position, I = m.geometry.index, n = I ? I.count : P.count; for (let i = 0; i < n; i += 3) T.push([0, 1, 2].map((k) => V().fromBufferAttribute(P, I ? I.getX(i + k) : i + k).applyMatrix4(m.matrixWorld))); }); return T; };
      const h = handleAt(tris(handBell()), V(), V(0, 1, 0)); assert(h && h.w < 0.04 && h.c.length() < 0.004, 'the bell is held by a thin handle at the origin');
      const B = box(handBell()); assert(B.max.y > 0.18 && B.min.y > -0.1, 'the bell stands clear of the fist, past the thumb');
      const Q = box(quillPen()), qs = Q.getSize(V()); assert(qs.y < 0.5 && qs.x > 0.05, `a short feather with a vane (${qs.x.toFixed(2)} by ${qs.y.toFixed(2)})`);
      const q0 = handleAt(tris(quillPen()), V(), V(0, 1, 0)); assert(q0 && q0.w < 0.015, 'a shaft in the fingers');
      const g = bookInHand(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.28), new THREE.MeshBasicMaterial())), b = box(g), bs = b.getSize(V());
      assert(bs.x < bs.z && bs.z < bs.y && Math.abs(b.min.z) < 1e-6, 'thin across the palm, tall along the knuckles, spine at the hand');
    },
  },
  {
    name: 'bodyfit: the guard turns a blade out of a leg the short way, leaves a clear one alone, and settles',
    async fn() {
      const { solveOut } = await import('../../src/render3d/body_guard.js');
      const leg = { a: V(0, 1, 0), b: V(0, 0.4, 0), r: 0.08, k: 1 };
      const blade = (dx) => Array.from({ length: 10 }, (_, i) => V(0.18 + dx, 0.8, -0.15 + i * 0.07));
      const deepest = (pts) => Math.max(0, ...pts.map((p) => 0.08 - Math.hypot(p.x, p.z)));
      // a blade from the hand (at x 0.18, behind) leaning into the leg
      const src = blade(0).map((p, i) => p.setX(0.18 - i * 0.084)), pts = src.map(() => V()), Q = new THREE.Quaternion(), piv = V(0.18, 0.8, -0.2);
      assert(deepest(src) > 0.04, 'it starts well inside');
      let r; for (let i = 0; i < 6; i++) r = solveOut(src, pts, [leg], piv, piv.clone(), Q, 0, { max: 1.9 }, {});
      const out = src.map((p) => p.clone().sub(piv).applyQuaternion(Q).add(piv));
      assert(deepest(out) < 0.002, `clear of the skin (${(deepest(out) * 1000).toFixed(1)} mm)`);
      assert(Q.angleTo(new THREE.Quaternion()) < 1, 'by the short way round');
      const q1 = Q.clone(); solveOut(src, pts, [leg], piv, piv.clone(), Q, 0, { max: 1.9 }, {}); assert(q1.angleTo(Q) < 0.02, 'steady from frame to frame');
      const Q2 = new THREE.Quaternion(), clear = blade(0.3); solveOut(clear, clear.map(() => V()), [leg], piv, piv, Q2); assert(Q2.angleTo(new THREE.Quaternion()) < 1e-6, 'a clear blade keeps the clip\'s pose');
    },
  },
  {
    name: 'bodyfit: boots are shoes on both bodies (no toes, a flat sole), and the foot under them is hidden',
    async fn() {
      const { buildPiece } = await import('../../src/render3d/outfit/shapes.js');
      const { pieceFor } = await import('../../src/render3d/outfit/catalog.js');
      for (const base of ['male', 'female']) {
        const A = await analysis(base);
        for (const [cls, tier] of [['warden', 'starter'], ['warden', 'band3'], ['mender', 'starter'], ['scribe', 'bare']]) {
          const d = pieceFor(cls, 'feet', tier).find((x) => x.shape === 'boots'), r = buildPiece(A, d), P = r.data.P;
          for (let v = 0; v < A.count; v++) if (A.pos[v * 3 + 1] < A.L.ankle) assert(r.cover.has(v), `${base} ${cls} ${tier}: the whole foot is under the shoe`);
          // the front centimetre of the shoe is one rounded toe: across it, the height never dips and rises again
          let zf = -9; for (let i = 0; i < P.length; i += 3) if (P[i] > 0 && P[i + 1] < A.L.ankle) zf = Math.max(zf, P[i + 2]);
          const zs = [...new Set(Array.from({ length: P.length / 3 }, (_, i) => (P[i * 3] > 0 && P[i * 3 + 1] < 0.1 ? P[i * 3 + 2] : -9)))].filter((z) => z > zf - 0.05 && z < zf - 0.01);
          assert(zs.length && zs.length < 12, 'rings across the toe cap');
          for (const z of zs) {
            const top = new Map(); for (let i = 0; i < P.length; i += 3) if (P[i] > 0 && P[i + 1] > 0.032 && P[i + 2] === z) { const k = P[i].toFixed(3); top.set(k, Math.max(top.get(k) ?? -9, P[i + 1])); }
            const h = [...top].sort((x, y) => x[0] - y[0]).map((x) => x[1]), m = h.indexOf(Math.max(...h));
            assert(h.every((y, i) => !i || (i <= m ? y >= h[i - 1] - 1e-4 : y <= h[i - 1] + 1e-4)), `${base} ${cls} ${tier}: one toe cap, not five toes`);
          }
          for (let i = 0; i < r.data.W.length; i += 4) assert(Math.abs(r.data.W[i] + r.data.W[i + 1] + r.data.W[i + 2] + r.data.W[i + 3] - 1) < 0.01, 'skin weights sum to 1');
        }
      }
    },
  },
  {
    name: 'bodyfit: cloth hangs over the chest and belly (rounder than the skin), and a breastplate is a shell, not paint',
    async fn() {
      const { buildPiece } = await import('../../src/render3d/outfit/shapes.js');
      const { pieceFor } = await import('../../src/render3d/outfit/catalog.js');
      const A = await analysis('female'), L = A.L;
      for (const [cls, tier, shape] of [['mender', 'starter', 'torso'], ['warden', 'band3', 'cuirass']]) {
        const d = pieceFor(cls, 'chest', tier).find((x) => x.shape === shape); assert(d.loose === 1, `${cls} is loose`);
        // how much of the shell lies inside the body's own smooth outline, waist to chest: the hollows of the skin
        const hollow = (def) => { const D = buildPiece(A, def).data, P = D.P; let sum = 0; for (let i = 0; i < P.length; i += 3) { const y = P[i + 1]; if (D.V[i / 3] < 0 || y < L.waist + 0.04 || y > L.chest + 0.02 || Math.abs(P[i]) > 0.13) continue; const s = A.section(y, 0.02, 0.6), a = ((Math.atan2(P[i], P[i + 2] - s.cz) / (Math.PI * 2)) % 1 + 1) % 1 * 32; sum += Math.max(0, s.r[Math.floor(a) % 32] - Math.hypot(P[i], P[i + 2] - s.cz)); } return sum; };
        assert(hollow(d) < 0.35 * hollow({ ...d, loose: 0 }) + 0.05, `${cls}: the hollows are filled (${(hollow({ ...d, loose: 0 }) * 1000).toFixed(0)} to ${(hollow(d) * 1000).toFixed(0)} mm)`);
      }
    },
  },
  {
    name: 'bodyfit: three weights of armour from the first level: iron shoulders and greaves, fitted leathers, long robes',
    async fn() {
      const { pieceFor } = await import('../../src/render3d/outfit/catalog.js');
      const has = (c, s, t, f) => pieceFor(c, s, t).some(f);
      for (const t of ['starter', 'band1', 'band3', 'raid']) {
        assert(has('warden', 'chest', t, (d) => d.shape === 'pauldron' && d.mat === 'plate' && d.r >= 0.11), `warden ${t}: plate shoulders`);
        assert(has('warden', 'chest', t, (d) => d.shape === 'cuirass'), `warden ${t}: a breastplate`);
        assert(has('warden', 'feet', t, (d) => d.shape === 'greaves'), `warden ${t}: greaves`);
        for (const c of ['mender', 'scribe']) { assert(has(c, 'chest', t, (d) => d.shape === 'skirt' && d.len >= 0.6), `${c} ${t}: a robe`); assert(!has(c, 'chest', t, (d) => d.mat === 'plate' && d.shape === 'pauldron'), `${c} ${t}: no plate`); }
        for (const c of ['wayfinder', 'inkblade']) assert(has(c, 'chest', t, (d) => d.mat === 'leather') && !has(c, 'chest', t, (d) => d.shape === 'cuirass'), `${c} ${t}: leather, no breastplate`);
      }
    },
  },
  {
    name: 'bodyfit: the Character window keeps the Warden\'s sword inside its narrow arch',
    async fn() {
      const s = fs.readFileSync(new URL('../../src/render3d/turntable.js', import.meta.url), 'utf8');
      assert(/warden: 'LR_Sword_Ready'/.test(s) && /bladeOut = 0\.5/.test(s), 'sword up, leaning clear of the face');
      const j = JSON.parse(fs.readFileSync(new URL('../../assets3d/anim/lr_clips.json', import.meta.url), 'utf8'));
      assert(j.clips.some((c) => c.n === 'LR_Sword_Ready'), 'the stance is in the clip file');
    },
  },
];
