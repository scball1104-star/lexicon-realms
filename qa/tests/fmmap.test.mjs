// The Far Margin's drafted ground on the big world map (lane fmmap, backlog 36; 12/2 digest default). The minimap
// papers over the mark areas a hero has not inked (src/ui/margin_marks.js); the world map now does the same, in both
// skins: Classic (menus.js drawMap, the 'flat' paper) and Lantern (the map pass, minimap.js drawWorld, the 'vellum'
// paper, under the lettering). It reads the hero's own inked list (env.me.margin), so it shows from any zone.
import { assert, eq } from './_helpers.mjs';
import { drawMap } from '../../src/ui/menus.js';
import { createMinimapBook, createMapPass } from '../../src/ui/minimap.js';
import { marginRuns } from '../../src/ui/margin_marks.js';
import { ZONES } from '../../src/data/maps/index.js';

const noop = () => {};
const FLAT = 'fillStyle=rgba(216,208,186,0.92)';
const VELLUM = 'fillStyle=rgba(226,218,196,0.9)';
const FM = ZONES.far_margin;
const ALL = FM.marks.map((k) => k.id);

/** A canvas stand-in whose 2D context records every call (name and numeric args) and fillStyle/strokeStyle sets. */
function recorder() {
  const log = [];
  const ctx = new Proxy({}, {
    get: (o, k) => (k in o ? o[k] : k === 'globalAlpha' ? 1 : k === 'getTransform' ? undefined : k === 'createLinearGradient' ? () => ({ addColorStop: noop })
      : (...a) => { log.push(`${String(k)}(${a.map((v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : typeof v === 'string' ? v : typeof v)).join(',')})`); }),
    set: (o, k, v) => { if (k === 'fillStyle' || k === 'strokeStyle') log.push(`${k}=${v}`); o[k] = v; return true; },
  });
  const makeCanvas = (w, h) => ({ width: w, height: h, getContext: () => ctx });
  return { ctx, log, makeCanvas };
}

function stubG(skin) {
  const t = { big: false, lh: 11, skin: skin ? { id: 'lantern' } : null, wrap: (s) => [String(s)], clip: (s) => String(s), textW: (s) => String(s).length * 5, ls: (n) => n, mid: (n) => n };
  return new Proxy(t, { get: (o, k) => (k in o ? o[k] : () => 0) });
}

/** Draw the world map on the Far Margin page for a hero with `inked` marks, standing in `here` (null: no minimap). */
function draw(inked, { skin = false, here = null, me = true } = {}) {
  const rec = recorder();
  const book = createMinimapBook(ZONES, rec.makeCanvas, { art: false });
  const specs = [];
  const mapPass = skin ? { enabled: true, world: (s) => specs.push(s) } : null;
  const env = { g: stubG(skin), mapBook: book, mapPass, L: { minHit: 15, touch: false }, zoneList: Object.values(ZONES).map((z) => ({ id: z.id, name: z.name })),
    zoneKind: (id) => (ZONES[id] || {}).kind, flights: [], me: me ? { id: 1, margin: [...inked] } : null };
  const m = { minimap: here ? { zone: here, x: 64 * 16, y: 50 * 16, markers: [], areas: [] } : null, nav: null, tracked: [], quests: [] };
  const st = { mapZone: 'far_margin', now: 0 };
  rec.log.length = 0;
  drawMap(rec.ctx, env, m, st, [], { close: noop, selectQuest: noop });
  return { log: rec.log, specs, st };
}

const papers = (log, style) => {
  // the fillRects drawn right after the paper colour is set (the runs), until the next fillStyle
  let on = false, n = 0;
  for (const s of log) { if (s.startsWith('fillStyle=')) on = s === style; else if (on && s.startsWith('fillRect(')) n++; }
  return n;
};

