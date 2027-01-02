// Epithets, the talents window and the trainer (?calling=1; src/ui/epithet_ui.js inside src/ui/talents2.js, the trainer's
// page in src/ui/dialog.js; the range's Epithet list in src/ui/range_build.js). Desktop's Tracks / Epithet tabs, a wide
// phone's switch under the picks, a narrow phone's Epithet tab, an upright phone; every target reachable, none
// overlapping, 44 css px on a phone; a click learns, a tap opens the card; the flag off draws today's window; the trainer
// offers the choice from 40 and its buttons send b2_calling; the range steps the Epithet by the real rules.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { BitmapFont } from '../../src/core/font.js';
import { createGfx } from '../../src/ui/gfx.js';
import { hudLayout, hitPx } from '../../src/ui/layout.js';
import { talents2Rect, talents2Layout, layoutTargets, inBody, scrollTo, drawTalents2, b2FailText } from '../../src/ui/talents2.js';
import { epNodeTip } from '../../src/ui/epithet_ui.js';
import { drawDialog, dialogFromInteract } from '../../src/ui/dialog.js';
import { CALLINGS, CALLING_WORDS, applyCalling } from '../../src/data/callings.js';
import { buildContent } from '../../src/data/maps/index.js';
import * as RB from '../../src/ui/range_build.js';
import { createRange } from '../../src/sim/range.js';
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
const ep = (c, s) => `b2_warden_ep_${c}_${s}`;
function view(level, chosen = null, ranks = {}, more = {}) {
  const why = {};
  for (const c of CALLINGS.warden) for (const n of c.nodes) why[n.id] = c.id !== chosen ? 'calling' : (ranks[n.id] || 0) >= n.maxRanks ? 'max' : '';
  return { level: 40, pointsFrom: 41, options: ['ashen', 'lanternward'], chosen, taken: !!chosen, open: level >= 40, spent: Object.values(ranks).reduce((a, b) => a + b, 0),
    cap: Math.max(0, level - 40), free: 3, ranks: { ...ranks }, why, suggested: null, trainerNear: false, changeCost: 0, inCombat: false, ...more };
}
const model = (level, calling) => ({ player: { cls: 'warden', clsName: 'Warden', level, name: 'Wwwwwwwwwwww', look: 0 }, gold: 500,
  builds2: { build: { ranks: {}, undo: [], picks: {}, bought: [], sigs: [], calling: calling && calling.chosen, freeRespec: false }, picks: [], points: { total: level, spent: 0, free: level, byTrack: {} }, ...(calling ? { calling } : {}) } });

