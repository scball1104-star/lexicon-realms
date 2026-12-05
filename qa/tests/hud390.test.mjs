// hud390 (BACKLOG row 24): on a portrait phone the menu tray button sat on the zone name and the minimap's top left.
// For each phone size (css px at dpr 3, renderer base 5, the HUD layer is css * 3 / 5) the tray, the player frame and
// the target frame stay on screen, keep 44 css px hit areas, and never touch the minimap column (zone label + minimap).
import { assert, eq } from './_helpers.mjs';
import { hudLayout, hitPx } from '../../src/ui/layout.js';

const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const SIZES = [[390, 844], [844, 390], [375, 667], [430, 932], [360, 780], [667, 375]];

function layoutFor(cw, ch) {
  const css = 5 / 3;
  return hudLayout({ touch: true, minHit: hitPx(css), W: Math.floor(cw * 3 / 5), H: Math.floor(ch * 3 / 5) });
}

export const tests = [
  {
    name: 'hud390: tray, player and target frames clear the zone label and minimap on every phone size',
    fn() {
      for (const [cw, ch] of SIZES) {
        const L = layoutFor(cw, ch);
        const col = { x: L.minimap.x, y: L.zoneLabel.y, w: L.minimap.w, h: L.minimap.y + L.minimap.h - L.zoneLabel.y };
        const t = L.menuTray;
        assert(t.w * 5 / 3 >= 44 && t.h * 5 / 3 >= 44, `${cw}x${ch}: tray under 44 css px`);
        for (const [nm, r] of [['tray', t], ['player', L.player], ['target', L.target]]) {
          assert(r.x >= 0 && r.y >= 0 && r.x + r.w <= L.W && r.y + r.h <= L.H, `${cw}x${ch}: ${nm} off the layer`);
          assert(!overlap(r, col), `${cw}x${ch}: ${nm} overlaps the zone label / minimap`);
        }
        assert(!overlap(t, L.player), `${cw}x${ch}: tray overlaps the player frame`);
        assert(L.player.w >= 100, `${cw}x${ch}: player frame narrower than 100`);
      }
    },
  },
  {
    name: 'hud390: landscape and wide portrait keep the old spots (tray x 160, frames 150 wide)',
    fn() {
      for (const [cw, ch] of [[844, 390], [430, 932], [667, 375]]) {
        const L = layoutFor(cw, ch);
        eq(L.menuTray.x, 160, `${cw}x${ch} tray x`);
        eq(L.player.w, 150, `${cw}x${ch} player w`);
        eq(L.target.w, 150, `${cw}x${ch} target w`);
      }
    },
  },
];
