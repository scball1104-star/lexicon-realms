// The site build: writes the folder GitHub Pages serves (.github/workflows/pages.yml). No dependencies, no network.
//
//   node tools/build/build_site.mjs [--out _site] [--sha <git sha>] [--no-check] [--no-meshopt]
//
// The repo root stays the dev site (python tools/dev/serve.py serves the plain files, nothing to build). This writes a
// copy with the same paths, so every relative URL, dynamic import and Worker works the same, and makes it lighter:
//   .js      comments, indentation and blank lines removed (tools/build/jsstrip.mjs; *.min.js copied as is), then every
//            file is parsed again as a module and the build fails on any error (--no-check skips that, not for CI)
//   .gltf    slimmed with its .bin (tools/build/gltfslim.mjs: wind colours off the nature kit, rounded floats, fewer
//            animation keys, compact), and also packed with it as one .glb of the same name that the loader asks for
//            (GLB_PACKED in src/render3d/loader.js): one request per model, not two
//   .glb     slimmed the same way, plus the duplicate animal clips
//   meshopt  every .glb the loader asks for is then packed with the vendored gltfpack (EXT_meshopt_compression; see
//            MESHOPT_FLAGS below; --no-meshopt skips it)
//   textures WebP copies from assets3d/_build/tex_webp/ (tools/build/make_webp.py) next to the originals, and the glTF
//            files and the loader's TEX_SWAP point at them (a stale copy is skipped and named; two byte-identical copies
//            ship as one file)
//   .json, .webmanifest   written compact
//   anything else copied byte for byte
// Shipped: index.html, manifest.webmanifest, src/, assets/, assets3d/ (not assets3d/_build). With --sha it also writes
// version.json ({"v": sha}, read by src/main.js) and .nojekyll.
// Prints SITE_BUILD_DONE: out=<dir> files=<n> js=<n> models=<n> glb=<n> meshopt=<n> meshoptFail=<n> webp=<n> webpStale=<n> rawMB=<before>-><after> gzipMB=<before>-><after> sec=<s>
// (machine-read sentinel; the gzip numbers are level-6 estimates over the files Pages gzips).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { stripJs } from './jsstrip.mjs';
import { slimGltf, slimGlb, isPlainGltf, packGlb } from './gltfslim.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '..', '..');
const SHIP = ['index.html', 'manifest.webmanifest', 'src', 'assets', 'assets3d'];
const SKIP = (rel) => /^assets3d\/_build(\/|$)/.test(rel) || /(^|\/)__pycache__(\/|$)/.test(rel) || /(^|\/)\.DS_Store$/.test(rel);
const GZ_EXT = new Set(['.js', '.mjs', '.json', '.html', '.css', '.svg', '.txt', '.webmanifest', '.gltf', '.obj', '.xml', '.bin', '.glb']);

function parseArgs(argv) {
  const o = { out: '_site', sha: null, check: true, meshopt: true };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out') o.out = argv[++i];
    else if (argv[i] === '--sha') o.sha = argv[++i];
    else if (argv[i] === '--no-check') o.check = false;
    else if (argv[i] === '--no-meshopt') o.meshopt = false;
    else throw new Error(`unknown option ${argv[i]}`);
  }
  return o;
}

const walk = (abs, rel = '') => {
  const st = fs.statSync(abs);
  if (!st.isDirectory()) return [rel];
  return fs.readdirSync(abs).sort().flatMap((n) => walk(path.join(abs, n), rel ? `${rel}/${n}` : n));
};
const gz = (rel, buf) => (GZ_EXT.has(path.extname(rel).toLowerCase()) ? zlib.gzipSync(buf, { level: 6 }).length : buf.length);

