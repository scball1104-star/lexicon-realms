// Under the Water, slice 2 (BACKLOG 228; D:/LQOnline/underwater/BRIEF.md "the Reef Seahorse"): the Reef Seahorse in 3D.
// Loaded only when a hero rides or summons one (mount3d.js createMount, a dynamic import), so the first load never fetches
// it and a game without ?underwater=1 never does.
//
// Code-built, no model file: a coral body laid along a curve (thick at the barrel, thin to a tail that curls under), pale
// ridge rings round it like a real seahorse's plates, a long snout, a small crown of spines, a fan fin on the back and a
// small fin each side of the head that flutter, and a saddle of woven reed. Two draws for the body (coat and rings) and a
// few for the fins and saddle.
//
//   const m = await createSeahorse(L, 'reef_seahorse')   the createMount shape (o, mats, seatY, seatZ, kind, head, hooves,
//                                                        lights, leg, play, gait, phase, update, reins, setOpacity, dispose)
//   m.liftOf(e, dt)                                      how high it swims: up off the floor under water, sunk to the saddle
//                                                        on the surface (createRider.step places it; m.seatY follows)
import * as THREE from '../vendor/three/three.module.min.js';
import { mergeGeometries } from '../vendor/three/addons/utils/BufferGeometryUtils.js';
import { SEAHORSE } from '../data/underwater.js';

const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...o });
// the spine, head to tail tip (metres; facing +z, the floor at 0), and the body's radius at each point
const SPINE = [[0, 1.78, 0.98], [0, 1.6, 0.74], [0, 1.22, 0.46], [0, 1.02, 0.06], [0, 0.98, -0.38], [0, 0.78, -0.7], [0, 0.46, -0.86], [0, 0.22, -0.72], [0, 0.18, -0.46], [0, 0.32, -0.36]];
const RAD = [0.2, 0.17, 0.32, 0.37, 0.3, 0.19, 0.12, 0.08, 0.055, 0.04];
const SEAT = { y: 1.4, z: 0.04 };
const LIFT = { under: 0.45, surface: -0.92 };       // under water: off the floor; on top: sunk so the saddle rides the surface

