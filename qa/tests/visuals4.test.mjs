// Visuals 4 (visuals4, 2026-12-24): four things a player said at lunch on 12/24 (BACKLOG row 237;
// D:\LQOnline\roadmap\notes\2026-12-24_fieldy_peyton_caleb_game_feedback.txt): the Mender's bell pointed upward, the
// Mender's staff light so bright the face could not be seen, the male chest under tunics and plate reading as breasts on
// the New Character screen, and quest NPCs' heads spinning every five seconds. These pin what was changed: gear.js
// bellDown, STAFF_LIGHT and lightPos; outfit/shapes.js CHEST; emote_kit.js lookRound. Render side only.
// Before / after numbers and the stills: D:\LQOnline\roadmap\done\visuals4.md.
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import fs from 'node:fs';

function stubDocument() {
  if (globalThis.document) return;
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => grad : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
}
stubDocument();
const read = (p) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/** a toy left arm in the T-pose (bodyfit.test.mjs's): along +x, palm down, knuckles index forward (+z) */
function toyArm() {
  const o = new THREE.Group(), lo = new THREE.Bone(), hand = new THREE.Bone(); hand.position.set(0.25, 0, 0); lo.add(hand); o.add(lo);
  const bones = { lowerarm_l: lo, hand_l: hand };
  ['index', 'middle', 'ring', 'pinky'].forEach((f, i) => { let p = hand; ['01', '02', '03', '04_leaf'].forEach((j, k) => { const b = new THREE.Bone(); b.position.set(k ? 0.03 : 0.09, 0, k ? 0 : (1.5 - i) * 0.02); p.add(b); p = b; bones[`${f}_${j}_l`] = b; }); });
  { let p = hand; ['01', '02', '03', '04_leaf'].forEach((j, k) => { const b = new THREE.Bone(); b.position.set(k ? 0.02 : 0.03, 0, k ? 0.018 : 0.03); p.add(b); p = b; bones[`thumb_${j}_l`] = b; }); }
  o.updateMatrixWorld(true);
  return { o, bones, post: [], fx: [], socket: (n, { pos = [0, 0, 0], rot = [0, 0, 0] } = {}) => { const h = new THREE.Group(); h.position.set(...pos); h.rotation.set(...rot); bones[n].add(h); return h; } };
}

// the light pool's own falloff (renderer3d.js assignLights and its PointLights: decay 1.6, a cutoff of 9 + 3 k m)
const poolLight = (k, lamps, d) => { const kE = k * (0.35 + 0.65 * lamps), I = 7 * kE, cut = 9 + 3 * Math.min(1, kE); return I / Math.max(d ** 1.6, 0.01) * Math.max(0, 1 - (d / cut) ** 4) ** 2; };

