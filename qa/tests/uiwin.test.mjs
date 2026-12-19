// uiwin (look-dev rescore rows 15 and 17): desktop windows cascade so a new one never hides an open one, the empty
// Quest Log says so in its list column, and the phone's seven top buttons fold into one tray button.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { hudLayout, hitPx, menuRect, designOrigin, cascadeSpot, cascadePlace, trayRow, MENU_IDS } from '../../src/ui/layout.js';
import { layoutFor } from '../../src/render/camera.js';
import { createHud } from '../../src/ui/hud.js';
import { drawQuestLog } from '../../src/ui/menus.js';
import { drawQuestLogSkin, QUEST_EMPTY } from '../../src/ui/skin_windows.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const area = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const BAGS = { x: 400, y: 150, w: 216, h: 190 };   // drawBags at 16 slots (menus.js: 340 - h)
const rectOf = (id) => (id === 'bags' ? BAGS : menuRect(id));
// desktop HUD layers: 1280x720 and 1920x1080 (640x360), 1600x900 (800x450), 1920x1200 and a wide 2560x1080
const LAYERS = [[640, 360], [800, 450], [960, 540], [960, 600], [1280, 540]];
/** A stand-in for gfx.js: draws nothing, records every text call. */
function stubG(texts) {
  return new Proxy({}, { get: (_, k) => (k === 'big' ? false : k === 'lh' ? 11 : k === 'wrap' ? (s) => [String(s)] : k === 'clip' ? (s) => String(s)
    : k === 'textW' ? (s) => String(s).length * 5 : k === 'ls' ? (n) => n : k === 'text' ? (ctx, s, x, y) => { texts.push({ s: String(s), x, y }); return String(s).length * 5; } : () => 0) });
}

