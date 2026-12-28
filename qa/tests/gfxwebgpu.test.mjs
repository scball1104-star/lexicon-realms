// gfxwebgpu (2026-12-26): the WebGPU HD path behind ?gfx=hd&gpu=webgpu (src/render3d/gpu/, src/vendor/three_r188/).
//   1. flag off and plain ?gfx=hd fetch no r188 file and no gpu/ module (no static import reaches them)
//   2. index.html maps three.js to r188 only with the sub-flag, the HD flag and navigator.gpu, never after a failed start
//   3. the renderer picks the WebGPU path only when the mapped three.js has WebGPURenderer (r170 has none)
//   4. the r188 shim answers every THREE.<name> the game's code reads
//   5. the vendored files are the ones the README lists (sha512)
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/** index.html's import-map script run for one page: returns the map it wrote, or null */
function mapFor({ query = '', gpu = true, lrGfx = null, fail = null }) {
  const html = read('index.html');
  const m = html.match(/<script>\s*(\/\/ gfxwebgpu[\s\S]*?)<\/script>/);
  assert(m, 'index.html has the gfxwebgpu import-map script');
  let wrote = null;
  const ctx = {
    URLSearchParams,
    location: { search: query },
    localStorage: { getItem: (k) => (k === 'lr_gfx' ? lrGfx : null) },
    sessionStorage: { getItem: (k) => (k === 'lr_gpu_fail' ? fail : null) },
    navigator: gpu ? { gpu: {} } : {},
    document: { createElement: (t) => ({ tag: t }), currentScript: { after: (el) => { wrote = el; } } },
    JSON,
  };
  vm.runInNewContext(m[1], ctx);
  return wrote ? { type: wrote.type, map: JSON.parse(wrote.textContent) } : null;
}

