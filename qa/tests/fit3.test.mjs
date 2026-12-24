// Fit 3 (fit3, 2026-12-23): a playtester (12/22): armour, helmets and held weapons still do not sit right. These pin
// what this pass fixed, on the real male and female base bodies in node (no browser), with the audit's own measure
// (tools/gearfit/helm_measure.js) where a helm or head piece is measured. Before / after numbers, the in-motion audit
// (gearfit, every class and build) and the capture strips: D:\LQOnline\roadmap\done\fit3.md.
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';

function stubDocument() {
  if (globalThis.document) return;
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => grad : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
}
stubDocument();

const bodies = new Map();
/** the base body as a minimal assembled hero (hero.js assemble's ch: o, bones, meshes, post), at rest */
async function hero(base) {
  if (!bodies.has(base)) {
    const { loadGltf } = await import('../../tools/outfitforge/node_gltf.mjs');
    bodies.set(base, await loadGltf(`assets3d/ubc/Superhero_${base === 'female' ? 'Female' : 'Male'}_FullBody.gltf`));
  }
  const o = bodies.get(base).scene.clone(true);
  const bones = {}; o.traverse((b) => { if (b.isBone) bones[b.name] = b; });
  const own = []; o.traverse((m) => { if (m.isSkinnedMesh) own.push(m); });
  for (const m of own) m.bind(new THREE.Skeleton(m.skeleton.bones.map((b) => bones[b.name]), m.skeleton.boneInverses.map((x) => x.clone())), m.bindMatrix.clone());
  o.updateMatrixWorld(true);
  const ch = { o, bones, meshes: { base: own }, spec: { base }, post: [] };
  ch.socket = (n, { pos = [0, 0, 0], scale = 1 } = {}) => { const h = new THREE.Group(); h.position.set(...pos); h.scale.setScalar(scale); bones[n].add(h); return h; };
  ch.applyPost = () => { for (const f of ch.post) f(ch); ch.o.updateMatrixWorld(true); };
  return ch;
}
const STYLES = ['nasal', 'great', 'sallet', 'crested', 'horned'];
async function wornHelm(base, style) {
  const ch = await hero(base);
  const { helm } = await import('../../src/render3d/gear.js');
  const { helmFit, shapeHelm } = await import('../../src/render3d/helm_fit.js');
  const hm = helm(style, style === 'nasal' ? {} : { color: '#3d3846', trim: '#c08a3a' });
  const f = helmFit(ch, null, style); assert(f, 'the head is measured');
  shapeHelm(hm, f); ch.socket('Head', { pos: [0, f.y0, f.cz] }).add(hm); ch.o.updateMatrixWorld(true);
  const { measureHelm } = await import('../../tools/gearfit/helm_measure.js');
  return { ch, m: measureHelm(ch), f };
}

