// Our own animation clips (AnimForge, tools/animforge, Scott 2026-11-28: "create our own"): the decoder for
// assets3d/anim/lr_clips.json and the clip layer that plays them over the clip library.
//
//   decodeClips(THREE, json, libPelvisLen) -> Map(name -> THREE.AnimationClip)   clip.userData: { loop, mask, add, ev }
//     Joined into the clip library's Map by the loader (loader.js clips()), so ch.clip('LR_...') and the mixer play
//     them like any library clip (emotes, idles). A clip that failed to load is simply absent: callers keep a fallback.
//   const Y = createClipLayer(THREE, ch)   one-shots and holds blended OVER whatever the mixer posed this frame:
//     Y.play(name, { fade, ts, loop, hold, mask })  -> false when the clip is missing (the caller falls back)
//     Y.stop(fade)          ease back to the clips below      Y.add(name, { k })  an additive clip (hit reacts) on top
//     Y.update(dt, moving)  after mixer.update: 'auto' masks keep the legs and hips of the walk or run while moving
//     play options: at (start this far in, s: the game saw the moment late), restart (replay the same clip)
//     Y.name, Y.time, Y.weight, Y.has(name)
//   Masks: 'full' every bone; 'upper' spine_02 and up (spine_01 half); 'auto' full standing, upper while moving.

const UPPER = /^(spine_02|spine_03|neck_01|Head|clavicle_|upperarm_|lowerarm_|hand_|index_|middle_|ring_|pinky_|thumb_)/;
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const smooth = (k) => { const t = clamp(k); return t * t * (3 - 2 * t); };

function unb64(s) {
  if (typeof atob === 'function') { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  return new Uint8Array(Buffer.from(s, 'base64'));
}

/** visuals3: a staff lean curve (clip events.tilt: [[t, radians], ...]) at time t, smoothstep between keys */
export function staffTiltAt(K, t) {
  if (!K || !K.length) return 0;
  if (t <= K[0][0]) return K[0][1];
  for (let i = 1; i < K.length; i++) if (t <= K[i][0]) return K[i - 1][1] + (K[i][1] - K[i - 1][1]) * smooth((t - K[i - 1][0]) / Math.max(1e-4, K[i][0] - K[i - 1][0]));
  return K[K.length - 1][1];
}

export function decodeClips(THREE, J, libPelvisLen = null) {
  const out = new Map();
  if (!J || J.v !== 1 || !Array.isArray(J.clips)) return out;
  const qb = unb64(J.q), pb = unb64(J.pos);
  const Q = new Int16Array(qb.buffer, qb.byteOffset, qb.byteLength / 2), P = new Int16Array(pb.buffer, pb.byteOffset, pb.byteLength / 2);
  // the clip library scales hip positions by (body pelvis / library pelvis); ours were made on the forge rig
  const pk = libPelvisLen && J.pelvisLen ? libPelvisLen / J.pelvisLen : 1;
  for (const c of J.clips) {
    const fps = c.f, n = c.fr;
    const framesOf = (mode, list) => (mode === 1 ? [0] : mode === -1 ? Array.from({ length: n }, (_, i) => i) : list);
    const tracks = [];
    for (const [bi, off, mode, list] of c.t) {
      const fr = framesOf(mode, list);
      const times = new Float32Array(fr.map((f) => Math.min(c.d, f / fps)));
      const vals = new Float32Array(fr.length * 4);
      for (let i = 0; i < fr.length; i++) {
        const x = Q[(off + i) * 3] / 32767, y = Q[(off + i) * 3 + 1] / 32767, z = Q[(off + i) * 3 + 2] / 32767;
        vals[i * 4] = x; vals[i * 4 + 1] = y; vals[i * 4 + 2] = z; vals[i * 4 + 3] = Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z));
      }
      tracks.push(new THREE.QuaternionKeyframeTrack(`${J.bones[bi]}.quaternion`, times, vals));
    }
    {
      const [off, mode, list] = c.p;
      const fr = framesOf(mode, list);
      const times = new Float32Array(fr.map((f) => Math.min(c.d, f / fps)));
      const vals = new Float32Array(fr.length * 3);
      for (let i = 0; i < fr.length * 3; i++) vals[i] = P[off * 3 + i] / 1000 * (c.a ? 1 : pk);
      tracks.push(new THREE.VectorKeyframeTrack('pelvis.position', times, vals));
    }
    const clip = new THREE.AnimationClip(c.n, c.d, tracks);
    clip.userData = { loop: !!c.l, mask: c.m || 'auto', add: !!c.a, ev: c.ev || null, lr: true };
    out.set(c.n, clip);
  }
  return out;
}

