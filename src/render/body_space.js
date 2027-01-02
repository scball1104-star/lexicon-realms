// Bodies keep apart where they are DRAWN (BACKLOG 204, meleeoverlap). The sim lets a foe stand 20 px (1.25 m) from its
// target (progression.js combat standOff) and two foes 12 px apart (ai.js spread), and a walking hero passes through
// anyone; a wolf, a bear or a boss is drawn longer than that, so in melee the foe's body stood inside the hero's.
// This is drawing only: the sim, its positions, reach and hit tests are not touched (two sim spacings, bodies2 and
// bodies3, made the dungeons harder and were stopped). Each frame every living body near the camera is pushed apart
// from the others by its drawn size, and the drawn offset eases toward that.
//
//   targetOffsets(bodies) -> Map(id -> [ox, oy]) px    bodies: [{ id, x, y (sim px, interpolated), rad(ux, uy) -> px
//                                   along a world direction, w (how readily it yields: 0 = never), cap (px, largest offset),
//                                   m (0..1, walkLevel: how much it is walking; missing = 1) }]
//   walkLevel(m, walking, dt) -> m                     a body's walking level, eased (fast up, slow down)
//   easeOffset(cur, tgt, dt) -> [ox, oy]                one frame of a body's drawn offset toward its target
//   ellipseRad(foot, yaw) -> rad(ux, uy)                an ellipse footprint turned with the body (3D); 2D uses a circle
//   openGround(zone) -> free(x, y) | null                 a push never draws a body inside or through a wall
//   keepOpen(free, x, y, o) -> [ox, oy]                   an offset from the sim spot (x, y) cut short before the first
//                                   blocked ground on its way out (the push targets)
//   moveOpen(free, px, py, x, y, o0, o) -> [ox, oy]      the eased offset, the drawn spot moved (not placed) on open ground
//
// Rules (why each one):
//   - The push is a pure function of this frame's sim positions (recomputed from zero, a fixed pair order, a few
//     passes), so nothing feeds back from one frame to the next: no vibration while bodies press together.
//   - Bodies pressed closer in the sim than 40% of their summed sizes are let back together in a straight line
//     (taper) while either of them walks: a hero walking right through a foe sees it give way and then pass, never
//     jump to the other side. Once both stand still (a hero parked on a foe) the taper lets go over about half a
//     second (walkLevel) and the foe steps aside to touching, so two bodies never rest one inside the other.
//   - The drawn offset follows that target with an ease and a speed cap, so a body that appears, dies or is let go
//     slides into place instead of popping.
//   - The viewer's own hero is never moved (w 0): the camera, the click, the ground rings and the dodge read stay true.
//   - A push never draws a body in a wall or through one (verify M1: testing only the end point drew a bear 1.35 m past
//     a post). The push target is walked out from the sim spot in half-px steps and stops before the first blocked
//     step (keepOpen). The drawn spot then moves to it in half-px steps that never enter blocked ground (moveOpen), so a body
//     whose sim spot walks up to a wall stops at the wall, and one pushed along past a post's corner slides by the post
//     instead of jumping back to the sim's side (a straight cut from the sim spot each frame popped 1.4 m there).
export const TAPER = 0.4;          // below this share of the summed sizes the sim distance wins back, linearly to 0
export const PASSES = 3;
export const EASE = 16;            // 1/s: the drawn offset closes most of the way to its target in about 0.15 s
export const MAX_SPEED = 64;       // px/s (4 m/s): the fastest a drawn offset moves
export const WALK_UP = 0.08, WALK_DOWN = 0.5;   // s: the walking level rises in about 0.08 s and falls in about 0.5 s
export const WALK_PX = 0.25;       // px a tick: a sim body that moved more than this since the last tick is walking

/** A body's walking level (0 stands, 1 walks), eased: up fast (the taper is there when a walk-through starts), down
 *  slowly (a parked pair parts gently). A function of the sim's movement only, never of the drawn offsets. */
export function walkLevel(m, walking, dt) {
  const cur = m == null ? (walking ? 1 : 0) : m, goal = walking ? 1 : 0;
  const v = cur + (goal - cur) * (1 - Math.exp(-Math.max(0, dt) / (goal > cur ? WALK_UP : WALK_DOWN)));
  return goal === 0 && v < 0.001 ? 0 : v;
}

/** The target offsets (px) for this frame: a pure function of the bodies' sim positions and sizes. free(x, y) (optional):
 *  is that ground open; a push that would draw a body in a wall or a building is shortened until it is not. */
