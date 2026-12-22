// hudmove (2026-12-21): the player's own HUD layout (src/ui/hud_move.js, hud_edit.js, hud_layer.js). Untouched, the layout
// is the designed one (the same object); a changed piece stays whole on the screen at every size, keeps its screen edge
// when the window changes, phone buttons never go under 44 css px, and unreadable saved data is the default layout.
import { hudPieces, applyHud, cleanLayouts, cleanProfile, emptyProfile, isEmptyProfile, entryAt, placePiece, sizeStep, profileKey, pieceScale, groupScale, ALL_MIN, ALL_MAX } from '../../src/ui/hud_move.js';
import { createHudEdit } from '../../src/ui/hud_edit.js';
import { createPieceLayer } from '../../src/ui/hud_layer.js';
import { createTomeHud } from '../../src/ui/tome/hud_tome.js';
import { hudLayout } from '../../src/ui/layout.js';
import { tomeLayout } from '../../src/ui/tome/layout.js';
import { DEFAULT_OPTIONS, loadOptions } from '../../src/ui/save.js';

const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
const near = (a, b, e, m) => assert(Math.abs(a - b) <= e, `${m}: ${a} vs ${b}`);
const inside = (r, W, H) => r.x >= -0.01 && r.y >= -0.01 && r.x + r.w <= W + 0.01 && r.y + r.h <= H + 0.01;
const hit = (a, b) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
const SIZES = [
  ['1920x1080', { W: 640, H: 360, cssPerHud: 3 }], ['1280x800', { W: 640, H: 400, cssPerHud: 2 }], ['2560x1440', { W: 640, H: 360, cssPerHud: 4 }], ['1500x900', { W: 750, H: 450, cssPerHud: 2 }],
  ['844x390', { touch: true, W: 506, H: 234, cssPerHud: 5 / 3, minHit: 27 }], ['390x844', { touch: true, W: 234, H: 506, cssPerHud: 5 / 3, minHit: 27 }], ['667x375', { touch: true, W: 400, H: 225, cssPerHud: 5 / 3, minHit: 27 }],
];
const make = (style, a, all = 1) => (style === 'tome' ? tomeLayout({ ...a, scale: a.touch ? Math.max(1, all) : all }) : hudLayout(a));
const each = (fn) => { for (const style of ['tome', 'pixel']) for (const [name, a] of SIZES) fn(`${style} ${name}`, style, a); };
const fakeG = { frame: () => [0, 0, 24, 24], iconSrc: () => null, big: false, lh: 11, textW: (s) => String(s).length * 5, clip: (s) => s, ls: (n) => n, mid: (n) => n, scrim() {}, rect() {}, outline() {}, text() {}, window() {} };

