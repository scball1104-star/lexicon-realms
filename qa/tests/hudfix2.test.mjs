// hudfix2 (backlog 26): three HUD fits. (1) a door label near a side edge stays whole on the layer (it was cut off at a
// phone's right edge); (2) on a portrait phone the group pieces (your buffs, the foe's cast bar, the threat warning,
// the Trade / Ready buttons that use the cast bar's spot) stay on the layer and off the zone name + minimap column and
// the menu tray; (3) a desktop window under 640x360 device px fits the whole HUD layer on screen.
import { assert, eq } from './_helpers.mjs';
import { hudLayout, hitPx, labelSpot } from '../../src/ui/layout.js';
import { layoutFor } from '../../src/render/camera.js';

const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const onLayer = (r, L) => r.x >= 0 && r.y >= 0 && r.x + r.w <= L.W && r.y + r.h <= L.H;

/** The phone HUD the game builds for a css size at dpr 3 (renderer base 5: camera.js layoutFor with touch). */
function phone(cw, ch) {
  const l = layoutFor(cw * 3, ch * 3, 1, { touch: true, hud: 'big', dpr: 3 });
  return hudLayout({ touch: true, minHit: hitPx(l.base / 3), W: l.hudW, H: l.hudH });
}

export const tests = [
  {
    name: 'hudfix2: a door label near an edge stays whole on the layer, centred where there is room',
    fn() {
      const W = 234, bw = 110, bh = 22;
      for (const hx of [-60, 0, 20, 117, 200, 234, 300]) {
        const s = labelSpot(hx, 100, bw, bh, W, 30);
        assert(s.x >= 2 && s.x + bw <= W - 2, `hx ${hx}: label x ${s.x}..${s.x + bw} off a ${W} layer`);
        eq(s.cx, s.x + bw / 2, `hx ${hx}: text centre`);
      }
      eq(labelSpot(117, 100, bw, bh, W).x, 62, 'room to spare: centred over the door as before');
      eq(labelSpot(117, 10, bw, bh, W, 30).y, 30, 'near the top: below the phone buttons as before');
      eq(labelSpot(117, 100, bw, bh, W, 30).y, 78, 'ends above the door');
    },
  },
  {
    name: 'hudfix2: group pieces on a phone stay on the layer and off the minimap column, tray, frames and each other',
    fn() {
      for (const [cw, ch] of [[390, 844], [375, 667], [360, 780], [430, 932], [844, 390], [667, 375]]) {
        const L = phone(cw, ch);
        const col = { x: L.minimap.x, y: L.zoneLabel.y, w: L.minimap.w, h: L.minimap.y + L.minimap.h - L.zoneLabel.y };
        const m = L.minHit;
        const cast = { ...L.targetCast, h: Math.max(18, m) };                       // the cast bar, or Trade / Ready (minHit tall)
        const threat = { x: L.threat.x, y: L.threat.y, w: 70, h: 15 };              // "Threat 92%"
        const buffs = { x: L.buffs.x, y: L.buffs.y, w: 5 * 16, h: 23 };               // five 14 px icons and their seconds
        const boss = { x: L.target.x, y: L.target.y, w: L.target.w, h: L.target.h + 12 };   // boss_hud.js: 12 px taller
        const pieces = [['cast', cast], ['threat', threat], ['buffs', buffs]];
        for (const [nm, r] of pieces) {
          assert(onLayer(r, L), `${cw}x${ch}: ${nm} off the layer (${r.x},${r.y} ${r.w}x${r.h} on ${L.W}x${L.H})`);
          for (const [on, o] of [['zone label / minimap', col], ['menu tray', L.menuTray], ['player frame', L.player], ['party frame 1', L.party(0)]]) {
            assert(!hit(r, o), `${cw}x${ch}: ${nm} on the ${on}`);
          }
          if (L.groupStack) assert(!hit(r, boss), `${cw}x${ch}: ${nm} under a boss frame`);
          else assert(!hit(r, L.target), `${cw}x${ch}: ${nm} on the target frame`);
        }
        // the foe's cast bar (18 tall) comes with the threat warning; the Trade / Ready buttons (a friend targeted) never do
        assert(!hit({ ...cast, h: 18 }, threat) && !hit(cast, buffs) && !hit(threat, buffs), `${cw}x${ch}: group pieces overlap each other`);
        for (let i = 0; i < 3; i++) assert(onLayer(L.party(i), L), `${cw}x${ch}: party frame ${i + 1} off the layer`);
      }
    },
  },
  {
    name: 'hudfix2: landscape phones keep the old group spots (x 158, party frames from y 76)',
    fn() {
      for (const [cw, ch] of [[844, 390], [667, 375]]) {
        const L = phone(cw, ch);
        assert(!L.groupStack, `${cw}x${ch}: stacked`);
        eq(L.buffs.x, 158, `${cw}x${ch} buffs x`); eq(L.targetCast.x, 158, `${cw}x${ch} cast x`); eq(L.threat.x, 158, `${cw}x${ch} threat x`);
        eq(L.targetCast.w, 150, `${cw}x${ch} cast w`); eq(L.party(0).y, 76, `${cw}x${ch} party y`);
      }
    },
  },
  {
    name: 'hudfix2: a desktop window under 640x360 fits the whole HUD layer; 640x360 and up keep whole scales',
    fn() {
      for (const [w, h] of [[600, 800], [500, 400], [639, 359], [1280, 300], [320, 180]]) {
        for (const fill of [false, true]) {
          const l = layoutFor(w, h, 1, { fill });
          const x1 = l.ox + l.hudW * l.base, y1 = l.oy + l.hudH * l.base;
          assert(l.ox >= 0 && l.oy >= 0 && x1 <= w + 0.001 && y1 <= h + 0.001, `${w}x${h}${fill ? ' fill' : ''}: layer ${l.ox},${l.oy}..${x1},${y1} leaves the window`);
          assert(l.hudW >= 640 && l.hudH >= 360, `${w}x${h}: layer smaller than 640x360`);
          assert(l.ws > 0 && l.viewW > 0 && l.viewH > 0, `${w}x${h}: world view`);
        }
      }
      for (const [w, h, b] of [[640, 360, 1], [700, 800, 1], [800, 600, 1], [1280, 720, 2], [1920, 1080, 3], [1366, 768, 2]]) {
        const l = layoutFor(w, h, 1);
        eq(l.base, b, `${w}x${h} base`);
        assert(l.ox >= 0 && l.oy >= 0, `${w}x${h}: layer origin`);
      }
    },
  },
];
