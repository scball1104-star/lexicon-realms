// Run cycles (animpolish, BACKLOG 231, Peyton 12/23: "running animations"). Built from foot paths, not poses: each
// foot's ankle follows a path in body space that is planted on the ground for its stance (it travels back at exactly
// the clip's ground speed, so played at speed / v the feet stick), then swings through a kick, a pass and a reach.
// Two-bone IK puts the legs on those paths; the hips bob and twist, the chest counters, the arms swing.
//
//   runClip({ name, v, T, stance, ... }) -> a clip definition (tools/animforge/forge.mjs)
//   RUN_V, SNEAK_V: the ground speed each clip is built for (m/s on the forge rig; src/core/footfall.js plays them)
//
// The library's Jog_Fwd_Loop (UAL) strides for 6.2 m/s; heroes run at 4.5, so it skated 2.1 m/s at every step.
import { P, addP, RELAX } from './common.mjs';

// forge rig (Superhero_Male_FullBody rest): ankle 0.086 m up, the ball 0.143 m ahead of the ankle and 0.071 m lower
const A0 = [0, 0.086, -0.088], B0 = [0, 0.015, 0.055], H0 = [0, 0, -0.135];
const TAU = Math.PI * 2;
const rotX = (v, a) => [v[0], v[1] * Math.cos(a) - v[2] * Math.sin(a), v[1] * Math.sin(a) + v[2] * Math.cos(a)];   // + = toes down
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (k) => k * k * (3 - 2 * k);

/** the ankle (and the foot's pitch) of one foot at phase u (0..1, 0 = its heel strike) */
function footAt(u, o) {
  const { v, T, stance: c, td, x } = o;
  if (u < c) {
    // stance: heel strike toe-up, flat by a quarter, then the heel rises and the foot rolls over the ball
    const k = u / c;
    const th = k < 0.22 ? lerp(o.thTD, 0, smooth(k / 0.22)) : k < 0.5 ? 0 : o.thTO * ((k - 0.5) / 0.5) ** 1.6;
    const gh = [x, 0, td - v * T * u];   // the heel's ground point: back at exactly v
    const p = th <= 0 ? add(gh, rotX(sub(A0, H0), th)) : add(add(gh, sub(B0, H0)), rotX(sub(A0, B0), th));
    return { p, th };
  }
  return null;
}
/** a cyclic ankle path: stance analytic, swing a Catmull-Rom through authored points, joined with matching slopes */
function footPath(o, n) {
  const c = o.stance, out = new Array(n);
  const at = (u) => footAt(((u % 1) + 1) % 1, o);
  const end = at(c - 1e-4), start = at(0);
  const dt = 0.01;
  const vEnd = sub(at(c - 1e-4).p, at(c - 1e-4 - dt).p).map((q) => q / dt), vStart = sub(at(dt).p, at(0).p).map((q) => q / dt);
  // swing control points (s: 0..1 over the swing), in body metres
  const S = o.swing.map(([s, y, z, th]) => ({ s, p: [o.x, y, z], th }));
  const pts = [{ s: 0, p: end.p, th: end.th }, ...S, { s: 1, p: start.p, th: start.th }];
  const sw = 1 - c;
  // tangents (per unit s): ends from the stance velocity, inside Catmull-Rom
  const tan = pts.map((q, i) => {
    if (i === 0) return vEnd.map((w) => w * sw);
    if (i === pts.length - 1) return vStart.map((w) => w * sw);
    const a = pts[i - 1], b = pts[i + 1];
    return sub(b.p, a.p).map((w) => w / (b.s - a.s) * 1);
  });
  for (let i = 0; i < n; i++) {
    const u = i / n;
    if (u < c) { out[i] = at(u); continue; }
    const s = (u - c) / sw;
    let j = 0; while (j < pts.length - 2 && s > pts[j + 1].s) j++;
    const a = pts[j], b = pts[j + 1], h = b.s - a.s, k = (s - a.s) / h;
    const h00 = 2 * k ** 3 - 3 * k * k + 1, h10 = k ** 3 - 2 * k * k + k, h01 = -2 * k ** 3 + 3 * k * k, h11 = k ** 3 - k * k;
    const p = a.p.map((_, d) => h00 * a.p[d] + h10 * h * tan[j][d] + h01 * b.p[d] + h11 * h * tan[j + 1][d]);
    out[i] = { p, th: lerp(a.th, b.th, smooth(k)) };
  }
  return out;
}

