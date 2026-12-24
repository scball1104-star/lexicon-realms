// descentfix1 (BACKLOG 219, the fix pass after the slice 1 verify):
//   1. the cards: a card that is not modal (the chest and keepsake cards, the floor chip and Walk out, the door button)
//      never sits over a HUD control or frame on a phone on its side, a phone upright or a PC; the door, landing and end
//      cards on a phone are truly modal (a blocker under them takes every press); a toast never covers the chest card;
//   2. the save gap: right after a reload (no lock in memory yet) the Heroes screen refuses to delete or restore over a
//      hero with a live stored run, and a stored run resumes only for the very hero it started from (a fingerprint), else
//      it ends with no write to any hero;
//   3. the door spot: with the door open, plain foes keep off a small ring round it and leave a hero standing there be.
// The game's own code runs here: createCharStore, the run flow, main.js specFor/saveState (through the descent harness), a
// real world with the real spawns, and descent_ui.js drawn with the real bitmap fonts' measures on the real HUD layouts.
import { assert, eq } from './_helpers.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWorld } from '../../src/sim/world.js';
import { CHAR_KEY } from '../../src/ui/save.js';
import { RUN_KEY, hidOf, heroFp, storedLiveRun } from '../../src/descent/run_store.js';
import { W_GONE } from '../../src/descent/flow.js';
import { C, cleanup, fakeStorage, game, realHero, charOf } from './_descent_harness.mjs';
import { createDescentUI, clearSpot, hudClear } from '../../src/ui/descent_ui.js';
import { tomeLayout } from '../../src/ui/tome/layout.js';
import { hudLayout, hitPx } from '../../src/ui/layout.js';
import { layoutFor } from '../../src/render/camera.js';
import { BitmapFont } from '../../src/core/font.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fontOf = (f) => new BitmapFont(JSON.parse(fs.readFileSync(path.join(here, '../../assets/ui', f), 'utf8')));
const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** A run going, then the tab closes: the storage as the next page load finds it. */
function liveRunDump() {
  const { dump, id } = realHero();
  const st = fakeStorage(dump);
  const G = game(st);
  G.enter(id);
  G.flow.go(); G.step(2);
  assert(G.flow.active, 'the run is live');
  return { dump: st.dump(), id };
}

