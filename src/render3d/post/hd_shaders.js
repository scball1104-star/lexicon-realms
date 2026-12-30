// GLSL for the HD post stack (gfxpost lane, 2026-12-24). Strings only; hd_post.js builds the materials.
// Every pass draws a full-screen triangle (Pass.js FullScreenQuad), so the vertex shader passes the clip position through.

export const VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// shared: view-space position from the depth texture
const DEPTH = /* glsl */`
#include <packing>
uniform sampler2D tDepth;
uniform float cameraNear, cameraFar;
uniform vec2 projXY;   // projectionMatrix[0][0], [1][1]
float viewZAt(vec2 uv) { return perspectiveDepthToViewZ(textureLod(tDepth, uv, 0.0).x, cameraNear, cameraFar); }   // textureLod: no gradients in loops (D3D X3595)
vec3 viewPos(vec2 uv, float z) { vec2 ndc = uv * 2.0 - 1.0; return vec3(ndc.x * -z / projXY.x, ndc.y * -z / projXY.y, z); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

// ---- ambient occlusion, half resolution. Depth only (no second scene pass for normals): the normal comes from the depth
// of the nearer neighbour on each axis (so silhouettes do not smear), and the occlusion is the scalable ambient obscurance
// estimator (McGuire 2012) over a spiral of samples with a per-pixel rotation. Out: r = visibility, g = view distance (m).
export const AO_FRAG = /* glsl */`
${DEPTH}
uniform vec2 fullTexel;
uniform float radius, intensity, bias, fadeNear, fadeFar;
varying vec2 vUv;
#define AO_N 12
#define TURNS 7.0
void main() {
  float d0 = texture2D(tDepth, vUv).x;
  if (d0 >= 0.99999) { gl_FragColor = vec4(1.0, cameraFar, 0.0, 1.0); return; }
  float z = perspectiveDepthToViewZ(d0, cameraNear, cameraFar);
  vec3 p = viewPos(vUv, z);
  vec2 dx = vec2(fullTexel.x, 0.0), dy = vec2(0.0, fullTexel.y);
  vec3 pr = viewPos(vUv + dx, viewZAt(vUv + dx)), pl = viewPos(vUv - dx, viewZAt(vUv - dx));
  vec3 pu = viewPos(vUv + dy, viewZAt(vUv + dy)), pd = viewPos(vUv - dy, viewZAt(vUv - dy));
  vec3 ex = abs(pr.z - p.z) < abs(p.z - pl.z) ? pr - p : p - pl;
  vec3 ey = abs(pu.z - p.z) < abs(p.z - pd.z) ? pu - p : p - pd;
  vec3 n = normalize(cross(ex, ey));
  if (dot(n, p) > 0.0) n = -n;
  vec2 rad = 0.5 * radius * projXY / -z;
  float rl = length(rad);
  if (rl > 0.06) rad *= 0.06 / rl;   // bound the screen reach (texture cache) right at the lens
  float rot = ign(gl_FragCoord.xy) * 6.2831853;
  float r2 = radius * radius, sum = 0.0;
  for (int i = 0; i < AO_N; i++) {
    float a = (float(i) + 0.5) / float(AO_N);
    float ang = a * TURNS * 6.2831853 + rot;
    vec2 suv = vUv + vec2(cos(ang), sin(ang)) * a * rad;
    vec3 q = viewPos(suv, viewZAt(suv));
    vec3 v = q - p;
    float vv = dot(v, v);
    float vn = dot(v, n) * inversesqrt(vv + 1e-4);
    sum += max(0.0, 1.0 - vv / r2) * max(0.0, vn - bias);
  }
  float ao = clamp(1.0 - intensity * sum / float(AO_N), 0.0, 1.0);
  ao = mix(ao, 1.0, smoothstep(fadeNear, fadeFar, -z));   // far ground: the fog carries it
  gl_FragColor = vec4(ao, -z, 0.0, 1.0);
}`;

// ---- separable depth-aware blur of the AO (half resolution)
export const AO_BLUR_FRAG = /* glsl */`
uniform sampler2D tAO;
uniform vec2 dir;   // one half-res texel along x or y
varying vec2 vUv;
void main() {
  vec4 c = texture2D(tAO, vUv);
  float z = c.g, sum = c.r, ws = 1.0;
  float tol = 0.04 * z + 0.05;
  for (int i = -4; i <= 4; i++) {
    if (i == 0) continue;
    float fi = float(i);
    vec4 s = textureLod(tAO, vUv + dir * fi, 0.0);
    float w = exp(-fi * fi / 12.0) * max(0.0, 1.0 - abs(s.g - z) / tol);
    sum += s.r * w; ws += w;
  }
  gl_FragColor = vec4(sum / ws, z, 0.0, 1.0);
}`;

// ---- AO applied to the HDR scene at full resolution, with a depth-aware (bilateral) upsample of the half-res AO
export const AO_APPLY_FRAG = /* glsl */`
${DEPTH}
uniform sampler2D tColor, tAO;
uniform vec2 aoSize;
uniform float aoOn;
varying vec2 vUv;
void main() {
  vec4 col = texture2D(tColor, vUv);
  if (aoOn < 0.5) { gl_FragColor = col; return; }
  float d0 = texture2D(tDepth, vUv).x;
  float z = d0 >= 0.99999 ? cameraFar : -perspectiveDepthToViewZ(d0, cameraNear, cameraFar);
  vec2 st = vUv * aoSize - 0.5;
  vec2 i0 = floor(st), f = st - i0;
  float sum = 0.0, ws = 0.0, best = 1.0, bestD = 1e9;
  for (int k = 0; k < 4; k++) {
    vec2 o = vec2(float(k - (k / 2) * 2), float(k / 2));
    vec4 s = textureLod(tAO, (i0 + o + 0.5) / aoSize, 0.0);
    vec2 bw = mix(1.0 - f, f, o);
    float dz = abs(s.g - z);
    float w = bw.x * bw.y * max(0.0, 1.0 - dz / (0.05 * z + 0.05));
    sum += s.r * w; ws += w;
    if (dz < bestD) { bestD = dz; best = s.r; }
  }
  float ao = ws > 1e-4 ? sum / ws : best;
  gl_FragColor = vec4(col.rgb * ao, col.a);
}`;

// ---- depth of field (talk and boss cameras only): one-pass scatter-as-gather on a golden-angle spiral
// (after D. Gustafsson's single-pass bokeh). A sample behind the centre may not blur wider than twice the centre's own
// circle, so a sharp face never bleeds into the blurred wall behind it.
export const DOF_FRAG = /* glsl */`
${DEPTH}
uniform sampler2D tColor;
uniform vec2 texel;
uniform float focusZ, cocScale, maxPx;
varying vec2 vUv;
float cocPx(float z) { return clamp(abs(1.0 - focusZ / z) * cocScale, 0.0, 1.0) * maxPx; }
void main() {
  float zc = -viewZAt(vUv);
  float cc = cocPx(zc);
  vec3 col = texture2D(tColor, vUv).rgb;
  float tot = 1.0, r = 0.75, ang = 0.0;
  for (int i = 0; i < 96; i++) {
    if (r >= maxPx) break;
    vec2 tc = vUv + vec2(cos(ang), sin(ang)) * texel * r;
    vec3 sc = textureLod(tColor, tc, 0.0).rgb;
    float sz = -viewZAt(tc);
    float ss = cocPx(sz);
    if (sz > zc) ss = clamp(ss, 0.0, cc * 2.0);
    float m = smoothstep(r - 0.5, r + 0.5, ss);
    col += mix(col / tot, sc, m); tot += 1.0;
    r += 0.9 / r; ang += 2.39996323;
  }
  gl_FragColor = vec4(col / tot, 1.0);
}`;

// ---- bloom: the mip chain of Jimenez 2014 (Call of Duty: Advanced Warfare). 13-tap downsample (the first one with a
// Karis average so one hot pixel cannot flicker the whole glow), 3x3 tent upsample added into the level above.
// No threshold: every pixel scatters a little, as in a real lens.
export const BLOOM_DOWN_FRAG = /* glsl */`
uniform sampler2D tSrc;
uniform vec2 srcTexel;
uniform float karis;
varying vec2 vUv;
vec3 tap(vec2 o) { return min(max(texture2D(tSrc, vUv + o * srcTexel).rgb, vec3(0.0)), vec3(64.0)); }   // max() drops a NaN on D3D and GL alike; 64 caps a hot pixel
float kw(vec3 c) { return 1.0 / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722))); }
void main() {
  vec3 a = tap(vec2(-2.0, 2.0)), b = tap(vec2(0.0, 2.0)), c = tap(vec2(2.0, 2.0));
  vec3 d = tap(vec2(-2.0, 0.0)), e = tap(vec2(0.0, 0.0)), f = tap(vec2(2.0, 0.0));
  vec3 g = tap(vec2(-2.0, -2.0)), h = tap(vec2(0.0, -2.0)), i = tap(vec2(2.0, -2.0));
  vec3 j = tap(vec2(-1.0, 1.0)), k = tap(vec2(1.0, 1.0)), l = tap(vec2(-1.0, -1.0)), m = tap(vec2(1.0, -1.0));
  vec3 o;
  if (karis > 0.5) {
    vec3 g0 = (j + k + l + m) * 0.25, g1 = (a + b + d + e) * 0.25, g2 = (b + c + e + f) * 0.25, g3 = (d + e + g + h) * 0.25, g4 = (e + f + h + i) * 0.25;
    float w0 = 0.5 * kw(g0), w1 = 0.125 * kw(g1), w2 = 0.125 * kw(g2), w3 = 0.125 * kw(g3), w4 = 0.125 * kw(g4);
    o = (g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4) / (w0 + w1 + w2 + w3 + w4);
  } else {
    o = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  }
  gl_FragColor = vec4(o, 1.0);
}`;

export const BLOOM_UP_FRAG = /* glsl */`
uniform sampler2D tSrc;
uniform vec2 srcTexel;
uniform float spread;
varying vec2 vUv;
void main() {
  vec2 t = srcTexel * spread;
  vec3 s = texture2D(tSrc, vUv).rgb * 4.0;
  s += (texture2D(tSrc, vUv + vec2(0.0, t.y)).rgb + texture2D(tSrc, vUv - vec2(0.0, t.y)).rgb
      + texture2D(tSrc, vUv + vec2(t.x, 0.0)).rgb + texture2D(tSrc, vUv - vec2(t.x, 0.0)).rgb) * 2.0;
  s += texture2D(tSrc, vUv + t).rgb + texture2D(tSrc, vUv - t).rgb
     + texture2D(tSrc, vUv + vec2(t.x, -t.y)).rgb + texture2D(tSrc, vUv + vec2(-t.x, t.y)).rgb;
  gl_FragColor = vec4(s / 16.0, 1.0);
}`;

// ---- the one tone map: bloom mixed in, exposure and the renderer's tone mapping (gfxlight's choice, read each frame),
// sRGB, then the zone mood (desat, tint: renderer3d.js sets these as on the base grade), the 3D LUT, the vignette and a
// blue-noise-like dither against banding. Alpha carries luma for the AA pass.
export const FINAL_FRAG = /* glsl */`
uniform sampler2D tColor, tBloom;
uniform sampler3D tLut;
uniform float bloomStrength, bloomNorm, lutOn, lutSize, vig, desat;
uniform vec3 tint;
varying vec2 vUv;
#include <tonemapping_pars_fragment>
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec3 c = texture2D(tColor, vUv).rgb;
  c = mix(c, texture2D(tBloom, vUv).rgb * bloomNorm, bloomStrength);
  #if defined( LINEAR_TONE_MAPPING )
    c = LinearToneMapping(c);
  #elif defined( REINHARD_TONE_MAPPING )
    c = ReinhardToneMapping(c);
  #elif defined( CINEON_TONE_MAPPING )
    c = OptimizedCineonToneMapping(c);
  #elif defined( ACES_FILMIC_TONE_MAPPING )
    c = ACESFilmicToneMapping(c);
  #elif defined( AGX_TONE_MAPPING )
    c = AgXToneMapping(c);
  #elif defined( NEUTRAL_TONE_MAPPING )
    c = NeutralToneMapping(c);
  #endif
  #ifdef SRGB_TRANSFER
    c = sRGBTransferOETF(vec4(c, 1.0)).rgb;
  #endif
  c = clamp(c, 0.0, 1.0);
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = clamp(mix(c, vec3(l), desat) * tint, 0.0, 1.0);
  if (lutOn > 0.5) c = texture(tLut, c * ((lutSize - 1.0) / lutSize) + 0.5 / lutSize).rgb;
  vec2 dv = vUv - 0.5; c *= 1.0 - dot(dv, dv) * vig;
  c += (ign(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(c, dot(c, vec3(0.299, 0.587, 0.114)));
}`;

// ---- edge AA after the tone map (FXAA 3.11 quality, after T. Lottes), over the MSAA-resolved frame: it catches what
// MSAA cannot (alpha-cut leaves and grass, thin specular lines). Subpixel blend kept low so textures stay sharp.
export const FXAA_FRAG = /* glsl */`
uniform sampler2D tDiffuse;
uniform vec2 texel;
uniform float aaOn;
varying vec2 vUv;
#define EDGE_TH 0.125
#define EDGE_MIN 0.0312
#define SUBPIX 0.25
// gfxlook2: where FXAA finds no edge (most of the frame: ground, grass, walls) a light luma sharpen, held inside the
// pixel's own neighbourhood (no halo, no new extreme): MSAA, the AO blur and the bloom mix leave the HD ground softer than
// the base look's (fine detail 7 against 9.5, notes/gfxlook2)
#define SHARP 0.45
float lu(vec2 uv) { return textureLod(tDiffuse, uv, 0.0).a; }
float stepQ(int i) { return i < 5 ? 1.0 : i == 5 ? 1.5 : i < 10 ? 2.0 : i == 10 ? 4.0 : 8.0; }
void main() {
  vec4 cM = texture2D(tDiffuse, vUv);
  if (aaOn < 0.5) { gl_FragColor = vec4(cM.rgb, 1.0); return; }
  float lM = cM.a;
  float lN = lu(vUv + vec2(0.0, texel.y)), lS = lu(vUv - vec2(0.0, texel.y));
  float lE = lu(vUv + vec2(texel.x, 0.0)), lW = lu(vUv - vec2(texel.x, 0.0));
  float mx = max(max(max(lN, lS), max(lE, lW)), lM), mn = min(min(min(lN, lS), min(lE, lW)), lM);
  float range = mx - mn;
  if (range < max(EDGE_MIN, mx * EDGE_TH)) {
    float lS2 = clamp(lM + SHARP * (lM - 0.25 * (lN + lS + lE + lW)), mn, mx);
    gl_FragColor = vec4(cM.rgb * (lS2 / max(lM, 1e-4)), 1.0); return;
  }
  float lNW = lu(vUv + vec2(-texel.x, texel.y)), lNE = lu(vUv + texel), lSW = lu(vUv - texel), lSE = lu(vUv + vec2(texel.x, -texel.y));
  float eH = abs(-2.0 * lW + lNW + lSW) + abs(-2.0 * lM + lN + lS) * 2.0 + abs(-2.0 * lE + lNE + lSE);
  float eV = abs(-2.0 * lS + lSW + lSE) + abs(-2.0 * lM + lW + lE) * 2.0 + abs(-2.0 * lN + lNW + lNE);
  bool horz = eH >= eV;
  float avg = (2.0 * (lN + lS + lE + lW) + lNW + lNE + lSW + lSE) / 12.0;
  float sb = smoothstep(0.0, 1.0, clamp(abs(avg - lM) / range, 0.0, 1.0));
  float subpix = sb * sb * SUBPIX;
  float l1 = horz ? lS : lW, l2 = horz ? lN : lE;
  float g1 = abs(l1 - lM), g2 = abs(l2 - lM);
  float stepLen = horz ? texel.y : texel.x;
  float lLocal, grad;
  if (g1 >= g2) { stepLen = -stepLen; lLocal = 0.5 * (l1 + lM); grad = g1; } else { lLocal = 0.5 * (l2 + lM); grad = g2; }
  vec2 cuv = vUv;
  if (horz) cuv.y += stepLen * 0.5; else cuv.x += stepLen * 0.5;
  vec2 off = horz ? vec2(texel.x, 0.0) : vec2(0.0, texel.y);
  vec2 u1 = cuv - off, u2 = cuv + off;
  float e1 = lu(u1) - lLocal, e2 = lu(u2) - lLocal;
  float gs = grad * 0.25;
  bool r1 = abs(e1) >= gs, r2 = abs(e2) >= gs;
  for (int i = 1; i < 12; i++) {
    if (r1 && r2) break;
    float q = stepQ(i);
    if (!r1) { u1 -= off * q; e1 = lu(u1) - lLocal; r1 = abs(e1) >= gs; }
    if (!r2) { u2 += off * q; e2 = lu(u2) - lLocal; r2 = abs(e2) >= gs; }
  }
  float d1 = horz ? vUv.x - u1.x : vUv.y - u1.y, d2 = horz ? u2.x - vUv.x : u2.y - vUv.y;
  bool near1 = d1 < d2;
  float dmin = min(d1, d2), len = d1 + d2;
  float po = -dmin / len + 0.5;
  bool mSmaller = lM < lLocal;
  bool good = ((near1 ? e1 : e2) < 0.0) != mSmaller;
  float fo = max(good ? po : 0.0, subpix);
  vec2 fuv = vUv;
  if (horz) fuv.y += fo * stepLen; else fuv.x += fo * stepLen;
  gl_FragColor = vec4(texture2D(tDiffuse, fuv).rgb, 1.0);
}`;
