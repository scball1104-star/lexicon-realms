// The training range's area and buff screens (BACKLOG 198): the engine room passes the sandbox's own area and buff
// numbers, the words for every shape, the new targets, the stage's fit, and the tapped hit's area part.
// The numbers themselves are proved in qa/sim/rangearea.test.mjs; the real screen in a browser is qa/integrate/range_area.py.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createRange } from '../../src/sim/range.js';
import { createRangeHost } from '../../src/range/range_host.js';
import * as B from '../../src/ui/range_build.js';
import { shapeText, areaText, areaRows, upText, buffDid } from '../../src/ui/range_parts.js';
import { fitScene } from '../../src/ui/range_stage.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const content = buildContent();
const CLASSES = Object.keys(content.builds2.classes);
const DASHES = /[‒–—―]/;
const std = () => B.standardHero(content);
const spec = (cls, target) => B.targetSpec({ target, foe: 'plain', spot: B.firstSpot(cls) });

function rig() {
  let t = 0, n = 0;
  const jobs = new Map(), out = [];
  const H = createRangeHost({ content, post: (m) => { out.push(JSON.parse(JSON.stringify(m))); }, now: () => t, later: (f, ms) => { jobs.set(++n, { f, at: t + ms }); return n; }, cancel: (id) => jobs.delete(id) });
  const turn = (ms) => { const end = t + ms; for (;;) { const next = [...jobs].filter(([, j]) => j.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!next) break; t = Math.max(t, next[1].at); jobs.delete(next[0]); next[1].f(); } t = end; };
  return { H, out, turn, state: () => out.filter((m) => m.t === 'state').pop() };
}

