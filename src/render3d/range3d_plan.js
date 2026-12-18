// The training range's 3D stage, the pure part (range3d lane, 2026-12-18): where the hero, the dummies, the area rings
// and the camera go, from the engine's `place` (px from where the hero starts, x toward the targets, y south) and its
// rings. No three.js and no DOM here, so qa/tests/range3d.test.mjs reads it directly; src/render3d/range3d.js draws it.
//
// Units: the game's 16 px to the metre (renderer3d.js PX). Screen right is world x, screen down the stage is world z
// (south, toward the camera), as in the game's own 3D camera and the flat stage.

export const PX = 16;
export const m = (px) => px / PX;
/** A training dummy's height in metres at scale 1 (post foot to the top of its head); the boss dummy stands 1.25 times. */
export const DUMMY_H = 1.62;
export const BOSS_K = 1.25;
/** A packed group stands a size smaller, as on the flat stage, so each one still shows. */
export const PACKED_K = 0.8;
/** The flat stage's stand-in when no `state` has come yet (range_stage.js uses the same). */
export const defaultPlace = (view) => ({ hero: { x: 0, y: 0 }, foes: [{ x: view && view.spot === 'far' ? 112 : 24, y: 0, boss: !!(view && view.target === 'boss') }], objects: [] });

/** Where each dummy stands and how it turns: metres, its scale, its yaw (turned to the hero, half toward the camera,
 *  so the target disc on its chest reads from where the stage looks). */
export function dummyPlaces(place) {
  const hx = m(place.hero.x), hz = m(place.hero.y), packed = place.foes.length > 1 ? PACKED_K : 1;
  return place.foes.map((f, i) => {
    const x = m(f.x), z = m(f.y), k = (f.boss ? BOSS_K : 1) * packed;
    let dx = hx - x, dz = hz - z; const d = Math.hypot(dx, dz) || 1;
    dx = dx / d; dz = dz / d + 0.9;                       // + toward the camera (south)
    return { i, x, z, boss: !!f.boss, k, h: DUMMY_H * k, yaw: Math.atan2(dx, dz) };
  });
}
/** The hero's yaw (model front is +z): toward the first target, or east (toward where the targets stand) with none. */
export function heroYaw(place) {
  const f = place.foes[0];
  if (!f) return Math.PI / 2;
  const dx = f.x - place.hero.x, dz = f.y - place.hero.y;
  return dx || dz ? Math.atan2(dx, dz) : Math.PI / 2;
}

/**
 * One area ring as the engine gave it ({ shape: circle | cone | line, x, y, dx, dy, radius, angle, length, width }, px)
 * as a closed outline: { cx, cy (the fan's centre, px), pts: [[x, y] px, ...] } dense enough (one point every `step` px
 * or less) that a dashed outline and a filled fan both follow it. Its real size: the flat stage draws the same shape.
 */
