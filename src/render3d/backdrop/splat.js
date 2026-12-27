// Gaussian splats for the HD far views (scanned lane, 2026-12-26, BACKLOG 248). A small splat renderer written for the
// backdrop layer (backdrop.js): no third-party splat library. Loaded only with the HD flag on (gfx_flag.js ?gfx=hd), by
// backdrop.js, which renderer3d.js imports on demand; with the flag off nothing here is fetched.
//
//   parseSplat(buf)                 the .splat format (32 bytes a splat: position f32 x3, scale f32 x3, colour u8 RGBA,
//                                   rotation u8 x4 as (q * 128 + 128), w first) -> SPLATS
//   parsePly(buf)                   a binary little-endian .ply: a 3D Gaussian Splatting scene (f_dc_*, opacity, scale_*,
//                                   rot_*) or a plain coloured point cloud (red, green, blue: small round splats) -> SPLATS
//   encodeSplat(s)                  SPLATS -> .splat bytes (tests, the procedural test scene goes through the real parser)
//   splatBudget(s, n)               at most n splats: the n with the most weight (opacity x area) are kept, in file order
//   placeSplats(s, place)           SPLATS in world space: { pos, cov, rgba } (6 covariance terms a splat), after a scale,
//                                   a turn round y, an optional y flip (most capture tools are y down) and a move
//   proceduralRidge(opts)           code-built test content: a rocky, grassy ridge as flat splats lying on its surface
//   depthOrder(pos, n, cam, fwd, out, keys)   back-to-front order (a 16-bit counting sort on the view depth)
//   createSplatMesh(THREE, w, U)    one instanced draw call: sorted quads, the 2D footprint of each 3D Gaussian (EWA),
//                                   pushed to the back of the depth range (behind the playfield, never over it), fogged
//                                   and lit by the shared backdrop uniforms U
//
// SPLATS = { n, pos: Float32Array(3n), scale: Float32Array(3n), rot: Float32Array(4n) (w, x, y, z, unit), rgba: Uint8Array(4n) }

export const SPLAT_BYTES = 32;
const SH_C0 = 0.28209479177387814;

export function parseSplat(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const n = Math.floor(u8.byteLength / SPLAT_BYTES);
  if (n * SPLAT_BYTES !== u8.byteLength) throw new Error(`splat: ${u8.byteLength} bytes is not a whole number of 32-byte splats`);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const s = alloc(n);
  for (let i = 0; i < n; i++) {
    const o = i * SPLAT_BYTES;
    for (let k = 0; k < 3; k++) { s.pos[i * 3 + k] = dv.getFloat32(o + k * 4, true); s.scale[i * 3 + k] = dv.getFloat32(o + 12 + k * 4, true); }
    for (let k = 0; k < 4; k++) s.rgba[i * 4 + k] = u8[o + 24 + k];
    let w = (u8[o + 28] - 128) / 128, x = (u8[o + 29] - 128) / 128, y = (u8[o + 30] - 128) / 128, z = (u8[o + 31] - 128) / 128;
    const l = Math.hypot(w, x, y, z) || 1; w /= l; x /= l; y /= l; z /= l;
    s.rot[i * 4] = w; s.rot[i * 4 + 1] = x; s.rot[i * 4 + 2] = y; s.rot[i * 4 + 3] = z;
  }
  return s;
}

export function encodeSplat(s) {
  const u8 = new Uint8Array(s.n * SPLAT_BYTES), dv = new DataView(u8.buffer);
  for (let i = 0; i < s.n; i++) {
    const o = i * SPLAT_BYTES;
    for (let k = 0; k < 3; k++) { dv.setFloat32(o + k * 4, s.pos[i * 3 + k], true); dv.setFloat32(o + 12 + k * 4, s.scale[i * 3 + k], true); }
    for (let k = 0; k < 4; k++) u8[o + 24 + k] = s.rgba[i * 4 + k];
    for (let k = 0; k < 4; k++) u8[o + 28 + k] = Math.max(0, Math.min(255, Math.round(s.rot[i * 4 + k] * 128 + 128)));
  }
  return u8;
}

