// Lane peydoor (Scott 2026-12-23, "go go go"): the Grand tome HUD's two new pieces. The phone's round Dash button beside
// the horseshoe (its cooldown sweep), and the Leave dungeon plate by the minimap, shown only in a dungeon or cave; in a
// fight the 3 s channel fills the plate and a press on it cancels. Both are pieces the Edit HUD (hudmove) can move.
// The same sizes hudgrand checks (phones down to 375 x 667 and 667 x 375).
import { tomeLayout } from '../../src/ui/tome/layout.js';
import { createTomeHud } from '../../src/ui/tome/hud_tome.js';
import { hudPieces, applyHud, cleanProfile, entryAt } from '../../src/ui/hud_move.js';
import { SIZES } from './hudgrand.test.mjs';
import { createDelveUI } from '../../src/ui/delve_ui.js';
import { createWorld } from '../../src/sim/world.js';
import { buildContent } from '../../src/data/maps/index.js';
import { TILE, SUB } from '../../src/sim/constants.js';

const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
const hit = (a, b) => a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01;
const inside = (r, W, H) => r.x >= -0.01 && r.y >= -0.01 && r.x + r.w <= W + 0.01 && r.y + r.h <= H + 0.01;
const fakeG = { frame: () => [0, 0, 24, 24], iconSrc: () => null };
function model(zone = { name: 'Tarn Hollow', kind: 'cave' }, extra = {}) {
  return {
    tick: 1000,
    player: { id: 1, name: 'Peyton', level: 20, cls: 'warden', clsName: 'Warden', hp: 300, hpMax: 400, res: { kind: 'resolve', cur: 40, max: 100, frac: 0.4 }, xp: 10, xpToLevel: 100, inCombat: false, mounts: ['horse'], dashAt: 0, leaving: null, ...extra },
    target: null, party: [], myAuras: [], bar: [], tracked: [], quests: [], selectedQuest: null, zone, minimap: { zone: 'z', x: 160, y: 160, markers: [] }, bag: { items: [] }, castBar: null,
  };
}
const top = (regions, x, y) => { for (let i = regions.length - 1; i >= 0; i--) { const r = regions[i].rect; if (x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h) return regions[i]; } return null; };
const mid = (r) => [r.x + r.w / 2, r.y + r.h / 2];