export const tests = [
  {
    name: 'rangearea_ui engine room: area per skill, buffs, rings and where things stand are the sandbox\'s own; a tapped hit carries its use',
    fn() {
      for (const cls of CLASSES) for (const target of ['pack', 'bosspack']) {
        const r = rig(), b = B.namedBuild(content, cls, null, std());
        r.H.handle({ t: 'set', n: 1, spec: B.engineSpec(b), targets: spec(cls, target), bar: b.bar });
        assert(r.out.find((m) => m.n === 1).ok, `${cls} ${target}: set`);
        r.H.handle({ t: 'play', auto: true, speed: 20 });
        r.turn(1500);
        const s = r.state(), R = r.H.range, m = R.meter();
        eq(s.place.foes.length, 5, `${cls} ${target}: five stand`);
        eq(JSON.stringify(s.place), JSON.stringify(R.layout()), `${cls}: where they stand`);
        for (const k of s.skills) {
          const x = m.skills.find((y) => y.id === k.id);
          for (const f of ['casts', 'uses', 'foesPerUse', 'mostFoes', 'onMain', 'onOthers']) eq(k[f], x[f], `${cls} ${k.id} ${f}`);
          eq(JSON.stringify(k.area), JSON.stringify(x.area), `${cls} ${k.id} area`);
        }
        eq(JSON.stringify(s.buffs), JSON.stringify(m.buffs), `${cls} buffs`);
        assert(s.rings.length <= 8, 'the last rings only');
        const rows = areaRows(s.skills);
        for (const x of rows) assert(Math.abs(x.main + x.others - s.skills.find((k) => k.id === x.id).total) < 1e-6, `${cls} ${x.id}: main + others`);
        for (const [i, x] of s.last.entries()) {
          r.H.handle({ t: 'hit', n: 50 + i, id: x.id });
          const h = r.out.find((y) => y.n === 50 + i).hit;
          assert(h.use, `${cls} ${h.name}: the hit knows its use`);
          assert(h.use.foes >= 1 && h.use.total >= h.dealt - 1e-6, `${cls} ${h.name}: its use has it`);
          eq(JSON.stringify(h.use.area), JSON.stringify(R.areaOf(x.skill)), `${cls} ${h.name}: area words`);
        }
        r.H.stop();
      }
    },
  },
  {
    name: 'rangearea_ui words: every skill\'s reach reads plainly in every class, and each shape says its size in tiles',
    fn() {
      eq(shapeText({ shape: 'circle', at: 'self', radius: 32, max: 4 }), 'Circle, 2 tiles round you, up to 4 foes', 'circle');
      eq(shapeText({ shape: 'cone', radius: 32, angle: 120, max: 4 }), 'Cone, 2 tiles long, 120 degrees wide, up to 4 foes', 'cone');
      eq(shapeText({ shape: 'circle', at: 'ground', radius: 40, max: 8 }), 'Circle, 2.5 tiles where you aim, up to 8 foes', 'ground');
      eq(shapeText({ shape: 'jump', count: 1, radius: 48, pct: 0.5 }), 'Jumps to 1 more foe within 3 tiles for 50%', 'jump');
      eq(shapeText({ shape: 'bounce', count: 5, radius: 96 }), 'Bounces to 5 foes, each within 6 tiles of the last', 'bounce');
      eq(shapeText({ shape: 'line', length: 256, width: 16 }), 'Line, 16 tiles long, 1 tile wide', 'line');
      eq(areaText([]), 'One target', 'nothing spreads');
      let shapes = new Set();
      for (const cls of CLASSES) {
        const R = createRange({ content, cls, targets: { kind: 'pack', count: 5, layout: 'cluster' } });
        for (const id of [...R.skills(), 'auto']) {
          const list = R.areaOf(id), t = areaText(list);
          list.forEach((a) => shapes.add(a.shape));
          assert(t && !/undefined|NaN|null|\[object/.test(t) && !DASHES.test(t), `${id}: ${t}`);
        }
      }
      for (const k of ['circle', 'cone', 'near', 'bounce', 'zone']) assert(shapes.has(k), `a ${k} in the classes' skills`);
      eq(upText({ upOnYou: 1, upOnFoes: 0 }), 'Up on you 100% of the fight', 'up');
      eq(upText({ upOnYou: 0, upOnFoes: 0.483 }), 'Up on foes 48% of the fight', 'up on foes');
      eq(buffDid({ added: 257.4, share: 0.0741, saved: 0, crit: 0, mostStacks: 1 }), 'added 257 damage (7.4% of all)', 'added');
      eq(buffDid({ added: 0, saved: 0, crit: 0.05, mostStacks: 5, stacks: 3.25 }), 'crit chance +5%, 3.3 stacks on average, 5 at most', 'stacks');
      for (const f of ['src/ui/range_parts.js', 'src/ui/range_stage.js', 'src/ui/range_ui.js', 'src/sim/range.js', 'src/range/range_host.js', 'src/ui/range_build.js', 'src/ui/range_css.js']) assert(!DASHES.test(read(f)), `${f}: no long dashes`);
    },
  },
  {
    name: 'rangearea_ui targets: Pack of 5 is packed, Boss and 4 is a boss with four, both taken by the engine',
    fn() {
      const p = B.targetSpec({ target: 'pack', foe: 'plain', spot: 'close' }), bp = B.targetSpec({ target: 'bosspack', foe: 'armored', spot: 'far' });
      eq(JSON.stringify([p.kind, p.count, p.layout]), JSON.stringify(['pack', 5, 'cluster']), 'pack');
      eq(JSON.stringify([bp.kind, bp.adds, bp.layout, bp.distance, bp.traits[0]]), JSON.stringify(['boss', 4, 'cluster', 112, 'armored']), 'boss and four');
      const one = B.targetSpec({ target: 'one', foe: 'plain', spot: 'close' });
      assert(!('adds' in one) && !('layout' in one), 'one dummy is as it was');
      const R = createRange({ content, cls: 'scribe', targets: bp });
      eq(R.targets.length, 5, 'five');
      assert(R.world.get(R.targets[0]).mob.boss && !R.world.get(R.targets[1]).mob.boss, 'a boss and plain dummies');
    },
  },
  {
    name: 'rangearea_ui stage: the hero and every target fit the stage at desktop and phone sizes, close and far',
    fn() {
      for (const cls of ['warden', 'scribe']) for (const target of ['one', 'pack', 'boss', 'bosspack']) for (const spot of ['close', 'far']) {
        const place = createRange({ content, cls, targets: B.targetSpec({ target, foe: 'plain', spot }) }).layout();
        for (const [w, H] of [[760, 190], [360, 160], [600, 160], [330, 160]]) {
          const f = fitScene(place, w, H);
          assert(f.z >= 0.6 && f.z <= 2.2, `scale ${f.z}`);
          for (const p of [place.hero, ...place.foes]) {
            const x = f.ox + p.x * f.z, y = f.oy + p.y * f.z;
            assert(x >= 10 * f.z && x <= w - 10 * f.z && y - 46 * f.z >= 0 && y <= H, `${cls} ${target} ${spot} ${w}x${H}: (${x}, ${y}) off the stage`);
          }
        }
      }
    },
  },
];