export function targetOffsets(bodies, free = null) {
  const n = bodies.length, ox = new Float64Array(n), oy = new Float64Array(n);
  const order = bodies.map((b, i) => i).sort((i, j) => bodies[i].id - bodies[j].id);
  for (let pass = 0; pass < PASSES; pass++) {
    for (let a = 0; a < n; a++) {
      const i = order[a], A = bodies[i];
      for (let c = a + 1; c < n; c++) {
        const j = order[c], B = bodies[j];
        const wa = A.w, wb = B.w;
        if (wa <= 0 && wb <= 0) continue;
        const sx = B.x - A.x, sy = B.y - A.y, ds = Math.hypot(sx, sy);
        let dx = sx + ox[j] - ox[i], dy = sy + oy[j] - oy[i], d = Math.hypot(dx, dy);
        if (d < 1e-6) {   // the same spot: push along the sim line, else a fixed way by the ids (never random)
          if (ds > 1e-6) { dx = sx; dy = sy; } else { const t = ((A.id * 7 + B.id * 13) % 16) / 16 * Math.PI * 2; dx = Math.cos(t); dy = Math.sin(t); }
          d = Math.hypot(dx, dy); dx /= d; dy /= d; d = 0;
        } else { dx /= d; dy /= d; }
        const R = A.rad(dx, dy) + B.rad(-dx, -dy);
        if (!(R > 0) || d >= R) continue;
        const tap = Math.max(A.m == null ? 1 : A.m, B.m == null ? 1 : B.m);   // the taper only while one of them walks
        const want = ds >= R * TAPER ? R : R + (ds / TAPER - R) * tap;   // tap 1: R * ds / (R * TAPER), 0 when the centres meet
        const need = want - d;
        if (need <= 0) continue;
        const ka = wa / (wa + wb), kb = wb / (wa + wb);
        ox[i] -= dx * need * ka; oy[i] -= dy * need * ka;
        ox[j] += dx * need * kb; oy[j] += dy * need * kb;
      }
    }
  }
  const out = new Map();
  for (let i = 0; i < n; i++) {
    let x = ox[i], y = oy[i]; const L = Math.hypot(x, y), cap = bodies[i].cap;
    if (cap != null && L > cap) { x *= cap / L; y *= cap / L; }
    const B = bodies[i];
    out.set(B.id, free && (x || y) ? keepOpen(free, B.x, B.y, [x, y]) : [x, y]);
  }
  return out;
}

export const PATH_STEP = 0.5; // px: the step of the walks on the ground (a tile is 16; a step cuts a corner by at most a quarter px)

/** An offset `o` ([ox, oy] px) from the sim spot (x, y), kept on open ground: walked out from the sim spot in steps of
 *  at most PATH_STEP and stopped at the last open step before the first blocked one, so it never ends in a wall or on
 *  its far side. A sim spot that is itself not open ground (a cell the grid does not call open) counts from the first
 *  open step on. free null, a zero offset, or a way that never meets open ground: `o` as it is. */
export function keepOpen(free, x, y, o) {
  if (!free || !o || (o[0] === 0 && o[1] === 0)) return o;
  const n = Math.max(1, Math.ceil(Math.hypot(o[0], o[1]) / PATH_STEP));
  let seen = false, last = -1;
  for (let s = 0; s <= n; s++) {
    const k = s / n;
    if (free(x + o[0] * k, y + o[1] * k)) { seen = true; last = k; } else if (seen) break;
  }
  if (!seen || last === 1) return o;
  return last <= 0 ? ZERO : [o[0] * last, o[1] * last];
}

export const STRAY = 48;      // px (3 m): a drawn spot this far from its sim spot is put back on the sim's side (a fail-safe)

/** The drawn spot moves, it is never placed: this frame's offset `o` (eased, px) from the sim spot (x, y), given last
 *  frame's offset `o0` from last frame's sim spot (px, py) and this frame's push target `t` (keepOpen'd). The drawn spot
 *  goes from where it was drawn toward where it is wanted in steps of at most PATH_STEP, never onto blocked ground, so
 *  it never crosses a wall or a post and never pops. Blocked on the straight way, it goes the same distance toward the
 *  target instead, the best of straight, along x then y, or along y then x: a foe pushed along past a post's corner
 *  slides round the post, it does not jump back to the sim's side. Where the drawn spot was not on open ground, where
 *  the sim's own move did not keep to open ground (a door, water), or past STRAY: keepOpen from the sim spot. */
