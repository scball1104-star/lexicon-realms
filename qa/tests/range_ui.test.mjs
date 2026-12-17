// The training range's screens (BACKLOG 167): the build sheet, the engine room behind the screen, the words, the ways in.
// The engine itself is qa/sim/range.test.mjs; the real screen in a browser is qa/integrate/range_ui.py.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq, newWorld } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createRange, recompute } from '../../src/sim/range.js';
import { hashString } from '../../src/sim/index.js';
import { createRangeHost, FAIR_SECONDS } from '../../src/range/range_host.js';
import { openEngine } from '../../src/range/range_client.js';
import * as B from '../../src/ui/range_build.js';
import { chainRows, changeRows, deltaText, num } from '../../src/ui/range_parts.js';
import { BitmapFont } from '../../src/core/font.js';
import { createGfx } from '../../src/ui/gfx.js';
import { hudLayout, hitPx } from '../../src/ui/layout.js';
import { drawTitle } from '../../src/ui/title.js';
import { drawHelp } from '../../src/ui/help.js';
import { createLookUI } from '../../src/ui/create_screen.js';
import { drawTalents2 } from '../../src/ui/talents2.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const content = buildContent();
const CLASSES = Object.keys(content.builds2.classes);
const FILES = ['src/range/range_host.js', 'src/range/range_client.js', 'src/range/range_worker.js', 'src/range/range_open.js', 'src/ui/range_ui.js', 'src/ui/range_parts.js', 'src/ui/range_stage.js', 'src/ui/range_build.js', 'src/ui/range_css.js'];
const DASHES = /[‒–—―]/;
const freeze = (o) => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(freeze); } return o; };
const std = () => B.standardHero(content);
const one = (cls, more = {}) => B.targetSpec({ target: 'one', foe: 'plain', spot: B.firstSpot(cls), ...more });

/** A host on a clock the test turns by hand. */
function rig() {
  let t = 0, n = 0;
  const jobs = new Map(), out = [];
  const H = createRangeHost({ content, post: (m) => { out.push(JSON.parse(JSON.stringify(m))); }, now: () => t, later: (f, ms) => { jobs.set(++n, { f, at: t + ms }); return n; }, cancel: (id) => jobs.delete(id) });
  const turn = (ms) => { const end = t + ms; for (;;) { const next = [...jobs].filter(([, j]) => j.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!next) break; t = Math.max(t, next[1].at); jobs.delete(next[0]); next[1].f(); } t = end; };
  const answer = (k) => { for (let i = 0; i < 20000 && !out.some((m) => m.t === 'reply' && m.n === k); i++) turn(50); return out.find((m) => m.t === 'reply' && m.n === k); };
  return { H, out, jobs, turn, answer, state: () => out.filter((m) => m.t === 'state').pop() };
}
const set = (r, b, targets, n = 1) => { r.H.handle({ t: 'set', n, spec: B.engineSpec(b), targets, bar: b.bar }); return r.out.find((m) => m.t === 'reply' && m.n === n); };

// a real save of a level 23 hero, made by the sim itself
function aSave(cls = 'scribe') {
  const { world } = newWorld(7);
  const id = world.addPlayer({ name: 'Wolfeschlegel', cls, level: 23 });
  const e = world.get(id);
  return { world, id, save: JSON.parse(JSON.stringify({ name: e.name, cls: e.cls, look: e.look, level: e.level, equip: e.equip, known: e.known, bar: e.bar, gold: e.gold, ...world.saveFields(id) })) };
}