export const tests = [
  {
    name: 'hudmove: nothing changed is the designed layout, the very same object',
    fn() {
      assert(DEFAULT_OPTIONS.hudLayout === null, 'the default is not empty');
      each((n, style, a) => { const L = make(style, a); assert(applyHud(L, emptyProfile()) === L, `${n}: a new layout for nothing`); assert(applyHud(L, cleanLayouts(null)[profileKey(a.touch, style === 'tome')]) === L, n); });
    },
  },
  {
    name: 'hudmove: every piece starts on the screen, with the bar, frames, map, quests, chat, buffs and XP bar among them',
    fn() {
      each((n, style, a) => {
        const L = make(style, a), list = hudPieces(L), ids = list.map((p) => p.id);
        for (const id of ['player', 'buffs', 'party', 'target', 'minimap', 'quest', 'bar', 'cast', 'xp', 'chat', 'menu']) assert(ids.includes(id) || (id === 'menu' && !a.touch), `${n}: no ${id}`);
        assert(new Set(ids).size === ids.length, `${n}: a piece twice`);
        for (const p of list) assert(p.box.w > 0 && p.box.h > 0 && Number.isFinite(p.box.x + p.box.y), `${n}: ${p.id} box`);
      });
    },
  },
  {
    name: 'hudmove: dropped anywhere, at any size, a piece is whole on the screen, and on every other window and a turned phone',
    fn() {
      each((n, style, a) => {
        const L = make(style, a), group = SIZES.filter(([, b]) => !!b.touch === !!a.touch);
        for (const p of hudPieces(L)) for (const own of [0.7, 1, 1.5]) for (const [fx, fy] of [[-1, -1], [0.5, 0.5], [2, 2], [0, 2], [0.9, 0.1]]) {
          const e = entryAt(p, fx * L.W, fy * L.H, own, 1, L);
          assert(inside(placePiece(p, e, 1, L), L.W, L.H), `${n}: ${p.id} off at ${fx},${fy}`);
          const P = cleanProfile({ all: 1, p: { [p.id]: e } });
          for (const [n2, b] of group) { const L2 = make(style, b), A = applyHud(L2, P); assert(inside(A.boxes[p.id], L2.W, L2.H), `${n}: ${p.id} from ${n} is off ${n2}: ${JSON.stringify(A.boxes[p.id])}`); }
        }
      });
    },
  },
  {
    name: 'hudmove: a piece lands where it was dropped, and keeps its edge when the window grows',
    fn() {
      const L = make('pixel', SIZES[0][1]), p = hudPieces(L).find((x) => x.id === 'player');
      const q = placePiece(p, entryAt(p, 300, 100, 1.2, 1, L), 1, L);
      near(q.x, 300, 0.02, 'x'); near(q.y, 100, 0.02, 'y'); near(q.s, 1.2, 1e-9, 'size');
      const e = entryAt(p, L.W - p.box.w - 10, L.H - p.box.h - 20, 1, 1, L);
      assert(e.h === 'r' && e.v === 'b', `edge ${e.h}${e.v}`);
      const L2 = make('pixel', SIZES[3][1]), q2 = placePiece(hudPieces(L2).find((x) => x.id === 'player'), e, 1, L2);
      near(L2.W - q2.x - q2.w, 10, 0.02, 'right edge'); near(L2.H - q2.y - q2.h, 20, 0.02, 'bottom edge');
    },
  },
  {
    name: 'hudmove: the fields and hit boxes other modules read follow the piece (bar slots, minimap, phone buttons)',
    fn() {
      each((n, style, a) => {
        const L = make(style, a), p = hudPieces(L).find((x) => x.id === 'bar'), A = applyHud(L, cleanProfile({ p: { bar: entryAt(p, 10, 10, 1, 1, L) } }));
        const slots = (o) => (a.touch ? o.cluster.filter((b) => b.slot) : o.bar), dx = A.boxes.bar.x - p.box.x, dy = A.boxes.bar.y - p.box.y;
        assert(slots(A).length === 8 && A.base.player === L.player, n);
        slots(A).forEach((s, i) => { near(s.x, slots(L)[i].x + dx, 0.6, `${n} slot x`); near(s.y, slots(L)[i].y + dy, 0.6, `${n} slot y`); assert(inside(s, L.W, L.H), `${n}: slot off`); });
        assert(A.barTop > L.H * 0.5, `${n}: a bar at the top must not push the panels off (barTop ${A.barTop})`);
        if (A.promptY != null) assert(A.promptY > L.H * 0.29, `${n}: promptY`);
      });
    },
  },
  {
    name: 'hudmove: phone buttons never go under 44 css px, whatever is asked',
    fn() {
      for (const style of ['tome', 'pixel']) for (const [n, a] of SIZES.filter(([, b]) => b.touch)) for (const all of [ALL_MIN, 1, ALL_MAX]) {
        const L = make(style, a, all), ids = hudPieces(L).map((p) => p.id);
        const A = applyHud(L, cleanProfile({ all, p: Object.fromEntries(ids.map((id) => [id, { s: 0.7 }])) }));
        for (const b of [...A.cluster, ...A.mapBtns, A.mountBtn, A.menuTray, ...A.menuBar, ...(A.chatBtn ? [A.chatBtn] : [])]) assert(Math.min(b.w, b.h) * a.cssPerHud >= 43.99, `${style} ${n} all ${all}: ${b.id || 'button'} ${b.w * a.cssPerHud} css px`);
        for (const b of A.menuBar) assert(inside(b, L.W, L.H), `${style} ${n}: menu button off the screen`);
      }
    },
  },
  {
    name: 'hudmove: a moved menu button opens its rows on the screen from every corner',
    fn() {
      for (const style of ['tome', 'pixel']) for (const [n, a] of SIZES.filter(([, b]) => b.touch)) {
        const L = make(style, a), p = hudPieces(L).find((x) => x.id === 'menu');
        for (const [x, y] of [[0, 0], [L.W, 0], [0, L.H], [L.W, L.H], [L.W / 2, L.H / 2]]) {
          const A = applyHud(L, cleanProfile({ p: { menu: entryAt(p, x, y, 1.5, 1, L) } }));
          for (const b of A.menuBar) assert(inside(b, L.W, L.H), `${style} ${n}: from ${x},${y} ${JSON.stringify(b)}`);
          for (let i = 0; i < 7; i++) for (let j = i + 1; j < 7; j++) assert(!hit(A.menuBar[i], A.menuBar[j]), `${style} ${n}: menu buttons overlap`);
        }
      }
    },
  },
  {
    name: 'hudmove: Whole HUD from smallest to largest keeps everything on the screen and brings no new overlap of buttons, bar and frames',
    fn() {
      const main = ['player', 'minimap', 'mapbtns', 'bar', 'orbs', 'acts', 'menu', 'chatbtn'];
      each((n, style, a) => {
        for (const all of [ALL_MIN, 0.85, 0.95, 1.1, ALL_MAX]) {
          if (style === 'pixel' && a.touch && a.W < a.H && all > 1) continue;   // the pixel HUD on an upright phone has no room to grow
          const L = make(style, a, all), A = applyHud(L, cleanProfile({ all })), list = hudPieces(L);
          const box = Object.fromEntries(list.map((p) => [p.id, A.boxes ? A.boxes[p.id] : p.box]));
          const L1 = make(style, a), box1 = Object.fromEntries(hudPieces(L1).map((p) => [p.id, p.box]));
          for (const id of Object.keys(box)) if (id !== 'quest' && inside(box1[id], L1.W, L1.H)) assert(inside(box[id], L.W, L.H), `${n} all ${all}: ${id} off ${JSON.stringify(box[id])}`);
          for (let i = 0; i < main.length; i++) for (let j = i + 1; j < main.length; j++) {
            const [p, q] = [main[i], main[j]];
            if (box[p] && box[q] && !hit(box1[p], box1[q])) assert(!hit(box[p], box[q]), `${n} all ${all}: ${p} runs into ${q}`);
          }
        }
      });
    },
  },
  {
    name: 'hudmove: unreadable or old saved data falls back to the designed layout; good parts of a bad profile are kept',
    fn() {
      for (const bad of [null, undefined, 7, 'x', [], {}, { v: 9, pc: { all: 1.2 } }, { v: 1, pc: 'no', phone: [1] }, { v: 1, pc: { all: 'big', p: { bar: null, nope: { s: 1.2 }, chat: { s: NaN }, xp: { h: 'z', v: 't', x: 1, y: 1 }, cast: { h: 'l', v: 't', x: Infinity, y: 0 } } } }]) {
        const c = cleanLayouts(bad);
        for (const k of ['pc', 'phone', 'pc_pixel', 'phone_pixel']) assert(isEmptyProfile(c[k]), `${JSON.stringify(bad)} left ${k} ${JSON.stringify(c[k])}`);
      }
      const c = cleanLayouts({ v: 1, pc: { all: 5, p: { bar: { s: 99 }, chat: { s: 1.2, h: 'l', v: 'b', x: 1e9, y: 3 } } } }).pc;
      assert(c.all === ALL_MAX && c.p.bar.s === 1.5 && c.p.chat.x === 9999, JSON.stringify(c));
      const store = { getItem: () => JSON.stringify({ v: 1, hudLayout: 'broken', music: 0.2 }) }, o = loadOptions(store);
      assert(o.music === 0.2 && isEmptyProfile(cleanLayouts(o.hudLayout).pc), 'options with a broken layout did not load');
    },
  },
  {
    name: 'hudmove: the editor drags, snaps, resizes, resets, cancels and saves, PC and phone apart; a fight closes it with the changes kept',
    fn() {
      let stored = null, said = null, key = 'pc';
      const e = createHudEdit({ g: fakeG, toast: (t) => { said = t; }, opts: () => ({}), key: () => key, saved: () => cleanLayouts(stored), save: (v) => { stored = v; } });
      const L0 = make('tome', SIZES[0][1]);
      const tick = (L = L0) => { e.frame({ L: applyHud(L, e.draft), busy: null }); if (e.on) e.drawPanel({}, regs = []); };
      let regs = [];
      const press = (label) => { const r = regs.find((x) => x.label === `hudedit:${label}`); assert(r, `no ${label}`); e.down({ x: r.rect.x + r.rect.w / 2, y: r.rect.y + r.rect.h / 2 }); e.up(); if (e.on) tick(); };
      e.open(); tick();
      const b0 = e.boxes.chat, at = { x: b0.x + 5, y: b0.y + 5 };
      e.down(at); e.up(); tick(); assert(e.selected === 'chat' && isEmptyProfile(e.draft), 'a press alone moved it');
      e.down(at); e.move({ x: at.x + 60, y: at.y - 40 }); e.up(); tick();
      near(e.boxes.chat.x, b0.x + 60, 0.1, 'drag x'); near(e.boxes.chat.y, b0.y - 40, 0.1, 'drag y');
      e.down({ x: e.boxes.chat.x + 5, y: e.boxes.chat.y + 5 }); e.move({ x: 7, y: 150 }); e.up(); tick(); near(e.boxes.chat.x, 0, 0.01, 'snaps to the edge');
      press('piece:plus'); assert(e.draft.p.chat.s === 1.05, JSON.stringify(e.draft)); press('piece:minus'); assert(!e.draft.p.chat.s, 'back to 100%');
      const h = e.handleRect(), b1 = e.boxes.chat; e.down({ x: h.x + h.w / 2, y: h.y + h.h / 2 }); e.move({ x: h.x + h.w / 2 + b1.w * 0.2, y: h.y + h.h / 2 + (h.y > b1.y ? 1 : -1) * b1.h * 0.2 }); e.up(); tick();
      near(e.draft.p.chat.s, 1.2, 0.051, 'corner drag');
      press('piece:reset'); assert(isEmptyProfile(e.draft), 'Reset piece');
      press('all:plus'); assert(e.draft.all === 1.05, 'Whole HUD'); press('done');
      assert(!e.on && stored.pc.all === 1.05 && isEmptyProfile(stored.phone), JSON.stringify(stored));
      e.open(); tick(); press('all:reset'); assert(isEmptyProfile(e.draft), 'Reset all'); press('cancel'); assert(stored.pc.all === 1.05, 'Cancel kept a change');
      e.open(); tick(); press('all:minus'); e.frame({ L: L0, busy: 'fight' }); assert(!e.on && stored === null && said, 'a fight: closed, saved (back to nothing changed)');
      key = 'phone'; const LP = make('tome', SIZES[4][1]); e.open(); tick(LP); const w = regs.find((r) => r.id === 'hud_edit').rect; e.down({ x: w.x + 20, y: w.y + 4 }); e.move({ x: 20, y: 4 }); e.up(); tick(LP); const o = e.boxes.orbs; e.down({ x: o.x + 5, y: o.y + 5 }); e.move({ x: o.x + 5, y: 60 }); e.up(); tick(LP); e.close(true);
      assert(stored.phone.p.orbs && isEmptyProfile(stored.pc), JSON.stringify(stored));
      const tray = hudPieces(LP).find((p) => p.id === 'menu'); assert(sizeStep(tray, 1, -5, 1, LP) === 1, 'the menu button got smaller than a finger');
    },
  },
  {
    name: 'hudmove: the tome frame sends its regions to the moved boxes; the pixel layer carries a piece and its regions',
    fn() {
      const L = make('tome', SIZES[0][1]), list = hudPieces(L), at = (id, x, y, s = 1) => entryAt(list.find((p) => p.id === id), x, y, s, 1, L);
      const A = applyHud(L, cleanProfile({ p: { bar: at('bar', 60, 100, 0.8), minimap: at('minimap', 5, 200) } }));
      const slot = (i) => ({ slot: i + 1, ability: `a${i}`, icon: 'x', cdLeft: 0, usable: true, inRange: true });
      const m = { player: { name: 'Wren', level: 2, cls: 'warden', hp: 1, hpMax: 2 }, bar: [0, 1, 2, 3, 4, 5, 6, 7].map(slot), tracked: [], quests: [], myAuras: [], party: [], minimap: { zone: 'z', x: 1, y: 1 }, bag: { items: [] } };
      const regs = createTomeHud({ g: fakeG }).frame(m, A, { now: 0, open: new Set() }, { log: [] });
      for (const r of regs.filter((o) => o.kind === 'slot')) { const b = A.bar[r.slot - 1]; near(r.rect.x, b.x, 0.01, 'slot x'); near(r.rect.w, b.w, 0.01, 'slot w'); assert(b.x >= A.boxes.bar.x - 0.01, 'slot out of the piece'); }
      near(regs.find((o) => o.kind === 'minimap').rect.x, A.minimap.x, 0.01, 'minimap');
      const layer = createPieceLayer(), ops = []; layer.begin(A, null, 0, 0);
      const out = []; layer.piece('bar', { save() {}, restore() {}, translate: (x, y) => ops.push([x, y]), scale: (s) => ops.push(s) }, out, (c, L1) => { assert(L1 === A.base, 'the plain layout'); out.push({ rect: L1.bar[0], kind: 'slot' }); });
      near(out[0].rect.x, A.bar[0].x, 0.01, 'layer region'); assert(ops.length === 2, 'not carried');
    },
  },
];