export async function createSeahorse(L, kind = 'reef_seahorse') {
  const look = SEAHORSE.look;
  const curve = new THREE.CatmullRomCurve3(SPINE.map((p) => new THREE.Vector3(...p)));
  const radAt = (t) => { const f = t * (RAD.length - 1), i = Math.min(RAD.length - 2, Math.floor(f)); return RAD[i] + (RAD[i + 1] - RAD[i]) * (f - i); };
  const coat = std(look.coat, { roughness: 0.5 }), ridge = std(look.belly, { roughness: 0.55 }), fin = std(look.fin, { roughness: 0.7, side: THREE.DoubleSide, transparent: true, opacity: 0.85 });
  const reed = std('#b89a5a', { roughness: 0.95 }), reedDark = std('#7a6236', { roughness: 0.95 }), eyeM = std('#1a1410', { roughness: 0.2, emissive: '#2a2010' });
  const mats = [coat, ridge, fin, reed, reedDark, eyeM];
  const inner = new THREE.Group();
  // the body: overlapping spheres down the spine, and a ridge ring at each (merged: one draw each)
  const body = [], rings = [];
  const N = 30, up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion();
  for (let i = 0; i <= N; i++) {
    const t = i / N, p = curve.getPointAt(t), r = radAt(t);
    const s = new THREE.SphereGeometry(r, 14, 10); s.scale(1, 1.06, 1); s.translate(p.x, p.y, p.z); body.push(s);
    if (i % 2 === 0 && t > 0.08) {
      const tan = curve.getTangentAt(t);
      const ring = new THREE.TorusGeometry(r * 0.98, Math.max(0.012, r * 0.08), 6, 20);
      q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tan); ring.applyQuaternion(q); ring.translate(p.x, p.y, p.z); rings.push(ring);
    }
  }
  const head = new THREE.Object3D(); head.position.set(0, 1.84, 1.02); inner.add(head);
  // the head: a deeper skull, the long snout down and forward, the crown of spines
  const skull = new THREE.SphereGeometry(0.21, 14, 10); skull.scale(0.85, 1.05, 1.25); skull.translate(0, 1.86, 1.02); body.push(skull);
  const snout = new THREE.CylinderGeometry(0.05, 0.085, 0.5, 10); snout.rotateX(Math.PI / 2 + 0.45); snout.translate(0, 1.74, 1.33); body.push(snout);
  const lip = new THREE.CylinderGeometry(0.065, 0.055, 0.06, 10); lip.rotateX(Math.PI / 2 + 0.45); lip.translate(0, 1.64, 1.55); rings.push(lip);
  for (let k = 0; k < 5; k++) {
    const sp = new THREE.ConeGeometry(0.03, 0.14, 6); sp.rotateX(-0.3 + k * 0.12); sp.rotateZ((k - 2) * 0.22); sp.translate((k - 2) * 0.04, 2.06 - Math.abs(k - 2) * 0.02, 0.98 - k * 0.03); rings.push(sp);
  }
  for (let k = 0; k < 7; k++) {         // the spines down the back of the neck
    const t = 0.1 + k * 0.035, p = curve.getPointAt(t), r = radAt(t);
    const sp = new THREE.ConeGeometry(0.025, 0.1, 5); sp.rotateX(-0.5); sp.translate(p.x, p.y + r * 0.85, p.z - r * 0.5); rings.push(sp);
  }
  const bodyMesh = new THREE.Mesh(mergeGeometries(body), coat);
  const ringMesh = new THREE.Mesh(mergeGeometries(rings), ridge);
  for (const g of [...body, ...rings]) g.dispose();
  inner.add(bodyMesh, ringMesh);
  for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), eyeM); e.position.set(sx * 0.15, 1.9, 1.08); inner.add(e); }
  // the fins: a fan on the back behind the saddle, one small fin each side of the head
  const fan = (w, h) => {
    const sh = new THREE.Shape(); sh.moveTo(0, 0);
    for (let k = 0; k <= 8; k++) { const a = (k / 8) * Math.PI; sh.lineTo(-Math.cos(a) * w * 0.5, Math.sin(a) * h * (0.85 + 0.15 * (k % 2))); }
    sh.lineTo(0, 0);
    return new THREE.ShapeGeometry(sh);
  };
  const dorsal = new THREE.Mesh(fan(0.5, 0.36), fin);
  dorsal.rotation.y = Math.PI / 2; dorsal.position.set(0, 1.18, -0.42); dorsal.rotation.x = 0; inner.add(dorsal);
  const pecs = [-1, 1].map((sx) => { const m = new THREE.Mesh(fan(0.2, 0.16), fin); m.position.set(sx * 0.17, 1.62, 0.66); m.rotation.y = sx * 1.2; inner.add(m); return m; });
  // the saddle: a woven reed pad with a rolled pommel and cantle, girth bands round the barrel
  const sad = new THREE.Group(); sad.position.set(0, SEAT.y - 0.04, SEAT.z); inner.add(sad);
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.32, 0.06, 18), reed); pad.scale.set(1, 1, 1.3); sad.add(pad);
  for (const [z, r] of [[0.32, 0.05], [-0.33, 0.06]]) { const roll = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.5, 8), reedDark); roll.rotation.z = Math.PI / 2; roll.position.set(0, 0.05, z); sad.add(roll); }
  for (const z of [-0.1, 0.12]) { const band = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.022, 5, 22), reedDark); band.position.set(0, -0.36, z); band.scale.set(1, 1.06, 1); sad.add(band); }
  for (const sx of [-1, 1]) { const st = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 12), reedDark); st.position.set(sx * 0.4, -0.36, 0.05); st.rotation.y = Math.PI / 2; sad.add(st); }
  inner.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.userData.body = true; } });
  const o = new THREE.Group(); o.add(inner);
  const reinMat = std('#3a2a14', { roughness: 0.7 });
  const reins = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1, 5), reinMat);
  reins.visible = false; reins.castShadow = false; o.add(reins); mats.push(reinMat);
  let t = 0, moving = false, lift = 0, liftSet = false;
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _m = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
  return {
    o, mats, kind, head, hooves: [], lights: [],
    get seatY() { return SEAT.y + 0.06 + lift; },
    /** a barrel wider than a horse's: the knees open round it */
    leg: { pitch: 0.7, splay: 0.85, calf: -0.05, calfOut: 0.3 },
    seatZ: SEAT.z,
    play() {},
    get gait() { return moving ? 'Walk' : null; },
    phase() { return (t * 0.9) % 1; },
    /** How high it swims (createRider.step): eased, so a dive or a rise glides rather than jumps. */
    liftOf(e, dt = 0) {
      const sw = e && e.swim, want = sw && sw.under ? LIFT.under : sw && sw.surf ? LIFT.surface : 0;
      lift = liftSet ? lift + (want - lift) * Math.min(1, dt * 4) : want; liftSet = true;
      return lift;
    },
    update(dt, mv, speed) {
      t += dt; moving = !!mv;
      inner.position.y = Math.sin(t * 1.7) * 0.05;
      inner.rotation.x += ((moving ? 0.12 : 0) - inner.rotation.x) * Math.min(1, dt * 3);
      const beat = moving ? 16 : 7;
      dorsal.scale.set(1, 1 + 0.18 * Math.sin(t * beat), 1);
      pecs.forEach((p, i) => { p.rotation.z = Math.sin(t * beat * 1.1 + i) * 0.4; });
    },
    reins(hands) {
      if (!hands) { reins.visible = false; return; }
      head.getWorldPosition(_a); _a.y -= 0.08;
      _b.copy(hands);
      o.worldToLocal(_a); o.worldToLocal(_b);
      _m.copy(_a).add(_b).multiplyScalar(0.5);
      reins.position.copy(_m);
      reins.scale.set(1, Math.max(0.05, _a.distanceTo(_b)), 1);
      reins.quaternion.setFromUnitVectors(_up, _b.sub(_a).normalize());
      reins.visible = true;
    },
    setOpacity(kk) { for (const m of mats) { m.transparent = kk < 1 || m === fin; m.opacity = m === fin ? 0.85 * kk : kk; m.depthWrite = kk > 0.6; } },
    dispose() {
      for (const m of mats) m.dispose();
      o.traverse((m) => { if (m.isMesh) m.geometry.dispose(); });
    },
  };
}
