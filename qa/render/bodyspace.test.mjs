// meleeoverlap (BACKLOG 204): bodies keep apart where they are drawn (src/render/body_space.js). Drawing only; the sim is
// untouched. These pin the rules that keep it from looking wrong: the viewer's own hero never moves, a pressed foe
// stands exactly touching (never further), the push is a pure function of the sim positions (no vibration), a hero
// walking through a foe sees it give way and pass without a jump, and a drawn offset never moves faster than its cap.
import { targetOffsets, easeOffset, keepOpen, moveOpen, ellipseRad, openGround, walkLevel, TAPER, MAX_SPEED, ZERO } from '../../src/render/body_space.js';

const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
const near = (a, b, tol, m) => { if (Math.abs(a - b) > tol) throw new Error(`${m || 'not near'}: ${a} vs ${b} (tol ${tol})`); };
const circle = (r) => () => r;
const drawn = (b, offs) => { const o = offs.get(b.id); return [b.x + o[0], b.y + o[1]]; };
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
// the straight way from p to q keeps to open ground (samples every 0.25 px)
const openWay = (free, p, q) => { const n = Math.ceil(dist(p, q) * 4) || 1; for (let s = 0; s <= n; s++) { const k = s / n; if (!free(p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k)) return false; } return true; };
// a 12 x 12 grid with one blocked tile, a post, at tile (5, 5): x 80..96, y 80..96 px
const postZone = () => ({ collision: Array.from({ length: 12 }, (_, r) => (r === 5 ? '.....#......' : '............')) });

