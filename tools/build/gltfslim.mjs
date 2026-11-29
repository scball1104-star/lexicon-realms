// glTF slimming for the site build (tools/build/build_site.mjs). No dependencies. Works on .gltf (+ its .bin) and .glb.
//
//   import { slimGltf, slimGlb } from './gltfslim.mjs'
//   const { json, bin } = slimGltf(json, binBuffer, rel)     rel: the path under assets3d/ (decides the rules below)
//   const out = slimGlb(glbBuffer, rel)                       -> Buffer
//
// What it changes, and why each is invisible to the game:
//   1. nature/ and cave/ models lose COLOR_0. Those kits keep wind data in their vertex colours and the zone builder
//      deletes that attribute on load (zone3d.js makeProtoCache: "never draw them as colour"); it was 30% of their bytes.
//   2. animals/ and monsters/ lose an animation whose name has an armature-prefixed twin ("Idle" next to
//      "AnimalArmature|Idle"): the same clip stored twice. The game asks for the prefixed name first (creatures.js,
//      mount3d.js), so the bare copy is never played.
//   3. Float vertex data and animation keyframe values are rounded to fewer mantissa bits (they stay float32, so every
//      reader sees the same types): POSITION 14 bits (under 0.25 mm on a 4 m piece), NORMAL and TANGENT 10 (about 0.06 degrees),
//      TEXCOORD 16, animation translations and scales 16, rotations 14. Keyframe times, skin weights, joints, indices and
//      inverse bind matrices are untouched. Rounded floats gzip far better (GitHub Pages gzips .bin and .glb).
//   3b. (loadtrim lane) redundant animation keys are dropped (dropRedundantKeys below): a key the keys either side of
//      it give back by interpolation, within 0.001 rad or 0.0002 of the track's range. About 40% off the UAL clips.
//   4. The buffer is rebuilt with only the views still referenced (4-byte aligned), and the JSON is written compact.
// An interleaved view (byteStride) is copied as it is, never rounded.

const COMP = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const ATTR_BITS = { POSITION: 14, NORMAL: 10, TANGENT: 10, TEXCOORD_0: 16, TEXCOORD_1: 16 };
const ANIM_BITS = { translation: 16, scale: 16, rotation: 14 };

function roundFloats(buf, off, count, bits) {
  if (bits >= 23) return;
  const drop = 23 - bits, half = 1 << (drop - 1), mask = (~((1 << drop) - 1)) >>> 0;
  for (let k = 0; k < count; k++) {
    const o = off + k * 4;
    const u = buf.readUInt32LE(o);
    if (((u >>> 23) & 0xff) === 0xff) continue;          // inf / NaN stay as they are
    const r = ((u + half) & mask) >>> 0;
    // a carry into the exponent is a correct rounding up (to the next power of two); never into the sign bit
    if ((r & 0x80000000) !== (u & 0x80000000)) continue;
    buf.writeUInt32LE(r, o);
  }
}

// ---- 2b. redundant keyframes (loadtrim lane, 2026-11-29) ----
// Exported clips are baked: a key on every frame for every bone, even a bone that does not move. A key is dropped when
// the line (slerp for rotations, the same rule three.js plays LINEAR channels with) between the keys kept either side
// of it lands within KEY_TOL of it, checked against every dropped key in the span, not just the one. The first and last
// keys always stay, so each clip keeps its duration; a bone that never moves keeps two keys. Only LINEAR float channels
// on plain (non-interleaved) views; STEP and CUBICSPLINE are left exactly as they are. Every reader in the game samples
// tracks by time (AnimationMixer, createInterpolant), never by key index, so fewer keys play the same.
// Tolerances: rotations 0.001 rad (0.057 degrees, 1 mm at the end of a 1 m limb) between quaternions; translations and
// scales 0.0002 of the track's largest value (0.2 mm on a 1 m hip height). qa/tests/loadtrim.test.mjs replays every
// clip of the shipped animal and UAL files against the originals and holds these bounds.
const KEY_TOL = { rotation: 0.001, translation: 0.0002, scale: 0.0002 };

function readF32(g, bin, ai) {
  const a = g.accessors[ai], v = g.bufferViews[a.bufferView];
  if (a.componentType !== 5126 || v.byteStride) return null;
  const n = a.count * NCOMP[a.type], off = (v.byteOffset || 0) + (a.byteOffset || 0);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = bin.readFloatLE(off + i * 4);
  return out;
}