const PLY_TYPES = { char: [1, 'getInt8'], uchar: [1, 'getUint8'], int8: [1, 'getInt8'], uint8: [1, 'getUint8'], short: [2, 'getInt16'], ushort: [2, 'getUint16'],
  int16: [2, 'getInt16'], uint16: [2, 'getUint16'], int: [4, 'getInt32'], uint: [4, 'getUint32'], int32: [4, 'getInt32'], uint32: [4, 'getUint32'],
  float: [4, 'getFloat32'], float32: [4, 'getFloat32'], double: [8, 'getFloat64'], float64: [8, 'getFloat64'] };

export function parsePly(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  // the header is ASCII up to "end_header\n"
  let end = -1;
  const lim = Math.min(u8.length, 65536);
  for (let i = 0; i < lim - 10; i++) if (u8[i] === 0x65 && String.fromCharCode(...u8.subarray(i, i + 10)) === 'end_header') { end = i + 10; break; }
  if (end < 0) throw new Error('ply: no end_header');
  while (end < u8.length && (u8[end] === 0x0d || u8[end] === 0x0a)) { end++; if (u8[end - 1] === 0x0a) break; }
  const head = String.fromCharCode(...u8.subarray(0, end)).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (head[0] !== 'ply') throw new Error('ply: not a ply file');
  const fmt = head.find((l) => l.startsWith('format '));
  if (!fmt || !/binary_little_endian/.test(fmt)) throw new Error(`ply: only binary_little_endian is read (${fmt || 'no format'})`);
  // elements and their properties; only "vertex" is read, an element before it is skipped by its size (no lists there)
  const els = [];
  for (const l of head) {
    const p = l.split(/\s+/);
    if (p[0] === 'element') els.push({ name: p[1], count: +p[2], props: [] });
    else if (p[0] === 'property' && els.length) {
      if (p[1] === 'list') throw new Error('ply: list properties are not read');
      if (!PLY_TYPES[p[1]]) throw new Error(`ply: unknown type ${p[1]}`);
      els[els.length - 1].props.push({ name: p[2], type: p[1] });
    }
  }
  let off = end;
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  for (const el of els) {
    let stride = 0; const at = {};
    for (const p of el.props) { at[p.name] = { o: stride, f: PLY_TYPES[p.type][1] }; stride += PLY_TYPES[p.type][0]; }
    if (el.name !== 'vertex') { off += stride * el.count; continue; }
    const n = el.count;
    if (off + stride * n > u8.byteLength) throw new Error('ply: file is shorter than its header says');
    const get = (name) => at[name] ? ((i) => dv[at[name].f](off + i * stride + at[name].o, true)) : null;
    const X = get('x'), Y = get('y'), Z = get('z');
    if (!X || !Y || !Z) throw new Error('ply: no x, y, z');
    const dc = [get('f_dc_0'), get('f_dc_1'), get('f_dc_2')], op = get('opacity');
    const sc = [get('scale_0'), get('scale_1'), get('scale_2')], ro = [get('rot_0'), get('rot_1'), get('rot_2'), get('rot_3')];
    const rgb = [get('red'), get('green'), get('blue')], alpha = get('alpha');
    const gauss = dc.every(Boolean) && sc.every(Boolean) && ro.every(Boolean);
    const s = alloc(n);
    s.kind = gauss ? 'gaussian' : 'points';
    const clamp8 = (v) => Math.max(0, Math.min(255, Math.round(v)));
    for (let i = 0; i < n; i++) {
      s.pos[i * 3] = X(i); s.pos[i * 3 + 1] = Y(i); s.pos[i * 3 + 2] = Z(i);
      if (gauss) {
        for (let k = 0; k < 3; k++) { s.rgba[i * 4 + k] = clamp8((0.5 + SH_C0 * dc[k](i)) * 255); s.scale[i * 3 + k] = Math.exp(sc[k](i)); }
        s.rgba[i * 4 + 3] = op ? clamp8(255 / (1 + Math.exp(-op(i)))) : 255;
        let w = ro[0](i), x = ro[1](i), y = ro[2](i), z = ro[3](i);
        const l = Math.hypot(w, x, y, z) || 1;
        s.rot[i * 4] = w / l; s.rot[i * 4 + 1] = x / l; s.rot[i * 4 + 2] = y / l; s.rot[i * 4 + 3] = z / l;
      } else {
        // a plain point cloud (photogrammetry): small round splats, the size set later by placeSplats (place.pointSize)
        for (let k = 0; k < 3; k++) s.rgba[i * 4 + k] = rgb[k] ? clamp8(rgb[k](i)) : 200;
        s.rgba[i * 4 + 3] = alpha ? clamp8(alpha(i)) : 255;
        s.scale[i * 3] = s.scale[i * 3 + 1] = s.scale[i * 3 + 2] = -1;   // marked: no size of its own
        s.rot[i * 4] = 1;
      }
    }
    return s;
  }
  throw new Error('ply: no vertex element');
}