export const tests = [
  {
    name: 'peydoor hud: Dash and Leave sit on the screen, at least 44 css px on a phone, clear of every button, frame, the open chat and the map\'s side buttons',
    fn() {
      for (const [name, a] of SIZES) {
        const L = tomeLayout(a), d = L.tome.d, DW = L.tome.DW, DH = L.tome.DH;
        const mine = L.touch ? [['dash', d.dash], ['leave', d.leave]] : [['leave', d.leave]];
        for (const [n, r] of mine) {
          assert(inside(r, DW, DH), `${name}: ${n} off screen`);
          if (L.touch) assert(Math.min(r.w, r.h) >= 43.9, `${name}: ${n} is ${r.w}x${r.h} css`);
        }
        const others = [['player', d.player], ['target', d.target], ['tcast', d.tcast], ['minimap', d.mm], ['ribbon', d.ribbon], ['orbL', d.orbL], ['orbR', d.orbR], ['quest', { ...d.quest, h: 40 }], ['cast', d.cast]];
        for (let i = 0; i < 3; i++) others.push([`party${i}`, d.party(i)]);
        if (L.touch) others.push(['skills', d.skills], ['tray', d.tray], ['chatBtn', d.chatBtn], ['mount', d.mount], ['chat panel', d.chat], ...d.acts.map((b) => [b.id, b]), ...d.mapBtns.map((b) => [b.id, b]), ...d.menu.map((b) => [`menu:${b.id}`, b]));
        else {
          const side = { x: (L.minimap.x - 17) / L.tome.k, y: L.minimap.y / L.tome.k, w: 17 / L.tome.k, h: L.minimap.h / L.tome.k };   // the book, glyph and tracking buttons (HUD px)
          others.push(['book', d.book], ['chat', d.chat], ['loot', d.loot], ['map side buttons', side], ...d.micro.map((b) => [`micro:${b.id}`, b]));
        }
        for (const [n, r] of mine) for (const [o, q] of others) assert(!hit(r, q), `${name}: ${n} overlaps ${o} ${JSON.stringify(r)} ${JSON.stringify(q)}`);
        if (L.touch) assert(!hit(d.dash, d.leave), `${name}: dash and leave`);
      }
    },
  },
  {
    name: 'peydoor hud: the Leave plate is there only in a dungeon or cave, says which, and a press leaves (or cancels the channel)',
    fn() {
      const tome = createTomeHud({ g: fakeG });
      for (const [name, a] of SIZES) {
        const L = tomeLayout(a), lb = L.leaveBtn;
        const calls = [];
        const act = { send() {}, leaveZone: (c) => calls.push(c) };
        const field = tome.frame(model({ name: 'Willowmere', kind: 'field' }), L, { now: 1, open: new Set() }, { act });
        assert(!field.some((r) => r.id === 'leave'), `${name}: a Leave plate in the open world`);
        for (const kind of ['dungeon', 'cave']) {
          const regs = tome.frame(model({ name: 'X', kind }), L, { now: 1, open: new Set() }, { act, leaveKey: 'O' });
          const r = top(regs, ...mid(lb));
          assert(r && r.id === 'leave' && r.on, `${name} ${kind}: the plate is not the top region at its middle (${r && (r.id || r.kind)})`);
          assert(r.tip.title === (kind === 'cave' ? 'Leave cave' : 'Leave dungeon'), `${name}: ${r.tip.title}`);
          r.on();
        }
        assert(calls.length === 2 && calls.every((c) => c === false), `${name}: a press leaves ${JSON.stringify(calls)}`);
        // in the channel: the same plate cancels
        const regs = tome.frame(model({ name: 'X', kind: 'dungeon' }, { inCombat: true, leaving: { start: 990, end: 1050 } }), L, { now: 1, open: new Set() }, { act });
        const r = top(regs, ...mid(lb));
        assert(r && r.label === 'leave_cancel' && r.tip.title === 'Cancel', `${name}: no Cancel in the channel`);
        r.on(); assert(calls[2] === true, `${name}: the press cancels`);
        const dead = tome.frame(model({ name: 'X', kind: 'dungeon' }, { dead: true }), L, { now: 1, open: new Set() }, { act });
        assert(!dead.some((x) => x.id === 'leave'), `${name}: no plate while dead`);
      }
    },
  },
  {
    name: 'peydoor hud: the phone\'s Dash button is a region of its own (the UI sends the dash), on PC there is none (Space)',
    fn() {
      const tome = createTomeHud({ g: fakeG });
      for (const [name, a] of SIZES) {
        const L = tomeLayout(a);
        const regs = tome.frame(model({ name: 'W', kind: 'field' }, { dashAt: 1060 }), L, { now: 1, open: new Set() }, { act: { send() {} } });
        if (!L.touch) { assert(!regs.some((r) => r.kind === 'dash') && !L.dashBtn, `${name}: a Dash button on PC`); continue; }
        const r = top(regs, ...mid(L.dashBtn));
        assert(r && r.kind === 'dash', `${name}: the Dash button answers ${r && r.kind}`);
      }
    },
  },
  {
    name: 'peydoor hud: Edit HUD lists Dash and Leave dungeon, and moving them moves their regions',
    fn() {
      const tome = createTomeHud({ g: fakeG });
      for (const [name, a] of SIZES) {
        const L = tomeLayout(a), list = hudPieces(L), ids = list.map((p) => p.id);
        assert(ids.includes('leave'), `${name}: no leave piece`);
        if (L.touch) assert(ids.includes('dash'), `${name}: no dash piece`); else assert(!ids.includes('dash'), `${name}: a dash piece on PC`);
        for (const id of L.touch ? ['dash', 'leave'] : ['leave']) {
          const pc = list.find((p) => p.id === id);
          const A = applyHud(L, cleanProfile({ p: { [id]: entryAt(pc, L.W / 2 - pc.box.w / 2, L.H / 2 - pc.box.h / 2, 1, 1, L) } }));
          const box = A.boxes[id];
          assert(Math.abs(box.x + box.w / 2 - L.W / 2) < 1.5 && Math.abs(box.y + box.h / 2 - L.H / 2) < 1.5, `${name}: ${id} did not move to the middle ${JSON.stringify(box)}`);
          const regs = tome.frame(model({ name: 'X', kind: 'dungeon' }), A, { now: 1, open: new Set() }, { act: { send() {}, leaveZone() {} } });
          const r = top(regs, box.x + box.w / 2, box.y + box.h / 2);
          assert(r && (id === 'dash' ? r.kind === 'dash' : r.id === 'leave'), `${name}: moved ${id} answers ${r && (r.id || r.kind)}`);
          if (L.touch) assert(Math.min(box.w, box.h) * a.cssPerHud >= 43.9, `${name}: moved ${id} under 44 css`);
        }
      }
    },
  },
  {
    // the browser run (qa/integrate/peydoor.py, phone) found it: out of a cave she lands a tile from its door, inside the
    // door card's 3 tiles, and on a phone that card fills the screen and the stick cannot start under it
    name: 'peydoor hud: out of a cave, the door card does not come up over her (it still does when she walks up to the door)',
    fn() {
      const C = buildContent();
      const w = createWorld({ seed: 226, content: C });
      const id = w.addPlayer({ name: 'Peyton', cls: 'warden', level: 20, zone: 'world', x: 42, y: 48 });
      const p = w.get(id);
      const put = (zone, tx, ty) => { p.zone = zone; p.x = tx * TILE + TILE / 2; p.y = (ty + 1) * TILE - SUB; w.step(); };
      const g = new Proxy({ lh: 10, big: false }, { get: (t, k) => (k in t ? t[k] : k === 'wrap' ? (s) => [String(s)] : k === 'clip' ? (s) => s : k === 'textW' ? () => 10 : k === 'ls' ? (n) => n : () => {}) });
      const DV = createDelveUI({ g, st: {}, send: () => {}, toast: () => {}, act: {}, storage: { getItem: () => null, setItem: () => {} } });
      const L = { W: 375, H: 812, touch: true, minHit: 44 };
      const card = () => { const regions = []; const snap = w.snapshot(); DV.draw(null, L, regions, snap.hud[id], snap.entities.find((e) => e.id === id), C, false); return regions.some((r) => r.id === 'delve_door'); };
      put('world', 42, 48);
      assert(w.snapshot().hud[id].delve.door, 'the HUD has Tarn Hollow\'s door here');
      assert(card(), 'walking up to the door (or starting the game beside it): the card');
      const zid = w.internals.dungeons.enter(p, 'tarn_hollow');
      put(zid, 21, 29);
      assert(!card(), 'no card inside');
      put('world', 42, 48);
      assert(!card() && !DV.covers(), 'just out of the cave, a tile from its door: no card over her');
      assert(!card(), 'and not on the next frame either');
      put('world', 42, 56);
      assert(!card(), 'walked off');
      put('world', 42, 48);
      // peydoor2 (BACKLOG 238): on a phone the card is small now and clear of the stick (More opens the whole card)
      assert(card() && !DV.covers(), 'back up to the door later: the card again (a phone: the small card, not the whole screen)');
    },
  },
];
