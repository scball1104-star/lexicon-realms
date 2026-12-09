// Ride routes stay where their vehicle belongs (wallclip, 2026-12-09, backlog 78 / bots150 bug 10). The bots logged
// `entity_inside_wall` for the player on Maren's ferry: the world leg ran straight on where the river bends north-west,
// so the boat slid over 23 tiles of grass and through the bench at world [246,127]. Each leg is walked the way
// src/sim/travel.js tickFlight moves a rider (tile centre, feet one SUB above the tile's bottom edge), with the
// rider's feet box (src/sim/collision.js boxTiles).
import { assert, content } from './_harness.mjs';
import { boxTiles } from '../../src/sim/collision.js';

const TILE = 256, SUB = 16, STEP = 64;   // a quarter tile per sample

/** every feet-box sample along one leg: [{ x, y, cells: [[tx, ty], ...] }] */
function samples(L) {
  const out = [];
  for (let i = 0; i + 1 < L.pts.length; i++) {
    const a = L.pts[i], b = L.pts[i + 1];
    const ax = a[0] * TILE + TILE / 2, ay = (a[1] + 1) * TILE - SUB, bx = b[0] * TILE + TILE / 2, by = (b[1] + 1) * TILE - SUB;
    const seg = Math.hypot(bx - ax, by - ay);
    for (let t = 0; t < seg; t += STEP) {
      const x = Math.round(ax + (bx - ax) * t / seg), y = Math.round(ay + (by - ay) * t / seg);
      const [a0, b0, a1, b1] = boxTiles(x, y), cells = [];
      for (let ty = b0; ty <= b1; ty++) for (let tx = a0; tx <= a1; tx++) cells.push([tx, ty]);
      out.push({ x, y, cells });
    }
  }
  return out;
}

export const tests = [
  {
    name: 'ride routes: no ride carries its rider through a wall, a prop or off the map',
    fn() {
      const C = content();
      for (const [id, r] of Object.entries(C.travel.rides)) for (const L of r.legs) {
        const Z = C.zones[L.zone];
        assert(Z, `${id}: zone ${L.zone}`);
        for (const s of samples(L)) for (const [tx, ty] of s.cells) {
          assert(tx >= 0 && ty >= 0 && tx < Z.w && ty < Z.h, `${id} (${L.zone}): off the map at ${tx},${ty}`);
          assert(Z.collision[ty][tx] !== '#', `${id} (${L.zone}): through a solid cell at ${tx},${ty}`);
        }
      }
    },
  },
  {
    name: 'ride routes: a ferry stays on the water from where it first floats to where it last floats (shallows count; under a bridge deck is fine)',
    fn() {
      const C = content();
      let ferries = 0;
      for (const [id, r] of Object.entries(C.travel.rides)) {
        if (r.vehicle !== 'ferry') continue;
        ferries++;
        for (const L of r.legs) {
          const Z = C.zones[L.zone];
          const wet = (tx, ty) => { const g = Z.legend[Z.ground[ty][tx]]; return Z.collision[ty][tx] === '~' || g === 'water' || g === 'shallow'; };
          // a sample floats when the cell under the rider's feet centre is wet
          const ss = samples(L).map((s) => wet(Math.floor(s.x / TILE), Math.floor((s.y - 1) / TILE)));
          const first = ss.indexOf(true), last = ss.lastIndexOf(true);
          assert(first >= 0, `${id} (${L.zone}): the ferry never touches water`);
          // between the first and last water the only dry cells allowed are a bridge deck overhead: at most 2 tiles in a
          // row (flightlanding 2026-12-09: the only dry runs on any ferry today are Valewyn's two rope-bridge decks,
          // x 350 rows 71-72 and 96-97, 2 tiles each, ground plaza), and on deck ground, never sand or grass (a sandbar)
          const S = samples(L);
          let run = 0, worst = 0;
          for (let i = first; i <= last; i++) {
            run = ss[i] ? 0 : run + 1; worst = Math.max(worst, run);
            if (!ss[i]) { const tx = Math.floor(S[i].x / TILE), ty = Math.floor((S[i].y - 1) / TILE), g = Z.legend[Z.ground[ty][tx]];
              assert(g === 'plaza', `${id} (${L.zone}): dry ${g} at ${tx},${ty} between the first and last water (only a bridge deck may be dry)`); }
          }
          const tiles = (worst * STEP) / TILE;
          assert(tiles <= 2, `${id} (${L.zone}): ${tiles} tiles of dry land between the first and last water (a bridge deck is 2)`);
          // and it does not start or end far up the bank: at most 3 tiles of dock at each end
          assert((first * STEP) / TILE <= 3 && ((ss.length - 1 - last) * STEP) / TILE <= 3, `${id} (${L.zone}): ${(first * STEP) / TILE} tiles of land before the water, ${((ss.length - 1 - last) * STEP) / TILE} after`);
        }
      }
      assert(ferries >= 2, 'the Valewyn ferry both ways');
    },
  },
];
