// The training range's 3D stage (range3d lane, 2026-12-18): the pure part (src/render3d/range3d_plan.js) puts the
// dummies where the engine stands them, the rings at their real size and a camera that shows the hero and every dummy;
// the wiring keeps three.js out of the first load and out of a 2D game. The real 3D picture in a browser is
// qa/integrate/range_ui.py --r3d (and the done file's screenshots).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createRange } from '../../src/sim/range.js';
import * as B from '../../src/ui/range_build.js';
import * as P from '../../src/render3d/range3d_plan.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;
const DASHES = /[‒–—―]/;

/** Every place the engine itself makes: each target choice, close and far. */
function places() {
  const content = buildContent(), out = [];
  for (const target of Object.keys(B.TARGETS)) for (const spot of Object.keys(B.SPOTS)) {
    const R = createRange({ content, cls: 'warden', level: 50, gear: 'standard', seed: 1, targets: B.targetSpec({ target, foe: 'plain', spot }) });
    out.push({ name: `${target} ${spot}`, place: R.layout() });
  }
  return out;
}
/** A camera at pos looking at target (y up), fov vertical degrees: a point's NDC x, y and whether it is in front. */
function projector(F, aspect, fov) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };
  const f = unit(sub(F.target, F.pos)), r = unit(cross(f, [0, 1, 0])), u = cross(r, f), t = Math.tan(((fov / 2) * Math.PI) / 180);
  return (p) => { const d = sub(p, F.pos), z = dot(d, f); return { x: dot(d, r) / z / (t * aspect), y: dot(d, u) / z / t, front: z > 0 }; };
}