function slerpInto(out, q, i, j, t) {
  // three.js Quaternion.slerpFlat: the short way round, nlerp when the two are almost the same
  let x0 = q[i * 4], y0 = q[i * 4 + 1], z0 = q[i * 4 + 2], w0 = q[i * 4 + 3];
  const x1 = q[j * 4], y1 = q[j * 4 + 1], z1 = q[j * 4 + 2], w1 = q[j * 4 + 3];
  let s = 1 - t;
  const cos = x0 * x1 + y0 * y1 + z0 * z1 + w0 * w1, dir = cos >= 0 ? 1 : -1, sqrSin = 1 - cos * cos;
  if (sqrSin > Number.EPSILON) { const sin = Math.sqrt(sqrSin), len = Math.atan2(sin, cos * dir); s = Math.sin(s * len) / sin; t = Math.sin(t * len) / sin; }
  const td = t * dir;
  x0 = x0 * s + x1 * td; y0 = y0 * s + y1 * td; z0 = z0 * s + z1 * td; w0 = w0 * s + w1 * td;
  const f = 1 / Math.sqrt(x0 * x0 + y0 * y0 + z0 * z0 + w0 * w0) || 1;
  out[0] = x0 * f; out[1] = y0 * f; out[2] = z0 * f; out[3] = w0 * f;
}

/** The keys to keep (indices, first and last always) for one channel. */
function keepKeys(times, vals, nc, path) {
  const n = times.length;
  if (n <= 2) return null;
  const tmp = new Float64Array(4);
  let tol = KEY_TOL[path];
  if (path !== 'rotation') { let mx = 0; for (const x of vals) mx = Math.max(mx, Math.abs(x)); tol = Math.max(1e-6, tol * mx); }
  const fits = (a, b) => {           // every key strictly between a and b is given back by a..b
    for (let k = a + 1; k < b; k++) {
      const t = (times[k] - times[a]) / Math.max(1e-9, times[b] - times[a]);
      if (path === 'rotation') {
        slerpInto(tmp, vals, a, b, t);
        const x = vals[k * 4], y = vals[k * 4 + 1], z = vals[k * 4 + 2], w = vals[k * 4 + 3];
        // against the key's own direction: exported keys are unit only to about 1e-4, and acos near 1 would read that as an angle
        const d = Math.abs(tmp[0] * x + tmp[1] * y + tmp[2] * z + tmp[3] * w) / (Math.sqrt(x * x + y * y + z * z + w * w) || 1);
        if (2 * Math.acos(Math.min(1, d)) > tol) return false;
      } else {
        for (let c = 0; c < nc; c++) {
          const v = vals[a * nc + c] + (vals[b * nc + c] - vals[a * nc + c]) * t;
          if (Math.abs(v - vals[k * nc + c]) > tol) return false;
        }
      }
    }
    return true;
  };
  const keep = [0];
  let a = 0;
  while (a < n - 1) {
    let b = a + 1;
    while (b + 1 < n && fits(a, b + 1)) b++;
    keep.push(b); a = b;
  }
  return keep.length < n ? keep : null;
}