// meshopt lane (2026-12-09): every .glb the loader asks for is packed with gltfpack 1.3.0 (vendored, MIT, pinned:
// tools/vendor/gltfpack, run with this same node, no install, no network) into EXT_meshopt_compression, and the loader
// decodes it (setMeshoptDecoder, the three r170 meshopt_decoder). The .gltf + .bin pair still ships slimmed, as before.
// The flags keep everything our own readers look at the way it was:
//   -cc            meshopt compression (gzip-friendly mode)
//   -kn -km -ke    named nodes (and the meshes on them), named materials, extras: kept, never merged
//   -vpf -vtf -vnf positions, UVs and normals stay float attributes: no dequantization nodes, no KHR_texture_transform on
//                  shared materials, and geometry from a file still merges with code-built geometry (same array types)
//   -vp 14 -vt 14 -vn 10   bits kept (gltfslim's own rounding: 14, 16, 10); -ar 14 rotations as gltfslim
//   -ac -af 0      every animation track and key time kept (no 30 Hz resample, no dropped rest-pose tracks)
//   -tr            image URIs left as they are (never copied or embedded)
// Then two things gltfpack drops are put back from the input: mesh names (three names primitives after them) and image
// mimeTypes. A file whose output is missing, malformed, or has lost a named node or an animation ships unpacked, and is
// named in the log. gltfpack's exit code is not trusted (it exits 127 or 0xC0000409 after writing complete output on
// this PC); the output file is checked instead. --no-meshopt skips the step (the site is then as it was before).
export const MESHOPT_FLAGS = ['-cc', '-kn', '-km', '-ke', '-kv', '-vpf', '-vtf', '-vnf', '-vp', '14', '-vt', '14', '-vn', '10', '-vc', '16', '-ar', '14', '-ac', '-af', '0', '-tr'];

/** { json, bin } of a .glb (bin: the BIN chunk or null), or null if it is not a well-formed one. */
export function readGlb(buf) {
  if (!buf || buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67 || buf.readUInt32LE(8) !== buf.length) return null;
  let o = 12, json = null, bin = null;
  while (o + 8 <= buf.length) {
    const L = buf.readUInt32LE(o), T = buf.readUInt32LE(o + 4);
    if (o + 8 + L > buf.length) return null;
    const body = buf.subarray(o + 8, o + 8 + L);
    if (T === 0x4e4f534a) { try { json = JSON.parse(body.toString('utf8')); } catch { return null; } } else if (T === 0x004e4942) bin = body;
    o += 8 + L;
  }
  return json ? { json, bin } : null;
}

/** A .glb from JSON and its BIN chunk, every buffer entry kept (gltfpack's fallback buffer has no bytes of its own). */
function writeGlb(json, bin) {
  let js = Buffer.from(JSON.stringify(json), 'utf8');
  if (js.length % 4) js = Buffer.concat([js, Buffer.alloc(4 - (js.length % 4), 0x20)]);
  const parts = [null, null, js];
  const jh = Buffer.alloc(8); jh.writeUInt32LE(js.length, 0); jh.writeUInt32LE(0x4e4f534a, 4); parts[1] = jh;
  if (bin) {
    const bpad = (4 - (bin.length % 4)) % 4, b = bpad ? Buffer.concat([bin, Buffer.alloc(bpad)]) : bin;
    const bh = Buffer.alloc(8); bh.writeUInt32LE(b.length, 0); bh.writeUInt32LE(0x004e4942, 4);
    parts.push(bh, b);
  }
  const head = Buffer.alloc(12); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4);
  parts[0] = head;
  const out = Buffer.concat(parts);
  out.writeUInt32LE(out.length, 8);
  return out;
}

const namedNodes = (j) => (j.nodes || []).map((n) => n.name).filter(Boolean);

/** Check gltfpack's output for one .glb against its input and put back what gltfpack drops. Returns { buf } or
 *  { buf: null, why }. */
