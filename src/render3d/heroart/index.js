// heroart (BACKLOG 245, 2026-12-26): more lifelike bodies in the HD tier (?gfx=hd). Loaded ONLY behind the HD flag:
// actors.js imports this file dynamically when gfxHD() is on, so with the flag off nothing here is fetched or run.
//
//   const ha = createHeroArt({ scene, layer, actors })   layer: the actors group; actors: the Map of actor records
//   ha.frame(now)    once a frame (actors.js sync): hooks the materials of bodies it has not seen (a few bodies a frame),
//                    moves the contact shadows, follows the sun and sky for the rim
//   ha.hookNew(body) a body record from actors.js buildBody, hooked before its pre-compile; returns it
//   ha.dev           counts for drivers (globalThis.__lrActors.heroArt with ?dev=1)
// The looks themselves are in heroart/shaders.js, the rules (which material gets which, the URL switches) in rules.js.
import * as THREE from '../../vendor/three/three.module.min.js';
import { heroArtOpts, classifyActorMat, contactRadius } from './rules.js';
import { patchActorMat } from './shaders.js';

// tuned by eye against the town noon, dusk and field stills (notes/heroart)
// round 1 (2026-12-27): rim 0.075 could not be seen at the play zoom, 0.15 could; the hair highlight read as chrome.
// round 2: rim 0.2 lifts the dark foes off the grass best; hair 0.5 is the natural one (1.0 gel, 2.0 wet); the rim takes
// the sun's colour more than the sky's (a sky-blue rim cooled the dusk).
// verify 1 (12/27): the rim is now sun x albedo on the outline (rim = share of the sun's light), the skin wrap the sun's
// only and faded by its strength (sunLo..sunHi: the sun's luminance x intensity; dusk and night fade to plain Lambert)
export const HA_TUNE = { rim: 0.06, rimMax: 0.35, sunLo: 0.6, sunHi: 1.6, sss: 1.0, hair: 0.5, eye: 1.4, contact: 0.5, lift: 0.08 };

function radialAlpha(n = 64) {
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const r = Math.hypot((x + 0.5) / n * 2 - 1, (y + 0.5) / n * 2 - 1);
    const a = r >= 1 ? 0 : Math.pow(1 - r * r, 1.6);   // soft all the way out, darkest under the feet
    const i = (y * n + x) * 4; d[i] = d[i + 1] = d[i + 2] = Math.round(a * 255); d[i + 3] = 255;
  }
  const t = new THREE.DataTexture(d, n, n); t.needsUpdate = true; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter;
  return t;
}

/** Drivers' A/B of the tuning: ?hatune=rim:0.12,contact:0.3 (keys of HA_TUNE). Returns a copy, never changes HA_TUNE. */
export function tuneFrom(search = '') {
  const t = { ...HA_TUNE };
  let q = null;
  try { q = new URLSearchParams(search || '').get('hatune'); } catch (e) { q = null; }
  for (const kv of String(q || '').split(',')) { const [k, v] = kv.split(':'); if (k in t && Number.isFinite(+v)) t[k] = +v; }
  return t;
}