export const tests = [
  {
    name: 'gfxwebgpu 1: flag off and plain ?gfx=hd reach no r188 file and no gpu/ module by a static import',
    fn() {
      const seen = new Set(), todo = ['src/main.js', 'src/render3d/renderer3d.js'];
      while (todo.length) {
        const f = todo.pop();
        if (seen.has(f)) continue;
        seen.add(f);
        const s = strip(read(f));
        for (const m of s.matchAll(/^\s*(?:import|export)\s[^'";]*?from\s*['"](\.{1,2}\/[^'"]+)['"]|^\s*import\s*['"](\.{1,2}\/[^'"]+)['"]/gm)) {
          const to = path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1] || m[2]));
          if (to.endsWith('.js')) todo.push(to);
        }
      }
      assert(seen.size > 100, `the walk found the game (${seen.size} modules)`);
      eq([...seen].filter((f) => /vendor\/three_r188\/|render3d\/gpu\//.test(f)).join(), '', 'no WebGPU-path file behind a static import');
      // the one dynamic import of the path, and only when the mapped three.js is r188
      const r = strip(read('src/render3d/renderer3d.js'));
      const dyn = [...r.matchAll(/import\(\s*['"]([^'"]*gpu[^'"]*)['"]\s*\)/g)].map((m) => m[1]);
      eq(dyn.join(), './gpu/gpu_boot.js', 'renderer3d.js imports the WebGPU path in one place');
      assert(/const GPU = THREE\.WebGPURenderer \? await import\('\.\/gpu\/gpu_boot\.js'\)/.test(r), 'gpu_boot.js is fetched only when THREE.WebGPURenderer exists');
    },
  },
  {
    name: 'gfxwebgpu 2: index.html maps three.js to r188 only with ?gfx=hd&gpu=webgpu, navigator.gpu and no failed start',
    fn() {
      eq(mapFor({ query: '' }), null, 'flag off: no map');
      eq(mapFor({ query: '?gfx=hd' }), null, 'plain ?gfx=hd: no map');
      eq(mapFor({ query: '?gpu=webgpu' }), null, 'sub-flag without the HD flag: no map');
      eq(mapFor({ query: '?gfx=hd&gpu=webgpu', gpu: false }), null, 'no WebGPU in the browser: no map (today\'s WebGL HD path)');
      eq(mapFor({ query: '?gfx=hd&gpu=webgpu', fail: 'no adapter' }), null, 'after a failed WebGPU start this tab stays on WebGL');
      const on = mapFor({ query: '?gfx=hd&gpu=webgpu' });
      assert(on && on.type === 'importmap', 'the sub-flag writes an import map');
      eq(JSON.stringify(on.map), JSON.stringify({ imports: { './src/vendor/three/three.module.min.js': './src/vendor/three_r188/three_gpu.js' } }), 'the map swaps only the game\'s three.js');
      assert(mapFor({ query: '?gpu=webgpu', lrGfx: 'hd' }), 'the HD Settings switch (localStorage lr_gfx) counts as the HD flag');
      for (const t of Object.values(on.map.imports)) assert(fs.existsSync(path.join(ROOT, t)), `${t} exists`);
      // before main.js, so the map is in place before the first module loads
      const html = read('index.html');
      assert(html.indexOf('gfxwebgpu') < html.indexOf('src="src/main.js"'), 'the map script comes before main.js');
    },
  },
  {
    name: 'gfxwebgpu 3: today\'s three.js (r170) has no WebGPURenderer, so the flag off and plain ?gfx=hd keep the WebGL renderer',
    fn() {
      eq(THREE.REVISION, '170', 'the game\'s three.js');
      eq(THREE.WebGPURenderer, undefined, 'r170: no WebGPURenderer');
      const r = strip(read('src/render3d/renderer3d.js'));
      assert(/renderer = GPU \? GPU\.renderer : new THREE\.WebGLRenderer\(/.test(r), 'the WebGL renderer when GPU is null');
      assert(/if \(gfxHD\(\) && !GPU\) import\('\.\/materials_hd\.js'\)/.test(r), 'materials_hd.js stays the WebGL path\'s');
    },
  },
  {
    name: 'gfxwebgpu 4: the r188 shim answers every THREE.<name> the game reads, and swaps in the WebGPU PMREM and cube target',
    async fn() {
      const S = await import(pathToFileURL(path.join(ROOT, 'src/vendor/three_r188/three_gpu.js')).href);
      eq(S.REVISION, '188', 'r188');
      assert(typeof S.WebGPURenderer === 'function' && S.TSL && typeof S.TSL.Fn === 'function', 'WebGPURenderer and TSL');
      assert(typeof S.RenderPipeline === 'function' && typeof S.MeshStandardNodeMaterial === 'function', 'RenderPipeline and the node materials');
      const W = await import(pathToFileURL(path.join(ROOT, 'src/vendor/three_r188/three.webgpu.js')).href);
      assert(S.PMREMGenerator === W.PMREMGenerator && S.WebGLCubeRenderTarget === W.CubeRenderTarget, 'WebGPU PMREM and cube render target');
      const names = new Set();
      const walk = (d) => {
        for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
          const f = path.posix.join(d, e.name);
          if (e.isDirectory()) { if (!/vendor/.test(f)) walk(f); } else if (f.endsWith('.js')) for (const m of strip(read(f)).matchAll(/\bTHREE\.([A-Z][A-Za-z0-9_]*)/g)) names.add(m[1]);
        }
      };
      walk('src');
      assert(names.size > 60, `found the game's THREE names (${names.size})`);
      const missing = [...names].filter((n) => !(n in S) && n in THREE).sort();
      eq(missing.join(), '', 'every THREE name the game reads (that r170 has) is in the shim');
    },
  },
  {
    name: 'gfxwebgpu 5: the vendored r188 files are the ones src/vendor/three_r188/README.md lists (sha512), with the MIT licence',
    fn() {
      const dir = 'src/vendor/three_r188';
      const rows = new Map([...read(`${dir}/README.md`).matchAll(/^\| ([^ |]+) \| ([A-Za-z0-9+/=]{88}) \|$/gm)].map((m) => [m[1], m[2]]));
      const files = [];
      const walk = (d) => { for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) { const f = path.posix.join(d, e.name); if (e.isDirectory()) walk(f); else if (e.name !== 'README.md') files.push(f.slice(dir.length + 1)); } };
      walk(dir);
      eq(files.sort().join(), [...rows.keys()].sort().join(), 'the README lists every file');
      for (const f of files) eq(crypto.createHash('sha512').update(fs.readFileSync(path.join(ROOT, dir, f))).digest('base64'), rows.get(f), `${f} sha512`);
      assert(/MIT License/.test(read(`${dir}/LICENSE`)), 'LICENSE kept');
      assert(/0\.188\.0/.test(read(`${dir}/README.md`)), 'version recorded');
    },
  },
];
