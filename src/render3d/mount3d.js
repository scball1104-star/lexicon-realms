// Mounts in 3D (2026-11-22, src/data/mounts.js; ported from the approved prototype D:/LQOnline/mounts/game). A rideable
// animal under the hero, the summon's fade-in beside them, the rider's pose, and Wynn's yard animals.
// The Horse and Stag are the Quaternius Animated Animal Pack models (poly.pizza, CC0 1.0; assets3d/LICENSES.md), the
// same pack as the Wolf and Deer. The saddle, blanket, stirrups, reins and the Grey Charger's barding are code-built.
// The Millrace Courser (cap 35, 2026-11-29, D:/LQOnline/courser/BRIEF_millrace_courser.md): the same horse retinted a
// mouse-dun with a wet clearcoat sheen, a cob build, a long green blanket with a brass millwheel, grain sacks, a millstone
// brow charm and pale feathering, all code-built; she stands tied at the rail by the Wet Wheel (MILL_HOOK). Any mount
// throws a splash at each hoof strike in the Millrace shallows (half on Low quality).
// The Lampfall Elk (cap 45, stage 3, 2026-11-29, D:/LQOnline/stage3/BRIEF_cap45_lampfall.md section 3): the Stag at 2.7 m
// recoloured an elk (a tan body, dark brown neck, head and legs), a shaggy ruff down the throat, a deep slate blue blanket
// with brass trim, a brass lamp stitched each side and a pale wool fringe, and two small iron lanterns hung from the
// antler tips. Each lantern asks the renderer's light pool for a warm light (through the rider's light list, like a
// hero's lit gear): a LOOK ONLY, the sim never sees it (brief decision 6: not a lit lamp ring). The tack is sized from
// the Stag's own barrel, and the rider's legs open round it (the mock's rider sank into the barrel).
// The Vellum Grey (cap 50, stage 4, 2026-12-01, D:/LQOnline/stage4/BRIEF_cap50_far_margin.md section 4): the horse at 2.2 m
// recoloured a pale vellum grey with an ink-blue mane and tail, a long ink-blue caparison shaped to the measured barrel and
// ruled like a page (pale rules, a gold margin, a red capital with a gold V), a pale quill plume rising off the brow and
// swept back, a brow band with a brass brow plate, and a brass inkwell charm on a breast strap. The rider sits on the
// measured back with the legs opened round the cloth (the mock still 4's rider sank into the barrel).
// Draw calls (stage 4, lane s4mount): mergeByMaterial(root, mats) also bakes code-built pieces whose materials differ
// only in colour into one mesh (the colour moves into the vertices), and mergeBody does the same for the model's own
// skinned parts (the horse's eight, the stag's five): the same shapes, places and colours, fewer draws for every mount.
//
//   const m = await createMount(L, 'bay_horse')   m.o (feet at 0, facing +z)  m.seatY  m.update(dt, moving, speed)  m.setOpacity(k)
//   const R = createRider(L, quality)              per hero actor (actors.js; quality.low halves the wade splash):
//     R.step(a, e, tick, now, dt, moving)          the mount under (riding) or beside (summoning) the hero; null = none
//     R.riding(a)                                  true while the hero sits on it (actors.js plays the sit clip)
//     R.pose(a, now)                               after the mixer: legs round the barrel, hands on the reins, the bounce
//   const Y = createYard(L, layer)                 Y.sync(zoneId, focus, dt)  Wynn's animals stand in her yard, the
//                                                  Courser at the mill's hitching rail, an Elk at Brannoch's post
//   mountFx                                        counters (wade splash bursts) the QA checks read
// Under the Water, slice 2 (?underwater=1 only): a kind not in MOUNTS but in LAZY_MOUNTS (the Reef Seahorse) is built by its
// own module, fetched the first time one is seen (seahorse3d.js); its liftOf(e, dt) sets how high it swims.
import * as THREE from '../vendor/three/three.module.min.js';
import * as SkeletonUtils from '../vendor/three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from '../vendor/three/addons/utils/BufferGeometryUtils.js';
import { radial } from './textures.js';
import { MOUNTS, STABLE, MILL_HOOK, LAMP_HOOK } from '../data/mounts.js';
import { groundY } from './ground_plan.js';

const MODEL = { horse: { url: 'animals/Horse.glb', h: 2.05 }, stag: { url: 'animals/Stag.glb', h: 2.25 } };
const HEIGHT = { grey_charger: 2.2, millrace_courser: 2.1, lampfall_elk: 2.7, vellum_grey: 2.2 };
// The Elk's coat on the Stag's materials (Material = the body, .003 = the pale underside, legs and throat, .010 = the
// muzzle, .001 = the antlers and hooves). A warm tan body (the mock's #8c7a60 read grey under dusk and lamplight), dark
// brown points, a near black muzzle, the antlers a weathered pale bone so the lanterns read against them.
const ELK = { Material: '#9c7448', 'Material.003': '#3c2a1c', 'Material.010': '#20170f', 'Material.001': '#5a4a36' };
// The Courser's coat: a mouse-dun body, darker points, a near black mane, a mealy pale muzzle (brief decision 3: one
// step lighter than the mock's, for contrast on the mill's dark planks; the wet sheen kept)
const COURSER = { Main: '#544838', Main_Dark: '#2a241c', Main_Light: '#857660', Hair: '#1c1814', Muzzle: '#bcb092', Hooves: '#1c1a16' };
// The Vellum Grey's coat: pale as a page, warm grey points, a dark muzzle, an ink-blue mane and tail (a step brighter
// than the caparison so it reads against the pale neck: the mock's #1a2242 barely showed)
const VELLUM = { Main: '#b0a898', Main_Dark: '#7a746a', Main_Light: '#d2cbbb', Hair: '#2c3c84', Muzzle: '#6e685e', Hooves: '#26262c' };
const VELLUM_CLOTH = 0.05;     // m the caparison stands out from the barrel (the rider's legs open round it)
// the rider on the Vellum Grey: the knees just clear the caparison's sloped shoulder, the calves hang outside its drop
// (the Elk's measured pose, made for a barrel half again as wide, splayed the legs out too far on a horse)
const VELLUM_LEG = { pitch: 0.75, splay: 0.75, calf: -0.05, calfOut: 0.25 };
const HOOF = /LowerLeg\.?[LR]_end$/;     // the hoof tips (leaf bones; GLTFLoader drops the dot)
/** QA counters: wade splash bursts thrown, and how many drops the last one threw (Low quality throws half). */
export const mountFx = { bursts: 0, lastDrops: 0 };
/** The kind ridden: the sim's `mount` field (snapshot), else a mount aura (an older snapshot shape). */
export function mountKindOf(e) {
  if (!e) return null;
  if (e.mount !== undefined) return e.mount || null;
  for (const a of e.auras || []) { const id = String(a.id || ''); if (id.startsWith('mount_') && MOUNTS[id.slice(6)]) return id.slice(6); }
  return null;
}
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...o });
/** A material's look apart from its colour: two plain (untextured, not vertex coloured) standard or physical materials
 *  with the same key draw the same once the colour is in the vertices. null = never merged across materials. */
const lookKey = (mat) => {
  if (!mat || !(mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial) || mat.vertexColors) return null;
  for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap', 'lightMap', 'bumpMap', 'envMap']) if (mat[k]) return null;
  const j = mat.toJSON();
  delete j.uuid; delete j.name; delete j.color; delete j.metadata;
  return JSON.stringify(j);
};
/** Colour each vertex of `geo` (a clone) with `color` (three's linear working colour, as the material held it). */
function paint(geo, color) {
  const n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = color.r; a[i * 3 + 1] = color.g; a[i * 3 + 2] = color.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}
/** The material a colour-merged mesh draws with: the first piece's, white, reading the vertex colours. */
function tinted(src, mats) {
  const m = src.clone();
  m.color.set('#ffffff'); m.vertexColors = true; m.name = (src.name || 'merged') + '+tint';
  if (mats) mats.push(m);
  return m;
}
/** One draw per material (loadtrim lane, 2026-11-29): the code-built meshes under `root` (a group riding one bone, or
 *  the rail) that share a material are baked into one mesh in root's space. Same shapes, same places, same materials:
 *  nothing changes on screen, but the Courser's blanket, fringe, millwheels, sacks and bridle drop from about 80 draws
 *  (twice that with shadows) to about 15. Returns the merged geometries (dispose() frees them).
 *  With `mats` (the mount's material list, stage 4 lane s4mount): pieces whose materials differ only in colour (lookKey)
 *  merge too, each piece's colour baked into its vertices and drawn with one white vertex-colour material (pushed to
 *  `mats`, so setOpacity and dispose reach it). The leather and the dark leather, the burlap and the fringe: one draw. */