const font = new BitmapFont(json('assets/ui/font.json')), large = new BitmapFont(json('assets/ui/font_large.json'), null, { fallback: font });
const noop = () => {}, grad = () => ({ addColorStop: noop });
const ctx = new Proxy({}, { get: (_, k) => (k === 'globalAlpha' ? 1 : k === 'canvas' ? { width: 640, height: 360 } : k === 'getTransform' ? () => ({ e: 0, f: 0 }) : k === 'createLinearGradient' || k === 'createRadialGradient' ? grad : noop), set: () => true });
function gfx() {
  const g = createGfx({ font, large, win: { frames: {}, colors: {} }, ui: { frames: {}, slices: {} }, makeCanvas: () => ({ getContext: () => ctx }) });
  for (const k of ['window', 'rect', 'outline', 'icon', 'iconIn', 'gauge', 'num', 'scrim', 'line', 'sweep']) g[k] = noop;
  return g;
}
const LAYERS = [{ name: 'desktop', touch: false, W: 640, H: 360 }, { name: 'phone 844x390', touch: true, W: 780, H: 360, css: 844 / 780 }, { name: 'phone 667x375', touch: true, W: 640, H: 360, css: 667 / 640 }, { name: 'phone 390x844 upright', touch: true, W: 640, H: 1385, css: 390 / 640 }];
const envFor = (ly, g) => ({ g, L: hudLayout({ touch: ly.touch, minHit: ly.touch ? hitPx(ly.css) : 15, W: ly.W, H: ly.H }), hover: null, charArt: { portrait: noop, draw: noop, looks: () => [] }, art: { logo: { width: 400, height: 80 } }, scratch: () => ({ getContext: () => ctx }) });
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (r, L) => r.x >= 0 && r.y >= 0 && r.x + r.w <= L.W && r.y + r.h <= L.H;

