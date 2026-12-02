// lazy3d lane (2026-11-29): the zone dressing modules load only when their zone is built, and a texture asked for by
// name is fetched once even when a glTF points at the same file.
//   - nothing in src imports mill3d.js or terrace3d.js up front (terrace3d.js's own import of mill3d.js aside); zone3d.js
//     asks for them with import(), and the renderer's per-frame ticks come through zone3d.js
//   - exactly the zones that draw mill or stage 2 props ask for them (the Millrace, the Weir Works, Keepers' Terrace,
//     the Sealed Stacks, and their copies); the start zones and the one world ask for neither
//   - a load gives the modules, once (the same module object every time), and the ticks pass on to them
//   - the site build's JS strip keeps both import() paths
//   - the loader's tex() and a glTF image read of the same URL make one request (shared THREE.Cache entry)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { buildContent } from '../../src/data/maps/index.js';
import { stripJs } from '../../tools/build/jsstrip.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

/** A do-nothing canvas for the code-built textures (textures.js paints on a 2D canvas at import time). */
function stubDocument() {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'document'), prev = globalThis.document;   // another test file may have left its own
  const fn = () => ctx;
  const ctx = new Proxy(fn, {
    get: (t, k) => (k === 'data' ? new Uint8ClampedArray(4 * 512 * 512) : k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : ctx),
    set: () => true,
    apply: () => ctx,
  });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => ctx, toDataURL: () => '' }) };
  return () => { if (had) globalThis.document = prev; else delete globalThis.document; };   // other test files run in this process after this one
}
/** Runs fn(zone3d module) with the stand-in document in place, and takes it away after. */
async function withZone3d(fn) {
  const undo = stubDocument();
  try { return await fn(await import('../../src/render3d/zone3d.js')); } finally { undo(); }
}

let CONTENT = null;
const contentOnce = () => CONTENT || (CONTENT = buildContent());
const srcFiles = () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'vendor' ? [] : walk(path.join(d, e.name))) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []));
  return walk(path.join(ROOT, 'src'));
};