function dropRedundantKeys(g, bin) {
  const extra = [];
  let len = bin.length, dropped = 0;
  const timeAcc = new Map();       // content key -> new accessor index (channels with the same kept times share one)
  const addView = (f32) => {
    const pad = (4 - (len % 4)) % 4;
    if (pad) { extra.push(Buffer.alloc(pad)); len += pad; }
    const b = Buffer.from(f32.buffer, f32.byteOffset, f32.byteLength);
    extra.push(Buffer.from(b)); g.bufferViews.push({ buffer: 0, byteOffset: len, byteLength: b.length }); len += b.length;
    return g.bufferViews.length - 1;
  };
  for (const an of g.animations) for (const ch of an.channels || []) {
    const s = an.samplers[ch.sampler], path = ch.target && ch.target.path;
    if (!KEY_TOL[path] || (s.interpolation && s.interpolation !== 'LINEAR')) continue;
    const times = readF32(g, bin, s.input), vals = readF32(g, bin, s.output);
    if (!times || !vals) continue;
    const nc = NCOMP[g.accessors[s.output].type];
    if (vals.length !== times.length * nc) continue;
    const keep = keepKeys(times, vals, nc, path);
    if (!keep) continue;
    dropped += times.length - keep.length;
    const nt = Float32Array.from(keep, (i) => times[i]);
    const nv = new Float32Array(keep.length * nc);
    keep.forEach((i, k) => { for (let c = 0; c < nc; c++) nv[k * nc + c] = vals[i * nc + c]; });
    const tk = Buffer.from(nt.buffer).toString('base64');
    if (!timeAcc.has(tk)) {
      g.accessors.push({ bufferView: addView(nt), componentType: 5126, count: keep.length, type: 'SCALAR', min: [nt[0]], max: [nt[nt.length - 1]] });
      timeAcc.set(tk, g.accessors.length - 1);
    }
    const oa = g.accessors[s.output];
    const na = { bufferView: addView(nv), componentType: 5126, count: keep.length, type: oa.type };
    if (oa.normalized) na.normalized = true;
    g.accessors.push(na);
    // a sampler may be shared by two channels: give this channel its own
    an.samplers.push({ input: timeAcc.get(tk), output: g.accessors.length - 1, interpolation: s.interpolation || 'LINEAR' });
    ch.sampler = an.samplers.length - 1;
  }
  if (!extra.length) return { bin, dropped };
  // samplers no channel points at any more are removed (glTF allows them, but keep the file tidy)
  for (const an of g.animations) {
    const usedS = [...new Set(an.channels.map((c) => c.sampler))].sort((x, y) => x - y), re = new Map(usedS.map((x, i) => [x, i]));
    an.samplers = usedS.map((x) => an.samplers[x]);
    for (const c of an.channels) c.sampler = re.get(c.sampler);
  }
  return { bin: Buffer.concat([bin, ...extra], len), dropped };
}

/** json: the parsed glTF; bin: Buffer of buffer 0. Returns { json, bin, stats }. */
export function slimGltf(json, bin, rel) {
  const stats = { droppedAttrs: 0, droppedAnims: 0, rounded: 0 };
  const g = json;
  // only the plain case: one buffer, no sparse accessors, no compression extensions (left exactly as they are)
  if (!isPlainGltf(g)) return { json: g, bin, stats: null };
  bin = Buffer.from(bin);          // a private copy: rounding writes into it
  const windKit = /^(nature|cave)\//.test(rel);
  // 1. wind colours
  if (windKit) for (const m of g.meshes || []) for (const p of m.primitives || []) {
    if (p.attributes && p.attributes.COLOR_0 != null) { delete p.attributes.COLOR_0; stats.droppedAttrs++; }
  }
  // 2. duplicate clips
  if (/^(animals|monsters)\//.test(rel) && g.animations) {
    const names = new Set(g.animations.map((a) => a.name));
    const keep = g.animations.filter((a) => !(a.name && !a.name.includes('|') && [...names].some((n) => n.endsWith('|' + a.name))));
    stats.droppedAnims = g.animations.length - keep.length;
    g.animations = keep;
  }
  // 2b. redundant keyframes (loadtrim lane): a key that the keys either side of it already give back by interpolation
  if (g.animations && g.animations.length) {
    const r = dropRedundantKeys(g, bin);
    bin = r.bin; stats.droppedKeys = r.dropped;
  }
  // 3. which accessors are still used, and how to round each
  const used = new Map();          // accessor index -> bits (23 = as is)
  // an accessor read in two roles keeps the gentler rule (more bits)
  const use = (i, bits = 23) => { if (i == null) return; used.set(i, Math.max(used.has(i) ? used.get(i) : 0, bits)); };
  for (const m of g.meshes || []) for (const p of m.primitives || []) {
    for (const [k, i] of Object.entries(p.attributes || {})) use(i, ATTR_BITS[k] || 23);
    use(p.indices);
    for (const t of p.targets || []) for (const i of Object.values(t)) use(i);
  }
  for (const s of g.skins || []) use(s.inverseBindMatrices);
  for (const a of g.animations || []) for (const ch of a.channels || []) {
    const s = a.samplers[ch.sampler];
    use(s.input);
    use(s.output, ANIM_BITS[ch.target && ch.target.path] || 23);
  }
  // views: referenced by kept accessors or images
  const views = new Map();         // old view index -> { rounds: [[byteOffsetInView, count, bits]] }
  for (const [ai, bits] of used) {
    const a = g.accessors[ai];
    if (a.bufferView == null) continue;
    if (!views.has(a.bufferView)) views.set(a.bufferView, { rounds: [] });
    if (a.componentType === 5126 && bits < 23) views.get(a.bufferView).rounds.push([a.byteOffset || 0, a.count * NCOMP[a.type], bits]);
  }
  for (const im of g.images || []) if (im.bufferView != null && !views.has(im.bufferView)) views.set(im.bufferView, { rounds: [] });
  // rebuild
  const order = [...views.keys()].sort((a, b) => a - b);
  const remapV = new Map(), parts = [];
  let len = 0;
  const newViews = order.map((vi, ni) => {
    const v = g.bufferViews[vi];
    const chunk = Buffer.from(bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength));
    if (!v.byteStride) for (const [o, count, bits] of views.get(vi).rounds) { roundFloats(chunk, o, count, bits); stats.rounded += count; }
    const pad = (4 - (len % 4)) % 4;
    if (pad) { parts.push(Buffer.alloc(pad)); len += pad; }
    const nv = { ...v, buffer: 0, byteOffset: len };
    parts.push(chunk); len += chunk.length;
    remapV.set(vi, ni);
    return nv;
  });
  const pad = (4 - (len % 4)) % 4;
  if (pad) { parts.push(Buffer.alloc(pad)); len += pad; }
  // accessors: keep the used ones, in order
  const accOrder = [...used.keys()].sort((a, b) => a - b), remapA = new Map(accOrder.map((a, i) => [a, i]));
  const newAcc = accOrder.map((ai) => { const a = { ...g.accessors[ai] }; if (a.bufferView != null) a.bufferView = remapV.get(a.bufferView); return a; });
  for (const m of g.meshes || []) for (const p of m.primitives || []) {
    for (const k of Object.keys(p.attributes || {})) p.attributes[k] = remapA.get(p.attributes[k]);
    if (p.indices != null) p.indices = remapA.get(p.indices);
    for (const t of p.targets || []) for (const k of Object.keys(t)) t[k] = remapA.get(t[k]);
  }
  for (const s of g.skins || []) if (s.inverseBindMatrices != null) s.inverseBindMatrices = remapA.get(s.inverseBindMatrices);
  for (const a of g.animations || []) for (const s of a.samplers || []) { s.input = remapA.get(s.input); s.output = remapA.get(s.output); }
  for (const im of g.images || []) if (im.bufferView != null) im.bufferView = remapV.get(im.bufferView);
  g.accessors = newAcc;
  g.bufferViews = newViews;
  const out = Buffer.concat(parts, len);
  g.buffers = [{ ...g.buffers[0], byteLength: out.length }];
  return { json: g, bin: out, stats };
}

