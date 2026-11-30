// Outfit eighth pass (outfit8, 2026-11-30): the leg push's shader does the same maths for less. It used to multiply
// each of the four leg bone matrices by bindMatrixInverse (four 4x4 x 4x4 products per pushed vertex) and push in the
// mesh's space; it now takes the skinned vertex into the skeleton's (world) space once (modelMatrix x it), pushes there
// with the bone matrices as they are, and comes back once (bindMatrixInverse). three keeps bindMatrixInverse =
// inverse(matrixWorld) for an 'attached' SkinnedMesh, so bindMatrixInverse x bone x b is the same point either way.
// This checks the two forms agree on many pushed vertices (GLSL written out in JS), that the shader uses the new form,
// and that the outfit meshes are bound 'attached' (the form needs it).
// The tasset ceilings of this pass are in outfit7.test.mjs and outfit4.test.mjs.
import { assert } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';

// GLSL lr_push (push.js PUSH_VERT_PARS) on THREE types: p vec3, T mat4 (column-major, like GLSL)
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function lrPush(p, T, h, u, len, s0, s1, f) {
  if (f <= 0) return p.clone();
  const e = T.elements, c0 = new THREE.Vector3(e[0], e[1], e[2]), c1 = new THREE.Vector3(e[4], e[5], e[6]), c2 = new THREE.Vector3(e[8], e[9], e[10]);
  const s2 = Math.max(c0.dot(c0), 1e-12), t = new THREE.Vector3(e[12], e[13], e[14]);
  const q = p.clone().sub(t), b = new THREE.Vector3(c0.dot(q), c1.dot(q), c2.dot(q)).divideScalar(s2);   // transpose(A) * (p - T[3]) / s2
  const d = b.clone().sub(h), s = d.dot(u);
  const k = smooth(s0, s1, s) * (s <= len ? 1 : 0);
  const r = d.clone().addScaledVector(u, -s), rho = r.length();
  if (k <= 0 || rho >= f || rho < 1e-5) return p.clone();
  b.addScaledVector(r, (f / rho - 1) * k);
  return c0.multiplyScalar(b.x).add(c1.multiplyScalar(b.y)).add(c2.multiplyScalar(b.z)).add(t);   // A * b + T[3]
}

export const tests = [
  {
    name: 'outfit8: the leg push in the skeleton\'s space lands every vertex where the old mesh-space push did',
    async fn() {
      let seed = 7;
      const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      const rot = () => new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize());
      let pushed = 0, worst = 0;
      for (let trial = 0; trial < 40; trial++) {
        // the mesh's world matrix (modelMatrix: a hero placed, turned and scaled) and bindMatrixInverse, its inverse
        const bind = rot().scale(new THREE.Vector3(1, 1, 1).multiplyScalar(0.5 + rnd())).setPosition(rnd() * 4 - 2, rnd(), rnd() * 4 - 2);
        const bindInv = bind.clone().invert();
        // four leg bones: rigid motions (bone world x inverse bind), axes down from a hip or a knee
        const bones = [0, 1, 2, 3].map(() => rot().setPosition(rnd() * 0.4 - 0.2, rnd() * 0.4 - 0.2, rnd() * 0.4 - 0.2));
        const axes = [0, 1, 2, 3].map((i) => ({ h: new THREE.Vector3(i % 2 ? -0.1 : 0.1, i < 2 ? 0.9 : 0.5, 0), u: new THREE.Vector3(rnd() * 0.2 - 0.1, -1, rnd() * 0.2 - 0.1).normalize(), len: 0.42, s0: i < 2 ? 0.05 : -0.02, s1: i < 2 ? 0.14 : 0.04 }));
        for (let v = 0; v < 50; v++) {
          // a vertex near a leg, in the bone's bind frame, posed by its bone and taken into the mesh's space
          const li = Math.floor(rnd() * 4), ax = axes[li];
          const side = new THREE.Vector3(rnd() - 0.5, 0, rnd() - 0.5).normalize().multiplyScalar(0.02 + rnd() * 0.12);
          const b0 = ax.h.clone().addScaledVector(ax.u, rnd() * 0.45).add(side);
          const p = b0.clone().applyMatrix4(bones[li]).applyMatrix4(bindInv);
          const f = [0, 1, 2, 3].map(() => (rnd() < 0.7 ? 0.06 + rnd() * 0.12 : 0));
          // old: transformed = lr_push(transformed, bindMatrixInverse * bone, ...) four times
          let a = p.clone();
          for (let k = 0; k < 4; k++) a = lrPush(a, bindInv.clone().multiply(bones[k]), axes[k].h, axes[k].u, axes[k].len, axes[k].s0, axes[k].s1, f[k]);
          // new: q = modelMatrix * transformed; q = lr_push(q, bone, ...) four times; transformed = bindMatrixInverse * q
          let q = p.clone().applyMatrix4(bind);
          for (let k = 0; k < 4; k++) q = lrPush(q, bones[k], axes[k].h, axes[k].u, axes[k].len, axes[k].s0, axes[k].s1, f[k]);
          const n = q.applyMatrix4(bindInv);
          if (a.distanceTo(p) > 1e-4) pushed++;
          worst = Math.max(worst, a.distanceTo(n));
        }
      }
      assert(pushed > 200, `the check pushes many vertices (${pushed} of 2000)`);
      assert(worst < 1e-5, `the two forms agree to ${worst.toExponential(2)} m`);
    },
  },
  {
    name: 'outfit8: the shader pushes in the skeleton\'s space (no bindMatrixInverse x bone products)',
    async fn() {
      const { PUSH_VERT_MAIN } = await import('../../src/render3d/outfit/push.js');
      assert(!/bindMatrixInverse \* lr[TC][LR]/.test(PUSH_VERT_MAIN), 'no bindMatrixInverse x bone matrix left');
      assert(PUSH_VERT_MAIN.includes('vec3 lrQ = (modelMatrix * vec4(transformed, 1.0)).xyz;') && PUSH_VERT_MAIN.includes('transformed = (bindMatrixInverse * vec4(lrQ, 1.0)).xyz;'), 'into the skeleton\'s space once and back once');
      for (const [m, a] of [['lrTL', 'aPushT.x'], ['lrTR', 'aPushT.y'], ['lrCL', 'aPushC.x'], ['lrCR', 'aPushC.y']]) assert(PUSH_VERT_MAIN.includes(`lrQ = lr_push(lrQ, ${m}, `) && PUSH_VERT_MAIN.includes(a), `${m} pushes with its own floor`);
      // the form needs bindMatrixInverse = inverse(modelMatrix): three's 'attached' bind mode, the default of bind()
      const fs = await import('node:fs');
      const idx = fs.readFileSync(new URL('../../src/render3d/outfit/index.js', import.meta.url), 'utf8');
      assert(idx.includes('m.bind(body.skeleton, body.bindMatrix);') && !/bindMode|DetachedBindMode|'detached'/.test(idx), 'outfit meshes are bound in the attached mode');
      const m = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
      assert(m.bindMode === 'attached', `three's default bind mode is attached (${m.bindMode})`);
      m.position.set(1, 2, 3); m.scale.setScalar(1.7); m.updateMatrixWorld(true);
      const id = m.bindMatrixInverse.clone().multiply(m.matrixWorld).elements;
      assert(id.every((x, i) => Math.abs(x - (i % 5 ? 0 : 1)) < 1e-6), 'attached: bindMatrixInverse is the inverse of the world matrix');
    },
  },
];
