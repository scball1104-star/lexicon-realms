// Moving the world map (backlog 176, src/ui/mapmove.js): pan, zoom around the pointer, the buttons, and the input side
// (mouse, wheel, one finger, a pinch), including every way a drag can be cut short.
import { assert, eq } from './_helpers.mjs';
import { mapViewNow, mapPan, mapZoomAt, mapZoomStep, mapFindMe, zoomStops, clampCenter, createMapMove, drawMapControls } from '../../src/ui/mapmove.js';
import { createMinimapBook, createMapPass } from '../../src/ui/minimap.js';
import { drawMap } from '../../src/ui/menus.js';
import { ZONES } from '../../src/data/maps/index.js';

const noop = () => {};
const area = { x: 162, y: 52, w: 428, h: 264 };
const RECT = { x: 162, y: 52, w: 428, h: 264 };
const zones = Object.values(ZONES);
const BIG = zones.reduce((a, z) => (z.w * z.h > a.w * a.h ? z : a)), SMALL = zones.reduce((a, z) => (z.w * z.h < a.w * a.h ? z : a));
const near = (a, b, d, what) => assert(Math.abs(a - b) <= d, `${what}: ${a} vs ${b}`);

/** A map open on zone z with the hero at tile (x, y), and the input side on it. rect: the map's place on the layer. */
function open(z, x = z.w / 2, y = z.h / 2, rect = RECT, extra = []) {
  const st = { now: 0, mapCenter: null, mapWhole: false, longTip: null, winOff: {}, open: new Set(['map']),
    regions: [{ rect: { x: 40, y: 24, w: 560, h: 316 }, kind: 'window', id: 'map', win: 'map' }, { rect, kind: 'map_pan', win: 'map' }, ...extra] };
  const me = { zone: z.id, x: x * 16, y: y * 16 };
  const frame = () => mapViewNow(st, { zone: z, cur: z.id, area, meM: me, goalHere: null });
  const top = (px, py) => [...st.regions].reverse().find((r) => px >= r.rect.x && py >= r.rect.y && px < r.rect.x + r.rect.w && py < r.rect.y + r.rect.h) || null;
  const M = createMapMove({ st, toHud: (cx, cy) => ({ x: cx, y: cy }), topRegion: top });
  const touch = (type, pts, changed = pts) => M.touch({ type, touches: pts.map(([id, cx, cy]) => ({ identifier: id, clientX: cx, clientY: cy })), changedTouches: changed.map(([id, cx, cy]) => ({ identifier: id, clientX: cx, clientY: cy })) });
  return { st, me, frame, M, top, touch, v: frame() };
}
const tileAt = (v, px, py) => [(px + v.sx) / v.ppt, (py + v.sy) / v.ppt];