export const tests = [
  {
    name: 'uiwin cascade: a window with nothing under it stays exactly where it was',
    fn() {
      for (const [LW, LH] of LAYERS) {
        const o = designOrigin(LW, LH), bounds = { x: 2 - o.x, y: 2 - o.y, w: LW - 4, h: LH - 4 };
        eq(JSON.stringify(cascadeSpot(menuRect('quests'), [], bounds)), JSON.stringify({ x: 0, y: 0 }), `alone ${LW}x${LH}`);
        eq(JSON.stringify(cascadeSpot(menuRect('character'), [BAGS], bounds)), JSON.stringify({ x: 0, y: 0 }), `Character beside Bags ${LW}x${LH}`);
      }
    },
  },
  {
    name: 'uiwin cascade: every window opened over Bags or Character leaves the older one\'s close box and title in sight, inside the layer',
    fn() {
      for (const [LW, LH] of LAYERS) {
        const o = designOrigin(LW, LH), bounds = { x: 2 - o.x, y: 2 - o.y, w: LW - 4, h: LH - 4 };
        for (const opened of [['bags'], ['character'], ['character', 'bags']]) {
          for (const id of ['quests', 'map', 'menu', 'talents', 'help']) {
            const base = rectOf(id);
            const { spot: d, moves } = cascadePlace(base, opened.map((k) => ({ id: k, rect: rectOf(k) })), bounds);
            const r = { ...base, x: base.x + d.x, y: base.y + d.y };
            const others = opened.map((k) => { const w = rectOf(k), mv = moves[k] || { x: 0, y: 0 }; return { ...w, x: w.x + mv.x, y: w.y + mv.y }; });
            for (const w of others) assert(w.x >= bounds.x && w.y >= bounds.y && w.x + w.w <= bounds.x + bounds.w && w.y + w.h <= bounds.y + bounds.h, `an older window stays inside the layer`);
            for (let i = 0; i < others.length; i++) for (let j = i + 1; j < others.length; j++) assert(!hit(others[i], others[j]), `older windows still clear of each other: ${opened}`);
            const tag = `${id} over ${opened.join('+')} at ${LW}x${LH}`;
            assert(r.x >= bounds.x && r.y >= bounds.y && r.x + r.w <= bounds.x + bounds.w && r.y + r.h <= bounds.y + bounds.h, `inside the layer: ${tag} ${JSON.stringify(r)}`);
            assert(Number.isInteger(d.x) && Number.isInteger(d.y), `whole px: ${tag}`);
            for (const w of others) {
              const title = { x: w.x, y: w.y, w: w.w, h: 22 }, close = { x: w.x + w.w - 26, y: w.y, w: 26, h: 22 };
              assert(area(r, w) < w.w * w.h, `${tag}: not fully hidden`);
              // where there is room (not a 640x360 layer: there the 560 px map over Character and Bags has nowhere to
              // go that clears both), the close box and most of the title bar too
              if (LW >= 800) assert(!hit(r, close), `${tag}: the older window's close box stays in sight ${JSON.stringify(r)}`);
              if (LW >= 800) assert(area(r, title) * 2 <= title.w * title.h, `${tag}: most of the title bar stays in sight ${JSON.stringify(r)}`);
            }
          }
        }
      }
    },
  },
  {
    name: 'uiwin cascade: Bags then the Quest Log at 1600x900 (look-dev row 15) side by side, Bags not covered at all',
    fn() {
      const [LW, LH] = [800, 450];   // 1600x900 at 2 device px per HUD px
      const o = designOrigin(LW, LH), bounds = { x: 2 - o.x, y: 2 - o.y, w: LW - 4, h: LH - 4 };
      const q = menuRect('quests');
      const { spot, moves } = cascadePlace(q, [{ id: 'bags', rect: BAGS }], bounds);
      const qr = { ...q, x: q.x + spot.x, y: q.y + spot.y }, m = moves.bags || { x: 0, y: 0 }, br = { ...BAGS, x: BAGS.x + m.x, y: BAGS.y + m.y };
      eq(area(qr, br), 0, `no overlap ${JSON.stringify({ qr, br })}`);
      for (const r of [qr, br]) assert(r.x >= bounds.x && r.y >= bounds.y && r.x + r.w <= bounds.x + bounds.w && r.y + r.h <= bounds.y + bounds.h, `inside the layer ${JSON.stringify(r)}`);
      // and opened the other way round: Bags goes beside the open log
      const p2 = cascadePlace(BAGS, [{ id: 'quests', rect: q }], bounds);
      const m2 = p2.moves.quests || { x: 0, y: 0 };
      eq(area({ ...BAGS, x: BAGS.x + p2.spot.x, y: BAGS.y + p2.spot.y }, { ...q, x: q.x + m2.x, y: q.y + m2.y }), 0, 'Bags opened second: no overlap either');
      // with the HUD boxes (your frame, the minimap: desktopLayout at 800x450, in design px) it keeps off your frame too
      const D = hudLayout({ touch: false, W: LW, H: LH });
      const soft = [D.player, { x: D.minimap.x, y: D.zoneLabel.y, w: D.minimap.w, h: D.minimap.y + D.minimap.h - D.zoneLabel.y }].map((r) => ({ ...r, x: r.x - o.x, y: r.y - o.y }));
      const p3 = cascadePlace(q, [{ id: 'bags', rect: BAGS }], bounds, soft);
      const q3 = { ...q, x: q.x + p3.spot.x, y: q.y + p3.spot.y }, m3 = p3.moves.bags || { x: 0, y: 0 };
      eq(area(q3, { ...BAGS, x: BAGS.x + m3.x, y: BAGS.y + m3.y }), 0, 'still no overlap');
      for (const h of soft) eq(area(q3, h), 0, `the Quest Log keeps off ${JSON.stringify(h)}`);
      // a window with nothing under it moves nothing
      eq(JSON.stringify(cascadePlace(menuRect('character'), [{ id: 'bags', rect: BAGS }], bounds)), JSON.stringify({ spot: { x: 0, y: 0 }, moves: {} }), 'Character beside Bags: nothing moves');
    },
  },
  {
    name: 'uiwin cascade: ui.js draws desktop windows in the order opened through placedWindows, a press brings one forward',
    fn() {
      const src = fs.readFileSync(path.join(ROOT, 'src', 'ui', 'ui.js'), 'utf8');
      // wintome: the windows draw on `wc`, the Grand tome hi-res layer (the HUD layer's ctx in Classic)
      assert(/placedWindows\((ctx|wc), env, L, regions, \[\.\.\.st\.open\]\.filter\(\(id\) => win\[id\]\), win\);/.test(src), 'open order, placed');
      assert(src.includes('cascadePlace(box, olders, bounds, hudSoft)'), 'placed with cascadePlace, clear of the HUD where cheap');
      assert(src.includes('st.open.delete(r.win); st.open.add(r.win);'), 'a press raises the window');
      assert(/if \(!st\.open\.has\(k\)\) \{ delete st\.winOff\[k\]; delete st\.winBox\[k\]; \}/.test(src), 'a closed window forgets its spot');
    },
  },
  {
    name: 'uiwin empty Quest Log: the list column says "No quests yet." (plain and skinned windows), no em dash',
    fn() {
      eq(QUEST_EMPTY, 'No quests yet.');
      for (const draw of ['plain', 'skin']) {
        const texts = [];
        const env = { g: stubG(texts), L: { minHit: 15, touch: false } };
        const sk = new Proxy({}, { get: (_, k) => (k === 'C' ? new Proxy({}, { get: () => '#000' }) : () => 0) });
        const st = {}, regions = [], act = { close() {} };
        if (draw === 'plain') drawQuestLog({}, env, { quests: [] }, st, regions, act);
        else drawQuestLogSkin({}, env, { quests: [] }, st, regions, act, sk);
        const r = menuRect('quests');
        const line = texts.find((t) => t.s === 'No quests yet.');
        assert(line, `${draw}: the line is drawn (${texts.map((t) => t.s).join(' | ')})`);
        assert(line.x >= r.x + 8 && line.x < r.x + 8 + 170 && line.y > r.y + 20 && line.y < r.y + 60, `${draw}: at the top of the list column ${JSON.stringify(line)}`);
        assert(!texts.some((t) => t.s.includes(String.fromCharCode(0x2014))), `${draw}: no em dash`);
      }
    },
  },
  {
    name: 'uiwin phone tray: one tray button on the top edge, its seven buttons open in rows under it, 44 css px, clear of the right-hand column and the thumbs',
    fn() {
      const cases = [[844, 390, 3, {}], [844, 390, 3, { l: 141, r: 141, b: 63 }], [844, 390, 2, {}], [932, 430, 3, { l: 177, r: 177, b: 63 }], [667, 375, 2, {}], [915, 412, 2.625, {}], [1280, 720, 2, {}]];
      for (const [w, h, dpr, inset] of cases) {
        const L = layoutFor(Math.round(w * dpr), Math.round(h * dpr), 1.5, { touch: true, hud: 'big', dpr, inset });
        const css = L.base / dpr;
        const T = hudLayout({ touch: true, minHit: hitPx(css), W: L.hudW, H: L.hudH });
        const tag = `${w}x${h}@${dpr}${inset.l ? ' notch' : ''}`;
        assert(T.menuTray && T.menuTray.y <= 4, `a tray button on the top edge ${tag}`);
        assert(Math.min(T.menuTray.w, T.menuTray.h) * css >= 44 - 1e-9, `tray is 44 css px ${tag}`);
        eq(JSON.stringify(T.menuBar.map((b) => b.id)), JSON.stringify(MENU_IDS), `all seven in the tray ${tag}`);
        for (const b of T.menuBar) {
          assert(b.y >= T.menuTray.y + T.menuTray.h, `${b.id} opens under the tray ${tag}`);
          assert(Math.min(b.w, b.h) * css >= 44 - 1e-9, `${b.id} 44 css px ${tag}`);
          assert(b.x >= 0 && b.y >= 0 && b.x + b.w <= L.hudW && b.y + b.h <= L.hudH, `${b.id} on screen ${tag}`);
        }
        const keep = [T.menuTray, ...T.menuBar, ...T.cluster, ...T.mapBtns, T.minimap, T.zoneLabel, T.player, T.target, T.tracker.header];
        for (let i = 0; i < keep.length; i++) for (let j = i + 1; j < keep.length; j++) assert(!hit(keep[i], keep[j]), `${keep[i].id || i} overlaps ${keep[j].id || j} ${tag}`);
        // the top edge: only the frames, the tray and the minimap (the seven took 6 more button widths)
        const freeTop = T.minimap.x - (T.menuTray.x + T.menuTray.w);
        assert(freeTop >= 6 * T.minHit, `the top edge is free for play ${tag} (${freeTop} px)`);
      }
      // a narrow screen wraps the row rather than run into the minimap
      const row = trayRow(MENU_IDS, { x: 160, y: 2, w: 30, h: 30 }, 30, [{ x: 280, y: 0, w: 100, h: 100 }]);
      assert(row.every((b) => b.x + b.w <= 280) && new Set(row.map((b) => b.y)).size > 1, 'wraps to rows');
    },
  },
  {
    name: 'uiwin phone tray: folded it draws one button (no menu buttons to hit), open it draws all seven; ui.js toggles and folds it',
    fn() {
      const texts = [];
      const hud = createHud({ g: stubG(texts), charArt: {}, mapBook: {} });
      const L = hudLayout({ touch: true, minHit: 30, W: 562, H: 260 });
      const folded = [];
      hud.menuBar({}, L, { trayOpen: false, openMenu: null }, folded);
      eq(JSON.stringify(folded.map((r) => r.kind)), JSON.stringify(['menu_tray']), 'folded: the tray only');
      const open = [];
      hud.menuBar({}, L, { trayOpen: true, openMenu: null }, open);
      eq(open.filter((r) => r.kind === 'menu_button').length, 7, 'open: seven buttons');
      eq(open[0].kind, 'menu_tray', 'the tray stays to fold it again');
      const desk = [];
      hud.menuBar({}, hudLayout({ touch: false }), { trayOpen: false }, desk);
      eq(desk.length, 0, 'desktop has no tray or top buttons');
      const src = fs.readFileSync(path.join(ROOT, 'src', 'ui', 'ui.js'), 'utf8');
      assert(src.includes("case 'menu_tray': st.trayOpen = !st.trayOpen; return true;"), 'the tray toggles');
      assert(src.includes("case 'menu_button': st.trayOpen = false; act.toggle(r.id); return true;"), 'picking a button folds it');
      assert(src.includes("if (st.trayOpen && !(r && (r.kind === 'menu_tray' || r.kind === 'menu_button'))) st.trayOpen = false;"), 'a press elsewhere folds it');
    },
  },
];
