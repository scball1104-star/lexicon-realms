// Matte cards for the HD far views (scanned lane, 2026-12-26, BACKLOG 248): painted or photographed far-view layers stood
// up beyond a zone's edge as long upright strips, several deep, so they slide past each other as the hero walks
// (parallax) and fade with distance into the fog colour (depth fade). The cheaper fallback to a Gaussian splat scene
// (splat.js). Loaded only with the HD flag on, by backdrop.js.
//
//   stripGeometry(THREE, edge, rect, layer)   one upright strip along a zone edge, `dist` m out, uv.x along it (the
//                                             texture repeats every `tile` m), uv.y 0 at its foot to 1 at its top
//   seaGeometry(THREE, edge, rect, layer)     a flat band of open water from `dist` m out to the horizon (4 km)
//   skyCutAlpha(data, w, h, opts)             a photo or painting with its sky in: per column, from the top down, the
//                                             pixels close to the sky's colour (sampled along the top rows) become clear
//                                             until the first land pixel; returns a Uint8Array alpha (w x h)
//   paintTestMatte(kind, seed, fills)         code-built test layers (no new assets): a ridge line by kind (mountains,
//                                             hills, forest, moor, dunes, headland) filled with in-repo textures
//                                             (fills: { rock, grass, leaves, sand }: images, any may be missing)
//   createMatteMaterial(THREE, tex, U, o)     the card shader: the texture's alpha, the backdrop's light and haze, pushed
//                                             to the back of the depth range, faded in over 1 s (uBdFade)
//   createSeaMaterial(THREE, U, o)            the far sea: deep colour, the sky and the sun's glitter by Fresnel, hazed

import { BD_VERT_COMMON, BD_FRAG_COMMON } from './splat.js';

/** rect: { x0, z0, x1, z1 } the zone in world metres (x east, z south). edge 'n' | 's' | 'e' | 'w'. */
function edgeFrame(edge, rect, dist, over) {
  const { x0, z0, x1, z1 } = rect;
  // a: start point, t: unit along, len, inward normal (toward the zone)
  if (edge === 'n') return { a: [x0 - over, z0 - dist], t: [1, 0], len: x1 - x0 + 2 * over, inN: [0, 1] };
  if (edge === 's') return { a: [x1 + over, z1 + dist], t: [-1, 0], len: x1 - x0 + 2 * over, inN: [0, -1] };
  if (edge === 'w') return { a: [x0 - dist, z1 + over], t: [0, -1], len: z1 - z0 + 2 * over, inN: [1, 0] };
  return { a: [x1 + dist, z0 - over], t: [0, 1], len: z1 - z0 + 2 * over, inN: [-1, 0] };
}

