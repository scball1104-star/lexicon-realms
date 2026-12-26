// HD sky light from photographed skies (gfxlight lane, 2026-12-24). Only used when gfxHD() is on: gfx_light.js calls
// loadHdris() once and blends what loads into the environment light (image-based light and reflections). The time of
// day still drives everything: the sun light, the dome and the strength and colour of the sky light come from the
// physical sky (sky_phys.js); a photographed sky adds what a model has not got (clouds, uneven light round the sky),
// turned so its sun stands where the game's sun is and scaled to the physical sky's brightness.
//
// The skies are free CC0 files from Poly Haven (Scott's OK, GFX_BRIEF.md 2026-12-24), 1K Radiance .hdr (RGBE, run-length
// coded), about 1.2 to 1.7 MB each, kept under assets3d/tex_hd/cc0/polyhaven/<id>/<id>_1k.hdr. A file that is not there
// is skipped quietly and the physical sky lights the scene alone, as before. The files are read as pixels only (this
// module's own parser below); nothing in them is ever run.
//
//   const H = loadHdris(THREE)      starts the fetches; H.slots fills in as they arrive
//   H.pick({ sunY, nightK, cover }) -> [{ slot, w }...] the two skies to blend now (weights sum to 1), or []

export const HDRI_DIR = 'assets3d/tex_hd/cc0/polyhaven';
export const HDRI_SET = [
  { slot: 'day', id: 'kloofendal_48d_partly_cloudy_puresky' },
  { slot: 'dusk', id: 'qwantani_dusk_2_puresky' },
  { slot: 'overcast', id: 'kloofendal_overcast_puresky' },
  { slot: 'night', id: 'rogland_clear_night' },
];
export const hdriUrl = (id) => `${HDRI_DIR}/${id}/${id}_1k.hdr`;

/** Radiance RGBE (.hdr) to linear float RGB. Flat or new-style run-length scanlines; -Y h +X w only (what Poly Haven
 *  writes). Throws on anything else. */
export function parseRGBE(buf) {
  const b = new Uint8Array(buf);
  let p = 0;
  const line = () => { let s = ''; while (p < b.length && b[p] !== 10) s += String.fromCharCode(b[p++]); p++; return s; };
  const magic = line();
  if (!/^#\?(RADIANCE|RGBE)/.test(magic)) throw new Error('not a Radiance file');
  let fmt = '';
  for (let s = line(); s !== ''; s = line()) { if (p >= b.length) throw new Error('no header end'); if (s.startsWith('FORMAT=')) fmt = s.slice(7); }
  if (fmt && fmt !== '32-bit_rle_rgbe') throw new Error(`format ${fmt}`);
  const m = /^-Y (\d+) \+X (\d+)$/.exec(line());
  if (!m) throw new Error('only -Y h +X w');
  const h = +m[1], w = +m[2];
  if (!(w > 0 && h > 0 && w * h <= 4096 * 2048)) throw new Error('bad size');
  const rgbe = new Uint8Array(w * h * 4), row = new Uint8Array(w * 4);
  for (let y = 0; y < h; y++) {
    if (p + 4 > b.length) throw new Error('short file');
    if (w >= 8 && w < 32768 && b[p] === 2 && b[p + 1] === 2 && !(b[p + 2] & 0x80)) {
      if (((b[p + 2] << 8) | b[p + 3]) !== w) throw new Error('bad scanline width');
      p += 4;
      for (let c = 0; c < 4; c++) {
        let x = 0;
        while (x < w) {
          if (p >= b.length) throw new Error('short scanline');
          let n = b[p++];
          if (n > 128) { n -= 128; if (x + n > w) throw new Error('bad run'); const v = b[p++]; for (let i = 0; i < n; i++) row[(x++) * 4 + c] = v; }
          else { if (n === 0 || x + n > w) throw new Error('bad dump'); for (let i = 0; i < n; i++) row[(x++) * 4 + c] = b[p++]; }
        }
      }
      rgbe.set(row, y * w * 4);
    } else {
      if (p + w * 4 > b.length) throw new Error('short flat scanline');
      rgbe.set(b.subarray(p, p + w * 4), y * w * 4); p += w * 4;
    }
  }
  const data = new Float32Array(w * h * 3);
  for (let i = 0, j = 0; i < rgbe.length; i += 4, j += 3) {
    const e = rgbe[i + 3];
    if (e) { const f = Math.pow(2, e - 136); data[j] = rgbe[i] * f; data[j + 1] = rgbe[i + 1] * f; data[j + 2] = rgbe[i + 2] * f; }
  }
  return { w, h, data };
}

const lum = (d, i) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];

/** What the light needs from one sky: where its sun is (azimuth, measured the way the env shader reads the map), the
 *  mean luminance of its upper sky with the sun taken out, and the pixels with the sun clipped (the sun light gives
 *  the sun; leaving it in would light everything twice). Half-float RGBA ready for a DataTexture. */
