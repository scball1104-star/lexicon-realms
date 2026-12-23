// minizoom (BACKLOG row 230, a player's note relayed 2026-12-23: "allow zoom in/out of minimap"). src/ui/minizoom.js and
// its users (hud.js, tome/hud_tome.js, minimap.js map pass, prof_ui.js, ui.js). The zoom steps clamp; the stop is kept
// on the device (options.miniZoom) and an old options blob without it loads at today's scale; the + and - targets stay
// inside the minimap's box on every PC and phone layout and wherever the player moved or resized the map, keep the
// phone's 44 css px and stay off the map buttons, the menu row, the tracker and the other pieces; the drawn regions are
// those boxes; at zoom 1 the Classic minimap draws call for call as before; the map pass keeps its 9-chunk cache at every
// stop and stops baking once the view is ready (no rebuild per frame); the player stays centred and markers scale.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq, newWorld } from './_helpers.mjs';
import { ZOOM_STEPS, ZOOM_DEFAULT, cleanZoom, stepZoom, canStep, zoomPpt, chunkTiles, viewOrigin, createZoomWheel, pixelZoomBoxes, tomeZoomBoxes, zoomRects, zoomRegion } from '../../src/ui/minizoom.js';
import { DEFAULT_OPTIONS, OPTIONS_KEY, loadOptions, saveOptions } from '../../src/ui/save.js';
import { hudLayout } from '../../src/ui/layout.js';
import { tomeLayout } from '../../src/ui/tome/layout.js';
import { hudPieces, applyHud, cleanProfile, entryAt } from '../../src/ui/hud_move.js';
import { createPieceLayer } from '../../src/ui/hud_layer.js';
import { createTomeHud } from '../../src/ui/tome/hud_tome.js';
import { createHud } from '../../src/ui/hud.js';
import { createGfx } from '../../src/ui/gfx.js';
import { BitmapFont } from '../../src/core/font.js';
import { createMinimapBook, createMapPass } from '../../src/ui/minimap.js';
import { buildViewModel } from '../../src/core/viewmodel.js';
import { buildHudModel } from '../../src/ui/uivm.js';
import { ZONES } from '../../src/data/maps/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const font = new BitmapFont(JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/ui/font.json'), 'utf8')));
const noop = () => {};
const E = 0.01;
// (the pixel HUD puts a moved piece on whole pixels, hud_move.js applyHud, while its box keeps the exact spot: half a px)
const inside = (r, b, e = 0.5) => r.x >= b.x - e && r.y >= b.y - e && r.x + r.w <= b.x + b.w + e && r.y + r.h <= b.y + b.h + e;
const hit = (a, b) => !!a && !!b && a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
const near = (a, b, m) => assert(Math.abs(a - b) <= E, `${m}: ${a} vs ${b}`);

// PC windows and phones (portrait and on its side); a phone's HUD layer is css / (5/3), its minHit 27 HUD px (44 css)
const SIZES = [
  ['pc 1920x1080', { W: 640, H: 360, cssPerHud: 3 }], ['pc 1280x800', { W: 640, H: 400, cssPerHud: 2 }], ['pc 2560x1440', { W: 640, H: 360, cssPerHud: 4 }], ['pc 1500x900', { W: 750, H: 450, cssPerHud: 2 }],
  ['phone 390x844', { touch: true, W: 234, H: 506, cssPerHud: 5 / 3, minHit: 27 }], ['phone 360x780', { touch: true, W: 216, H: 468, cssPerHud: 5 / 3, minHit: 27 }],
  ['phone 844x390', { touch: true, W: 506, H: 234, cssPerHud: 5 / 3, minHit: 27 }], ['phone 667x375', { touch: true, W: 400, H: 225, cssPerHud: 5 / 3, minHit: 27 }],
  ['phone 390x844 dpr2', { touch: true, W: 195, H: 422, cssPerHud: 2, minHit: 22 }],
];
const make = (style, a, all = 1) => (style === 'tome' ? tomeLayout({ ...a, scale: a.touch ? Math.max(1, all) : all }) : hudLayout(a));
const each = (fn) => { for (const style of ['tome', 'pixel']) for (const [name, a] of SIZES) fn(`${style} ${name}`, style, a); };
/** The smallest side a target must keep on the screen (HUD px): a phone's 44 css px, a PC's own size. */
const minSide = (L, a) => (!a.touch ? 0 : L.tome ? 44 * L.tome.k : Math.max(L.minHit, 24));