function alloc(n) {
  return { n, pos: new Float32Array(n * 3), scale: new Float32Array(n * 3), rot: new Float32Array(n * 4), rgba: new Uint8Array(n * 4) };
}

/** At most n splats: those with the most weight (opacity x the largest face's area) are kept, in their file order. */
export function splatBudget(s, n) {
  if (s.n <= n) return s;
  const w = new Float32Array(s.n), idx = new Uint32Array(s.n);
  for (let i = 0; i < s.n; i++) {
    const a = Math.abs(s.scale[i * 3]), b = Math.abs(s.scale[i * 3 + 1]), c = Math.abs(s.scale[i * 3 + 2]);
    w[i] = (s.rgba[i * 4 + 3] / 255) * Math.max(a * b, b * c, a * c);
    idx[i] = i;
  }
  const keep = Array.from(idx).sort((x, y) => w[y] - w[x] || x - y).slice(0, n).sort((x, y) => x - y);
  const o = alloc(n);
  if (s.kind) o.kind = s.kind;
  keep.forEach((j, i) => {
    o.pos.set(s.pos.subarray(j * 3, j * 3 + 3), i * 3); o.scale.set(s.scale.subarray(j * 3, j * 3 + 3), i * 3);
    o.rot.set(s.rot.subarray(j * 4, j * 4 + 4), i * 4); o.rgba.set(s.rgba.subarray(j * 4, j * 4 + 4), i * 4);
  });
  return o;
}

/** World-space splats: p' = at + Ry(rotY) * (scale * F p), F flips y when flipY; Sigma' = M Sigma M^T, Sigma = R S S R^T. */
export function placeSplats(s, { at = [0, 0, 0], scale = 1, rotY = 0, flipY = false, pointSize = 1.5 } = {}) {
  const n = s.n, pos = new Float32Array(n * 3), cov = new Float32Array(n * 6), rgba = s.rgba;
  const c = Math.cos(rotY), sn = Math.sin(rotY), fy = flipY ? -1 : 1;
  // M = scale * Ry * F (row-major 3x3)
  const M = [c * scale, 0, sn * scale, 0, fy * scale, 0, -sn * scale, 0, c * scale];
  // a y flip also mirrors the splat's own frame: apply F to the covariance (F R S S R^T F): M already holds F
  for (let i = 0; i < n; i++) {
    const x = s.pos[i * 3], y = s.pos[i * 3 + 1], z = s.pos[i * 3 + 2];
    pos[i * 3] = at[0] + M[0] * x + M[1] * y + M[2] * z;
    pos[i * 3 + 1] = at[1] + M[3] * x + M[4] * y + M[5] * z;
    pos[i * 3 + 2] = at[2] + M[6] * x + M[7] * y + M[8] * z;
    let sx = s.scale[i * 3], sy = s.scale[i * 3 + 1], sz = s.scale[i * 3 + 2];
    if (sx < 0) sx = sy = sz = pointSize / scale;   // a plain point: round, pointSize m across in the world
    const w = s.rot[i * 4], qx = s.rot[i * 4 + 1], qy = s.rot[i * 4 + 2], qz = s.rot[i * 4 + 3];
    // R from the unit quaternion (w, x, y, z), row-major
    const R = [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - w * qz), 2 * (qx * qz + w * qy),
      2 * (qx * qy + w * qz), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - w * qx),
      2 * (qx * qz - w * qy), 2 * (qy * qz + w * qx), 1 - 2 * (qx * qx + qy * qy)];
    // A = M R S (columns of R scaled), Sigma' = A A^T
    const S = [sx, sy, sz], A = new Array(9);
    for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) A[r * 3 + k] = (M[r * 3] * R[k] + M[r * 3 + 1] * R[3 + k] + M[r * 3 + 2] * R[6 + k]) * S[k];
    const dot = (p, q) => A[p * 3] * A[q * 3] + A[p * 3 + 1] * A[q * 3 + 1] + A[p * 3 + 2] * A[q * 3 + 2];
    cov[i * 6] = dot(0, 0); cov[i * 6 + 1] = dot(0, 1); cov[i * 6 + 2] = dot(0, 2);
    cov[i * 6 + 3] = dot(1, 1); cov[i * 6 + 4] = dot(1, 2); cov[i * 6 + 5] = dot(2, 2);
  }
  return { n, pos, cov, rgba };
}

