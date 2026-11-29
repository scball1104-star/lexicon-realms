// Outfit detail textures, made in code (no image files): one tileable 128 x 128 RGBA DataTexture per material kind,
// sampled tri-planar in bind space by the outfit material (material.js), so no garment needs UVs.
//   R  albedo detail (0.5 = the dye colour as is)      G  height (the shader bumps the normal from it)
//   B  roughness detail (0.5 = the kind's own)         A  metal mask (1 = metal where the kind is metal; mail gaps 0)
// Kinds: cloth (plain weave), quilt (padded diamonds), leather (grain), mail (riveted rings), plate (brushed, dented),
// fur (combed strands). Pure arithmetic, so node tests can build them too.
import * as THREE from '../../vendor/three/three.module.min.js';

const S = 128;
const fract = (x) => x - Math.floor(x);
function hash(x, y, s) { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
/** tileable value noise, period p cells over the tile */
function vnoise(u, v, p, s) {
  const x = u * p, y = v * p, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const h = (i, j) => hash(((i % p) + p) % p, ((j % p) + p) % p, s);
  const a = h(x0, y0), b = h(x0 + 1, y0), c = h(x0, y0 + 1), d = h(x0 + 1, y0 + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
const fbm = (u, v, p, s, o = 4) => { let t = 0, a = 0.5, n = 0; for (let k = 0; k < o; k++) { t += vnoise(u, v, p << k, s + k * 17) * a; n += a; a *= 0.5; } return t / n; };
const clamp01 = (x) => Math.max(0, Math.min(1, x));

const KINDS = {
  cloth(u, v) {
    const K = 16, fu = fract(u * K), fv = fract(v * K);
    const over = (Math.floor(u * K) + Math.floor(v * K)) & 1;
    const warp = Math.sin(Math.PI * fu), weft = Math.sin(Math.PI * fv);
    const h = over ? 0.55 + 0.4 * weft * (0.6 + 0.4 * warp) : 0.55 + 0.4 * warp * (0.6 + 0.4 * weft);
    const slub = fbm(u, v, 4, 3);
    return [0.42 + 0.14 * h + 0.12 * (slub - 0.5), h * 0.8 + slub * 0.2, 0.5 + 0.2 * (slub - 0.5), 0];
  },
  quilt(u, v) {
    const K = 3;
    const a = fract((u + v) * K), b = fract((u - v + 1) * K);
    const seam = Math.min(Math.abs(a - 0.5), Math.abs(b - 0.5));
    const puff = Math.min(1, Math.sin(Math.PI * a) * Math.sin(Math.PI * b) * 1.6);
    const weave = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 48) * Math.sin(v * Math.PI * 2 * 48);
    const line = seam < 0.03 ? 0 : 1;
    return [0.36 + 0.16 * puff * line + 0.04 * weave, puff * line * 0.85 + weave * 0.08, 0.55, 0];
  },
  leather(u, v) {
    const g = fbm(u, v, 8, 11, 4), pores = vnoise(u, v, 64, 5), cr = Math.abs(fbm(u, v, 6, 23, 3) - 0.5);
    const crease = cr < 0.03 ? 1 - cr / 0.03 : 0;
    return [0.44 + 0.14 * (g - 0.5) - 0.1 * crease, 0.6 * g + 0.25 * pores - 0.35 * crease, 0.45 + 0.25 * (g - 0.5) + 0.15 * crease, 0];
  },
  mail(u, v) {
    // riveted rings in offset rows, 8 x 8 per tile
    const K = 8;
    let best = 9;
    const x = u * K, y = v * K * 1.25;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const ry = Math.floor(y) + dy, off = (((ry % 2) + 2) % 2) * 0.5;
      const rx = Math.floor(x - off) + dx;
      const cx = rx + off + 0.5, cy = ry + 0.5;
      const d = Math.abs(Math.hypot((x - cx) * 0.95, y - cy) - 0.42);
      best = Math.min(best, d);
    }
    const ring = clamp01(1 - best / 0.14);
    const h = Math.sqrt(ring);
    return [0.12 + 0.48 * h, h, 0.45 - 0.2 * h, ring > 0.05 ? 1 : 0];
  },
  plate(u, v) {
    const brush = fbm(u * 0.25, v * 3, 16, 41, 3);
    const dent = fbm(u, v, 3, 9, 2);
    return [0.47 + 0.1 * (brush - 0.5), 0.5 + 0.35 * (dent - 0.5) + 0.05 * brush, 0.5 + 0.3 * (brush - 0.5), 1];
  },
  fur(u, v) {
    const s = fbm(u * 3, v * 0.6, 24, 61, 3), fine = vnoise(u * 4, v, 96, 63);
    return [0.36 + 0.28 * s + 0.08 * fine, s * 0.8 + fine * 0.2, 0.7, 0];
  },
};
export const TEX_KINDS = Object.keys(KINDS);

/** The raw RGBA bytes for a kind (tests read these). */
export function detailBytes(kind) {
  const f = KINDS[kind] || KINDS.cloth;
  const d = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const px = f((x + 0.5) / S, (y + 0.5) / S), i = (y * S + x) * 4;
    for (let k = 0; k < 4; k++) d[i + k] = Math.round(clamp01(px[k]) * 255);
  }
  return d;
}
const texCache = new Map();
export function detailTex(kind) {
  if (texCache.has(kind)) return texCache.get(kind);
  const t = new THREE.DataTexture(detailBytes(kind), S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.anisotropy = 4; t.needsUpdate = true; t.name = 'outfit_' + kind;
  texCache.set(kind, t);
  return t;
}