/** A recording 2D context (call names and rounded numbers). */
function recorder() {
  const log = [];
  const ctx = new Proxy({}, {
    get: (o, k) => (k in o ? o[k] : k === 'globalAlpha' ? 1 : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : k === 'measureText' ? (s) => ({ width: String(s).length * 5 }) : (...a) => { log.push(`${String(k)}(${a.map((v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : typeof v === 'string' ? v : typeof v)).join(',')})`); }),
    set: (o, k, v) => { if (k === 'fillStyle' || k === 'strokeStyle') log.push(`${k}=${v}`); o[k] = v; return true; },
  });
  return { ctx, log, makeCanvas: (w, h) => ({ width: w, height: h, getContext: () => ctx }) };
}
function hudModel(zoom) {
  const { world } = newWorld(5);
  const pid = world.addPlayer({ name: 'Mapa', cls: 'scribe', zone: 'valley', x: 6, y: 33 });
  world.step();
  const snap = world.snapshot();
  const m = buildHudModel(buildViewModel(snap, pid, { zoneNames: { world: 'Willowmere Lands' } }), snap, { state: { quests: [] } });
  if (zoom !== undefined) m.minimap = { ...m.minimap, zoom };
  return m;
}
function pixelHud(withPass = false) {
  const rec = recorder();
  const g = createGfx({ font, large: font, win: { frames: {}, colors: {} }, ui: { frames: {}, slices: {} }, makeCanvas: rec.makeCanvas });
  for (const k of ['window', 'icon', 'iconIn', 'gauge', 'num', 'sweep', 'portrait', 'head']) g[k] = noop;
  g.skin = withPass ? { id: 'lantern' } : null;
  const book = createMinimapBook(ZONES, rec.makeCanvas, { art: withPass ? { bake: () => ({ w: 1, h: 1, data: new Uint8ClampedArray(4) }) } : false });
  const calls = [];
  const pass = withPass ? { enabled: true, mini: (box, m) => calls.push({ box: { ...box }, zoom: m.zoom }) } : null;
  return { rec, calls, hud: createHud({ g, charArt: { portrait: noop, draw: noop }, mapBook: book, mapPass: pass }) };
}
const fakeG = { frame: () => [0, 0, 24, 24], iconSrc: () => null, big: false, lh: 11, textW: (s) => String(s).length * 5, clip: (s) => s, ls: (n) => n, mid: (n) => n, scrim() {}, rect() {}, outline() {}, text() {}, window() {} };

/** Profiles that move or resize the minimap (hudmove), and the Whole HUD sizes. */
function profiles(L, a) {
  const pc = hudPieces(L).find((p) => p.id === 'minimap'), out = [['as designed', cleanProfile(null)]];
  for (const s of [0.7, 0.85, 1, 1.3, 1.5]) for (const [fx, fy] of [[0, 0], [0.5, 0.5], [1, 1], [0.05, 0.6], [1, 0]]) out.push([`moved ${fx},${fy} at ${s}`, cleanProfile({ p: { minimap: entryAt(pc, fx * L.W, fy * L.H, s, 1, L) } })]);
  for (const all of [0.7, 0.85, 1.2]) if (!(a.touch && !L.tome && L.W < L.H && all > 1)) out.push([`whole HUD ${all}`, cleanProfile({ all })]);
  return out;
}