export function slimGlb(buf, rel) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error(`${rel}: not a glb`);
  let o = 12, json = null, bin = null;
  while (o < buf.length) {
    const L = buf.readUInt32LE(o), T = buf.readUInt32LE(o + 4);
    const body = buf.subarray(o + 8, o + 8 + L);
    if (T === 0x4e4f534a) json = JSON.parse(body.toString('utf8'));
    else if (T === 0x004e4942) bin = body;
    o += 8 + L;
  }
  if (!json || !bin) return { buf, stats: null };
  const r = slimGltf(json, bin, rel);
  if (!r.stats) return { buf, stats: null };          // not the plain case: shipped exactly as it is
  return { buf: packGlb(r.json, r.bin), stats: r.stats };
}

/** True when slimGltf works on this glTF (one buffer, no sparse accessors, no compression extensions). */
export function isPlainGltf(g) {
  const ext = (g.extensionsUsed || []).filter((e) => /meshopt|draco|quantization/i.test(e));
  return !!(g.buffers && g.buffers.length === 1 && !ext.length && !(g.accessors || []).some((a) => a.sparse));
}

/** One .glb from a glTF's JSON and its single buffer (the buffer's uri dropped: it is the BIN chunk). External image
 *  URIs stay as they are; GLTFLoader resolves them against the .glb's folder, the same folder as the .gltf's. */
export function packGlb(json, bin) {
  const j = { ...json, buffers: [{ ...json.buffers[0], byteLength: bin.length }] };
  delete j.buffers[0].uri;
  let js = Buffer.from(JSON.stringify(j), 'utf8');
  if (js.length % 4) js = Buffer.concat([js, Buffer.alloc(4 - (js.length % 4), 0x20)]);
  const bpad = (4 - (bin.length % 4)) % 4;
  const b = bpad ? Buffer.concat([bin, Buffer.alloc(bpad)]) : bin;
  const head = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + js.length + 8 + b.length, 8);
  jh.writeUInt32LE(js.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  bh.writeUInt32LE(b.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, jh, js, bh, b]);
}