export function finishPacked(glb, outBuf) {
  const src = readGlb(glb), out = readGlb(outBuf);
  if (!src) return { buf: null, why: 'input is not a well-formed glb' };
  if (!out || !out.bin) return { buf: null, why: outBuf ? 'gltfpack output is not a well-formed glb' : 'gltfpack wrote no output' };
  const j = out.json, s = src.json;
  if (!(j.extensionsUsed || []).includes('EXT_meshopt_compression')) return { buf: null, why: 'output not meshopt-compressed' };
  // what our readers look up: every named node, every animation (same names, same order), every image
  const have = new Set(namedNodes(j));
  const lost = namedNodes(s).filter((n) => !have.has(n));
  if (lost.length) return { buf: null, why: `named nodes lost: ${lost.slice(0, 5).join(', ')}` };
  if ((s.animations || []).map((a) => a.name).join('\n') !== (j.animations || []).map((a) => a.name).join('\n')) return { buf: null, why: 'animations changed' };
  // a clip keeps its length (gltfpack folds a clip whose tracks all hold still into one key: duration 0)
  const span = (g, a) => Math.max(0, ...a.samplers.map((sp) => { const ac = g.accessors[sp.input]; return ac && ac.max ? ac.max[0] : 0; }));
  for (let i = 0; i < (s.animations || []).length; i++) if (Math.abs(span(s, s.animations[i]) - span(j, j.animations[i])) > 1e-4) return { buf: null, why: `clip ${s.animations[i].name} changes length` };
  // the object tree three builds: a named node keeps as many primitives (meshes) as it had (gltfpack merges two
  // primitives of one material into one)
  const prims = (g, n) => (n.mesh != null && g.meshes[n.mesh] ? g.meshes[n.mesh].primitives.length : 0);
  const outNode = new Map((j.nodes || []).filter((n) => n.name).map((n) => [n.name, n]));
  for (const n of s.nodes || []) if (n.name && prims(s, n) !== prims(j, outNode.get(n.name))) return { buf: null, why: `node ${n.name}: primitives ${prims(s, n)} -> ${prims(j, outNode.get(n.name))}` };
  // materials, textures, samplers and images exactly as the input had them: gltfpack rewrites materials (it dropped
  // alphaMode MASK and alphaCutoff on the foliage, as it cannot read the -tr images to see their alpha). Each output
  // material is matched to the input one of the same name (-km keeps them) and replaced by it whole; the input's
  // textures, samplers and images (external URIs, the WebP swap included) come with it. Only meshes point at materials,
  // and only materials at textures, so nothing else moves.
  if ((j.extensionsUsed || []).includes('KHR_texture_transform') && !(s.extensionsUsed || []).includes('KHR_texture_transform')) return { buf: null, why: 'texture transform added' };
  if ((s.images || []).some((im) => im.bufferView != null)) return { buf: null, why: 'embedded images' };
  const srcMat = new Map();
  // (only the materials a primitive uses: the Stag also carries an unused second "Material.001")
  const usedMat = new Set((s.meshes || []).flatMap((m) => m.primitives.map((p) => p.material)).filter((i) => i != null));
  for (const i of usedMat) { const m = s.materials[i]; srcMat.set(m.name, srcMat.has(m.name) && srcMat.get(m.name) !== m ? null : m); }
  for (let i = 0; i < (j.materials || []).length; i++) {
    const o = srcMat.get(j.materials[i].name);
    if (!o) return { buf: null, why: `material ${j.materials[i].name} not matched to the input` };
    j.materials[i] = JSON.parse(JSON.stringify(o));
  }
  for (const k of ['textures', 'samplers', 'images']) { if (s[k]) j[k] = JSON.parse(JSON.stringify(s[k])); else delete j[k]; }
  const geomExt = /meshopt|quantization|texture_transform/i;
  j.extensionsUsed = [...new Set([...(j.extensionsUsed || []), ...(s.extensionsUsed || []).filter((e) => !geomExt.test(e))])];
  const req = [...new Set([...(j.extensionsRequired || []), ...(s.extensionsRequired || []).filter((e) => !geomExt.test(e))])];
  if (req.length) j.extensionsRequired = req;
  // mesh names: from the input mesh on the same named node (three names the meshes of a primitive after them)
  const srcNode = new Map((s.nodes || []).filter((n) => n.name).map((n) => [n.name, n]));
  for (const n of j.nodes || []) {
    if (n.mesh == null || !n.name || !srcNode.has(n.name)) continue;
    const sm = srcNode.get(n.name).mesh, m = j.meshes[n.mesh];
    if (sm != null && s.meshes[sm] && s.meshes[sm].name && !m.name) m.name = s.meshes[sm].name;
  }
  return { buf: writeGlb(j, out.bin) };
}

/** Pack many .glb files with gltfpack in ONE child process (the wasm compiles once; a child per file was 12 s of node
 *  start-ups): jobs [{ rel, glb }] -> [{ buf } | { buf: null, why }] in the same order. The child is this file run with
 *  --gltfpack-batch; it is bounded by `timeout` and its exit code is not read (see above): each output file is. */
