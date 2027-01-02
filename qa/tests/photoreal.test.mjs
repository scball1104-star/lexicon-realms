// photoreal (2026-12-30): the photo slice (?gfx=hd&photo=1, src/render3d/photo/). Nothing of it loads without the flag:
// renderer3d.js imports photo/ behind the HD light and photo=1 only, no other file imports it statically, and the three
// hook lines (renderer3d.js, gfx_light.js, zone3d.js) read globals photo/ alone sets. The pack stays within its 60 MB,
// every packed file is credited CC0, and the rebuilt houses face their roofs out (the winding the eye caught in round 1).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { house } from '../../src/render3d/photo/house.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const PACK = path.join(ROOT, 'assets3d', 'photo');

function srcFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'vendor') srcFiles(p, out); } else if (/\.m?js$/.test(e.name)) out.push(p);
  }
  return out;
}

// a stand-in pack (no textures needed to build geometry) and batcher (collects what a house merges)
function mockPack() {
  const tex = {};
  for (const id of ['old_stone_wall', 'worn_mossy_plasterwall', 'weathered_brown_planks', 'clay_roof_tiles', 'thatch_roof_angled', 'rustic_stone_wall_02']) tex[id] = { size: 2 };
  const t = new THREE.Texture();
  return { man: { tex }, manP: Promise.resolve(), set: () => ({ c: t, n: t, m: t }) };
}
function mockBatcher() {
  const got = [];
  return { got, mergeGeo(geo, mat, m4, cast, bld) { got.push({ geo, mat, bld }); } };
}

