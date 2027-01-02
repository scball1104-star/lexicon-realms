// Skill link slots, the talents window (?links=1; src/ui/talents2.js): desktop's strip tabs (Skill picks, Links) and the
// two slot rows; the phone's link rows under the skill picks (the side column, or the Skills tab on a narrow phone, and an
// upright phone); the tooltip and pinned card (Slot, Remove, Close); the words; the flag off draws today's window.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { BitmapFont } from '../../src/core/font.js';
import { createGfx } from '../../src/ui/gfx.js';
import { hudLayout, hitPx } from '../../src/ui/layout.js';
import { talents2Rect, talents2Layout, layoutTargets, inBody, scrollTo, drawTalents2, linkTip, b2FailText } from '../../src/ui/talents2.js';
import { linksOfClass, LINK_WORDS, applyLinkSlots } from '../../src/data/link_slots.js';
import { buildViewModel } from '../../src/core/viewmodel.js';
import { buildHudModel } from '../../src/ui/uivm.js';
import { duelWorld } from '../sim/_fixtures.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import * as RB from '../../src/ui/range_build.js';
import { linkWorksLine } from '../../src/range/range_links.js';
import { loadLinksUI, loadCallingUI } from '../../src/ui/progression_lazy.js';

// the flag on: main.js loads these words and the Epithet window before the UI draws (src/ui/progression_lazy.js)
await loadLinksUI();
await loadCallingUI();

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const json = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const font = new BitmapFont(json('assets/ui/font.json'));
const large = new BitmapFont(json('assets/ui/font_large.json'), null, { fallback: font });
const noop = () => {};
const grad = { addColorStop: noop };
const ctx = new Proxy({}, { get: (_, k) => (k === 'globalAlpha' ? 1 : k === 'canvas' ? { width: 640, height: 360 } : k === 'getTransform' ? () => ({ e: 0, f: 0 }) : k === 'createLinearGradient' || k === 'createRadialGradient' ? grad : noop), set: () => true });
function gfx() {
  const g = createGfx({ font, large, win: { frames: {}, colors: {} }, ui: { frames: {}, slices: {} }, makeCanvas: () => ({ getContext: () => ctx }) });
  for (const k of ['window', 'rect', 'outline', 'icon', 'iconIn', 'gauge', 'num', 'scrim', 'line', 'sweep']) g[k] = noop;
  return g;
}
const LAYERS = [{ name: 'desktop', touch: false, W: 640, H: 360, css: 1 }, { name: 'phone 844x390', touch: true, W: 780, H: 360, css: 844 / 780 },
  { name: 'phone 667x375', touch: true, W: 640, H: 360, css: 667 / 640 }, { name: 'phone 390x844 upright', touch: true, W: 640, H: 1385, css: 390 / 640 }];
const envFor = (ly, g) => ({ g, L: hudLayout({ touch: ly.touch, minHit: ly.touch ? hitPx(ly.css) : 15, W: ly.W, H: ly.H }), hover: null, charArt: { portrait: noop, draw: noop, looks: () => [] } });
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (r, R) => r.x >= R.x && r.y >= R.y && r.x + r.w <= R.x + R.w && r.y + r.h <= R.y + R.h;
const CLASSES = ['mender', 'warden', 'scribe', 'wayfinder', 'inkblade'];
const view = (cls, level, slots = [null, null], more = {}) => ({ levels: [20, 40], slots, open: [level >= 20, level >= 40], options: linksOfClass(cls),
  lines: Object.fromEntries(linksOfClass(cls).map((id) => [id, 'Works with none of your skills yet. With Forge Temper: Strike, Sweeping Blow, Anvil Drop, Gatewheel.'])), works: {}, changed: {}, atLantern: true, inCombat: false, ...more });
const model = (cls, level, links) => ({ player: { cls, level, name: 'Wwwwwwwwwwww', look: 0 },
  builds2: { build: { ranks: {}, undo: [], picks: {}, bought: [], sigs: [], links: links ? links.slots : undefined }, picks: [], points: { total: level, spent: 0, free: level, byTrack: {} }, ...(links ? { links } : {}) } });

