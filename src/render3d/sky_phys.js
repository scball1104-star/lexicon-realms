// Physical sky numbers for the HD tier (gfxlight lane, 2026-12-24; only used when gfxHD() is on, gfx_flag.js).
// No three.js and no DOM, so node can test it. One model, written twice (JS here for the CPU side: the sun's colour on
// the ground, the fog's horizon colour; GLSL below for the dome and the image-based light), so the sun disc, the sky
// the surfaces reflect, the sunlight colour and the fog all agree.
//
// The model: single scattering in a thin atmosphere with Rayleigh (blue, by wavelength) and Mie (haze, grey, forward)
// optical depths, the air mass along a ray by Kasten and Young (1989), and a multiple-scattering gain on top. Units are
// the renderer's own: E (sun irradiance) 1.0 is a sun DirectionalLight of intensity 1.0. Radiance comes out linear.
//
//   airmass(cosZ)                 -> relative air mass (1 at the zenith, about 38 at the horizon)
//   transmittance(cosZ, turb)     -> [r, g, b] share of the sunlight that gets through (reddens toward the horizon)
//   skyRadiance(d, s, opts)       -> [r, g, b] linear radiance of the clear sky in direction d with the sun at s
//   horizonFog(s, opts)           -> { base, mie } the fog's colour and its sun glow (the fog toward d is
//                                    base + mie * phaseM(dot(d, s)), the same as the dome a few degrees up)
//   GLSL_ATMOS                    -> the same functions in GLSL (lrAirmass, lrTrans, lrSky)

export const TAU_R = [0.0464, 0.108, 0.265];   // Rayleigh optical depth at the zenith (scale height 8 km), r g b
export const TAU_M = 0.021;                      // Mie optical depth at the zenith at turbidity 1 (scale height 1.2 km)
export const TAU_O = [0.021, 0.032, 0.002];     // ozone (Chappuis band) on the sun's path: keeps the twilight zenith blue
export const MIE_G = 0.76;
export const MIE_K = 0.5;                        // the haze's share of the scattering (a softer aureole round the sun)
export const SKY_GAIN = 2.6;                     // the ground's bounce and some multiple scattering, on top of single
export const MS_K = 0.55;                        // the rest of the multiple scattering: an even, Rayleigh-blue fill
export const HD_SUN_E = 3.6;                     // the sun's irradiance above the air, in DirectionalLight intensity

const clampf = (v, a, b) => (v < a ? a : v > b ? b : v);

export function airmass(cosZ) {
  const c = clampf(cosZ, 0, 1), zDeg = (Math.acos(c) * 180) / Math.PI;
  return 1 / (c + 0.50572 * Math.pow(Math.max(96.07995 - zDeg, 0.01), -1.6364));
}

export function transmittance(cosZ, turb = 1.6) {
  const m = airmass(cosZ);
  return TAU_R.map((t, i) => Math.exp(-(t + TAU_M * turb + TAU_O[i]) * m));
}

const phaseR = (mu) => 0.0596831 * (1 + mu * mu);
const phaseM = (mu, g) => (0.0795775 * (1 - g * g)) / Math.pow(1 + g * g - 2 * g * mu, 1.5);

/** Clear-sky radiance toward unit d with the sun toward unit s. opts: { E (sun irradiance), turb, gain } */
export function skyRadiance(d, s, { E = 1, turb = 1.6, gain = SKY_GAIN } = {}) {
  const mu = d[0] * s[0] + d[1] * s[1] + d[2] * s[2];
  const mV = airmass(Math.max(d[1], 0)), mS = airmass(s[1]);
  // the sun below the horizon still lights the upper air for a while (twilight): fade, do not cut
  const below = clampf(1 + s[1] * 12, 0, 1);
  const bM = TAU_M * turb, pM = phaseM(mu, MIE_G), pR = phaseR(mu);
  const out = [0, 0, 0];
  const msE = MS_K * clampf(s[1] * 3 + 0.3, 0, 1);
  for (let i = 0; i < 3; i++) {
    const bR = TAU_R[i], bt = bR + bM;
    const Ts = Math.exp(-(bt + TAU_O[i]) * mS * 0.5);
    out[i] = E * below * (gain * Ts * ((bR * pR + MIE_K * bM * pM) / bt) + msE * (bR / bt) * 0.0796) * (1 - Math.exp(-bt * mV));
  }
  return out;
}

/** The sky a few degrees up: its colour square to the sun with the haze's forward glow taken out (base), and that
 *  glow's strength (mie): the fog in direction d is base + mie * phaseM(dot(d, sun)), the same as the dome there. */
export function horizonFog(s, { E = 1, turb = 1.6, gain = SKY_GAIN } = {}) {
  const el = 0.05, ce = Math.cos(el);
  const sl = Math.hypot(s[0], s[2]) || 1;
  const side = [-s[2] / sl * ce, Math.sin(el), s[0] / sl * ce];          // square to the sun, a few degrees up
  const r = skyRadiance(side, s, { E, turb, gain });
  const mu = side[0] * s[0] + side[1] * s[1] + side[2] * s[2];
  const mV = airmass(Math.sin(el)), mS = airmass(s[1]), below = clampf(1 + s[1] * 12, 0, 1), bM = TAU_M * turb;
  const mie = TAU_R.map((bR, i) => { const bt = bR + bM; return E * gain * below * Math.exp(-(bt + TAU_O[i]) * mS * 0.5) * (MIE_K * bM / bt) * (1 - Math.exp(-bt * mV)); });
  const pm = phaseM(mu, MIE_G);
  return { base: r.map((v, i) => Math.max(0, v - mie[i] * pm)), mie };
}

export const GLSL_ATMOS = `
const vec3 LR_TAU_R = vec3(${TAU_R.join(', ')});
const vec3 LR_TAU_O = vec3(${TAU_O.join(', ')});
const float LR_TAU_M = ${TAU_M.toFixed(4)};
float lrAirmass(float c) { c = clamp(c, 0.0, 1.0); float z = degrees(acos(c)); return 1.0 / (c + 0.50572 * pow(max(96.07995 - z, 0.01), -1.6364)); }
vec3 lrTrans(float c, float turb) { return exp(-(LR_TAU_R + LR_TAU_M * turb + LR_TAU_O) * lrAirmass(c)); }
float lrPhaseR(float mu) { return 0.0596831 * (1.0 + mu * mu); }
float lrPhaseM(float mu, float g) { float g2 = g * g; return 0.0795775 * (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * mu, 1.5); }
// clear-sky radiance toward d, the sun toward s with irradiance E (rgb), turbidity turb, gain gain
vec3 lrSky(vec3 d, vec3 s, vec3 E, float turb, float gain) {
  float mu = dot(d, s);
  float mV = lrAirmass(max(d.y, 0.0)), mS = lrAirmass(s.y);
  float below = clamp(1.0 + s.y * 12.0, 0.0, 1.0);
  float bM = LR_TAU_M * turb;
  vec3 bt = LR_TAU_R + bM;
  vec3 Ts = exp(-(bt + LR_TAU_O) * mS * 0.5);
  vec3 sc = (LR_TAU_R * lrPhaseR(mu) + ${MIE_K.toFixed(2)} * bM * lrPhaseM(mu, ${MIE_G.toFixed(2)})) / bt;
  float msE = ${MS_K.toFixed(3)} * clamp(s.y * 3.0 + 0.3, 0.0, 1.0);
  return E * below * (gain * Ts * sc + msE * (LR_TAU_R / bt) * 0.0796) * (1.0 - exp(-bt * mV));
}
`;
