// heroart (BACKLOG 245, 2026-12-26): more lifelike bodies in the HD tier (?gfx=hd). Loaded ONLY behind the HD flag:
// actors.js imports this file dynamically when gfxHD() is on, so with the flag off nothing here is fetched or run.
//
//   const ha = createHeroArt({ scene, layer, actors })   layer: the actors group; actors: the Map of actor records
//   ha.frame(now)    once a frame (actors.js sync): hooks the materials of bodies it has not seen (a few bodies a frame),
//                    moves the contact shadows, follows the sun and sky for the rim
//   ha.dev           counts for drivers (window.__realms.renderer.dev.heroArt)
// The looks themselves are in heroart/shaders.js, the rules (which material gets which, the URL switches) in rules.js.
import * as THREE from '../../vendor/three/three.module.min.js';
import { heroArtOpts, classifyActorMat, contactRadius } from './rules.js';
import { patchActorMat } from './shaders.js';

// tuned by eye against the town noon, dusk and field stills (notes/heroart)
// round 1 (2026-12-27): rim 0.075 could not be seen at the play zoom, 0.15 could; the hair highlight read as chrome.
// round 2: rim 0.2 lifts the dark foes off the grass best; hair 0.5 is the natural one (1.0 gel, 2.0 wet); the rim takes
// the sun's colour more than the sky's (a sky-blue rim cooled the dusk).
export const HA_TUNE = { rim: 0.2, rimMin: 0.012, rimMax: 0.5, sss: 1.0, hair: 0.5, eye: 1.4, contact: 0.5, lift: 0.08, revisit: 2.0 };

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

export function createHeroArt({ scene, layer, actors, search = typeof location !== 'undefined' ? location.search : '' } = {}) {
  const opts = heroArtOpts(search);
  const HA_TUNE = tuneFrom(search);   // eslint-disable-line no-shadow
  const P = opts.parts;
  const dev = { on: opts.on, parts: [...P], bodies: 0, mats: {}, contact: 0, rim: 0 };
  const U = { uLrRim: { value: new THREE.Color(0, 0, 0) }, uLrSss: { value: HA_TUNE.sss }, uLrHair: { value: HA_TUNE.hair }, uLrEye: { value: HA_TUNE.eye } };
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

  // ---- the rim follows the light: the sun's colour and strength plus the sky's, small (a hint, never a glow)
  let sun = null, hemi = null, nextLight = 0;
  const TMP_C = new THREE.Color();
  function lightFollow(now) {
    if (now < nextLight) return;
    nextLight = now + 0.5;
    if (!sun || !hemi) for (const c of scene.children) { if (!sun && c.isDirectionalLight && c.castShadow) sun = c; if (!hemi && c.isHemisphereLight) hemi = c; }
    const c = U.uLrRim.value.setRGB(0, 0, 0);
    if (sun) c.add(TMP_C.copy(sun.color).multiplyScalar(sun.intensity));
    if (hemi) c.add(TMP_C.copy(hemi.color).multiplyScalar(hemi.intensity * 0.35));
    const L = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    const want = Math.min(HA_TUNE.rimMax, Math.max(HA_TUNE.rimMin, L * HA_TUNE.rim));
    if (L > 1e-4) c.multiplyScalar(want / L);
    dev.rim = +want.toFixed(3);
  }

  let lastLineup = null;
  // the drivers' line-up group is a child of the scene (never a whole-scene search: a town is thousands of objects)
  const lineupOf = () => { const c = scene.children; for (let i = c.length - 1; i >= 0; i--) if (c[i].name === 'lineup') return c[i]; return null; };
  return {
    dev, opts, uniforms: U,
    frame(now) {
      if (!opts.on) return;
      // hook bodies not seen for a while (gear swaps rebuild a body: its new root is new), at most 6 a frame
      let budget = 6;
      for (const a of actors.values()) {
        if (budget <= 0) break;
        for (const r of bodyRoots(a)) {
          const t = seenAt.get(r);
          if (t != null && now - t < HA_TUNE.revisit) continue;
          seenAt.set(r, now); hookBody(r); budget--;
          if (t == null) dev.bodies++;
        }
      }
      const lu = lineupOf();
      if (lu && lu !== lastLineup) { lastLineup = lu; for (const o of lu.children) hookBody(o); }
      if (P.has('rim')) lightFollow(now);
      if (P.has('contact')) contacts();
    },
  };
}