export function stripGeometry(THREE, edge, rect, { dist, height, horizon = 0.25, tile = null, seg = 48, phase = 0, base = 0 }) {
  const over = dist * 1.05;   // past the corners, so two edges' strips meet out there
  const f = edgeFrame(edge, rect, dist, over);
  const n = Math.max(2, Math.ceil(f.len / seg) + 1), T = tile || height * 4;
  const y0 = base - horizon * height, y1 = y0 + height;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i < n; i++) {
    const s = (f.len * i) / (n - 1), x = f.a[0] + f.t[0] * s, z = f.a[1] + f.t[1] * s, u = phase + s / T;
    pos.push(x, y0, z, x, y1, z); uv.push(u, 0, u, 1);
    if (i) { const k = (i - 1) * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export function seaGeometry(THREE, edge, rect, { dist = 10, far = 4000, y = -0.4 }) {
  const over = far;
  const f0 = edgeFrame(edge, rect, dist, over), f1 = edgeFrame(edge, rect, far, over);
  const pos = [f0.a[0], y, f0.a[1], f0.a[0] + f0.t[0] * f0.len, y, f0.a[1] + f0.t[1] * f0.len,
    f1.a[0], y, f1.a[1], f1.a[0] + f1.t[0] * f1.len, y, f1.a[1] + f1.t[1] * f1.len];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex([0, 2, 1, 1, 2, 3]);
  return g;
}

/** Alpha for a picture whose sky is in it. tol: colour distance (0..441) still counted as sky; soft: the edge's width. */
export function skyCutAlpha(data, w, h, { tol = 38, soft = 14, rows = 0.04 } = {}) {
  const top = Math.max(1, Math.round(h * rows));
  // the sky's colour: the median of each channel over the top rows
  const ch = [[], [], []];
  for (let y = 0; y < top; y++) for (let x = 0; x < w; x += 2) for (let k = 0; k < 3; k++) ch[k].push(data[(y * w + x) * 4 + k]);
  const sky = ch.map((c) => c.sort((a, b) => a - b)[c.length >> 1]);
  // the sky's colour also drifts down the frame (a gradient): follow it per column with the last sky pixel seen
  const alpha = new Uint8Array(w * h).fill(255);
  for (let x = 0; x < w; x++) {
    let sr = sky[0], sg = sky[1], sb = sky[2];
    for (let y = 0; y < h; y++) {
      const i = (y * w + x) * 4, r = data[i], g = data[i + 1], b = data[i + 2];
      const d = Math.min(Math.hypot(r - sr, g - sg, b - sb), Math.hypot(r - sky[0], g - sky[1], b - sky[2]));
      if (d > tol + soft) break;                                     // land: the rest of the column stays solid
      alpha[y * w + x] = d <= tol ? 0 : Math.round(255 * (d - tol) / soft);
      if (d <= tol) { sr += (r - sr) * 0.2; sg += (g - sg) * 0.2; sb += (b - sb) * 0.2; }
    }
  }
  return alpha;
}

// ---- code-built test layers ----
function h1(x, s) { const v = Math.sin(x * 127.1 + s * 311.7) * 43758.5453; return v - Math.floor(v); }
/** periodic value noise in 0..1 over `period` cells (the strip repeats, so its ends must meet) */
function pnoise(x, period, s) {
  const xi = Math.floor(x), f = x - xi, u = f * f * (3 - 2 * f);
  const a = h1(((xi % period) + period) % period, s), b = h1((((xi + 1) % period) + period) % period, s);
  return a + (b - a) * u;
}
function pfbm(x, period, s, oct = 5) { let t = 0, a = 0.5, p = period, f = 1; for (let i = 0; i < oct; i++) { t += a * pnoise(x * f, p * f, s + i * 7); f *= 2; a *= 0.5; } return t / (1 - 0.5 ** oct); }

/** kind -> the ridge line's shape, its fill and the tints (top, foot). Heights are fractions of the canvas from its foot. */
export const TEST_KINDS = {
  mountains: { base: 0.3, amp: 0.62, cells: 7, ridged: true, fill: 'rock', top: [0.82, 0.84, 0.9], foot: [0.42, 0.46, 0.44], snow: 0.78 },
  hills: { base: 0.32, amp: 0.36, cells: 5, ridged: false, fill: 'grass', top: [0.78, 0.86, 0.68], foot: [0.42, 0.5, 0.38] },
  forest: { base: 0.34, amp: 0.2, cells: 4, ridged: false, fill: 'leaves', crowns: true, top: [0.6, 0.72, 0.52], foot: [0.26, 0.34, 0.24] },
  moor: { base: 0.3, amp: 0.22, cells: 4, ridged: false, fill: 'grass', tors: true, top: [0.78, 0.72, 0.6], foot: [0.44, 0.4, 0.34] },
  dunes: { base: 0.3, amp: 0.26, cells: 6, ridged: false, fill: 'sand', skew: true, top: [1.0, 0.92, 0.74], foot: [0.7, 0.58, 0.42] },
  headland: { base: 0.22, amp: 0.2, cells: 3, ridged: false, fill: 'rock', flatTop: true, top: [0.7, 0.72, 0.7], foot: [0.4, 0.44, 0.42] },
};

/** The ridge height (0..1 of the canvas, from its foot) at column x of W, for a test kind. Pure (tests). */
export function testRidge(kind, seed, x, W) {
  const K = TEST_KINDS[kind] || TEST_KINDS.hills;
  const u = (x / W) * K.cells;
  let r = pfbm(u, K.cells, seed);
  if (K.ridged) r = 1 - Math.abs(r * 2 - 1);
  if (K.skew) r = Math.pow(r, 1.6);
  if (K.flatTop) r = Math.min(r * 1.4, 0.75);
  let hgt = K.base + K.amp * r * (K.ridged ? r : 1);
  if (K.crowns) hgt += 0.07 * Math.pow(Math.abs(Math.sin((x / W) * Math.PI * 180 + pfbm(u * 9, K.cells * 9, seed + 3) * 6)), 0.6) * (0.6 + 0.4 * pnoise(u * 40, K.cells * 40, seed + 5));
  if (K.tors) { const t = pnoise(u * 6, K.cells * 6, seed + 11); if (t > 0.78) hgt += 0.06 * Math.min(1, (t - 0.78) * 12); }
  return Math.max(0.02, Math.min(0.98, hgt));
}

/** A 2048 x 512 canvas (sky clear): the ridge filled with an in-repo texture, lit from above, a snow line on mountains. */
export function paintTestMatte(kind, seed, fills = {}, { W = 2048, H = 512 } = {}) {
  const K = TEST_KINDS[kind] || TEST_KINDS.hills;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const ridge = new Float32Array(W);
  for (let x = 0; x < W; x++) ridge[x] = testRidge(kind, seed, x, W);
  g.beginPath(); g.moveTo(0, H);
  for (let x = 0; x < W; x++) g.lineTo(x, H - ridge[x] * H);
  g.lineTo(W, H); g.closePath();
  g.save(); g.clip();
  const img = fills[K.fill] || fills.rock || fills.grass;
  // an opaque base first: a leaf texture has holes (its alpha), and the card must stay solid under the ridge line
  g.fillStyle = K.fill === 'leaves' ? '#3c5a2c' : K.fill === 'sand' ? '#c8a878' : K.fill === 'rock' ? '#7c7c78' : '#6a7a50';
  g.fillRect(0, 0, W, H);
  if (img) {
    const pat = g.createPattern(img, 'repeat');
    // smaller texture far up the slope reads as distance; one scale is enough for a test layer
    if (pat && pat.setTransform && typeof DOMMatrix !== 'undefined') pat.setTransform(new DOMMatrix().scale(kind === 'forest' ? 0.35 : 0.5));
    g.fillStyle = pat || '#777'; g.fillRect(0, 0, W, H);
  } else { g.fillStyle = '#7a7a72'; g.fillRect(0, 0, W, H); }
  // light: top tint near the crest, foot tint low, multiplied over the texture
  g.globalCompositeOperation = 'multiply';
  const grd = g.createLinearGradient(0, H * (1 - K.base - K.amp), 0, H);
  const css = (t) => `rgb(${Math.round(t[0] * 255)},${Math.round(t[1] * 255)},${Math.round(t[2] * 255)})`;
  grd.addColorStop(0, css(K.top)); grd.addColorStop(1, css(K.foot));
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'source-over';
  if (K.snow) {
    g.fillStyle = 'rgba(236,240,246,0.85)';
    for (let x = 0; x < W; x++) if (ridge[x] > K.snow) { const d = (ridge[x] - K.snow) * H * (0.55 + 0.45 * h1(x * 0.02, seed)); g.fillRect(x, H - ridge[x] * H, 1, d); }
  }
  g.restore();
  // a soft dark line along the crest: the far edge reads against the sky
  g.strokeStyle = 'rgba(30,34,40,0.18)'; g.lineWidth = 2; g.beginPath();
  for (let x = 0; x < W; x++) { const y = H - ridge[x] * H + 1; if (x) g.lineTo(x, y); else g.moveTo(x, y); }
  g.stroke();
  return c;
}

export function createMatteMaterial(THREE, tex, U, { name = 'backdrop:matte', tint = [1, 1, 1] } = {}) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...U, uMap: { value: tex }, uTint: { value: new THREE.Vector3(...tint) } },
    transparent: true, depthWrite: false, depthTest: true, fog: false, side: THREE.DoubleSide,
    vertexShader: BD_VERT_COMMON + `varying vec2 vUv; varying vec3 vW;
      void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w; gl_Position.z = uBdZ * gl_Position.w; }`,
    fragmentShader: BD_FRAG_COMMON + `uniform sampler2D uMap; uniform vec3 uTint; varying vec2 vUv; varying vec3 vW;
      void main(){ vec4 t = texture2D(uMap, vUv);
        float al = t.a * uBdFade; if (al < 0.01) discard;
        gl_FragColor = vec4(bdShade(t.rgb * uTint, vW, smoothstep(0.0, 0.6, vUv.y)), al);
        #include <colorspace_fragment>
      }`,
  });
  mat.name = name;
  return mat;
}