/** Fetch and decode (never throws: a failed load is an empty Map and the game keeps today's moves). */
export async function loadClips(THREE, url, libPelvisLen) {
  try {
    const r = await fetch(url);
    if (!r.ok) return new Map();
    return decodeClips(THREE, await r.json(), libPelvisLen);
  } catch (e) { return new Map(); }
}

export function createClipLayer(THREE, ch) {
  const B = ch.bones;
  const tq = new THREE.Quaternion(), iq = new THREE.Quaternion(), tv = new THREE.Vector3();
  const cache = new Map();
  /** a clip bound to this body: per track the bone, an interpolant, the mask weight class */
  function bind(name) {
    if (cache.has(name)) return cache.get(name);
    const clip = ch.clip(name);
    // ch.clip() rebuilds the clip for this body's hip height (hero.js clipFor); our flags live on the library's copy
    const src = ch.lib && ch.lib.get ? ch.lib.get(name) : clip;
    let b = null;
    if (clip && src && src.userData && src.userData.lr) {
      clip.userData = src.userData;
      const tr = [];
      for (const t of clip.tracks) {
        const [node, prop] = t.name.split('.');
        const bone = B[node]; if (!bone) continue;
        tr.push({ bone, pos: prop === 'position', upper: UPPER.test(node), half: node === 'spine_01', I: t.createInterpolant() });
      }
      b = { clip, name, dur: clip.duration, tr, ud: clip.userData };
    }
    cache.set(name, b);
    return b;
  }
  // ---------- the bow string: drawn to the string hand while a bow clip says so (events.str: [from, to] seconds) ----------
  // gear.js builds the bow (hand_l) with a straight string mesh (its own MeshBasicMaterial). While drawing we hide it and
  // show two lines, tip to fingers to tip, and a nocked arrow. Render only; nothing in gear.js changes.
  let bowS = null;
  const wa = new THREE.Vector3(), wb = new THREE.Vector3(), wn = new THREE.Vector3(), wg = new THREE.Vector3();
  function findBow() {
    if (bowS !== null) return bowS;
    bowS = false;
    const hl = B.hand_l; if (!hl) return bowS;
    let str = null;
    hl.traverse((m) => {
      if (str || !m.isMesh || !m.material || !m.material.isMeshBasicMaterial || !m.geometry) return;
      const g = m.geometry; if (!g.boundingBox) g.computeBoundingBox();
      const bb = g.boundingBox, sx = bb.max.x - bb.min.x, sy = bb.max.y - bb.min.y, sz = bb.max.z - bb.min.z;
      if (sy > 0.8 && sx < 0.03 && sz < 0.2) str = m;
    });
    if (!str) return bowS;
    const bb = str.geometry.boundingBox;
    // the string's two ends, in its own space: the long axis is y; x/z at the thin end of the box
    const top = new THREE.Vector3((bb.min.x + bb.max.x) / 2, bb.max.y, (bb.min.z + bb.max.z) / 2), bot = top.clone(); bot.y = bb.min.y;
    // a two-segment string and a nocked arrow, in the body's space
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    const line = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: str.material.color })); line.frustumCulled = false; line.visible = false;
    const arrow = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.72, 5), new THREE.MeshStandardMaterial({ color: '#9a7a52', roughness: 0.8 })); shaft.position.y = 0.36; arrow.add(shaft);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.06, 4), new THREE.MeshStandardMaterial({ color: '#b8bec6', roughness: 0.3, metalness: 0.8 })); head.position.y = 0.74; arrow.add(head);
    const fl = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.09, 0.002), new THREE.MeshStandardMaterial({ color: '#d8d2c4', roughness: 0.9 })); fl.position.y = 0.06; arrow.add(fl);
    arrow.visible = false;
    ch.o.add(line, arrow);
    return (bowS = { str, top, bot, line, arrow, w: 0 });
  }
  const yAx = new THREE.Vector3(0, 1, 0), aq = new THREE.Quaternion();
  // bodyfit: the string and the arrow are laid after the wrist has turned the bow (grip_fit.js), so they meet its tips
  if (ch.post) ch.post.push(() => { if (bowS && bowS.w) layString(bowS); });
  function stepBow() {
    const ev = cur && !cur.out && cur.b.ud.ev;
    const on = !!(ev && ev.str && cur.t >= ev.str[0] && cur.t <= ev.str[1]);
    if (!on && (!bowS || !bowS.w)) return;
    const S = findBow(); if (!S) return;
    S.w = on ? 1 : 0;
    S.str.visible = !on; S.line.visible = on; S.arrow.visible = on && !(ev.loose != null && cur.t >= ev.loose);
    if (on) layString(S);
  }
  function layString(S) {
    ch.o.updateMatrixWorld(true);
    wa.copy(S.top).applyMatrix4(S.str.matrixWorld); wb.copy(S.bot).applyMatrix4(S.str.matrixWorld);
    // the nock: the string fingers (a little along the right hand)
    B.hand_r.getWorldPosition(wn); B.hand_r.getWorldQuaternion(aq); wn.add(wg.set(0, 0.075, 0).applyQuaternion(aq));
    ch.o.worldToLocal(wa); ch.o.worldToLocal(wb); ch.o.worldToLocal(wn);
    const P = S.line.geometry.attributes.position;
    P.setXYZ(0, wa.x, wa.y, wa.z); P.setXYZ(1, wn.x, wn.y, wn.z); P.setXYZ(2, wb.x, wb.y, wb.z); P.needsUpdate = true;
    // the arrow: from the nock past the bow grip (the bow hand)
    B.hand_l.getWorldPosition(wg); ch.o.worldToLocal(wg);
    wg.sub(wn); if (wg.lengthSq() < 1e-6) wg.set(0, 0, 1);
    S.arrow.position.copy(wn); S.arrow.quaternion.setFromUnitVectors(yAx, wg.normalize());
  }

  // slots: the clip now (cur) and the one it is fading from (prev); additive reacts ride on top
  let cur = null, prev = null, wLower = 1;
  const adds = [];
  function slot(b, o) {
    return { b, t: Math.max(0, o.at || 0), ts: o.ts ?? 1, loop: o.loop ?? b.ud.loop, hold: !!o.hold, mask: o.mask || b.ud.mask, w: 0, fadeIn: o.fade ?? 0.12, fadeOut: o.fadeOut ?? 0.22, out: false, outW: 1 };
  }
  function applySlot(s, w, lowerW) {
    if (w <= 0.001) return;
    const t = s.loop ? s.t % s.b.dur : Math.min(s.t, s.b.dur);
    for (const r of s.b.tr) {
      let bw = w;
      if (!r.upper) bw *= s.mask === 'upper' ? (r.half ? 0.5 : 0) : r.half ? 0.5 + 0.5 * lowerW : lowerW;
      if (s.mask === 'full') bw = w;
      if (bw <= 0.001) continue;
      const v = r.I.evaluate(t);
      if (r.pos) { tv.set(v[0], v[1], v[2]); r.bone.position.lerp(tv, bw); } else { tq.set(v[0], v[1], v[2], v[3]); r.bone.quaternion.slerp(tq, bw); }
    }
  }
  /** a slot's staff lean (events.tilt: [[t, radians], ...], eased key to key) times its blend weight */
  function tiltOf(s) {
    const K = s && s.b.ud.ev && s.b.ud.ev.tilt;
    if (!K || s.w <= 0) return 0;
    return staffTiltAt(K, s.loop ? s.t % s.b.dur : Math.min(s.t, s.b.dur)) * smooth(s.w);
  }
  const Y = {
    has: (name) => !!bind(name),
    /** forget everything playing (the preview's re-simulation; a body rebuilt for new gear starts fresh anyway) */
    reset() { cur = null; prev = null; adds.length = 0; wLower = 1; ch.staffTilt = 0; if (bowS) { bowS.w = 0; bowS.str.visible = true; bowS.line.visible = false; bowS.arrow.visible = false; } },
    play(name, o = {}) {
      const b = bind(name);
      if (!b) return false;
      if (cur && cur.b === b && !cur.out && !o.restart) { cur.ts = o.ts ?? cur.ts; return true; }
      prev = cur && cur.w > 0.01 ? cur : prev;
      if (prev) { prev.out = true; prev.outFade = o.fade ?? 0.12; }
      cur = slot(b, o);
      return true;
    },
    stop(fade = 0.22) { if (cur && !cur.out) { cur.out = true; cur.outFade = fade; } },
    add(name, { k = 1, ts = 1 } = {}) {
      const b = bind(name);
      if (!b) return false;
      adds.push({ b, t: 0, k, ts });
      if (adds.length > 3) adds.shift();
      return true;
    },
    update(dt, moving = false) {
      wLower += ((moving ? 0 : 1) - wLower) * Math.min(1, dt * 10);
      for (const s of [prev, cur]) {
        if (!s) continue;
        s.t += dt * s.ts;
        if (s.out) s.w -= dt / Math.max(0.03, s.outFade || s.fadeOut);
        else {
          s.w = Math.min(1, s.w + dt / Math.max(0.02, s.fadeIn));
          // a one-shot hands back over its last fadeOut seconds (unless held on its last frame)
          if (!s.loop && !s.hold && s.t > s.b.dur - s.fadeOut) { s.w = Math.min(s.w, clamp((s.b.dur - s.t) / s.fadeOut)); if (s.t >= s.b.dur) { s.out = true; s.w = 0; } }
        }
      }
      if (prev && prev.w <= 0) prev = null;
      if (cur && cur.out && cur.w <= 0) cur = null;
      if (prev) applySlot(prev, smooth(prev.w), wLower);
      if (cur) applySlot(cur, smooth(cur.w), wLower);
      // additive reacts: premultiplied in the parent frame (src/render3d/anim_kit.js add), the clip's own curve is the envelope
      for (let i = adds.length - 1; i >= 0; i--) {
        const a = adds[i];
        a.t += dt * a.ts;
        if (a.t >= a.b.dur) { adds.splice(i, 1); continue; }
        for (const r of a.b.tr) {
          const v = r.I.evaluate(a.t);
          const lw = r.upper ? 1 : wLower;
          if (r.pos) { r.bone.position.x += v[0] * a.k * lw; r.bone.position.y += v[1] * a.k * lw; r.bone.position.z += v[2] * a.k * lw; continue; }
          tq.set(v[0], v[1], v[2], v[3]); iq.identity().slerp(tq, a.k * lw);
          r.bone.quaternion.premultiply(iq);
        }
      }
      // visuals3: a clip that leans the staff (events.tilt, the Mender's strike): gear.js upright() adds ch.staffTilt
      ch.staffTilt = tiltOf(prev) + tiltOf(cur);
      // how far the bow arm is up (a draw, a hold or a loose, not the ready stance): grip_fit.js sets the wrist by it
      let aim = 0; for (const s of [prev, cur]) if (s && /^LR_Bow_(Draw|Release|Shot|Hold)/.test(s.b.name)) aim = Math.max(aim, smooth(s.w));
      ch.aimW = aim;
      // ccphone: how much of the pose is a blow, a cast, a loose or a block (a one-shot, not a loop): grip_fit.js wristLimit
      // leaves those arcs as authored
      let act = 0; for (const s of [prev, cur]) if (s && !s.loop) act = Math.max(act, smooth(s.w));
      ch.lrAct = act;
      stepBow();
      return cur ? cur.w : 0;
    },
    get name() { return cur && !cur.out ? cur.b.name : null; },
    get time() { return cur ? cur.t : 0; },
    get weight() { return Math.max(cur ? cur.w : 0, prev ? prev.w : 0); },
    get busy() { return !!(cur && !cur.out) || adds.length > 0; },
  };
  return Y;
}