// ---------------------------------------------------------------- the cards' geometry (a draw with the real fonts)
/** gfx.js's text half with the real font metrics (no canvas): what descent_ui.js measures with. */
function fakeG(big = false) {
  const font = fontOf('font.json'), large = fontOf('font_large.json');
  const useL = (flag) => flag !== 'small' && (!!flag || big);
  return {
    big, get lh() { return big ? 16 : 11; }, ls: (n) => (big ? n + 5 : n), mid: (n) => (big ? n + 2 : n),
    textW: (s, l = false) => (useL(l) ? large : font).measure(s),
    wrap: (s, w, l = false) => (useL(l) ? large : font).wrap(s, w),
    clip(s, w, l = false) { const f = useL(l) ? large : font; if (f.measure(s) <= w) return s; let t = s; while (t.length > 1 && f.measure(t + '..') > w) t = t.slice(0, -1); return t.trimEnd() + '..'; },
    window() {}, text() { return 0; }, scrim() {}, rect() {},
  };
}
/** The HUD's regions for a layout, as the Grand tome (hud_tome.js) or the classic HUD pushes them. */
function hudRegions(L, { target = true } = {}) {
  const out = [];
  const add = (r, kind, extra = {}) => { if (r && r.w > 0 && r.h > 0) out.push({ rect: { x: r.x, y: r.y, w: r.w, h: r.h }, kind, ...extra }); };
  add(L.player, 'player');
  if (target) add(L.target, 'target');
  add(L.minimap, 'minimap'); add(L.zoneLabel, 'button', { label: 'zone' });
  for (const b of L.mapBtns || []) add(b, 'button', { label: b.id });
  for (const b of L.cluster || []) add(b, b.slot ? 'slot' : b.id);
  for (const b of L.bar || []) add(b, 'slot');
  for (const b of L.micro || []) add(b, 'menu_button');
  add(L.menuTray, 'menu_tray'); add(L.chatBtn, 'button', { label: 'chat_toggle' });
  if (L.tome) {
    const { k, d } = L.tome, D = (r) => (r ? { x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k } : null);
    add(D(d.orbL), 'orb'); add(D(d.orbR), 'orb');
    if (!L.touch) { add(D(d.loot), 'button', { label: 'loot' }); add(D(d.chat), 'chat'); }
    add(D({ x: d.xp.x, y: d.xp.y - 4, w: d.xp.w, h: d.xp.h + 8 }), 'xp');
  }
  return out;
}
const SIZES = [
  // [tag, css w, css h, device pixel ratio, touch]
  ['phone on its side 667x375 @1', 667, 375, 1, true], ['phone on its side 667x375 @2', 667, 375, 2, true], ['phone on its side 667x375 @3', 667, 375, 3, true],
  ['phone upright 375x667 @2', 375, 667, 2, true], ['phone upright 375x667 @3', 375, 667, 3, true],
  ['PC 1600x900', 1600, 900, 1, false], ['PC 1280x720', 1280, 720, 1, false],
];
function layoutAt(w, h, dpr, touch, style = 'tome') {
  const lay = layoutFor(w * dpr, h * dpr, 1, { touch, hud: 'big', dpr, fill: !touch });
  const cph = lay.base / dpr;
  const o = { touch, W: lay.hudW, H: lay.hudH, minHit: touch ? hitPx(cph) : 15 };
  return style === 'tome' ? tomeLayout({ ...o, cssPerHud: cph }) : hudLayout(o);
}
const FINDS = [
  { kind: 'gear', item: 'gear_plate_head', name: 'Vital Helm of the Lantern', slot: 'head', inst: { rarity: 'magic', ilvl: 4 } },
  { kind: 'gear', item: 'gear_plate_hands', name: 'Gauntlets of the Long Unanswered Question', slot: 'hands', inst: { rarity: 'rare', ilvl: 17 } },
  { kind: 'keep', name: 'Cracked Ink Pot', text: 'Each skill has a 10% chance to give back 5% of your Mana, Focus or Resolve. At most once every 8 s.' },
];
/** One frame of the Descent UI over the HUD's regions. Returns the regions it pushed and the HUD's. */
function frame(L, { big = false, target = true, hud = null, card = null, door = false, open = false, me = {} } = {}) {
  const g = fakeG(big);
  const sent = [];
  const DU = createDescentUI({ g, send: (m) => sent.push(m), toast: () => {} });
  const D = { zone: 'world', x: 34, y: 109 };
  DU.setHooks({ on: () => true, door: D, tiles: 2, state: () => ({ carryMax: 2 }), go() {}, carryOn() {}, stop() {}, walkOut() {}, card: () => card, clearCard() {}, active: () => false });
  if (open) DU.S.open = true;
  const regions = hudRegions(L, { target });
  const n0 = regions.length;
  const ent = { id: 1, zone: door ? 'world' : 'dsc_x', x: door ? D.x * 16 + 8 : 100, y: door ? D.y * 16 + 15 : 100, cls: 'warden', inCombat: false, dead: false, ...me };
  DU.draw(null, L, regions, hud, ent, false, 1, 0);
  return { mine: regions.slice(n0), hud: regions.slice(0, n0), DU };
}
/** The descent pieces of a frame that land on a HUD control or (frames: true) a frame. */
function overHud(f, { frames = true } = {}) {
  const bad = [];
  const { ctl, frames: fr } = hudClear(f.hud);
  for (const r of f.mine) {
    if (r.id === 'descent_modal') continue;
    for (const o of [...ctl, ...(frames ? fr : [])]) if (hit(r.rect, o)) bad.push(`${r.label || r.id} over ${JSON.stringify(o)}`);
  }
  return bad;
}