export function createHeroArt({ scene, layer, actors, compile = null, search = typeof location !== 'undefined' ? location.search : '' } = {}) {
  const opts = heroArtOpts(search);
  const HA_TUNE = tuneFrom(search);   // eslint-disable-line no-shadow
  const P = opts.parts;
  const dev = { on: opts.on, parts: [...P], bodies: 0, mats: {}, contact: 0, rim: 0 };
  const U = { uLrRim: { value: new THREE.Color(0, 0, 0) }, uLrSss: { value: 0 }, uLrHair: { value: HA_TUNE.hair }, uLrEye: { value: HA_TUNE.eye }, uLrSunW: { value: new THREE.Vector3(0, 1, 0) } };
  const seenAt = new WeakMap();   // body root -> last time its materials were looked at

  function hookBody(root) {
    root.traverse((m) => {
      if (!m.isMesh || m.userData.ghost) return;
      const list = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of list) {
        const kind = classifyActorMat(mat);
        if (!kind) continue;
        if (kind === 'skin' && !P.has('skin') && !P.has('rim')) continue;
        if (kind === 'eyes' && !P.has('eyes')) continue;
        if (kind === 'hair' && !P.has('hair') && !P.has('rim') && !P.has('atc')) continue;
        if (kind === 'rim' && !P.has('rim')) continue;
        // a part switched off keeps the material's own look for that part (skin with norim: wrap only, and so on)
        const k = (kind === 'skin' && !P.has('skin')) || (kind === 'hair' && !P.has('hair')) ? 'rim' : kind;
        try {
          if (patchActorMat(mat, k, U, { rim: P.has('rim'), atc: kind === 'hair' && P.has('atc') })) dev.mats[k] = (dev.mats[k] || 0) + 1;
        } catch (e) { /* never let one material stop the game */ }
      }
    });
  }
  const bodyRoots = (a) => {
    const b = a.body;
    if (!b) return [];
    if (b.type === 'hero') return b.local ? [b.ch.o, b.local] : [b.ch.o];
    if (b.type === 'creature') return [b.c.o];
    if (b.type === 'summon' && b.o) return [b.o];
    return [];
  };

  // ---- contact shadows: one instanced quad for every body (dark under the feet, soft to nothing)
  let cs = null, cap = 0;
  const csMat = new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: radialAlpha(), transparent: true, opacity: HA_TUNE.contact, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
  csMat.name = 'lr_ha_contact'; csMat.userData.hdSkip = true;
  const csGeo = new THREE.PlaneGeometry(2, 2); csGeo.rotateX(-Math.PI / 2);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), V = new THREE.Vector3();
  function ensure(n) {
    if (cs && cap >= n) return;
    if (cs) { scene.remove(cs); cs.dispose(); }
    cap = Math.max(64, Math.ceil(n / 32) * 32);
    cs = new THREE.InstancedMesh(csGeo, csMat, cap);
    cs.name = 'heroart_contact'; cs.frustumCulled = false; cs.castShadow = false; cs.receiveShadow = false; cs.renderOrder = 1;
    cs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(cs);
  }
  const contactOf = (a) => {
    const e = a.e, b = a.body;
    if (!b || !a.root.visible || (e && (e.dead || e.swim))) return 0;
    if (b.type !== 'hero' && b.type !== 'creature') return 0;
    if (a.mistFx && a.mistFx.visible) return 0;
    return contactRadius(a.height || b.height || 1.7);
  };
  function contacts() {
    let n = 0;
    for (const a of actors.values()) if (contactOf(a) > 0) n++;
    const lu = lineupOf();   // drivers' foe line-up (renderer3d.js dev.lineup)
    const extra = lu ? lu.children : [];
    ensure(n + extra.length);
    let i = 0;
    const put = (p, r) => { V.set(p.x, p.y + HA_TUNE.lift, p.z); S.set(r, 1, r); M.compose(V, Q, S); cs.setMatrixAt(i++, M); };
    for (const a of actors.values()) { const r = contactOf(a); if (r > 0) put(a.root.position, r); }
    const W = new THREE.Vector3();
    for (const o of extra) { o.getWorldPosition(W); const h = o.userData.haH || (o.userData.haH = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3()).y || 1.7); put(W, contactRadius(h)); }
    cs.count = i; cs.instanceMatrix.needsUpdate = true; dev.contact = i;
  }

  // ---- the sun drives the rim (its colour, a small share of its light, capped) and the skin wrap (its direction; faded
  // by its strength). Never the sky: a sky-blue rim cooled the dusk and ringed shields lavender.
  let sun = null;
  const P0 = new THREE.Vector3(), P1 = new THREE.Vector3();
  function lightFollow() {
    if (!sun || !sun.parent) { sun = null; for (const c of scene.children) if (c.isDirectionalLight && c.castShadow) { sun = c; break; } }
    const c = U.uLrRim.value;
    if (!sun) { c.setRGB(0, 0, 0); U.uLrSss.value = 0; return; }
    const L = (0.2126 * sun.color.r + 0.7152 * sun.color.g + 0.0722 * sun.color.b) * sun.intensity;
    const k = P.has('rim') ? Math.min(HA_TUNE.rimMax, L * HA_TUNE.rim) : 0;
    if (L > 1e-4) c.copy(sun.color).multiplyScalar(sun.intensity * k / L); else c.setRGB(0, 0, 0);
    const t = Math.min(1, Math.max(0, (L - HA_TUNE.sunLo) / (HA_TUNE.sunHi - HA_TUNE.sunLo)));
    U.uLrSss.value = P.has('skin') ? HA_TUNE.sss * t * t * (3 - 2 * t) : 0;
    sun.getWorldPosition(P0); sun.target.getWorldPosition(P1);
    if (P0.distanceToSquared(P1) > 1e-8) U.uLrSunW.value.copy(P0).sub(P1).normalize();
    dev.rim = +k.toFixed(3); dev.sunL = +L.toFixed(3); dev.sss = +U.uLrSss.value.toFixed(3);
  }

  let lastLineup = null;
  /** A new body, before its shaders are pre-compiled (actors.js rebuild): hooked now, so only the hooked programs are
   *  ever built and the first frame it shows links nothing (verify_heroart 12/27: 2.5 s frames as new foes came in). */
  function hookNew(b) {
    if (!opts.on || !b) return b;
    for (const r of bodyRoots({ body: b })) { if (!seenAt.has(r)) { seenAt.set(r, -1e9); dev.bodies++; } hookBody(r); }
    return b;
  }
  // the drivers' line-up group is a child of the scene (never a whole-scene search: a town is thousands of objects)
  const lineupOf = () => { const c = scene.children; for (let i = c.length - 1; i >= 0; i--) if (c[i].name === 'lineup') return c[i]; return null; };
  return {
    dev, opts, uniforms: U, hookNew,
    frame(now) {
      if (!opts.on) return;
      // a safety net for a body that skipped hookNew (actors.js hooks every new body before its pre-compile; a gear swap
      // rebuilds the body, so its root is new): each root once, at most 6 a frame. Never re-hooked: a material hooked
      // after its first draw relinks in that frame (fix 1, 12/28: occasional 233 ms frames in a steady fight)
      let budget = 6;
      for (const a of actors.values()) {
        if (budget <= 0) break;
        for (const r of bodyRoots(a)) {
          const t = seenAt.get(r);
          if (t != null) continue;
          seenAt.set(r, now); hookBody(r); budget--;
          if (t == null) dev.bodies++;
        }
      }
      const lu = lineupOf();
      if (lu && lu !== lastLineup) {
        lastLineup = lu; for (const o of lu.children) hookBody(o);
        // the drivers' line-up is never pre-compiled (renderer3d dev.lineup): out of the scene until its hooked programs
        // are, like a real body (actors.js), so a new foe family's first frame links nothing (fix 1, 12/28)
        if (compile) {
          scene.remove(lu);
          Promise.resolve().then(() => compile(lu)).catch(() => null).then(() => { if (lastLineup === lu && !lu.parent) scene.add(lu); });
        }
      }
      lightFollow();
      if (P.has('contact')) contacts();
    },
  };
}
