// The photo slice's ground (lane photoreal, 2026-12-30): the square, the lane and the field as one dense mesh laid on the
// game's own visible ground (ground_plan.js groundY), moved up and down by the PBR sets' height maps (real relief: the
// flagstones stand proud of their joints at the near camera), shaded with 2k Poly Haven / ambientCG sets. Render only:
// the walk, collisions and bodies still stand on groundY. Only through photo/photo.js (?gfx=hd&photo=1).
//
//   const G = createPhotoGround(THREE, { scene, pack, slice, off })
//   G.frame({ on }) -> dev        builds once the world is shown (groundY is the world's), shows it only there
//   G.ready()
//
// Three sets (the samplers a standard material has left): flagstones (grassy_cobblestone) on plaza tiles, stony dirt on
// roads and paths, lawn (ambientCG Grass004) on grass. Where they meet, a height blend (the higher texel wins, so grass
// grows in the joints and stones poke through the path). Tiling broken by a second, turned sample mixed by a slow noise.
import { groundY } from '../ground_plan.js';
import { WORLD } from '../../data/maps/index.js';

const CELL = 0.1;          // m: the mesh's cell (the relief's finest step; the normal maps do the rest)
const SPX = 4;             // splat pixels per metre
const LIFT = 0.03;         // m: the mesh's mean over groundY (the deepest joint still covers today's ground)
const AMP = [0.06, 0.035, 0.02];   // m: the relief of flagstones, dirt, lawn (height map 0..1)
const CLASS = { plaza: 0, dirt: 1, sand: 1, fence_wood: 1, wall_low: 1, x1_drystone: 1, grass: 2, tallgrass: 2, moss: 2 };

const DECL = `
uniform sampler2D pSplat, pC0, pN0, pM0, pC1, pN1, pM1, pC2, pN2, pM2;
uniform vec4 pOrig; uniform vec3 pScale, pAmp, pHMean; uniform float pNormK;
varying vec2 vPXZ;
float pHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float pNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(pHash(i), pHash(i + vec2(1, 0)), f.x), mix(pHash(i + vec2(0, 1)), pHash(i + vec2(1, 1)), f.x), f.y); }
vec3 pSplatW(vec2 xz) {
  vec2 j = vec2(pNoise(xz * 0.9), pNoise(xz * 0.9 + 17.3)) - 0.5;
  vec3 w = texture(pSplat, (xz + j * 0.7 - pOrig.xy) * pOrig.zw).rgb;
  return w / max(w.r + w.g + w.b, 1e-3);
}
// two samples of one texture: at the uv, and turned 37 degrees and scaled, mixed by a slow noise (no visible repeat)
const mat2 pRot = mat2(0.7986, 0.6018, -0.6018, 0.7986);
// which of the two layouts shows: a slow noise says where each should, and the heights decide the seam, so it runs
// along the joints between stones (no band where two pavings show through each other)
vec2 pUV2(vec2 uv) { return pRot * uv * 0.83 + 0.37; }
float pW(sampler2D m, vec2 uv) { float k = pNoise(uv * 0.45 + 3.1); return smoothstep(-0.04, 0.04, (texture(m, pUV2(uv)).b - texture(m, uv).b) * 0.6 + (k - 0.5) * 1.4); }
float pWL(sampler2D m, vec2 uv, float l) { float k = pNoise(uv * 0.45 + 3.1); return smoothstep(-0.04, 0.04, (textureLod(m, pUV2(uv), l).b - textureLod(m, uv, l).b) * 0.6 + (k - 0.5) * 1.4); }
vec4 pTex(sampler2D t, vec2 uv, float w) { return mix(texture(t, uv), texture(t, pUV2(uv)), w); }
vec4 pTexL(sampler2D t, vec2 uv, float l, float w) { return mix(textureLod(t, uv, l), textureLod(t, pUV2(uv), l), w); }
vec3 pNrm(sampler2D t, vec2 uv, float w) { vec3 a = texture(t, uv).xyz * 2.0 - 1.0, b = texture(t, pUV2(uv)).xyz * 2.0 - 1.0; b.xy = transpose(pRot) * b.xy; return mix(a, b, w); }
// one set's fetches (both layouts, the seam, colour, normal, mask), with the gradients taken before any branch, so a set
// whose splat weight is nil is skipped whole (most of the ground shows one set, the edges two)
void pSet(sampler2D C, sampler2D N, sampler2D M, vec2 uv, vec2 gx, vec2 gy, out vec4 m, out vec3 c, out vec3 n) {
  vec2 u2 = pUV2(uv), gx2 = pRot * gx * 0.83, gy2 = pRot * gy * 0.83;
  vec4 ma = textureGrad(M, uv, gx, gy), mb = textureGrad(M, u2, gx2, gy2);
  float w = smoothstep(-0.04, 0.04, (mb.b - ma.b) * 0.6 + (pNoise(uv * 0.45 + 3.1) - 0.5) * 1.4);
  m = mix(ma, mb, w);
  c = mix(textureGrad(C, uv, gx, gy).rgb, textureGrad(C, u2, gx2, gy2).rgb, w);
  vec3 a = textureGrad(N, uv, gx, gy).xyz * 2.0 - 1.0, b = textureGrad(N, u2, gx2, gy2).xyz * 2.0 - 1.0;
  b.xy = transpose(pRot) * b.xy;
  n = mix(a, b, w);
}
vec3 pBlend(vec3 sw, vec3 h) {
  vec3 t = (sw + h * 0.55) * step(vec3(0.002), sw);
  float m = max(max(t.x, t.y), t.z) - 0.1;
  vec3 b = max(t - m, 0.0);
  return b / max(b.x + b.y + b.z, 1e-4);
}
`;