// ---------- the clip mapping: which of our clips plays for which class, ability and moment (actors.js) ----------
/** combat idles (the mixer's base clip in a fight, standing); classes not listed keep the library's */
export const LR_COMBAT_IDLE = { wayfinder: 'LR_Bow_Ready', inkblade: 'LR_Dual_Idle', warden: 'LR_Sword_Ready' };
export const LR_SIT = 'LR_Sit_Ground', LR_SIT_DOWN = 'LR_Sit_Down', LR_RIDE = 'LR_Mount_Sit';
// the Warden's big cuts: the two-hand moves with the shield arm tucked by the hip (its shield stays on the forearm)
const WARDEN_ATTACK = { warden_shield_bash: 'LR_Shield_Bash', warden_sweeping_blow: 'LR_Shield_Sweep', warden_strike: 'LR_Shield_Overhead' };
// greatbag: Greatblade's sword in both hands (twohand.js): the full two-hand cuts, no shield to tuck or bash with
const WARDEN_TWO = { warden_shield_bash: 'LR_TwoHand_Sweep', warden_sweeping_blow: 'LR_TwoHand_Sweep', warden_strike: 'LR_TwoHand_Overhead' };
const INK_ATTACK = { inkblade_nick: 'LR_Dagger_Stab', inkblade_spill: 'LR_Dagger_Combo3', inkblade_bleed_line: 'LR_Dagger_Combo1' };
const INK_COMBO = ['LR_Dagger_Combo1', 'LR_Dagger_Combo2', 'LR_Dagger_Combo3'];
export const CASTER_AUTO = { mender: 'LR_Staff_Strike', scribe: 'LR_Quill_Slash' };
/** the Inkblade's chain window, s: 1.5 dagger swings (a blow later than this starts the combo again) */
export const INK_CHAIN = 2.4;
/** the melee clip for a hero's blow (a.lrCombo carries the Inkblade's 3-hit chain; two: a sword held in both
 *  hands); null: the anim kit's swing */