export const tests = [
  {
    name: 'visuals4 bell: held across the palm, the handle in the fist, the mouth past the little finger and hanging down',
    async fn() {
      const { handBell, bellDown, wield, hangDown, BELL_HANG } = await import('../../src/render3d/gear.js');
      const { handleAt } = await import('../../src/render3d/grip_fit.js');
      const g = bellDown(handBell());
      eq(JSON.stringify(g.userData.mouth), JSON.stringify([0, -1, 0]), 'the mouth opens down the group\'s y');
      g.updateMatrixWorld(true);
      const B = new THREE.Box3().setFromObject(g);
      assert(B.min.y < -0.18 && B.max.y < 0.1, `the bell hangs below the fist, the knob a little above it (${B.min.y.toFixed(3)} to ${B.max.y.toFixed(3)})`);
      const T = []; g.traverse((m) => { if (!m.isMesh) return; const P = m.geometry.attributes.position, I = m.geometry.index, n = I ? I.count : P.count; for (let i = 0; i < n; i += 3) T.push([0, 1, 2].map((k) => V().fromBufferAttribute(P, I ? I.getX(i + k) : i + k).applyMatrix4(m.matrixWorld))); });
      const h = handleAt(T, V(), V(0, 1, 0)); assert(h && h.w < 0.04 && h.c.length() < 0.004, 'still held by its thin handle at the origin');
      // in a hand, across the palm: the mouth points from the first finger to the little finger
      const ch = toyArm(), s = wield(ch, bellDown(handBell()), 'L', { grip: { across: true, slide: true } });
      ch.o.updateMatrixWorld(true); for (const f of ch.post) f(ch); ch.o.updateMatrixWorld(true);
      const bell = s.children[0], mouth = () => V(...bell.userData.mouth).applyQuaternion(bell.getWorldQuaternion(new THREE.Quaternion()));
      const kn = ch.bones.index_01_l.getWorldPosition(V()).sub(ch.bones.pinky_01_l.getWorldPosition(V())).normalize();
      assert(mouth().dot(kn) < -0.9, `mouth toward the little finger (${mouth().dot(kn).toFixed(2)})`);
      // and it hangs: here the knuckles run level (the mouth 90 degrees off down); the hang turns it BELL_HANG.max of that
      hangDown(ch, s); ch.o.updateMatrixWorld(true); for (const f of ch.post) f(ch); ch.o.updateMatrixWorld(true);
      const off = (m) => Math.acos(Math.max(-1, Math.min(1, -m.y))) * 180 / Math.PI;
      assert(Math.abs(off(mouth()) - (90 - BELL_HANG.max * 180 / Math.PI)) < 1, `hangs ${off(mouth()).toFixed(1)} degrees off straight down`);
      const p0 = s.localToWorld(V()); for (const f of ch.post) f(ch); assert(off(mouth()) < 25 && s.localToWorld(V()).distanceTo(p0) < 1e-6, 'the same again next frame (no adding up), the fist not moved');
      assert(/wield\(ch, bellDown\(handBell\(\{ glow: gc \}\)\), 'R', \{ grip: \{ across: true, slide: true \} \}\); hangDown\(ch, os\)/.test(read('src/render3d/gear.js')), 'dress() holds the Mender\'s bell this way');
    },
  },
  {
    name: 'visuals4 staff light: the lantern\'s light stands off the face, softer, the halo and glass smaller, so the face reads by day and night',
    async fn() {
      const { STAFF_LIGHT, lightPos, lanternStaff } = await import('../../src/render3d/gear.js');
      assert(STAFF_LIGHT.k <= 0.6 && STAFF_LIGHT.kGlow <= 0.75, 'the light (2.5 / 3 before)');
      assert(STAFF_LIGHT.glass <= 1.4 && STAFF_LIGHT.glassGlow <= 1.7, 'the glass glow (2.6 / 3.2 before), still over the bloom threshold');
      assert(STAFF_LIGHT.glass > 0.85, 'it still reads as a lit lantern');
      const st = lanternStaff(); let halo = null, glass = null;
      st.userData.lantern.traverse((m) => { if (m.isSprite) halo = m; if (m.isMesh && m.material.emissive && m.material.emissive.getHex() && m.material.emissiveIntensity > 0.5) glass = m; });
      assert(halo && halo.scale.x <= 0.4, `halo ${halo && halo.scale.x} m across (0.9 before: wider than the gap to the face)`);
      eq(glass.material.emissiveIntensity, STAFF_LIGHT.glass, 'the glass glows at STAFF_LIGHT.glass');
      // lightPos: out from the body, level
      const o = new THREE.Group(); o.position.set(0.4, 1.6, 0); o.updateMatrixWorld(true);
      const p = lightPos({ obj: o, away: 0.6 }, V(0, 0, 0), V());
      assert(Math.abs(p.x - 1.0) < 1e-6 && Math.abs(p.y - 1.6) < 1e-6 && Math.abs(p.z) < 1e-6, `moved 0.6 m out, level (${p.toArray()})`);
      // the face: the lantern hung 0.79 m from it, the light now 1.31 m (the in-game probe, visuals4.md); by the pool's
      // falloff the light on the face was 25.6 at night and 8.9 by day (noon sun 2.55); now under the sun's own by day
      const before = [poolLight(2.5, 1, 0.79), poolLight(2.5, 0, 0.79)], after = [poolLight(STAFF_LIGHT.k, 1, 1.31), poolLight(STAFF_LIGHT.k, 0, 1.31)];
      assert(Math.abs(before[0] - 25.6) < 0.5 && Math.abs(before[1] - 8.9) < 0.3, `the formula gives the probe's old numbers (${before.map((x) => x.toFixed(2))})`);
      assert(after[0] < 3 && after[1] < 1, `night ${after[0].toFixed(2)}, day ${after[1].toFixed(2)} on the face`);
      const g = read('src/render3d/gear.js'), a = read('src/render3d/actors.js');
      assert(/lantern: true, away: STAFF_LIGHT\.away/.test(g), 'dress() asks for the light away from the body');
      assert(/lightPos\(l, a\.root\.position/.test(a), 'the world\'s light pool places it with lightPos');
      for (const f of ['src/render3d/turntable.js', 'src/render3d/range3d.js']) assert(/lightPos\(l, body\.ch\.o\.getWorldPosition/.test(read(f)), `${f}: the preview's lamp too`);
    },
  },
  {
    name: 'visuals4 chest: on the male body the cloth falls from the chest and the breastplate is a barrel, no cups; the female body is unchanged',
    async fn() {
      const { loadBody, setBuild } = await import('../../tools/outfitforge/clipcheck.mjs');
      const { buildPiece, CHEST } = await import('../../src/render3d/outfit/shapes.js');
      const { outfitFor } = await import('../../src/render3d/outfit/catalog.js');
      const { equipFor } = await import('../../tools/outfitforge/looks.js');
      const { buildContent } = await import('../../src/data/maps/index.js');
      const { BUILDS } = await import('../../src/data/appearance.js');
      assert(CHEST.on && CHEST.slope < 0.2, 'the fall off a man\'s chest (0.5 before, the same as everywhere)');
      const items = buildContent().items;
      // the outermost chest shell's front in 1 cm cells (bind pose, the build's bones); the crease under the pec peak
      const under = async (base, cls, tier, build) => {
        const B = await loadBody(base), A = B.A, L = A.L;
        B.sm.skeleton.pose(); setBuild(B.sm, BUILDS[build]); B.g.scene.updateMatrixWorld(true);
        const bs = B.sm.skeleton.bones, M = bs.map((b, i) => new THREE.Matrix4().multiplyMatrices(b.matrixWorld, B.sm.skeleton.boneInverses[i]));
        const sy = bs.find((b) => b.name === 'spine_03').getWorldPosition(V()).y, G = new Map(), t = V(), u = V();
        const o = outfitFor({ cls, base, equip: equipFor(cls, tier, items), items, lk: {} });
        for (const d of o.pieces) {
          if (!['torso', 'cuirass', 'lames'].includes(d.shape)) continue;
          const D = buildPiece(A, d).data, n = D.P.length / 3, Q = new Float32Array(n * 3), keep = new Uint8Array(n);
          for (let i = 0; i < n; i++) {
            keep[i] = Math.abs(D.P[i * 3]) < L.shoulderX * 0.85 ? 1 : 0; t.set(0, 0, 0);
            for (let k = 0; k < 4; k++) { const w = D.W[i * 4 + k]; if (w) t.addScaledVector(u.set(D.P[i * 3], D.P[i * 3 + 1], D.P[i * 3 + 2]).applyMatrix4(M[D.J[i * 4 + k]]), w); }
            Q[i * 3] = t.x * 100; Q[i * 3 + 1] = (t.y - sy) * 100; Q[i * 3 + 2] = t.z;
          }
          for (let q = 0; q < D.I.length; q += 3) {
            const [a, b, c] = [D.I[q], D.I[q + 1], D.I[q + 2]]; if (!keep[a] || !keep[b] || !keep[c]) continue;
            const ax = Q[a * 3], ay = Q[a * 3 + 1], bx = Q[b * 3], by = Q[b * 3 + 1], cx = Q[c * 3], cy = Q[c * 3 + 1], den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (Math.abs(den) < 1e-9) continue;
            for (let x = Math.ceil(Math.min(ax, bx, cx)); x <= Math.floor(Math.max(ax, bx, cx)); x++) for (let y = Math.max(-30, Math.ceil(Math.min(ay, by, cy))); y <= Math.min(12, Math.floor(Math.max(ay, by, cy))); y++) {
              const l1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / den, l2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / den, l3 = 1 - l1 - l2;
              if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
              const z = l1 * Q[a * 3 + 2] + l2 * Q[b * 3 + 2] + l3 * Q[c * 3 + 2], k = `${x},${y}`; if (!(G.get(k) >= z)) G.set(k, z);
            }
          }
        }
        setBuild(B.sm, null);
        let best = null;
        for (let y = -15; y <= 8; y++) for (const sx of [-1, 1]) for (let xa = 4; xa <= 12; xa++) { const z = G.get(`${sx * xa},${y}`); if (z !== undefined && (!best || z > best.z)) best = { x: sx * xa, y, z }; }
        let lo = Infinity; for (let y = best.y - 12; y <= best.y - 3; y++) { const z = G.get(`${best.x},${y}`); if (z !== undefined) lo = Math.min(lo, z); }
        return (best.z - lo) * 1000;
      };
      // before (main at e105460): Warden starter Fit 28.1, Stout 16.3; Mender starter Fit 24.0; Scribe band1 Stout 24.5 mm
      for (const [cls, tier, b, was] of [['warden', 'starter', 1, 28.1], ['warden', 'starter', 3, 16.3], ['mender', 'starter', 1, 24.0], ['scribe', 'band1', 3, 24.5]]) {
        const u = await under('male', cls, tier, b);
        assert(u < was * 0.72, `${cls} ${tier} build ${b}: the crease under the chest ${u.toFixed(1)} mm (was ${was})`);
      }
      // the female body: 64.2 mm here, and every female row of qa/out/v4_chest.mjs is byte for byte the same before and after
      const f = await under('female', 'warden', 'starter', 1);
      assert(Math.abs(f - 64.2) < 0.6, `the female Warden starter's chest is as it was (${f.toFixed(1)} mm)`);
    },
  },
  {
    name: 'visuals4 NPC look round: a small glance even when the mixer leaves the bones alone (no spin), and the head to a hero who stands there',
    async fn() {
      const { loadGltf } = await import('../../tools/outfitforge/node_gltf.mjs');
      const { createAnimKit } = await import('../../src/render3d/anim_kit.js');
      const { createEmoteKit, LOOK_REACH, LOOK_W, LOOK_YAW } = await import('../../src/render3d/emote_kit.js');
      const body = await loadGltf('assets3d/ubc/Superhero_Male_FullBody.gltf'), lib = await loadGltf('assets3d/ual/UAL_clips.glb');
      const yawOf = (bones) => { const v = V(0, 0, 1).applyQuaternion(bones.Head.getWorldQuaternion(new THREE.Quaternion())); return Math.atan2(v.x, v.z); };
      const wrap = (x) => ((x + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
      // a clip whose neck holds still (Pistol_Aim_Neutral: every key the same), and Idle_Loop with every other frame
      // drawn with no time passing: in both the mixer writes nothing to the neck on those frames (three r170)
      for (const [clip, pat] of [['Pistol_Aim_Neutral', [1]], ['Idle_Loop', [1, 0]]]) {
        const sc = body.scene.clone(true), bones = {}; sc.traverse((b) => { if (b.isBone) bones[b.name] = b; });
        const ch = { bones, o: sc, post: [], mixer: new THREE.AnimationMixer(sc) };
        ch.npcKit = createAnimKit(THREE, ch, { cls: 'warden' });
        ch.mixer.clipAction(lib.animations.find((c) => c.name === clip)).play();
        const K = createEmoteKit(THREE, null, {}), e = { id: 7, kind: 'npc', moving: false }, b = { type: 'hero', ch, anim: { name: clip } }, a = { id: 7, root: sc, e };
        ch.mixer.update(0); sc.updateMatrixWorld(true);
        const y0 = yawOf(bones); let now = 0, prev = 0, travel = 0, lo = 0, hi = 0;
        for (let i = 0; i < 60 * 22; i++) {
          const dt = pat[i % pat.length] ? 1 / 60 : 0; now += 1 / 60;
          ch.mixer.update(dt); K.clip(a, e, b, now, null, 0, { x: 0, z: 10 }); K.pose(a, e, b, now, dt); sc.updateMatrixWorld(true);   // the hero 10 m off: the glance round
          const d = wrap(yawOf(bones) - y0); travel += Math.abs(wrap(d - prev)); prev = d; lo = Math.min(lo, d); hi = Math.max(hi, d);
        }
        const deg = (x) => (x * 180 / Math.PI).toFixed(1);
        // before: Pistol_Aim_Neutral range 359.2 degrees (the head spun round), travel 16723 in 22 s; Idle_Loop 1,0 117 / 16254
        assert(Math.max(-lo, hi) < LOOK_YAW * LOOK_W + 0.12, `${clip}: the head at most ${deg(Math.max(-lo, hi))} degrees off (glance ${deg(LOOK_YAW * LOOK_W)})`);
        assert(travel < 8 * LOOK_YAW * LOOK_W * 1.3, `${clip}: ${deg(travel)} degrees of turning in 22 s (two glances each way)`);
      }
      // a hero standing at the NPC (2 m, at 20 and 70 degrees off its body): the head turns to the hero and holds there,
      // no further than LOOK_REACH (the hand-in: the NPC used to look away every 5.5 s)
      for (const [deg0, want] of [[20, 20], [70, LOOK_REACH * 180 / Math.PI]]) {
        const sc = body.scene.clone(true), bones = {}; sc.traverse((x) => { if (x.isBone) bones[x.name] = x; });
        const ch = { bones, o: sc, post: [], mixer: new THREE.AnimationMixer(sc) };
        ch.npcKit = createAnimKit(THREE, ch, { cls: 'warden' }); ch.mixer.clipAction(lib.animations.find((c) => c.name === 'Idle_Loop')).play();
        const K = createEmoteKit(THREE, null, {}), e = { id: 7, kind: 'npc', moving: false }, b = { type: 'hero', ch, anim: { name: 'Idle_Loop' } }, a = { id: 7, root: sc, e };
        ch.mixer.update(0); sc.updateMatrixWorld(true); const y0 = yawOf(bones), r = deg0 * Math.PI / 180, F = { x: 2 * Math.sin(r), z: 2 * Math.cos(r) };
        const ys = [];
        for (let i = 0; i < 60 * 12; i++) { const now = i / 60; ch.mixer.update(1 / 60); K.clip(a, e, b, now, null, 0, F); K.pose(a, e, b, now, 1 / 60); sc.updateMatrixWorld(true); if (i > 120) ys.push(wrap(yawOf(bones) - y0) * 180 / Math.PI); }
        const m = ys.reduce((p, q) => p + q, 0) / ys.length, sp = Math.max(...ys) - Math.min(...ys);
        assert(Math.abs(m - want) < 6 && sp < 8, `hero at ${deg0} degrees: the head ${m.toFixed(1)} degrees toward them (want ${want.toFixed(1)}), swinging ${sp.toFixed(1)}`);
      }
    },
  },
];