export const tests = [
  {
    name: 'bodyspace: a big foe at the sim stand-off is drawn exactly touching the hero, who does not move',
    fn() {
      const hero = { id: 1, x: 100, y: 100, w: 0, rad: circle(4.8) }, bear = { id: 2, x: 120, y: 100, w: 1, rad: circle(21.6) };
      const offs = targetOffsets([hero, bear]);
      near(offs.get(1)[0], 0, 1e-9, 'hero x'); near(offs.get(1)[1], 0, 1e-9, 'hero y');
      near(dist(drawn(hero, offs), drawn(bear, offs)), 26.4, 1e-6, 'touching, not further');
      near(offs.get(2)[1], 0, 1e-9, 'pushed straight back along the line between them');
    },
  },
  {
    name: 'bodyspace: bodies already apart are never moved (a foe never looks further than the sim has it)',
    fn() {
      const a = { id: 1, x: 0, y: 0, w: 0, rad: circle(5) }, b = { id: 2, x: 30, y: 0, w: 1, rad: circle(10) }, c = { id: 3, x: 0, y: 40, w: 1, rad: circle(10) };
      for (const [id, o] of targetOffsets([a, b, c])) { assert(o[0] === 0 && o[1] === 0, `body ${id} moved ${o}`); }
    },
  },
  {
    name: 'bodyspace: a hero walking straight through a foe: the foe gives way then passes, the drawn spot never jumps',
    fn() {
      const R = 4.8 + 14;
      let prev = null, maxJump = 0;
      for (let x = -40; x <= 40; x += 0.25) {
        const hero = { id: 1, x, y: 0, w: 0, rad: circle(4.8) }, foe = { id: 9, x: 0, y: 0, w: 1, rad: circle(14), cap: 1e9 };
        const offs = targetOffsets([hero, foe]); const f = drawn(foe, offs);
        if (prev) maxJump = Math.max(maxJump, dist(prev, f));
        prev = f;
        const ds = Math.abs(x), d = dist([x, 0], f);
        if (ds >= R) near(d, ds, 1e-9, `apart at ${x}`);
        else if (ds >= R * TAPER) near(d, R, 1e-6, `touching at ${x}`);
        else near(d, ds / TAPER, 1e-6, `let back together at ${x}`);
      }
      assert(maxJump < 0.25 / TAPER + 1e-6, `largest step of the foe's drawn spot for a 0.25 px hero step: ${maxJump}`);
    },
  },
  {
    name: 'bodyspace: pure and fixed: the same sim positions give the same push in any list order',
    fn() {
      const mk = () => [
        { id: 5, x: 100, y: 100, w: 0, rad: circle(4.8) }, { id: 7, x: 118, y: 101, w: 1, rad: circle(12) }, { id: 3, x: 99, y: 118, w: 1, rad: circle(12) },
        { id: 11, x: 84, y: 96, w: 1, rad: circle(9) }, { id: 2, x: 112, y: 114, w: 0.5, rad: circle(4.8) },
      ];
      const a = targetOffsets(mk()), b = targetOffsets(mk().reverse()), c = targetOffsets(mk());
      for (const [id, o] of a) { assert(o[0] === b.get(id)[0] && o[1] === b.get(id)[1], `order changed body ${id}`); assert(o[0] === c.get(id)[0] && o[1] === c.get(id)[1], `not repeatable ${id}`); }
    },
  },
  {
    name: 'bodyspace: a pack of five on a hero ends with no deep overlap, and the hero stays put',
    fn() {
      const hero = { id: 1, x: 0, y: 0, w: 0, rad: circle(4.8) };
      const pack = [[20, 0], [-19, 4], [2, 20], [6, -19], [-14, -13]].map(([x, y], i) => ({ id: 10 + i, x, y, w: 1, rad: circle(14), cap: 20 }));
      const all = [hero, ...pack], offs = targetOffsets(all);
      assert(offs.get(1)[0] === 0 && offs.get(1)[1] === 0, 'hero moved');
      // each foe at least touching the hero, and still well inside melee reach (40 px) though its packmates crowd it out
      for (const b of pack) { const d = dist(drawn(hero, offs), drawn(b, offs)); assert(d >= 18.8 - 0.5 && d <= 32, `foe ${b.id} to the hero: ${d.toFixed(2)}`); }
      for (let i = 0; i < pack.length; i++) for (let j = i + 1; j < pack.length; j++) {
        const d = dist(drawn(pack[i], offs), drawn(pack[j], offs));
        assert(d > 28 * 0.8, `foes ${pack[i].id} and ${pack[j].id} still deep in each other: ${d.toFixed(1)} of 28`);
      }
      for (const b of pack) assert(Math.hypot(...offs.get(b.id)) <= 20 + 1e-9, `cap broken by ${b.id}`);
    },
  },
  {
    name: 'bodyspace: a foe backed onto a wall is never drawn inside it (the push is shortened to open ground)',
    fn() {
      // a 6 x 3 grid, wall from column 3 on the middle row: the hero at x 24 (tile 1), a bear-size foe at x 44 (tile 2) pushed east
      const zone = { collision: ['......', '...###', '......'] };
      const free = openGround(zone);
      assert(free(40, 24) && !free(64, 24) && free(64, 8), 'grid read');
      const hero = { id: 1, x: 24, y: 24, w: 0, rad: circle(4.8) }, foe = { id: 2, x: 44, y: 24, w: 1, rad: circle(21.6), cap: 40 };
      const open = targetOffsets([hero, foe]).get(2), walled = targetOffsets([hero, foe], free).get(2);
      assert(!free(44 + open[0], 24 + open[1]), 'the unwalled push would end in the wall');
      assert(free(44 + walled[0], 24 + walled[1]) && walled[0] > 0, `walled push ${walled}`);
      assert(openGround({}) === null, 'a zone without a grid gives no test');
    },
  },
  {
    name: 'bodyspace: two bodies that never give way are left alone',
    fn() {
      const offs = targetOffsets([{ id: 1, x: 0, y: 0, w: 0, rad: circle(5) }, { id: 2, x: 1, y: 0, w: 0, rad: circle(5) }]);
      assert(offs.get(1)[0] === 0 && offs.get(2)[0] === 0, 'moved');
    },
  },
  {
    name: 'bodyspace: the drawn offset eases, never faster than its cap, and settles exactly home',
    fn() {
      const dt = 1 / 60; let o = ZERO, n = 0;
      for (; n < 600; n++) { const o2 = easeOffset(o, [30, 0], dt); assert(Math.hypot(o2[0] - o[0], o2[1] - o[1]) <= MAX_SPEED * dt + 1e-9, 'too fast'); o = o2; if (Math.abs(o[0] - 30) < 0.01) break; }
      assert(n < 60, `took ${n} frames to arrive`);
      for (n = 0; n < 600 && o !== ZERO; n++) o = easeOffset(o, ZERO, dt);
      assert(o === ZERO, 'did not settle home');
      // a frame twice as long moves no more than two short ones (frame-rate independent cap)
      const a = easeOffset(ZERO, [100, 0], 1 / 30), b = easeOffset(easeOffset(ZERO, [100, 0], 1 / 60), [100, 0], 1 / 60);
      near(a[0], b[0], 1e-6, '30 fps vs 60 fps');
    },
  },
  {
    name: 'bodyspace: the 3D ellipse footprint turns with its body',
    fn() {
      const f = { side: 3, fwd: 15, back: 9 };
      const r0 = ellipseRad(f, 0);   // facing +y (3D +z)
      near(r0(0, 1), 15, 1e-9, 'ahead'); near(r0(0, -1), 9, 1e-9, 'behind'); near(r0(1, 0), 3, 1e-9, 'side');
      const r90 = ellipseRad(f, Math.PI / 2);   // facing +x
      near(r90(1, 0), 15, 1e-9, 'ahead turned'); near(r90(-1, 0), 9, 1e-9, 'behind turned'); near(r90(0, 1), 3, 1e-9, 'side turned');
    },
  },
  {
    name: 'bodyspace: a hero parked on a foe: once both stand still the foe steps aside to touching, gently',
    fn() {
      const hero = (m) => ({ id: 1, x: 100, y: 100, w: 0, m, cap: 0, rad: () => 6 });
      const foe = (m) => ({ id: 2, x: 100.75, y: 100, w: 1, m, cap: 30, rad: () => 15 });
      // walking (the hero just walked onto it): the taper holds, the foe is let back in
      const w = targetOffsets([hero(1), foe(1)]).get(2);
      near(w[0], 0.75 / TAPER - 0.75, 1e-6, 'walking: tapered');
      // both standing: drawn exactly touching along the sim line
      const s = targetOffsets([hero(0), foe(0)]).get(2);
      near(s[0], 21 - 0.75, 1e-6, 'standing: touching'); near(s[1], 0, 1e-9, 'along the sim line');
      // the walking level: up in a few frames, down over about half a second, never a step
      let m = 0, n = 0; for (; n < 60 && m < 0.95; n++) m = walkLevel(m, true, 1 / 60);
      assert(n <= 20, `rose in ${n} frames`);
      let prev = m, steps = 0, maxStep = 0; for (; steps < 600 && m > 0; steps++) { m = walkLevel(m, false, 1 / 60); maxStep = Math.max(maxStep, prev - m); prev = m; }
      assert(m === 0, 'settled at 0'); assert(steps > 30, `fell in ${steps} frames (too fast)`); assert(maxStep < 0.06, `largest fall a frame ${maxStep}`);
      // and the drawn foe, eased toward a target that follows the falling level, never moves faster than the cap
      let o = ZERO, lv = 1, worst = 0;
      for (let f = 0; f < 240; f++) { lv = walkLevel(lv, false, 1 / 60); const t = targetOffsets([hero(lv), foe(lv)]).get(2); const o2 = easeOffset(o, t, 1 / 60); worst = Math.max(worst, Math.hypot(o2[0] - o[0], o2[1] - o[1])); o = o2; }
      assert(worst <= MAX_SPEED / 60 + 1e-9, `step ${worst}`); near(o[0], 21 - 0.75, 0.05, 'ends touching');
    },
  },
  {
    name: 'bodyspace: a push never draws a body through a thin wall or a 1-tile post (verify M1: only the end point was tested)',
    fn() {
      // a 1-tile wall, column 5 (x 80..96), open ground on both sides; a bear-size foe pinned between a parked hero and it
      const free = openGround({ collision: ['..........', '..........', '..........', '..........'].map((r) => r.slice(0, 5) + '#' + r.slice(6)) });
      for (const [hx, bx, by] of [[72, 78, 24], [70, 76, 24], [60, 76, 24], [56, 72, 24], [74, 79, 40], [66, 74, 10]]) {
        const hero = { id: 1, x: hx, y: 24, w: 0, m: 0, cap: 0, rad: circle(5) }, bear = { id: 2, x: bx, y: by, w: 1, m: 0, cap: 33, rad: circle(22) };
        const d = drawn(bear, targetOffsets([hero, bear], free));
        assert(d[0] < 80, `hero ${hx} bear ${bx},${by}: drawn at x ${d[0].toFixed(2)}, past the wall's near face (80)`);
        assert(openWay(free, [bx, by], d), `hero ${hx} bear ${bx},${by}: the way from the sim spot to the drawn spot crosses the wall`);
      }
      // and on the diagonal past a post's corner
      const pf = openGround(postZone());
      const hero = { id: 1, x: 70, y: 70, w: 0, m: 0, cap: 0, rad: circle(5) }, bear = { id: 2, x: 78, y: 78, w: 1, m: 0, cap: 33, rad: circle(22) };
      assert(openWay(pf, [78, 78], drawn(bear, targetOffsets([hero, bear], pf))), 'diagonal: crosses the post');
      // keepOpen: stops before the first blocked step, the whole way open when nothing is in the way
      const k = keepOpen(free, 76, 24, [30, 0]); assert(k[0] >= 3 && 76 + k[0] < 80, `keepOpen ${k}`);
      const w = [-20, 3]; assert(keepOpen(free, 76, 24, w) === w, 'an open way is kept as it is');
    },
  },
  {
    name: 'bodyspace: the drawn spot moves on open ground: pinned at a post, walking up to it, pushed past its corner; never on it, never through it, never a pop',
    fn() {
      const free = openGround(postZone());
      assert(free(88, 80) && !free(88, 80.5) && free(88, 96.25), 'feet row: flush on the north face reads open, one step in does not');
      const dt = 1 / 60, stepCap = MAX_SPEED * dt;
      let worstStep = 0, frames = 0, inPost = 0, deep = 0;
      // a big foe and a hero walk side by side past the post, the hero pushing the foe toward it (and away), at a crawl and a walk
      for (const lane of [64, 70, 76, 78, 79, 97, 98, 100]) for (const sep of [-12, -4, 4, 12]) for (const vy of [0.25, 1, -1]) {
        let o = ZERO, prevD = null, prevS = null;
        for (let f = 0; f <= 400; f++) {
          const y = vy > 0 ? 30 + f * vy : 150 + f * vy; if (y < 20 || y > 170) break;
          const hero = { id: 1, x: lane - sep, y, w: 0, m: 0, cap: 0, rad: circle(5) }, bear = { id: 2, x: lane, y, w: 1, m: 0, cap: 34, rad: circle(22) };
          if (!free(bear.x, bear.y)) { o = ZERO; prevD = prevS = null; continue; }   // the sim never stands a body there
          const t = targetOffsets([hero, bear], free).get(2), ps = prevS || [bear.x, bear.y];
          o = moveOpen(free, ps[0], ps[1], bear.x, bear.y, o, easeOffset(o, t, dt), t); prevS = [bear.x, bear.y];
          const d = [bear.x + o[0], bear.y + o[1]]; frames++;
          if (!free(d[0], d[1])) inPost++;
          if (prevD) {
            worstStep = Math.max(worstStep, dist(d, prevD) - Math.abs(vy));
            // a frame's step that slides round a corner (along x, then y) is not a straight line: the straight line between
            // the two frames may cut the corner, by less than one frame's step; the drawn spot itself is never on the post
            const n = Math.ceil(dist(prevD, d) * 8) || 1;
            for (let s = 0; s <= n; s++) { const q = [prevD[0] + (d[0] - prevD[0]) * s / n, prevD[1] + (d[1] - prevD[1]) * s / n]; if (!free(q[0], q[1])) deep = Math.max(deep, Math.min(q[0] - 80, 96 - q[0], q[1] - 80, 96 - q[1])); }
          }
          prevD = d;
        }
      }
      assert(frames > 10000, `frames ${frames}`);
      assert(inPost === 0, `${inPost} frames drawn on the post`);
      assert(deep < stepCap, `a step went ${deep} px into the post`);
      assert(worstStep <= stepCap + 1e-6, `a drawn step of ${worstStep} px beyond the walk (cap ${stepCap}): a pop`);
      // pinned: a parked hero and a foe flush on the post's west face; eased over two seconds the foe never goes in or past
      const hero = { id: 1, x: 72, y: 88, w: 0, m: 0, cap: 0, rad: circle(5) }, bear = { id: 2, x: 78, y: 88, w: 1, m: 0, cap: 34, rad: circle(22) };
      let o = ZERO;
      for (let f = 0; f < 120; f++) { const t = targetOffsets([hero, bear], free).get(2); o = moveOpen(free, 78, 88, 78, 88, o, easeOffset(o, t, dt), t); assert(78 + o[0] < 80, `pinned frame ${f}: drawn x ${78 + o[0]}`); }
      // an offset eased earlier, then the sim spot walks up to the post: the drawn spot stops at the post, it is not carried in
      let sx = 60, o2 = [15, 0], pd = null;
      for (let f = 0; f < 60; f++) { const px = sx; sx = Math.min(79, sx + 1); o2 = moveOpen(free, px, 88, sx, 88, o2, easeOffset(o2, [15, 0], dt), [15, 0]); const d = [sx + o2[0], 88]; assert(free(d[0], d[1]), `walked up: frame ${f} drawn at ${d[0]}`); if (pd) assert(d[0] >= pd[0] - 1e-9, 'walked up: went backward'); pd = d; }
      assert(pd[0] > 79 && pd[0] < 80, `walked up: rests at the face, ${pd[0]}`);
      assert(moveOpen(free, 10, 10, 10, 10, ZERO, ZERO, ZERO) === ZERO && moveOpen(null, 0, 0, 0, 0, ZERO, [3, 0]) [0] === 3, 'no offset, no grid: as it is');
    },
  },
];
