// The HD colour grade as a 3D lookup table (gfxpost lane, 2026-12-24). Pure: no THREE, no DOM, node tested.
// Built by our own code at start-up (no downloaded LUT files). It works on display values (after the tone map and the
// sRGB transfer), so 0.5 here is a middle grey on screen.
//
//   gradeColor(r, g, b, look)   one colour through the grade, look.amount 0 = untouched, 1 = the full look
//   buildLut(n, look)           Uint8Array of n*n*n RGBA texels, red fastest, then green, then blue (THREE.Data3DTexture)
//   CINEMATIC                   the look the HD stack uses
//
// The look, kept subtle on purpose (the tone map and gfxlight's lights carry the real contrast):
//   - a filmic S curve per channel about a pivot a little under middle grey: deeper shadows, rounder highlights,
//     black stays black and white stays white
//   - a split tone: shadows lean cool (teal), highlights lean warm, weighted by luminance so mid greys stay neutral
//   - vibrance: dull colours gain a little saturation, already rich ones (skin, banners, lava) barely move
//   - a tiny black lift, the soft toe of a film print
export const LUT_SIZE = 32;

export const CINEMATIC = {
  amount: 1,
  contrast: 1.10,       // S curve exponent (1 = none)
  pivot: 0.32,          // display value the S curve turns about (low, so a dark dungeon does not sink: 0.42 did)
  shadowTint: [-0.010, 0.004, 0.016],
  highTint: [0.016, 0.005, -0.014],
  vibrance: 0.25,       // 0.10 left the HD town less colourful than the base look (gfxlook: saturation 0.43 -> 0.45)
  lift: 0.006,
};

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

function sCurve(x, c, p) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  return x < p ? p * Math.pow(x / p, c) : 1 - (1 - p) * Math.pow((1 - x) / (1 - p), c);
}

/** One display colour (0..1 each) through the look; returns [r, g, b] in 0..1. */
export function gradeColor(r, g, b, look = CINEMATIC) {
  const k = look.amount == null ? 1 : look.amount;
  if (k <= 0) return [clamp01(r), clamp01(g), clamp01(b)];
  let c = [clamp01(r), clamp01(g), clamp01(b)];
  // S curve
  c = c.map((x) => sCurve(x, look.contrast, look.pivot));
  // split tone by luminance
  const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const ws = 1 - smooth(0.0, 0.45, l), wh = smooth(0.5, 0.9, l) * (1 - smooth(0.9, 1.0, l));   // white stays white
  const fade = Math.min(1, l * 12);   // pure black stays black (no tinted floor)
  c = c.map((x, i) => x + (look.shadowTint[i] * ws * fade + look.highTint[i] * wh));
  // vibrance
  const mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]);
  const sat = mx > 1e-5 ? (mx - mn) / mx : 0;
  const l2 = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const vk = 1 + look.vibrance * (1 - sat);
  c = c.map((x) => l2 + (x - l2) * vk);
  // film toe
  c = c.map((x) => look.lift + x * (1 - look.lift));
  // blend with the untouched colour by amount
  const o = [clamp01(r), clamp01(g), clamp01(b)];
  return c.map((x, i) => clamp01(o[i] + (x - o[i]) * k));
}

/** The look baked into an n^3 RGBA8 table (red fastest, then green, then blue). */
export function buildLut(n = LUT_SIZE, look = CINEMATIC) {
  const out = new Uint8Array(n * n * n * 4);
  let o = 0;
  for (let bi = 0; bi < n; bi++) {
    for (let gi = 0; gi < n; gi++) {
      for (let ri = 0; ri < n; ri++) {
        const c = gradeColor(ri / (n - 1), gi / (n - 1), bi / (n - 1), look);
        out[o++] = Math.round(c[0] * 255); out[o++] = Math.round(c[1] * 255); out[o++] = Math.round(c[2] * 255); out[o++] = 255;
      }
    }
  }
  return out;
}
