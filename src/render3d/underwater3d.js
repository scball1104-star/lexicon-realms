// Under the Water, slice 1 (D:/LQOnline/underwater/BRIEF.md): the look of an underwater zone. Loaded only when a zone
// with `underwater` is first built (zone3d.js loadZoneDress, a dynamic import), so the first load never fetches it and
// a game without ?underwater=1 never does.
//
//   buildUnderwater3d(zone, group, kit, quality)   kelp stalks, rising bubbles, the rise shafts' light, the air pockets'
//                                                  glow, and (not on a phone or Low) the sun's ripples on the floor
//   tickUnderwater3d(group, now)                   every frame for the shown zone: bubbles rise, kelp sways, ripples run
//
// The fog and tint are the zone's own `atmos` (renderer3d.js applySky). Nothing here reads the sim: drawing only.
import * as THREE from '../vendor/three/three.module.min.js';

function hash01(x, y, salt = 0) {
  let h = (Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663) ^ Math.imul(salt | 0, 83492791)) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0; h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

let bubbleTex = null;
function bubbleSprite() {
  if (bubbleTex) return bubbleTex;
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(16, 16, 2, 16, 16, 15);
  r.addColorStop(0, 'rgba(255,255,255,0.15)'); r.addColorStop(0.7, 'rgba(220,250,255,0.35)'); r.addColorStop(0.9, 'rgba(255,255,255,0.95)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 32, 32);
  bubbleTex = new THREE.CanvasTexture(c);
  return bubbleTex;
}

const CAUSTIC_VS = `varying vec2 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const CAUSTIC_FS = `uniform float uT; uniform vec3 uC; varying vec2 vW;
float band(vec2 p, float t){ return sin(p.x * 1.7 + sin(p.y * 1.3 + t) * 1.4) * sin(p.y * 1.9 + sin(p.x * 1.1 - t * 0.8) * 1.4); }
void main(){ vec2 p = vW * 1.1; float c = abs(band(p, uT)) ; c = pow(1.0 - c, 7.0) + 0.6 * pow(1.0 - abs(band(p * 1.6 + 3.1, uT * 1.3)), 9.0);
  gl_FragColor = vec4(uC * c * 0.42, 1.0); }`;

/** Build the look into the zone group (returns the handle tickUnderwater3d uses, also on group.userData.uw). */
export function buildUnderwater3d(zone, group, kit = null, quality = {}) {
  const u = zone && zone.underwater;
  if (!u) return null;
  const low = !!quality.low;
  const hAt = (x, z) => (kit && kit.h ? kit.h(x, z) : 0);
  const root = new THREE.Group(); root.name = 'underwater_live';
  const H = { root, bubbles: null, kelp: null, caustic: null, beams: [], t0: null };

  // ---- kelp: two or three tall stalks per kelp cell, swaying (one instanced mesh)
  const kelpCells = u.kelp || [];
  if (kelpCells.length) {
    const geo = new THREE.CylinderGeometry(0.03, 0.09, 1, 5, 4); geo.translate(0, 0.5, 0);
    const mat = new THREE.MeshStandardMaterial({ color: '#3f6a34', roughness: 0.9, emissive: '#0c2010', emissiveIntensity: 0.4 });
    const per = low ? 2 : 3, n = kelpCells.length * per;
    const im = new THREE.InstancedMesh(geo, mat, n); im.name = 'uw_kelp';
    const base = [];
    let i = 0;
    for (const [x, y] of kelpCells) for (let k = 0; k < per; k++) {
      const px = x + 0.2 + hash01(x, y, k) * 0.6, pz = y + 0.2 + hash01(y, x, k + 7) * 0.6;
      const h = 1.8 + hash01(x, y, k + 3) * 2.4;
      base.push({ x: px, y: hAt(px, pz), z: pz, h, ph: hash01(x, y, k + 11) * 6.28 });
      i++;
    }
    H.kelp = { im, base, m: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(), s: new THREE.Vector3(), p: new THREE.Vector3() };
    swayKelp(H, 0);
    root.add(im);
  }

  // ---- bubbles: points that rise from the floor, the pockets and the shafts and start again at the bottom
  {
    const N = low ? 70 : 180, pos = new Float32Array(N * 3), seed = [];
    const spots = [...(u.pockets || []).map((p) => [p.x + 0.5, p.y + 0.5, p.r]), ...(u.shafts || []).map((s) => [s.x + (s.w || 1) / 2, s.y + 0.5, 1])];
    for (let i = 0; i < N; i++) {
      let x, z;
      if (spots.length && i % 3 === 0) { const s = spots[i % spots.length]; x = s[0] + (hash01(i, 1) - 0.5) * s[2] * 1.6; z = s[1] + (hash01(i, 2) - 0.5) * s[2] * 1.6; }
      else { x = 1 + hash01(i, 3) * (zone.w - 2); z = 1 + hash01(i, 4) * (zone.h - 2); }
      seed.push({ x, z, y0: hAt(x, z), sp: 0.5 + hash01(i, 5) * 0.8, ph: hash01(i, 6), top: 4 + hash01(i, 7) * 4, wob: hash01(i, 8) * 6.28 });
      pos[i * 3] = x; pos[i * 3 + 1] = 0; pos[i * 3 + 2] = z;
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ size: 0.16, map: bubbleSprite(), transparent: true, depthWrite: false, sizeAttenuation: true, color: '#e8fcff' });
    const pts = new THREE.Points(geo, mat); pts.name = 'uw_bubbles'; pts.frustumCulled = false;
    H.bubbles = { pts, seed, pos };
    root.add(pts);
  }

  // ---- rise shafts: a column of pale light up to the surface; air pockets: a silver dome of air over a lit floor
  const beamMat = new THREE.MeshBasicMaterial({ color: '#c8f4ff', transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  for (const s of u.shafts || []) {
    const w = s.w || 1, cx = s.x + w / 2, cz = s.y + 0.5;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.7 + w * 0.3, 1.1 + w * 0.3, 10, 16, 1, true), beamMat);
    beam.position.set(cx, hAt(cx, cz) + 5, cz); beam.name = 'uw_shaft';
    root.add(beam); H.beams.push(beam);
  }
  const airMat = new THREE.MeshBasicMaterial({ color: '#e0faff', transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const floorMat = new THREE.MeshBasicMaterial({ color: '#9ee8f0', transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending });
  for (const p of u.pockets || []) {
    const cx = p.x + 0.5, cz = p.y + 0.5, y = hAt(cx, cz);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(p.r * 0.9, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), airMat);
    dome.position.set(cx, y + 2.6, cz); dome.scale.y = 0.45; dome.name = 'uw_pocket';
    const disc = new THREE.Mesh(new THREE.CircleGeometry(p.r, 24), floorMat); disc.rotation.x = -Math.PI / 2; disc.position.set(cx, y + 0.04, cz);
    root.add(dome, disc); H.beams.push(dome);
  }

  // ---- the sun's ripples on the floor (desktop; off on a phone and at Low)
  if (!low) {
    const segX = Math.min(96, zone.w), segZ = Math.min(64, zone.h);
    const geo = new THREE.PlaneGeometry(zone.w, zone.h, segX, segZ); geo.rotateX(-Math.PI / 2); geo.translate(zone.w / 2, 0, zone.h / 2);
    const a = geo.attributes.position;
    for (let i = 0; i < a.count; i++) a.setY(i, hAt(a.getX(i), a.getZ(i)) + 0.03);
    const mat = new THREE.ShaderMaterial({ uniforms: { uT: { value: 0 }, uC: { value: new THREE.Color('#bff6ff') } }, vertexShader: CAUSTIC_VS, fragmentShader: CAUSTIC_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const m = new THREE.Mesh(geo, mat); m.name = 'uw_caustics'; m.renderOrder = 2;
    H.caustic = m; root.add(m);
  }

  group.add(root);
  group.userData.uw = H;
  return H;
}

function swayKelp(H, t) {
  const K = H.kelp;
  K.base.forEach((b, i) => {
    K.e.set(Math.sin(t * 0.9 + b.ph) * 0.12, 0, Math.cos(t * 0.7 + b.ph) * 0.12);
    K.q.setFromEuler(K.e); K.s.set(1, b.h, 1); K.p.set(b.x, b.y, b.z);
    K.m.compose(K.p, K.q, K.s); K.im.setMatrixAt(i, K.m);
  });
  K.im.instanceMatrix.needsUpdate = true;
}

/** Every frame for the shown zone: bubbles rise, kelp sways, the floor ripples run. A zone without the look: nothing. */
export function tickUnderwater3d(group, now = 0) {
  const H = group && group.userData && group.userData.uw;
  if (!H) return;
  if (H.bubbles) {
    const { seed, pos, pts } = H.bubbles;
    for (let i = 0; i < seed.length; i++) {
      const s = seed[i], f = ((now * s.sp) / s.top + s.ph) % 1;
      pos[i * 3] = s.x + Math.sin(now * 2 + s.wob) * 0.08;
      pos[i * 3 + 1] = s.y0 + f * s.top;
      pos[i * 3 + 2] = s.z + Math.cos(now * 1.7 + s.wob) * 0.08;
    }
    pts.geometry.attributes.position.needsUpdate = true;
  }
  if (H.kelp && !(H.kelpAt != null && now - H.kelpAt < 1 / 30)) { H.kelpAt = now; swayKelp(H, now); }
  if (H.caustic) H.caustic.material.uniforms.uT.value = now * 0.9;
  for (const b of H.beams) if (b.name === 'uw_shaft') b.material.opacity = 0.13 + 0.04 * Math.sin(now * 1.3 + b.position.x);
}
