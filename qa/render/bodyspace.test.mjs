// meleeoverlap (BACKLOG 204): bodies keep apart where they are drawn (src/render/body_space.js). Drawing only; the sim is
// untouched. These pin the rules that keep it from looking wrong: the viewer's own hero never moves, a pressed foe
// stands exactly touching (never further), the push is a pure function of the sim positions (no vibration), a hero
// walking through a foe sees it give way and pass without a jump, and a drawn offset never moves faster than its cap.
import { targetOffsets, easeOffset, ellipseRad, openGround, walkLevel, TAPER, MAX_SPEED, ZERO } from '../../src/render/body_space.js';

const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
const near = (a, b, tol, m) => { if (Math.abs(a - b) > tol) throw new Error(`${m || 'not near'}: ${a} vs ${b} (tol ${tol})`); };
const circle = (r) => () => r;
const drawn = (b, offs) => { const o = offs.get(b.id); return [b.x + o[0], b.y + o[1]]; };
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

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
];