export const tests = [
  {
    name: 'minizoom: five stops around today\'s scale; steps clamp at both ends; anything unreadable is 1',
    fn() {
      eq(ZOOM_STEPS.join(','), '0.5,0.75,1,1.5,2'); eq(ZOOM_DEFAULT, 1);
      for (const s of ZOOM_STEPS) eq(cleanZoom(s), s, `stop ${s}`);
      for (const [v, want] of [[undefined, 1], [null, 1], ['2', 1], [NaN, 1], [Infinity, 1], [-1, 1], [0, 1], [{}, 1], [1.1, 1], [1.3, 1.5], [9, 2], [0.01, 0.5], [0.7, 0.75], [1.8, 2]]) eq(cleanZoom(v), want, `cleanZoom(${v})`);
      eq(stepZoom(1, 1), 1.5); eq(stepZoom(1, -1), 0.75); eq(stepZoom(1.5, 1), 2); eq(stepZoom(2, 1), 2, 'the closest stop stays'); eq(stepZoom(0.5, -1), 0.5, 'the widest stays');
      eq(stepZoom(0.5, 9), 2); eq(stepZoom(2, -9), 0.5); eq(stepZoom('junk', 1), 1.5, 'from the default');
      assert(!canStep(2, 1) && canStep(2, -1) && !canStep(0.5, -1) && canStep(0.5, 1) && canStep(1, 1) && canStep(1, -1), 'canStep');
      // px a tile: exactly today's at 1 (also on a fractional base), whole px otherwise
      eq(zoomPpt(9, 1), 9); eq(zoomPpt(2.25, 1), 2.25); eq(zoomPpt(9, 2), 18); eq(zoomPpt(9, 0.5), 5); eq(zoomPpt(3, 0.75), 2); eq(zoomPpt(1, 0.5), 1);
      eq(chunkTiles(1), 32); eq(chunkTiles(0.5), 64); eq(chunkTiles(2), 16); eq(chunkTiles(1.5), 21); eq(chunkTiles(0.75), 43);
      for (const z of ZOOM_STEPS) { const dev = chunkTiles(z) * zoomPpt(9, z); assert(dev >= 0.8 * 288 && dev <= 1.25 * 288, `zoom ${z}: chunk ${dev} device px vs 288 today`); }
      // the view keeps the player centred and stays on the zone (today's clamp)
      const v = viewOrigin(100 * 16, 50 * 16, 200, 100, 6, 90, 60);
      eq(v.sx, 600 - 45); eq(v.sy, 300 - 30);
      eq(viewOrigin(0, 0, 200, 100, 6, 90, 60).sx, 0, 'west edge'); eq(viewOrigin(199 * 16, 0, 200, 100, 6, 90, 60).sx, 1200 - 90, 'east edge');
      eq(viewOrigin(5 * 16, 5 * 16, 10, 10, 1.5, 90, 60).sx, 0, 'a zone smaller than the box starts at 0');
    },
  },
  {
    name: 'minizoom: the stop is saved on the device and comes back next session; old options load at 1',
    fn() {
      eq(DEFAULT_OPTIONS.miniZoom, 1, 'default is today\'s scale');
      const mem = {}, store = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } };
      eq(loadOptions(store).miniZoom, 1, 'no options yet');
      for (const z of ZOOM_STEPS) { saveOptions(store, { ...loadOptions(store), miniZoom: z }); eq(cleanZoom(loadOptions(store).miniZoom), z, `round trip ${z}`); }
      // an options blob from before this change (no miniZoom) keeps every other setting and gets 1
      const old = { v: 1, music: 0.3, sfx: 0.2, zoom: 1.5, hudStyle: 'classic', binds: { map: 'KeyU' }, hudLayout: null };
      const key = OPTIONS_KEY;
      mem[key] = JSON.stringify(old);
      const o = loadOptions(store);
      eq(o.miniZoom, 1, 'old options: zoom 1'); eq(o.music, 0.3); eq(o.hudStyle, 'classic'); eq(o.binds.map, 'KeyU');
      mem[key] = JSON.stringify({ ...old, miniZoom: 'huge' }); eq(cleanZoom(loadOptions(store).miniZoom), 1, 'garbage reads as 1');
      mem[key] = JSON.stringify({ ...old, miniZoom: 7 }); eq(cleanZoom(loadOptions(store).miniZoom), 2, 'out of range reads as the closest stop');
    },
  },
  {
    name: 'minizoom: the + and - targets sit inside the minimap box on every layout, moved or resized, phone-sized and clear of their neighbours',
    fn() {
      let n = 0, pre = 0;
      each((name, style, a) => {
        const L = make(style, a);
        for (const [pn, P] of profiles(L, a)) {
          const Lp = P.all !== 1 ? make(style, a, P.all) : L, A = applyHud(Lp, P);
          const box = A.boxes ? A.boxes.minimap : hudPieces(Lp).find((p) => p.id === 'minimap').box;
          const { plus, minus } = zoomRects(A), tag = `${name} ${pn}`;
          for (const [w, r] of [['+', plus], ['-', minus]]) {
            assert(inside(r, box), `${tag}: ${w} ${JSON.stringify(r)} outside the minimap ${JSON.stringify(box)}`);
            assert(r.x >= -E && r.y >= -E && r.x + r.w <= A.W + E && r.y + r.h <= A.H + E, `${tag}: ${w} off the screen`);
            // a phone's targets keep 44 css px whenever the box can hold two of them
            const need = minSide(Lp, a), gap = Lp.tome ? 2 * Lp.tome.k : 1;
            if (need && box.h >= 2 * need + gap + E) assert(r.w >= need - E && r.h >= need - E, `${tag}: ${w} ${r.w.toFixed(1)}x${r.h.toFixed(1)} under ${need.toFixed(1)}`);
            if (a.touch) assert(r.w >= 0.85 * need - E, `${tag}: ${w} far under a finger`);
          }
          assert(!hit(plus, minus), `${tag}: + and - overlap`);
          assert(plus.y < minus.y, `${tag}: + is the upper one`);
          // as designed (and only resized), nothing else may sit under them: the map buttons, the open menu row, the
          // tracker heading, the other pieces (frames, buffs, cast bars, the target and its cast)
          if (pn === 'as designed' || pn.startsWith('whole')) {
            const near0 = [...(A.mapBtns || []), ...(a.touch ? A.menuBar || [] : []), A.tracker && A.tracker.header, A.menuTray, A.chatBtn, ...(A.cluster || [])].filter(Boolean);
            for (const p of hudPieces(Lp)) if (p.id !== 'minimap') near0.push((A.boxes && A.boxes[p.id]) || p.box);
            // (a box that already reaches into the map's own box, as the tome phone's 8-buff row does at Whole HUD 120%
            // upright or the pixel phone's open menu row at 120% on its side, was over the map before this change: left out)
            const others = near0.filter((o) => { const over = hit(o, box); if (over) pre++; return !over; });
            for (const o of others) for (const r of [plus, minus]) assert(!hit(r, o), `${tag}: a zoom target ${JSON.stringify(r)} under ${JSON.stringify(o)}`);
            // the map buttons always (on a phone on its side they sit just left of the map, inside the ribbon's reach)
            for (const o of A.mapBtns || []) for (const r of [plus, minus]) assert(!hit(r, o), `${tag}: a zoom target under a map button ${JSON.stringify(o)}`);
          }
          n++;
        }
      });
      assert(n > 300, `cases ${n}`);
      assert(pre < 60, `boxes already over the map: ${pre}`);
    },
  },
  {
    name: 'minizoom: the regions the HUD draws are those boxes (pixel and tome, moved too); a press steps and saves, the last stop does nothing',
    fn() {
      const set = []; const act = { setOption: (k, v) => set.push([k, v]), send: noop };
      for (const style of ['pixel', 'tome']) for (const [name, a] of [SIZES[0], SIZES[4], SIZES[6]]) {
        const L = make(style, a), pc = hudPieces(L).find((p) => p.id === 'minimap');
        for (const P of [cleanProfile(null), cleanProfile({ p: { minimap: entryAt(pc, 10, L.H * 0.5, 1.3, 1, L) } }), cleanProfile({ p: { minimap: entryAt(pc, L.W, 0, 0.7, 1, L) } })]) {
          const A = applyHud(L, P), want = zoomRects(A);
          for (const z of [0.5, 1, 2]) {
            const m = hudModel(z);
            let regs;
            if (style === 'tome') regs = createTomeHud({ g: fakeG }).frame({ ...m, bar: [], tracked: [], quests: [], myAuras: [], party: [], bag: { items: [] } }, A, { now: 0, open: new Set() }, { log: [], act });
            else {
              const { rec, hud } = pixelHud(false), layer = A.custom ? createPieceLayer() : null;
              if (layer) layer.begin(A, null, 0, 0);
              regs = hud.draw(rec.ctx, m, A, { metrics: {} }, { log: [], fade: [], keyLabels: [], act, layer });
            }
            const pl = regs.filter((r) => r.label === 'minizoom:in'), mi = regs.filter((r) => r.label === 'minizoom:out');
            eq(pl.length, 1, `${style} ${name} +`); eq(mi.length, 1, `${style} ${name} -`);
            for (const [r, w] of [[pl[0], want.plus], [mi[0], want.minus]]) for (const k of ['x', 'y', 'w', 'h']) near(r.rect[k], w[k], `${style} ${name} ${r.label} ${k}`);
            // they are above the map's own region (the map opens the world map; the targets must win the press)
            const iMap = regs.findIndex((r) => r.kind === 'minimap'), iPl = regs.indexOf(pl[0]);
            assert(iMap >= 0 && iPl > iMap, `${style} ${name}: the targets are under the map region`);
            set.length = 0; pl[0].on(); mi[0].on();
            const exp = [...(z < 2 ? [['miniZoom', stepZoom(z, 1)]] : []), ...(z > 0.5 ? [['miniZoom', stepZoom(z, -1)]] : [])];
            eq(JSON.stringify(set), JSON.stringify(exp), `${style} ${name} at ${z}: presses`);
          }
        }
      }
      // tooltips say what they do and where the zoom is
      const r = zoomRegion('in', { x: 0, y: 0, w: 1, h: 1 }, 2, null, false);
      assert(r.tip.title === 'Zoom in' && /2x/.test(r.tip.sub) && /closest/.test(r.tip.sub) && /wheel/.test(r.tip.body), JSON.stringify(r.tip));
      assert(!zoomRegion('out', { x: 0, y: 0, w: 1, h: 1 }, 1, null, true).tip.body, 'no wheel line on a phone');
    },
  },
  {
    name: 'minizoom: at zoom 1 the Classic minimap draws call for call as before; other stops scale the cached image and the markers',
    fn() {
      const L = hudLayout({ touch: false });
      const draw = (z) => { const { rec, hud } = pixelHud(false); hud.draw(rec.ctx, hudModel(z), L, { metrics: {} }, { log: [], fade: [], keyLabels: [] }); return rec.log; };
      const base = draw(undefined), one = draw(1);
      eq(JSON.stringify(one), JSON.stringify(base), 'zoom 1 is today, call for call');
      const inner = { x: L.minimap.x + 3, y: L.minimap.y + 3, w: L.minimap.w - 6, h: L.minimap.h - 6 };
      const img = (log) => log.find((s) => s.startsWith('drawImage(object,') && s.endsWith(`,${inner.x},${inner.y},${inner.w},${inner.h})`));
      const srcW = (s) => Number(s.split(',')[3]);
      const s1 = img(one), s2 = img(draw(2)), s05 = img(draw(0.5));
      assert(s1 && s2 && s05, 'the map image is drawn at every stop');
      near(srcW(s1), inner.w, 'zoom 1 copies the box'); near(srcW(s2), inner.w / 2, 'zoom 2 shows half the ground'); near(srcW(s05), inner.w * 2, 'zoom 0.5 shows twice the ground');
      // the "me" arrow stays at the box's middle at every stop (the hero stands away from the zone's edges here)
      const m = hudModel(1), me = m.minimap.markers.find((k) => k.kind === 'me');
      assert(me, 'a me marker');
      for (const z of ZOOM_STEPS) {
        const ppt = 3 * z, zone = ZONES[m.minimap.zone], { sx, sy } = viewOrigin(m.minimap.x, m.minimap.y, zone.w, zone.h, ppt, inner.w, inner.h);
        const x = inner.x + (me.x / 16) * ppt - sx, y = inner.y + (me.y / 16) * ppt - sy;
        const mid = sx > 0 && sx < zone.w * ppt - inner.w;
        if (mid) assert(Math.abs(x - (inner.x + inner.w / 2)) <= 0.5, `zoom ${z}: me x ${x} not centred`);
        assert(x >= inner.x && x <= inner.x + inner.w && y >= inner.y && y <= inner.y + inner.h, `zoom ${z}: me inside`);
      }
      // the Lantern skin hands the zoom to the map pass with the box
      const { rec, calls, hud } = pixelHud(true);
      hud.draw(rec.ctx, hudModel(1.5), L, { metrics: {} }, { log: [], fade: [], keyLabels: [] });
      eq(calls.length, 1); eq(calls[0].zoom, 1.5, 'the pass gets the zoom');
    },
  },
  {
    name: 'minizoom: the map pass at every stop keeps 9 chunks, stops baking once the view is ready, centres the player and clips',
    fn() {
      // the real boxes (HUD px) at their device scale: the tome PC map at 1080p (192 design px = 64 HUD, base 3), the tome
      // phone map (88 css = 52.8 HUD, base 5), the pixel PC map (90 x 58, base 3) and the pixel phone map (58 x 38, base 5),
      // each also at the largest hudmove size (1.5)
      const boxes = [['tome pc', 64, 64, 3, true], ['tome phone', 52.8, 52.8, 5, true], ['pixel pc', 90, 58, 3, false], ['pixel phone', 58, 38, 5, false]];
      for (const [bn, bw0, bh0, base, round] of boxes) for (const big of [1, 1.5]) {
        const rec = recorder();
        let bakes = 0;
        const book = createMinimapBook(ZONES, rec.makeCanvas, { art: { bake: (zi, ppt, tx0, ty0, tw, th) => { bakes++; const w = Math.round(tw * ppt), h = Math.round(th * ppt); return { w, h, data: new Uint8ClampedArray(w * h * 4) }; } } });
        const pass = createMapPass(book, rec.makeCanvas);
        const L = { base, ox: 0, oy: 0 }, box = { x: 100, y: 20, w: bw0 * big, h: bh0 * big };
        const zone = ZONES.world, px = Math.floor(zone.w / 2) * 16, py = Math.floor(zone.h / 2) * 16;
        const mm = (z) => ({ zone: 'world', x: px, y: py, zoom: z, markers: [{ kind: 'me', x: px, y: py, dir: 'up' }], areas: [], goal: null });
        const frame = (z) => { pass.begin(); pass.mini(box, mm(z), { round }); pass.draw(rec.ctx, L); };
        const steady = {};
        for (const z of [1, 2, 0.5, 0.75, 1.5, 1]) {
          for (let f = 0; f < 60; f++) { frame(z); assert(book.art.stats().chunks <= 9, `${bn} x${big} zoom ${z}: ${book.art.stats().chunks} chunks kept`); }
          const before = bakes;
          for (let f = 0; f < 20; f++) frame(z);
          steady[z] = bakes - before;
          // the hero's arrow at the box's middle, the map clipped to the box
          const cx = Math.round((box.x + box.w / 2) * base * 100) / 100, cy = Math.round((box.y + box.h / 2) * base * 100) / 100;
          rec.log.length = 0; frame(z);
          assert(rec.log.some((s) => s.startsWith(`translate(${cx},`) || s.startsWith(`translate(${cx - 0.5},`) || s.startsWith(`translate(${cx + 0.5},`)), `${bn} x${big} zoom ${z}: the hero is not centred (${cx}) ${rec.log.filter((s) => s.startsWith('translate')).join(' ')}`);
          assert(rec.log.some((s) => s.startsWith(round ? 'arc(' : `rect(${box.x * base},${box.y * base}`)), `${bn} x${big} zoom ${z}: not clipped to the box`);
        }
        // at no stop does the view keep baking once it is ready, unless today's zoom 1 already did at that box size
        for (const z of ZOOM_STEPS) assert(steady[z] === 0 || steady[1] > 0, `${bn} x${big} zoom ${z}: ${steady[z]} bakes in 20 steady frames (a rebuild every frame)`);
        if (big === 1) eq(steady[1], 0, `${bn}: today's zoom 1 is steady`);
      }
    },
  },
  {
    name: 'minizoom: the wheel over the map steps one stop a notch; a trackpad\'s small steps add up to one',
    fn() {
      const w = createZoomWheel();
      eq(w({ deltaY: -100 }, 0), 1, 'a notch up zooms in'); eq(w({ deltaY: 100 }, 0.1), -1, 'a notch down zooms out');
      let n = 0; for (let i = 0; i < 5; i++) n += w({ deltaY: -15 }, 1 + i * 0.02); eq(n, 1, 'small steps add up to one stop');
      eq(w({ deltaY: -40 }, 3), 0); eq(w({ deltaY: -40 }, 4), 0, 'a pause starts over');
      eq(w({ deltaY: -3, deltaMode: 1 }, 5), 1, 'line mode');
    },
  },
  {
    name: 'minizoom: the tome and pixel boxes in their own units (design px, plain layout) match what zoomRects places',
    fn() {
      const T = tomeLayout({ touch: true, W: 234, H: 506, cssPerHud: 5 / 3 }), b = tomeZoomBoxes(T.tome.d, true, 1);
      eq(b.plus.w, 44); eq(b.minus.h, 44);
      const M = T.tome.d.mm;
      for (const v of [b.plusVis, b.minusVis]) { const c = { x: v.x + v.w / 2, y: v.y + v.h / 2 }; assert(Math.hypot(c.x - M.cx, c.y - M.cy) < M.r, 'a stud off the round map'); }
      const P = hudLayout({ touch: true, W: 234, H: 506, minHit: 27 }), q = pixelZoomBoxes(P, 1);
      eq(q.plus.w, 27); eq(q.minus.h, 27);
      const shrunk = pixelZoomBoxes(P, 0.7);
      assert(shrunk.plus.w * 0.7 >= 27 - E || shrunk.plus.h * 0.7 < 27, 'a shrunk map: the targets keep the minimum or fill the box');
      const D = hudLayout({ touch: false }), dq = pixelZoomBoxes(D, 1);
      assert(inside(dq.plus, D.minimap) && inside(dq.minus, D.minimap) && dq.plus.w === 12, JSON.stringify(dq));
    },
  },
];