export function runClip(o) {
  const n = o.keys || 40, T = o.T;
  const L = footPath(o, n);
  const R = footPath({ ...o, x: -o.x }, n);
  const keys = [];
  for (let i = 0; i <= n; i++) {
    const u = (i % n) / n, ph = u * TAU;
    const l = L[i % n], r = R[(i + n / 2) % n];   // the right foot strikes half a cycle later
    const cs = Math.cos(ph);                        // +1: left leg forward (its strike), -1: right
    const midL = Math.cos(TAU * 2 * (u - o.stance / 2));   // +1 at each mid stance
    const tw = o.twist * cs;
    let p = P(RELAX, o.base || {}, {
      root: [o.sway * Math.cos(ph - o.stance * Math.PI), o.hipY - o.bob * midL, o.hipZ],
      pelvis: [o.tilt || 0, -tw, 0],
      spine_01: [o.lean, 0.35 * tw, 0], spine_02: [o.lean * 0.3, 1.0 * tw, 0], spine_03: [0.02, 0.55 * tw, 0],
      neck_01: [-o.lean * 0.42, -0.6 * tw, 0], Head: [-o.lean * 0.28, -0.3 * tw, 0],
      // the arms counter the legs: the left arm back while the left leg is forward; the forward arm bends more
      L_upperarm: [o.arm * cs + o.armX, 0.05, -1.22 + o.armOut], R_upperarm: [-o.arm * cs + o.armX, 0.05, -1.22 + o.armOut],
      L_lowerarm: [0, -(o.elbow + o.elbowFwd * Math.max(0, -cs)), 0], R_lowerarm: [0, -(o.elbow + o.elbowFwd * Math.max(0, cs)), 0],
      L_hand: [0.1, 0, -0.15], R_hand: [0.1, 0, -0.15],
      // the feet: their pitch from the path; their yaw undoes the hip twist (a planted foot does not turn on the ground)
      L_foot: [l.th, tw, 0], R_foot: [r.th, -tw, 0],
      grip: o.grip ?? 0.85,
    });
    keys.push({ t: (i / n) * T, pose: p, ease: 'linear', ik: {
      L_foot: { p: l.p, pole: [o.x + 0.15, 0.5, 1.6] },
      R_foot: { p: r.p, pole: [-o.x - 0.15, 0.5, 1.6] },
    } });
  }
  return { name: o.name, group: 'run', loop: true, mask: 'full', dur: T, fps: o.fps || 40, keys, events: { v: o.v, land: [0, 0.5] } };
}

// the run: 4.5 m/s (the sim's PLAYER_SPEED), 2.86 steps a second, 1.57 m a step, a short flight between steps
export const RUN_V = 4.5;
const RUN = {
  name: 'LR_Run_Loop', v: RUN_V, T: 0.7, stance: 0.27, td: 0.18, x: 0.092,
  thTD: -0.28, thTO: 1.05,
  hipY: -0.1, bob: 0.04, hipZ: 0.05, sway: 0.012, twist: 0.15, lean: 0.34, tilt: 0.1,
  arm: 0.72, armX: -0.12, armOut: 0.15, elbow: 1.4, elbowFwd: 0.32,
  //        s     y     z    pitch   (the swing: kick up behind, the heel high, the knee driven through, the reach)
  swing: [[0.2, 0.34, -0.55, 1.1], [0.42, 0.5, -0.36, 0.9], [0.64, 0.46, -0.02, 0.35], [0.82, 0.34, 0.3, -0.05], [0.93, 0.17, 0.34, -0.22]],
};
// the jog: a slowed hero (0.7x, 0.5x with the Scribe's Running Hand): the same quick feet on short steps, 2.6 m/s
export const JOG_V = 2.6;
const JOG = {
  name: 'LR_Jog_Loop', v: JOG_V, T: 0.875, stance: 0.32, td: 0.13, x: 0.095,
  thTD: -0.18, thTO: 0.8,
  hipY: -0.07, bob: 0.025, hipZ: 0.03, sway: 0.014, twist: 0.1, lean: 0.22, tilt: 0.06,
  arm: 0.55, armX: -0.1, armOut: 0.1, elbow: 1.45, elbowFwd: 0.3,
  swing: [[0.22, 0.24, -0.46, 0.95], [0.48, 0.34, -0.2, 0.6], [0.75, 0.25, 0.1, 0.1], [0.9, 0.15, 0.2, -0.12]],
};
// the sneak (stealth, Fade, Inkwalk): low and quick, short steps, the body tucked; built for 3.0 m/s
export const SNEAK_V = 3.0;
const SNEAK = {
  name: 'LR_Sneak_Loop', v: SNEAK_V, T: 0.74, stance: 0.4, td: 0.16, x: 0.12,
  thTD: -0.15, thTO: 0.7,
  hipY: -0.3, bob: 0.018, hipZ: 0.0, sway: 0.02, twist: 0.08, lean: 0.62, tilt: 0.15,
  arm: 0.3, armX: -0.3, armOut: 0.2, elbow: 1.45, elbowFwd: 0.2,
  base: { neck_01: [-0.25, 0, 0] },
  swing: [[0.2, 0.17, -0.5, 0.8], [0.5, 0.28, -0.12, 0.35], [0.8, 0.19, 0.2, -0.05]],
};
export default [runClip(RUN), runClip(JOG), runClip(SNEAK)];
export { footPath };