export const tests = [
  {
    name: 'epithet window: desktop, wide, narrow and upright phones, levels 40 to 50, chosen or not: every Epithet node and switch reachable, none overlapping, 44 css px on a phone',
    fn() {
      for (const ly of LAYERS) for (const level of [40, 45, 50]) for (const chosen of [null, 'ashen']) {
        const L = { touch: ly.touch, W: ly.W, H: ly.H, minHit: ly.touch ? hitPx(ly.css) : 15 };
        const R = talents2Rect(L), calling = view(level, chosen);
        const probe = talents2Layout(R, 'warden', { touch: L.touch, hit: L.minHit, level, calling });
        const v = probe.mode === 'tabs' ? { tab: 'epithet' } : { main: 'epithet' };
        for (const opt of [{}, v]) {
          const lay = talents2Layout(R, 'warden', { touch: L.touch, hit: L.minHit, level, calling, ...opt });
          const T = layoutTargets(lay);
          const isNew = (id) => /^(ep:|button:view|button:epithet|tab:epithet)/.test(id);
          for (const t of T) {
            if (!isNew(t.id)) continue;
            if (inBody(lay, t.r)) {
              const s = scrollTo(lay, t.r, 0);
              assert(t.r.y - s >= lay.body.y && t.r.y + t.r.h - s <= lay.body.y + lay.body.h && t.r.x >= lay.body.x && t.r.x + t.r.w <= lay.body.x + lay.body.w, `${ly.name} L${level} ${JSON.stringify(opt)}: ${t.id} shown at some scroll`);
            } else assert(inside(t.r, R), `${ly.name} L${level} ${JSON.stringify(opt)}: ${t.id} inside the window ${JSON.stringify(t.r)}`);
            if (L.touch) assert(Math.min(t.r.w, t.r.h) * ly.css >= 44, `${ly.name}: ${t.id} is ${Math.min(t.r.w, t.r.h) * ly.css} css px`);
          }
          for (let i = 0; i < T.length; i++) for (let j = i + 1; j < T.length; j++) if (isNew(T[i].id) || isNew(T[j].id)) assert(!overlap(T[i].r, T[j].r), `${ly.name} L${level} ${JSON.stringify(opt)}: ${T[i].id} overlaps ${T[j].id}`);
          if (opt === v) {
            eq(lay.cols.length, 0, `${ly.name}: the Epithet view takes the columns' place`);
            eq(lay.ep.panels.length, 2, 'both Epithets');
            for (const P of lay.ep.panels) eq(P.nodes.length, 6, `${P.id}: six nodes`);
            for (const P of lay.ep.panels) for (const Q of lay.ep.panels) if (P !== Q) assert(!overlap(P, Q), 'the panels sit side by side');
          } else assert(!lay.ep, 'the tracks view has no Epithet panels');
        }
        if (!ly.touch) assert(probe.buttons.viewTracks && probe.buttons.viewEpithet, 'desktop: the two tabs');
        else if (probe.mode === 'tabs') assert(probe.tabs.some((t) => t.id === 'epithet'), 'a narrow phone: an Epithet tab');
        else assert(probe.buttons.epithet, 'a wide phone: the switch');
      }
    },
  },
  {
    name: 'epithet window: the flag off draws today\'s window: the layout with calling: null is byte for byte the same, and nothing of the Epithets is drawn',
    fn() {
      for (const ly of LAYERS) {
        const L = { touch: ly.touch, W: ly.W, H: ly.H, minHit: ly.touch ? hitPx(ly.css) : 15 };
        const R = talents2Rect(L);
        const a = talents2Layout(R, 'warden', { touch: L.touch, hit: L.minHit, level: 45 });
        const b = talents2Layout(R, 'warden', { touch: L.touch, hit: L.minHit, level: 45, calling: null, main: 'epithet', tab: 'strength' });
        eq(JSON.stringify(a), JSON.stringify(b), ly.name);
        const g = gfx(), env = envFor(ly, g), regions = [];
        drawTalents2(ctx, env, model(45, null), { now: 0, b2Main: 'epithet', b2Tab: 'epithet' }, regions, { close: noop, toast: noop, b2: noop });
        assert(!regions.some((r) => /^b2(ep:|:view)/.test(r.label || '')), `${ly.name}: nothing of the Epithets`);
      }
    },
  },
  {
    name: 'epithet window: drawn on every layer: the nodes sit on the screen and touch no button; a click learns a node of the chosen one; a tap opens the card and Learn sends b2_learn; the other one only says how to change',
    fn() {
      for (const ly of LAYERS) {
        const g = gfx(), env = envFor(ly, g), L = env.L, sent = [], toasts = [];
        const act = { close: noop, toast: (t) => toasts.push(t), b2: (c) => sent.push(c) };
        const st = { now: 0, b2Main: 'epithet' };
        const V = view(45, 'ashen', { [ep('ashen', 'kiln_heat')]: 1 });
        let regions = [];
        drawTalents2(ctx, env, model(45, V), st, [], act);   // a fresh open picks its tab
        st.b2Main = 'epithet'; st.b2Tab = 'epithet'; st.b2Scroll = 0;
        drawTalents2(ctx, env, model(45, V), st, regions, act);
        let nodes = regions.filter((r) => /^b2ep:/.test(r.label || ''));
        if (ly.touch) { st.b2Scroll = 1e6; const r2 = []; drawTalents2(ctx, env, model(45, V), st, r2, act); for (const r of r2) if (/^b2ep:/.test(r.label || '') && !nodes.some((x) => x.label === r.label)) nodes.push(r); st.b2Scroll = 0; }
        eq(nodes.length, 12, `${ly.name}: both Epithets' six nodes`);
        for (const r of nodes) {
          assert(r.rect.x >= 0 && r.rect.y >= 0 && r.rect.x + r.rect.w <= L.W && r.rect.y + r.rect.h <= L.H, `${ly.name}: ${r.label} on the screen ${JSON.stringify(r.rect)}`);
          for (const o of regions) if (o !== r && o.label !== r.label && (o.kind === 'button' || o.kind === 'talent') && o.label !== 'b2:card_dim') assert(!overlap(r.rect, o.rect), `${ly.name}: ${r.label} meets ${o.label} ${JSON.stringify([r.rect, o.rect])}`);
        }
        const kiln = nodes.find((r) => r.label === `b2ep:${ep('ashen', 'kiln_heat')}`), other = nodes.find((r) => r.label === `b2ep:${ep('lanternward', 'warm_shield')}`);
        if (!ly.touch) {
          kiln.on(1);
          eq(JSON.stringify(sent.pop()), JSON.stringify({ t: 'b2_learn', node: ep('ashen', 'kiln_heat') }), 'a click learns');
          other.on(1);
          eq(sent.length, 0, 'the other Epithet: nothing sent');
          eq(toasts.pop(), CALLING_WORDS.otherFoot);
        } else {
          kiln.on();
          eq(st.talentSel, `ep:${ep('ashen', 'kiln_heat')}`, 'a tap pins the card');
          const r2 = [];
          drawTalents2(ctx, env, model(45, V), st, r2, act);
          const learn = r2.find((r) => r.label === 'b2:learn'), close = r2.find((r) => r.label === 'b2:card_close');
          assert(learn && close, 'the card has Learn and Close');
          for (const b of [learn, close]) assert(b.rect.x >= 0 && b.rect.y >= 0 && b.rect.x + b.rect.w <= L.W && b.rect.y + b.rect.h <= L.H && Math.min(b.rect.w, b.rect.h) * ly.css >= 44, `${ly.name}: ${b.label} ${JSON.stringify(b.rect)}`);
          learn.on();
          eq(JSON.stringify(sent.pop()), JSON.stringify({ t: 'b2_learn', node: ep('ashen', 'kiln_heat') }), 'Learn sends it');
        }
      }
    },
  },
  {
    name: 'epithet window: the tooltip words: under 40, not chosen, the other one, tiers, full rank; the refusals\' words',
    fn() {
      eq(epNodeTip(view(38), ep('ashen', 'kiln_heat')).foot, 'Your Epithet opens at level 40.');
      eq(epNodeTip(view(45), ep('ashen', 'kiln_heat')).foot, CALLING_WORDS.choose);
      eq(epNodeTip(view(45, 'lanternward'), ep('ashen', 'kiln_heat')).foot, CALLING_WORDS.otherFoot);
      const t = epNodeTip(view(45, 'ashen'), ep('ashen', 'kiln_heat'));
      eq(t.can, true); eq(t.foot, CALLING_WORDS.learnFoot); eq(t.title, 'Kiln Heat'); eq(t.sub, 'The Ashen  Tier 1');
      const V = view(45, 'ashen'); V.why[ep('ashen', 'ashfall')] = 'tier';
      eq(epNodeTip(V, ep('ashen', 'ashfall')).foot, 'Needs 4 points in this Epithet.');
      assert(epNodeTip(V, ep('ashen', 'forgeborn')).lines.includes(`${CALLING_WORDS.capstone}.`), 'the capstone');
      for (const k of Object.keys(CALLING_WORDS.fail)) eq(b2FailText(k, 'calling'), CALLING_WORDS.fail[k], k);
      eq(b2FailText('epithet', 'learn'), CALLING_WORDS.fail.epithet);
      eq(b2FailText('gold', 'respec'), 'Not enough gold.', 'a respec\'s words unchanged');
    },
  },
  {
    name: 'epithet trainer: from 40 the Warden trainer offers "Choose an Epithet."; its page lists both with Choose buttons that send b2_calling; under 40, another class, or the flag off: no offer',
    fn() {
      const fakeG = new Proxy({ lh: 11, big: false, textW: (s) => String(s).length * 5, mid: (n) => n,
        wrap: (s, w) => { const out = []; let ln = ''; for (const word of String(s).split(' ')) { const t = ln ? `${ln} ${word}` : word; if (t.length * 5 > w && ln) { out.push(ln); ln = word; } else ln = t; } if (ln) out.push(ln); return out; },
        clip: (s) => s, ls: (n) => n, text: () => {}, portrait: () => false }, { get: (o, k) => (k in o ? o[k] : () => 0) });
      for (const L of [{ touch: false, minHit: 0, W: 640, H: 360 }, { touch: true, minHit: 41, W: 780, H: 360 }, { touch: true, minHit: 44, W: 640, H: 1385 }]) {
        const run = (level, cls, calling) => {
          const sent = [];
          const st = { dialog: dialogFromInteract({ type: 'interact', id: 77, npc: 'holt', trainer: { cls: 'warden', offer: [] } }), open: new Set() };
          Object.assign(st.dialog, { offers: [], turnins: [], progress: [], soon: [] });
          const m = { ...model(level, calling), player: { cls, clsName: 'Warden', level }, bar: [] };
          const act = { b2: (c) => sent.push(c), send: (c) => sent.push(c), closeDialog: noop, openVendor: noop, close: noop };
          const draw = () => { const regions = []; drawDialog(ctx, { g: fakeG, L }, m, st, regions, act); return regions; };
          return { st, draw, sent };
        };
        let r = run(45, 'warden', view(45));
        const opt = r.draw().find((x) => x.label === CALLING_WORDS.chooseOpt);
        assert(opt, 'the offer');
        opt.on();
        eq(r.st.dialog.page, 'epithet');
        const page = r.draw();
        for (const id of ['ashen', 'lanternward']) {
          const b = page.find((x) => x.label === `epithet:${id}`);
          assert(b, `${id}: Choose`);
          if (L.touch) assert(b.rect.h >= L.minHit, `${id}: a touch target`);
          b.on();
          eq(JSON.stringify(r.sent.pop()), JSON.stringify({ t: 'b2_calling', calling: id, npc: 77 }));
        }
        r = run(45, 'warden', view(45, 'ashen'));
        assert(r.draw().some((x) => x.label === CALLING_WORDS.changeOpt), 'chosen: "Change my Epithet."');
        r.st.dialog.page = 'epithet';
        assert(!r.draw().some((x) => x.label === 'epithet:ashen') && r.draw().some((x) => x.label === 'epithet:lanternward'), 'the chosen one has no button');
        for (const [lv, cls, V] of [[39, 'warden', view(39)], [45, 'mender', view(45)], [45, 'warden', null]]) {
          const q = run(lv, cls, V);
          assert(!q.draw().some((x) => x.label === CALLING_WORDS.chooseOpt), `no offer: L${lv} ${cls} ${V ? 'flag on' : 'flag off'}`);
        }
      }
    },
  },
  {
    name: 'epithet range: the build sheet steps an Epithet by the real rules (at most level - 40, tiers, the shared pool) and the engine takes it; the flag off has none',
    fn() {
      const base = buildContent(), C = applyCalling(base);
      eq(RB.epithetsOf(base, 'warden').length, 0, 'flag off: none');
      eq(RB.epithetsOf(C, 'warden').map((x) => x.id).join(','), 'ashen,lanternward');
      eq(RB.epithetsOf(C, 'mender').length, 0, 'slice 1: the Warden only');
      let b = RB.namedBuild(C, 'warden', 'forge_reaver', { ...RB.standardHero(C), level: 50 });
      eq(JSON.stringify(RB.engineSpec(b)), JSON.stringify(RB.engineSpec(RB.namedBuild(base, 'warden', 'forge_reaver', { ...RB.standardHero(base), level: 50 }))), 'no Epithet: the spec as today');
      b = RB.pickEpithet(C, b, 'ashen').next;
      eq(RB.epithetWhy(C, b, ep('ashen', 'kiln_heat')), 'No points left: take one off a track first.', 'a full build: the pool is shared');
      // take ten track points off, then the Epithet's path
      const ranks = { ...b.ranks };
      let off = 10;
      for (const id of [...Object.keys(ranks)].reverse()) { while (off && ranks[id] > 0 && !RB.stepTalent(b, id, ranks[id] - 1).why) { ranks[id]--; off--; } if (!ranks[id]) delete ranks[id]; }
      b = { ...b, ranks };
      eq(RB.points(b).free, 10, 'ten free');
      eq(RB.epithetWhy(C, b, ep('ashen', 'ash_edge')), 'Needs 2 points in this Epithet.');
      for (const id of CALLINGS.warden[0].path) { const st = RB.stepEpithet(C, b, id, ((b.calling.ranks || {})[id] || 0) + 1); assert(!st.why, `${id}: ${st.why}`); b = st.next; }
      eq(RB.points(b).free, 0); eq(RB.points(b).ep, 10);
      eq(RB.epithetWhy(C, b, ep('ashen', 'cinder_skin')), 'At most 10 points in an Epithet at level 50.');
      const b8 = { ...b, calling: { id: 'ashen', ranks: Object.fromEntries(Object.entries(b.calling.ranks).filter(([id]) => !id.endsWith('cinder_skin'))) } };
      eq(RB.stepEpithet(C, b8, ep('ashen', 'kiln_heat'), 0).why, 'A deeper talent needs that point.', 'never breaks a deeper tier');
      const R = createRange({ content: C, ...RB.engineSpec(b), seed: 1 });
      eq(R.hero.build.calling, 'ashen');
      eq(R.points().calling.spent, 10, 'the engine counts it');
      eq(R.world.internals.data.ability(R.hero, 'warden_strike').effects.find((f) => f.type === 'damage').school, 'fire', 'Forgeborn in the range');
      let threw = '';
      try { createRange({ content: C, ...RB.engineSpec({ ...b, calling: { id: 'ashen', ranks: { [ep('ashen', 'forgeborn')]: 1 } } }), seed: 1 }); } catch (e) { threw = String(e.message); }
      assert(/epithet refused \(rules\)/.test(threw), `the rules: ${threw}`);
    },
  },
];