export const tests = [
  {
    name: 'fit3 helms: the band lies on the steel (a closed helm\'s band was 15 mm off the dome, a flap), the temples close in, nothing pokes',
    async fn() {
      for (const base of ['male', 'female']) for (const style of STYLES) {
        const { m, f } = await wornHelm(base, style);
        const at = `${base} ${style}`;
        assert(m.worstPokeMm <= 5, `${at}: head through the steel ${m.worstPokeMm} mm`);
        assert(m.gaps.crown.mean < 12, `${at}: crown ${m.gaps.crown.mean} mm`);
        // the temples: 24 to 26 mm off on the male head before (helmfit's one rounded square), now under 20 (fit3: 15 to 19)
        assert(m.gaps.temple.mean < 20, `${at}: temples ${m.gaps.temple.mean} mm off`);
        assert(m.gaps.temple.min > 5, `${at}: temples ${m.gaps.temple.min} mm at the closest (the dome on the skin)`);
        // a closed helm's band rides only the dome and the face plate: within 6 mm of the steel (15.5 mm before)
        if (style === 'great' || style === 'crested') assert(m.band != null && m.band <= 6, `${at}: band ${m.band} mm off the steel`);
        // an open helm's band hugs the dome only (riding over a nasal's bar or a sallet's visor it stepped out 2 to 3 cm);
        // its worst ray is the bar's top (nasal, 8 to 11 mm) or the visor's corner at the dome's foot (sallet, 12 to 18)
        if (style === 'nasal') assert(m.band != null && m.band <= 12, `${at}: band ${m.band} mm off the steel`);
        if (style === 'sallet') assert(m.band != null && m.band <= 20, `${at}: band ${m.band} mm off the steel`);
        // the dome's profile is drawn in only, never out, and the brim ring is the fit's own
        assert(f.prof && f.prof.s.every((x) => x <= 1 && x >= 0.6), `${at}: profile within [0.6, 1]`);
        // (fit4: the brim ring is drawn in at the temples and back too, never under BRIM_RING.floor; whole in front)
        assert(f.prof.s.slice(0, f.prof.m).every((x) => x >= 0.9 - 1e-9), `${at}: the brim ring at least 0.9`);
        assert(f.prof.s[0] === 1, `${at}: the brim ring whole straight ahead`);
        if (style === 'nasal') assert(m.eyes.every((e) => e.ahead === 'open'), `${at}: eyes open`);
        else assert(m.eyes.every((e) => e.ahead === 'slit'), `${at}: eyes at the slit`);
      }
    },
  },
  {
    name: 'fit3 legend heads: the Cowl and the Brim sit on the head they are on (the Cowl stood 13 to 15 cm over it, the Brim 9 cm up with its discs through the skull)',
    async fn() {
      const HF = await import('../../src/render3d/helm_fit.js');
      const { unwrittenCowl } = await import('../../src/render3d/legend_kit.js');
      const { surveyorsBrim } = await import('../../src/render3d/margin_legends.js');
      const { measureHelm } = await import('../../tools/gearfit/helm_measure.js');
      for (const base of ['male', 'female']) {
        let ch = await hero(base);
        const f = HF.helmFit(ch, null, 'nasal'), cw = unwrittenCowl();
        ch.socket('Head', { pos: HF.seatCowl(cw, f, HF.headPoints(ch)) }).add(cw); ch.o.updateMatrixWorld(true);
        let m = measureHelm(ch);
        assert(m.worstPokeMm <= 5, `${base} cowl: head through it ${m.worstPokeMm} mm`);
        assert(m.gaps.crown.mean < 60 && m.gaps.temple.mean < 80, `${base} cowl: crown ${m.gaps.crown.mean}, temples ${m.gaps.temple.mean} mm (were 135 to 143)`);
        assert(cw.scale.x < 0.95 && cw.scale.x === cw.scale.z, `${base} cowl: shrunk to the head, its shape kept (${cw.scale.x})`);
        let peak = 0; cw.traverse((o) => { if (o.isMesh && o.geometry.type === 'ConeGeometry') peak++; });
        eq(peak, 1, `${base} cowl: the hood keeps its peak`);
        ch = await hero(base);
        const h = surveyorsBrim(), pos = HF.seatBrim(h, f);
        ch.socket('Head', { pos }).add(h); ch.o.updateMatrixWorld(true);
        m = measureHelm(ch);
        assert(m.worstPokeMm <= 5, `${base} brim: head through it ${m.worstPokeMm} mm`);
        const eyeY = f.y0 + f.eye, brimY = pos[1] + 0.02;
        assert(Math.abs(brimY - eyeY - HF.BRIM.overEye) < 1e-6, `${base} brim: ${((brimY - eyeY) * 1000).toFixed(0)} mm over the eye line`);
        const lensY = pos[1] + h.userData.lens.position.y;
        assert(Math.abs(lensY - (eyeY - HF.BRIM.lensUnder)) < 1e-6, `${base} brim: the lens at the eye`);
        // the brim is a ring and the crown and band open below: nothing closed across the skull
        h.traverse((o) => { if (o.isMesh && o.geometry.type === 'CylinderGeometry') assert(o.geometry.parameters.openEnded || o.geometry.parameters.radiusTop < 0.05, `${base} brim: a closed disc (${o.geometry.parameters.radiusTop})`); });
      }
      eq(HF.seatCowl(unwrittenCowl(), null, null).join(), '0,0.165,0.01', 'no head measure: the old seat');
      eq(HF.seatBrim(surveyorsBrim(), null).join(), '0,0.172,0.01', 'no head measure: the old seat');
    },
  },
  {
    name: 'fit3 chin: under a face plate the chin tucks at most CHIN.max; less is left alone',
    async fn() {
      const { chinUnderPlate, CHIN } = await import('../../src/render3d/helm_fit.js');
      const { keepWrist } = await import('../../src/render3d/grip_fit.js');
      const ch = await hero('male'), H = ch.bones.Head;
      const rec = chinUnderPlate(ch, keepWrist);
      const deg = (r) => r * 180 / Math.PI;
      const tuckTo = (d) => {
        // chin down by d degrees from the rest pose (about the hero's left-right axis, in the Head's parent)
        H.quaternion.identity(); ch.o.updateMatrixWorld(true);
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), d * Math.PI / 180), w = new THREE.Quaternion(), p = new THREE.Quaternion();
        H.getWorldQuaternion(w).premultiply(q); H.parent.getWorldQuaternion(p); H.quaternion.copy(p.invert().multiply(w)); ch.o.updateMatrixWorld(true);
      };
      // the tuck as the hook reads it: the Head's forward against the upper back's, in the back's own up and forward
      const S = ch.bones.spine_03, pitch = () => {
        const s = S.getWorldQuaternion(new THREE.Quaternion()), h = H.getWorldQuaternion(new THREE.Quaternion());
        const hz = new THREE.Vector3(0, 0, 1).applyQuaternion(h);
        return Math.atan2(-hz.dot(new THREE.Vector3(0, 1, 0).applyQuaternion(s)), hz.dot(new THREE.Vector3(0, 0, 1).applyQuaternion(s)));
      };
      // two poses found by turning the head: one tucked a little under the limit, one well over it
      const at = (want) => { let best = 0, bd = Infinity; for (let d = -60; d <= 60; d += 0.5) { tuckTo(d); const e = Math.abs(pitch() - want); if (e < bd) { bd = e; best = d; } } return best; };
      const under = at(CHIN.max - 6 * Math.PI / 180), over = at(CHIN.max + 12 * Math.PI / 180);
      tuckTo(under); const p0 = pitch(); ch.applyPost();
      assert(Math.abs(pitch() - p0) < 1e-6 && rec.held === 0, `${deg(p0).toFixed(1)} degrees: left alone`);
      tuckTo(over); const p1 = pitch(); ch.applyPost();
      assert(p1 > CHIN.max + 0.1 && rec.held > 0, `${deg(p1).toFixed(1)} degrees: held`);
      assert(Math.abs(pitch() - CHIN.max) < 1e-3, `${deg(p1).toFixed(1)} degrees: held at ${deg(pitch()).toFixed(1)} (limit ${deg(CHIN.max)})`);
    },
  },
  {
    name: 'fit3 guard: the male body has the top of the back (the stab\'s lunge), the female keeps the base capsules; the shoulder helps on both (fit4)',
    async fn() {
      const { guardProps, ASSIST } = await import('../../src/render3d/body_guard.js');
      for (const base of ['male', 'female']) {
        const ch = await hero(base);
        // a held thing in the right hand, as gear.js wield leaves it (a socket with a grip rig)
        const s = ch.socket('hand_r'); s.add(new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.3, 0.02), new THREE.MeshBasicMaterial()));
        s.userData.grip = { rig: { frame: new THREE.Quaternion(), fist: new THREE.Vector3(0, 0.08, 0.02) } };
        const g = guardProps(ch, base);
        assert(g, `${base}: guarded`);
        const names = g.caps.map((c) => c.name);
        eq(names.includes('upper_l') && names.includes('upper_r'), base === 'male', `${base}: the upper back's capsules`);
        // the top half of each thigh has its own capsule, thicker than the hip-to-knee one (that one is the knee's)
        for (const sd of ['l', 'r']) {
          const top = g.caps.find((c) => c.name === `hip_${sd}`), all = g.caps.find((c) => c.name === `thigh_${sd}`);
          assert(top && all && top.r > all.r, `${base} ${sd}: the thigh's top ${top && (top.r * 1000).toFixed(0)} mm over ${all && (all.r * 1000).toFixed(0)} mm`);
          assert(top.b.distanceTo(top.a) < 0.6 * all.b.distanceTo(all.a), `${base} ${sd}: the top capsule ends mid thigh`);
        }
        // (they guard the two-hand grip only: a one-hand weapon, a bow or a shield keeps the base's thigh)
        assert(!g.items[0].caps.some((c) => /^hip_/.test(c.name)), `${base}: a one-hand grip is not guarded by the thigh's top`);
        // (fit4: the female body takes the shoulder's help too: Inkblade off hand stab 48 -> 38 mm, combo2 46 -> 31, pen.py)
        eq(ASSIST.bodies.has(base), true, `${base}: the shoulder's help`);
        eq(!!g.items[0].assist, true, `${base}: the held thing has it`);
      }
    },
  },
  {
    name: 'fit3 cape: below the waist it hangs behind the hips when the shoulders turn, and is pushed out the back, never the front',
    async fn() {
      const { addCape } = await import('../../src/render3d/hero.js');
      const ch = await hero('male'), layer = new THREE.Group();
      const cape = addCape(ch, layer);
      const B = ch.bones, P = cape.geometry.attributes.position, cols = 8, rows = 12, W = cols + 1;
      const pos = (n) => new THREE.Vector3().setFromMatrixPosition(B[n].matrixWorld);
      const turn = (bone, axis, deg) => { const q = new THREE.Quaternion().setFromAxisAngle(axis, deg * Math.PI / 180), w = new THREE.Quaternion(), p = new THREE.Quaternion(); B[bone].getWorldQuaternion(w).premultiply(q); B[bone].parent.getWorldQuaternion(p); B[bone].quaternion.copy(p.invert().multiply(w)); ch.o.updateMatrixWorld(true); };
      const hipsBack = () => {
        const r = pos('thigh_r').sub(pos('thigh_l')).normalize(), u = pos('spine_01').sub(pos('pelvis')).normalize(), b = new THREE.Vector3().crossVectors(r, u).normalize(), pv = pos('pelvis');
        let least = Infinity;
        for (let j = 0; j < W; j++) { const v = new THREE.Vector3().fromBufferAttribute(P, rows * W + j); least = Math.min(least, v.sub(pv).dot(b)); }
        return least;
      };
      ch.applyPost();
      const square = hipsBack();
      assert(square > 0.05, `square: the hem ${(square * 100).toFixed(0)} cm behind the hips`);
      // the shoulders turned 60 degrees from the hips (a cut's wind-up): the hem still behind the hips
      turn('spine_02', new THREE.Vector3(0, 1, 0), 60); ch.applyPost();
      const twisted = hipsBack();
      assert(twisted > 0.03, `turned: the hem ${(twisted * 100).toFixed(0)} cm behind the hips (it swung round in front of the back leg)`);
    },
  },
];
