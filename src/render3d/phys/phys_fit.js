// Render-only physics, the pure part (phys lane, 2026-12-26, BACKLOG 246; ?phys=1, src/render3d/phys_flag.js physOn).
// No three.js, no Rapier, no sim writes: which corpses tumble, the few shapes that stand in for a body, the knock a
// death or a blast gives, and the frame budget. phys3d.js builds the Rapier bodies from these numbers.
//
//   tumbleKind(body, recipe)    'ragdoll' | 'tumble' | null   (which foe bodies fall as a body, not their death pose)
//   fitBody(box)                [{ shape, hh, r, hx, hy, hz, at: [x, y, z], axis }]   two shapes from a root-local box
//   propShape(url, size)        { shape, ... } a loose prop's collider (barrel: cylinder, crate: box, sack: round box)
//   knock(from, to, k, seed)    { v: [x, y, z], w: [x, y, z] }   a corpse's start: away from the blow, tipping over
//   blastKick(src, p, seed)     { v, w } or null   a prop inside a blast's reach
//   areaOf(def)                 { r, self } or null  an ability's area (abilities.js `area`, px) in metres
//   CAPS                        the budget: bodies, steps per frame, the step, lifetimes

export const CAPS = Object.freeze({
  corpses: 8,          // corpse bodies at once (a 9th freezes the oldest one at rest, else keeps today's death)
  props: 16,           // loose props moving at once (more in a blast wait still; they are hit again by the next)
  step: 1 / 60,        // fixed physics step (s)
  maxSteps: 3,         // per drawn frame; time past that is dropped (a slow frame never snowballs)
  travel: 1.5,         // m a corpse may move from where it died (past it, or in a wall, the physics lets it go)
  propLife: 6,         // s a prop may move before it is frozen where it is
  restAfter: 0.4,      // s asleep before a prop's body is removed (it keeps its last pose)
  idleFree: 5,         // s with no moving body before the ground patches and walls are freed
  gravity: -12,        // a touch over 9.81: small bodies read heavy at this camera distance
});

// kit bodies (creature_kit.js) that read as a solid body; blobs, vortices, lanterns, flyers and books keep today's
// death (a splat, a fade, a drop out of the air), and ghosts fade as today
const KIT_TUMBLE = new Set(['quadruped', 'insect', 'biped', 'humanoid', 'serpent']);
// collision groups (Rapier: membership << 16 | filter): the ground and walls meet everything; ragdolls meet the ground
// and solid bodies but not each other (their own parts overlap at the joints); solid corpses and props meet all
export const GROUPS = Object.freeze({ rag: (0x0002 << 16) | 0x0005, solid: (0x0004 << 16) | 0x0007 });
// the older code-built families (creatures.js) that are solid; beasts and shades play a death clip of their own
const OLD_TUMBLE = new Set(['scarab', 'boar', 'golem']);

/** Does this actor body (actors.js a.body) fall as a body when it dies? 'ragdoll' for the rigged human foes (not ghosts,
 *  recipe from creature_recipes.js), 'tumble' for the solid kit and code-built bodies, null keeps today's death. */
export function tumbleKind(body, recipe = null) {
  if (!body || body.type !== 'creature' || !body.c) return null;
  const c = body.c;
  if (c.family === 'human') return recipe && (recipe.ghost || (recipe.parts || []).includes('ghost')) ? null : 'ragdoll';
  if (c.family === 'kit') {
    const R = c.recipe || {};
    if (R.ghost || !KIT_TUMBLE.has(R.body)) return null;
    return 'tumble';
  }
  return OLD_TUMBLE.has(c.family) ? 'tumble' : null;
}

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

/** Two shapes for a body from its box in root space (metres; +z is the way it faces, +y up). Upright bodies get a
 *  standing capsule and a shoulder capsule across them (so they fall flat and do not roll like a log); long, low ones
 *  a rounded box for the trunk and a capsule along the spine (rolled onto a side by phys3d). Every shape sits inside the box. */
