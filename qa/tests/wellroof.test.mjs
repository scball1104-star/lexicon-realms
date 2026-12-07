// wellroof (backlog 45): the start-plaza well's roof is a lit clay-tile hip roof, not the dark wood cone that read as a
// near-black square on the hero from the top camera (lookscore50 item 3). Source checks only (zone3d.js needs a canvas).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert } from './_helpers.mjs';
import { LOW } from '../../src/render3d/cutaway.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const z = fs.readFileSync(path.join(ROOT, 'src/render3d/zone3d.js'), 'utf8');

export const tests = [
  {
    name: 'wellroof: the well roof is clay tile on a canvas texture (no new file), stays a low prop and covers the ring',
    fn() {
      const well = z.slice(z.indexOf('function well(x, z) {'), z.indexOf('function post(x, z'));
      assert(well.includes('wellRoof(g);'), 'well() builds the tile roof');
      assert(!/ConeGeometry\(1\.15, 0\.7, 4\), MAT\.darkWood/.test(z), 'the dark wood cone roof is gone');
      assert(/roofTile: new THREE\.MeshStandardMaterial\(\{[^}]*map: roofTileTex\(\)[^}]*name: 'lr_wellroof'/.test(z), 'shared tile material on the canvas texture');
      assert(/g\.add\(new THREE\.Mesh\(WELL_ROOF_GEO, MAT\.roofTile\)\)/.test(z), 'the roof faces use the tile material');
      const m = z.match(/const WR = \{ h: ([\d.]+), eave: ([\d.]+), top: ([\d.]+),/);
      assert(m, 'roof dimensions found');
      const [h, eave, top] = m.slice(1).map(Number);
      assert(top <= LOW.top && Math.abs(top - 2.55) < 1e-6, `apex ${top} m: same as the old cone, under LOW.top ${LOW.top}`);
      assert(h >= 0.9, `half-width ${h} m covers the ring and rim (0.9 m)`);
      assert(eave > 1.9 && eave < top, `eave ${eave} m sits on the 1.95 m posts, under the apex`);
      // the tile's mid colour (the gradient's 0.75 stop at k = 1) is roof-coloured, far from near-black
      const lum = (0.2126 * 176 + 0.7152 * 98 + 0.0722 * 98 * 0.62) / 255;
      assert(/col\(176 \* k, 98 \* k, 1\)/.test(z) && lum > 0.4, `tile mid colour luminance ${lum.toFixed(2)}`);
      assert(!/assets3d|\.png'|\.webp'/.test(z.slice(z.indexOf('function roofTileTex'), z.indexOf('function roofTileTex') + 1600)), 'no asset file for the tiles');
    },
  },
];
