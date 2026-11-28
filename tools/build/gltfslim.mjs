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

/** json: the parsed glTF; bin: Buffer of buffer 0. Returns { json, bin, stats }. */
export function slimGltf(json, bin, rel) {
  const stats = { droppedAttrs: 0, droppedAnims: 0, rounded: 0 };
  const g = json;
  // only the plain case: one buffer, no sparse accessors, no compression extensions (left exactly as they are)
  const ext = (g.extensionsUsed || []).filter((e) => /meshopt|draco|quantization/i.test(e));
  if (!g.buffers || g.buffers.length !== 1 || ext.length || (g.accessors || []).some((a) => a.sparse)) return { json: g, bin, stats: null };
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
  delete r.json.buffers[0].uri;
  let js = Buffer.from(JSON.stringify(r.json), 'utf8');
  if (js.length % 4) js = Buffer.concat([js, Buffer.alloc(4 - (js.length % 4), 0x20)]);
  const head = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8);
  const total = 12 + 8 + js.length + 8 + r.bin.length;
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(total, 8);
  jh.writeUInt32LE(js.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  bh.writeUInt32LE(r.bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  return { buf: Buffer.concat([head, jh, js, bh, r.bin]), stats: r.stats };
}