export function mergeByMaterial(root, mats = null) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map();
  root.traverse((m) => {
    if (m === root || !m.isMesh || m.isSkinnedMesh || Array.isArray(m.material) || !m.geometry.index) return;
    const look = mats ? lookKey(m.material) : null;
    const k = `${look != null ? look : m.material.uuid}|${m.castShadow}|${m.receiveShadow}|${m.visible}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(m);
  });
  const out = [], gone = new Set();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const mixed = list.some((m) => m.material !== list[0].material);
    const geos = list.map((m) => {
      const g = m.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
      return mixed ? paint(g, m.material.color) : g;
    });
    // every piece must carry the same attributes to merge (three's primitives do: position, normal, uv)
    const keys = Object.keys(geos[0].attributes).sort().join();
    if (geos.some((g) => Object.keys(g.attributes).sort().join() !== keys)) { for (const g of geos) g.dispose(); continue; }
    const geo = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!geo) continue;
    const src = list[0], mm = new THREE.Mesh(geo, mixed ? tinted(src.material, mats) : src.material);
    mm.castShadow = src.castShadow; mm.receiveShadow = src.receiveShadow; mm.frustumCulled = src.frustumCulled;
    root.add(mm); out.push(geo);
    for (const m of list) gone.add(m);
  }
  // a merged piece that held others (the millwheel rim holds its hub, spokes and paddles) hands any child that was not
  // merged itself to root, where it stays put (attach keeps its world place), before it leaves the tree
  for (const m of gone) for (const c of [...m.children]) if (!gone.has(c)) root.attach(c);
  for (const m of gone) { if (m.parent) m.parent.remove(m); m.geometry.dispose(); }
  return out;
}
const wsOf = (b) => b.getWorldScale(new THREE.Vector3()).x;
/** The model's own skinned parts (one per material in the file: the horse's body, mane, points, muzzle, hooves, eyes)
 *  that share a parent, a skeleton, a bind and a look apart from colour become one skinned mesh with the colours in its
 *  vertices (stage 4, lane s4mount). The Horse draws 1 body mesh, not 8; the Stag 1, not 5; the Courser 3 (its wet coat,
 *  its dry hair and hooves, the eyes). The source geometries are the loader's shared ones: left alone. Returns the new
 *  geometries (dispose() frees them). */
export function mergeBody(inner, mats) {
  const groups = new Map();
  inner.traverse((m) => {
    if (!m.isSkinnedMesh || Array.isArray(m.material) || !m.skeleton) return;
    const look = lookKey(m.material);
    if (look == null) return;
    // (SkeletonUtils.clone gives each part its own Skeleton object over the same bones: the bones are the key)
    const k = [m.parent.uuid, m.skeleton.bones.map((b) => b.uuid).join(), m.bindMatrix.elements.map((v) => v.toFixed(6)).join(), m.position.toArray().join(),
      m.quaternion.toArray().join(), m.scale.toArray().join(), m.castShadow, m.receiveShadow, m.visible, look].join('|');
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(m);
  });
  const out = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const geos = list.map((m) => paint(m.geometry.clone(), m.material.color));
    const keys = Object.keys(geos[0].attributes).sort().join();
    if (geos.some((g) => Object.keys(g.attributes).sort().join() !== keys || !!g.index !== !!geos[0].index)) { for (const g of geos) g.dispose(); continue; }
    const geo = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!geo) continue;
    const src = list[0], sm = new THREE.SkinnedMesh(geo, tinted(src.material, mats));
    sm.name = src.name; sm.position.copy(src.position); sm.quaternion.copy(src.quaternion); sm.scale.copy(src.scale);
    sm.castShadow = src.castShadow; sm.receiveShadow = src.receiveShadow; sm.frustumCulled = src.frustumCulled;
    sm.userData.body = true; sm.userData.parts = list.map((m) => m.material.name);
    sm.bind(src.skeleton, src.bindMatrix);
    src.parent.add(sm);
    for (const m of list) m.parent.remove(m);
    out.push(geo);
  }
  return out;
}

const LAZY_MOUNTS = { reef_seahorse: () => import('./seahorse3d.js').then((m) => m.createSeahorse) };
export async function createMount(L, kind = 'bay_horse') {
  if (!MOUNTS[kind] && LAZY_MOUNTS[kind]) return (await LAZY_MOUNTS[kind]())(L, kind);   // Under the Water: the seahorse
  const def = MOUNTS[kind] || MOUNTS.bay_horse;
  const look = def.look, mdl = MODEL[look.model] || MODEL.horse;
  const H = HEIGHT[kind] || mdl.h;
  const g = await L.gltf(mdl.url);
  const inner = SkeletonUtils.clone(g.scene);
  const mats = [], merged = [];       // merged: the tack geometries mergeByMaterial baked (freed by dispose)
  const recolour = kind === 'grey_charger';
  inner.traverse((m) => {
    if (!m.isMesh) return;
    m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.userData.body = true;
    m.material = m.material.clone(); mats.push(m.material);
    if (recolour && /^Main/.test(m.material.name)) m.material.color.set(/Dark/.test(m.material.name) ? '#6f6d69' : /Light/.test(m.material.name) ? '#e8e6e0' : look.coat);
    if (recolour && /Hair/.test(m.material.name)) m.material.color.set('#f2f0ea');
    if (look.elk && ELK[m.material.name]) m.material.color.set(ELK[m.material.name]);
    if (look.vellum && VELLUM[m.material.name]) m.material.color.set(VELLUM[m.material.name]);
    if (look.courser && COURSER[m.material.name]) {
      // wet to the flanks: a clearcoat sheen over the coat (the race water); hair and hooves stay nearly matte
      const wet = /^Main/.test(m.material.name);
      const pm = new THREE.MeshPhysicalMaterial({ color: COURSER[m.material.name], roughness: wet ? 0.42 : 0.7, metalness: 0.04,
        clearcoat: wet ? 0.4 : 0.1, clearcoatRoughness: 0.38 });
      pm.name = m.material.name; m.material.dispose(); m.material = pm; mats[mats.length - 1] = pm;
    }
  });
  inner.updateMatrixWorld(true);
  const box = new THREE.Box3(), bp = new THREE.Vector3();
  inner.traverse((b) => { if (b.isBone && !/Pole|IK|FF/.test(b.name)) box.expandByPoint(b.getWorldPosition(bp)); });
  const s = H / Math.max(0.01, box.max.y - box.min.y);
  inner.scale.setScalar(s);
  inner.position.y = -box.min.y * s;
  if (look.courser) { inner.scale.x = s * 1.12; inner.scale.z = s * 0.97; }   // a mill cob: a wider barrel, a touch shorter
  const o = new THREE.Group(); o.add(inner);
  inner.updateMatrixWorld(true);
  let torso = null, head = null, saddleBone = null;
  inner.traverse((b) => { if (!b.isBone) return; if (b.name === 'Torso') torso = b; if (b.name === 'Head') head = b; if (b.name === 'Torso2') saddleBone = b; });
  // the Elk's saddle sits in the dip of the back behind the withers (the Stag's Torso bone is back over the loins); the
  // live Moor Stag too since lane s3follow (q_s3elk_stag_seat): every stag-model mount is measured, so no rider sinks
  const measured = look.elk || look.model === 'stag' || look.vellum;     // the Vellum Grey: the horse's Torso2, measured
  if (!measured || !saddleBone) saddleBone = torso;
  const ws = (b) => b.getWorldScale(new THREE.Vector3()).x;
  const k = H / 2.05;
  const tp = torso ? torso.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(0, H * 0.6, 0);
  // the Elk and the Moor Stag: the barrel measured off the Stag's own body at the saddle (half width, top of the back), so
  // the tack sits on it and the rider's legs open round it
  const sp = measured && saddleBone ? saddleBone.getWorldPosition(new THREE.Vector3()) : null;
  // the Vellum Grey's caparison hangs a cloth's width out from the barrel: the rider's legs open round that
  const barrel = sp ? measureBarrel(inner, sp, look.vellum ? VELLUM_CLOTH : 0) : null;
  if (barrel && look.vellum) barrel.leg = VELLUM_LEG;
  const seatY = barrel ? barrel.top + 0.1 : tp.y + 0.26 * k;        // a little above the Torso bone (it runs inside the barrel of the body)
  let lanterns = [];
  // saddle, blanket, stirrups on the Torso bone, in metres, turned to the body's own up and forward
  if (saddleBone && barrel) {
    const tack = orientTo(saddleBone);
    if (look.vellum) vellumTack(tack, barrel, sp, k, look, inner); else elkTack(tack, barrel, sp, k, look);
    tack.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; if (!mats.includes(m.material)) mats.push(m.material); } });
    merged.push(...mergeByMaterial(tack, mats));
  } else if (torso) {
    const tack = new THREE.Group(); tack.scale.setScalar(1 / ws(torso)); torso.add(tack);
    torso.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(torso.matrixWorld).invert();
    const upL = new THREE.Vector3(0, 1, 0).transformDirection(inv).normalize();
    const fwdL = new THREE.Vector3(0, 0, 1).transformDirection(inv).normalize();
    tack.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), fwdL.clone().negate(), upL));
    const cloth = std(look.blanket, { roughness: 0.95 }), trim = std(look.trim, { metalness: 0.4, roughness: 0.5 });
    const leather = std('#5a3820', { roughness: 0.6 }), dark = std('#4a2c18', { roughness: 0.6 }), iron = std('#6a6058', { metalness: 0.7, roughness: 0.4 });
    const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); tack.add(m); return m; };
    const cob = !!look.courser, cw = cob ? 1.12 : 1;     // the cob's wider barrel
    add(new THREE.BoxGeometry(0.62 * k * cw, 0.05, (cob ? 0.86 : 0.7) * k), cloth, 0, 0.235 * k, 0.02);
    if (cob) courserTack(add, k, cloth, trim);
    for (const sx of [-1, 1]) {
      if (!cob) add(new THREE.BoxGeometry(0.04, 0.34 * k, 0.66 * k), cloth, sx * 0.31 * k, 0.08 * k, 0.02);
      if (!cob) add(new THREE.BoxGeometry(0.045, 0.04, 0.67 * k), trim, sx * 0.315 * k, -0.08 * k, 0.02);
      const so = cob ? 0.04 * k : 0;                     // the stirrups hang clear of the deeper blanket
      add(new THREE.BoxGeometry(0.012, 0.3 * k, 0.02), leather, sx * (0.34 * k + so), -0.06 * k, 0.05);           // stirrup leather
      add(new THREE.TorusGeometry(0.05, 0.012, 6, 12), iron, sx * (0.36 * k + so), -0.22 * k, 0.05);
    }
    add(new THREE.BoxGeometry(0.4 * k, 0.09, 0.46 * k), leather, 0, 0.29 * k, 0);                           // the seat
    add(new THREE.BoxGeometry(0.3 * k, 0.12, 0.08), dark, 0, 0.34 * k, 0.24 * k);                          // pommel
    add(new THREE.BoxGeometry(0.36 * k, 0.14, 0.07), dark, 0, 0.35 * k, -0.22 * k);                        // cantle
    if (look.barding) {
      const bm = std('#b8bcc4', { metalness: 0.75, roughness: 0.35 });
      for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.05, 0.36 * k, 0.5 * k), bm, sx * 0.33 * k, -0.02, 0.62 * k);
      add(new THREE.BoxGeometry(0.66 * k, 0.4 * k, 0.06), bm, 0, -0.05, 0.9 * k);
      if (head) {
        const hg = new THREE.Group(); hg.scale.setScalar(1 / ws(head)); head.add(hg);
        const plate = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.42), bm); plate.position.set(0, 0.12, 0.12); hg.add(plate);
      }
    }
    tack.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; mats.push(m.material); } });
    merged.push(...mergeByMaterial(tack, mats));
  }
  if (look.courser) merged.push(...courserExtras(inner, head, k, mats));
  if (look.elk) { const ex = elkExtras(inner, head, k, mats); merged.push(...ex.merged); lanterns = ex.lanterns; }
  if (look.vellum) merged.push(...vellumExtras(inner, head, k, mats));
  merged.push(...mergeBody(inner, mats));      // last: the measures above read the model's own parts
  const hooves = [];
  inner.traverse((b) => { if (HOOF.test(b.name)) hooves.push(b); });
  // the reins: a thin strap from the bit (the head) back to the rider's hands, re-laid every frame (world space child)
  const reinMat = std('#3a2414', { roughness: 0.7 });
  const reins = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1, 5), reinMat);
  reins.visible = false; reins.castShadow = false; o.add(reins); mats.push(reinMat);
  const mixer = new THREE.AnimationMixer(inner);
  const clip = (n) => g.animations.find((a) => a.name === 'AnimalArmature|' + n) || g.animations.find((a) => a.name === n);
  const acts = {};
  for (const n of ['Idle', 'Idle_2', 'Walk', 'Gallop', 'Eating']) { const c = clip(n); if (c) acts[n] = mixer.clipAction(c); }
  let cur = null, curName = null;
  const go = (n, fade = 0.2) => { const a = acts[n]; if (!a || cur === a) return; a.reset(); a.play(); if (cur) a.crossFadeFrom(cur, fade, false); cur = a; curName = n; };
  go('Idle');
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _m = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
  return {
    o, mats, seatY, kind, head, hooves,
    /** the light requests of the antler lanterns ([{ obj, color, k, lantern }], the gear.js shape); [] for other mounts */
    lights: lanterns,
    /** the rider's leg pose on this mount (createRider's LEG unless the barrel is wider than a horse's) */
    leg: barrel ? barrel.leg : null,
    /** how far forward of the mount's origin the rider sits (createRider moves the mount back by it) */
    seatZ: sp ? sp.z : -SEAT_FWD,
    play: go,
    get gait() { return curName; },
    /** 0..1 through the current gallop or walk cycle (the rider's bounce follows it). */
    phase() { return cur ? (cur.time / Math.max(0.01, cur.getClip().duration)) % 1 : 0; },
    update(dt, moving, speed) {
      if (moving) go(speed > 4.2 ? 'Gallop' : 'Walk'); else if (cur !== acts.Eating) go('Idle');
      if (cur === acts.Gallop) cur.timeScale = Math.max(0.7, Math.min(1.5, speed / 7));
      if (cur === acts.Walk) cur.timeScale = Math.max(0.6, Math.min(1.6, speed / 2.2));
      mixer.update(dt);
    },
    /** Lay the reins from the bit to a world point (the rider's hands), or hide them (null). */
    reins(hands) {
      if (!hands || !head) { reins.visible = false; return; }
      head.getWorldPosition(_a); _a.y -= 0.05;
      _b.copy(hands);
      o.worldToLocal(_a); o.worldToLocal(_b);
      _m.copy(_a).add(_b).multiplyScalar(0.5);
      reins.position.copy(_m);
      reins.scale.set(1, Math.max(0.05, _a.distanceTo(_b)), 1);
      reins.quaternion.setFromUnitVectors(_up, _b.sub(_a).normalize());
      reins.visible = true;
    },
    setOpacity(kk) { for (const m of mats) { m.transparent = kk < 1; m.opacity = kk; m.depthWrite = kk > 0.6; } },
    dispose() { for (const m of mats) m.dispose(); for (const g of merged) g.dispose(); },
  };
}

/** The Courser's blanket and load (on the saddle's tack group, metres): the long dull green drop with a dark leather edge,
 *  a frayed fringe and a millwheel stitched in brass each side; a tied grain sack each side behind the cantle, roped over
 *  the croup. */
function courserTack(add, k, cloth, trim) {
  const fr = std('#3c4a36', { roughness: 1 }), brass = std('#9a8656', { metalness: 0.45, roughness: 0.55 });
  const burlap = std('#8a7652', { roughness: 1 }), rope = std('#6e5a3c', { roughness: 0.9 });
  for (const sx of [-1, 1]) {
    add(new THREE.BoxGeometry(0.04, 0.5 * k, 0.84 * k), cloth, sx * 0.345 * k, 0.0, 0.02);
    add(new THREE.BoxGeometry(0.05, 0.035, 0.85 * k), trim, sx * 0.35 * k, -0.245 * k, 0.02);
    for (let i = 0; i < 11; i++) add(new THREE.BoxGeometry(0.03, (0.07 + (i % 3) * 0.025) * k, 0.035), fr, sx * 0.348 * k, -0.3 * k - (i % 3) * 0.01, -0.38 * k + i * 0.08 * k);
    // the millwheel: a rim, a hub, six spokes, eight paddles
    const wg = add(new THREE.TorusGeometry(0.11 * k, 0.012, 6, 20), brass, sx * 0.37 * k, 0.02 * k, -0.12 * k);
    wg.rotation.y = Math.PI / 2;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.025 * k, 0.025 * k, 0.012, 10), brass); hub.rotation.x = Math.PI / 2; wg.add(hub);
    for (let i = 0; i < 6; i++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.2 * k, 0.008), brass); sp.rotation.z = i * Math.PI / 6; wg.add(sp); }
    for (let i = 0; i < 8; i++) { const pd = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.025, 0.01), brass); const a = i * Math.PI / 4; pd.position.set(Math.cos(a) * 0.125 * k, Math.sin(a) * 0.125 * k, 0); pd.rotation.z = a; wg.add(pd); }
    // a grain sack, its tied neck and the tie
    add(new THREE.SphereGeometry(0.15 * k, 10, 8), burlap, sx * 0.4 * k, 0.12 * k, -0.42 * k).scale.set(0.8, 1.25, 1.0);
    add(new THREE.CylinderGeometry(0.035 * k, 0.05 * k, 0.08 * k, 8), burlap, sx * 0.38 * k, 0.32 * k, -0.42 * k);
    add(new THREE.TorusGeometry(0.04 * k, 0.01, 5, 10), rope, sx * 0.38 * k, 0.29 * k, -0.42 * k).rotation.x = Math.PI / 2;
  }
  add(new THREE.BoxGeometry(0.82 * k, 0.025, 0.05), rope, 0, 0.33 * k, -0.4 * k);   // the rope over the croup
}

/** The Courser's bridle with a millstone charm on the brow, and pale feathering round the four fetlocks. */
function courserExtras(inner, head, k, mats) {
  const orient = (bone) => {
    const gp = new THREE.Group(); gp.scale.setScalar(1 / wsOf(bone)); bone.add(gp); bone.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(bone.matrixWorld).invert();
    const up = new THREE.Vector3(0, 1, 0).transformDirection(inv).normalize(), fw = new THREE.Vector3(0, 0, 1).transformDirection(inv).normalize();
    gp.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), fw.clone().negate(), up));
    return gp;
  };
  const leather = std('#3a2614', { roughness: 0.6 }), stone = std('#8e8a80', { roughness: 0.95 }), brass = std('#9a8656', { metalness: 0.45, roughness: 0.55 });
  const groove = std('#5e5a52');
  const feather = new THREE.MeshPhysicalMaterial({ color: '#c9bfa8', roughness: 0.9, clearcoat: 0.3 });
  const all = [];
  let hg = null;
  if (head) {
    hg = orient(head);
    const B = (geo, mat, x, y, z, par = hg) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); par.add(m); all.push(m); return m; };
    // the headstall: a brow band and a noseband
    B(new THREE.TorusGeometry(0.16 * k, 0.014, 5, 16, Math.PI), leather, 0, 0.05 * k, 0.1 * k).rotation.set(-0.5, 0, 0);
    B(new THREE.TorusGeometry(0.12 * k, 0.016, 5, 16), leather, 0, -0.08 * k, 0.42 * k).rotation.set(Math.PI / 2 - 0.6, 0, 0);
    // the charm: a little millstone (a grooved disc with a brass eye) on the brow
    const cg = new THREE.Group(); cg.position.set(0, 0.1 * k, 0.28 * k); cg.rotation.x = -0.9; hg.add(cg);
    B(new THREE.CylinderGeometry(0.075 * k, 0.075 * k, 0.03, 14), stone, 0, 0, 0, cg).rotation.x = Math.PI / 2;
    B(new THREE.CylinderGeometry(0.02 * k, 0.02 * k, 0.034, 8), brass, 0, 0, 0, cg).rotation.x = Math.PI / 2;
    for (let i = 0; i < 4; i++) B(new THREE.BoxGeometry(0.006, 0.12 * k, 0.034), groove, 0, 0, 0, cg).rotation.z = i * Math.PI / 4 + 0.3;
  }
  // feathering: a draught horse's long hair round the hooves, pale with flour and wet
  const tips = [];
  inner.traverse((b) => { if (HOOF.test(b.name)) tips.push(b); });
  for (const b of tips) {
    const par = b.parent;
    const gp = new THREE.Group(); gp.position.copy(b.position).multiplyScalar(0.8); gp.scale.setScalar(1 / wsOf(par)); par.add(gp);
    const f = new THREE.Mesh(new THREE.SphereGeometry(0.11 * k, 10, 8), feather); f.scale.set(1, 1.4, 1); gp.add(f); all.push(f);
  }
  for (const m of all) { m.castShadow = true; m.receiveShadow = true; if (!mats.includes(m.material)) mats.push(m.material); }
  return hg ? mergeByMaterial(hg, mats) : [];      // the bridle and charm: one draw per look (the feathering rides four bones)
}

/** A group on `bone` in metres, its axes the body's own at build time: +y up, +z forward (the way the animal faces). */
function orientTo(bone) {
  const gp = new THREE.Group(); gp.scale.setScalar(1 / wsOf(bone)); bone.add(gp); bone.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(bone.matrixWorld).invert();
  const up = new THREE.Vector3(0, 1, 0).transformDirection(inv).normalize(), fw = new THREE.Vector3(0, 0, 1).transformDirection(inv).normalize();
  gp.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), fw.clone().negate(), up));
  gp.updateMatrixWorld(true);
  return gp;
}
/** The model's own vertices (its meshes in the bind pose, world space, metres; not the code-built tack), filtered by
 *  `keep(v, mesh)`. */
function bodyPoints(inner, keep) {
  const out = [], v = new THREE.Vector3();
  inner.updateMatrixWorld(true);
  inner.traverse((m) => {
    if (!m.isMesh || !m.userData.body || !m.geometry || !m.geometry.attributes.position) return;
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); if (keep(v, m)) out.push(v.clone()); }
  });
  return out;
}
const isHorns = (m) => /Horns/.test(m.name || '');
/** The first point a ray meets on the model's own body (its parts in the bind pose; not the code-built tack), or null. */
function rayHit(inner, from, dir) {
  inner.updateMatrixWorld(true);
  const meshes = [];
  inner.traverse((m) => { if (m.isMesh && m.userData.body && !isHorns(m)) meshes.push(m); });
  const hit = new THREE.Raycaster(from, dir.clone().normalize(), 0, 20).intersectObjects(meshes, false)[0];
  return hit ? hit.point.clone() : null;
}
let elkGlowTex = null;
/** The Elk's barrel at the saddle: its half width and the top of the back (world metres, the mount's own frame), measured
 *  off the body a hand either side of the Torso bone; and the rider's legs opened to clear it. */
function measureBarrel(inner, tp, cloth = 0) {
  const pts = bodyPoints(inner, (v, m) => !isHorns(m) && Math.abs(v.z - tp.z) < 0.16);
  let halfW = 0.3, top = tp.y + 0.3;
  if (pts.length) { halfW = Math.max(...pts.map((v) => Math.abs(v.x - tp.x))); top = Math.max(...pts.map((v) => v.y)); }
  // a horse's barrel is about 0.33 m half width at 2.05 m and the rider's LEG splay 0.35 clears it; the knees go out in
  // proportion and the calves hang out past the blanket's side drops
  // (the Elk's barrel is about half again as wide, round and high: the thighs go out more than down so the knees clear
  // its widest line, and the calves hang down outside the blanket's side drops)
  const wide = Math.max(1, (halfW + cloth) / 0.33);
  return { halfW, top, leg: { pitch: 0.8 / wide, splay: 0.75 * wide, calf: -0.05, calfOut: 0.3 * wide } };
}

/** The Elk's (and the Moor Stag's, without the fringe and lamps) tack on the Torso bone's group (metres, +y up, +z forward, origin at the bone): a deep slate blue blanket
 *  shaped to the measured barrel (a flat top, sloped shoulders, long side drops), brass trim, a brass lamp stitched on
 *  each side, a pale wool fringe, the saddle and stirrups. */
function elkTack(g, B, tp, k, look) {
  const cloth = std(look.blanket, { roughness: 0.95 }), brass = std(look.trim, { metalness: 0.55, roughness: 0.42 });
  const wool = std('#e2d6ba', { roughness: 1 }), leather = std('#4e301a', { roughness: 0.6 }), dark = std('#3a2414', { roughness: 0.6 });
  const iron = std('#5a5650', { metalness: 0.7, roughness: 0.4 });
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
  const top = B.top - tp.y, w = B.halfW, Lz = 0.62 * k, z0 = -0.02;
  const a = w * 0.55, h1 = 0.17 * k, drop = 0.42 * k, th = 0.035;
  add(new THREE.BoxGeometry(2 * a + 0.04, th, Lz), cloth, 0, top + 0.012, z0);                         // over the back
  for (const sx of [-1, 1]) {
    // the shoulder: a slab from the flat top's edge down and out to the side drop
    const x0 = sx * a, x1 = sx * (w + 0.02), y0 = top + 0.01, y1 = top - h1;
    const len = Math.hypot(x1 - x0, y1 - y0);
    const sh = add(new THREE.BoxGeometry(len + 0.03, th, Lz), cloth, (x0 + x1) / 2, (y0 + y1) / 2, z0);
    sh.rotation.z = Math.atan2(y1 - y0, x1 - x0);
    const xs = sx * (w + 0.025);
    add(new THREE.BoxGeometry(th, drop, Lz), cloth, xs, y1 - drop / 2 + 0.01, z0);                       // the side drop
    const yb = y1 - drop + 0.01;
    add(new THREE.BoxGeometry(th + 0.014, 0.04, Lz + 0.01), brass, xs, yb + 0.03, z0);                   // brass trim
    add(new THREE.BoxGeometry(th + 0.014, 0.03, 0.03), brass, xs, y1 - drop / 2, z0 + Lz / 2);           // front edge stud
    // the Moor Stag (lane s3follow) wears the same measured blanket, trim and stirrups, without the fringe and lamps
    for (let i = 0; look.elk && i < 15; i++) {                                                          // pale wool fringe
      const fz = z0 - Lz / 2 + 0.02 + i * (Lz - 0.04) / 14;
      add(new THREE.BoxGeometry(0.03, (0.08 + (i % 3) * 0.022) * k, 0.032), wool, xs, yb - 0.035 * k - (i % 3) * 0.011 * k, fz);
    }
    // the brass lamp stitched on the drop: a body, a cap, a foot, a handle ring
    const lx = sx * (w + 0.047), ly = y1 - drop * 0.42, lz = z0 - 0.04;
    if (look.elk) {
      add(new THREE.BoxGeometry(0.012, 0.12 * k, 0.085 * k), brass, lx, ly, lz);
      add(new THREE.BoxGeometry(0.014, 0.025 * k, 0.12 * k), brass, lx, ly + 0.075 * k, lz);
      add(new THREE.BoxGeometry(0.014, 0.025 * k, 0.11 * k), brass, lx, ly - 0.07 * k, lz);
      add(new THREE.TorusGeometry(0.024 * k, 0.006, 4, 10), brass, lx, ly + 0.11 * k, lz).rotation.y = Math.PI / 2;
    }
    // stirrups hang clear of the drop
    add(new THREE.BoxGeometry(0.014, 0.36, 0.024), leather, sx * (w + 0.06), top - 0.2, 0.05);
    add(new THREE.TorusGeometry(0.05, 0.012, 6, 12), iron, sx * (w + 0.065), top - 0.4, 0.05).rotation.y = Math.PI / 2;
  }
  // the saddle: rider sized, not elk sized
  add(new THREE.BoxGeometry(0.42, 0.09, 0.48), leather, 0, top + 0.06, 0);
  add(new THREE.BoxGeometry(0.32, 0.12, 0.08), dark, 0, top + 0.1, 0.25);
  add(new THREE.BoxGeometry(0.38, 0.14, 0.07), dark, 0, top + 0.11, -0.23);
}

/** The Vellum Grey's caparison, saddle and breast strap (on Torso2's group: metres, +y up, +z forward, origin at the bone).
 *  A long ink-blue cloth shaped to the measured barrel (a flat top, sloped shoulders, deep side drops), each drop ruled
 *  like a page: pale rules, a gold margin inside a gold hem, and a red capital with a gold V in the front upper corner.
 *  The breast strap rounds the chest (measured off the body) with a brass inkwell charm at its middle. Every piece is one
 *  of three looks (cloth, metal, leather), so the whole of it is three draws once merged. */
function vellumTack(g, B, tp, k, look, inner) {
  const cloth = (c) => std(c, { roughness: 0.95 }), metal = (c) => std(c, { metalness: 0.6, roughness: 0.42 }), hide = (c) => std(c, { roughness: 0.6 });
  const ink = cloth(look.blanket), rule = cloth('#d6d0c0'), red = cloth('#9a1c1c'), stopper = cloth('#141a30');
  const gold = metal(look.trim), iron = metal('#4c4c52');
  const leather = hide('#3c2a1a'), dark = hide('#241810');
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
  const top = B.top - tp.y, w = B.halfW, Lz = 1.2 * k, z0 = -0.02;
  const a = w * 0.5, h1 = 0.16 * k, drop = 0.6 * k, th = 0.03;
  add(new THREE.BoxGeometry(2 * a + 0.04, th, Lz), ink, 0, top + 0.012, z0);                                 // over the back
  const zf = z0 + Lz / 2, zb = z0 - Lz / 2;                                                                   // the front, back edges
  for (const sx of [-1, 1]) {
    const x0 = sx * a, x1 = sx * (w + VELLUM_CLOTH - 0.015), y0 = top + 0.01, y1 = top - h1;
    const len = Math.hypot(x1 - x0, y1 - y0);
    add(new THREE.BoxGeometry(len + 0.03, th, Lz), ink, (x0 + x1) / 2, (y0 + y1) / 2, z0).rotation.z = Math.atan2(y1 - y0, x1 - x0);
    const xs = sx * (w + VELLUM_CLOTH), yt = y1 + 0.01, yb = y1 - drop + 0.01;
    add(new THREE.BoxGeometry(th, drop, Lz), ink, xs, (yt + yb) / 2, z0);                                     // the side drop: the page
    add(new THREE.BoxGeometry(th + 0.014, 0.035, Lz + 0.012), gold, xs, yb + 0.012, z0);                       // the hem
    const fx = xs + sx * (th / 2 + 0.004);                                                                    // on the page's face
    const m = 0.05 * k, fw = 0.018;
    // the gold margin: a ruled frame inside the hem
    add(new THREE.BoxGeometry(0.008, fw, Lz - 2 * m), gold, fx, yt - m, z0);
    add(new THREE.BoxGeometry(0.008, fw, Lz - 2 * m), gold, fx, yb + m + 0.02, z0);
    add(new THREE.BoxGeometry(0.008, yt - yb - 2 * m - 0.02, fw), gold, fx, (yt + yb + 0.02) / 2, zf - m);
    add(new THREE.BoxGeometry(0.008, yt - yb - 2 * m - 0.02, fw), gold, fx, (yt + yb + 0.02) / 2, zb + m);
    // the red capital in the front upper corner, a gold V on it (the Vellum's own letter)
    const cs = 0.17 * k, cz = zf - m - 0.03 - cs / 2, cy = yt - m - 0.03 - cs / 2;
    add(new THREE.BoxGeometry(0.008, cs, cs), red, fx, cy, cz);
    add(new THREE.BoxGeometry(0.008, cs + 0.02, 0.008), gold, fx, cy, cz - cs / 2 - 0.01);                   // its gold rim, behind
    add(new THREE.BoxGeometry(0.008, 0.008, cs + 0.02), gold, fx, cy - cs / 2 - 0.01, cz);                   // and below
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.01, cs * 0.72, 0.022), gold, fx + sx * 0.002, cy, cz + s * cs * 0.13).rotation.x = s * 0.33;
    // the pale rules, the page's lines, stopping short of the capital
    const gap = 0.05 * k, yr0 = yt - m - 0.05, yr1 = yb + m + 0.06;
    for (let y = yr0; y > yr1; y -= gap) {
      const z1 = y > cy - cs / 2 - 0.02 ? cz - cs / 2 - 0.04 : zf - m - 0.04, z2 = zb + m + 0.04;
      if (z1 - z2 < 0.1) continue;
      add(new THREE.BoxGeometry(0.006, 0.009, z1 - z2), rule, fx, y, (z1 + z2) / 2);
    }
    // stirrups hang clear of the cloth
    add(new THREE.BoxGeometry(0.014, 0.36, 0.024), leather, sx * (w + VELLUM_CLOTH + 0.035), top - 0.2, 0.05);
    add(new THREE.TorusGeometry(0.05, 0.012, 6, 12), iron, sx * (w + VELLUM_CLOTH + 0.04), top - 0.4, 0.05).rotation.y = Math.PI / 2;
  }
  // the saddle: rider sized, dark leather
  add(new THREE.BoxGeometry(0.42, 0.09, 0.48), leather, 0, top + 0.06, 0);
  add(new THREE.BoxGeometry(0.32, 0.12, 0.08), dark, 0, top + 0.1, 0.25);
  add(new THREE.BoxGeometry(0.38, 0.14, 0.07), dark, 0, top + 0.11, -0.23);
  // the breast strap round the chest (measured off the body at strap height) and the brass inkwell at its middle
  const yc = B.top - 0.46 * k;
  const zc = rayHit(inner, new THREE.Vector3(tp.x, yc, tp.z + 4), new THREE.Vector3(0, 0, -1));           // the chest's front
  if (zc) {
    const sideAt = (zz) => { const h = rayHit(inner, new THREE.Vector3(tp.x + 4, yc, zz), new THREE.Vector3(-1, 0, 0)); return h ? h.x - tp.x : 0; };
    const R = Math.max(0.12, sideAt(zc.z - 0.18), sideAt(zc.z - 0.3));
    const y = yc - tp.y, zr = zc.z - tp.z - R;
    const strap = add(new THREE.TorusGeometry(R + 0.02, 0.018, 4, 20, Math.PI), leather, 0, y, zr);
    strap.rotation.x = Math.PI / 2; strap.scale.set(1, (zc.z - tp.z - zr + 0.025) / (R + 0.02), 1);          // an oval round the chest
    const zw = zc.z - tp.z + 0.06;
    add(new THREE.TorusGeometry(0.022, 0.006, 4, 10), gold, 0, y - 0.035, zw - 0.02);                        // the ring
    add(new THREE.CylinderGeometry(0.045 * k, 0.055 * k, 0.07 * k, 10), gold, 0, y - 0.1, zw);                // the well
    add(new THREE.CylinderGeometry(0.025 * k, 0.03 * k, 0.025 * k, 8), gold, 0, y - 0.1 + 0.045 * k, zw);     // its neck
    add(new THREE.SphereGeometry(0.024 * k, 8, 6), stopper, 0, y - 0.1 + 0.065 * k, zw);                      // the ink
  }
}

/** A feather's vane as a thin two-sided solid in the y-z plane (x = 0 is its middle): `path` [{ y, z, t }] runs up the
 *  quill from base to tip; the vane is bare at the base, widest past the middle and comes to a point, the trailing side
 *  a little wider than the leading one. Indexed, with position, normal and uv (the primitives' attributes, so it merges
 *  with them). */
function featherGeometry(path, width, th) {
  const pos = [], nor = [], uv = [], idx = [];
  const n = path.length;
  const half = (t) => (t < 0.12 ? 0.15 * t / 0.12 : Math.pow(Math.sin(Math.PI * Math.min(1, (t - 0.12) / 0.88) * 0.92 + 0.12), 0.8));
  for (const side of [1, -1]) {                                       // the face toward +x, then toward -x
    const base = pos.length / 3;
    for (let i = 0; i < n; i++) {
      const p = path[i], q = path[Math.min(n - 1, i + 1)], r = path[Math.max(0, i - 1)];
      let ty = q.y - r.y, tz = q.z - r.z; const tl = Math.hypot(ty, tz) || 1; ty /= tl; tz /= tl;
      const ny = -tz, nz = ty;                                        // across the quill, in the y-z plane (forward)
      const w = width * half(p.t);
      for (const [k, u] of [[0.8, 0], [-1.15, 1]]) {                  // the leading (front) and trailing (back) barbs
        pos.push(side * th, p.y + ny * w * k, p.z + nz * w * k); nor.push(side, 0, 0); uv.push(u, p.t);
      }
    }
    for (let i = 0; i < n - 1; i++) {
      const a = base + i * 2, b = a + 1, c = a + 2, d = a + 3;
      if (side > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** The Vellum Grey's head: the quill plume (a pale feather rising off the brow between the ears, taller than they are and
 *  swept back, in a brass socket on a brass brow plate) and a brow band. Three looks: three draws once merged. */
function vellumExtras(inner, head, k, mats) {
  if (!head) return [];
  const hg = orientTo(head);
  const hp = head.getWorldPosition(new THREE.Vector3());
  const cloth = (c) => std(c, { roughness: 0.95 }), metal = (c) => std(c, { metalness: 0.6, roughness: 0.42 });
  const vane = cloth('#eee6d2'), shaft = cloth('#9a8a6c'), brass = metal('#c8a050'), leather = std('#2a1e14', { roughness: 0.6 });
  const all = [];
  const B = (geo, mat, x, y, z, par = hg) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); par.add(m); all.push(m); return m; };
  // the brow: the top of the head between the ears, a little forward of the head bone
  const brow = bodyPoints(inner, (v) => Math.abs(v.x - hp.x) < 0.04 && v.z > hp.z - 0.02 && v.z < hp.z + 0.14 && v.y > hp.y - 0.1);
  const by = brow.length ? Math.max(...brow.map((v) => v.y)) - hp.y : 0.08, bz = 0.05;
  // the headstall: a brow band behind the ears' roots, a brass plate on the brow
  B(new THREE.TorusGeometry(0.15 * k, 0.014, 5, 16, Math.PI), leather, 0, by - 0.1 * k, bz - 0.02).rotation.set(-0.5, 0, 0);
  B(new THREE.BoxGeometry(0.09 * k, 0.012, 0.11 * k), brass, 0, by + 0.004, bz + 0.03).rotation.x = -0.25;
  // the socket and the plume: one long quill feather, rising and swept back, curling further back toward its tip
  const sock = B(new THREE.CylinderGeometry(0.022, 0.032, 0.08, 8), brass, 0, by + 0.035, bz);
  sock.rotation.x = -0.5;
  const fl = 0.8 * k, path = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14, ang = 0.5 + 1.0 * t * t;                       // radians back from straight up
    const prev = path[i - 1];
    path.push(prev ? { y: prev.y + Math.cos(ang) * fl / 14, z: prev.z - Math.sin(ang) * fl / 14, ang, t } : { y: by + 0.06, z: bz - 0.01, ang, t });
  }
  B(featherGeometry(path, 0.075 * k, 0.006), vane, 0, 0, 0);
  for (let i = 0; i < path.length - 1; i++) {                       // the quill's shaft, down the vane's middle
    const p0 = path[i], p1 = path[i + 1], l = Math.hypot(p1.y - p0.y, p1.z - p0.z);
    B(new THREE.CylinderGeometry(0.004 + 0.004 * (1 - p1.t), 0.004 + 0.004 * (1 - p0.t), l * 1.05, 5), shaft, 0, (p0.y + p1.y) / 2, (p0.z + p1.z) / 2).rotation.x = -Math.atan2(p0.z - p1.z, p1.y - p0.y);
  }
  for (const m of all) { m.castShadow = true; m.receiveShadow = true; if (!mats.includes(m.material)) mats.push(m.material); }
  return mergeByMaterial(hg, mats);
}

/** The Elk's ruff (a shaggy dark mane down the throat) and the antler lanterns: two small iron lanterns on short chains
 *  from the outermost antler tips, warm glass, a soft glow, and a light request each (renderer pool; a look only). */
function elkExtras(inner, head, k, mats) {
  const all = [], out = [];
  const ruff = std('#2a1d12', { roughness: 1, flatShading: true });
  const necks = [];
  inner.traverse((b) => { if (b.isBone && /^Neck[12]$/.test(b.name)) necks.push(b); });
  if (necks.length) {
    // the throat's front line, from under the jaw down to the chest: the foremost body point at each height
    const np = necks.map((b) => b.getWorldPosition(new THREE.Vector3()));
    const yTop = Math.max(...np.map((p) => p.y)) - 0.02, yLow = Math.min(...np.map((p) => p.y)) - 0.3 * k, z0 = Math.min(...np.map((p) => p.z)) - 0.25;
    const pts = bodyPoints(inner, (v, m) => !isHorns(m) && Math.abs(v.x) < 0.14 && v.z > z0 && v.y < yTop + 0.06 && v.y > yLow - 0.06);
    const groups = necks.map((b) => orientTo(b));
    const rr = (i) => ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
    const n = 16;
    for (let i = 0; i < n && pts.length; i++) {
      const t = i / (n - 1), y = yTop - t * (yTop - yLow);
      const row = pts.filter((v) => Math.abs(v.y - y) < 0.06);
      if (!row.length) continue;
      const zf = Math.max(...row.map((v) => v.z));
      const w = new THREE.Vector3((rr(i + 3) - 0.5) * 0.14 * k, y - 0.04 * k, zf - 0.05 * k - rr(i + 7) * 0.03 * k);
      // the tuft rides the nearer neck bone
      let gi = 0; for (let j = 1; j < np.length; j++) if (np[j].distanceTo(w) < np[gi].distanceTo(w)) gi = j;
      const m = new THREE.Mesh(new THREE.SphereGeometry((0.07 + rr(i) * 0.035) * k * (1 - t * 0.3), 6, 4), ruff);
      groups[gi].add(m); m.position.copy(groups[gi].worldToLocal(w));
      m.scale.set(1.0, 1.7, 0.9); m.rotation.set(0.4 + rr(i + 5) * 0.4, rr(i + 9) * 3, 0);
      all.push(m);
    }
    for (const m of all) { m.castShadow = true; m.receiveShadow = true; }
    for (const g of groups) out.push(...mergeByMaterial(g, mats));
  }
  const lanterns = [];
  if (head) {
    const hg = orientTo(head);
    // the outermost tine on the near side, and the point of the far antler nearest its mirror (the antlers are not quite
    // symmetric; the pair should hang level)
    const tips = [];
    const horn = bodyPoints(inner, (v, m) => isHorns(m));
    if (horn.length) {
      const hp = head.getWorldPosition(new THREE.Vector3());
      const a = horn.filter((v) => v.x < hp.x).reduce((b, v) => (b && b.x <= v.x ? b : v), null);
      if (a) {
        const want = new THREE.Vector3(2 * hp.x - a.x, a.y, a.z);
        const b = horn.filter((v) => v.x > hp.x).reduce((q, v) => (q && q.distanceToSquared(want) <= v.distanceToSquared(want) ? q : v), null);
        tips.push(a); if (b) tips.push(b);
      }
    }
    const iron = std('#26252a', { metalness: 0.7, roughness: 0.45 });
    const glass = new THREE.MeshStandardMaterial({ color: '#ffe2b0', emissive: '#ffa040', emissiveIntensity: 2.2, roughness: 0.3 });
    // one soft glow texture for every Elk (a canvas: none in the node tests)
    if (!elkGlowTex && typeof document !== 'undefined') elkGlowTex = radial('rgba(255,214,150,0.9)', 'rgba(255,160,64,0)');
    const glowMat = new THREE.SpriteMaterial({ map: elkGlowTex, color: '#ffc070', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    mats.push(iron, glass, glowMat);
    const s = 1.35;                                               // small lanterns: about 0.31 m from ring to foot
    const hung = [];
    for (const tip of tips) {
      const at = hg.worldToLocal(tip.clone());
      at.x *= 0.96; at.y -= 0.02;                                 // hung just inside the tip, from the tine
      const P = (geo, mat, y) => { const m = new THREE.Mesh(geo, mat); m.position.set(at.x, at.y + y, at.z); hg.add(m); m.castShadow = mat !== glass; m.receiveShadow = true; hung.push(m); return m; };
      P(new THREE.CylinderGeometry(0.006, 0.006, 0.07 * s, 4), iron, -0.035 * s);                         // the chain
      P(new THREE.TorusGeometry(0.014 * s, 0.004, 4, 8), iron, -0.075 * s);                              // the ring
      P(new THREE.ConeGeometry(0.055 * s, 0.05 * s, 4), iron, -0.11 * s).rotation.y = Math.PI / 4;       // the cap
      P(new THREE.BoxGeometry(0.08 * s, 0.012, 0.08 * s), iron, -0.138 * s);
      const gl = P(new THREE.BoxGeometry(0.06 * s, 0.085 * s, 0.06 * s), glass, -0.185 * s);             // the glass
      P(new THREE.BoxGeometry(0.08 * s, 0.014, 0.08 * s), iron, -0.232 * s);                             // the foot
      for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {                                      // corner bars
        const bar = P(new THREE.BoxGeometry(0.008, 0.09 * s, 0.008), iron, -0.185 * s);
        bar.position.x += cx * 0.033 * s; bar.position.z += cz * 0.033 * s;
      }
      const glow = new THREE.Sprite(glowMat); glow.scale.setScalar(0.55); glow.position.copy(gl.position); glow.renderOrder = 3; hg.add(glow);
      const mark = new THREE.Object3D(); mark.position.copy(gl.position); hg.add(mark);
      lanterns.push({ obj: mark, color: '#ffb35c', k: 1.5, lantern: true });
    }
    out.push(...mergeByMaterial(hg, mats));
  }
  for (const m of all) if (!mats.includes(m.material)) mats.push(m.material);
  if (!mats.includes(ruff)) mats.push(ruff);
  return { merged: out, lanterns };
}

/** The wade splash (brief decision 4): spray and a ring at each hoof strike while the hero rides the Millrace shallows.
 *  Any mount. Children of the mount's group (its local space). `low` (Low quality): half the drops, half the pool. */
function createSplash(o, low) {
  const tex = radial('rgba(255,255,255,0.95)', 'rgba(220,235,230,0)');
  const nDrops = low ? 60 : 120, perBurst = low ? 8 : 16;
  const ringGeo = new THREE.RingGeometry(0.22, 0.34, 24);
  const drops = [], rings = [], mats = [];
  for (let i = 0; i < nDrops; i++) {
    const m = new THREE.SpriteMaterial({ map: tex, color: '#e6efe9', transparent: true, depthWrite: false }); mats.push(m);
    const sp = new THREE.Sprite(m); sp.visible = false; o.add(sp); drops.push({ sp, life: 0, v: new THREE.Vector3() });
  }
  for (let i = 0; i < 10; i++) {
    const m = new THREE.MeshBasicMaterial({ color: '#eef5f0', transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }); mats.push(m);
    const r = new THREE.Mesh(ringGeo, m); r.rotation.x = -Math.PI / 2; r.visible = false; o.add(r); rings.push({ r, life: 0 });
  }
  let di = 0, ri = 0;
  return {
    burst(at) {
      for (let i = 0; i < perBurst; i++) {
        const d = drops[di++ % drops.length]; d.life = 0.45 + Math.random() * 0.3;
        d.sp.position.set(at.x, 0.06, at.z);
        const a = Math.random() * Math.PI * 2, sp = 0.8 + Math.random() * 1.6;
        d.v.set(Math.cos(a) * sp, 2.6 + Math.random() * 2.4, Math.sin(a) * sp - 1.0); d.sp.visible = true; d.sp.scale.setScalar(0.16 + Math.random() * 0.2);
      }
      const r = rings[ri++ % rings.length]; r.life = 0.7; r.r.position.set(at.x, 0.1, at.z); r.r.visible = true;
      mountFx.bursts++; mountFx.lastDrops = perBurst;
    },
    update(dt) {
      for (const d of drops) { if (!d.sp.visible) continue; d.life -= dt; if (d.life <= 0) { d.sp.visible = false; continue; } d.v.y -= 9.8 * dt; d.sp.position.addScaledVector(d.v, dt); d.sp.material.opacity = Math.min(1, d.life * 2.2); }
      for (const r of rings) { if (!r.r.visible) continue; r.life -= dt; if (r.life <= 0) { r.r.visible = false; continue; } r.r.scale.setScalar(1 + (0.7 - r.life) * 3.2); r.r.material.opacity = r.life * 0.85; }
    },
    dispose() {
      for (const d of drops) o.remove(d.sp);
      for (const r of rings) o.remove(r.r);
      for (const m of mats) m.dispose();
      ringGeo.dispose();
    },
  };
}
const WADE_AURA = 'realm_wading';     // src/sim/realm_mech.js WADE_AURA (the Millrace's shallows put it on the hero)
const wadingIn = (e) => String(e.zone || '').split('#')[0] === 'millrace' && (e.auras || []).some((u) => u && (u.id || u) === WADE_AURA);

// ---------------------------------------------------------------- the rider
// The animation library has no riding clip: the hero plays the chair sit, sits at the saddle's height, and the legs are
// aimed down and open round the barrel; the arms reach forward to the reins. At the gallop the rider rises and falls
// with the stride (a small bounce), and leans a little into it.
const RIDE_SIT = 0.47;      // m the sit clip's hips sit above its feet (the chair sit, scale 1)
const SEAT_FWD = 0.22;      // m the mount stands forward of the hero's feet point, so the saddle is under the hips
const LEG = { pitch: 0.8, splay: 0.35, calf: -0.05 };
const ARM = { reach: 0.62, drop: 0.55, inward: 0.18 };

export function createRider(L, quality = {}) {
  const _q = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _v = new THREE.Vector3(), _w = new THREE.Vector3();
  const _a0 = new THREE.Vector3(), _b0 = new THREE.Vector3(), _want = new THREE.Vector3(), _bw = new THREE.Quaternion(), _rq = new THREE.Quaternion();
  function aim(bone, child, wantRoot, rootQ) {
    bone.getWorldPosition(_a0); child.getWorldPosition(_b0);
    const cur = _b0.sub(_a0).normalize();
    _want.copy(wantRoot).normalize().applyQuaternion(rootQ);
    _q.setFromUnitVectors(cur, _want);
    bone.parent.getWorldQuaternion(_qp);
    bone.getWorldQuaternion(_bw);
    bone.quaternion.copy(_qp.invert().multiply(_q).multiply(_bw));
    bone.updateMatrixWorld(true);
  }
  function fade(a, m, fr, now) {
    if (!m.ring) {
      const rm = new THREE.MeshBasicMaterial({ color: '#ffe9a8', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      m.ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.25, 40), rm); m.ring.rotation.x = -Math.PI / 2; m.ring.position.y = 0.04; m.o.add(m.ring);
      const sm = new THREE.SpriteMaterial({ map: radial('rgba(255,255,255,1)', 'rgba(255,240,180,0)'), color: '#ffe6a0', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
      m.motes = [];
      for (let i = 0; i < 26; i++) { const sp = new THREE.Sprite(sm); sp.scale.setScalar(0.16 + (i % 4) * 0.05); m.o.add(sp); m.motes.push({ sp, a: i * 2.4, r: 0.5 + (i % 5) * 0.2, h: (i * 0.37) % 2.2, v: 0.6 + (i % 3) * 0.3 }); }
    }
    const on = fr != null;
    m.ring.visible = on;
    for (const t of m.motes) t.sp.visible = on;
    if (!on) return;
    m.ring.scale.setScalar(0.7 + fr * 0.6); m.ring.material.opacity = 0.9 * (1 - fr * 0.5);
    for (const t of m.motes) { const hh = (t.h + now * t.v) % 2.4; t.sp.position.set(Math.cos(t.a + now * 1.5) * t.r * 1.4, hh, Math.sin(t.a + now * 1.5) * t.r * 0.9); }
  }
  function drop(a) { if (a.mount) { unlight(a, a.mount); if (a.mount.o.parent) a.mount.o.parent.remove(a.mount.o); if (a.mount.splash) a.mount.splash.dispose(); a.mount.dispose(); } a.mount = null; a.mountOn = false; a.mountLoading = null; }
  // The Elk's antler lanterns ask for pool lights through the rider's own light list (actors.js lights() reads
  // a.body.lights), added while the mount is under the hero and taken off again; a new body (a gear change) gets them too
  function unlight(a, m) { if (m.litBody) { if (m.litBody.lights === m.litList) m.litBody.lights = m.litBase; m.litBody = null; m.litList = null; m.litBase = null; } }
  function light(a, m) {
    const b = a.body;
    if (!m.lights || !m.lights.length || !b) return;
    if (m.litBody === b && b.lights === m.litList) return;
    unlight(a, m);
    m.litBody = b; m.litBase = b.lights || []; m.litList = [...m.litBase, ...m.lights]; b.lights = m.litList;
  }
  const _hp = new THREE.Vector3();
  /** The wade splash: a burst where a hoof comes down onto its lowest point (built on the first wade, kept after). */
  function splash(m, wading, moving, dt) {
    if (!wading && !m.splash) return;
    if (!m.splash) { m.splash = createSplash(m.o, !!quality.low); m.strike = m.hooves.map(() => ({ down: true, min: null })); }
    if (wading && moving) m.hooves.forEach((b, i) => {
      const h = m.strike[i];
      const p = m.o.worldToLocal(b.getWorldPosition(_hp));
      h.min = h.min == null ? p.y : Math.min(h.min, p.y);
      const low = p.y < h.min + 0.12;            // a hoof coming down onto its lowest point is a strike
      if (low && !h.down) m.splash.burst(p);
      h.down = low;
    });
    m.splash.update(dt);
  }

  return {
    step(a, e, tick, now, dt, moving) {
      const cast = e.cast && /^mount_/.test(String(e.cast.ability)) ? e.cast : null;
      const kind = mountKindOf(e) || (cast ? String(cast.ability).slice(6) : null);
      if (!kind || e.dead || e.flight) { if (a.mount || a.mountLoading) drop(a); return; }
      if (!a.mount || a.mount.kind !== kind) {
        if (a.mountLoading !== kind) {
          a.mountLoading = kind;
          createMount(L, kind).then((m) => { if (a.mountLoading !== kind || !a.root) { m.dispose(); return; } if (a.mount) drop(a); a.mountLoading = kind; a.mount = m; a.root.add(m.o); })
            .catch((err) => console.warn('Lexicon Realms 3D: could not build the mount', kind, err));
        }
        if (!a.mount || a.mount.kind !== kind) { a.mountOn = false; return; }
      }
      const m = a.mount;
      a.mountOn = !cast;
      if (cast) {
        // the summon: the animal fades in beside the hero, side on, in a ring of motes
        const fr = Math.max(0, Math.min(1, (tick - cast.startTick) / Math.max(1, cast.endTick - cast.startTick)));
        m.o.position.set(-1.7, m.liftOf ? m.liftOf(e, dt) : 0, 0.2); m.o.rotation.y = -Math.PI / 2; m.setOpacity(Math.max(0.05, Math.min(1, fr * 1.15)));
        fade(a, m, fr, now); m.reins(null);
        m.update(dt, false, 0);
        return;
      }
      fade(a, m, null, now);
      light(a, m);
      m.o.position.set(0, m.liftOf ? m.liftOf(e, dt) : 0, -m.seatZ); m.o.rotation.y = 0; m.setOpacity(1);
      m.update(dt, moving, a.speed || 0);
      splash(m, wadingIn(e), moving, dt);
    },
    riding(a) { return !!(a.mount && a.mountOn); },
    /** After the hero's mixer: seat height, the bounce, legs round the barrel, hands on the reins. Returns the body's y. */
    pose(a, now) {
      const b = a.body, m = a.mount;
      if (!b || b.type !== 'hero' || !m || !a.mountOn) return null;
      const sc = b.spec.scale || 1;
      const ch = b.ch, B = ch.bones;
      const gallop = m.gait === 'Gallop', walk = m.gait === 'Walk';
      const ph = m.phase() * Math.PI * 2;
      const bounce = gallop ? Math.abs(Math.sin(ph * 2)) * 0.07 : walk ? Math.abs(Math.sin(ph * 2)) * 0.025 : 0;
      const y = m.seatY - RIDE_SIT * sc + bounce;
      ch.o.position.y = y;
      ch.o.rotation.x = gallop ? 0.12 : walk ? 0.05 : 0;        // lean into the stride
      ch.o.updateMatrixWorld(true);
      a.root.getWorldQuaternion(_rq);
      const G = m.leg || LEG;      // a wider barrel (the Elk) opens the knees and calves round it
      for (const side of ['l', 'r']) {
        const th = B['thigh_' + side], ca = B['calf_' + side], ft = B['foot_' + side];
        if (!th || !ca || !ft) continue;
        const sx = Math.sign(a.root.worldToLocal(th.getWorldPosition(_v)).x) || (side === 'l' ? 1 : -1);
        aim(th, ca, _w.set(sx * G.splay, -G.pitch, 0.75), _rq);
        aim(ca, ft, _w.set(sx * (G.calfOut ?? 0.18), -1, G.calf), _rq);
      }
      // hands on the reins: upper arms down and forward, forearms forward and in, the hands meet over the withers
      let hands = null;
      for (const side of ['l', 'r']) {
        const ua = B['upperarm_' + side], la = B['lowerarm_' + side], hd = B['hand_' + side];
        if (!ua || !la || !hd) continue;
        const sx = Math.sign(a.root.worldToLocal(ua.getWorldPosition(_v)).x) || (side === 'l' ? 1 : -1);
        aim(ua, la, _w.set(sx * 0.12, -ARM.drop, ARM.reach * 0.6), _rq);
        aim(la, hd, _w.set(-sx * ARM.inward, -0.35, ARM.reach), _rq);
        const hp = hd.getWorldPosition(new THREE.Vector3());
        hands = hands ? hands.add(hp).multiplyScalar(0.5) : hp;
      }
      m.reins(hands);
      return y;
    },
    clear(a) { drop(a); },
  };
}

// ---------------------------------------------------------------- Wynn's yard and the mill's rail
export function createYard(L, layer) {
  const ys = [oneYard(L, layer, STABLE, null), oneYard(L, layer, MILL_HOOK, hitchingRail), oneYard(L, layer, LAMP_HOOK, null)];   // LAMP_HOOK: Brannoch's tied Elk (lampfall3d.js draws his post)
  return { sync(zoneId, focus, dt) { for (const y of ys) y.sync(zoneId, focus, dt); }, list: () => ys.flatMap((y) => y.list()) };
}
function oneYard(L, layer, Y, extra) {
  const standing = [];
  let built = false, building = false, prop = null;
  return {
    sync(zoneId, focus, dt) {
      const here = zoneId === Y.zone && focus && Y.animals.some((s) => Math.hypot(s.x - focus.x, s.y - focus.z) < 70);
      if (here && !built && !building) {
        building = true;
        if (extra) { prop = extra(Y); layer.add(prop); }
        Promise.all(Y.animals.map((s) => createMount(L, s.kind).then((m) => { m.o.position.set(s.x, groundY(s.x, s.y), s.y); m.o.rotation.y = s.yaw; m.play(s.anim); layer.add(m.o); standing.push(m); })))
          .then(() => { built = true; building = false; }).catch((err) => { building = false; built = true; console.warn('Lexicon Realms 3D: the stable yard', err); });
      }
      if (prop) prop.visible = !!here;
      for (const m of standing) { m.o.visible = !!here; if (here) m.update(dt, false, 0); }
    },
    list: () => standing,
  };
}
/** The hitching rail by the Wet Wheel (MILL_HOOK.rail, tiles): two posts, a worn top rail and a low one, an iron ring
 *  and a lead rope hanging from it. Code-built, like the mill's own props (mill3d.js). */
function hitchingRail(Y) {
  const R = Y.rail, g = new THREE.Group();
  g.position.set(0, groundY((R.x0 + R.x1) / 2, R.y), 0);
  const wood = std('#6a5034', { roughness: 0.9 }), dark = std('#4a3824', { roughness: 0.85 }), iron = std('#5a5650', { metalness: 0.6, roughness: 0.5 }), rope = std('#8a7452', { roughness: 0.95 });
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
  const len = R.x1 - R.x0, mx = (R.x0 + R.x1) / 2;
  for (const x of [R.x0, R.x1]) { add(new THREE.BoxGeometry(0.16, 1.1, 0.16), dark, x, 0.55, R.y); add(new THREE.BoxGeometry(0.2, 0.06, 0.2), dark, x, 1.12, R.y); }
  add(new THREE.BoxGeometry(len + 0.3, 0.12, 0.12), wood, mx, 0.98, R.y);
  add(new THREE.BoxGeometry(len - 0.2, 0.08, 0.08), wood, mx, 0.45, R.y);
  add(new THREE.TorusGeometry(0.07, 0.015, 6, 14), iron, mx + 0.15, 0.86, R.y + 0.07);
  add(new THREE.CylinderGeometry(0.018, 0.018, 0.55, 5), rope, mx + 0.15, 0.58, R.y + 0.1).rotation.x = 0.25;
  mergeByMaterial(g);
  return g;
}