export const tests = [
  {
    name: 'lazy3d: mill3d.js and terrace3d.js are not imported up front; zone3d.js asks for them with import()',
    fn: () => {
      for (const f of srcFiles()) {
        const rel = path.relative(ROOT, f).replace(/\\/g, '/');
        const s = fs.readFileSync(f, 'utf8');
        const stat = s.match(/^\s*import\s[^;]*?from\s+['"][^'"]*\/(mill3d|terrace3d|lampfall3d)\.js['"]/gm) || [];   // cap 45: + lampfall3d.js
        const ok = rel === 'src/render3d/terrace3d.js' ? stat.every((l) => /mill3d/.test(l)) : !stat.length;
        assert(ok, `${rel} imports a dressing module up front: ${stat.join(' | ')}`);
      }
      const z = read('src/render3d/zone3d.js');
      assert(/import\('\.\/mill3d\.js'\)/.test(z) && /import\('\.\/terrace3d\.js'\)/.test(z), 'zone3d.js loads both with import()');
      assert(/import\('\.\/lampfall3d\.js'\)/.test(z), 'cap 45: zone3d.js loads lampfall3d.js with import() too');
      const r = read('src/render3d/renderer3d.js');
      assert(/import \{ tickMill3d, tickTerrace3d \} from '\.\/zone3d\.js';/.test(r), 'the renderer ticks through zone3d.js');
    },
  },
  {
    name: 'lazy3d: only the mill and stage 2 zones ask for the dressing modules',
    fn: () => withZone3d(async (z) => {
      const content = contentOnce();
      const mill = [], terrace = [];
      for (const zone of Object.values(content.zones)) {
        const n = z.zoneDressNeeds(zone);
        const s2 = (zone.decor || []).some((d) => /^(kt|ss)_/.test(d.t));
        const mp = (zone.millProps || []).length > 0;
        eq(n.terrace, !!(s2 || zone.wet3d || (zone.rootGates || []).length), `${zone.id} terrace need`);
        if (mp) assert(n.mill, `${zone.id} has mill props`);
        if (n.mill) mill.push(zone.id);
        if (n.terrace) terrace.push(zone.id);
      }
      for (const id of ['millrace', 'weir_works']) assert(mill.includes(id), `${id} asks for mill3d.js`);
      for (const id of ['keepers_terrace', 'sealed_stacks']) assert(terrace.includes(id), `${id} asks for terrace3d.js`);
      assert(content.zones.world, 'the one world exists');
      const w = z.zoneDressNeeds(content.zones.world);
      assert(!w.mill && !w.terrace && !w.lampfall && !w.margin, 'the one world (the title and the start) asks for none of them');
      assert(z.zoneDressNeeds(content.zones.far_margin).margin, 'cap 50: the Far Margin asks for margin3d.js');
      assert(!z.zoneDressNeeds(content.zones.lampfall).margin, 'cap 50: Lampfall does not');
      for (const id of ['lampfall', 'lampblack_mine']) assert(z.zoneDressNeeds(content.zones[id]).lampfall, `cap 45: ${id} asks for lampfall3d.js`);
      assert(mill.length <= 4 && terrace.length <= 6, `few zones ask: mill ${mill}, terrace ${terrace}`);
    }),
  },
  {
    name: 'lazy3d: a load gives each module once and the ticks pass on to it',
    fn: () => withZone3d(async (z) => {
      const content = contentOnce();
      const g0 = new THREE.Group();
      z.tickTerrace3d(g0, 0, 0); z.tickMill3d(g0, 0, false);   // before any load: nothing to do, no throw
      const none = await z.loadZoneDress(content.zones.world);
      assert(none.mill === null && none.terrace === null, 'the world gets no modules');
      const a = await z.loadZoneDress(content.zones.keepers_terrace);
      assert(a.terrace && typeof a.terrace.stage2Decor === 'function' && a.mill === null, 'the Terrace gets terrace3d.js only');
      const b = await z.loadZoneDress(content.zones.keepers_terrace);
      assert(b.terrace === a.terrace, 'the same module object the second time');
      const direct = await import('../../src/render3d/terrace3d.js');
      assert(direct === a.terrace, 'it is the module itself');
      const m = await z.loadZoneDress(content.zones.millrace);
      assert(m.mill && typeof m.mill.buildMill3d === 'function', 'the Millrace gets mill3d.js');
      eq(JSON.stringify(z.zoneDressLoaded()), JSON.stringify({ mill: true, terrace: true, lampfall: false, margin: false }), 'both in (cap 45: lampfall3d.js not yet; cap 50: margin3d.js not yet)');
      // the ticks: the Millrace's wheel turns through zone3d.js's tickMill3d
      const g = new THREE.Group();
      const h = m.mill.buildMill3d(content.zones.millrace, g);
      assert(h && h.spins.length > 0, 'the Millrace has a wheel');
      for (let t = 0; t <= 4000; t += 200) z.tickMill3d(g, t, false);   // 0.25 s at most per frame
      assert(Math.abs(h.spins[0].rotation.x) > 0.3, 'the wheel turned');
      // the Terrace's root knots follow the root clock through zone3d.js's tickTerrace3d
      const gt = new THREE.Group();
      const ht = a.terrace.buildTerrace3d(content.zones.keepers_terrace, gt);
      assert(ht && ht.knots.length > 0, 'the Terrace has root knots');
      const ys = new Set();
      for (let tick = 0; tick < 20 * 60 * 20; tick += 600) { z.tickTerrace3d(gt, tick, 0); ys.add(ht.knots[0].g.scale.y.toFixed(3)); }
      assert(ys.size > 1, 'a knot moved with the root clock');
      // every stage 2 decor id in the two zones still gets its prop (kt_knot is the knots above)
      for (const id of ['keepers_terrace', 'sealed_stacks']) {
        const miss = new Set();
        for (const d of content.zones[id].decor || []) if (/^(kt|ss)_/.test(d.t) && d.t !== 'kt_knot' && !a.terrace.stage2Decor(d.t, d)) miss.add(d.t);
        eq([...miss].join(','), '', `${id} decor without a prop`);
      }
    }),
  },
  {
    name: 'lazy3d: the site build keeps the import() paths',
    fn: () => {
      const out = stripJs(read('src/render3d/zone3d.js')).code;
      assert(out.includes("import('./mill3d.js')") && out.includes("import('./terrace3d.js')"), 'both import() paths survive the strip');
      assert(!/from\s*'\.\/(mill3d|terrace3d|lampfall3d)\.js'/.test(out), 'no static import came back');
      assert(out.includes("import('./lampfall3d.js')"), 'cap 45: the lampfall3d.js import() path survives too');
    },
  },
  {
    name: 'lazy3d: tex() and a glTF image read of the same file make one request',
    fn: async () => {
      const saved = { fetch: globalThis.fetch, cib: globalThis.createImageBitmap, self: globalThis.self };
      if (!globalThis.self) globalThis.self = { URL };   // GLTFLoader reads self.URL
      const asked = [];
      // a tiny glTF in a model folder whose one texture points up and over at the shared file, as the kits' files do
      const GLTF = JSON.stringify({ asset: { version: '2.0' }, images: [{ uri: '../tex/T_UnevenBrick_BaseColor.jpg' }], textures: [{ source: 0 }] });
      globalThis.fetch = async (u) => {
        const s = typeof u === 'string' ? u : u.url;
        asked.push(s.replace(/^.*?(assets3d\/)/, '$1'));
        await new Promise((r) => setTimeout(r, 5));
        const buf = new TextEncoder().encode(GLTF).buffer;
        return { ok: true, status: 200, body: undefined, headers: { get: () => null }, blob: async () => ({ u: s }), arrayBuffer: async () => buf, text: async () => GLTF };
      };
      globalThis.createImageBitmap = async (blob) => ({ width: 4, height: 4, from: blob.u, close() {} });
      const cacheOn = THREE.Cache.enabled;
      THREE.Cache.clear();
      try {
        const { createLoader, tidyUrl } = await import('../../src/render3d/loader.js');
        eq(tidyUrl('assets3d/village/../tex/a.webp'), 'assets3d/tex/a.webp', 'tidy a relative path');
        eq(tidyUrl('http://127.0.0.1:1/assets3d/hair/./../tex/a.webp?v=1'), 'http://127.0.0.1:1/assets3d/tex/a.webp?v=1', 'tidy an absolute path, query kept');
        eq(tidyUrl('../a/b.png'), '../a/b.png', 'a leading .. stays');
        eq(tidyUrl('blob:http://x/1/../2'), 'blob:http://x/1/../2', 'blob URLs as given');
        const L = createLoader('http://127.0.0.1:1/assets3d/');   // absolute: node's Request needs a full URL
        const url = 'tex/T_UnevenBrick_BaseColor.jpg';
        // the glTF side (the loader's own GLTFLoader, its image through an ImageBitmapLoader) and the named side, in flight
        // together, then again later
        const gltfSide = L.gltf('hair/lazy3d_probe.gltf').then((g) => g.parser.getDependency('texture', 0));
        const [t1, gt] = await Promise.all([L.tex(url), gltfSide]);
        const t2 = await L.tex(url);
        const n = await L.tex('tex/T_UnevenBrick_Normal.jpg', false);
        eq(asked.filter((u) => u.endsWith(url)).length, 1, `one request for the shared file (${asked.join(', ')})`);
        eq(asked.length, 3, 'one request per file (the glTF, the two textures)');
        assert(t1 === t2, 'tex() keeps its own cache');
        assert(t1.isTexture && gt && gt.isTexture && t1.image === gt.image, 'the texture reads the same decoded image as the glTF side');
        eq(t1.flipY, false, 'flipY'); eq(t1.colorSpace, THREE.SRGBColorSpace, 'colour space'); eq(t1.anisotropy, 4, 'anisotropy');
        eq(n.colorSpace, THREE.NoColorSpace, 'a data map stays linear');
      } finally {
        globalThis.fetch = saved.fetch; globalThis.createImageBitmap = saved.cib; if (!saved.self) delete globalThis.self; THREE.Cache.clear(); THREE.Cache.enabled = cacheOn || THREE.Cache.enabled;
      }
    },
  },
];
