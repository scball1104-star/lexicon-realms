// Shared authoring helpers for AnimForge clips (the anim kit's pose language: src/render3d/anim_kit.js header).
import { RELAX, READY_LEGS, COMBAT, STANCE } from '../../../src/render3d/anim_kit.js';
export { RELAX, READY_LEGS, COMBAT, STANCE };

const SIDES = ['L', 'R'];
const SIDED = ['clavicle', 'upperarm', 'lowerarm', 'hand', 'thigh', 'calf', 'foot'];
/** expand plain sided keys to L_/R_ so later merges can override one side */
export function norm(p) {
  const o = {};
  for (const [k, v] of Object.entries(p)) {
    if (SIDED.includes(k)) { o['L_' + k] = v; o['R_' + k] = v; } else if (k === 'grip') { o.L_grip = v; o.R_grip = v; } else o[k] = v;
  }
  return o;
}
/** later poses win, key by key (sided keys expanded first) */
export const P = (...ps) => Object.assign({}, ...ps.map(norm));
/** add small deltas onto a pose (component-wise) */
export function addP(base, d, k = 1) {
  const o = { ...norm(base) };
  for (const [key, v] of Object.entries(norm(d))) {
    if (typeof v === 'number') o[key] = (o[key] ?? 0) + v * k;
    else { const b = o[key] || [0, 0, 0]; o[key] = b.map((x, i) => x + v[i] * k); }
  }
  return o;
}
/** lerp two poses */
export function mixP(a, b, k) {
  const A = norm(a), Bn = norm(b), o = {};
  for (const key of new Set([...Object.keys(A), ...Object.keys(Bn)])) {
    const va = A[key], vb = Bn[key];
    if (typeof (va ?? vb) === 'number') o[key] = (va ?? 0) + ((vb ?? 0) - (va ?? 0)) * k;
    else { const x = va || [0, 0, 0], y = vb || [0, 0, 0]; o[key] = x.map((v, i) => v + (y[i] - v) * k); }
  }
  return o;
}
/** level the feet: undo the leg pitch so each sole sits flat (only matters for FK; planted clips use IK) */
export function flat(p) {
  const o = norm(p);
  for (const s of SIDES) {
    const th = o[s + '_thigh'] || [0, 0, 0], ca = o[s + '_calf'] || [0, 0, 0];
    const f = o[s + '_foot'] || [0, 0, 0];
    o[s + '_foot'] = [-(th[0] + ca[0]) + f[0], f[1], f[2]];
  }
  return o;
}
/** an idle loop: the base pose breathing (chest, shoulders, a small hip sway), n keys over dur, closing exactly */
export function breathingKeys(base, dur, { chest = 0.035, sway = 0.012, extra = null, n = 12 } = {}) {
  const keys = [];
  for (let i = 0; i <= n; i++) {
    const ph = (i / n) * Math.PI * 2, br = Math.sin(ph);
    let p = addP(base, { spine_02: [chest * br, 0, 0], spine_03: [chest * 0.7 * br, 0, 0], neck_01: [-chest * 0.8 * br, 0, 0],
      L_clavicle: [0, 0, chest * br], R_clavicle: [0, 0, chest * br], root: [sway * Math.sin(ph), 0.006 * br, 0] });
    if (extra) p = addP(p, extra(ph));
    keys.push({ t: (i / n) * dur, pose: p, ease: 'linear' });
  }
  keys[n].pose = keys[0].pose;
  return keys;
}
export const v = (x, y, z) => [x, y, z];