/** A seeded hash in 0..1. */
function h2(x, y, s) { const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); }
function vnoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return h2(xi, yi, s) * (1 - u) * (1 - v) + h2(xi + 1, yi, s) * u * (1 - v) + h2(xi, yi + 1, s) * (1 - u) * v + h2(xi + 1, yi + 1, s) * u * v;
}
function fbm(x, y, s, o = 5) { let t = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { t += a * vnoise(x * f, y * f, s + i); f *= 2.03; a *= 0.5; } return t; }

/** Code-built test content (no assets): a ridge `len` m long and `deep` m deep, up to `high` m, its local frame x along,
 *  z away from the viewer, y up. Flat splats lie on the surface (thin along its normal), grass low, rock on the steep and
 *  high parts, a little snow on the crest. Returns SPLATS (its own frame; placeSplats puts it in the world). */
export function proceduralRidge({ n = 40000, len = 600, deep = 160, high = 60, seed = 7 } = {}) {
  const s = alloc(n);
  const hAt = (x, z) => {
    const u = x / len, v = z / deep;
    const ridge = 1 - Math.abs(fbm(u * 3 + 2, 0.5, seed, 4) * 2 - 1);
    const prof = Math.sin(Math.min(1, Math.max(0, v)) * Math.PI) ** 0.8;   // rises from the front, falls away behind
    return high * prof * (0.35 + 0.65 * ridge * ridge) + 9 * fbm(u * 24, v * 6, seed + 9, 4) * prof - 2;
  };
  for (let i = 0; i < n; i++) {
    const x = (h2(i, 1, seed) - 0.5) * len, z = h2(i, 2, seed) * deep;
    const y = hAt(x, z);
    const e = 1.5, dx = (hAt(x + e, z) - hAt(x - e, z)) / (2 * e), dz = (hAt(x, z + e) - hAt(x, z - e)) / (2 * e);
    const nl = Math.hypot(dx, 1, dz), nx = -dx / nl, ny = 1 / nl, nz = -dz / nl;   // the surface normal
    s.pos[i * 3] = x; s.pos[i * 3 + 1] = y; s.pos[i * 3 + 2] = z;
    const flat = 0.7 + 0.9 * h2(i, 3, seed);   // run D: 2-5 m sigmas overlapped ~100 deep and blurred to one grey wall
    s.scale[i * 3] = flat; s.scale[i * 3 + 1] = 0.35; s.scale[i * 3 + 2] = flat * (0.6 + 0.5 * h2(i, 4, seed));
    // the quaternion that turns +y onto the normal (then a random spin about it)
    const ax = nz, az = -nx, ad = ny, ang = Math.acos(Math.max(-1, Math.min(1, ad))), al = Math.hypot(ax, az) || 1;
    const sh = Math.sin(ang / 2), qa = [Math.cos(ang / 2), (ax / al) * sh, 0, (az / al) * sh];
    const sp = h2(i, 5, seed) * Math.PI, qs = [Math.cos(sp / 2), nx * Math.sin(sp / 2), ny * Math.sin(sp / 2), nz * Math.sin(sp / 2)];
    // q = qs * qa
    const q = [qs[0] * qa[0] - qs[1] * qa[1] - qs[2] * qa[2] - qs[3] * qa[3], qs[0] * qa[1] + qs[1] * qa[0] + qs[2] * qa[3] - qs[3] * qa[2],
      qs[0] * qa[2] - qs[1] * qa[3] + qs[2] * qa[0] + qs[3] * qa[1], qs[0] * qa[3] + qs[1] * qa[2] - qs[2] * qa[1] + qs[3] * qa[0]];
    s.rot.set(q, i * 4);
    const slope = 1 - ny, hk = y / high, nz2 = h2(i, 6, seed);
    let r = 74 + 30 * nz2, g = 96 + 34 * nz2, b = 52 + 16 * nz2;                       // grass
    const rk = Math.min(1, Math.max(0, (slope - 0.25) * 3 + (hk - 0.55) * 2.2));       // rock on steep and high ground
    r += (118 + 30 * nz2 - r) * rk; g += (114 + 28 * nz2 - g) * rk; b += (108 + 26 * nz2 - b) * rk;
    const sn = Math.min(1, Math.max(0, (hk - 0.86) * 9 - slope * 2));                  // snow on the crest
    r += (232 - r) * sn; g += (236 - g) * sn; b += (240 - b) * sn;
    const dk = 0.62;   // darker than an albedo: run A's ridge read as pale haze next to the cards
    s.rgba[i * 4] = r * dk; s.rgba[i * 4 + 1] = g * dk; s.rgba[i * 4 + 2] = b * dk; s.rgba[i * 4 + 3] = 235;
  }
  return s;
}

