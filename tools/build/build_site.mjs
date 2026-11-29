// The site build: writes the folder GitHub Pages serves (.github/workflows/pages.yml). No dependencies, no network.
//
//   node tools/build/build_site.mjs [--out _site] [--sha <git sha>] [--no-check]
//
// The repo root stays the dev site (python tools/dev/serve.py serves the plain files, nothing to build). This writes a
// copy with the same paths, so every relative URL, dynamic import and Worker works the same, and makes it lighter:
//   .js      comments, indentation and blank lines removed (tools/build/jsstrip.mjs; *.min.js copied as is), then every
//            file is parsed again as a module and the build fails on any error (--no-check skips that, not for CI)
//   .gltf    slimmed with its .bin (tools/build/gltfslim.mjs: wind colours off the nature kit, rounded floats, fewer
//            animation keys, compact), and also packed with it as one .glb of the same name that the loader asks for
//            (GLB_PACKED in src/render3d/loader.js): one request per model, not two
//   .glb     slimmed the same way, plus the duplicate animal clips
//   textures WebP copies from assets3d/_build/tex_webp/ (tools/build/make_webp.py) next to the originals, and the glTF
//            files and the loader's TEX_SWAP point at them (a stale copy is skipped and named; two byte-identical copies
//            ship as one file)
//   .json, .webmanifest   written compact
//   anything else copied byte for byte
// Shipped: index.html, manifest.webmanifest, src/, assets/, assets3d/ (not assets3d/_build). With --sha it also writes
// version.json ({"v": sha}, read by src/main.js) and .nojekyll.
// Prints SITE_BUILD_DONE: out=<dir> files=<n> js=<n> models=<n> glb=<n> webp=<n> webpStale=<n> rawMB=<before>-><after> gzipMB=<before>-><after> sec=<s>
// (machine-read sentinel; the gzip numbers are level-6 estimates over the files Pages gzips).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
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
  const o = { out: '_site', sha: null, check: true };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out') o.out = argv[++i];
    else if (argv[i] === '--sha') o.sha = argv[++i];
    else if (argv[i] === '--no-check') o.check = false;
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

export function buildSite({ out = '_site', sha = null, check = true, log = console.log } = {}) {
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
  let nJs = 0, nModel = 0, nGlb = 0;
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
            const glbRel = rel.replace(/\.gltf$/, '.glb'), glb = packGlb(r.json, r.bin);
            write(glbRel, glb); count(glbRel, Buffer.alloc(0), glb); nGlb++;
          }
        } else if (glbSet.has(rel.slice('assets3d/'.length))) {
          throw new Error(`${rel}: listed in GLB_PACKED but not slimmed, its .glb would be missing`);
        } else outBuf = Buffer.from(JSON.stringify(swapImages(j, rel)), 'utf8');
      } else outBuf = Buffer.from(JSON.stringify(swapImages(j, rel)), 'utf8');
    } else if (ext === '.bin' && binOwner.get(rel)) {
      continue;                     // written (or copied) with its .gltf
    } else if (ext === '.glb') {
      const r = slimGlb(src, rel.replace(/^assets3d\//, ''));
      outBuf = r.buf; if (r.stats) nModel++;
    } else if (ext === '.json' || ext === '.webmanifest') {
      try { outBuf = Buffer.from(JSON.stringify(JSON.parse(src.toString('utf8'))), 'utf8'); } catch { outBuf = src; }
    }
    write(rel, outBuf); count(rel, src, outBuf);
  }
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
  const line = `SITE_BUILD_DONE: out=${path.relative(ROOT, OUT).replace(/\\/g, '/') || OUT} files=${files.length} js=${nJs} models=${nModel} glb=${nGlb} webp=${Object.keys(swap).length} webpStale=${stale.length} rawMB=${mb(tot.raw0)}->${mb(tot.raw1)} gzipMB=${mb(tot.gz0)}->${mb(tot.gz1)} sec=${sec}`;
  log(line);
  return { out: OUT, line, files: files.length, js: nJs, models: nModel, ...tot };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { buildSite(parseArgs(process.argv.slice(2))); } catch (e) { console.error(`SITE_BUILD_FAILED: ${e.message}`); process.exit(1); }
}