export function fitBody(box) {
  const w = Math.max(0.12, box.max[0] - box.min[0]), h = Math.max(0.12, box.max[1] - box.min[1]), d = Math.max(0.12, box.max[2] - box.min[2]);
  const cx = (box.min[0] + box.max[0]) / 2, cz = (box.min[2] + box.max[2]) / 2, y0 = box.min[1];
  if (h >= 1.15 * Math.max(w, d)) {
    const r = clamp(Math.min(w, d) * 0.32, 0.06, 0.6), hh = Math.max(0.02, h / 2 - r);
    const r2 = clamp(r * 0.8, 0.05, 0.5), hh2 = Math.max(0.02, w * 0.42 - r2);
    return [
      { shape: 'capsule', hh, r, at: [cx, y0 + h / 2, cz], axis: 'y' },
      { shape: 'capsule', hh: hh2, r: r2, at: [cx, y0 + h * 0.74, cz], axis: 'x' },
    ];
  }
  // `roll`: the spine's axis. phys3d rolls the body about it onto its side (pitched over its head alone, the box landed
  // back on its feet, browser strip 12/27); lying on a side its base is the body's height, wider than its feet
  const long = d >= w ? 'z' : 'x', L = Math.max(w, d), S = Math.min(w, d);
  const hy = h * 0.4, b = clamp(Math.min(S, h) * 0.18, 0.02, 0.2);
  const r = clamp(Math.min(S, h) * 0.3, 0.05, 0.5), hh = Math.max(0.02, L * 0.42 - r);
  return [
    { shape: 'rbox', hx: Math.max(0.03, (long === 'x' ? L : S) * 0.4 - b), hy: Math.max(0.03, hy - b), hz: Math.max(0.03, (long === 'z' ? L : S) * 0.4 - b), b, at: [cx, y0 + h * 0.45, cz] },
    { shape: 'capsule', hh, r, at: [cx, y0 + h * 0.55, cz], axis: long, roll: long },
  ];
}

/** A loose prop's collider from its model's box size (metres, already scaled). */
export function propShape(url, size) {
  const [sx, sy, sz] = size;
  if (/Barrel/.test(url)) return { shape: 'cyl', hh: sy / 2, r: Math.max(0.05, Math.min(sx, sz) / 2 * 0.95) };
  if (/Bag/.test(url)) { const b = Math.min(sx, sy, sz) * 0.25; return { shape: 'rbox', hx: Math.max(0.03, sx / 2 - b), hy: Math.max(0.03, sy / 2 - b), hz: Math.max(0.03, sz / 2 - b), b }; }
  return { shape: 'box', hx: sx / 2, hy: sy / 2, hz: sz / 2 };
}

/** A small, stable 0..1 from a number (an entity id, a prop index): the same corpse always tumbles the same way. */
export function hash01(n) { const s = Math.sin((n + 1) * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }

/** The start of a corpse's fall: pushed away from where the blow came from (from: [x, z] or null; to: [x, z]), a little
 *  up, and tipping over away from it. k: 1 a plain blow, up to about 2 for a crit or a blast. */
export function knock(from, to, k = 1, seed = 0) {
  let dx, dz;
  if (from) { dx = to[0] - from[0]; dz = to[1] - from[1]; }
  const n = from ? Math.hypot(dx, dz) : 0;
  if (n < 1e-3) { const a = hash01(seed) * Math.PI * 2; dx = Math.cos(a); dz = Math.sin(a); } else { dx /= n; dz /= n; }
  const kk = clamp(k, 0.5, 2.5), j = hash01(seed + 7) - 0.5;
  const sp = 0.7 + 0.5 * kk;
  // tip axis: up x dir, so the top goes the way of the push; a little twist about y
  const wk = 2.6 + 1.4 * kk;
  return { v: [dx * sp, 0.9 + 0.5 * kk, dz * sp], w: [dz * wk, j * 2.2, -dx * wk] };
}

/** A blast or a hit at src { at: [x, y, z], r, k } and a prop whose centre is p [x, y, z]: its kick, or null if out of
 *  reach. Close in is a tumble; at the edge a nudge. */
export function blastKick(src, p, seed = 0) {
  const dx = p[0] - src.at[0], dz = p[2] - src.at[2], d = Math.hypot(dx, dz);
  if (d > src.r) return null;
  const f = 1 - d / src.r, k = clamp(src.k || 1, 0.3, 3) * f;
  if (k < 0.05) return null;
  let ux = dx, uz = dz;
  if (d < 1e-3) { const a = hash01(seed) * Math.PI * 2; ux = Math.cos(a); uz = Math.sin(a); } else { ux /= d; uz /= d; }
  const sp = 0.6 + 3.2 * k, j = hash01(seed + 3) - 0.5;
  return { v: [ux * sp, 0.8 + 2.6 * k, uz * sp], w: [uz * 5 * k + j, j * 4, -ux * 5 * k - j] };
}

/** An ability's area (src/data/abilities.js `area`: radius in px, 16 px a metre) as { r: metres, self }, or null. */
export function areaOf(def) {
  const a = def && def.area;
  if (!a || !(a.radius > 0)) return null;
  return { r: a.radius / 16, self: a.at === 'self' };
}

/** The frame's fixed steps: how many to run for dt (s) with acc left over, at most CAPS.maxSteps (the rest dropped). */
export function stepsFor(acc, dt, step = CAPS.step, max = CAPS.maxSteps) {
  let a = acc + Math.max(0, Math.min(0.25, dt || 0)), n = 0;
  while (a >= step && n < max) { a -= step; n++; }
  if (n === max && a >= step) a = a % step;
  return { n, acc: a };
}