export const tests = [
  {
    name: 'range_ui build sheet: every named build of every class, at level 50 and lower, is one the engine takes; the bar holds real skills',
    fn() {
      for (const cls of CLASSES) for (const x of content.builds2.classes[cls].builds) for (const level of [50, 23, 4]) {
        const b = B.namedBuild(content, cls, x.id, { ...std(), level }), r = rig(), ok = set(r, b, one(cls));
        assert(ok.ok, `${x.id} at ${level}: ${ok.reason}`);
        eq(ok.points.spent, B.points(b).spent, `${x.id} points`);
        assert(b.bar.length >= 3 && b.bar.length <= B.BAR_MAX && b.bar.every((id) => r.H.range.skills().includes(id)), `${x.id}: bar ${b.bar}`);
        r.H.stop();
      }
    },
  },
  {
    name: 'range_ui build sheet: a talent step says no exactly when the engine does, and a fork swaps sides',
    fn() {
      for (const cls of CLASSES) {
        const R = createRange({ content, cls }), nodes = Object.values(content.builds2.classes[cls].nodes);
        for (const start of [{}, B.namedBuild(content, cls, null, std()).ranks]) {
          const b = { ...std(), cls, ranks: start, passives: [], bar: [] };
          for (const n of nodes) {
            const was = b.ranks[n.id] || 0;
            if (was >= n.maxRanks) continue;
            const s = B.stepTalent(b, n.id, was + 1);
            eq(R.setRanks(s.next.ranks).ok, s.why === '', `${cls} ${n.name} ${was} to ${was + 1}: ${s.why}`);
            if (n.fork) assert(!nodes.some((m) => m.id !== n.id && m.fork && m.track === n.track && m.tier === n.tier && s.next.ranks[m.id]), `${n.name} leaves one side`);
          }
        }
      }
    },
  },
  {
    name: 'range_ui build sheet: a passive pick keeps one side of each pick; the bar stops at eight and never goes empty',
    fn() {
      for (const cls of CLASSES) {
        let b = { ...std(), cls, ranks: {}, passives: [], bar: ['x'] };
        const R = createRange({ content, cls });
        for (const a of B.classSkills(content, cls).filter(B.isPassive)) { b = B.stepPassive(content, b, a.id).next; assert(b.passives.includes(a.id)); assert(R.setPassives(b.passives).ok, `${a.id}: ${b.passives}`); }
        const full = B.namedBuild(content, cls, null, std()), all = R.skills();
        let f = { ...full, bar: all.slice(0, B.BAR_MAX) };
        assert(B.stepSkill(content, f, all[B.BAR_MAX]).no, 'a ninth skill is refused');
        while (!B.stepSkill(content, f, f.bar[0]).no) f = B.stepSkill(content, f, f.bar[0]).next;
        eq(f.bar.length, 1, 'one skill stays');
      }
    },
  },
  {
    name: 'range_ui engine room: the numbers on the screen are the sandbox\'s own, and a tapped hit ends in the real hit',
    fn() {
      for (const cls of CLASSES) {
        const r = rig(), b = B.namedBuild(content, cls, null, std());
        set(r, b, one(cls, { target: 'pack' }));
        r.H.handle({ t: 'play', auto: true, speed: 20 });
        r.turn(2000);
        const s = r.state(), m = r.H.range.meter();
        assert(m.seconds > 20, `${cls}: ${m.seconds} s went by at 20x`);
        for (const k of ['seconds', 'total', 'dps', 'crits', 'hits']) eq(s[k], m[k], `${cls} ${k}`);
        eq(s.skills.reduce((n, x) => n + x.total, 0), m.total, `${cls} skills add up`);
        eq(JSON.stringify(s.summons.map((x) => [x.id, x.uptime, x.remaining])), JSON.stringify(m.summons.map((x) => [x.id, x.uptime, x.remaining])), `${cls} summons`);
        assert(s.trend.length > 5 && Math.abs(s.trend[s.trend.length - 1].whole - m.dps) < 0.02 * m.dps + 1, `${cls}: the whole-fight line ends at the DPS`);
        eq(s.last.length, 8, `${cls} last hits`);
        s.last.forEach((x, i) => {
          r.H.handle({ t: 'hit', n: 100 + i, id: x.id });
          const h = r.out.find((y) => y.n === 100 + i).hit;
          eq(h.dealt, x.dealt, 'the same hit');
          assert(Math.abs(h.rows[h.rows.length - 1].run - h.dealt) < 1e-6, `${cls} ${h.name}: the chain ends at ${h.rows[h.rows.length - 1].run}, the hit was ${h.dealt}`);
          assert(Math.abs(recompute(h.rows) - h.dealt) < 1e-6, `${cls} ${h.name}: the shown steps make the hit`);
          const rows = chainRows(h.rows);
          assert(/^Base|^Added/.test(rows[0].head[0]) && !rows.some((y) => /undefined|NaN|null/.test(JSON.stringify(y).replace(/"lost":false/g, ''))), JSON.stringify(rows));
          eq(rows[rows.length - 1].run, num(h.dealt), 'the page ends in the hit');
        });
        r.H.stop();
      }
    },
  },
  {
    name: 'range_ui engine room: a press is one real cast, a refused press says why, the clock waits when nothing happens',
    fn() {
      const r = rig(), b = B.namedBuild(content, 'mender', null, std());
      set(r, b, one('mender'));
      r.turn(3000);
      eq(r.H.range.world.tick, 0, 'no time passes before the first press');
      r.H.handle({ t: 'press', id: 'mender_brand' });
      r.turn(20000);
      const s = r.state();
      assert(s.skills.length === 1 && s.skills[0].id === 'mender_brand' && s.total > 0, JSON.stringify(s.skills));
      assert(s.waiting, 'the clock stopped after the last tick'); const at = r.H.range.world.tick; r.turn(5000); eq(r.H.range.world.tick, at, 'and stays stopped');
      r.H.handle({ t: 'reset' }); r.turn(200);
      eq(r.state().total, 0, 'reset');
      const w = rig(); set(w, { ...B.namedBuild(content, 'warden', null, std()) }, one('warden'));
      w.H.handle({ t: 'press', id: 'warden_furnace_form' }); w.turn(1000);
      eq(w.out.find((m) => m.t === 'fail').reason, 'resource', 'no Resolve yet');
      // paused: nothing moves
      r.H.handle({ t: 'play', auto: true, paused: true }); const t0 = r.H.range.world.tick; r.turn(2000); eq(r.H.range.world.tick, t0, 'paused');
    },
  },
  {
    name: 'range_ui engine room: a compare is the engine\'s own answer, a step at a time with progress; a newer question drops the older',
    async fn() {
      const { compareTalent, averageFightSteps, finish } = await import('../../src/sim/range.js');
      const { chooser } = await import('../../src/range/range_host.js');
      const r = rig(), b = { ...B.namedBuild(content, 'mender', 'lamplighter', std()) }, id = 'b2_mender_dawnbrand_searing_name', s = B.stepTalent(b, id, b.ranks[id] - 1), targets = one('mender');
      const ask = (n) => r.H.handle({ t: 'compare', n, spec: B.engineSpec(b), after: B.engineSpec(s.next), change: s.change, targets, bar: b.bar, base: { spec: B.engineSpec(b), bar: b.bar } });
      ask(5); ask(6);
      eq(r.answer(5).reason, 'dropped', 'the older one');
      const a = r.answer(6), want = compareTalent({ content, cls: 'mender', level: 50, gear: 'standard', ranks: b.ranks, passives: b.passives, seed: 1 }, s.change);
      eq(JSON.stringify(a.compare.skills), JSON.stringify(want.skills.filter((x) => x.changed)), 'the same rows');
      eq(JSON.stringify(a.compare.notes), JSON.stringify(want.notes), 'the same notes');
      const fight = (ranks) => finish(averageFightSteps({ content, cls: 'mender', level: 50, gear: 'standard', ranks, passives: b.passives, seed: 1, targets }, FAIR_SECONDS, (R) => chooser(R, b.bar, targets.distance))).dps;
      eq(a.fair.before.dps, fight(b.ranks), 'before'); eq(a.fair.after.dps, fight(s.next.ranks), 'after');
      assert(a.fair.before.dps > a.fair.after.dps, 'a point less, less damage');
      const told = r.out.filter((m) => m.t === 'progress' && m.n === 6).map((m) => m.done / m.of);
      assert(told.every((x, i) => x <= 1 && (!i || x >= told[i - 1])), `progress only goes up: ${told}`);
      const rows = changeRows(a.compare.skills, b.bar);
      assert(rows.length === 1 && rows[0].id === 'mender_brand' && rows[0].what === 'hit' && rows[0].after < rows[0].before, JSON.stringify(rows));
    },
  },
  {
    name: 'range_ui engine room: a talent that measures nothing says so with a reason, for every class',
    fn() {
      let quiet = 0;
      for (const cls of CLASSES) {
        const r = rig(), b = { ...std(), cls, ranks: {}, passives: [], bar: B.namedBuild(content, cls, null, std()).bar }, t1 = Object.values(content.builds2.classes[cls].nodes).filter((n) => n.tier === 1);
        t1.forEach((n, i) => {
          const s = B.stepTalent(b, n.id, 1);
          r.H.handle({ t: 'compare', n: 10 + i, spec: B.engineSpec(b), after: B.engineSpec(s.next), change: s.change, targets: one(cls), bar: b.bar, base: { spec: B.engineSpec(b), bar: b.bar } });
          const a = r.answer(10 + i);
          assert(a.ok, `${n.name}: ${a.error}`);
          if (!a.compare.changed) { quiet++; assert(a.compare.notes.length > 0, `${n.name} changes nothing and does not say why`); }
          for (const t of a.compare.notes) assert(!DASHES.test(t) && !/_/.test(t), `plain words: ${t}`);
        });
        r.H.stop();
      }
      assert(quiet > 3, `some do nothing measurable (${quiet})`);
    },
  },
  {
    name: 'range_ui: unattributed damage is shown, in its own section',
    fn() {
      const rows = chainRows([{ op: 'add', kind: 'base', name: 'Skill damage', source: { type: 'skill', name: 'Strike' }, value: 100, run: 100 }, { op: 'mul', kind: 'unattributed', name: 'Unattributed', source: null, value: 1.2, run: 120 }]);
      eq(rows.map((x) => (x.head ? x.head[0] : x.name)).join('|'), 'Base|Strike|Unattributed|Unattributed');
      assert(rows[3].lost && rows[3].op === 'x1.2' && rows[3].run === '120');
      eq(deltaText(50, 55), '+10%'); eq(deltaText(50, 50), 'no change'); eq(deltaText(0, 5), 'new');
    },
  },
  {
    name: 'range_ui: sealed: your hero\'s save, the running world and the game content are untouched, whatever is done in the range',
    async fn() {
      const { world, id, save } = aSave();
      const before = hashString(JSON.stringify(world.serialize ? world.serialize() : world.state)), saved = JSON.stringify(save), tables = hashString(JSON.stringify([content.abilities, content.builds2, content.items, content.mobs, content.classes]));
      freeze(save); freeze(world.get(id).build);                // any write to them throws from here on
      const hero = B.ownHero(content, save), mine = B.ownBuild(content, save, hero);
      eq(hero.level, 23); eq(hero.name, 'Wolfeschlegel'); assert(hero.gear !== save.equip, 'a copy of the gear');
      const got = [], E = await openEngine({ content, makeWorker: () => { throw new Error('no worker here'); }, onState: (m) => got.push(m), onProgress: noop, onFail: noop });
      eq(E.kind, 'page', 'without a worker it runs on the page');
      const r = await E.ask({ t: 'set', spec: B.engineSpec(mine), targets: one('scribe'), bar: mine.bar });
      assert(r.ok && r.level === 23 && r.points.total === 23, JSON.stringify(r));
      const n = Object.values(content.builds2.classes.scribe.nodes).find((x) => x.tier === 1), s = B.stepTalent(mine, n.id, 3);
      assert((await E.ask({ t: 'set', spec: B.engineSpec(s.next), targets: one('scribe'), bar: mine.bar })).ok);
      const c = await E.ask({ t: 'compare', spec: B.engineSpec(mine), after: B.engineSpec(s.next), change: s.change, targets: one('scribe'), bar: mine.bar, base: { spec: B.engineSpec(mine), bar: mine.bar } });
      assert(c.ok, c.error);
      E.tell({ t: 'play', auto: true, speed: 20 });
      await new Promise((done) => { setTimeout(done, 500); });
      assert(got.some((m) => m.total > 0), 'it fought');
      E.close();
      const seen = got.length; await new Promise((done) => { setTimeout(done, 250); }); eq(got.length, seen, 'closed: every timer is off');
      eq(JSON.stringify(save), saved, 'the save'); eq(hashString(JSON.stringify(world.serialize ? world.serialize() : world.state)), before, 'the world');
      eq(hashString(JSON.stringify([content.abilities, content.builds2, content.items, content.mobs, content.classes])), tables, 'the content');
    },
  },
  {
    name: 'range_ui: stopping the engine room leaves no timer and lets the sandbox go',
    fn() {
      const r = rig(), b = B.namedBuild(content, 'warden', null, std());
      set(r, b, one('warden')); r.H.handle({ t: 'play', auto: true }); r.H.handle({ t: 'fair', n: 9, spec: B.engineSpec(b), targets: one('warden'), bar: b.bar });
      r.turn(100); assert(r.jobs.size > 0); r.H.stop();
      eq(r.jobs.size, 0, 'timers'); eq(r.H.range, null, 'sandbox'); assert(r.H.idle);
    },
  },
  {
    name: 'range_ui: not in the first load, no way to write, no sample numbers, plain words',
    fn() {
      // the static import graph from main.js (what a page load fetches) has none of it
      const seen = new Set(), walk = (f) => { if (seen.has(f)) return; seen.add(f); for (const m of read(f).matchAll(/(?:^|\n)\s*(?:import|export)[^'"\n]*?from\s*['"](\.[^'"]+)['"]/g)) walk(path.posix.join(path.posix.dirname(f), m[1])); };
      walk('src/main.js');
      assert(seen.size > 100, `graph ${seen.size}`);
      for (const f of [...FILES, 'src/sim/range.js']) assert(!seen.has(f), `${f} is in the first load`);
      assert(/import\('\.\/range\/range_open\.js'\)/.test(read('src/main.js')), 'main.js loads it on demand');
      for (const f of FILES) {
        const s = read(f), code = s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
        assert(!DASHES.test(s), `${f}: no long dashes`);
        assert(!/localStorage|saveHero|saveProgress|store\.(update|add|remove|touch)|\bSAMPLE\b|Math\.random/.test(code), `${f}: no store, no sample numbers`);
      }
      for (const cls of CLASSES) {
        for (const a of B.classSkills(content, cls)) { const t = B.skillText(a); assert(t && !/[{}]/.test(t) && !/damage damage| for for /.test(t), `${a.id}: ${t}`); }
        for (const n of Object.values(content.builds2.classes[cls].nodes)) assert(!/[{}]/.test(B.talentText(n, 1)), n.id);
      }
    },
  },
  {
    name: 'range_ui ways in: the welcome screen (with and without a hero), the creation screen, Help and Talents each have a button that fits and touches no other',
    fn() {
      const hero = { id: 'h1', name: 'Tess', cls: 'wayfinder', look: 1, level: 1, zone: 'town' };
      for (const ly of LAYERS) {
        const g = gfx(), env = envFor(ly, g), L = env.L, opened = [];
        const check = (regions, label, what, min = 0) => {
          const r = regions.find((x) => x.label === label);
          assert(r, `${ly.name} ${what}: the button`);
          assert(inside(r.rect, L), `${ly.name} ${what}: on the screen ${JSON.stringify(r.rect)} ${L.W}x${L.H}`);
          if (ly.touch) assert(r.rect.h >= min && r.rect.w >= min, `${ly.name} ${what}: a full touch target ${JSON.stringify(r.rect)}`);
          for (const o of regions) if (o !== r && (o.kind === 'button' || o.kind === 'class' || o.kind === 'talent' || o.kind === 'name_field')) assert(!overlap(r.rect, o.rect), `${ly.name} ${what}: meets ${o.label || o.id || o.kind} ${JSON.stringify([r.rect, o.rect])}`);
          const n = opened.length; r.on(); eq(opened.length, n + 1, 'it opens the range');
        };
        for (const list of [[], [hero]]) {
          const act = { store: { list: () => list, full: () => false }, go: noop, enter: noop, host: noop, join: noop, restoreHero: noop, range: (o) => opened.push(o || {}) }, regions = [];
          g.textScope(() => drawTitle(ctx, { ...env, title: { news: null } }, { open: new Set() }, regions, act, 0));
          check(regions, 'Training range', `title ${list.length}`, L.minHit);
          for (const r of regions) assert(inside(r.rect, L), `${ly.name} title: ${r.label} on the screen ${JSON.stringify(r.rect)}`);
        }
        {
          const act = { store: { list: () => [], full: () => false }, go: noop, focusName: noop, create: noop, range: (o) => opened.push(o) }, regions = [];
          const st = { mode: 'create', cls: 'inkblade', open: new Set() };
          createLookUI({ st, act, send: noop, toast: noop, say: noop }).drawCreate(ctx, env, regions, 0, (c, l, r, f) => f(), L);
          check(regions, ly.touch ? 'Training range' : 'Try it in the training range', 'create', L.minHit);
          eq(opened[opened.length - 1].cls, 'inkblade', 'on the class being looked at');
        }
        {
          const regions = [];
          const act = { close: noop, setOption: noop, range: (o) => opened.push(o || {}) };
          g.setTextSize(ly.touch ? 'large' : 'normal');
          g.textScope(() => drawHelp(ctx, env, { open: new Set() }, regions, act, {}, {}));
          check(regions, 'help:range', 'help', L.minHit);
          g.setTextSize('normal');
        }
        for (const cls of CLASSES) {
          const regions = [], act = { close: noop, toast: noop, b2: noop, range: (o) => opened.push(o || {}) };
          const m = { player: { cls, level: 50, name: 'Wolfeschlegel', look: 0 }, builds2: { build: { ranks: {}, undo: [], picks: {}, bought: [] }, picks: [], points: { total: 50, spent: 0, free: 50, byTrack: {} } } };
          drawTalents2(ctx, env, m, { now: 0 }, regions, act);
          if (!ly.touch) check(regions, 'b2:range', `talents ${cls}`);
          else if (regions.some((r) => /^b2:(Training range|Range)$/.test(r.label))) check(regions, regions.find((r) => /^b2:(Training range|Range)$/.test(r.label)).label, `talents ${cls}`, L.minHit);
        }
      }
    },
  },
];