export const tests = [
  {
    name: 'mapmove pan: the ground follows the pointer, never leaves the zone at any zoom, and stops following the hero',
    fn() {
      for (const z of zones) {
        const o = open(z);
        for (const ppt of zoomStops(z, area).slice(1)) {
          mapZoomAt(o.st, ppt, area.w / 2, area.h / 2); o.frame();
          for (const [dx, dy] of [[9999, 9999], [-9999, -9999], [9999, -9999]]) {
            mapPan(o.st, dx, dy);
            const v = o.frame();
            assert(!v.whole, `${z.id} at ${ppt}`);
            if (z.w * ppt >= area.w) assert(v.sx >= 0 && v.sx <= Math.ceil(z.w * ppt - area.w), `${z.id} x ${v.sx}`); else near(v.sx, (z.w * ppt - area.w) / 2, 1, `${z.id} centred`);
            if (z.h * ppt >= area.h) assert(v.sy >= 0 && v.sy <= Math.ceil(z.h * ppt - area.h), `${z.id} y ${v.sy}`); else near(v.sy, (z.h * ppt - area.h) / 2, 1, `${z.id} centred`);
          }
        }
      }
      const o = open(BIG), a = tileAt(o.v, 200, 130);
      mapPan(o.st, -60, 33);
      const b = tileAt(o.frame(), 140, 163);
      near(a[0], b[0], 0.4, 'the tile under the pointer x'); near(a[1], b[1], 0.4, 'y');
      eq(o.st.mapCenter.me, false, 'no longer follows');
      const sx = o.frame().sx; o.me.x += 16 * 200; eq(o.frame().sx, sx, 'walking does not pull the map back');
    },
  },
  {
    name: 'mapmove zoom: the tile under the pointer stays, 40 small pinch steps do not creep, out ends on the whole zone',
    fn() {
      const o = open(BIG);
      for (const dir of [1, 1, -1, -1, -1]) {
        const a = tileAt(o.st.mapGeo.v, 100, 200);
        assert(mapZoomStep(o.st, dir, 100, 200), 'a step');
        const b = tileAt(o.frame(), 100, 200);
        near(a[0], b[0], 1.2 / o.st.mapView.ppt, 'x'); near(a[1], b[1], 1.2 / o.st.mapView.ppt, 'y');
      }
      const o2 = open(BIG), a = tileAt(o2.v, 300, 90);
      for (let i = 0; i < 40; i++) { mapZoomAt(o2.st, o2.st.mapGeo.v.ppt * 1.015, 300, 90); if (i % 3 === 0) o2.frame(); }
      const b = tileAt(o2.frame(), 300, 90);
      near(a[0], b[0], 0.6, 'no creep x'); near(a[1], b[1], 0.6, 'no creep y');
      for (let i = 0; i < 12; i++) { mapZoomStep(o2.st, -1); o2.frame(); }
      assert(o2.st.mapView.whole, 'whole zone'); eq(mapZoomStep(o2.st, -1), false, 'no further'); eq(mapPan(o2.st, 50, 50), false, 'nothing to drag');
      for (const z of zones) { const s = zoomStops(z, area); assert(s.length >= 3 && s.every((q, i) => !i || q > s[i - 1]), `${z.id} stops ${s}`); }
    },
  },
  {
    name: 'mapmove opening and Find me: today\'s opening view; + keeps you centred; Find me returns at the same zoom, or to your own zone',
    fn() {
      const o = open(BIG, 500, 300);
      eq(o.v.ppt, 3); assert(o.st.mapCenter.me && !o.v.whole, 'zoomed on you');
      assert(open(SMALL).v.whole, 'a small cave opens whole');
      mapZoomStep(o.st, 1); o.frame(); assert(o.st.mapCenter.me && o.st.mapCenter.x === 500, '+ keeps you');
      mapPan(o.st, 400, 400); o.frame(); mapFindMe(o.st, BIG.id, o.me); const v = o.frame();
      near(tileAt(v, area.w / 2, area.h / 2)[0], 500, 0.5, 'back on you'); eq(v.ppt, 4.5, 'same zoom');
      mapFindMe(o.st, 'world', null); eq(o.st.mapZone, 'world'); eq(o.st.mapCenter, null, 'your own zone opens fresh');
    },
  },
  {
    name: 'mapmove mouse: slop, drag, then release, a lost button, a closed map, blur: nothing sticks; a press on a button never drags',
    fn() {
      const btn = { rect: { x: 500, y: 290, w: 20, h: 18 }, kind: 'button', label: 'map_in', mapBtn: true };
      const o = open(BIG, undefined, undefined, RECT, [btn]), c0 = () => o.st.mapCenter.x;
      const go = (x, b = 1) => o.M.move({ x, y: 150 }, b);
      o.M.down({ x: 300, y: 150 }, o.top(300, 150)); go(302); assert(!o.M.dragging, 'inside the slop');
      let x = c0(); go(280); assert(o.M.dragging && c0() > x, 'drags');
      x = c0(); o.M.up(); go(200); eq(c0(), x, 'released');
      o.M.down({ x: 300, y: 150 }, o.top(300, 150)); go(280); x = c0(); go(200, 0); eq(c0(), x, 'the button came up off the window'); go(150); eq(c0(), x);
      o.M.down({ x: 300, y: 150 }, o.top(300, 150)); go(280); x = c0();
      const keep = o.st.regions; o.st.regions = []; go(200); o.st.regions = keep; go(100); eq(c0(), x, 'the map closed mid-drag');
      o.M.down({ x: 300, y: 150 }, o.top(300, 150)); go(280); x = c0(); o.M.cancel(); go(200); eq(c0(), x, 'focus lost');
      o.M.down({ x: 505, y: 295 }, o.top(505, 295)); go(400); eq(c0(), x, 'a press on a button is not a drag');
    },
  },
  {
    name: 'mapmove wheel: one stop a notch, a trackpad adds up, only over the map',
    fn() {
      const o = open(BIG), at = { x: 300, y: 150 }, r = o.top(300, 150);
      assert(o.M.wheel(at, r, { deltaY: -100, deltaMode: 0 })); eq(o.frame().ppt, 4.5);
      for (let i = 0; i < 5; i++) o.M.wheel(at, r, { deltaY: 10, deltaMode: 0 });
      eq(o.frame().ppt, 4.5, '50 px is not a step yet'); o.M.wheel(at, r, { deltaY: 10, deltaMode: 0 }); eq(o.frame().ppt, 3);
      eq(o.M.wheel({ x: 50, y: 30 }, o.top(50, 30), { deltaY: -100 }), false, 'the window frame is not the map');
    },
  },
  {
    name: 'mapmove touch: a tap moves nothing, a finger drags without a jump, a pinch zooms, lifting one finger goes on, a cancel ends it; the shrunk second screen too',
    fn() {
      const o = open(BIG);
      o.touch('touchstart', [[1, 300, 150]]); o.touch('touchmove', [[1, 306, 152]]); eq(o.st.mapCenter.me, true, 'a tap that slips 6 px');
      o.st.longTip = { x: 1, y: 1 };
      o.touch('touchmove', [[1, 312, 150]]); const x0 = o.st.mapCenter.x;
      o.touch('touchmove', [[1, 282, 150]]); near(o.st.mapCenter.x - x0, 10, 0.01, '30 px at 3 px a tile'); eq(o.st.longTip, null, 'a held tip goes');
      const p0 = o.frame().ppt, a = tileAt(o.frame(), 282 - 162, 150 - 52);
      o.touch('touchstart', [[1, 282, 150], [2, 322, 150]], [[2, 322, 150]]);
      o.touch('touchmove', [[1, 272, 150], [2, 332, 150]]);
      near(o.frame().ppt / p0, 1.5, 0.01, 'pinch 40 to 60 px'); assert(a[0] > 0);
      let x = o.st.mapCenter.x; o.touch('touchend', [[2, 332, 150]], [[1, 272, 150]]);
      o.touch('touchmove', [[2, 302, 150]]); assert(o.st.mapCenter.x > x, 'the finger left goes on dragging');
      x = o.st.mapCenter.x; o.touch('touchcancel', [], [[2, 302, 150]]); o.touch('touchmove', [[2, 200, 150]]); eq(o.st.mapCenter.x, x, 'cancelled');
      // a button's big phone hit area reaches over the map: a finger can drag from it (touch.js presses it only on a tap)
      const b = open(BIG, undefined, undefined, RECT, [{ rect: { x: 500, y: 230, w: 72, h: 72 }, kind: 'button', mapBtn: true }]);
      b.touch('touchstart', [[1, 530, 260]]); b.touch('touchmove', [[1, 500, 260]]); b.touch('touchmove', [[1, 470, 260]]); assert(!b.st.mapCenter.me, 'drags from a button');
      // half size (second_ui.js): the same ground stays under the finger
      const h = open(BIG, undefined, undefined, { x: 100, y: 20, w: 214, h: 132 });
      h.touch('touchstart', [[1, 200, 80]]); h.touch('touchmove', [[1, 220, 80]]); const hx = h.st.mapCenter.x; h.touch('touchmove', [[1, 190, 80]]);
      near(h.st.mapCenter.x - hx, 20, 0.01, '30 layer px are 60 design px');
    },
  },
  {
    name: 'mapmove window: the title bar moves the map window on a PC and its bar cannot leave the screen',
    fn() {
      const o = open(BIG); o.st.winOff.map = { x: 0, y: 0 };
      o.M.down({ x: 150, y: 30 }, o.top(150, 30)); o.M.move({ x: 120, y: 60 }, 1);
      eq(JSON.stringify(o.st.winOff.map), '{"x":-30,"y":30}');
      o.M.move({ x: -900, y: 900 }, 1); assert(o.st.winOff.map.x === 90 - 560 - 40 && o.st.winOff.map.y === 360 - 24 - 24, JSON.stringify(o.st.winOff.map));
      o.M.up(); o.M.down({ x: 60, y: 200 }, o.top(60, 200)); const w = JSON.stringify(o.st.winOff.map); o.M.move({ x: 90, y: 200 }, 1); eq(JSON.stringify(o.st.winOff.map), w, 'the body does not move it');
      eq(o.st.mapCenter.me, true, 'and the map inside did not pan');
    },
  },
  {
    name: 'mapmove drawing: pins and the hero sit on their tiles at every pan and zoom, in both skins; a drag re-bakes nothing already there',
    fn() {
      const had = 'document' in globalThis, prev = globalThis.document;
      globalThis.document = { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => ({ measureText: (s) => ({ width: String(s).length * 46 }) }) }) };
      try {
        const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === 'measureText' ? (s) => ({ width: String(s).length * 5 }) : k === 'globalAlpha' ? 1 : k === 'getTransform' ? undefined : k === 'createLinearGradient' ? () => ({ addColorStop: noop }) : noop), set: (o, k, v) => { o[k] = v; return true; } });
        const mk = (w, h) => ({ width: w, height: h, getContext: () => ctx });
        const t = { big: false, lh: 11, wrap: (s) => [String(s)], clip: (s) => String(s), textW: (s) => String(s).length * 5, ls: (n) => n, mid: (n) => n };
        const z = ZONES.world;
        for (const skin of [null, { id: 'lantern' }]) {
          const g = new Proxy({ ...t, skin }, { get: (o, k) => (k in o ? o[k] : () => 0) });
          const book = createMinimapBook(ZONES, mk, skin ? { art: { bake: (zi, p, x, y, w, h) => ({ w: Math.round(w * p), h: Math.round(h * p), data: new Uint8ClampedArray(4) }) } } : { art: false });
          const pass = skin ? createMapPass(book, mk) : null;
          const env = { g, mapBook: book, mapPass: pass, L: { minHit: 15 }, zoneList: zones.map((q) => ({ id: q.id, name: q.name })), zoneKind: (id) => (ZONES[id] || {}).kind, flights: [], me: null };
          const m = { minimap: { zone: 'world', x: 160 * 16, y: 120 * 16, markers: [], areas: [] }, nav: null, tracked: [], quests: [] };
          const st = { mapZone: 'world', now: 0 };
          const frame = () => { const regions = []; if (pass) pass.begin(); drawMap(ctx, env, m, st, regions, { close: noop, selectQuest: noop }); if (pass) pass.draw(ctx, { base: 2, ox: 0, oy: 0 }); return regions; };
          frame();
          if (!skin) { mapZoomStep(st, 1); mapZoomStep(st, 1); }
          let pins = 0;
          for (let i = 0; i < 60; i++) {
            mapPan(st, i % 20 < 10 ? 41 : -37, i % 14 < 7 ? 23 : -29);
            if (i % 9 === 8) mapZoomStep(st, i % 2 ? 1 : -1, 70 * (i % 5), 50);
            const R = frame(), v = st.mapGeo.v, box = R.find((r) => r.kind === 'map_pan').rect;
            for (const p of R.filter((r) => r.kind === 'map_door' || r.kind === 'map_flight')) {
              const tx = (p.rect.x + p.rect.w / 2 - box.x + v.sx) / v.ppt, ty = (p.rect.y + p.rect.h / 2 - box.y + v.sy) / v.ppt;
              if (p.kind === 'map_door') assert(z.doors.some((d) => Math.abs(d.x + d.w / 2 - tx) * v.ppt <= 1 && Math.abs(d.y + d.h / 2 - ty) * v.ppt <= 1), `door pin at ${tx},${ty}`);
              assert(p.rect.x + p.rect.w / 2 >= box.x && p.rect.x + p.rect.w / 2 < box.x + box.w, 'inside the map'); pins++;
            }
          }
          assert(pins > 10, `pins seen (${pins})`);
          if (!pass) continue;
          mapFindMe(st, 'world', m.minimap);
          for (let i = 0; i < 40; i++) frame();
          const n = book.art.stats().baked;
          for (let i = 0; i < 20; i++) { mapPan(st, 1, 0); frame(); }
          eq(book.art.stats().baked, n, '20 px of drag: no new bake (before: one full view a tile)');
        }
      } finally { if (had) globalThis.document = prev; else delete globalThis.document; }
    },
  },
  {
    name: 'mapmove controls: each button is a 44 css px target on a phone, inside the map, and they do not overlap',
    fn() {
      for (const [minHit, big] of [[15, false], [72, true], [40, true]]) {
        const g = new Proxy({ lh: 11, big, clip: (s) => s, textW: (s) => s.length * 6, ls: (n) => n }, { get: (o, k) => (k in o ? o[k] : noop) });
        const o = open(BIG), R = [];
        drawMapControls({}, { g, L: { minHit } }, o.st, R, { area, v: o.v, zone: BIG, cur: BIG.id, here: BIG.id, meM: o.me });
        eq(R.length, 3);
        R.forEach((r, i) => { assert(r.rect.w >= minHit && r.rect.h >= minHit && r.rect.x >= area.x && r.rect.y >= area.y, r.label); if (i) assert(r.rect.x + r.rect.w <= R[i - 1].rect.x, 'no overlap'); });
      }
      const c = clampCenter(BIG, area, 3, -50, 99999); assert(c.x > 0 && c.y < BIG.h);
    },
  },
];
