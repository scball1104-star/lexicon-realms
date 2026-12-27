// Species slice 1 (BACKLOG 249): the People tab on New Character (desktop and phone) and the one-time card for a hero with
// no species, drawn through create_screen.js with a recording context. Flag off (no species module): no People tab, the
// screen is today's. Every tile, Back/Keep and Create/Choose fit their panel and never overlap.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import * as SP from '../../src/data/species.js';
import { createLookUI, deskRects, phoneRects } from '../../src/ui/create_screen.js';

const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const within = (r, P) => r.x >= P.x && r.y >= P.y && r.x + r.w <= P.x + P.w && r.y + r.h <= P.y + P.h;
function fakeCtx() {
  const grad = { addColorStop() {} };
  return { canvas: null, fillStyle: '', imageSmoothingEnabled: false, createLinearGradient: () => grad, createRadialGradient: () => grad,
    fillRect() {}, clearRect() {}, drawImage() {}, getTransform: () => ({ e: 0, f: 0 }) };
}
function fakeEnv(phone, W = 640, H = 360) {
  const texts = [];
  const g = { text: (c, s) => texts.push(String(s)), window() {}, rect() {}, scrim() {}, iconIn() {}, textW: (s) => String(s).length * 5,
    clip: (s) => s, wrap: (s, w) => { const out = []; let ln = ''; for (const wd of String(s).split(' ')) { if ((ln + ' ' + wd).trim().length * 5 > w) { out.push(ln.trim()); ln = wd; } else ln += ' ' + wd; } if (ln.trim()) out.push(ln.trim()); return out; } };
  return { g, texts, L: { W, H, touch: phone, minHit: phone ? 44 : 24 }, safe: null, charArt: { portrait() {}, draw() {} }, scratch: () => ({ getContext: () => fakeCtx() }) };
}
function ui(species, st = {}, has3d = false) {
  const sent = [], set = [];
  const S = { mode: 'create', open: new Set(), name: 'Ada', ...st };
  const act = { store: { list: () => [], full: () => false }, go() {}, create() {}, focusName() {}, setSpecies: (id, sp) => set.push([id, sp]) };
  const looks = createLookUI({ st: S, act, send: (c) => sent.push(c), toast() {}, say() {}, species, has3d: () => has3d,
    hero: () => ({ id: 1, name: 'Ada', cls: 'warden', look: 0, equip: {} }), snap: () => null });
  return { looks, S, sent, set };
}
const centred = (ctx, L, regions, draw) => draw();
const tilesOf = (regions) => regions.filter((r) => /^species:/.test(r.label || ''));