export function createPhotoGround(THREE, { scene, pack, slice, off }) {
  const dev = { built: false, verts: 0, tris: 0, ms: 0, on: false };
  let mesh = null;
  const sets = [], U = {};
  pack.manP.then(() => {
    for (const id of ['grassy_cobblestone', 'stony_dirt_path', 'grass004']) sets.push(pack.set(id));
  });

  function splatTex() {
    const W = (slice.x1 - slice.x0) * SPX, H = (slice.z1 - slice.z0) * SPX;
    const legend = WORLD.legend, rows = WORLD.ground;
    const cls = new Float32Array(W * H * 3);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const tx = slice.x0 + Math.floor(x / SPX), ty = slice.z0 + Math.floor(y / SPX);
      const name = rows[ty] ? legend[rows[ty][tx]] : 'grass';
      const c = CLASS[name] != null ? CLASS[name] : 1;
      cls[(y * W + x) * 3 + c] = 1;
    }
    // two box blurs of 2 px (half a metre): soft, uneven edges once the shader's noise moves them
    let a = cls, b = new Float32Array(cls.length);
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) {
        let s = 0, n = 0;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; s += a[(yy * W + xx) * 3 + c]; n++; }
        b[(y * W + x) * 3 + c] = s / n;
      }
      [a, b] = [b, a];
    }
    const d = new Uint8Array(W * H * 4);
    for (let i = 0; i < W * H; i++) { d[i * 4] = a[i * 3] * 255; d[i * 4 + 1] = a[i * 3 + 1] * 255; d[i * 4 + 2] = a[i * 3 + 2] * 255; d[i * 4 + 3] = 255; }
    const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat);
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
    return t;
  }

  function build() {
    const t0 = performance.now();
    const nx = Math.round((slice.x1 - slice.x0) / CELL), nz = Math.round((slice.z1 - slice.z0) / CELL);
    const pos = new Float32Array((nx + 1) * (nz + 1) * 3);
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const x = slice.x0 + i * CELL, z = slice.z0 + j * CELL, k = (j * (nx + 1) + i) * 3;
      pos[k] = x; pos[k + 1] = groundY(x, z) + LIFT; pos[k + 2] = z;
    }
    const idx = new Uint32Array(nx * nz * 6);
    let p = 0;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      idx[p++] = a; idx[p++] = c; idx[p++] = b; idx[p++] = b; idx[p++] = c; idx[p++] = d;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
    mat.name = 'photo_ground';
    // drawn a hair nearer than it stands: the kit's ground overlays (wear decals, painted flowers) lie within a few cm of it
    // and would blend over it as a haze; the depth bias hides them under the slice's ground, nowhere else
    mat.polygonOffset = true; mat.polygonOffsetFactor = -2; mat.polygonOffsetUnits = -8;
    const man = pack.man.tex;
    Object.assign(U, {
      pSplat: { value: splatTex() },
      pOrig: { value: new THREE.Vector4(slice.x0, slice.z0, 1 / (slice.x1 - slice.x0), 1 / (slice.z1 - slice.z0)) },
      pScale: { value: new THREE.Vector3(1 / man.grassy_cobblestone.size, 1 / man.stony_dirt_path.size, 1 / man.grass004.size) },
      pAmp: { value: new THREE.Vector3(...AMP) },
      pHMean: { value: new THREE.Vector3(man.grassy_cobblestone.hMean || 0.5, man.stony_dirt_path.hMean || 0.5, 0.5) },
      pNormK: { value: 1.0 },
    });
    sets.forEach((s, i) => { U[`pC${i}`] = { value: s.c }; U[`pN${i}`] = { value: s.n }; U[`pM${i}`] = { value: s.m }; });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + DECL)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vPXZ = position.xz;
          {
            vec3 sw = pSplatW(position.xz);
            vec2 q0 = position.xz * pScale.x, q1 = position.xz * pScale.y, q2 = position.xz * pScale.z;
            vec3 h = vec3(pTexL(pM0, q0, 4.0, pWL(pM0, q0, 4.0)).b, pTexL(pM1, q1, 4.0, pWL(pM1, q1, 4.0)).b, pTexL(pM2, q2, 4.0, pWL(pM2, q2, 4.0)).b);
            vec3 bw = pBlend(sw, h);
            transformed.y += dot(bw, (h - pHMean) * pAmp);
          }`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\n' + DECL)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
          vec3 pAlb, pNt; float pRough, pAo;
          {
            vec3 sw = pSplatW(vPXZ);
            vec2 gx = dFdx(vPXZ), gy = dFdy(vPXZ);
            vec4 m0 = vec4(1.0, 0.8, 0.0, 1.0), m1 = m0, m2 = m0;
            vec3 c0 = vec3(0.0), c1 = c0, c2 = c0, n0 = vec3(0.0, 0.0, 1.0), n1 = n0, n2 = n0;
            if (sw.x > 0.002) pSet(pC0, pN0, pM0, vPXZ * pScale.x, gx * pScale.x, gy * pScale.x, m0, c0, n0);
            if (sw.y > 0.002) pSet(pC1, pN1, pM1, vPXZ * pScale.y, gx * pScale.y, gy * pScale.y, m1, c1, n1);
            if (sw.z > 0.002) pSet(pC2, pN2, pM2, vPXZ * pScale.z, gx * pScale.z, gy * pScale.z, m2, c2, n2);
            vec3 bw = pBlend(sw, vec3(m0.b, m1.b, m2.b));
            pAlb = c0 * bw.x + c1 * bw.y + c2 * bw.z;
            pNt = n0 * bw.x + n1 * bw.y + n2 * bw.z;
            pRough = m0.g * bw.x + m1.g * bw.y + (0.62 + 0.38 * m2.g) * bw.z;   // ambientCG Grass004's roughness reads 0.26 on average: a lawn is a matte, not a gloss
            pAo = m0.r * bw.x + m1.r * bw.y + m2.r * bw.z;
            // what a photograph of a used square has and a texture set does not: slow blotches of wear and dirt (some
            // stones darker, some bleached), grime gathered where the paving meets the lawn or the walls, worn joints
            float mac = pNoise(vPXZ * 0.23) * 0.55 + pNoise(vPXZ * 0.71 + 9.0) * 0.3 + pNoise(vPXZ * 2.3 + 3.0) * 0.15;
            float edge = 1.0 - smoothstep(0.55, 0.95, max(max(sw.x, sw.y), sw.z));
            pAlb *= mix(0.72, 1.08, mac) * mix(1.0, 0.72, edge * (0.5 + 0.5 * pNoise(vPXZ * 1.7)));
            pAlb = mix(pAlb, vec3(dot(pAlb, vec3(0.3, 0.59, 0.11))) * vec3(1.02, 0.98, 0.9), bw.x * 0.25);   // flagstone: a touch less pink
            pAlb *= mix(1.0, 0.86, bw.x);
            pAlb *= 1.0 + 0.45 * bw.y;   // the dirt set is dark (mean 0.05 linear): a dry English lane is lighter
            pRough = mix(pRough, pRough * 0.8, bw.x * smoothstep(0.6, 0.9, mac));   // footworn, a little smoother
          }`)
        .replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= pAlb;')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = clamp(pRough, 0.04, 1.0);')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          {
            vec3 gN = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
            vec3 nt = vec3(pNt.xy * pNormK, max(pNt.z, 0.1));
            vec3 nW = normalize(vec3(1.0, 0.0, 0.0) * nt.x + vec3(0.0, 0.0, 1.0) * nt.y + gN * nt.z);
            normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
          }`)
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>
          { float pA = mix(1.0, pAo, 0.6); reflectedLight.indirectDiffuse *= pA; reflectedLight.indirectSpecular *= pA; reflectedLight.directDiffuse *= mix(1.0, pAo, 0.35); }   // the set's cavity AO at 0.6: at 1 the joints in shade went black (sky light reaches into a 1 cm joint)`);
    };
    mat.customProgramCacheKey = () => 'photo_ground_v5';
    mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'photo:ground';
    mesh.receiveShadow = true; mesh.castShadow = false;
    mesh.frustumCulled = true;
    mesh.renderOrder = -1;   // drawn first: the kit ground 3 cm under it then fails the depth test and is never shaded in the slice
    scene.add(mesh);
    dev.built = true; dev.verts = (nx + 1) * (nz + 1); dev.tris = nx * nz * 2; dev.ms = +(performance.now() - t0).toFixed(0);
  }

  const G = { dev };
  G.ready = () => sets.length === 3;
  G.frame = ({ on }) => {
    dev.on = on;
    if (on && !mesh && sets.length === 3 && pack.man) build();
    if (mesh) mesh.visible = on;
    return dev;
  };
  return G;
}
