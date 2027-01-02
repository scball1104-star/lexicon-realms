// Actors: one 3D body per snapshot entity in the shown zone. Heroes are assembled from class, look and equipped items
// (rebuilt when the gear changes), townsfolk use the same assembler with outfits, foes are CC0 or code-built bodies,
// and objects (quest nodes, traps, ground zones) get small code-built looks. Animations follow the snapshot: idle,
// walk or run, attack, cast, hit, death, sit.
//
//   const A = createActors(scene, L, { items, quality, compile })   compile(obj) -> Promise: shaders ready before it shows
//   A.sync(prevSnap, snap, alpha, zoneId, now, dt, fx, focus, reach, inView)   create / update / remove bodies, play
//     animations; inView(pos, h) -> bool hides and freezes bodies outside the view (no draw calls, no skinning)
//   Bodies are built a few per frame (nearest first, the hero always at once), so entering a busy zone does not stall.
//   A.at(id, 'feet'|'chest'|'hand'|'head') -> Vector3 | null      A.list() -> [actor]
import * as THREE from '../vendor/three/three.module.min.js';
import { assemble } from './hero.js';
import { heroSpec, npcSpec, dress, seatStow, seatStowWanted, lightPos } from './gear.js';
import { finishApp, mirrorProp } from './custom_kit.js';   // wave 6: the customization kit (a hero's own `app`) and the mirror
import { createCreature } from './creatures.js';
import { radial } from './textures.js';
import { gatherLook, animateGather, gatherPick, workClip } from './gather3d.js';
import { createRider, createYard } from './mount3d.js';
import { gaitFor, reportFeet, GAITS } from '../core/footfall.js';   // partyfix: the step sounds follow the drawn feet
import { createLean, leanStep, leanPose } from './anim_lean.js';   // animpolish: a lean into turns, starts and stops
import { createAnimKit } from './anim_kit.js';   // heroes' combat moments over the clips (approved 2026-11-23)
import { gfxHD } from './gfx_flag.js';   // heroart: the HD bodies' look (heroart/index.js) loads only behind the HD flag
// animforge (2026-11-28): our own clips (tools/animforge) over the library: bow, shield, daggers, casts, hits, emotes
import { createClipLayer, LR_COMBAT_IDLE, LR_SIT, LR_RIDE, attackClipFor, castClipFor, releaseClipFor, hitClipFor } from './anim_clips.js';
import { groundY } from './ground_plan.js';   // wave 5 ground kit: the visible ground height
import { wordDoorLook, letterStoneLook } from './worddoor3d.js';   // wave 8 glyphdoor: word doors
import { riddleStoneLook } from './riddle3d.js';   // wave 9 riddles
import { createEmoteKit } from './emote_kit.js';   // wave 7 anim: jump, emotes, NPC work loops (approved 2026-11-24)
import { rideFloor, boarded } from './realm3d.js';   // the ore cart and the ferry
import { bodyWalk } from './lod_kit.js';   // perf60: hidden bodies stay out of the matrix walk
import { tollingHammersLook, wearsLegend } from './legend_kit.js';   // the skill legendaries (2026-11-27): Tolling Hammers

import { isSummon3d, summonBody, inkOver, groundSummon } from './summons3d.js';   // the heroes' summons (playtest 12/22)
import { targetOffsets, easeOffset, moveOpen, ellipseRad, openGround, walkLevel, WALK_PX, ZERO } from '../render/body_space.js';   // meleeoverlap: bodies apart where drawn
let spKit = null;   // species slice 1: species_kit.js, loaded on the first body with a people (spec.species: ?species=1 only)
const speciesKit = () => spKit || (spKit = import('./species_kit.js').catch((err) => { spKit = null; throw err; }));

const PX = 16;
const CORPSE_SECS = 4, CORPSE_FADE = 1.5;
const GLINT = { geo: null, mat: null, heavy: null };
// mistcue (2026-12-24): a boss waiting in the mist for its packs (src/sim/dungeons.js waits; snapshot `mist`) stands in
// a slow ring of pale mist over a mist pool, his body half seen through it. Gone the moment the snapshot drops `mist`.
// Shared parts (one sprite material, one floor material and disc for every misted foe); a few sprites per foe.
const MIST = { puff: null, floor: null, disc: null }, MIST_PUFFS = 7, MIST_BODY_OP = 0.62;
/** The mist on (or off) foe actor a, moved with the clock. Returns the group (or null when never made). */
function mistShroud(a, on, now) {
  if (!a.mistFx) {
    if (!on) return null;
    if (!MIST.puff) {
      const tex = radial('rgba(255,255,255,0.9)', 'rgba(255,255,255,0.3)');
      MIST.puff = new THREE.SpriteMaterial({ map: tex, color: '#dbe6f3', transparent: true, opacity: 0.45, depthWrite: false });
      MIST.floor = new THREE.MeshBasicMaterial({ map: tex, color: '#c6d6ea', transparent: true, opacity: 0.55, depthWrite: false });
      MIST.disc = new THREE.CircleGeometry(1, 32);
    }
    const g = new THREE.Group(), h = Math.max(0.8, a.height || 1.2);
    const floor = new THREE.Mesh(MIST.disc, MIST.floor);
    floor.rotation.x = -Math.PI / 2; floor.position.y = 0.05; floor.scale.setScalar(h * 1.25); floor.renderOrder = 2; g.add(floor);
    const puffs = [];
    for (let i = 0; i < MIST_PUFFS; i++) { const sp = new THREE.Sprite(MIST.puff); sp.renderOrder = 3; g.add(sp); puffs.push(sp); }
    g.userData = { puffs, h };
    a.root.add(g); a.mistFx = g;
  }
  const g = a.mistFx;
  g.visible = !!on;
  if (!on) return g;
  const { puffs, h } = g.userData;
  puffs.forEach((sp, i) => {
    const t = now * 0.35 + (i * Math.PI * 2) / MIST_PUFFS, r = h * (0.55 + 0.15 * Math.sin(now * 0.7 + i));
    sp.position.set(Math.cos(t) * r, h * (0.2 + 0.55 * ((i * 0.37) % 1)) + 0.08 * Math.sin(now + i), Math.sin(t) * r);
    sp.scale.setScalar(h * (0.95 + 0.25 * Math.sin(now * 0.9 + i * 1.3)));
  });
  return g;
}   // the shared wind-up glint mesh parts (one geometry and material for every foe; heavy: feel2's warning orange)
const SHADOW_R = 9;          // m from the camera focus inside which bodies cast shadows
// speed lane: eyes and the few-triangle trims inside a body add a shadow draw each and no shadow anyone can see
const tinyCaster = (m) => {
  if (m.userData.tinyCast == null) { const g = m.geometry, n = g ? (g.index ? g.index.count : g.attributes.position ? g.attributes.position.count : 0) / 3 : 0; m.userData.tinyCast = n < 40 || /eye/i.test((m.material && m.material.name) || ''); }
  return m.userData.tinyCast;
};
const DIR_YAW = { down: 0, up: Math.PI, left: -Math.PI / 2, right: Math.PI / 2 };
const CLASS_IDLE = { warden: 'Sword_Idle', mender: 'Idle_Torch_Loop', scribe: 'Idle_Loop', wayfinder: 'Idle_Loop', inkblade: 'Idle_Loop' };
const CLASS_COMBAT = { warden: 'Sword_Idle', mender: 'Idle_Torch_Loop', scribe: 'Spell_Simple_Idle_Loop', wayfinder: 'Pistol_Aim_Neutral', inkblade: 'Crouch_Idle_Loop' };
const angLerp = (a, b, k) => { let d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; return a + d * k; };