/** Back-to-front order into out (Float32Array n): a counting sort on the depth along fwd from cam, 16-bit keys. */
export function depthOrder(pos, n, cam, fwd, out, keys, counts) {
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < n; i++) {
    const d = (pos[i * 3] - cam[0]) * fwd[0] + (pos[i * 3 + 1] - cam[1]) * fwd[1] + (pos[i * 3 + 2] - cam[2]) * fwd[2];
    keys[i] = d; if (d < mn) mn = d; if (d > mx) mx = d;
  }
  const B = 65536, k = mx > mn ? (B - 1) / (mx - mn) : 0;
  counts.fill(0);
  for (let i = 0; i < n; i++) { const b = (B - 1) - Math.floor((keys[i] - mn) * k); keys[i] = b; counts[b]++; }   // far first
  for (let b = 1; b < B; b++) counts[b] += counts[b - 1];
  for (let i = n - 1; i >= 0; i--) out[--counts[keys[i]]] = i;
  return out;
}

const TEX_W = 1024;

/** One instanced draw call of world-space splats w ({ n, pos, cov, rgba }), drawn with the shared uniforms U. */
export function createSplatMesh(THREE, w, U, { name = 'backdrop:splats' } = {}) {
  const n = w.n, th = Math.max(1, Math.ceil(n / TEX_W)), cells = TEX_W * th;
  const P = new Float32Array(cells * 4), A = new Float32Array(cells * 4), Bc = new Float32Array(cells * 4), C = new Uint8Array(cells * 4);
  for (let i = 0; i < n; i++) {
    P[i * 4] = w.pos[i * 3]; P[i * 4 + 1] = w.pos[i * 3 + 1]; P[i * 4 + 2] = w.pos[i * 3 + 2]; P[i * 4 + 3] = 1;
    A[i * 4] = w.cov[i * 6]; A[i * 4 + 1] = w.cov[i * 6 + 1]; A[i * 4 + 2] = w.cov[i * 6 + 2]; A[i * 4 + 3] = w.cov[i * 6 + 3];
    Bc[i * 4] = w.cov[i * 6 + 4]; Bc[i * 4 + 1] = w.cov[i * 6 + 5];
  }
  C.set(w.rgba.subarray(0, n * 4));
  const tex = (data, type) => {
    const t = new THREE.DataTexture(data, TEX_W, th, THREE.RGBAFormat, type);
    t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t;
  };
  const tP = tex(P, THREE.FloatType), tA = tex(A, THREE.FloatType), tB = tex(Bc, THREE.FloatType), tC = tex(C, THREE.UnsignedByteType);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const order = new Float32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  const aIdx = new THREE.InstancedBufferAttribute(order, 1); aIdx.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aIdx', aIdx);
  geo.instanceCount = n;
  const own = { uSp: { value: tP }, uSa: { value: tA }, uSb: { value: tB }, uSc: { value: tC }, uView: { value: new THREE.Vector2(1280, 720) } };
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...U, ...own }, transparent: true, depthWrite: false, depthTest: true, fog: false,
    vertexShader: BD_VERT_COMMON + `
      uniform highp sampler2D uSp, uSa, uSb; uniform highp sampler2D uSc; uniform vec2 uView;
      attribute float aIdx; varying vec4 vCol; varying vec2 vQ; varying vec3 vW;
      const float QUAD = 2.8;   // the quad reaches 2.8 sigma (alpha there is 2% of the centre's)
      void main(){
        int i = int(aIdx + 0.5); ivec2 st = ivec2(i % ${TEX_W}, i / ${TEX_W});
        vec3 c = texelFetch(uSp, st, 0).xyz; vec4 a = texelFetch(uSa, st, 0); vec2 b = texelFetch(uSb, st, 0).xy;
        vec4 cam = viewMatrix * vec4(c, 1.0);
        vec4 clip = projectionMatrix * cam;
        float lim = 1.25 * clip.w;
        if (cam.z > -1.0 || clip.x < -lim || clip.x > lim || clip.y < -lim || clip.y > lim) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
        mat3 V3 = mat3(a.x, a.y, a.z, a.y, a.w, b.x, a.z, b.x, b.y);
        mat3 Wv = mat3(viewMatrix);
        mat3 Vc = Wv * V3 * transpose(Wv);                      // the covariance in camera space
        float fx = projectionMatrix[0][0] * 0.5 * uView.x, fy = projectionMatrix[1][1] * 0.5 * uView.y, z = -cam.z;
        vec3 j0 = vec3(fx / z, 0.0, fx * cam.x / (z * z)), j1 = vec3(0.0, fy / z, fy * cam.y / (z * z));
        vec3 v0 = Vc * j0, v1 = Vc * j1;
        float s00 = dot(j0, v0) + 0.3, s01 = dot(j0, v1), s11 = dot(j1, v1) + 0.3;   // + a pixel-wide low-pass
        float mid = 0.5 * (s00 + s11), rad = length(vec2(0.5 * (s00 - s11), s01));
        float l1 = mid + rad, l2 = max(mid - rad, 0.1);
        vec2 e1 = abs(s01) > 1e-6 ? normalize(vec2(s01, l1 - s00)) : (s00 >= s11 ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
        vec2 ax1 = min(sqrt(l1), 1024.0) * e1, ax2 = min(sqrt(l2), 1024.0) * vec2(-e1.y, e1.x);
        vQ = position.xy * QUAD;
        vec2 px = vQ.x * ax1 + vQ.y * ax2;
        vec2 ndc = clip.xy / clip.w + px * 2.0 / uView;
        gl_Position = vec4(ndc, uBdZ, 1.0);
        vec4 col = texelFetch(uSc, st, 0);
        vCol = vec4(pow(col.rgb, vec3(2.2)), col.a);
        vW = c;
      }`,
    fragmentShader: BD_FRAG_COMMON + `
      varying vec4 vCol; varying vec2 vQ; varying vec3 vW;
      void main(){
        float r2 = dot(vQ, vQ);
        if (r2 > 7.84) discard;
        float al = vCol.a * exp(-0.5 * r2) * uBdFade;
        if (al < 0.004) discard;
        vec3 c = bdShade(vCol.rgb, vW, clamp(vW.y / 30.0, 0.0, 1.0));
        gl_FragColor = vec4(c, al);
        #include <colorspace_fragment>
      }`,
  });
  mat.name = name;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = false;
  mesh.raycast = () => {};   // never in a pick (clicks go through)
  const size = new THREE.Vector2();
  mesh.onBeforeRender = (r) => { const t = r.getRenderTarget(); if (t) size.set(t.width, t.height); else r.getDrawingBufferSize(size); own.uView.value.copy(size); };
  // the sort: when the camera has moved or turned enough, at most every 60 ms
  const keys = new Float32Array(n), counts = new Uint32Array(65536), cam = [0, 0, 0], fwd = [0, 0, -1], last = { p: [1e9, 0, 0], f: [0, 0, 0], t: -1e9 };
  let sorts = 0, sortMs = 0;
  const v = new THREE.Vector3();
  function sort(camera, now) {
    camera.getWorldPosition(v); cam[0] = v.x; cam[1] = v.y; cam[2] = v.z;
    camera.getWorldDirection(v); fwd[0] = v.x; fwd[1] = v.y; fwd[2] = v.z;
    const moved = Math.hypot(cam[0] - last.p[0], cam[1] - last.p[1], cam[2] - last.p[2]);
    const turned = fwd[0] * last.f[0] + fwd[1] * last.f[1] + fwd[2] * last.f[2];
    if ((moved < 0.5 && turned > 0.99996) || now - last.t < 60) return false;
    const t0 = performance.now();
    depthOrder(w.pos, n, cam, fwd, order, keys, counts);
    aIdx.needsUpdate = true;
    last.p = cam.slice(); last.f = fwd.slice(); last.t = now; sorts++; sortMs = performance.now() - t0;
    return true;
  }
  return {
    mesh, n, sort, get stats() { return { n, sorts, sortMs: +sortMs.toFixed(2) }; },
    dispose() { geo.dispose(); mat.dispose(); tP.dispose(); tA.dispose(); tB.dispose(); tC.dispose(); },
  };
}