export const tests = [
  {
    name: 'link slots window: every class, desktop and phones (wide, narrow, upright), levels 20 to 50: every link target reachable, none overlapping, 44 css px on a phone',
    fn() {
      for (const cls of CLASSES) for (const ly of LAYERS) for (const level of [20, 40, 50]) {
        const L = { touch: ly.touch, W: ly.W, H: ly.H, minHit: ly.touch ? hitPx(ly.css) : 15 };
        const R = talents2Rect(L), links = view(cls, level);
        const probe = talents2Layout(R, cls, { touch: L.touch, hit: L.minHit, level, links });
        const variants = !ly.touch ? [{ view: 'picks' }, { view: 'links' }] : probe.mode === 'tabs' ? ['strength', 'weakness', 'skills'].map((tab) => ({ tab })) : [{}];
        const seen = new Set();
        for (const v of variants) {
          const lay = talents2Layout(R, cls, { touch: L.touch, hit: L.minHit, level, links, ...v });
          if (!L.touch) eq(lay.scrollMax, 0, 'desktop never scrolls');
          const T = layoutTargets(lay);
          for (const t of T) {
            seen.add(t.id);
            if (!/^(link|strip):/.test(t.id)) continue;   // today's targets are talents2.test.mjs's (it has no upright phone)
            if (inBody(lay, t.r)) {
              const s = scrollTo(lay, t.r, 0);
              assert(t.r.y - s >= lay.body.y && t.r.y + t.r.h - s <= lay.body.y + lay.body.h && t.r.x >= lay.body.x && t.r.x + t.r.w <= lay.body.x + lay.body.w, `${cls} ${ly.name} L${level} ${JSON.stringify(v)}: ${t.id} shown at some scroll`);
            } else assert(inside(t.r, R), `${cls} ${ly.name} L${level} ${JSON.stringify(v)}: ${t.id} inside the window ${JSON.stringify(t.r)}`);
            if (L.touch && /^(link|strip):/.test(t.id)) assert(Math.min(t.r.w, t.r.h) * ly.css >= 44, `${ly.name}: ${t.id} is ${Math.min(t.r.w, t.r.h) * ly.css} css px`);
          }
          // the new targets against every other (today's own pairs are talents2.test.mjs's)
          for (let i = 0; i < T.length; i++) for (let j = i + 1; j < T.length; j++) if (/^(link|strip):/.test(T[i].id) || /^(link|strip):/.test(T[j].id)) assert(!overlap(T[i].r, T[j].r), `${cls} ${ly.name} L${level} ${JSON.stringify(v)}: ${T[i].id} overlaps ${T[j].id}`);
          if (lay.picks && lay.picks.linkTitleY != null) for (const s of lay.picks.slots) if (s.link) assert(s.opts.every((o) => o.hit.y > lay.picks.linkTitleY + 9), `${ly.name}: the Skill links title sits above the link rows`);
        }
        for (const i of [0, 1]) for (const id of linksOfClass(cls)) assert(seen.has(`link:${i}:${id}`), `${cls} ${ly.name} L${level}: slot ${i} offers ${id}`);
        if (!ly.touch) { assert(seen.has('strip:picks') && seen.has('strip:links'), 'desktop: the strip tabs'); }
      }
    },
  },
  {
    name: 'link slots window: the flag off draws today\'s window (no strip tabs, no link rows), and the layout is the same with links: null',
    fn() {
      for (const cls of CLASSES) for (const ly of LAYERS) {
        const L = { touch: ly.touch, W: ly.W, H: ly.H, minHit: ly.touch ? hitPx(ly.css) : 15 };
        const R = talents2Rect(L);
        const a = talents2Layout(R, cls, { touch: L.touch, hit: L.minHit, level: 45 });
        const b = talents2Layout(R, cls, { touch: L.touch, hit: L.minHit, level: 45, links: null, view: 'links' });
        eq(JSON.stringify(a), JSON.stringify(b), `${cls} ${ly.name}`);
        assert(!layoutTargets(a).some((t) => /^(link|strip):/.test(t.id)), 'no link targets');
        const g = gfx(), env = envFor(ly, g), regions = [];
        drawTalents2(ctx, env, model(cls, 45, null), { now: 0 }, regions, { close: noop, toast: noop, b2: noop });
        assert(!regions.some((r) => /^b2(link|:strip)/.test(r.label || '')), `${cls} ${ly.name}: nothing of the links drawn`);
      }
    },
  },
  {
    name: 'link slots window: drawn for every class and layer: the link buttons sit on the screen, touch no other button; clicks and the phone card send b2_link',
    fn() {
      for (const cls of CLASSES) for (const ly of LAYERS) {
        const g = gfx(), env = envFor(ly, g), L = env.L;
        const ids = linksOfClass(cls), sent = [], toasts = [];
        const act = { close: noop, toast: (t) => toasts.push(t), b2: (c) => sent.push(c) };
        const st = { now: 0, b2View: 'links', b2Tab: 'skills' };
        let regions = [];
        drawTalents2(ctx, env, model(cls, 45, view(cls, 45, [ids[0], null])), st, [], act);   // a fresh open picks its own tab
        st.b2Tab = 'skills'; st.b2Scroll = 0;
        drawTalents2(ctx, env, model(cls, 45, view(cls, 45, [ids[0], null])), st, regions, act);
        const lk = regions.filter((r) => /^b2link:/.test(r.label || ''));
        if (ly.touch) {   // the phone's body scrolls: the rows below come into view at the end of the scroll
          st.b2Scroll = 1e6; regions = [];
          drawTalents2(ctx, env, model(cls, 45, view(cls, 45, [ids[0], null])), st, regions, act);
          for (const r of regions) if (/^b2link:/.test(r.label || '') && !lk.some((x) => x.label === r.label)) lk.push(r);
        }
        eq(lk.length, 2 * ids.length, `${cls} ${ly.name}: every link in both slots`);
        for (const r of lk) {
          assert(r.rect.x >= 0 && r.rect.y >= 0 && r.rect.x + r.rect.w <= L.W && r.rect.y + r.rect.h <= L.H, `${ly.name}: ${r.label} on the screen ${JSON.stringify(r.rect)}`);
          for (const o of regions) if (o !== r && o.label !== r.label && (o.kind === 'button' || o.kind === 'talent') && o.label !== 'b2:card_dim') assert(!overlap(r.rect, o.rect), `${cls} ${ly.name}: ${r.label} meets ${o.label} ${JSON.stringify([r.rect, o.rect])}`);
        }
        if (!ly.touch) {
          regions.find((r) => r.label === `b2link:0:${ids[0]}`).on(1);
          eq(JSON.stringify(sent.pop()), JSON.stringify({ t: 'b2_link', slot: 0, link: null }), 'click the slotted one: Remove');
          regions.find((r) => r.label === `b2link:1:${ids[1]}`).on(1);
          eq(JSON.stringify(sent.pop()), JSON.stringify({ t: 'b2_link', slot: 1, link: ids[1] }), 'click another: Slot');
        } else {
          lk.find((r) => r.label === `b2link:1:${ids[1]}`).on();
          eq(st.talentSel, `link:1:${ids[1]}`, 'a tap pins the card');
          const r2 = [];
          drawTalents2(ctx, env, model(cls, 45, view(cls, 45, [ids[0], null])), st, r2, act);
          const slot = r2.find((r) => r.label === 'b2:learn'), close = r2.find((r) => r.label === 'b2:card_close');
          assert(slot && close, 'the card has Slot and Close');
          for (const b of [slot, close]) assert(b.rect.x >= 0 && b.rect.y >= 0 && b.rect.x + b.rect.w <= L.W && b.rect.y + b.rect.h <= L.H && Math.min(b.rect.w, b.rect.h) * ly.css >= 44, `${ly.name}: ${b.label} ${JSON.stringify(b.rect)}`);
          slot.on();
          eq(JSON.stringify(sent.pop()), JSON.stringify({ t: 'b2_link', slot: 1, link: ids[1] }), 'Slot sends it');
        }
      }
    },
  },
  {
    name: 'link slots window: the tooltip words: opens at 40, the lantern, combat, Slot, Remove, and a link held in the other slot; the refusals',
    fn() {
      const ids = linksOfClass('warden');
      const m = (lv, slots, more) => model('warden', lv, view('warden', lv, slots, more));
      eq(linkTip(m(30, [null, null]), { slot: 1 }, ids[0]).foot, 'Opens at level 40.');
      eq(linkTip(m(45, [null, null], { atLantern: false }), { slot: 0 }, ids[0]).foot, LINK_WORDS.fail.lantern);
      eq(linkTip(m(45, [null, null], { inCombat: true }), { slot: 0 }, ids[0]).foot, LINK_WORDS.fail.combat);
      const s = linkTip(m(45, [null, null]), { slot: 0 }, ids[0]);
      eq(s.can, 'slot'); eq(s.foot, LINK_WORDS.clickSlot); eq(s.footColor, 'green');
      const r = linkTip(m(45, [ids[0], null]), { slot: 0 }, ids[0], { touch: true });
      eq(r.can, 'remove'); eq(r.foot, `In your level 20 slot. ${LINK_WORDS.tapRemove}`);
      eq(linkTip(m(45, [ids[0], null]), { slot: 1 }, ids[0]).foot, `In your level 20 slot. ${LINK_WORDS.clickSlot}`, 'moves from the other slot');
      const t = linkTip(m(45, [null, null]), { slot: 0 }, 'warden_link_banked_coals');
      assert(!/Range only/.test(t.body), 'the range-only words are dropped');
      assert(t.lines.some((x) => /^Works with/.test(x)) && t.lines.includes(LINK_WORDS.swapRule), 'Works with and the swap rule');
      for (const k of Object.keys(LINK_WORDS.fail)) eq(b2FailText(k, 'link'), LINK_WORDS.fail[k], k);
      eq(b2FailText('lantern', 'respec'), 'Below level 10 a respec is free at any lantern. Stand by one.', 'a respec\'s words unchanged');
    },
  },
  {
    name: 'link slots window: the HUD model carries builds2.links from a game with the flag (uivm), and none without',
    fn() {
      for (const flag of [true, false]) {
        const d = duelWorld({ cls: 'warden', level: 45, builds2: true, learnAll: false, extra: flag ? { linkSlots: applyLinkSlots({}).linkSlots } : null });
        d.world.step();
        const snap = d.world.snapshot();
        const mm = buildHudModel(buildViewModel(snap, d.pid, {}), snap, { state: {} });
        eq(!!(mm.builds2 && mm.builds2.links), flag, `flag ${flag}`);
        if (flag) eq(mm.builds2.links.options.join(','), linksOfClass('warden').join(','));
      }
    },
  },
  {
    name: 'link slots: the training range\'s "Works with" line (src/range/range_links.js, handed to the screen by range_open.js): a link gets the engine\'s line for the range build, a skill or the flag off gets none',
    fn() {
      const base = buildContent(), C = applyLinkSlots(base);
      const b = RB.namedBuild(C, 'warden', 'shieldwheel', { ...RB.standardHero(C), level: 45 });
      eq(linkWorksLine(base, b, 'warden_link_banked_coals'), '', 'flag off: none');
      eq(linkWorksLine(C, b, 'warden_strike'), '', 'a skill, not a link: none');
      assert(/^Works with/.test(linkWorksLine(C, b, 'warden_link_banked_coals')), `Banked Coals: ${linkWorksLine(C, b, 'warden_link_banked_coals')}`);
      assert(/^Changes: .*Strike/.test(linkWorksLine(C, b, 'warden_link_forge_temper')), `Forge Temper: ${linkWorksLine(C, b, 'warden_link_forge_temper')}`);
    },
  },
];
