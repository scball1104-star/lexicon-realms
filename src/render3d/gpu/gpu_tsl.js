// Shared TSL pieces for the WebGPU path (gfxwebgpu lane, 2026-12-26): the GLSL helpers the game's shaders repeat
// (hash noise, fbm, the Bayer dither, GLSL's floor-based mod) and the HD physical sky (sky_phys.js GLSL_ATMOS, the
// same model and the same constants, read from sky_phys.js so the two can never drift apart).
import * as THREE from '../../vendor/three/three.module.min.js';
import { TAU_R, TAU_O, TAU_M, MIE_G, MIE_K, MS_K } from '../sky_phys.js';

export const T = THREE.TSL;
const { Fn, float, vec2, vec3, sin, cos, dot, fract, floor, mix, clamp, max, pow, exp, acos, degrees } = T;

/** GLSL mod (floor based; TSL mod is the remainder, which differs below 0) */
export const gmod = (x, y) => T.nodeObject(x).sub(T.nodeObject(y).mul(floor(T.nodeObject(x).div(y))));

export const h21 = Fn(([p]) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453)));
export const vn = Fn(([p]) => {
  const i = floor(p), f = fract(p);
  const u = f.mul(f).mul(f.mul(-2).add(3));
  return mix(mix(h21(i), h21(i.add(vec2(1, 0))), u.x), mix(h21(i.add(vec2(0, 1))), h21(i.add(vec2(1, 1))), u.x), u.y);
});
/** five octaves, as the sky kit's fbm (p * 2.03 + 17.1 each octave) */
export function fbm(p0) {
  let p = T.nodeObject(p0), s = float(0), a = 0.5;
  for (let i = 0; i < 5; i++) { s = s.add(vn(p).mul(a)); p = p.mul(2.03).add(17.1); a *= 0.5; }
  return s;
}
/** the cutaway's ordered dither (zone3d.js lrBayer) at a fragment's pixel coordinate */
const b2 = (a) => { const f = floor(a); return fract(dot(f, vec2(0.5, f.y.mul(0.75)))); };
export const bayer = (a) => b2(T.nodeObject(a).mul(0.5)).mul(0.25).add(b2(a));
export const lumaOf = (c) => dot(c, vec3(0.299, 0.587, 0.114));

// ---- sky_phys.js in TSL (lrAirmass, lrTrans, lrPhaseR, lrPhaseM, lrSky)
const TR = vec3(TAU_R[0], TAU_R[1], TAU_R[2]), TO = vec3(TAU_O[0], TAU_O[1], TAU_O[2]);
export const lrAirmass = Fn(([c0]) => {
  const c = clamp(c0, 0, 1);
  const z = degrees(acos(c));
  return float(1).div(c.add(float(0.50572).mul(pow(max(float(96.07995).sub(z), 0.01), -1.6364))));
});
export const lrTrans = Fn(([c, turb]) => exp(TR.add(float(TAU_M).mul(turb)).add(TO).negate().mul(lrAirmass(c))));
export const lrPhaseR = (mu) => float(0.0596831).mul(T.nodeObject(mu).mul(mu).add(1));
export const lrPhaseM = (mu, g) => { const g2 = g * g; return float(0.0795775 * (1 - g2)).div(pow(float(1 + g2).sub(T.nodeObject(mu).mul(2 * g)), 1.5)); };
export const lrSky = Fn(([d, s, E, turb, gain]) => {
  const mu = dot(d, s);
  const mV = lrAirmass(max(d.y, 0)), mS = lrAirmass(s.y);
  const below = clamp(s.y.mul(12).add(1), 0, 1);
  const bM = float(TAU_M).mul(turb);
  const bt = TR.add(bM);
  const Ts = exp(bt.add(TO).negate().mul(mS).mul(0.5));
  const sc = TR.mul(lrPhaseR(mu)).add(bM.mul(MIE_K).mul(lrPhaseM(mu, MIE_G))).div(bt);
  const msE = float(MS_K).mul(clamp(s.y.mul(3).add(0.3), 0, 1));
  return E.mul(below).mul(Ts.mul(sc).mul(gain).add(TR.div(bt).mul(msE).mul(0.0796))).mul(exp(bt.negate().mul(mV)).oneMinus());
});