export const tests = [
  {
    name: 'fmmap Classic world map: the Far Margin\'s drafted ground is paper, inked ground is the baked map, from any zone',
    fn() {
      const none = draw([]);
      const want = marginRuns(FM, []).length;
      assert(want > 50, `the Far Margin has drafted runs (${want})`);
      eq(papers(none.log, FLAT), want, 'every drafted run papered (one fillRect a run)');
      const di = none.log.findIndex((s) => s.startsWith('drawImage('));
      const pi = none.log.indexOf(FLAT);
      assert(di >= 0 && pi > di, 'paper drawn over the baked map image, not under it');
      const some = draw(['fm_mark_pans_w', 'fm_mark_pans_e']);
      eq(papers(some.log, FLAT), marginRuns(FM, ['fm_mark_pans_w', 'fm_mark_pans_e']).length, 'the Salt Pans inked: fewer runs, exactly the minimap\'s');
      assert(papers(some.log, FLAT) < want, 'inking takes paper away');
      eq(papers(draw(ALL).log, FLAT), 0, 'every mark inked: no paper at all');
      // the hero stands in Lampfall and looks at the Far Margin page: still the hero's own map
      eq(papers(draw([], { here: 'lampfall' }).log, FLAT), want, 'from another zone, the same drafted ground');
      // no hero (no snapshot entity): nothing guessed
      eq(papers(draw([], { me: false }).log, FLAT), 0, 'no hero, no paper');
    },
  },
  {
    name: 'fmmap other zones: a zone without survey marks draws exactly as before (no paper, no extra calls)',
    fn() {
      const rec = recorder();
      const book = createMinimapBook(ZONES, rec.makeCanvas, { art: false });
      const run = (me) => {
        const env = { g: stubG(false), mapBook: book, mapPass: null, L: { minHit: 15 }, zoneList: Object.values(ZONES).map((z) => ({ id: z.id, name: z.name })),
          zoneKind: (id) => (ZONES[id] || {}).kind, flights: [], me };
        rec.log.length = 0;
        drawMap(rec.ctx, env, { minimap: null, nav: null, tracked: [], quests: [] }, { mapZone: 'lampfall', now: 0 }, [], { close: noop, selectQuest: noop });
        return rec.log.join('\n');
      };
      run(null);                                            // the first draw bakes the flat map image (cached after)
      const a = run(null), b = run({ id: 1, margin: ALL });
      assert(a === b, 'Lampfall: the hero\'s inked list changes nothing');
      assert(!a.includes(FLAT), 'no paper on Lampfall');
    },
  },
  {
    name: 'fmmap Lantern world map: the pass gets the drafted runs (key changes on inking) and papers them under the lettering',
    fn() {
      // the Lantern path measures place names on a canvas from `document` (minimap.js serifWidth, cached once per
      // process); earlier test files leave a bare document stub behind, so lend one that can measure
      const had = 'document' in globalThis, prev = globalThis.document;
      globalThis.document = { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => ({ measureText: (s) => ({ width: String(s).length * 46 }) }) }) };
      try { lantern(); } finally { if (had) globalThis.document = prev; else delete globalThis.document; }
    },
  },
];

/** The Lantern checks (run with a measuring document, see above). */
function lantern() {
  const none = draw([], { skin: true, here: 'far_margin' });
  eq(none.specs.length, 1, 'the pass asked once');
  const s0 = none.specs[0];
  eq(JSON.stringify(s0.margin), JSON.stringify(marginRuns(FM, [])), 'the same runs the minimap draws');
  const s1 = draw(['fm_mark_hamlet'], { skin: true, here: 'far_margin' }).specs[0];
  assert(s1.key !== s0.key, 'inking a mark changes the composed layer key (it is redrawn)');
  eq(s1.margin.length, marginRuns(FM, ['fm_mark_hamlet']).length, 'the hamlet inked');
  eq(draw(ALL, { skin: true, here: 'far_margin' }).specs[0].margin, null, 'all inked: no runs');
  // the real pass: the vellum paper goes into the composed layer after the baked view and before the lettering
  const rec = recorder();
  const book = createMinimapBook(ZONES, rec.makeCanvas, { art: { bake: (zi, ppt, tx0, ty0, tw, th) => ({ w: Math.round(tw * ppt), h: Math.round(th * ppt), data: new Uint8ClampedArray(Math.round(tw * ppt) * Math.round(th * ppt) * 4) }) } });
  const pass = createMapPass(book, rec.makeCanvas);
  const spec = { ...s0, labels: [{ text: 'Unmarked', size: 7, style: 'italic', color: '#7a2a1e', x: 10, y: 10 }] };
  pass.begin(); pass.world(spec); pass.draw(rec.ctx, { base: 2, ox: 0, oy: 0 });
  const pi = rec.log.indexOf(VELLUM);
  assert(pi >= 0, 'vellum paper drawn');
  eq(papers(rec.log, VELLUM), s0.margin.length, 'one fillRect a run');
  const li = rec.log.findIndex((x, i) => i > pi && x.startsWith('fillText('));
  assert(li > pi, 'lettering after the paper (place names stay readable)');
  // once the baked view has arrived (a frame or two), frames with the same key reuse the composed layer
  for (let i = 0; i < 3; i++) { pass.begin(); pass.world(spec); pass.draw(rec.ctx, { base: 2, ox: 0, oy: 0 }); }
  rec.log.length = 0;
  pass.begin(); pass.world(spec); pass.draw(rec.ctx, { base: 2, ox: 0, oy: 0 });
  eq(rec.log.indexOf(VELLUM), -1, 'cached: not redrawn every frame');
}