export function ringShape(r, step = 3) {
  const ang = Math.atan2(r.dy || 0, r.dx || 1), pts = [];
  const arc = (cx, cy, rad, a0, a1) => { const n = Math.max(8, Math.ceil((Math.abs(a1 - a0) * rad) / step)); for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]); } };
  const seg = (a, b) => { const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); for (let i = 1; i <= n; i++) pts.push([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]); };
  if (r.shape === 'cone') {
    const half = ((r.angle || 90) / 2) * Math.PI / 180, R = r.radius || 0;
    pts.push([r.x, r.y]);
    const a = [r.x + Math.cos(ang - half) * R, r.y + Math.sin(ang - half) * R];
    seg([r.x, r.y], a); pts.pop();                       // the first edge, without its end (the arc starts there)
    arc(r.x, r.y, R, ang - half, ang + half);
    seg(pts[pts.length - 1], [r.x, r.y]); pts.pop();     // back to the apex (the loop closes on the first point)
    const c = Math.cos(ang) * R * 0.5, s = Math.sin(ang) * R * 0.5;
    return { cx: r.x + c, cy: r.y + s, pts };
  }
  if (r.shape === 'line') {
    const L = r.length || 0, W = (r.width || 16) / 2, ca = Math.cos(ang), sa = Math.sin(ang);
    const at = (u, v) => [r.x + ca * u - sa * v, r.y + sa * u + ca * v];
    const C = [at(0, -W), at(L, -W), at(L, W), at(0, W)];
    pts.push(C[0]); seg(C[0], C[1]); seg(C[1], C[2]); seg(C[2], C[3]); seg(C[3], C[0]); pts.pop();
    return { cx: r.x + ca * L / 2, cy: r.y + sa * L / 2, pts };
  }
  arc(r.x, r.y, r.radius || 0, 0, Math.PI * 2); pts.pop();
  return { cx: r.x, cy: r.y, pts };
}
/** Where a ring's "n hit" label sits, px (the flat stage's own rule: under a circle, along a cone or a line). */
export function ringLabelAt(r) {
  return r.shape === 'circle' ? [r.x, r.y + r.radius] : [r.x + r.dx * (r.radius || r.length) * 0.6, r.y + r.dy * (r.radius || r.length) * 0.6 + 12];
}
/** Which pieces of an outline are drawn: every one for a ring that hit, every other `dash` px for one that hit nothing
 *  (the flat stage's dashed line). -> [bool] per edge pts[i] -> pts[i + 1] (the last closes the loop). */
export function dashMask(pts, dashed, dash = 5) {
  const out = []; let run = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], mid = run + Math.hypot(b[0] - a[0], b[1] - a[1]) / 2;
    out.push(!dashed || Math.floor(mid / dash) % 2 === 0);
    run += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return out;
}

/**
 * The camera: from the south, `pitch` degrees down, far enough that the hero and every dummy (and their heads) fit the
 * stage's width and height with a margin. -> { target: [x, y, z], pos: [x, y, z], dist } in metres.
 * place: the engine's place; aspect: width / height; fov: vertical, degrees; pad: the share of the width kept clear at
 * each side (a health bar and the numbers spread past a dummy's own width: on a phone that is a big share).
 */
export function frameStage(place, aspect, { fov = 30, pitch = 38, margin = 0.9, minDist = 5, pad = 0 } = {}) {
  const D = dummyPlaces(place), hx = m(place.hero.x), hz = m(place.hero.y);
  const xs = [hx, ...D.map((d) => d.x)], zs = [hz, ...D.map((d) => d.z)];
  const tall = Math.max(1.9, ...D.map((d) => d.h + 0.35));            // the health bars sit over the heads
  const x0 = Math.min(...xs) - margin, x1 = Math.max(...xs) + margin, z0 = Math.min(...zs) - margin * 0.6, z1 = Math.max(...zs) + margin * 0.6;
  const p = (pitch * Math.PI) / 180, vt = Math.tan(((fov / 2) * Math.PI) / 180), ht = vt * Math.max(0.2, aspect * (1 - 2 * Math.max(0, Math.min(0.35, pad))));
  const halfW = (x1 - x0) / 2, halfV = ((z1 - z0) * Math.sin(p) + tall * Math.cos(p)) / 2 + 0.25;
  const dist = Math.max(minDist, halfW / ht + (z1 - z0) / 2, halfV / vt + (z1 - z0) / 2);
  const target = [(x0 + x1) / 2, tall * 0.42, (z0 + z1) / 2];
  return { target, pos: [target[0], target[1] + Math.sin(p) * dist, target[2] + Math.cos(p) * dist], dist };
}
/** The hero's clip for what the engine says it is doing: 'dead', 'cast', 'attack' (a swing still running) or 'idle'. */
export function heroMove(hero, swing) {
  if (hero && hero.dead) return 'dead';
  if (hero && hero.cast) return 'cast';
  return swing > 0 ? 'attack' : 'idle';
}