export const tests = [
  {
    name: 'descentfix1 cards: clearSpot finds a clear spot when there is one, keeps the preferred spot when it is clear, narrows to fit, and says null when nothing fits',
    fn() {
      const bounds = { x: 0, y: 0, w: 400, h: 200 };
      const hOf = (w) => Math.ceil(8000 / w);   // text that wraps: narrower is taller
      const free = clearSpot({ hard: [], bounds, w0: 200, hOf, pref: () => ({ x: 100, y: 20 }) });
      eq(JSON.stringify(free), JSON.stringify({ x: 100, y: 20, w: 200, h: 40 }), 'nothing in the way: the preferred spot');
      const hard = [{ x: 0, y: 0, w: 400, h: 60 }, { x: 0, y: 150, w: 400, h: 50 }, { x: 150, y: 60, w: 250, h: 90 }];
      const r = clearSpot({ hard, bounds, w0: 200, wMin: 80, hOf, pref: () => ({ x: 100, y: 20 }) });
      assert(r && !hard.some((o) => hit(r, o)), `a clear spot: ${JSON.stringify(r)}`);
      assert(r.w <= 150 && r.h <= 90 && r.w >= 88, `narrowed into the free 150 x 90 box: ${JSON.stringify(r)}`);
      eq(clearSpot({ hard: [{ x: 0, y: 0, w: 400, h: 200 }], bounds, w0: 200, wMin: 80, hOf, pref: () => ({ x: 0, y: 0 }) }), null, 'no room at all: null');
      // soft boxes (buffs, chat) are covered as little as can be
      const s = clearSpot({ hard: [], soft: [{ x: 0, y: 0, w: 200, h: 200 }], bounds, w0: 100, hOf: () => 50, pref: () => ({ x: 0, y: 0 }) });
      assert(s.x >= 200, `off the soft box: ${JSON.stringify(s)}`);
    },
  },
  {
    name: 'descentfix1 cards: the chest and keepsake cards, the floor chip and Walk out never sit over a HUD control or frame (phone on its side and upright, PC), in both text sizes',
    fn() {
      const seen = [];
      for (const [tag, w, h, dpr, touch] of SIZES) {
        for (const style of touch ? ['tome', 'classic'] : ['tome', 'classic']) {
          const L = layoutAt(w, h, dpr, touch, style);
          for (const big of touch ? [false] : [false, true]) {   // a phone's play layer is drawn without the text scope (ui.js sizeScope)
            for (const find of FINDS) {
              for (const target of [false, true]) {
                const hud = { descent: { floor: 2, keeps: [], chest: { choosing: true, id: 9, find } } };
                const f = frame(L, { big, target, hud });
                const chest = f.mine.find((r) => r.id === 'descent_chest');
                assert(chest, `${tag} ${style}: a chest card`);
                const where = `${tag} ${style}${big ? ' large' : ''}${target ? ' with a target' : ''} (${find.name})`;
                // every piece on the screen
                for (const r of f.mine) assert(r.rect.x >= 0 && r.rect.y >= 0 && r.rect.x + r.rect.w <= L.W && r.rect.y + r.rect.h <= L.H, `${where}: ${r.label || r.id} on the screen ${JSON.stringify(r.rect)}`);
                // never a control; never a frame either, but for a phone held upright with a target up, where the only room
                // left is over the target frame (it takes no press): then over the frame, never a button
                const upright = touch && h > w;
                const bad = overHud(f, { frames: !(upright && target) });
                assert(!bad.length, `${where}: ${bad.join('; ')}`);
                // the Take button is whole and inside the card
                const take = f.mine.find((r) => r.label === 'descent:Take this one');
                assert(take && take.rect.w >= 60 && hit(take.rect, chest.rect), `${where}: the Take button`);
                if (f.mine.some((r) => r.label === 'descent:Walk out')) seen.push(`${tag}/${style}`);
              }
            }
          }
        }
      }
      assert(seen.length >= SIZES.length, `Walk out still shows beside a chest card on most screens (${seen.length})`);
    },
  },
  {
    name: 'descentfix1 cards: the door, landing and end cards are modal on a phone (a blocker under them, nothing behind them takes a press); on a PC they sit clear of the HUD',
    fn() {
      const end = { reason: 'out', floor: 3, deepest: 3, best: 3, newBest: true, cls: 'warden', name: 'Rowan', deep: [{ name: 'Deepfound Helm', floor: 5 }], keeps: 1 };
      for (const [tag, w, h, dpr, touch] of SIZES) {
        const L = layoutAt(w, h, dpr, touch);
        const cases = {
          door: frame(L, { door: true, open: true }),
          landing: frame(L, { hud: { descent: { floor: 5, keeps: [], landing: true, stair: { open: true, id: 4 } } } }),
          end: frame(L, { card: end }),
        };
        for (const [k, f] of Object.entries(cases)) {
          const win = f.mine.find((r) => r.id === 'descent');
          assert(win, `${tag} ${k}: the card`);
          const block = f.mine.findIndex((r) => r.id === 'descent_modal');
          if (touch) {
            assert(block >= 0 && block < f.mine.indexOf(win), `${tag} ${k}: a blocker under the card`);
            const b = f.mine[block].rect;
            eq(`${b.x},${b.y},${b.w},${b.h}`, `0,0,${L.W},${L.H}`, `${tag} ${k}: the blocker takes the whole layer`);
            // topRegion (ui.js): the last region under a point wins. Every HUD control now finds the blocker or the card
            for (const r of f.hud) {
              const cx = r.rect.x + r.rect.w / 2, cy = r.rect.y + r.rect.h / 2;
              const all = [...f.hud, ...f.mine];
              let top = null;
              for (let i = all.length - 1; i >= 0; i--) if (cx >= all[i].rect.x && cy >= all[i].rect.y && cx < all[i].rect.x + all[i].rect.w && cy < all[i].rect.y + all[i].rect.h) { top = all[i]; break; }
              assert(top && (String(top.id || '').startsWith('descent') || String(top.label || '').startsWith('descent:')), `${tag} ${k}: ${r.kind} ${r.label || ''} cannot be pressed behind the card`);
            }
          } else {
            eq(block, -1, `${tag} ${k}: no blocker on a PC with room`);
            const bad = overHud(f);
            assert(!bad.length, `${tag} ${k}: ${bad.join('; ')}`);
          }
        }
        // the door button (not modal) is clear of the HUD everywhere
        const fb = frame(L, { door: true });
        assert(fb.mine.some((r) => r.label === 'descent:The Long Descent'), `${tag}: the door button`);
        const bad = overHud(fb, { frames: false });
        assert(!bad.length, `${tag} door button: ${bad.join('; ')}`);
      }
    },
  },
  {
    name: 'descentfix1 cards: a toast that would cross the chest card goes under it (ui.js), and the HUD regions the cards keep clear of start where the HUD does',
    fn() {
      const src = fs.readFileSync(path.join(here, '../../src/ui/ui.js'), 'utf8');
      assert(/const dc = st\.mode === 'game' \? descentUi\.cardRect\(\) : null;/.test(src) && /ty = dc\.y \+ dc\.h \+ 22 <= L\.H \? dc\.y \+ dc\.h \+ 4/.test(src), 'the toast moves under the chest card');
      assert(/st\.hudFrom = regions\.length;[^\n]*\n\s*regions\.push\(\.\.\.hud\.draw\(/.test(src), 'the HUD regions are marked where hud.draw begins');
      // the chest card reports its rect while it shows, and nothing when it does not
      const L = layoutAt(1600, 900, 1, false);
      const f = frame(L, { hud: { descent: { floor: 1, keeps: [], chest: { choosing: true, id: 9, find: FINDS[0] } } } });
      const r = f.DU.cardRect();
      const chest = f.mine.find((x) => x.id === 'descent_chest');
      assert(r && chest && r.x === chest.rect.x && r.y === chest.rect.y && r.w === chest.rect.w, 'cardRect is the chest card');
      // the desktop chest card keeps its old spot when that is clear (no move for its own sake)
      eq(r.y, Math.round(L.H * 0.13), 'the PC chest card stays where it was');
      const f2 = frame(L, { hud: { descent: { floor: 1, keeps: [] } } });
      eq(f2.DU.cardRect(), null, 'no chest card, no rect');
    },
  },
  {
    name: 'descentfix1 save: after a reload the Heroes screen refuses to delete or restore over a hero away in the Long Descent (read from storage), and lets it go once the run is over',
    fn() {
      try {
        const { dump, id } = liveRunDump();
        const before = charOf(dump, id);
        // the next page load: the Heroes screen, no lock in memory yet
        const st = fakeStorage(dump);
        const G = game(st);
        assert(!G.store.locked(id), 'nothing is locked after a reload (the gap)');
        assert(storedLiveRun(st, G.store.get(id)), 'but the stored run is this hero\'s');
        eq(G.store.remove(id), false, 'delete is refused');
        assert(G.store.get(id), 'the hero is still there');
        const backup = JSON.parse(before);
        backup.state = { ...backup.state, level: 3, xp: 10, savedAt: 1 };
        const rep = G.store.importChar(backup, { as: 'replace', id });
        assert(!rep.ok && /away in the Long Descent/.test(rep.reason), `restore over it is refused (${rep.reason})`);
        eq(charOf(st.dump(), id), before, 'the stored hero is byte-identical');
        // a copy under a new name is still fine (it touches no hero)
        assert(G.store.importChar(backup, { as: 'new', name: 'Rowanna' }).ok, 'a copy as a new hero is allowed');
        // the title screen's Delete says why (src/ui/title.js)
        const title = fs.readFileSync(path.join(here, '../../src/ui/title.js'), 'utf8');
        assert(/if \(confirm && !act\.store\.remove\(c\.id\)\) \{[^\n]*away in the Long Descent/.test(title), 'the Delete button tells the player why');
        // enter: the run resumes, walk out: the hero is back and may now be deleted
        G.enter(id);
        assert(G.flow.active, 'the run resumed');
        G.flow.walkOut(); G.step(2);
        assert(!G.flow.active && !storedLiveRun(st, G.store.get(id)), 'the run is over');
        G.quit();
        eq(G.store.remove(id), true, 'now the hero can be deleted');
      } finally { cleanup(); }
    },
  },
  {
    name: 'descentfix1 save: a stored run resumes only for the hero it started from; against another hero in its slot it ends with no write to any hero, and says so',
    fn() {
      try {
        const { dump, id } = liveRunDump();
        const rec = JSON.parse(dump[RUN_KEY]).runs[hidOf(JSON.parse(charOf(dump, id)))];
        eq(rec.fp, heroFp(JSON.parse(charOf(dump, id))), 'the run record holds the fingerprint of the hero saved at the door');
        // another tab (or an older page) put a different hero in the same slot, same id and name: a backup restored over it
        const all = JSON.parse(dump[CHAR_KEY]);
        const c = all.chars.find((x) => x.id === id);
        c.level = 6; c.state = { ...c.state, level: 6, xp: 77, savedAt: 1700000000000, gold: 5 };
        const D2 = { ...dump, [CHAR_KEY]: JSON.stringify(all) };
        const other = charOf(D2, id);
        // its record no longer holds that hero back: it may be deleted or replaced
        const G0 = game(fakeStorage(D2));
        eq(storedLiveRun(G0.storage, G0.store.get(id)), null, 'a stored run for another hero holds nothing back');
        // enter it: the run must not resume against it
        const st = fakeStorage(D2);
        const G = game(st);
        const w0 = st.writes;
        const e = G.enter(id);
        assert(!G.flow.active && e && !e.descent, 'no run hero: the run did not resume');
        eq(e.level, 6, 'the hero in the slot plays as itself');
        assert(G.toasts.includes(W_GONE), 'the player is told in plain words');
        const runs = JSON.parse(st.getItem(RUN_KEY)).runs;
        eq(runs[hidOf(JSON.parse(other))], undefined, 'the run has ended');
        G.step(40);
        eq(charOf(st.dump(), id), other, 'no write to the hero (byte-identical)');
        assert(st.keys.slice(w0).every((k) => k === RUN_KEY), `only the run record was written (${st.keys.slice(w0).join(', ')})`);
        // the run hero never wrote anywhere, and no Deepfound piece went to the other hero
        assert(!JSON.parse(other).state.deep, 'nothing awarded');
        // the same hero (fingerprint matches) still resumes: the control for the check above
        const G2 = game(fakeStorage(dump));
        G2.enter(id);
        assert(G2.flow.active, 'the hero the run started from resumes it');
      } finally { cleanup(); }
    },
  },
  {
    name: 'descentfix1 door: with the door open, plain foes keep off the door ring and a hero standing at the door is never pulled into a fight (with it shut, the same Barrow Shades pull the hero)',
    fn() {
      const d = C.descent.door, R = C.descent.rules;
      const run = (open) => {
        const w = createWorld({ seed: 7, content: C, day: 20444 });
        if (open) assert(w.descent.doorLive(true), 'the door opens');
        const id = w.addPlayer({ name: 'Rowan', cls: 'warden', level: 8, zone: d.zone, x: d.x, y: d.y });
        const e = w.get(id);
        const x0 = e.x, y0 = e.y;
        let fights = 0, inRing = 0;
        for (let t = 0; t < 20 * 150; t++) {
          e.x = x0; e.y = y0; e.mx = 0; e.my = 0;   // the hero stands at the door, reading the card
          w.step();
          if (e.inCombat) fights++;
          if (e.dead) break;
          for (const m of w.state.ents) {
            if (m.kind !== 'mob' || m.dead || m.zone !== d.zone) continue;
            const tx = Math.floor(m.x / 256), ty = Math.floor((m.y - 1) / 256);
            if (Math.max(Math.abs(tx - d.x), Math.abs(ty - d.y)) < R.doorKeep) inRing++;
          }
        }
        return { fights, inRing };
      };
      const shut = run(false);
      assert(shut.fights > 0, `the control: with the door shut the shades pull a hero standing there (${shut.fights} ticks in a fight)`);
      const open = run(true);
      eq(open.fights, 0, 'with the door open: never in a fight at the door');
      eq(open.inRing, 0, 'and no plain foe inside the ring');
      const src = fs.readFileSync(path.join(here, '../../src/main.js'), 'utf8');
      assert(/if \(descentOn && world\.descent\) world\.descent\.doorLive\(true\);/.test(src), 'main.js opens the ring only with the door shown (?descent=1)');
    },
  },
];