export function attackClipFor(cls, ability, a, now, two = false) {
  if (cls === 'warden') {
    const ab = (two ? WARDEN_TWO : WARDEN_ATTACK)[ability];
    if (ab) return ab;
    // animpolish: autos alternate the slash and the backhand (a blow within 3.2 s of the last takes the other cut; the
    // sword swings every 2.4 s, src/data/items.js, haste only shortens it)
    a.lrCut = a.lrCutT != null && now - a.lrCutT < 3.2 ? 1 - (a.lrCut || 0) : 0;
    a.lrCutT = now;
    return a.lrCut ? 'LR_Sword_Backhand' : 'LR_Sword_Slash';
  }
  // visuals3: the Mender's and the Scribe's autos have their own blow (the anim kit's generic swing swung the bell and
  // the book hand); the same length and contact as that swing (0.95 s, 0.31 s). Their spells keep the cast clips.
  if (cls === 'mender' || cls === 'scribe') return (ability || 'auto') === 'auto' ? CASTER_AUTO[cls] : null;
  if (cls === 'inkblade') {
    if (INK_ATTACK[ability]) return INK_ATTACK[ability];
    // autos chain the combo: a blow within INK_CHAIN s of the last takes the next hit, else it starts again
    // (visuals3: the window was 1.6 s, the dagger's own swing time, so back-to-back autos fell on its edge and the
    // combo restarted at the first cut; src/data/items.js dagger speed 1.6, haste only shortens it)
    a.lrCombo = a.lrComboT != null && now - a.lrComboT < INK_CHAIN ? ((a.lrCombo || 0) + 1) % 3 : 0;
    a.lrComboT = now;
    return INK_COMBO[a.lrCombo];
  }
  return null;
}
/** a cast bar filling (kind 'cast') or a channel: the loop to hold while it runs */
export function castClipFor(cls, kind) {
  if (cls === 'wayfinder') return 'LR_Bow_Draw';
  if (cls === 'mender') return kind === 'channel' ? 'LR_Staff_Channel' : 'LR_Staff_Charge';
  if (cls === 'scribe') return kind === 'channel' ? 'LR_Book_Channel' : 'LR_Book_Charge';
  return null;
}
/** the release: after a full cast (big) or an instant spell (quick) */
export function releaseClipFor(cls, afterCast) {
  if (cls === 'wayfinder') return afterCast ? 'LR_Bow_Release' : 'LR_Bow_Shot';
  if (cls === 'mender') return afterCast ? 'LR_Staff_Big' : 'LR_Staff_Quick';
  if (cls === 'scribe') return afterCast ? 'LR_Book_Big' : 'LR_Book_Quick';
  return null;
}
/** a hit from a direction (yaw of the attacker relative to where the body faces, radians) */
export function hitClipFor(rel) {
  const r = Math.atan2(Math.sin(rel), Math.cos(rel));
  if (Math.abs(r) < Math.PI / 4) return 'LR_Hit_Front';
  if (Math.abs(r) > Math.PI * 3 / 4) return 'LR_Hit_Back';
  return r > 0 ? 'LR_Hit_Left' : 'LR_Hit_Right';
}