/** Crossfading clip player for an assembled body. */
function makeAnimator(ch) {
  const acts = new Map();
  let cur = null, curName = null, oneUntil = -1, oneName = null;
  const act = (n) => {
    if (!acts.has(n)) { const c = ch.clip(n); acts.set(n, c ? ch.mixer.clipAction(c) : null); }
    return acts.get(n);
  };
  function play(n, { once = false, fade = 0.18, ts = 1, now = 0, clamp = false } = {}) {
    const a = act(n);
    if (!a) return false;
    if (curName === n && !once) { a.timeScale = ts; return true; }
    // animpolish: a run or walk eases out over a quarter second (the stop settles instead of snapping to the idle)
    if (!once && curName && GAITS[curName] && !GAITS[n]) fade = Math.max(fade, 0.26);
    a.reset();
    a.setLoop(once || clamp ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    a.clampWhenFinished = once || clamp;
    a.timeScale = ts;
    a.play();
    if (cur && cur !== a) a.crossFadeFrom(cur, fade, false);
    cur = a; curName = n;
    if (once) { oneUntil = now + a.getClip().duration / ts - fade; oneName = n; } else { oneUntil = -1; oneName = null; }
    return true;
  }
  return {
    play,
    busy(now) { return oneName && now < oneUntil; },
    get name() { return curName; },
    get time() { return cur ? cur.time : 0; },
    get weight() { return cur ? cur.getEffectiveWeight() : 0; },
    get one() { return oneName; },
    endOne() { oneUntil = -1; oneName = null; },
  };
}

// ---------- small looks for objects and placeholders ----------
const placeholderMat = new THREE.MeshStandardMaterial({ color: '#3a3448', roughness: 0.9, transparent: true, opacity: 0.6 });
function placeholder(h = 1.7) {
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, h - 0.5, 4, 8), placeholderMat); m.position.y = h / 2; g.add(m);
  return g;
}
function chicken() {
  const o = new THREE.Group();
  const w = new THREE.MeshStandardMaterial({ color: '#f2ede0', roughness: 0.9 }), r = new THREE.MeshStandardMaterial({ color: '#d0402a' }), y = new THREE.MeshStandardMaterial({ color: '#e0a030' });
  const b = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), w); b.scale.set(0.9, 0.85, 1.2); b.position.y = 0.3; o.add(b);
  const h = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), w); h.position.set(0, 0.5, 0.17); o.add(h);
  const c = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.07, 0.08), r); c.position.set(0, 0.6, 0.17); o.add(c);
  const k = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.08, 4), y); k.rotation.x = Math.PI / 2; k.position.set(0, 0.49, 0.29); o.add(k);
  o.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  return o;
}
const NODE_GLOW = new THREE.SpriteMaterial({ map: radial('rgba(255,240,190,1)', 'rgba(255,200,90,0.3)'), color: '#ffd27a', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
/** The Lantern Chest (storage, src/sim/storage.js): Lexicon Quest's banded chest built in code (wood, iron bands, a gold
 *  latch, a rounded lid) with a small lantern on the lid: a warm glow sprite and a lantern light (userData.lights). */
const CHEST_GLOW = new THREE.SpriteMaterial({ map: radial('rgba(255,236,180,1)', 'rgba(255,170,70,0.25)'), color: '#ffc46b', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
function lanternChest() {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: '#7a4a26', roughness: 0.85 });
  const iron = new THREE.MeshStandardMaterial({ color: '#3c3a44', roughness: 0.5, metalness: 0.6 });
  const gold = new THREE.MeshStandardMaterial({ color: '#e0b040', roughness: 0.35, metalness: 0.7 });
  const W = 0.78, D = 0.5, H = 0.42;
  const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), wood); body.position.y = H / 2; g.add(body);
  // the rounded lid: a cylinder along the chest's width, its lower half hidden inside the body
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(D / 2, D / 2, W, 16), wood);
  lid.rotation.z = Math.PI / 2; lid.position.y = H; g.add(lid);
  for (const x of [-W / 2 + 0.1, W / 2 - 0.1]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.07, H + 0.02, D + 0.02), iron); band.position.set(x, H / 2, 0); g.add(band);
    const arc = new THREE.Mesh(new THREE.CylinderGeometry(D / 2 + 0.012, D / 2 + 0.012, 0.07, 16), iron);
    arc.rotation.z = Math.PI / 2; arc.position.set(x, H, 0); g.add(arc);
  }
  const latch = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.04), gold); latch.position.set(0, H - 0.02, D / 2 + 0.02); g.add(latch);
  // the lantern on the lid: a little iron cage round a warm glass
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.16, 6), iron); post.position.set(W / 2 - 0.16, H + D / 2 + 0.06, 0); g.add(post);
  const glass = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.13, 0.1), new THREE.MeshStandardMaterial({ color: '#ffd27a', emissive: '#ffb347', emissiveIntensity: 2.2, roughness: 0.3 }));
  glass.position.set(W / 2 - 0.16, H + D / 2 + 0.2, 0); glass.castShadow = false; g.add(glass);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.07, 4), iron); cap.position.set(W / 2 - 0.16, H + D / 2 + 0.3, 0); cap.rotation.y = Math.PI / 4; g.add(cap);
  const s = new THREE.Sprite(CHEST_GLOW); s.scale.setScalar(0.85); s.position.copy(glass.position); g.add(s);
  g.traverse((m) => { if (m.isMesh && m !== glass) m.castShadow = true; });
  g.userData.glow = s; g.userData.h = 1.0; g.userData.chest = true;
  g.userData.lights = [{ obj: glass, color: '#ffc46b', k: 2.2, lantern: true }];
  return g;
}
/** Under the Water (?underwater=1): a dive spot, a soft ring of bubbles on the water; the sync loop bobs them. */
function diveRing() {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: '#e8fbff', transparent: true, opacity: 0.55, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.68, 28), mat); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06; g.add(ring);
  const bub = new THREE.SphereGeometry(0.07, 8, 6), bubs = [];
  for (let i = 0; i < 9; i++) { const b = new THREE.Mesh(bub, mat); const a = (i / 9) * Math.PI * 2, r = 0.25 + (i % 3) * 0.16; b.position.set(Math.cos(a) * r, 0.08, Math.sin(a) * r); g.add(b); bubs.push(b); }
  g.userData.h = 0.4; g.userData.ground = true; g.userData.diveBubbles = bubs; g.userData.diveRing = ring;
  return g;
}
/** Under the Water, slice 2: a kelp node you can cut, a bright clump of ribbons with gold tips that sway (a stub once cut). */
function kelpClump() {
  const g = new THREE.Group();
  const leaf = new THREE.MeshStandardMaterial({ color: '#6aa83a', emissive: '#1e3a10', roughness: 0.6, side: THREE.DoubleSide });
  const tip = new THREE.MeshStandardMaterial({ color: '#d8c050', emissive: '#4a3a08', roughness: 0.5 });
  const fronds = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2, r = 0.14 + (i % 2) * 0.14, h = 1.7 + (i % 3) * 0.45;   // taller than the scenery stalks' reach, so it reads as the one to cut
    const f = new THREE.Group(); f.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); f.rotation.y = a;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.26, h, 0.025), leaf); blade.position.y = h / 2; f.add(blade);
    const t = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 5), tip); t.position.y = h; f.add(t);
    g.add(f); fronds.push(f);
  }
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.68, 24), new THREE.MeshBasicMaterial({ color: '#d8f088', transparent: true, opacity: 0.45, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05; g.add(ring);
  g.traverse((m) => { if (m.isMesh && m !== ring) m.castShadow = true; });
  g.userData.h = 2.0; g.userData.kelpFronds = fronds; g.userData.kelpRing = ring;
  return g;
}
function objectLook(e, low = false) {
  const g = new THREE.Group();
  const sp = String(e.sprite || '');
  if (e.chest) return lanternChest();
  if (e.spiral) return tollingHammersLook(e.spiral, { low });   // Tolling Hammers: the hammers themselves (legend_kit.js)
  if (e.wdoor) return wordDoorLook(e);                  // word doors: the slab (worddoor3d.js)
  if (e.wstone) return letterStoneLook(e);              // and a found letter
  if (e.rstone) return riddleStoneLook(e);              // wave 9 riddles: a riddle stone (riddle3d.js)
  if (e.mirror) return mirrorProp();                     // the free mirror (wave 6 customization kit)
  if (e.dive) return diveRing();                         // Under the Water: a soft ring of bubbles on deep water (swimmers only)
  if (e.kelp) return kelpClump();                        // Under the Water, slice 2: kelp to cut
  if (/chicken/.test(sp)) { g.add(chicken()); g.userData.h = 0.7; g.userData.chicken = true; return g; }
  if (e.node && e.node.gather) return gatherLook(e);      // professions: an ore seam or a herb (gather3d.js)
  if (e.node) {
    if (/^vw_bell_/.test(e.template || '')) { /* Valewyn's drowned bells: realm3d.js draws the bell in its frame, the node is its glow */ }
    else if (/^mr_ledger/.test(sp)) { /* the Millrace's washed ledgers: mill3d.js draws the ledger, the node is its glow */ }
    else if (/^lf_lamp$/.test(sp)) { /* Lampfall (cap 45): a dark lamp cairn you can relight; lampfall3d.js draws the cairn, the node is its glint */ }
    else if (/^fm_mark$/.test(sp)) { /* the Far Margin (cap 50): a survey mark you can ink; margin3d.js draws the pillar, the node is its glint */ }
    else if (/^lf_scraped_lamp/.test(sp)) {
      // Scraper's Cut (cap 45): a road lamp lying in the heather, its glass scraped clean
      const iron = new THREE.MeshStandardMaterial({ color: '#2a2a2e', roughness: 0.5, metalness: 0.7 });
      const glass = new THREE.MeshStandardMaterial({ color: '#c8d0d8', roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.55 });
      const l = new THREE.Group(); l.rotation.z = Math.PI / 2.4; l.position.y = 0.18; g.add(l);
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.42, 0.3), glass); l.add(b);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.22, 4), iron); cap.position.y = 0.31; cap.rotation.y = Math.PI / 4; l.add(cap);
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const r = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.46, 0.035), iron); r.position.set(sx * 0.16, 0, sz * 0.16); r.castShadow = true; l.add(r); }
    }
    else if (/^lf_tally/.test(sp)) {
      // the scrapers' tally (cap 45): a soot-black ledger open on the table's edge
      const book = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.32), new THREE.MeshStandardMaterial({ color: '#1e1a16', roughness: 0.8 })); book.position.y = 0.9; book.castShadow = true; g.add(book);
      const page = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.02, 0.28), new THREE.MeshStandardMaterial({ color: '#c8bca0', roughness: 0.9 })); page.position.y = 0.95; g.add(page);
    }
    else if (/^kt_name_tag/.test(sp)) {
      // Keepers' Terrace (cap 40): a lead name-tag on a wire stake in an overgrown bed
      const lead = new THREE.MeshStandardMaterial({ color: '#8a8e94', roughness: 0.5, metalness: 0.6, emissive: '#3a4a5a', emissiveIntensity: 0.4 });
      const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.6, 5), lead); stake.position.y = 0.3; g.add(stake);
      const tag = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.02), lead); tag.position.set(0, 0.55, 0); tag.rotation.y = 0.4; tag.castShadow = true; g.add(tag);
    }
    else if (/^kt_slate/.test(sp)) {
      // the Crossing Yard (cap 40): a Keeper's slate leaning on the table's foot
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.32, 0.04), new THREE.MeshStandardMaterial({ color: '#4a4e56', roughness: 0.6, emissive: '#2a3040', emissiveIntensity: 0.3 }));
      s.position.set(0, 0.17, 0); s.rotation.x = -0.35; s.castShadow = true; g.add(s);
    }
    else if (/^dsc_stair/.test(sp)) {
      // BACKLOG 219, the Long Descent: the stair down, a dark round hole with rough stone steps going into it
      const pit = new THREE.Mesh(new THREE.CircleGeometry(0.95, 24), new THREE.MeshBasicMaterial({ color: '#07050a' }));
      pit.rotation.x = -Math.PI / 2; pit.position.y = 0.02; g.add(pit);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.1, 6, 24), new THREE.MeshStandardMaterial({ color: '#5a5048', roughness: 1 }));
      rim.rotation.x = -Math.PI / 2; rim.position.y = 0.05; rim.castShadow = true; g.add(rim);
      const stone = new THREE.MeshStandardMaterial({ color: '#6e6458', roughness: 0.95 });
      for (let i = 0; i < 3; i++) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.9 - i * 0.12, 0.08, 0.26), stone); st.position.set(0, 0.03 - i * 0.02, 0.5 - i * 0.3); g.add(st); }
      if (e.dsc && e.dsc.shut) { const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.08, 20), new THREE.MeshStandardMaterial({ color: '#3c3630', roughness: 1 })); lid.position.y = 0.06; g.add(lid); }
    }
    else if (/hay/.test(sp)) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.7, 10), new THREE.MeshStandardMaterial({ color: '#7a5aa8', roughness: 1 })); b.rotation.z = Math.PI / 2; b.position.y = 0.4; b.castShadow = true; g.add(b); }
    else if (/^chest_/.test(sp)) {
      // a secret cache (landscape pass, zone `secrets`): a small chest, dark wood with gold bands
      const wood = new THREE.MeshStandardMaterial({ color: '#5e3a1e', roughness: 0.85 }), gold = new THREE.MeshStandardMaterial({ color: '#e0b040', roughness: 0.35, metalness: 0.7 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.36, 0.44), wood); body.position.y = 0.18; g.add(body);
      const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.66, 12, 1, false, 0, Math.PI), wood); lid.rotation.set(0, Math.PI / 2, Math.PI / 2); lid.position.y = 0.36; g.add(lid);
      for (const x of [-0.24, 0.24]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.38, 0.46), gold); b.position.set(x, 0.19, 0); g.add(b); }
      g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
      // the lid hinges at the back edge: opened = tipped back (the update loop sets it from e.opened)
      const hinge = new THREE.Group(); hinge.position.set(0, 0.36, -0.22); g.add(hinge);
      g.remove(lid); lid.position.set(0, 0, 0.22); hinge.add(lid);
      g.userData.secretLid = hinge;
    }
    else { const c = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.5, 0.5), new THREE.MeshStandardMaterial({ color: '#8a6a40', roughness: 0.9 })); c.position.y = 0.25; c.castShadow = true; g.add(c); }
    const s = new THREE.Sprite(NODE_GLOW); s.scale.setScalar(0.9); s.position.y = 0.9; g.add(s); g.userData.glow = s;
    if (/^lf_lamp$/.test(sp)) s.position.y = 1.4;   // cap 45: a dark lamp's glint, at the cell beside its cairn (the use spot)
    if (/^fm_mark$/.test(sp)) s.position.y = 1.2;   // cap 50: a survey mark's glint, at the use spot south of its pillar
    g.userData.h = 1.0; return g;
  }
  // traps, ground zones, ink doubles: a glowing disc of the sim radius (or a small trap)
  const r = Math.max(0.35, (e.radius || 8) / PX);
  const colr = /letters|ink/.test(sp) ? '#a77bff' : /semicolon/.test(sp) ? '#8fc8ff' : /peal/.test(sp) ? '#fff1a8' : /bramble|briar|snare/.test(sp) ? '#8fd060' : '#c0b8d0';
  const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 28), new THREE.MeshBasicMaterial({ map: radial('rgba(255,255,255,0.9)', 'rgba(255,255,255,0.35)'), color: colr, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
  disc.rotation.x = -Math.PI / 2; disc.position.y = 0.05; g.add(disc);
  g.userData.h = 0.4; g.userData.ground = true;
  const gs = groundSummon(e); if (gs) { g.add(gs); g.userData.summonTick = gs.userData.summonTick; }   // a bell, a well
  return g;
}

/** questfix: Valewyn's stranded villagers are quest nodes drawn as townsfolk (six different ones, npcSpec's stable pick)
 *  who wave for help; they were wooden crates. Drawing only: the snapshot entity stays a node, so using one is unchanged. */
export const strandedLook = (e) => (e.kind === 'object' && /^vw_stranded_/.test(e.template || '') ? { ...e, kind: 'npc', stranded: true }
  // wardencall: the Warden's Ashsworn (Iron Muster) are summons drawn as armed townsfolk in Warden colours (gear.js NPC_LOOKS)
  : e.kind === 'object' && e.template === 'warden_ashsworn' ? { ...e, kind: 'npc', summoned: true }
  // the ink doubles (Mirrorshade, Afterimage, Mirage, Inkdouble): their owner's own body, in ink (summons3d.js inkOver)
  : e.kind === 'object' && e.sprite === 'ink_double' ? { ...e, kind: 'npc', summoned: true, double: true } : e);

export function createActors(scene, L, { items = null, quality = {}, compile = null } = {}) {
  const layer = new THREE.Group(); layer.name = 'actors'; scene.add(layer);
  const fxLayer = new THREE.Group(); fxLayer.name = 'actor_fx'; scene.add(fxLayer);   // capes, ember trails (world space)
  const actors = new Map();
  const corpses = new Map();   // mob id -> death time (fx clock)
  let phys3d = null;           // phys lane (?phys=1): render-only physics (src/render3d/phys/phys3d.js), set by renderer3d.js
  const tmp = new THREE.Vector3();
  const rider = createRider(L, quality), yard = createYard(L, layer);   // mounts (mount3d.js): the animal under a hero, Wynn's yard
  const emotes = createEmoteKit(THREE, L, quality, { off: typeof location !== 'undefined' && new URLSearchParams(location.search).get('anim') === '0' });   // ?anim=0: today's look
  // heroart (BACKLOG 245): skin, eyes, hair, rim and contact shadows on the bodies, HD flag only (null with it off)
  // desktop only (phones keep HD without it); a new body is hooked before its pre-compile, so it never relinks on first sight
  let heroArt = null;
  const haWait = gfxHD() && !(typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches)
    ? import('./heroart/index.js').then((m) => { heroArt = m.createHeroArt({ scene, layer, actors, compile }); }, (e) => console.warn('heroart', e)) : null;
  const haHook = (b) => haWait.then(() => (b && heroArt ? heroArt.hookNew(b) : b));

  async function buildBody(a, e) {
    if (e.kind === 'player' || e.kind === 'npc') {
      const spec = e.kind === 'player' ? heroSpec(e.cls, e.look, e.equip, items, e.app, e.species) : e.double && actors.get(e.owner) ? ((o) => heroSpec(o.cls, o.look, o.equip, items, o.app, o.species))(actors.get(e.owner).e) : npcSpec(e.template, e.sprite);
      const ch = await assemble(L, spec);
      if (e.kind === 'player') { ch.anim = createAnimKit(THREE, ch, { cls: spec.cls }); ch.lr = createClipLayer(THREE, ch); }   // before anything moves the bones
      else if (emotes.npcKit(e)) ch.npcKit = createAnimKit(THREE, ch, { cls: 'warden' });   // wave 7 anim: work loops, a look round
      const local = new THREE.Group();   // per-body world-space extras (cape, trails)
      const dressed = await dress(L, ch, spec, local, { low: !!quality.low });
      await finishApp(L, ch, spec);      // no app: nothing (today's look)
      if (spec.species) await speciesKit().then((m) => m.finishSpecies(L, ch, spec), (err) => console.warn('species kit', err));   // species slice 1: lazy
      if (e.double) inkOver(ch);
      ch.o.scale.multiplyScalar(spec.scale || 1);
      ch.o.traverse((m) => { if (m.isMesh) m.castShadow = !!quality.shadows; });
      return { type: 'hero', ch, spec, local, lights: dressed.lights, gearMats: dressed.gearMats || [], anim: makeAnimator(ch), height: 1.82 * (spec.scale || 1), sig: spec.sig };
    }
    if (e.kind === 'mob') {
      const c = await createCreature(L, e.template, e.sprite, { elite: e.elite || !!e.rare, rank: e.rank });   // a rare stands a size up, as an elite does
      if (!quality.shadows) c.o.traverse((m) => { if (m.isMesh) m.castShadow = false; });
      return { type: 'creature', c, lights: c.lights, height: c.height, sig: 'mob' };
    }
    if (isSummon3d(e)) return summonBody(L, e);
    if (e.qboard) {   // Quest Board (?questboard=1): the board loads with the first one seen (questboard3d.js)
      const o = (await import('./questboard3d.js')).questBoardLook(!!quality.low);
      return { type: 'object', o, lights: o.userData.lights || [], height: o.userData.h || 2, sig: 'obj' };
    }
    const o = objectLook(e, !!quality.low);
    return { type: 'object', o, lights: o.userData.lights || [], height: o.userData.h || 0.6, sig: 'obj' };
  }

  function attach(a, b) {
    if (a.body) detach(a.body);
    a.body = b;
    const obj = b.type === 'hero' ? b.ch.o : b.type === 'creature' ? b.c.o : b.o;
    a.root.add(obj);
    if (b.local) fxLayer.add(b.local);
    if (a.ph) { a.root.remove(a.ph); a.ph = null; }
    a.height = b.height;
    a.mats = b.type === 'hero' ? b.ch.mats : b.type === 'creature' ? b.c.mats : [];
    // meshes built not to cast (glass, glow, puddles) keep that when the near-shadow switch flips
    obj.traverse((m) => { if (m.isMesh && !m.castShadow) m.userData.noCast = true; });
    a.castNear = null;
  }
  function detach(b) {
    const obj = b.type === 'hero' ? b.ch.o : b.type === 'creature' ? b.c.o : b.o;
    if (obj.parent) obj.parent.remove(obj);
    if (b.local && b.local.parent) b.local.parent.remove(b.local);
    if (b.type === 'hero') b.ch.mixer.stopAllAction();
    // free what this body owns: cloned materials (heroes, beasts), and the code-built geometry of creatures and
    // capes; geometry shared with the loaded glTF files stays
    if (b.type === 'object' && b.o.userData.dispose) b.o.userData.dispose();   // Tolling Hammers' own parts (legend_kit.js)
    if (b.type === 'hero') { for (const m of b.ch.mats) m.dispose(); if (b.local) b.local.traverse((m) => { if (m.isMesh || m.isPoints) { m.geometry.dispose(); m.material.dispose(); } }); }
    if (b.type === 'creature') { for (const m of b.c.mats) m.dispose(); if (b.c.release) b.c.release(); if (!/^(wolf|ram|shade|human)$/.test(b.c.family)) b.c.o.traverse((m) => { if (m.isMesh && !m.geometry.userData.shared) m.geometry.dispose(); }); }
  }
  function wantSig(e) {
    if (e.kind === 'player') return heroSpec(e.cls, e.look, e.equip, items, e.app, e.species).sig;
    return e.kind === 'npc' ? 'npc:' + e.template : e.kind === 'mob' ? 'mob' : 'obj';
  }
  function create(e, now = true) {
    const a = { id: e.id, kind: e.kind, root: new THREE.Group(), body: null, ph: null, yaw: DIR_YAW[e.dir] || 0, height: 1.7, mats: [], building: null, sig: null, e };
    a.ph = e.kind === 'object' ? null : placeholder(e.kind === 'mob' ? 0.9 : 1.7);
    if (a.ph) a.root.add(a.ph);
    a.root.updateMatrixWorld = bodyWalk;
    layer.add(a.root);
    actors.set(e.id, a);
    if (now) rebuild(a, e); else waiting.add(a);
    return a;
  }
  const waiting = new Set();     // bodies not started yet (built a few per frame)
  let inflight = 0;
  function rebuild(a, e) {
    const sig = wantSig(e);
    if (a.building === sig || (a.sig === sig && a.body)) return;
    waiting.delete(a);
    inflight++;
    a.building = sig;
    // a new body's shaders are compiled (in parallel where the browser can) before it is attached, so the frame that
    // first draws a new foe family does not also link its programs (walking out of town in the one world meets several)
    (haWait ? buildBody(a, e).then(haHook) : buildBody(a, e)).then((b) => (b && compile ? compile(b.type === 'hero' ? b.ch.o : b.type === 'creature' ? b.c.o : b.o).catch(() => null).then(() => b) : b)).then((b) => {
      inflight--;
      if (!actors.has(a.id) || a.building !== sig) { if (b) detach(b); return; }
      a.building = null; a.sig = sig;
      attach(a, b);
    }).catch((err) => { inflight--; a.building = null; a.sig = sig; console.warn('Lexicon Realms 3D: could not build', e.kind, e.template || e.cls, err); });
  }
  function remove(id) {
    const a = actors.get(id);
    if (!a) return;
    if (a.body) detach(a.body);
    rider.clear(a);
    layer.remove(a.root);
    actors.delete(id);
    waiting.delete(a);
  }

  const FLY_H = 14;
  const smooth01 = (k) => { const t = Math.max(0, Math.min(1, k || 0)); return t * t * (3 - 2 * t); };
  /** The anim kit's combat moments for a hero, blended over the clips the mixer just posed (anim_kit.js overlay). */
  function kitOverlay(a, e, st, snap, alpha, dt, moving) {
    const h = st.hints || {}, now = st.t, cls = e.cls;
    if (h.attackT0 != null && h.attackT0 !== a.kitAtk) { a.kitAtk = h.attackT0; a.kitMirror = cls === 'inkblade' ? !a.kitMirror : false; }
    const c = e.cast;
    let castT = null, castDur = 0;
    if (c && c.endTick > c.startTick) { castDur = (c.endTick - c.startTick) / 20; castT = now - Math.max(0, (snap.tick + alpha - c.startTick) / 20); }
    if (c && castT != null) a.kitCastT = castT; else if (a.kitCastT != null && !c) a.kitCastT = null;
    const ks = a.kitSt || (a.kitSt = {});
    ks.t = now; ks.moving = moving; ks.speed = st.speed; ks.mirror = !!a.kitMirror;
    ks.attackT = cls === 'wayfinder' ? null : h.attackT0; ks.shotT = cls === 'wayfinder' ? h.shotT0 : null;
    ks.castT = a.kitCastT; ks.castDur = castDur || 2; ks.releaseT = c ? null : h.releaseT0;
    ks.hurtT = h.hurtT0; ks.hurtK = 1; ks.deadT = e.dead ? (h.deathT0 != null && now - h.deathT0 < 30 ? h.deathT0 : now - 5) : null;
    lrMoments(a, e, ks, h, now, dt, moving);
    a.kitW = a.body.ch.anim.overlay(dt, ks);
  }
  /** animforge: our clips for the swing, the draw and loose, the cast and release, the block and the hit, played by
   *  the clip layer (anim_clips.js) over the mixer; each moment it plays is taken out of the anim kit's state, so the kit
   *  keeps only what we have no clip for (and the death fall). A clip that failed to load: the kit's move, as today. */
  function lrMoments(a, e, ks, h, now, dt, moving) {
    const Y = a.body.ch.lr, cls = e.cls;
    if (!Y) return;
    if (ks.deadT != null || e.sitting || rider.riding(a) || e.flight) { if (Y.name) Y.stop(0.12); a.lrShield = false; Y.update(dt, moving); return; }
    // a blow: by class and ability (the hint comes 0.14 s before the sim's hit; the clip's contact is at 0.30 s)
    if (h.attackT0 != null && h.attackT0 !== a.lrAtk && now - h.attackT0 < 0.3) {
      a.lrAtk = h.attackT0;
      const n = attackClipFor(cls, h.attackAbility, a, now, !!a.body.ch.twoHand);
      a.lrAtkOn = !!(n && Y.play(n, { at: Math.max(0, now - h.attackT0), restart: true, fade: 0.06 }));
    }
    if (a.lrAtkOn && ks.attackT != null) ks.attackT = null;
    // the cast bar (or a channel): the draw, the gather; then the release, or the quick spell
    const c = e.cast, ckey = c ? c.startTick + ':' + c.ability : null;
    if (ckey !== a.lrCastKey) {
      a.lrCastKey = ckey;
      if (c) { const n = castClipFor(cls, c.kind); a.lrCastOn = !!(n && Y.play(n, { fade: 0.12, hold: n === 'LR_Bow_Draw' })); a.lrCastName = a.lrCastOn ? n : null; a.lrCastEnd = null; }
      else if (a.lrCastOn) a.lrCastEnd = now;
    }
    if (c && a.lrCastName === 'LR_Bow_Draw' && Y.name === 'LR_Bow_Draw' && Y.time > 0.56) Y.play('LR_Bow_Hold', { fade: 0.08 });
    const rk = cls === 'wayfinder' ? 'shotT0' : 'releaseT0';
    if (h[rk] != null && h[rk] !== a['lr_' + rk] && now - h[rk] < 0.3) {
      a['lr_' + rk] = h[rk];
      const afterCast = a.lrCastOn && (c || (a.lrCastEnd != null && now - a.lrCastEnd < 0.5));
      const n = releaseClipFor(cls, !!afterCast);
      if (n && Y.play(n, { fade: 0.05, restart: true })) a.lrRelT = now;
      if (!c) a.lrCastOn = false;
    } else if (!c && a.lrCastOn && a.lrCastEnd != null && now - a.lrCastEnd > 0.5) { a.lrCastOn = false; Y.stop(0.2); }   // cancelled
    if (a.lrCastOn || (a.lrRelT != null && now - a.lrRelT < 1)) { ks.castT = null; ks.releaseT = null; ks.shotT = null; }
    // the Warden's shield: up while Oath of Iron holds (standing); a blow from the front lands on it
    if (cls === 'warden' && !a.body.ch.twoHand) {   // greatbag: a two-hand sword leaves no shield to raise
      const oath = !moving && (e.auras || []).some((x) => x.id === 'warden_oath_of_iron');
      if (oath && !a.lrShield && !Y.name) { a.lrShield = true; Y.play('LR_Shield_Raise', { fade: 0.08, hold: true }); }
      if (a.lrShield && Y.name === 'LR_Shield_Raise' && Y.time > 0.3) Y.play('LR_Shield_Hold', { fade: 0.1 });
      if (a.lrShield && !Y.name) Y.play('LR_Shield_Hold', { fade: 0.15 });
      if (!oath && a.lrShield) { a.lrShield = false; if (/^LR_Shield_(Raise|Hold)$/.test(Y.name || '')) Y.stop(0.25); }
    }
    // a hit: from the side the blow came (the nearest foe that swung), added over whatever plays
    if (h.hurtT0 != null && h.hurtT0 !== a.lrHurt && now >= h.hurtT0 && now - h.hurtT0 < 0.3) {
      a.lrHurt = h.hurtT0;
      const rel = blowFrom(a, now);
      const front = Math.abs(Math.atan2(Math.sin(rel), Math.cos(rel))) < Math.PI / 3;
      if (cls === 'warden' && a.lrShield && front && Y.play('LR_Shield_Impact', { fade: 0.04, restart: true })) a.lrHurtOn = true;
      else a.lrHurtOn = Y.add(hitClipFor(rel), { k: 1 });
    }
    if (a.lrHurtOn && ks.hurtT != null) ks.hurtT = null;
    if (a.lrShield && Y.name === 'LR_Shield_Impact' && Y.time > 0.45) Y.play('LR_Shield_Hold', { fade: 0.08 });
    Y.update(dt, moving);
  }
  /** the yaw of the blow on a hero relative to its facing: the nearest foe within 6 m that swung in the last 0.6 s
   *  (or else the nearest foe); 0 (the front) when no foe is near */
  function blowFrom(a, now) {
    let best = null, bd = 1e9;
    for (const o of actors.values()) {
      if (!o.root || o.kind !== 'mob') continue;
      const dx = o.root.position.x - a.root.position.x, dz = o.root.position.z - a.root.position.z, d = dx * dx + dz * dz;
      if (d > 36) continue;
      const hh = fxNow && fxNow.hints(o.id), swung = hh && hh.attackT0 != null && now - hh.attackT0 < 0.6;
      const score = d - (swung ? 100 : 0);
      if (score < bd) { bd = score; best = [dx, dz]; }
    }
    return best ? Math.atan2(best[0], best[1]) - a.root.rotation.y : 0;
  }
  let fxNow = null;

  function heroAnim(a, e, st) {
    const b = a.body, an = b.anim, now = st.t, cls = e.cls;
    const h = st.hints || {};
    const recent = (t0, d) => t0 != null && now - t0 >= 0 && now - t0 < d;
    const kit = !!b.ch.anim;
    const pk = b.ch.lib && b.ch.lib.pack;   // heroart2 (?heroart=pack): the pack's work loops and idles; undefined with it off
    if (e.dead && kit) { an.endOne(); an.play(CLASS_COMBAT[cls] || 'Idle_Loop', { now }); return; }   // the anim kit's death fall over it
    if (e.dead) { if (an.name !== 'Death01') an.play('Death01', { clamp: true, now, fade: 0.12 }); return; }
    if (an.name === 'Death01') an.endOne();
    const stealth = (e.auras || []).some((x) => /stealth|fade/.test(String(x.id)));
    if (e.flight && !(e.flight.ride && (a.rideAshore || e.flight.wait))) { an.endOne(); an.play('Sitting_Idle_Loop', { now }); return; }   // big world: riding the Lantern Kite
    if (rider.riding(a)) { an.endOne(); if (!(kit && an.play(LR_RIDE, { now, fade: 0.25 }))) an.play('Sitting_Idle_Loop', { now, fade: 0.25 }); return; }   // mounts: in the saddle (animforge seat, else the chair sit)
    if (st.moving) {
      an.endOne();
      if (e.swim && (e.swim.under || e.swim.surf)) { an.play('Jog_Fwd_Loop', { ts: 0.5 }); return; }   // Under the Water: the run clip at half speed
      // animpolish: our run and sneak, played at the rate that keeps a planted foot planted for this body's size
      const g = gaitFor(st.speed, stealth, b.spec);
      if (!an.play(g.clip, { ts: g.ts, fade: 0.15 })) an.play(g.fb.clip, { ts: g.fb.ts });
      return;
    }
    // one-shots: an attack, a finished cast, a shot, a hit
    const fresh = (k) => h[k] != null && h[k] !== a['seen_' + k] && recent(h[k], 0.25);
    if (kit) {
      // swings, casts, shots and hits are the anim kit's (overlay after the mixer); the clips keep idle, walk and run
      { const wc = (pk && pk.work(e)) || workClip(e); if (wc) { if (wc.loop) an.play(wc.name, { now }); else if (!an.busy(now)) an.play(wc.name, { once: true, ts: wc.ts, now, fade: 0.12 }); return; } }
      if (e.sitting) { if (!an.play(LR_SIT, { now })) an.play('Sitting_Idle_Loop', { now }); return; }   // animforge: a sit on the ground
      const fight = (e.inCombat || e.autoOn || e.cast);
      // animforge combat idles (bow ready, sword and shield, two daggers); the library's when a clip is missing
      if (!stealth && fight && LR_COMBAT_IDLE[cls] && an.play(LR_COMBAT_IDLE[cls], { now })) return;
      an.play(stealth ? 'Crouch_Idle_Loop' : fight ? CLASS_COMBAT[cls] || 'Idle_Loop' : CLASS_IDLE[cls] || 'Idle_Loop', { now });
      return;
    }
    if (fresh('attackT0') || fresh('shotT0')) {
      a.seen_attackT0 = h.attackT0; a.seen_shotT0 = h.shotT0;
      const clip = cls === 'warden' || (e.kind === 'npc' && b.spec.main && b.spec.main.kind === 'sword') ? 'Sword_Attack'
        : cls === 'inkblade' ? ((a.jab = !a.jab) ? 'Punch_Jab' : 'Punch_Cross')
          : cls === 'wayfinder' ? 'Pistol_Shoot' : 'Spell_Simple_Shoot';
      an.play(clip, { once: true, ts: clip === 'Sword_Attack' ? 1.35 : 1.2, now, fade: 0.1 });
      return;
    }
    if (fresh('releaseT0')) { a.seen_releaseT0 = h.releaseT0; an.play(cls === 'wayfinder' ? 'Pistol_Shoot' : 'Spell_Simple_Shoot', { once: true, ts: 1.3, now, fade: 0.1 }); return; }
    if (fresh('hurtT0') && !an.busy(now)) { a.seen_hurtT0 = h.hurtT0; an.play('Hit_Chest', { once: true, ts: 1.4, now, fade: 0.08 }); return; }
    { const wc = (pk && pk.work(e)) || workClip(e); if (wc) { if (wc.loop) an.play(wc.name, { now }); else if (!an.busy(now)) an.play(wc.name, { once: true, ts: wc.ts, now, fade: 0.12 }); return; } }   // professions
    if (an.busy(now)) return;
    if (e.cast) { an.play(cls === 'wayfinder' ? 'Pistol_Aim_Neutral' : 'Spell_Simple_Idle_Loop', { now }); return; }
    if (e.sitting) { an.play('Sitting_Idle_Loop', { now }); return; }
    if (e.kind === 'player') { an.play(stealth ? 'Crouch_Idle_Loop' : (e.inCombat || e.autoOn) ? CLASS_COMBAT[cls] || 'Idle_Loop' : CLASS_IDLE[cls] || 'Idle_Loop', { now }); return; }
    an.play(b.spec.main && b.spec.main.kind === 'rod' ? 'Idle_Torch_Loop' : b.spec.main && b.spec.main.kind === 'sword' ? 'Sword_Idle' : (pk && pk.idle(b.spec)) || 'Idle_Loop', { now });
  }

  // Under the Water: the hero the camera follows (renderer3d.js sets it); a dive spot shows only if they can swim
  let viewer = null, viewSnap = null, viewSwim = false;
  const viewerSwims = (snap) => {
    if (viewSnap !== snap) { viewSnap = snap; const v = viewer != null ? snap.entities.find((o) => o.id === viewer) : null; viewSwim = !!(v && v.swim && v.swim.can); }
    return viewSwim;
  };
  /** Under the Water: the swim pose (lifted, leaning, under water) or the surface pose (sunk to the chest, a ripple ring). */
  function swimPose(a, e, b, now, moving, dt) {
    const sw = e.swim, under = !!sw.under, k = Math.min(1, dt * 6);
    const lift = under ? 0.7 : -1.0 * (b.spec.scale || 1);
    b.ch.o.position.y += (lift - b.ch.o.position.y) * k;
    const lean = under ? (moving ? 0.95 : 0.3) : (moving ? 0.25 : 0);
    b.ch.o.rotation.x += (lean - b.ch.o.rotation.x) * k;
    if (!under) {
      if (!a.swimRing) {
        const m = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.56, 24), new THREE.MeshBasicMaterial({ color: '#e8fbff', transparent: true, opacity: 0.5, depthWrite: false }));
        m.rotation.x = -Math.PI / 2; m.position.y = 0.04; a.root.add(m); a.swimRing = m;
      }
      const p = (now * (moving ? 1.6 : 0.8)) % 1;
      a.swimRing.visible = true; a.swimRing.scale.setScalar(0.85 + p * 0.6); a.swimRing.material.opacity = 0.55 * (1 - p);
    } else if (a.swimRing) a.swimRing.visible = false;
  }
  // meleeoverlap (BACKLOG 204): living heroes and foes keep apart by their drawn size (src/render/body_space.js). Drawing
  // only: a.simX / a.simZ keep the sim spot (telegraphs are drawn there, at(id, 'sim')), a.off the drawn offset (px).
  // ?bodyspace=0 (drivers) draws every body on its sim spot as before.
  const spaceOff = typeof location !== 'undefined' && /[?&]bodyspace=0(&|$)/.test(location.search || '');
  const FOOT = new Map();   // a foe kind -> its footprint (m) { side, fwd, back, reads, at, ver }: the middle of a few reads
  const FOOT_READS = 7, FOOT_GAP = 0.7;   // read up to 7 times, 0.7 s apart, while near the fight: its usual stance, not its first
  const midOf = (reads, k) => { const v = reads.map((r) => r[k]).sort((p, q) => p - q); return v[v.length >> 1]; };
  let groundOf = { zone: null, free: null };   // the shown zone's open-ground test (set by the renderer: A.ground = zone data)
  const fv = new THREE.Vector3(), fInv = new THREE.Matrix4();
  /** A foe body's footprint in its own frame (it faces +z): half-width, ahead, behind (m). From its posed mesh
   *  vertices above the ankles, 95th / 97th percentiles, so a held weapon or a tail tip does not count. (No upper
   *  bound: a bear's or a wolf's head is its front, and it is high on the body.) */
  function measureFoot(a, obj) {
    a.root.updateWorldMatrix(true, true);
    fInv.copy(a.root.matrixWorld).invert();
    const xs = [], zs = [];
    obj.traverse((m) => {
      if (!m.isMesh || !m.visible) return;
      const mt = Array.isArray(m.material) ? m.material[0] : m.material;
      if (mt && mt.transparent && mt.depthWrite === false) return;   // glows, auras, ground rings
      const pos = m.geometry && m.geometry.attributes.position; if (!pos) return;
      const step = Math.max(1, Math.floor(pos.count / 300));
      for (let i = 0; i < pos.count; i += step) {
        if (m.isSkinnedMesh) m.getVertexPosition(i, fv); else fv.fromBufferAttribute(pos, i);
        fv.applyMatrix4(m.matrixWorld).applyMatrix4(fInv);
        if (Math.abs(fv.x) > 6 || Math.abs(fv.z) > 6 || fv.y < 0.08) continue;
        xs.push(Math.abs(fv.x)); zs.push(fv.z);
      }
    });
    const pct = (arr, q) => { const t = arr.sort((p, r) => p - r); return t[Math.min(t.length - 1, Math.floor(q * t.length))]; };
    if (xs.length < 12) return { side: 0.3, fwd: 0.3, back: 0.3 };
    const cl = (v, hi) => Math.max(0.15, Math.min(hi, v));
    return { side: cl(pct(xs, 0.95), 1.2), fwd: cl(pct(zs, 0.97), 1.8), back: cl(-pct(zs, 0.03), 1.8) };
  }
  /** The footprint of actor a in px (with cap, its largest drawn offset), or null when it keeps no space. A foe kind's
   *  footprint is read again a few times as it fights and the middle read kept: a bear's head comes forward in its
   *  fighting stance (its first, idle read is short), and one lunge or big swing does not count. */
  function footOf(a, now) {
    const b = a.body;
    if (!b) return null;
    let f = null, ver = 0;
    if (b.type === 'creature' && b.c.family !== 'crow') {   // a bird flies over the bodies
      if (!a.posed) return null;   // read from the drawn pose, after its first update
      const e = a.e, key = `${e.template}|${e.rank || ''}|${e.elite ? 1 : 0}|${e.rare ? 1 : 0}`;
      f = FOOT.get(key);
      if (!f) { const m = measureFoot(a, b.c.o); f = { ...m, reads: [m], at: now, ver: 1 }; FOOT.set(key, f); }
      else if (f.reads.length < FOOT_READS && now - f.at >= FOOT_GAP) {
        f.reads.push(measureFoot(a, b.c.o)); f.at = now;
        const side = midOf(f.reads, 'side'), fwd = midOf(f.reads, 'fwd'), back = midOf(f.reads, 'back');
        if (side !== f.side || fwd !== f.fwd || back !== f.back) { f.side = side; f.fwd = fwd; f.back = back; f.ver++; }
      }
      ver = f.ver;
    } else if (a.footFor === b) return a.foot;
    else if (b.type === 'hero') { const k = (b.spec && b.spec.scale) || 1; f = { side: 0.3 * k, fwd: 0.3 * k, back: 0.3 * k }; }
    if (a.footFor === b && a.footVer === ver) return a.foot;
    a.footFor = b; a.footVer = ver;
    a.foot = f ? { side: f.side * PX, fwd: f.fwd * PX, back: f.back * PX, cap: Math.min(2.1, Math.max(f.side, f.fwd, f.back) + 0.3) * PX } : null;   // cap: room to step off a hero parked on it
    return a.foot;
  }
  /** This frame's target offsets (px) of the living heroes and foes near the camera: Map(id -> [ox, oy]). */
  function spaceTargets(snap, prevById, alpha, zoneId, focus, dt, now) {
    if (spaceOff) return null;
    const list = [];
    for (const e of snap.entities) {
      if (e.zone !== zoneId || e.dead || (e.kind !== 'mob' && e.kind !== 'player')) continue;
      if (e.flight || (e.swim && (e.swim.under || e.swim.surf)) || e.mount || e.sitting) continue;   // a kite, a swimmer, a rider: no body on the ground to bump
      const a = actors.get(e.id);
      if (!a || !a.body || !a.root.visible) continue;
      const f = footOf(a, now);
      if (!f) continue;
      const p = prevById.get(e.id), same = p && p.zone === e.zone && !boarded(p, e);
      const x = same ? p.x + (e.x - p.x) * alpha : e.x, y = same ? p.y + (e.y - p.y) * alpha : e.y;
      if (focus && Math.hypot(x / PX - focus.x, y / PX - focus.z) > 24) continue;
      a.walkM = walkLevel(same ? a.walkM : null, !same || Math.hypot(e.x - p.x, e.y - p.y) > WALK_PX, dt);   // the taper while it walks
      // who gives way: the viewer's own hero never; a friend half as readily as a foe; a boss half as readily as its adds
      const w = e.id === viewer ? 0 : e.kind === 'player' ? 0.5 : e.rank === 'boss' ? 0.5 : 1;
      list.push({ id: e.id, x, y, w, m: a.walkM, cap: f.cap, rad: ellipseRad(f, a.yaw || 0) });
    }
    return list.length > 1 ? targetOffsets(list, groundOf.free) : null;
  }
  function sync(prevSnap, snap, alpha, zoneId, now, dt, fx, focus = null, reach = 40, inView = null) {
    fxNow = fx;   // animforge: which foe swung (the side a hit comes from)
    const prevById = new Map((prevSnap ? prevSnap.entities : []).map((e) => [e.id, e]));
    const seen = new Set();
    const spaceT = spaceTargets(snap, prevById, alpha, zoneId, focus, dt, now);   // meleeoverlap
    for (const e0 of snap.entities) {
      const e = strandedLook(e0);
      if (e.kind === 'mob') {
        if (!e.dead) corpses.delete(e.id);
        else if (!corpses.has(e.id)) { const h = fx.hints(e.id); corpses.set(e.id, h && h.deathT0 != null && now - h.deathT0 < 1 ? h.deathT0 : -1); }
      }
      if (e.zone !== zoneId) continue;
      if (e.dead && e.kind === 'mob') { const d = corpses.get(e.id); if (d == null || d < 0 || now - d >= CORPSE_SECS) continue; }
      if (e.dead && e.kind === 'npc') continue;
      if (e.dead && e.kind === 'object' && e.node && !e.node.gather && !e.node.secret) continue;   // questfix: a used or tide-closed quest node is gone (it stood there glowing)
      if (e.kind === 'object' && e.dive && !viewerSwims(snap)) continue;   // Under the Water: a dive spot shows only to a hero who can swim
      // only bodies near the camera exist (a little hysteresis so walking at the edge does not rebuild them)
      let a = actors.get(e.id);
      if (focus) { const d = Math.hypot(e.x / PX - focus.x, e.y / PX - focus.z); if (d > (a ? reach + 8 : reach)) continue; }
      seen.add(e.id);
      if (!a) a = create(e, e.kind === 'player' || !focus);
      a.e = e;
      if (a.body && a.body.type === 'hero' && e.kind === 'player') rebuild(a, e);
      const p = prevById.get(e.id);
      const same = p && p.zone === e.zone && !boarded(p, e);
      const x = same ? p.x + (e.x - p.x) * alpha : e.x, y = same ? p.y + (e.y - p.y) * alpha : e.y;
      const sx = x / PX, sz = y / PX;   // the sim spot
      const mvx = sx - (same && a.simX != null ? a.simX : sx), mvz = sz - (same && a.simZ != null ? a.simZ : sz);   // its own walking, not the push
      const psx = same && a.simX != null ? a.simX * PX : x, psy = same && a.simZ != null ? a.simZ * PX : y;   // last frame's sim spot (px)
      a.simX = sx; a.simZ = sz;
      // meleeoverlap: the drawn spot, eased toward this frame's push (a corpse lies where it fell; a jump to a new place resets it)
      const o0 = same ? a.off || ZERO : ZERO;
      const t = (spaceT && spaceT.get(e.id)) || ZERO;
      const o = moveOpen(groundOf.free, psx, psy, x, y, o0, e.dead && e.kind === 'mob' ? o0 : easeOffset(o0, t, dt), t);   // moved on open ground: never into or through a wall
      a.off = o;
      const nx = sx + o[0] / PX, nz = sz + o[1] / PX;
      const offV = Math.hypot(o[0] - o0[0], o[1] - o0[1]) / PX / Math.max(1e-3, dt);   // m/s the push moves it
      if (!e.dead && offV > 0.8) a.pushedUntil = now + 0.3;   // given way faster than a shuffle: it takes steps (no glide)
      const tickV = same ? Math.hypot(e.x - p.x, e.y - p.y) * 20 / PX : 0;   // m/s over the last tick
      a.speed = a.speed == null ? tickV : a.speed + (tickV - a.speed) * Math.min(1, dt * 10);
      const pushed = !e.dead && a.pushedUntil != null && now < a.pushedUntil;
      const moving = !e.dead && (e.moving || tickV > 0.2 || pushed);
      // big world: a hero on a Lantern Kite flies FLY_H m up (eased at take-off and landing, snapshot flight.up)
      a.root.position.set(nx, e.flight && !e.flight.ride ? FLY_H * smooth01(e.flight.up) : e.flight && a.rideY != null ? a.rideY : groundY(nx, nz), nz);   // groundY: the ground kit's gentle hills (0 when off)
      // facing: the way it moves, else its target while fighting or casting, else the snapshot's direction
      let want = a.yaw;
      if (moving && Math.hypot(mvx, mvz) > 1e-4) want = Math.atan2(mvx, mvz);
      else if (!e.dead) {
        const tid = e.kind === 'mob' ? (e.aggro ?? e.target) : isSummon3d(e) || e.summoned ? e.target : (e.cast || e.inCombat || e.autoOn) ? e.target : null;
        const t = tid != null ? actors.get(tid) : null;
        if (t && t !== a) want = Math.atan2(t.root.position.x - nx, t.root.position.z - nz);
        else if (!moving && DIR_YAW[e.dir] != null && a.lastDir !== e.dir) { want = DIR_YAW[e.dir]; }
        a.lastDir = e.dir;
      }
      a.yaw = angLerp(a.yaw, want, Math.min(1, dt * 12));
      a.root.rotation.y = a.yaw;
      // out of view: hidden, and its skinning, cape and effects wait (it picks up where it was when seen again)
      const vis = !inView || inView(a.root.position, a.height || 1.7);
      a.root.visible = vis;
      if (a.body && a.body.local) a.body.local.visible = vis;
      if (!vis) { a.frozen = (a.frozen || 0) + dt; continue; }
      const fdt = Math.min(0.25, dt + (a.frozen || 0)); a.frozen = 0;
      // shadows only from bodies near the camera focus (the hero's fight); far townsfolk skip the shadow pass
      const near = !focus || !quality.shadows ? !!quality.shadows : Math.hypot(nx - focus.x, nz - focus.z) < SHADOW_R;
      if (a.body && a.castNear !== near) { a.castNear = near; a.root.traverse((m) => { if (m.isMesh) m.castShadow = near && m.userData.noCast !== true && !tinyCaster(m); }); }
      const st = { t: now, moving, speed: pushed ? Math.max(a.speed, 1) : a.speed, hints: fx.hints(e.id), cast: !!e.cast };
      const b = a.body;
      if (b && b.type === 'hero') {
        gatherPick(a, e, L);               // professions: the pickaxe while mining (gather3d.js)
        rider.step(a, e, snap.tick, now, fdt, moving);   // mounts: the animal under (or, summoning, beside) the hero
        const em = emotes.clip(a, e, b, now, snap, alpha, focus);   // wave 7 anim: jump, dance, sit-down; a job NPC is held
        if (!em) heroAnim(a, e, st);
        if (em !== 'held') b.ch.mixer.update(fdt);
        if (e.kind === 'player') reportFeet(e.id, em || (e.swim && (e.swim.under || e.swim.surf)) ? null : b.anim.name, b.anim.time, b.anim.weight);   // src/core/footfall.js (no steps while swimming)
        if (b.ch.anim) kitOverlay(a, e, st, snap, alpha, fdt, moving);
        // animpolish: the body leans into a turn, forward as it sets off and back as it stops (added over everything)
        if (b.ch.anim) {
          const L = a.lean || (a.lean = createLean());
          const free = !em && !e.dead && !e.sitting && !e.flight && !rider.riding(a) && !(e.swim && (e.swim.under || e.swim.surf));   // int102: no lean while swimming
          leanStep(L, fdt, free ? a.speed || 0 : 0, a.yaw, free && moving);
          if (L.on) b.ch.anim.add(leanPose(L), 1);
        }
        // the library's sit is a chair sit: on open ground the body drops to sit on the grass
        const sy = b.anim.name !== 'Sitting_Idle_Loop' ? 0 : e.flight && e.flight.ride ? rideFloor(e.flight.ride) : -0.42 * (b.spec.scale || 1);   // a ride has a bench: feet on its floorboards
        b.ch.o.position.y += (sy - b.ch.o.position.y) * Math.min(1, dt * 8);
        seatStow(b.ch, seatStowWanted(b.anim.name, e));   // outfit6: the off-hand away in the chair sit (kite, chair fallback)
        emotes.pose(a, e, b, now, fdt);    // wave 7 anim: wave, cheer, the hop, weapons away, the townsfolk at work
        if (rider.pose(a, now) == null && b.ch.o.rotation.x && !a.swimLean) b.ch.o.rotation.x = 0;   // mounts: seat, legs, reins, the bounce
        if (e.swim && (e.swim.under || e.swim.surf) && !e.dead && !rider.riding(a)) { a.swimLean = true; swimPose(a, e, b, now, moving, fdt); }   // Under the Water (on a seahorse: the seat)
        else if (a.swimLean) { a.swimLean = false; b.ch.o.rotation.x = 0; if (a.swimRing) a.swimRing.visible = false; }
        if (b.ch.cape) { const S = b.ch.cape.state, seat = !!(e.flight && e.flight.ride && b.anim.name === 'Sitting_Idle_Loop'); S.flare = seat ? 0.3 : moving ? 0.55 : 0.15; S.floor = seat ? a.root.position.y + rideFloor(e.flight.ride) + 0.03 : null; }   // on a ride it lies on the boards, not through them
        if (b.ch.twoHand) b.ch.oneHand = !!(e.dead || e.sitting || e.flight || e.work || rider.riding(a));   // greatbag: when the left hand lets go of the sword
        b.ch.applyPost();
        // Inkwalk (its aura id has no "stealth" in it) fades her like Fade does; with the Cowl of the Unwritten Step she
        // is all but gone into the shadow pool (legend3d.js draws the pool), the hood and blades with her
        const ink = (e.auras || []).some((x) => x.id === 'inkblade_inkwalk');
        const deep = ink && !!b.spec.legend && b.spec.legend.includes('unwritten_cowl');
        b.ch.live = { speed: a.speed || 0, res: e.res, ink: deep };      // the legendaries' idle tells read it (legend_kit.js)
        for (const f of b.ch.fx) f(dt, b.ch, now);
        const stealth = ink || (e.auras || []).some((x) => /stealth|fade/.test(String(x.id)));
        const op = !stealth ? 1 : deep ? 0.14 : 0.4;
        if (op !== (a.stealthOp ?? 1)) {
          a.stealth = stealth; a.stealthOp = op;
          for (const m of a.mats) { m.transparent = op < 1; m.opacity = op; }
          for (const m of b.gearMats || []) { if (m.userData.baseOp == null) m.userData.baseOp = m.opacity; m.transparent = op < 1 || m.userData.baseOp < 1; m.opacity = m.userData.baseOp * (deep ? op : 1); }
        }
      } else if (b && b.type === 'creature') {
        const h = st.hints || {};
        st.attackT = h.attackT0; st.hurtT = h.hurtT0; st.deadT = e.dead ? (corpses.get(e.id) >= 0 ? corpses.get(e.id) : now - 1) : null;
        if (a.kind === 'object') { const o = actors.get(e.owner), t = e.target != null ? actors.get(e.target) : null; st.root = a.root; st.target = t ? t.root.position : null; st.busy = !!(t || (o && o.e.inCombat)); }   // summons3d.js
        b.c.update(fdt, st);
        a.posed = true;   // meleeoverlap: its footprint can be read from this pose
        if (phys3d) phys3d.corpse(a, e, st.deadT, now);   // phys lane: a fresh corpse falls as a body (never the sim)
        // mistcue: in the mist for its packs (snapshot `mist`): the shroud, and the body half seen through it
        const misted = !!(e.mist && !e.dead);
        if (misted || a.mistFx) mistShroud(a, misted, now);
        const mOp = misted ? MIST_BODY_OP : 1;
        if (mOp !== (a.mistOp ?? 1)) {
          a.mistOp = mOp;
          for (const m of a.mats) { if (m.userData.mistT == null) m.userData.mistT = !!m.transparent; m.transparent = mOp < 1 || m.userData.mistT; m.opacity = mOp * (m.userData.baseOpacity ?? 1); }
        }
        // the wind-up tell (sim ai.js windup): a gold glint over a foe before its blow lands (Ring Block and dodging read it)
        const wu = !e.dead && e.windup && e.windup.kind !== 'cast';
        if (wu || a.glint) {
          if (!a.glint) { a.glint = new THREE.Mesh(GLINT.geo || (GLINT.geo = new THREE.OctahedronGeometry(0.12)), GLINT.mat || (GLINT.mat = new THREE.MeshBasicMaterial({ color: '#ffe48a', transparent: true, opacity: 0.9, depthWrite: false }))); a.root.add(a.glint); }
          a.glint.visible = !!wu;
          // feel2: a heavy blow's glint turns warning orange and swells to the hit (fx3d.js tell_heavy adds the ring under it)
          const heavy = wu && e.windup.kind === 'heavy';
          if (heavy && !GLINT.heavy) GLINT.heavy = new THREE.MeshBasicMaterial({ color: '#ff6a2a', transparent: true, opacity: 0.95, depthWrite: false });
          if (wu) a.glint.material = heavy ? GLINT.heavy : GLINT.mat;
          if (wu) { const k = (heavy ? 1.9 : 1) * (1 + 0.35 * Math.sin(now * 30)); a.glint.position.set(0, (a.height || 1.2) + 0.25, 0); a.glint.scale.setScalar(k); a.glint.rotation.y = now * (heavy ? 10 : 6); }
        }
        if (e.dead) {
          const age = now - (corpses.get(e.id) ?? now);
          const k = age > CORPSE_SECS - CORPSE_FADE ? Math.max(0, (CORPSE_SECS - age) / CORPSE_FADE) : 1;
          for (const m of a.mats) { m.transparent = true; m.opacity = k * (m.userData.baseOpacity ?? 1); }
        }
      } else if (b && b.type === 'object') {
        if (b.o.userData.spiralUpdate && e.spiral) {   // Tolling Hammers: the Rod's halos, trail and edge when its owner wears it
          const own = snap.entities.find((x) => x.id === e.owner);
          b.o.userData.spiralUpdate(e.spiral, e.until, snap.tick + alpha, now, fdt, wearsLegend(own, 'the_tolling_rod'), a.root);
        }
        if (b.o.userData.summonTick) b.o.userData.summonTick(now);
        if (b.o.userData.wdUpdate) b.o.userData.wdUpdate(e, now);   // word doors: lit cuts, the slab sinking
        if (b.o.userData.chicken) { b.o.children[0].position.y = moving ? Math.abs(Math.sin(now * 14)) * 0.05 : 0; }
        if (b.o.userData.diveBubbles) { b.o.userData.diveBubbles.forEach((m, i) => { m.position.y = 0.06 + ((now * 0.5 + i * 0.37) % 1) * 0.35; }); b.o.userData.diveRing.scale.setScalar(1 + 0.08 * Math.sin(now * 2)); }   // Under the Water
        if (b.o.userData.kelpFronds) {   // Under the Water, slice 2: kelp sways; cut, it is a short stub until it grows back
          const up = !e.kelp || e.kelp.ready;
          b.o.userData.kelpFronds.forEach((f, i) => { f.scale.y = up ? 1 : 0.22; f.rotation.z = Math.sin(now * 1.3 + i) * 0.18; f.rotation.x = Math.sin(now * 1.1 + i * 2) * 0.12; });
          b.o.userData.kelpRing.visible = up; b.o.userData.kelpRing.material.opacity = 0.3 + Math.sin(now * 2.4) * 0.15;
        }
        if (b.o.userData.secretLid) {
          b.o.userData.secretLid.rotation.x = e.opened ? -1.9 : 0;
          if (b.o.userData.glow) b.o.userData.glow.visible = !e.opened;
        }
        if (b.o.userData.glow) b.o.userData.glow.material.opacity = 0.55 + Math.sin(now * 3) * 0.25;
        if (b.o.userData.glints) animateGather(b.o, now);   // professions: node glints
      }
    }
    for (const id of [...actors.keys()]) if (!seen.has(id)) remove(id);
    yard.sync(zoneId, focus, dt);        // mounts: Wynn's animals stand in her yard (mount3d.js)
    // start the waiting bodies, nearest first, two at a time
    if (waiting.size && inflight < 2) {
      const list = [...waiting].sort((p, q) => (focus ? p.root.position.distanceToSquared(focus) - q.root.position.distanceToSquared(focus) : 0));
      for (const a of list.slice(0, 2 - inflight)) rebuild(a, a.e);
    }
    if (heroArt) heroArt.frame(now);   // heroart: HD flag only
  }

  const handBone = (a) => {
    const b = a.body;
    if (!b || b.type !== 'hero') return null;
    const cls = a.e.cls;
    return b.ch.bones[cls === 'scribe' || cls === 'mender' || cls === 'wayfinder' ? 'hand_l' : 'hand_r'] || null;
  };
  const api = {
    sync,
    /** Under the Water: the hero whose swimming decides if dive spots show (renderer3d.js, each frame). */
    set viewer(id) { viewer = id; },
    set phys(p) { phys3d = p; },   // phys lane (?phys=1)
    /** meleeoverlap: the shown zone's data (its collision grid): a push never draws a body in a wall (renderer3d.js, each frame). */
    set ground(zone) { if (groundOf.zone !== zone) groundOf = { zone, free: openGround(zone) }; },
    list: () => [...actors.values()],
    get heroArt() { return heroArt ? heroArt.dev : null; },   // heroart: drivers
    get: (id) => actors.get(id) || null,
    /** Remove every body except keepId's (the hero walks through a zone edge with its body). */
    clear(keepId = null) { for (const id of [...actors.keys()]) if (id !== keepId) remove(id); },
    at(id, which = 'feet') {
      const a = actors.get(id);
      if (!a) return null;
      const p = a.root.position;
      if (which === 'feet') return p.clone();
      if (which === 'sim') return a.simX != null ? new THREE.Vector3(a.simX, groundY(a.simX, a.simZ), a.simZ) : p.clone();   // meleeoverlap: where the sim has it (telegraphs)
      if (which === 'orb' && a.body && a.body.ch && a.body.ch.anim) return a.body.ch.anim.point('orb', new THREE.Vector3());
      if (which === 'orb') which = 'hand';
      if (which === 'hand') { const hb = handBone(a); if (hb) return hb.getWorldPosition(tmp).clone(); return new THREE.Vector3(p.x, p.y + a.height * 0.6, p.z); }
      if (which === 'head') return new THREE.Vector3(p.x, p.y + a.height, p.z);
      return new THREE.Vector3(p.x, p.y + a.height * 0.58, p.z);
    },
    /** light requests of the bodies: [{ pos, color, k }] */
    lights() {
      const out = [];
      for (const a of actors.values()) {
        const b = a.body;
        if (!b || !b.lights || !b.lights.length || (a.e && a.e.dead)) continue;
        for (const l of b.lights) { const pos = lightPos(l, a.root.position, new THREE.Vector3()); out.push({ pos, color: l.color, k: l.k, lantern: l.lantern }); }   // visuals4: lightPos (a staff's light stands off the face)
      }
      return out;
    },
  };
  // animpolish: drivers (?dev=1 only) read the bodies' bones for the foot-slide and frame-strip checks (tools/animpolish)
  if (typeof location !== 'undefined' && /[?&]dev=1(&|$)/.test(location.search || '')) globalThis.__lrActors = api;
  return api;
}