export function createSeaMaterial(THREE, U, { name = 'backdrop:sea', deep = [0.03, 0.07, 0.09] } = {}) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...U, uDeep: { value: new THREE.Vector3(...deep) } },
    transparent: true, depthWrite: false, depthTest: true, fog: false, side: THREE.DoubleSide,
    vertexShader: BD_VERT_COMMON + `varying vec3 vW;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w; gl_Position.z = uBdZ * gl_Position.w; }`,
    fragmentShader: BD_FRAG_COMMON + `uniform vec3 uDeep; varying vec3 vW;
      float sh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main(){
        vec3 v = normalize(vW - cameraPosition);
        // a little swell in the normal, coarser far out
        vec2 q = vW.xz * 0.02; vec2 i = floor(q), f = fract(q);
        float n = mix(mix(sh(i), sh(i + vec2(1, 0)), f.x), mix(sh(i + vec2(0, 1)), sh(i + 1.0), f.x), f.y);
        vec3 nrm = normalize(vec3((n - 0.5) * 0.06, 1.0, (fract(n * 7.0) - 0.5) * 0.06));
        float cosv = max(dot(-v, nrm), 0.0), F = 0.02 + 0.98 * pow(1.0 - cosv, 5.0);
        vec3 r = reflect(v, nrm);
        vec3 skyc = bdFogCol(r) * 1.05;
        vec3 water = uDeep * (mix(uBdGround, uBdSky, 0.7) + uBdSun * 0.3);
        vec3 c = mix(water, skyc, F) + uBdSun * pow(max(dot(r, uBdSunDir), 0.0), 220.0) * 0.6;
        float dist = length(vW - cameraPosition);
        float hz = min(uBdHaze.x * 0.6 + (1.0 - uBdHaze.x * 0.6) * (1.0 - exp(-max(dist - 120.0, 0.0) / (uBdHaze.y * 1.6))), uBdHaze.z);
        gl_FragColor = vec4(mix(c, bdFogCol(v), hz), uBdFade);
        #include <colorspace_fragment>
      }`,
  });
  mat.name = name;
  return mat;
}