export function moveOpen(free, px, py, x, y, o0, o, t = null) {
  if (!free) return o;
  const a0 = o0 || ZERO, b = o || ZERO;
  if (a0[0] === 0 && a0[1] === 0 && b[0] === 0 && b[1] === 0) return b;
  const ax = px + a0[0], ay = py + a0[1], bx = x + b[0], by = y + b[1];
  if (!free(ax, ay) || !openLine(free, px, py, x, y)) return keepOpen(free, x, y, b);
  if (openLine(free, ax, ay, bx, by)) return b;
  const tg = t || b, tx = x + tg[0], ty = y + tg[1], budget = Math.hypot(bx - ax, by - ay);
  let best = null, bestD = Infinity;
  for (const way of [0, 1, 2]) {
    const c = walkToward(free, ax, ay, tx, ty, budget, way), dd = Math.hypot(c[0] - tx, c[1] - ty);
    if (dd < bestD - 1e-9) { best = c; bestD = dd; }
  }
  const ox = best[0] - x, oy = best[1] - y;
  if (Math.hypot(ox, oy) > STRAY) return keepOpen(free, x, y, b);
  return [ox, oy];
}
function openLine(free, ax, ay, bx, by) {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / PATH_STEP));
  for (let s = 1; s <= n; s++) { const k = s / n; if (!free(ax + (bx - ax) * k, ay + (by - ay) * k)) return false; }
  return true;
}
/** From (ax, ay) toward (tx, ty), at most `budget` px of path, in steps of at most PATH_STEP, never onto blocked ground.
 *  way 0: straight; 1: along x, then y; 2: along y, then x. Stops at the last open step. */
function walkToward(free, ax, ay, tx, ty, budget, way) {
  let cx = ax, cy = ay, left = budget;
  const legs = way === 0 ? [[tx - ax, ty - ay]] : way === 1 ? [[tx - ax, 0], [0, ty - ay]] : [[0, ty - ay], [tx - ax, 0]];
  for (const [lx, ly] of legs) {
    const len = Math.min(Math.hypot(lx, ly), left);
    if (len <= 0) continue;
    const ux = lx / Math.hypot(lx, ly), uy = ly / Math.hypot(lx, ly), n = Math.max(1, Math.ceil(len / PATH_STEP));
    let got = 0;
    for (let s = 1; s <= n; s++) { const d = len * s / n; if (!free(cx + ux * d, cy + uy * d)) break; got = d; }
    cx += ux * got; cy += uy * got; left -= got;
    if (got < len) break;   // blocked on this leg: no second leg from a wall
  }
  return [cx, cy];
}

/** One frame of the drawn offset: from `cur` toward `tgt` ([ox, oy] px) by the ease, at most MAX_SPEED. */
export function easeOffset(cur, tgt, dt, ease = EASE, maxSpeed = MAX_SPEED) {
  const c = cur || ZERO, t = tgt || ZERO;
  const k = 1 - Math.exp(-Math.max(0, dt) * ease), vmax = maxSpeed * Math.max(0, dt);
  let mx = (t[0] - c[0]) * k, my = (t[1] - c[1]) * k; const m = Math.hypot(mx, my);
  if (m > vmax) { mx *= vmax / m; my *= vmax / m; }
  const nx = c[0] + mx, ny = c[1] + my;
  if (t[0] === 0 && t[1] === 0 && Math.hypot(nx, ny) < 0.01) return ZERO;   // settled home: exactly on the sim spot
  return [nx, ny];
}
export const ZERO = Object.freeze([0, 0]);

/** free(x, y) for targetOffsets and keepOpen: open ground ('.' or a ledge) on a zone's collision grid (sim px, 16 a
 *  tile). The point is a body's feet spot: its row is the one just above y, as the sim's feet box (y - 1 sub-pixel), so a
 *  body standing flush on the north face of a wall reads open. Off the grid, or a zone without one, counts as open. */
export function openGround(zone) {
  const rows = zone && zone.collision;
  if (!rows || !rows.length) return null;
  return (x, y) => {
    const tx = Math.floor(x / 16), ty = Math.floor((y - 1 / 16) / 16), row = rows[ty];
    if (!row || tx < 0 || tx >= row.length) return true;
    const c = row[tx];
    return c === '.' || c === 'v' || c === '>' || c === '<';
  };
}

/** An ellipse footprint turned with its body: half-width `side`, `fwd` ahead of the centre, `back` behind (px).
 *  yaw: the body's facing as the 3D view keeps it (atan2(dx, dy) of the way it faces, in sim x / y). Returns rad(ux, uy):
 *  the centre-to-edge distance along a world direction. */
export function ellipseRad(f, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return (ux, uy) => {
    const lx = ux * c - uy * s, lz = ux * s + uy * c;
    const F = lz >= 0 ? f.fwd : f.back;
    return 1 / Math.sqrt((lx / f.side) ** 2 + (lz / F) ** 2);
  };
}
