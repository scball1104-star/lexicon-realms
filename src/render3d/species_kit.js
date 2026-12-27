// Species slice 1, the 3D first pass (BACKLOG 249; design notes/species/SPECIES_DESIGN.md section 4). FIRST-PASS looks for
// Scott to react to, not final art: every part is built here in code from primitives on the repo's own CC0 body, the way
// custom_kit.js builds hair. gear.js heroSpec(..., species) puts spec.species (the look numbers of src/data/species.js);
// custom_kit.js finishApp tones the skin with it. This module adds the parts:
//
//   finishSpecies(L, ch, spec)   no spec.species (Hearthkin, an unknown id, the flag off): nothing, today's hero
//
// Inkborn: a smooth ink crown with a drip, an ink ring under the feet. Pagelings: a fan of folded paper strips, a bookmark
// ribbon down the back. Lampwings: two feathery antennae, a fur collar, dusty wings folded down the back (no cape).
// Wickfolk: a short wick with a small flame (an additive sprite, no real light, for cost), wax drips at the jaw.
// Head parts go on a bare head only (spec.species.bareHead): a helm or hood folds them away, like hair.
import * as THREE from '../vendor/three/three.module.min.js';
import { headFrame } from './custom_kit.js';

const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, ...o });
const texCache = new Map();
function canvasTex(key, w, h, paint) {
  if (texCache.has(key)) return texCache.get(key);
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  texCache.set(key, t);
  return t;
}
/** The moth's folded wing: dust browns, a soft band and one eye-spot (Lantern gold). */
const wingTex = (sl) => canvasTex(`wing:${sl.skin}:${sl.dust}:${sl.spot}`, 64, 128, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, sl.skin); gr.addColorStop(1, sl.dust);
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.globalAlpha = 0.35; g.fillStyle = sl.dust;
  for (let i = 0; i < 3; i++) g.fillRect(0, h * (0.3 + i * 0.18), w, 5);
  g.globalAlpha = 1;
  g.fillStyle = sl.spot; g.beginPath(); g.arc(w * 0.5, h * 0.62, 11, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#2a1a10'; g.beginPath(); g.arc(w * 0.5, h * 0.62, 5, 0, Math.PI * 2); g.fill();
  g.globalAlpha = 0.25; g.fillStyle = '#ffffff';
  for (let i = 0; i < 80; i++) g.fillRect((i * 37) % w, (i * 53) % h, 1, 1);   // the dust (a fixed pattern, no randomness)
});
const flameTex = () => canvasTex('flame', 32, 64, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h * 0.7, 1, w / 2, h * 0.6, h * 0.5);
  gr.addColorStop(0, 'rgba(255,248,220,1)'); gr.addColorStop(0.35, 'rgba(242,192,96,0.9)'); gr.addColorStop(1, 'rgba(242,120,40,0)');
  g.fillStyle = gr; g.beginPath(); g.ellipse(w / 2, h * 0.6, w * 0.42, h * 0.42, 0, 0, Math.PI * 2); g.fill();
});