export function meshoptBatch(jobs, { timeout = 10 * 60000 } = {}) {
  if (!jobs.length) return [];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lr_meshopt_'));
  try {
    const list = jobs.map((jb, i) => {
      const inF = path.join(tmp, `${i}.in.glb`), outF = path.join(tmp, `${i}.out.glb`);
      fs.writeFileSync(inF, jb.glb);
      return { inF, outF };
    });
    fs.writeFileSync(path.join(tmp, 'jobs.json'), JSON.stringify(list));
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--gltfpack-batch', path.join(tmp, 'jobs.json')], { encoding: 'utf8', timeout, windowsHide: true, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 * 1024 });
    const errs = {};
    for (const m of (r.stdout || '').matchAll(/^GLTFPACK_FAIL (\d+) (.*)$/gm)) errs[m[1]] = m[2];
    return jobs.map((jb, i) => {
      const outF = list[i].outF;
      const res = finishPacked(jb.glb, fs.existsSync(outF) ? fs.readFileSync(outF) : null);
      if (!res.buf && errs[i]) res.why += ` (${errs[i].slice(0, 200)})`;
      if (!res.buf && r.error) res.why += ` (${r.error.code || r.error.message})`;
      return res;
    });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** The child side of meshoptBatch: pack each job with the vendored library, in this process. */
async function runGltfpackBatch(listFile) {
  const { pack } = await import(new URL('../vendor/gltfpack/library.js', import.meta.url).href);
  const iface = { read: (p) => fs.readFileSync(p), write: (p, d) => fs.writeFileSync(p, d) };
  const list = JSON.parse(fs.readFileSync(listFile, 'utf8'));
  for (let i = 0; i < list.length; i++) {
    try { await pack(['-i', list[i].inF, '-o', list[i].outF, ...MESHOPT_FLAGS], iface); } catch (e) { console.log(`GLTFPACK_FAIL ${i} ${String(e && e.message || e).replace(/\s+/g, ' ')}`); }
  }
  console.log(`GLTFPACK_BATCH_DONE: ${list.length}`);
}

export function buildSite({ out = '_site', sha = null, check = true, meshopt = true, log = console.log } = {}) {
  const t0 = Date.now();
  const OUT = path.resolve(ROOT, out);
  // it deletes OUT first: never the repo, a folder holding it, a shipped folder or .git
  const inside = (a, b) => a === b || a.startsWith(b + path.sep);
  if (inside(ROOT, OUT) || [...SHIP, '.git', 'tools', 'qa/tests'].some((s) => inside(OUT, path.join(ROOT, s)))) throw new Error(`refusing to build into ${OUT}`);
  fs.rmSync(OUT, { recursive: true, force: true });
  const files = SHIP.flatMap((s) => (fs.existsSync(path.join(ROOT, s)) ? walk(path.join(ROOT, s), s) : [])).filter((r) => !SKIP(r));
  const write = (rel, buf) => { const f = path.join(OUT, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, buf); };
  const tot = { raw0: 0, raw1: 0, gz0: 0, gz1: 0 };
  const count = (rel, a, b) => { tot.raw0 += a.length; tot.raw1 += b.length; tot.gz0 += gz(rel, a); tot.gz1 += gz(rel, b); };
  // a .bin is written by its .gltf; a .bin two .gltf files share (none today) is copied as it is and both stay as they are
  const binOwner = new Map();
  const gltfJson = new Map();
  for (const rel of files.filter((r) => r.endsWith('.gltf'))) {
    const j = JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
    gltfJson.set(rel, j);
    for (const b of j.buffers || []) if (b.uri && !/^data:/.test(b.uri)) {
      const br = path.posix.normalize(path.posix.join(path.posix.dirname(rel), decodeURIComponent(b.uri)));
      binOwner.set(br, binOwner.has(br) ? null : rel);
    }
  }
  // One request per model, not two (loadtrim lane, 2026-11-29): a .gltf with its own .bin also ships packed as a .glb
  // of the same name (the slimmed JSON and buffer, image URIs unchanged), and the loader's GLB_PACKED list asks for that.
  // The .gltf and .bin still ship, so anything that names them directly works as before.
  const glbPacked = [];             // paths under assets3d/, e.g. 'nature/Pine_1.gltf'
  const fileSet = new Set(files);
  const ownBin = (rel, j) => {
    const b0 = j.buffers && j.buffers.length === 1 && j.buffers[0].uri && !/^data:/.test(j.buffers[0].uri) ? j.buffers[0] : null;
    const binRel = b0 ? path.posix.normalize(path.posix.join(path.posix.dirname(rel), decodeURIComponent(b0.uri))) : null;
    return binRel && binOwner.get(binRel) === rel && fs.existsSync(path.join(ROOT, binRel)) ? binRel : null;
  };
  for (const [rel, j] of gltfJson) {
    if (rel.startsWith('assets3d/') && ownBin(rel, j) && isPlainGltf(j) && !fileSet.has(rel.replace(/\.gltf$/, '.glb'))) glbPacked.push(rel.slice('assets3d/'.length));
  }
  const glbSet = new Set(glbPacked);
  // WebP copies of the textures (tools/build/make_webp.py, checked in under assets3d/_build/tex_webp/): one ships only
  // while its source hash still matches the texture; the originals ship too (anything not pointed at them still works)
  const swap = {};                  // 'tex/X.jpg' -> 'tex/X.webp' (paths under assets3d/)
  const stale = [];
  const WEBP = path.join(ROOT, 'assets3d', '_build', 'tex_webp');
  const widx = fs.existsSync(path.join(WEBP, 'index.json')) ? JSON.parse(fs.readFileSync(path.join(WEBP, 'index.json'), 'utf8')) : {};
  // two textures with the same bytes (T_Hair_1_Normal and T_Hair_1_Normal_png, two bark normals) ship as ONE WebP and
  // both point at it: one download, and the browser cache serves the second (loadtrim lane, 2026-11-29)
  const byHash = new Map();         // webp sha1 -> 'tex/<first>.webp'
  for (const [name, e] of Object.entries(widx)) {
    const srcF = path.join(ROOT, 'assets3d', 'tex', name);
    if (!e.webp || !fs.existsSync(srcF)) continue;
    if (crypto.createHash('sha1').update(fs.readFileSync(srcF)).digest('hex') !== e.src) { stale.push(name); continue; }
    const w = fs.readFileSync(path.join(WEBP, e.webp));
    const h = crypto.createHash('sha1').update(w).digest('hex');
    if (byHash.has(h)) { swap[`tex/${name}`] = byHash.get(h); continue; }
    byHash.set(h, `tex/${e.webp}`);
    write(`assets3d/tex/${e.webp}`, w); count(`assets3d/tex/${e.webp}`, Buffer.alloc(0), w);
    swap[`tex/${name}`] = `tex/${e.webp}`;
  }
  if (stale.length) log(`[site] ${stale.length} WebP copies are stale (run python tools/build/make_webp.py): ${stale.join(', ')}`);
  const swapImages = (j, rel) => {
    for (const im of j.images || []) {
      if (!im.uri || /^data:/.test(im.uri)) continue;
      const abs = path.posix.normalize(path.posix.join(path.posix.dirname(rel), decodeURIComponent(im.uri)));
      const k = abs.replace(/^assets3d\//, '');
      if (!swap[k]) continue;
      im.uri = im.uri.slice(0, im.uri.lastIndexOf('/') + 1) + path.posix.basename(swap[k]);
      im.mimeType = 'image/webp';
    }
    return j;
  };
  let nJs = 0, nModel = 0, nGlb = 0, nPack = 0;
  const packFail = [];
  // each .glb the loader asks for: written after the loop, packed in one batch (or as it was, named in the log, if
  // gltfpack did not give a good file)
  const packJobs = [];              // { rel, src (for the totals), glb }
  const pack = (rel, src, glb) => { if (meshopt) packJobs.push({ rel, src, glb }); else { write(rel, glb); count(rel, src, glb); } };
  const jsOut = [];
  for (const rel of files) {
    const src = fs.readFileSync(path.join(ROOT, ...rel.split('/')));
    const ext = path.extname(rel).toLowerCase();
    let outBuf = src;
    if (ext === '.js' && !rel.endsWith('.min.js')) {
      let code = stripJs(src.toString('utf8')).code;
      if (rel === 'src/render3d/loader.js') {
        const marker = 'const TEX_SWAP = {};';
        if (code.split(marker).length !== 2) throw new Error(`${rel}: the TEX_SWAP marker is missing or doubled`);
        code = code.replace(marker, `const TEX_SWAP = ${JSON.stringify(swap)};`);
        const gmark = 'const GLB_PACKED = [];';
        if (code.split(gmark).length !== 2) throw new Error(`${rel}: the GLB_PACKED marker is missing or doubled`);
        code = code.replace(gmark, `const GLB_PACKED = ${JSON.stringify(glbPacked)};`);
      }
      outBuf = Buffer.from(code, 'utf8');
      jsOut.push(rel); nJs++;
    } else if (ext === '.gltf') {
      const j = JSON.parse(src.toString('utf8'));
      const binRel = ownBin(rel, j);
      if (binRel) {
        const bin0 = fs.readFileSync(path.join(ROOT, binRel));
        const r = slimGltf(j, bin0, rel.replace(/^assets3d\//, ''));
        if (r.stats) {
          write(binRel, r.bin); count(binRel, bin0, r.bin); nModel++;
          outBuf = Buffer.from(JSON.stringify(swapImages(r.json, rel)), 'utf8');
          if (glbSet.has(rel.slice('assets3d/'.length))) {
            const glbRel = rel.replace(/\.gltf$/, '.glb');
            pack(glbRel, Buffer.alloc(0), packGlb(r.json, r.bin)); nGlb++;
          }
        } else if (glbSet.has(rel.slice('assets3d/'.length))) {
          throw new Error(`${rel}: listed in GLB_PACKED but not slimmed, its .glb would be missing`);
        } else outBuf = Buffer.from(JSON.stringify(swapImages(j, rel)), 'utf8');
      } else outBuf = Buffer.from(JSON.stringify(swapImages(j, rel)), 'utf8');
    } else if (ext === '.bin' && binOwner.get(rel)) {
      continue;                     // written (or copied) with its .gltf
    } else if (ext === '.glb') {
      const r = slimGlb(src, rel.replace(/^assets3d\//, ''));
      if (r.stats) nModel++;
      pack(rel, src, r.buf);
      continue;
    } else if (ext === '.json' || ext === '.webmanifest') {
      try { outBuf = Buffer.from(JSON.stringify(JSON.parse(src.toString('utf8'))), 'utf8'); } catch { outBuf = src; }
    }
    write(rel, outBuf); count(rel, src, outBuf);
  }
  const packed = meshoptBatch(packJobs);
  packJobs.forEach((jb, i) => {
    const r = packed[i];
    if (r.buf) nPack++; else packFail.push(`${jb.rel} (${r.why})`);
    write(jb.rel, r.buf || jb.glb); count(jb.rel, jb.src, r.buf || jb.glb);
  });
  if (packFail.length) log(`[site] ${packFail.length} models shipped without meshopt: ${packFail.join('; ')}`);
  // a .bin whose .gltf did not slim it (shared, or the gltf left as is) still has to ship
  for (const [binRel] of binOwner) if (!fs.existsSync(path.join(OUT, ...binRel.split('/'))) && fs.existsSync(path.join(ROOT, binRel))) {
    const b = fs.readFileSync(path.join(ROOT, binRel)); write(binRel, b); count(binRel, b, b);
  }
  if (sha) write('version.json', Buffer.from(JSON.stringify({ v: sha })));
  write('.nojekyll', Buffer.alloc(0));
  if (check) {
    // parse every stripped module again (a child with --experimental-vm-modules: vm.SourceTextModule parses without running)
    const list = path.join(OUT, '.jscheck.json');
    fs.writeFileSync(list, JSON.stringify(jsOut.map((r) => path.join(OUT, ...r.split('/')))));
    const r = spawnSync(process.execPath, ['--experimental-vm-modules', '--no-warnings', path.join(here, 'check_js.mjs'), list], { encoding: 'utf8', timeout: 5 * 60000, windowsHide: true });
    fs.rmSync(list, { force: true });
    const m = (r.stdout || '').match(/JS_CHECK: files=(\d+) bad=(\d+)/);
    if (!m || +m[2] !== 0) throw new Error(`stripped JS failed to parse:\n${(r.stdout || '') + (r.stderr || '')}`.slice(0, 4000));
    log(`[site] parse check: ${m[1]} modules parse`);
  }
  const mb = (b) => (b / 1e6).toFixed(2);
  const sec = ((Date.now() - t0) / 1000).toFixed(1);
  const line = `SITE_BUILD_DONE: out=${path.relative(ROOT, OUT).replace(/\\/g, '/') || OUT} files=${files.length} js=${nJs} models=${nModel} glb=${nGlb} meshopt=${meshopt ? nPack : 'off'} meshoptFail=${packFail.length} webp=${Object.keys(swap).length} webpStale=${stale.length} rawMB=${mb(tot.raw0)}->${mb(tot.raw1)} gzipMB=${mb(tot.gz0)}->${mb(tot.gz1)} sec=${sec}`;
  log(line);
  return { out: OUT, line, files: files.length, js: nJs, models: nModel, meshopt: nPack, meshoptFail: packFail, ...tot };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv[2] === '--gltfpack-batch') {
  await runGltfpackBatch(process.argv[3]);
  process.exit(0);
} else if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { buildSite(parseArgs(process.argv.slice(2))); } catch (e) { console.error(`SITE_BUILD_FAILED: ${e.message}`); process.exit(1); }
}
