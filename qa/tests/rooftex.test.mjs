// rooftex (backlog 52): the village kit's round roof tiles are orange clay (mean RGB 178,84,48); a style's roofTint
// multiplies that, so a cool tint went near-black brown (Unmarked, Lampfall's crofts). A style's roofTiles colour now
// repaints the tile texture by luminance under a white material colour in zone3d.js itself, and the old once-a-second
// re-skin in margin3d.js is gone. Node only, with a stand-in canvas (the lazy3d test's way) plus a pixel canvas for the
// repaint.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function stubDocument() {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'document'), prev = globalThis.document;
  const fn = () => ctx;
  const ctx = new Proxy(fn, {
    get: (t, k) => (k === 'data' ? new Uint8ClampedArray(4 * 512 * 512) : k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : ctx),
    set: () => true,
    apply: () => ctx,
  });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => ctx, toDataURL: () => '' }) };
  return () => { if (had) globalThis.document = prev; else delete globalThis.document; };
}
/** A 2D canvas that holds real pixels: every drawn image is the clay tiles' mean colour. */
function pixelDocument(put) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'document'), prev = globalThis.document;
  globalThis.document = {
    createElement: () => {
      const c = { width: 1, height: 1, style: {} };
      c.getContext = () => ({
        drawImage() {},
        getImageData: (x, y, w, h) => { const data = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < data.length; i += 4) data.set([178, 84, 48, 255], i); return { data }; },
        putImageData: (d) => put.push(d.data),
      });
      return c;
    },
  };
  return () => { if (had) globalThis.document = prev; else delete globalThis.document; };
}
const lum = (r, g, b) => r * 0.3 + g * 0.59 + b * 0.11;

export const tests = [
  {
    name: 'rooftex: Unmarked (salt) and Lampfall crofts (croft) have a roofTiles colour, buildHouse roofs go through it, and the margin3d.js re-skin is gone',
    fn() {
      // Unmarked and Lampfall's crofts ask for it; buildHouse passes it to the roof (and the chimney, whose brick is not a tile)
      const z = src('src/render3d/zone3d.js');
      const kit = (st) => z.slice(z.indexOf(`zone.style === '${st}'`), z.indexOf('};', z.indexOf(`zone.style === '${st}'`)));
      for (const st of ['salt', 'croft']) assert(/roofTiles: \[\d+, \d+, \d+\]/.test(kit(st)), `${st} has a roofTiles colour`);
      assert(/const putRoof = \(pr, m\) => B\.mergeModel\(pr, m, \{ bld, tint: roofTint, remap \}\);/.test(z), 'roofs go through the remap');
      assert(/\(remap && remap\(p\.material\)\) \|\| tintMat\(p\.material, tint\)/.test(z), 'mergeModel uses the stand-in, else the tint');
      // the margin3d.js stopgap is gone
      const mg = src('src/render3d/margin3d.js');
      assert(!/slateRoofs|MI_RoundTiles|roofN/.test(mg), 'no roof re-skin in margin3d.js');
    },
  },
  {
    name: 'rooftex: roofTiles repaints the kit clay tiles by luminance (slate stays slate, not near-black); wood trim keeps the tint',
    async fn() {
      const undo = stubDocument();
      let Z;
      try { Z = await import('../../src/render3d/zone3d.js'); } finally { undo(); }
      // the pixel repaint: the clay mean (luminance ~108) lands on the style colour; darker and lighter tiles keep relief
      const p = Z.retilePixels(new Uint8ClampedArray([178, 84, 48, 255, 120, 56, 32, 255]), [92, 106, 132]);
      assert(Math.abs(p[0] - 92) <= 2 && Math.abs(p[1] - 106) <= 2 && Math.abs(p[2] - 132) <= 2, `clay mean -> slate (${p.slice(0, 3)})`);
      assert(p[2] - p[0] > 10 && p[6] - p[4] > 5, 'blue above red: slate, not brown');
      assert(lum(p[4], p[5], p[6]) < lum(p[0], p[1], p[2]), 'a darker tile stays darker (courses kept)');
      eq(p[3], 255, 'alpha untouched');
      // the material stand-in
      const put = [];
      const undo2 = pixelDocument(put);
      try {
        const tex = new THREE.Texture({ width: 4, height: 4 }); tex.flipY = false;
        const tiles = new THREE.MeshStandardMaterial({ name: 'MI_RoundTiles', map: tex });
        const trim = new THREE.MeshStandardMaterial({ name: 'MI_WoodTrim', map: tex });
        const m = Z.roofTileMat(tiles, [92, 106, 132]);
        assert(m && m !== tiles && m.map !== tex, 'a new material on a new texture');
        assert(m.color.getHex() === 0xffffff && m.map.flipY === false && m.map.colorSpace === THREE.SRGBColorSpace, 'white colour, sRGB, glTF orientation kept');
        assert(tiles.map === tex && tiles.color.getHex() === 0xffffff, 'the shared kit material is untouched');
        eq(Z.roofTileMat(tiles, [92, 106, 132]), m, 'one material per (kit material, colour)');
        eq(put.length, 1, 'one canvas per (texture, colour)');
        const tiles2 = tiles.clone();   // another roof model sharing the same image
        Z.roofTileMat(tiles2, [92, 106, 132]);
        eq(put.length, 1, 'roof models sharing the tile image share the repainted canvas');
        const d = put[0];
        assert(d[2] - d[0] > 10 && lum(d[0], d[1], d[2]) > 80, `repainted pixel is lit slate (${d.slice(0, 3)}), not near-black`);
        eq(Z.roofTileMat(trim, [92, 106, 132]), null, 'wood trim is not a tile: it keeps the tint');
        eq(Z.roofTileMat(tiles, null), null, 'no roofTiles: the tint as before');
      } finally { undo2(); }
    },
  },
];