export const tests = [
  {
    name: 'range3d plan: the dummies stand where the engine stands them, at 16 px a metre, a pack a size smaller, the boss bigger, each turned to the hero',
    fn() {
      for (const { name, place } of places()) {
        const D = P.dummyPlaces(place);
        eq(D.length, place.foes.length, `${name}: one dummy a target`);
        D.forEach((d, i) => {
          const f = place.foes[i];
          assert(near(d.x, f.x / 16) && near(d.z, f.y / 16), `${name} ${i}: at the engine's spot ${JSON.stringify([f, d])}`);
          const k = (f.boss ? P.BOSS_K : 1) * (place.foes.length > 1 ? P.PACKED_K : 1);
          assert(near(d.k, k) && near(d.h, P.DUMMY_H * k), `${name} ${i}: scale ${d.k}`);
          // its front (+z turned by yaw) points at the hero's side and toward the camera (south), so its disc reads
          const fx = Math.sin(d.yaw), fz = Math.cos(d.yaw), hx = place.hero.x / 16 - d.x, hz = place.hero.y / 16 - d.z;
          assert(fx * hx + fz * hz > 0 && fz > 0, `${name} ${i}: faces the hero and the camera (yaw ${d.yaw.toFixed(2)})`);
        });
        assert(D.filter((d) => d.boss).length === (/boss/.test(name) ? 1 : 0), `${name}: the boss dummy`);
      }
      // the stand-in before the engine's first state is the flat stage's own
      const s = P.defaultPlace({ spot: 'far', target: 'boss' });
      eq(s.foes[0].x, 112); eq(s.foes[0].boss, true); eq(P.defaultPlace({ spot: 'close' }).foes[0].x, 24);
      assert(near(P.heroYaw({ hero: { x: 0, y: 0 }, foes: [{ x: 24, y: 0 }] }), Math.PI / 2), 'the hero faces east, to the targets');
      assert(near(P.heroYaw({ hero: { x: 0, y: 0 }, foes: [{ x: 0, y: 32 }] }), 0), 'or toward wherever the first one stands');
      eq(P.heroMove({ dead: true }, 1), 'dead'); eq(P.heroMove({ cast: {} }, 0), 'cast'); eq(P.heroMove({}, 0.1), 'attack'); eq(P.heroMove(null, 0), 'idle');
    },
  },
  {
    name: 'range3d plan: a ring is its shape at its real size (circle, cone, line), dense enough to dash, its label where the flat stage puts it',
    fn() {
      const circle = { shape: 'circle', x: 40, y: -8, dx: 1, dy: 0, radius: 48 };
      let s = P.ringShape(circle);
      eq(s.cx, 40); eq(s.cy, -8);
      for (const [x, y] of s.pts) assert(near(Math.hypot(x - 40, y + 8), 48, 1e-9), 'on the circle');
      const edges = (pts) => pts.map((a, i) => { const b = pts[(i + 1) % pts.length]; return Math.hypot(b[0] - a[0], b[1] - a[1]); });
      assert(Math.max(...edges(s.pts)) <= 3.01, 'one point every 3 px or less');
      const cone = { shape: 'cone', x: 0, y: 0, dx: 0.6, dy: 0.8, radius: 64, angle: 90 };
      s = P.ringShape(cone);
      assert(s.pts.some(([x, y]) => x === 0 && y === 0), 'the cone starts at the hero');
      const aim = Math.atan2(0.8, 0.6);
      for (const [x, y] of s.pts) {
        const d = Math.hypot(x, y);
        assert(d <= 64 + 1e-9, 'inside its reach');
        if (d > 1e-6) { const off = Math.abs(Math.atan2(Math.sin(Math.atan2(y, x) - aim), Math.cos(Math.atan2(y, x) - aim))); assert(off <= Math.PI / 4 + 1e-9, `inside its 90 degrees (${off})`); }
      }
      assert(s.pts.filter(([x, y]) => near(Math.hypot(x, y), 64, 1e-9)).length > 20, 'its arc at full reach');
      assert(Math.max(...edges(s.pts)) <= 3.01, 'dense');
      const line = { shape: 'line', x: 0, y: 0, dx: 1, dy: 0, length: 256, width: 16 };
      s = P.ringShape(line);
      for (const [x, y] of s.pts) assert(x >= -1e-9 && x <= 256 + 1e-9 && Math.abs(y) <= 8 + 1e-9, 'inside the line');
      assert(s.pts.some(([x, y]) => near(x, 256) && near(y, 8)) && s.pts.some(([x, y]) => near(x, 0) && near(y, -8)), 'its corners');
      eq(s.cx, 128);
      // hit nothing: dashed; hit: solid
      const on = P.dashMask(P.ringShape(circle).pts, true);
      assert(on.some((x) => x) && on.some((x) => !x), 'dashed');
      assert(P.dashMask(P.ringShape(circle).pts, false).every((x) => x), 'solid');
      // the labels: the flat stage's rule (range_stage.js)
      eq(JSON.stringify(P.ringLabelAt(circle)), JSON.stringify([40, 40]));
      eq(JSON.stringify(P.ringLabelAt(line)), JSON.stringify([256 * 0.6, 12]));
      // the real engine's rings come in this shape: the fields the plan reads are there
      const content = buildContent(), b = B.namedBuild(content, 'scribe', null, B.standardHero(content));
      const R = createRange({ content, ...B.engineSpec(b), seed: 1, targets: B.targetSpec({ target: 'pack', foe: 'plain', spot: 'far' }) });
      R.fight(20, b.bar);
      const rings = R.meter().rings;
      assert(rings.length > 0, 'a scribe at a pack puts rings out');
      for (const r of rings) {
        assert(['circle', 'cone', 'line'].includes(r.shape) && Number.isFinite(r.x) && Number.isFinite(r.y) && Number.isFinite(r.dx), JSON.stringify(r));
        assert(P.ringShape(r).pts.length >= 8, `${r.skill}: an outline`);
      }
    },
  },
  {
    name: 'range3d plan: the camera shows the hero and every dummy, head to foot, on a wide desktop stage and a phone stage, for every target and spot',
    fn() {
      for (const { name, place } of places()) for (const aspect of [700 / 190, 1600 / 318, 344 / 160, 320 / 160]) for (const pitch of [34, 38]) {
        const w = aspect * 160, pad = 46 / w;
        const F = P.frameStage(place, aspect, { pitch, pad }), pr = projector(F, aspect, 30), D = P.dummyPlaces(place);
        const pts = [[place.hero.x / 16, 0, place.hero.y / 16], [place.hero.x / 16, 1.85, place.hero.y / 16], ...D.flatMap((d) => [[d.x, 0, d.z], [d.x, d.h + 0.22, d.z]])];
        // inside the stage, and 46 px clear of each side for the bars and numbers
        for (const p of pts) { const q = pr(p); assert(q.front && Math.abs(q.x) <= 1 - 2 * pad + 1e-9 && Math.abs(q.y) <= 1, `${name} ${aspect.toFixed(2)} ${pitch}: ${JSON.stringify(p)} on screen ${JSON.stringify(q)}`); }
        // looking down from the south at the pitch asked for
        const dy = F.pos[1] - F.target[1], dz = F.pos[2] - F.target[2];
        assert(near(Math.atan2(dy, dz) * 180 / Math.PI, pitch, 1e-6) && near(F.pos[0], F.target[0]), `${name}: from the south, ${pitch} degrees down`);
        assert(F.dist >= 5, 'never closer than 5 m');
      }
    },
  },
  {
    name: 'range3d wiring: three.js and the 3D stage are not in the first load, come only in 3D, and the flat stage stays as it was',
    fn() {
      const seen = new Set(), walk = (f) => { if (seen.has(f)) return; seen.add(f); for (const m of read(f).matchAll(/(?:^|\n)\s*(?:import|export)[^'"\n]*?from\s*['"](\.[^'"]+)['"]/g)) walk(path.posix.join(path.posix.dirname(f), m[1])); };
      walk('src/main.js');
      for (const f of ['src/render3d/range3d.js', 'src/render3d/range3d_plan.js']) assert(!seen.has(f), `${f} is in the first load`);
      // range_open loads it on demand, and only when main.js hands over a 3D kit
      const open = read('src/range/range_open.js');
      assert(/kit \? import\('\.\.\/render3d\/range3d\.js'\)/.test(open), 'range_open imports the 3D stage only with a kit');
      assert(!/from\s*['"][^'"]*render3d/.test(open) && !/from\s*['"][^'"]*render3d/.test(read('src/ui/range_ui.js')), 'no static import of render3d from the range');
      assert(/kit3d = \(\) => \(renderer\.is3d && renderer\.stageOk !== false && renderer\.kit3d\) \|\| null/.test(read('src/main.js')), 'main.js hands the kit over only in 3D, not after a fall back');
      assert(/get kit3d\(\) \{ return fallback \? null/.test(read('src/render3d/renderer3d.js')), 'the renderer gives no kit after a fall back to 2D');
      // the flat stage file draws no 3D and the range screen keeps it for 2D and every fallback
      assert(!/render3d|three/.test(read('src/ui/range_stage.js')), 'range_stage.js is the flat stage only');
      const ui = read('src/ui/range_ui.js');
      assert(/let use3d = !!deep && pick3d/.test(ui) && /deep \? stageBox : flat\.el/.test(ui), 'the flat stage unless a 3D stage was made');
      assert(/'v:3d'/.test(ui) && /'v:flat'/.test(ui) && /'3D view'/.test(ui) && /'Flat view'/.test(ui), 'the 3D view and Flat view buttons');
      assert(/deep\.dispose\(\)/.test(ui), 'closing frees the 3D stage');
      // the same body as the turntable
      assert(/import \{ heroBody \} from '\.\/turntable\.js'/.test(read('src/render3d/range3d.js')) && /await heroBody\(L, stage/.test(read('src/render3d/turntable.js')), 'one hero builder for both');
      for (const f of ['src/render3d/range3d.js', 'src/render3d/range3d_plan.js']) {
        const s = read(f), code = s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
        assert(!DASHES.test(s), `${f}: no long dashes`);
        assert(!/localStorage|saveHero|saveProgress|Math\.random/.test(code), `${f}: no store, no random`);
      }
      assert(/prefers-reduced-motion/.test(read('src/render3d/range3d.js')), 'reduced motion is read');
    },
  },
];