// ---- shared shader parts (backdrop.js passes the uniforms; matte.js uses the same) ----
export const BD_VERT_COMMON = `uniform float uBdZ;\n`;
/** bdShade(albedo, worldPos, foot 0..1 up from the foot): the backdrop's light (the far hills' own sky, ground and sun),
 *  then haze by distance into the fog colour with the HD fog's sun glow, thicker at the foot. */
export const BD_FRAG_COMMON = `
  uniform vec3 uBdFog, uBdSun, uBdSky, uBdGround, uBdSunDir, uBdGlow; uniform vec4 uBdHaze, uBdGlowDir; uniform float uBdFade;
  vec3 bdFogCol(vec3 dir){
    vec3 f = uBdFog;
    if (uBdGlowDir.w > 0.5) {
      float g = uBdHaze.w, mu = dot(normalize(vec3(dir.x, 0.05, dir.z)), uBdGlowDir.xyz);
      f += uBdGlow * (0.0795775 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5));
    }
    return f;
  }
  vec3 bdShade(vec3 alb, vec3 wp, float foot){
    vec3 lit = alb * (mix(uBdGround, uBdSky, 0.7) + uBdSun * (0.45 + 0.35 * max(uBdSunDir.y, 0.0)));
    vec3 d = wp - cameraPosition; float dist = length(d);
    float hz = uBdHaze.x + (1.0 - uBdHaze.x) * (1.0 - exp(-max(dist - 180.0, 0.0) / uBdHaze.y));
    hz = 1.0 - (1.0 - hz) * (0.55 + 0.45 * smoothstep(0.0, 1.0, foot));   // thicker at the foot
    hz = min(hz, uBdHaze.z);
    return mix(lit, bdFogCol(d / max(dist, 1e-3)), hz);
  }
`;