export async function finishSpecies(L, ch, spec) {
  const sp = spec && spec.species;
  if (!sp || !ch || !ch.bones || !ch.bones.Head) return ch;
  void L;
  const hf = headFrame(ch);
  const { eye, s } = hf;
  const top = eye.y + s * 3.7, back = eye.z - s * 3.4;
  ch.o.updateMatrixWorld(true);
  const local = (n) => { const b = ch.bones[n]; if (!b) return null; const v = new THREE.Vector3(); b.getWorldPosition(v); return ch.o.worldToLocal(v); };
  const mats = [];
  /** A mesh placed in the character's rest space, then attached to bone `bone` (it follows every clip). */
  const put = (geo, mat, bone, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.name = `sp_${sp.id}`;
    ch.o.add(m); ch.o.updateMatrixWorld(true);
    const b = bone && ch.bones[bone];
    if (b) b.attach(m);
    if (!mats.includes(mat)) mats.push(mat);
    return m;
  };
  const head = sp.bareHead;
  const chest = local('spine_03') || new THREE.Vector3(0, 1.3, 0);
  const neck = local('neck_01') || new THREE.Vector3(0, 1.5, 0);
  if (sp.parts.includes('ink_crown') && head) {
    const ink = std(sp.ink || sp.skin, { roughness: 0.22, metalness: 0.15, emissive: new THREE.Color(sp.sheen), emissiveIntensity: 0.12 });
    put(new THREE.SphereGeometry(s * 3.05, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), ink, 'Head', 0, top - s * 1.55, back + s * 2.9);
    put(new THREE.SphereGeometry(s * 0.9, 12, 10), ink, 'Head', 0, top + s * 0.95, back + s * 1.7, 0, 0, 0);
    put(new THREE.ConeGeometry(s * 0.55, s * 2.2, 10), ink, 'Head', 0, top - s * 0.4, back + s * 0.2, Math.PI, 0, 0);   // the drip
  }
  if (sp.parts.includes('ink_ring')) {
    const ring = new THREE.MeshBasicMaterial({ color: sp.ink || sp.skin, transparent: true, opacity: 0.72, depthWrite: false }); ring.userData.baseOpacity = 0.72;
    const m = put(new THREE.RingGeometry(0.2, 0.36, 28), ring, null, 0, 0.012, 0, -Math.PI / 2, 0, 0);
    m.castShadow = false;
  }
  if (sp.parts.includes('paper_crest') && head) {
    const paper = std(sp.skin, { roughness: 0.9, side: THREE.DoubleSide });
    const edge = std(sp.lines, { roughness: 0.9 });
    for (let i = 0; i < 7; i++) {
      const t = i / 6, a = -0.9 + t * 1.8;                       // a fan, front to back, over the crown
      const h = s * (3.2 + 1.6 * Math.sin(t * Math.PI));
      const z = back + s * 3.2 + Math.sin(a) * s * 3.0, y = top - s * 0.4 + Math.cos(a) * s * 0.4;
      const m = put(new THREE.BoxGeometry(s * 0.16, h, s * 1.3), paper, 'Head', 0, y + h * 0.4, z, a * 0.9, 0, 0);
      void m;
      put(new THREE.BoxGeometry(s * 0.18, s * 0.12, s * 1.3), edge, 'Head', 0, y + h * 0.88, z + Math.sin(a * 0.9) * h * 0.45, a * 0.9, 0, 0);
    }
  }
  if (sp.parts.includes('ribbon')) {
    const rib = std(sp.ribbon, { roughness: 0.7, side: THREE.DoubleSide });
    const len = 0.55;
    put(new THREE.BoxGeometry(0.07, len, 0.008), rib, 'spine_03', 0, chest.y - len * 0.35, chest.z - 0.16, 0.08, 0, 0);
  }
  if (sp.parts.includes('antennae') && head) {
    const stalk = std(sp.dust, { roughness: 0.8 });
    const plume = std(sp.fur || sp.skin, { roughness: 1, side: THREE.DoubleSide });
    for (const side of [-1, 1]) {
      const p0 = new THREE.Vector3(side * s * 1.0, top - s * 0.6, eye.z - s * 0.4);
      const curve = new THREE.CatmullRomCurve3([p0, p0.clone().add(new THREE.Vector3(side * s * 1.8, s * 4.2, s * 1.0)), p0.clone().add(new THREE.Vector3(side * s * 4.6, s * 7.2, -s * 1.2))]);
      put(new THREE.TubeGeometry(curve, 12, s * 0.16, 5, false), stalk, 'Head', 0, 0, 0);
      const tip = curve.getPoint(0.8);
      const f = put(new THREE.SphereGeometry(s * 1.5, 10, 8), plume, 'Head', tip.x, tip.y, tip.z, 0.3, 0, side * 0.6);
      f.scale.set(0.35, 1.7, 1.0);
    }
  }
  if (sp.parts.includes('fur_collar')) {
    const fur = std(sp.fur || sp.skin, { roughness: 1 });
    const m = put(new THREE.TorusGeometry(0.125, 0.06, 8, 18), fur, 'spine_03', 0, neck.y - 0.02, neck.z - 0.01, Math.PI / 2, 0, 0);
    m.scale.set(1.25, 1, 1);
  }
  if (sp.parts.includes('wings')) {
    const tex = wingTex(sp);
    const wing = std('#ffffff', { map: tex, roughness: 0.95, side: THREE.DoubleSide });
    for (const side of [-1, 1]) {
      const sh = new THREE.Shape();
      sh.moveTo(0, 0); sh.bezierCurveTo(side * 0.42, 0.08, side * 0.46, -0.55, side * 0.16, -0.95); sh.lineTo(0, -0.74); sh.lineTo(0, 0);
      const geo = new THREE.ShapeGeometry(sh, 12);
      // uv from the shape's box, so the painted band and eye-spot land on every wing the same way
      geo.computeBoundingBox(); const bb = geo.boundingBox, uv = geo.attributes.uv, pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) uv.setXY(i, (Math.abs(pos.getX(i)) - 0) / Math.max(1e-3, Math.abs(bb.max.x - bb.min.x)), (pos.getY(i) - bb.min.y) / (bb.max.y - bb.min.y));
      put(geo, wing, 'spine_03', side * 0.03, chest.y + 0.16, chest.z - 0.2, 0.22, side * -0.5, 0);
    }
  }
  if (sp.parts.includes('wick') && head) {
    const wick = std('#2a1a10', { roughness: 0.9 });
    put(new THREE.CylinderGeometry(s * 0.18, s * 0.24, s * 1.8, 6), wick, 'Head', 0, top + s * 0.5, back + s * 3.0);
    const flame = new THREE.SpriteMaterial({ map: flameTex(), color: sp.flame, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    const f = new THREE.Sprite(flame);
    f.scale.set(s * 2.4, s * 4.4, 1); f.position.set(0, top + s * 3.2, back + s * 3.0); f.name = 'sp_flame';
    ch.o.add(f); ch.o.updateMatrixWorld(true); ch.bones.Head.attach(f); mats.push(flame);
    ch.spFlame = f;
  }
  if (sp.parts.includes('wax_drips')) {
    const wax = std(sp.skin, { roughness: 0.35 });
    for (const [x, y, z, k] of [[-s * 2.0, eye.y - s * 3.0, eye.z - s * 0.6, 1], [s * 2.1, eye.y - s * 3.2, eye.z - s * 0.9, 0.8], [s * 0.8, eye.y - s * 4.0, eye.z + s * 0.2, 0.7]]) {
      const d = put(new THREE.SphereGeometry(s * 0.5 * k, 8, 6), wax, 'Head', x, y, z);
      d.scale.set(1, 1.9, 1);
    }
  }
  ch.mats.push(...mats);
  return ch;
}