export function analyseSky({ w, h, data }, toHalf) {
  // the sun: the brightest 3x3 block in the upper half
  let best = -1, bx = 0, by = 0;
  for (let y = 1; y < h / 2 - 1; y += 2) for (let x = 1; x < w - 1; x += 2) {
    let s = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += lum(data, ((y + dy) * w + x + dx) * 3);
    if (s > best) { best = s; bx = x; by = y; }
  }
  const sunU = (bx + 0.5) / w, sunV = (by + 0.5) / h;
  // the upper sky's luminance (solid-angle weighted), without 6 degrees round the sun; its median for the clip
  let sum = 0, wsum = 0; const ls = [];
  const sunTh = Math.PI * sunV, sunPh = 2 * Math.PI * sunU;
  const sd = [Math.sin(sunTh) * Math.cos(sunPh), Math.cos(sunTh), Math.sin(sunTh) * Math.sin(sunPh)];
  for (let y = 0; y < h / 2; y++) {
    const th = Math.PI * (y + 0.5) / h, sw = Math.sin(th);
    for (let x = 0; x < w; x += 2) {
      const ph = 2 * Math.PI * (x + 0.5) / w;
      const c = Math.sin(th) * Math.cos(ph) * sd[0] + Math.cos(th) * sd[1] + Math.sin(th) * Math.sin(ph) * sd[2];
      if (c > 0.9945) continue;
      const l = lum(data, (y * w + x) * 3);
      sum += l * sw; wsum += sw; if ((x & 15) === 0) ls.push(l);
    }
  }
  ls.sort((a, b) => a - b);
  const mean = wsum > 0 ? sum / wsum : 1, median = ls.length ? ls[ls.length >> 1] : mean;
  const clip = Math.max(median * 12, mean * 4, 1e-4);
  const px = new Uint16Array(w * h * 4);
  for (let i = 0, j = 0; j < data.length; i += 4, j += 3) {
    const l = lum(data, j), k = l > clip ? clip / l : 1;
    px[i] = toHalf(data[j] * k); px[i + 1] = toHalf(data[j + 1] * k); px[i + 2] = toHalf(data[j + 2] * k); px[i + 3] = toHalf(1);
  }
  return { sunU, sunV, mean: Math.max(mean, 1e-6), px };
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Which skies fit the hour and the weather: night by the night sky's strength, dusk for a low sun, overcast by the
 *  cloud cover, the clear day sky otherwise. Only skies that loaded count; the two heaviest, renormalised. */
export function pickSkies(have, { sunY = 1, nightK = 0, cover = 0 } = {}) {
  const night = smooth(0.15, 0.45, nightK);
  const dusk = (1 - night) * (1 - smooth(0.12, 0.32, sunY));
  const rest = Math.max(0, 1 - night - dusk), ov = smooth(0.45, 0.85, cover);
  const ws = { night, dusk: dusk * (1 - 0.5 * ov), overcast: rest * ov + dusk * 0.5 * ov, day: rest * (1 - ov) };
  const list = Object.keys(ws).filter((k) => have[k] && ws[k] > 0.001).map((k) => ({ slot: k, w: ws[k] })).sort((a, b) => b.w - a.w).slice(0, 2);
  const t = list.reduce((a, e) => a + e.w, 0);
  if (!(t > 0)) {
    // nothing that fits loaded: the nearest that did (night is never stood in for a day sky, nor a day for night)
    const alt = night > 0.5 ? [] : ['day', 'overcast', 'dusk'].filter((k) => have[k]);
    return alt.length ? [{ slot: alt[0], w: 1 }] : [];
  }
  for (const e of list) e.w /= t;
  return list;
}

export function loadHdris(THREE, { set = HDRI_SET, onLoad = null } = {}) {
  const H = { slots: {}, failed: {}, pending: set.length };
  const toHalf = THREE.DataUtils.toHalfFloat;
  for (const { slot, id } of set) {
    fetch(hdriUrl(id))
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
      .then((buf) => {
        const img = parseRGBE(buf), a = analyseSky(img, toHalf);
        const tex = new THREE.DataTexture(a.px, img.w, img.h, THREE.RGBAFormat, THREE.HalfFloatType);
        tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true;   // the env shader reads LOD 5 (its blurred light)
        tex.colorSpace = THREE.LinearSRGBColorSpace; tex.needsUpdate = true;
        H.slots[slot] = { id, tex, sunU: a.sunU, sunV: a.sunV, mean: a.mean };
        if (onLoad) onLoad(slot);
      })
      .catch((e) => { H.failed[slot] = String(e && e.message || e); })
      .finally(() => { H.pending--; });
  }
  H.pick = (state) => pickSkies(H.slots, state);
  return H;
}