export const tests = [
  {
    name: 'species picker, flag off: New Character has no People tab and draws no species tile (today\'s screen)',
    fn() {
      for (const phone of [false, true]) {
        const { looks } = ui(null, { lookTab: 'people' });
        const env = fakeEnv(phone, phone ? 844 : 640, phone ? 390 : 360), regions = [];
        looks.drawCreate(fakeCtx(), env, regions, 0, centred, env.L);
        eq(regions.filter((r) => r.label === 'look:tab:people').length, 0, `${phone ? 'phone' : 'desktop'}: no People tab`);
        eq(tilesOf(regions).length, 0, 'no species tiles');
      }
    },
  },
  {
    name: 'species picker, desktop: a third tab, People; five tiles inside the panel above the name field, Hearthkin picked first, a tap picks',
    fn() {
      const { looks, S } = ui(SP);
      const env = fakeEnv(false), R = deskRects();
      let regions = [];
      looks.drawCreate(fakeCtx(), env, regions, 0, centred, env.L);
      const tab = regions.find((r) => r.label === 'look:tab:people');
      assert(tab && within(tab.rect, R.D), 'People tab in the panel');
      for (const r of regions.filter((x) => /^look:tab:/.test(x.label || ''))) if (r !== tab) assert(!overlap(r.rect, tab.rect), 'tabs never overlap');
      tab.on();
      regions = [];
      looks.drawCreate(fakeCtx(), env, regions, 0, centred, env.L);
      const tiles = tilesOf(regions);
      eq(tiles.length, 5, 'five tiles');
      for (const t of tiles) { assert(within(t.rect, R.D), `${t.label} inside the panel`); assert(t.rect.y + t.rect.h <= R.name.y, `${t.label} above the name`); }
      for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) assert(!overlap(tiles[i].rect, tiles[j].rect), 'tiles never overlap');
      assert(env.texts.includes('Hearthkin'), 'Hearthkin shown first');
      tiles.find((t) => t.label === 'species:inkborn').on();
      eq(S.species, 'inkborn', 'a tap picks');
      const env2 = fakeEnv(false); regions = [];
      looks.drawCreate(fakeCtx(), env2, regions, 0, centred, env2.L);
      assert(env2.texts.includes(SP.SPECIES.inkborn.pitch.slice(0, 20)) || env2.texts.some((s) => SP.SPECIES.inkborn.pitch.startsWith(s.slice(0, 15))), 'the pitch shows');
      assert(env2.texts.some((s) => s.includes('Well-Read')) && env2.texts.some((s) => s.includes('Ink in the Veins')), 'both traits show');
    },
  },
  {
    name: 'species picker, phone: People is a sixth tab; tiles are full touch targets inside the content area on four phone layers',
    fn() {
      for (const [LW, LH] of [[844, 390], [800, 360], [640, 360], [932, 430]]) {
        const { looks } = ui(SP, { lookTab: 'people' });
        const env = fakeEnv(true, LW, LH), regions = [];
        looks.drawCreate(fakeCtx(), env, regions, 0, centred, env.L);
        const P = phoneRects(LW, LH, 44, { tabs: 6 });
        const tabs = regions.filter((r) => /^look:tab:/.test(r.label || ''));
        eq(tabs.length, 6, `${LW}x${LH}: six tabs`);
        for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) assert(!overlap(tabs[i].rect, tabs[j].rect), 'tabs never overlap');
        const tiles = tilesOf(regions);
        eq(tiles.length, 5);
        for (const t of tiles) { assert(within(t.rect, P.content), `${LW}x${LH}: ${t.label} in the content area`); assert(t.rect.h >= 30, 'tall enough to tap'); }
        for (const k of ['name', 'back', 'create', 'presets']) for (const t of tiles) assert(!overlap(t.rect, P[k]), `${t.label} over ${k}`);
      }
    },
  },
  {
    name: 'species one-time card: Keep as I am and Choose fit, five tiles; Choose sends set_species once and stores it; Keep picks Hearthkin',
    fn() {
      // the 2D backdrop canvas is made only where a document exists; other files leave a stub document on globalThis
      const doc = Object.getOwnPropertyDescriptor(globalThis, 'document');
      if (doc) delete globalThis.document;
      try {
      for (const phone of [false, true]) {
        const { looks, S, sent, set } = ui(SP, { mode: 'game', speciesCard: { char: 9, pick: 'hearthkin' } });
        const env = fakeEnv(phone, phone ? 844 : 640, phone ? 390 : 360);
        let regions = [];
        looks.drawSpeciesCard(fakeCtx(), env, regions, 0, centred, env.L);
        assert(env.texts.includes(SP.SPECIES_UI.title), 'the title');
        const keep = regions.find((r) => r.label === SP.SPECIES_UI.keep), choose = regions.find((r) => r.label === SP.SPECIES_UI.choose);
        assert(keep && choose && !overlap(keep.rect, choose.rect), 'two buttons');
        const tiles = tilesOf(regions);
        eq(tiles.length, 5);
        for (const t of tiles) assert(!overlap(t.rect, keep.rect) && !overlap(t.rect, choose.rect), `${t.label} clear of the buttons`);
        eq(looks.stage(), null, '2D graphics: no turntable request');
        tiles.find((t) => t.label === 'species:lampwing').on();
        eq(S.speciesCard.pick, 'lampwing');
        regions = [];
        looks.drawSpeciesCard(fakeCtx(), env, regions, 0, centred, env.L);
        regions.find((r) => r.label === SP.SPECIES_UI.choose).on();
        eq(J(sent), J([{ t: 'set_species', species: 'lampwing' }]), 'one command');
        eq(J(set), J([[9, 'lampwing']]), 'stored on the hero');
        eq(S.speciesCard, null, 'the card closes');
      }
      { const d3 = ui(SP, { mode: 'game', speciesCard: { char: 4, pick: 'inkborn' } }, true);
        const env = fakeEnv(false), regions = [];
        d3.looks.drawSpeciesCard(fakeCtx(), env, regions, 0, centred, env.L);
        eq(d3.looks.stage().species, 'inkborn', '3D: the turntable shows the picked people');
        eq(d3.looks.stage().mode, 'species'); }
      const k = ui(SP, { mode: 'game', speciesCard: { char: 4, pick: 'wickfolk' } });
      const env = fakeEnv(false), regions = [];
      k.looks.drawSpeciesCard(fakeCtx(), env, regions, 0, centred, env.L);
      regions.find((r) => r.label === SP.SPECIES_UI.keep).on();
      eq(J(k.sent), J([{ t: 'set_species', species: 'hearthkin' }]), 'Keep as I am = Hearthkin (today\'s look)');
      } finally { if (doc) Object.defineProperty(globalThis, 'document', doc); }
    },
  },
  {
    name: 'species one-time card wiring: ui.js asks only a hero with no species (record or state), only with the flag on',
    fn() {
      const ui = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'ui', 'ui.js'), 'utf8');
      assert(/st\.speciesCard = hooks\.species && !c\.species && !\(c\.state && c\.state\.species\)/.test(ui), 'asked only with the flag on and no species anywhere');
      assert(/else if \(st\.speciesCard\) looks\.drawSpeciesCard/.test(ui), 'drawn over the HUD (not over the mirror)');
      assert(/species: hooks\.species \|\| null/.test(ui), 'the look UI gets the species module only with the flag on');
    },
  },
];
const J = (v) => JSON.stringify(v);