export const tests = [
  { name: 'photoreal: photo/ is imported only by renderer3d.js, behind the HD light and photo=1', fn: () => {
    const files = srcFiles(path.join(ROOT, 'src'));
    const users = files.filter((f) => !f.includes(`${path.sep}photo${path.sep}`) && /['"`]\.{1,2}\/(render3d\/)?photo\//.test(fs.readFileSync(f, 'utf8')));
    eq(users.map((f) => path.basename(f)).join(','), 'renderer3d.js');
    const r = read('src/render3d/renderer3d.js');
    const lines = r.split('\n').filter((l) => l.includes("./photo/photo.js"));
    eq(lines.length, 1);
    assert(/if \(gfxHD\(\) && !low && !GPU && q\.get\('photo'\) === '1'\)/.test(lines[0]), 'the import sits behind gfxHD() (the HD light test) and photo=1: ' + lines[0].slice(0, 160));
    assert(/import\(/.test(lines[0]) && !/^import /.test(lines[0].trim()), 'a dynamic import, never a static one');
  } },
  { name: 'photoreal: the hook lines read globals only photo/ sets (flag off: no await, no call)', fn: () => {
    const z = read('src/render3d/zone3d.js'), g = read('src/render3d/gfx_light.js'), r = read('src/render3d/renderer3d.js');
    const zl = z.split('\n').filter((l) => l.includes('__lrPhoto'));
    eq(zl.length, 1);
    assert(zl[0].includes('globalThis.__lrPhotoP ? await globalThis.__lrPhotoP : null'), 'buildHouse awaits only when the photo module was asked for');
    const gl = g.split('\n').filter((l) => l.includes('__lrPhoto'));
    eq(gl.length, 1);
    assert(gl[0].trim().startsWith('if (globalThis.__lrPhoto && globalThis.__lrPhoto.key)'), 'gfx_light.js calls the key hook only when it exists');
    const rl = r.split('\n').filter((l) => /\bphoto\b/.test(l) && /photo\.frame|createPhoto/.test(l));
    eq(rl.length, 2);
    assert(rl.some((l) => l.trim().startsWith('if (photo) dev.photo = photo.frame(')), 'the frame call runs only with a photo object');
    let n = 0; for (const f of srcFiles(path.join(ROOT, 'src'))) if (!f.includes(`${path.sep}photo${path.sep}`) && /__lrPhoto\s*=/.test(fs.readFileSync(f, 'utf8').replace(/__lrPhotoP = import/, ''))) n++;
    eq(n, 0);
  } },
  { name: 'photoreal: the pack is within 60 MB, every file listed, every source credited CC0, models with their images as files, the rock swap never stops looking', fn: () => {
    const man = JSON.parse(fs.readFileSync(path.join(PACK, 'pack.json'), 'utf8'));
    let bytes = 0;
    for (const d of ['tex', 'sky', 'mdl']) for (const f of fs.readdirSync(path.join(PACK, d), { recursive: true })) { const st = fs.statSync(path.join(PACK, d, f)); if (st.isFile()) bytes += st.size; }
    assert(bytes <= 60e6, `pack ${(bytes / 1e6).toFixed(1)} MB`);
    const credits = fs.readFileSync(path.join(PACK, 'CREDITS.md'), 'utf8');
    for (const id of [...Object.keys(man.tex), ...Object.keys(man.mdl)]) {
      const key = { grass004: 'Grass004', leaking001: 'Leaking001' }[id] || id;
      assert(new RegExp(`\\| ${key} \\|[^\\n]*CC0`).test(credits), `${id} credited CC0`);
      if (man.mdl[id]) {
        const buf = fs.readFileSync(path.join(PACK, 'mdl', man.mdl[id].file));
        const j = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8'));
        // the site build re-packs every .glb and ships it unpacked if it embeds its images (build_site.mjs finishPacked)
        for (const im of j.images || []) assert(im.uri && im.bufferView == null && fs.existsSync(path.join(PACK, 'mdl', im.uri)), `${id}: image ${im.name} is a file beside it`);
        assert((j.extensionsRequired || []).includes('EXT_meshopt_compression'), `${id} packed`);
      }
    }
    for (const slot of Object.keys(man.sky)) assert(fs.existsSync(path.join(PACK, 'sky', `sky_${slot}.webp`)), `sky ${slot}`);
    // nothing but the pack is a model under assets3d/photo (the site ships all of assets3d/ but _build at its top)
    const stray = fs.readdirSync(PACK, { recursive: true }).map((f) => f.replace(/\\/g, '/')).filter((f) => /\.(gltf|glb)$/.test(f) && !f.startsWith('mdl/') && !f.startsWith('_src/'));
    eq(stray.join(), '', 'no staged models inside the shipped tree');
    // the kit stone and wood take the pack sets whenever they first compile (no cut-off: a late cell kept the kit rock)
    const ph = read('src/render3d/photo/photo.js');
    assert(/rockTries > 600 \? 240 : 20/.test(ph) && !/rockDone = true/.test(ph), 'the rock swap keeps looking');
    assert(!fs.readdirSync(PACK).includes('_src') || fs.readFileSync(path.join(PACK, '.gitignore'), 'utf8').includes('_src/'), 'raw downloads stay ignored');
  } },
  { name: 'photoreal: a rebuilt house stands on its footprint, carries its cutaway slot and faces its roof out', fn: async () => {
    const slice = { x0: 146, z0: 132, x1: 186, z1: 170 };
    for (const def of [{ style: 'brick', floors: 1, chimney: true }, { style: 'plaster', floors: 2 }, { style: 'plaster', floors: 1, tower: true }]) {
      const B = mockBatcher(), dev = { houses: 0 };
      const r = await house({ THREE, pack: mockPack(), slice, dev }, { B, def, x0: 150, z0: 140, w: 8, d: 6, doorCol: 3, seed: 7, town: true, bld: 42, FLOOR_H: 3.12, TOWN_H: { ground: 0.85, upper: 0.72, roof: 0.75 } });
      assert(r && r.id === 42 && r.x0 === 150 && r.w === 8 && r.top > 3, 'bounds back for the cutaway');
      eq(dev.houses, 1);
      assert(B.got.length > 4 && B.got.every((g) => g.bld === 42), 'every piece in the house slot');
      const box = new THREE.Box3();
      for (const g of B.got) { g.geo.computeBoundingBox(); box.union(g.geo.boundingBox); }
      assert(box.min.x > 149 && box.max.x < 159.5 && box.min.z > 139 && box.max.z < 146.6, 'within the footprint plus eaves: ' + JSON.stringify(box));
      // every roof face (tile or thatch) above the walls looks away from the house's middle (no face seen from inside)
      for (const g of B.got.filter((x) => x.mat.name === 'pk_clay' || x.mat.name === 'pk_straw')) {
        const p = g.geo.attributes.position, n = g.geo.attributes.normal;
        let bad = 0, up = 0;
        for (let i = 0; i < p.count; i += 3) {
          const cy = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3;
          if (n.getY(i) > 0.3) up++;
          if (n.getY(i) < -0.3 && cy > r.top - 1.0) bad++;   // a downward face up near the ridge is a slope turned inside out
        }
        assert(up > 10, 'roof faces look up');
        eq(bad, 0);
      }
    }
    const B = mockBatcher();
    eq(await house({ THREE, pack: mockPack(), slice, dev: { houses: 0 } }, { B, def: { style: 'brick', floors: 1 }, x0: 20, z0: 20, w: 6, d: 6, doorCol: 2, seed: 1, town: true, bld: 3, FLOOR_H: 3.12, TOWN_H: { ground: 0.85, upper: 0.72, roof: 0.75 } }), null);
    eq(B.got.length, 0);
  } },
];
