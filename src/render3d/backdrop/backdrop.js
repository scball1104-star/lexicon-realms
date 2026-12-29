// The HD far-view backdrop (scanned lane, 2026-12-26, BACKLOG 248; Scott 12/25 "approved for all recs"). The mountains,
// hills, forests and sea past the playable edge of each outdoor zone, in front of the sky kit's far hills ring and
// behind everything the zone draws. renderer3d.js imports this file only with the HD flag on (gfx_flag.js ?gfx=hd), on
// desktop with the full sky; with the flag off it is never fetched and no frame changes.
//
//   const B = createBackdrop(THREE, scene, { q })   q: the page's URLSearchParams
//   B.frame({ zoneId, zone, camera, kit, under, fx, now })   once a frame after the sky kit and the HD light; returns the
//                                                    dev record (renderer.dev.backdrop)
//   B.dispose()
//
// Layers (plan.js backdropPlan): matte cards (matte.js; parallax strips several deep, faded into the fog by distance)
// and Gaussian splat scenes (splat.js; one instanced draw call each, sorted back to front, under a point budget). All
// of them:
//   - draw in the see-through pass, first of it (renderOrder below everything else, far layers first), with no depth
//     write, at one depth near the back of the range (uBdZ: just before the fog's far end and in front of the far hills),
//     tested against the depth the zone wrote: the playfield, foes, telegraphs and effects always draw over them
//   - take their light and their fog colour from the sky kit's far hills (the same numbers each frame), and the HD fog's
//     sun glow (gfx_light.js HAZE_A / HAZE_B), so their haze meets the sky at the horizon at any hour
//   - are never picked (raycast off), cast and take no shadow, and fade in over a second once built (no pop)
// ?bd=test | matte | splat shows the code-built test content (bd=off: nothing); with no ?bd only a zone with real assets
// (plan.js BACKDROP_ASSETS, none yet) draws. ?bdk=budget:<n> sets the splat point budget (default 150000).
import { HD } from '../gfx_hd.js';
import { backdropPlan, splatPlace, MODES } from './plan.js';
import { createSplatMesh, encodeSplat, parsePly, parseSplat, placeSplats, proceduralRidge, splatBudget } from './splat.js';
import { createMatteMaterial, createSeaMaterial, paintTestMatte, seaGeometry, skyCutAlpha, stripGeometry } from './matte.js';

const RO_BASE = -1000;          // renderOrder: before every other see-through thing in the scene
const Z_MAX = 0.99988;          // in front of the far hills (sky_kit.js: 0.99990 and back) and the dome (0.99999)
const FADE_S = 1.0;
const TEST_FILLS = { rock: 'assets3d/tex_hd/stone_1024_c.webp', grass: 'assets3d/tex_hd/grass_ground_1024_c.webp', leaves: 'assets3d/tex/Leaves.png', sand: 'assets3d/tex_hd/sand_1024_c.webp' };
const TINY = ['assets3d/backdrop/test/tiny.splat', 'assets3d/backdrop/test/tiny.ply'];

function knobs(q) {
  const k = {};
  for (const p of ((q && q.get('bdk')) || '').split(',')) { const [a, b] = p.split(':'); if (a && b != null && Number.isFinite(+b)) k[a] = +b; }
  return k;
}

function loadImage(url) {
  return new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = url; });
}

