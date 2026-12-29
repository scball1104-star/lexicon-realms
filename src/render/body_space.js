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
//   openGround(zone) -> free(x, y) | null                 a push never draws a body inside a wall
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
//   - A push never draws a body in a wall: it is shortened to the open ground (a foe backed onto a wall stays touching).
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
    if (free && (x || y) && !free(B.x + x, B.y + y) && free(B.x, B.y)) {
      let k = 1;
      while (k > 0 && !free(B.x + x * k, B.y + y * k)) k = Math.max(0, k - 0.125);
      x *= k; y *= k;
    }
    out.set(B.id, [x, y]);
  }
  return out;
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

/** free(x, y) for targetOffsets: open ground ('.' or a ledge) on a zone's collision grid (sim px, 16 a tile). Off the
 *  grid, or a zone without one, counts as open. */
export function openGround(zone) {
  const rows = zone && zone.collision;
  if (!rows || !rows.length) return null;
  return (x, y) => {
    const tx = Math.floor(x / 16), ty = Math.floor(y / 16), row = rows[ty];
    if (!row || tx < 0 || tx >= row.length) return true;
    const c = row[tx];
    return c === '.' || c === 'v';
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