export function createBackdrop(THREE, scene, { q = null } = {}) {
  const mode0 = q && q.get('bd');
  const mode = MODES.includes(mode0) ? mode0 : 'auto';
  const K = knobs(q);
  const budget = Math.max(1000, Math.min(2000000, K.budget || 150000));
  const group = new THREE.Group(); group.name = 'backdrop'; group.visible = false;
  scene.add(group);
  // the shared uniforms (every backdrop material holds these same objects)
  const U = {
    uBdZ: { value: Z_MAX }, uBdFade: { value: 0 },
    uBdFog: { value: new THREE.Color() }, uBdSun: { value: new THREE.Color() }, uBdSky: { value: new THREE.Color() }, uBdGround: { value: new THREE.Color() },
    uBdSunDir: { value: new THREE.Vector3(0, 1, 0) }, uBdGlow: { value: new THREE.Color(0, 0, 0) }, uBdGlowDir: { value: new THREE.Vector4(0, 1, 0, 0) },
    uBdHaze: { value: new THREE.Vector4(K.haze0 != null ? K.haze0 : 0.32, K.hazeL || 1500, K.hazeMax || 0.94, 0.6) },
  };
  const dev = { mode, ready: false, zone: null, layers: 0, splats: 0, points: 0, budget, sort: null, z: null, fade: 0, loaded: [], failed: [], calls: 0, kinds: null };
  let cur = null;          // { id, plan, meshes, splat objects, disposers, ready, t0 }
  let fills = null;        // the in-repo test textures (images), loaded once for test mode
  let gen = 0;

  function clear() {
    if (!cur) return;
    for (const m of cur.meshes) group.remove(m);
    for (const d of cur.disposers) try { d(); } catch (e) { /* gone already */ }
    cur = null; dev.ready = false; dev.layers = dev.splats = dev.points = 0; dev.calls = 0;
  }

  const fetchBuf = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.arrayBuffer(); });

  async function buildMatte(L, rect, c) {
    let tex = null;
    if (L.test) {
      if (!fills) fills = Promise.all(Object.entries(TEST_FILLS).map(([k, u]) => loadImage(u).then((im) => [k, im]))).then((a) => Object.fromEntries(a));
      const f = await fills;
      const cv = paintTestMatte(L.kind, L.seed, f);
      tex = new THREE.CanvasTexture(cv);
    } else {
      const im = await loadImage(L.url);
      if (!im) { dev.failed.push(L.url); return; }
      dev.loaded.push(L.url);
      if (L.cut) {
        const cv = document.createElement('canvas'); cv.width = im.naturalWidth; cv.height = im.naturalHeight;
        const g = cv.getContext('2d'); g.drawImage(im, 0, 0);
        const id = g.getImageData(0, 0, cv.width, cv.height), al = skyCutAlpha(id.data, cv.width, cv.height, L.cutOpts || {});
        for (let i = 0; i < al.length; i++) id.data[i * 4 + 3] = al[i];
        g.putImageData(id, 0, 0);
        tex = new THREE.CanvasTexture(cv);
      } else tex = new THREE.Texture(im);
    }
    tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = 8; tex.needsUpdate = true;
    const aspect = tex.image ? (tex.image.width || 2048) / (tex.image.height || 512) : 4;
    const geo = stripGeometry(THREE, L.edge, rect, { dist: L.dist, height: L.height, horizon: L.horizon, tile: L.tile || L.height * aspect, phase: (L.seed || 0) * 0.137 });
    const mat = createMatteMaterial(THREE, tex, U, { name: `backdrop:matte:${L.edge}:${L.kind || 'asset'}`, tint: L.tint || [1, 1, 1] });
    const m = new THREE.Mesh(geo, mat);
    c.meshes.push(m); c.disposers.push(() => { geo.dispose(); mat.dispose(); tex.dispose(); });
    return m;
  }

  function buildSea(L, rect, c) {
    const geo = seaGeometry(THREE, L.edge, rect, { dist: L.dist, far: L.far });
    const mat = createSeaMaterial(THREE, U);
    const m = new THREE.Mesh(geo, mat);
    c.meshes.push(m); c.disposers.push(() => { geo.dispose(); mat.dispose(); });
    return m;
  }

  async function buildSplat(S, rect, c) {
    let s;
    if (S.procedural) {
      // the code-built ridge goes through the real .splat bytes and parser, as a fetched scene would
      s = parseSplat(encodeSplat(proceduralRidge({ n: Math.min(60000, S.budget), seed: 7 })));
      // and the two tiny in-repo test files go through the real fetch (dev.loaded): the loader, not the look
      for (const u of TINY) try { const b = await fetchBuf(u); const t = u.endsWith('.ply') ? parsePly(b) : parseSplat(b); dev.loaded.push(`${u} (${t.n})`); } catch (e) { dev.failed.push(`${u}: ${e.message}`); }
    } else {
      try { const b = await fetchBuf(S.url); s = S.url.endsWith('.ply') ? parsePly(b) : parseSplat(b); dev.loaded.push(S.url); } catch (e) { dev.failed.push(`${S.url}: ${e.message}`); return; }
    }
    s = splatBudget(s, Math.min(S.budget || budget, budget));
    const P = splatPlace(rect, S);
    const w = placeSplats(s, { at: P.at, rotY: P.rotY, scale: S.scale || 1, flipY: !!S.flipY, pointSize: S.pointSize || 1.5 });
    const sm = createSplatMesh(THREE, w, U);
    c.meshes.push(sm.mesh); c.splats.push(sm); c.disposers.push(() => sm.dispose());
    dev.points += w.n;
    return sm.mesh;
  }

  async function build(zoneId, zone) {
    const my = ++gen;
    clear();
    const plan = backdropPlan(zone, mode, { budget });
    dev.zone = zoneId; dev.kinds = plan ? plan.kinds : null; dev.loaded = []; dev.failed = [];
    if (!plan) { cur = { id: zoneId, plan: null, meshes: [], splats: [], disposers: [], ready: true, t0: 0 }; dev.ready = true; return; }
    const c = { id: zoneId, plan, meshes: [], splats: [], disposers: [], ready: false, t0: 0 };
    cur = c;
    // far first: the see-through pass draws in renderOrder; a splat scene goes in by its distance among the cards
    const items = [...plan.layers.map((L) => ({ L, d: L.dist })), ...plan.splats.map((S) => ({ S, d: S.dist }))].sort((a, b) => b.d - a.d);
    let ro = RO_BASE;
    for (const it of items) {
      const m = it.L ? (it.L.type === 'sea' ? buildSea(it.L, plan.rect, c) : await buildMatte(it.L, plan.rect, c)) : await buildSplat(it.S, plan.rect, c);
      if (my !== gen) return;   // the zone changed meanwhile (that build's clear() took these)
      if (!m) continue;
      m.renderOrder = ro++; m.frustumCulled = false; m.castShadow = m.receiveShadow = false; m.raycast = () => {};
      m.matrixAutoUpdate = false; m.updateMatrix();
      group.add(m);
    }
    dev.layers = plan.layers.length; dev.splats = c.splats.length; dev.calls = c.meshes.length;
    c.ready = true; c.t0 = -1;   // the fade starts on the next frame
  }

  let hills = null;
  const fv = new THREE.Vector3();
  function frame({ zoneId, zone, camera, kit, under = false, fx = null, now = 0 }) {
    if (!hills && kit) hills = kit.objects.find((o) => o.name === 'sky:hills') || null;
    const show = !!(zone && !under && fx !== 'low' && kit && kit.state && hills && hills.visible);
    if (zoneId !== (cur && cur.id) && zone) build(zoneId, zone).catch((e) => { dev.failed.push(String(e && e.message || e)); });
    group.visible = show && !!cur && cur.ready && cur.meshes.length > 0;
    if (!group.visible) { dev.fade = U.uBdFade.value; return dev; }
    // light and fog colour: the far hills' own numbers this frame (sky_kit.js frame), so the two hazes agree
    const hu = hills.material.uniforms;
    U.uBdFog.value.copy(hu.uFog.value); U.uBdSun.value.copy(hu.uSunCol.value); U.uBdSky.value.copy(hu.uSky.value);
    U.uBdGround.value.copy(hu.uGround.value); U.uBdSunDir.value.copy(hu.uSunDir.value);
    const L = HD.light;
    if (L && L.HAZE_A && L.HAZE_A[3] > 0.5) {
      U.uBdGlowDir.value.set(L.HAZE_A[0], L.HAZE_A[1], L.HAZE_A[2], 1); U.uBdGlow.value.setRGB(L.HAZE_B[0], L.HAZE_B[1], L.HAZE_B[2]);
      U.uBdHaze.value.w = L.HAZE_B[3] || 0.6;
    } else U.uBdGlowDir.value.w = 0;
    // the depth: the fog's far end (everything nearer that is not yet fog draws over), never behind the far hills
    const n = camera.near, f = camera.far, d = Math.min(scene.fog ? scene.fog.far : f, f);
    const z = Math.min(Z_MAX, (f + n) / (f - n) - (2 * f * n) / ((f - n) * Math.max(d, n + 1)));
    U.uBdZ.value = z; dev.z = +z.toFixed(6);
    if (cur.t0 < 0) cur.t0 = now;
    U.uBdFade.value = Math.min(1, Math.max(0, (now - cur.t0) / FADE_S));
    dev.fade = +U.uBdFade.value.toFixed(2);
    dev.ready = U.uBdFade.value >= 1;
    camera.getWorldDirection(fv);
    for (const s of cur.splats) s.sort(camera, now * 1000);
    if (cur.splats.length) dev.sort = cur.splats.map((s) => s.stats);
    return dev;
  }

  return {
    frame, group, dev, uniforms: U,
    dispose() { clear(); scene.remove(group); },
  };
}
