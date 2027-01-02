// heroart2 (2026-12-28): the bought Quaternius packs in the game, behind ?gfx=hd&heroart=pack on a desktop. hero.js
// imports this file dynamically ONLY when pack_rules.js packWanted() is true, so with the flag off (or on a phone)
// nothing here, and nothing under assets3d/heroart_pack/, is ever fetched.
//
//   const pack = await packFor(L)   once per loader (memoized); null if a pack file failed (the game's own bodies then)
//   pack.bases                      hero.js BASES for the pack's Regular bodies (same rig, same body keys)
//   pack.lib                        the clip library (L.clips()) with the library-2 clips joined in (and PACK_CLIPS'
//                                   game clips re-made from library-2 moves, retimed to the game's own contact and length; none today)
//   pack.spec(spec) / pack.hairUrl(name) / pack.work(e) / pack.idle(spec)   see pack_rules.js
//   dev                             counts for drivers and tests
import * as THREE from '../../vendor/three/three.module.min.js';
import { npcNamed } from '../gear.js';
import { PACK_BASES, PACK_CLIP_FILE, PACK_CLIPS, retimePairs, retimeAt, packWork, packIdle, packSpec, hairUrl } from './pack_rules.js';

const FINGER = /^(index|middle|ring|pinky|thumb)_\d\d_[lr]\./;
export const dev = { ok: null, joined: [], swapped: [], failed: null };
const ready = new WeakMap();
const templateOf = (spec) => (spec && typeof spec.sig === 'string' && spec.sig.startsWith('npc:') ? spec.sig.slice(4) : null);
const named = (spec) => { const t = templateOf(spec); return t == null || npcNamed(t); };

/** Library-2 clips one after the other (rotations, and the pelvis position, as the game's library keeps them). */
export function joinClips(name, list) {
  const keep = (t) => /\.quaternion$/.test(t.name) || t.name === 'pelvis.position';
  const acc = new Map();
  let off = 0;
  for (const c of list) {
    for (const t of c.tracks) {
      if (!keep(t)) continue;
      let a = acc.get(t.name);
      if (!a) { a = { T: t.constructor, times: [], values: [], n: t.getValueSize() }; acc.set(t.name, a); }
      for (let i = 0; i < t.times.length; i++) {
        const tt = t.times[i] + off;
        if (a.times.length && tt <= a.times[a.times.length - 1] + 1e-6) continue;   // the seam: one key
        a.times.push(tt);
        for (let k = 0; k < a.n; k++) a.values.push(t.values[i * a.n + k]);
      }
    }
    off += c.duration;
  }
  const tracks = [...acc].map(([n, a]) => new a.T(n, a.times, a.values));
  return new THREE.AnimationClip(name, off, tracks);
}
/** A joined clip with every key time sent through the retime pairs (pack_rules.js retimePairs). */
export function retimeClip(clip, pairs, dur) {
  const tracks = clip.tracks.map((t) => {
    const c = t.clone();
    for (let i = 0; i < c.times.length; i++) c.times[i] = retimeAt(pairs, c.times[i]);
    return c;
  });
  return new THREE.AnimationClip(clip.name, dur, tracks);
}

/** Join library 2 into lib and re-make the PACK_CLIPS game clips (each keeps its own flags, events and length). */
export function joinPack(lib, animations, clips = PACK_CLIPS) {
  for (const c of animations) if (!lib.has(c.name)) { lib.set(c.name, c); dev.joined.push(c.name); }
  for (const [name, entry] of Object.entries(clips)) {
    const game = lib.get(name), src = entry.from.map((n) => lib.get(n));
    if (!game || src.some((c) => !c)) continue;   // a clip missing: the game's own stays
    const ud = game.userData || {};
    const hit = ud.ev && typeof ud.ev.hit === 'number' ? ud.ev.hit : game.duration * 0.33;
    const joined = joinClips(name, src);
    const moved = retimeClip(joined, retimePairs(entry, joined.duration, { dur: game.duration, hit }), game.duration);
    // only the bones the game's clip moves; the fingers stay the game's own (its grip on the hilt, gear.js grip fit)
    const own = new Set(game.tracks.map((t) => t.name));
    const tracks = [...moved.tracks.filter((t) => own.has(t.name) && !FINGER.test(t.name)), ...game.tracks.filter((t) => FINGER.test(t.name))];
    const clip = new THREE.AnimationClip(name, game.duration, tracks);
    clip.userData = { ...ud, pack: entry.from.join('+') };
    lib.set(name, clip);
    dev.swapped.push(name);
  }
  return lib;
}

export function packFor(L) {
  if (!ready.has(L)) {
    ready.set(L, (async () => {
      try {
        const [gm, gf, gc, lib] = await Promise.all([L.gltf(PACK_BASES.male.url), L.gltf(PACK_BASES.female.url), L.gltf(PACK_CLIP_FILE), L.clips()]);
        for (const [g, B] of [[gm, PACK_BASES.male], [gf, PACK_BASES.female]]) {
          let ok = false;
          g.scene.traverse((m) => { if (m.isSkinnedMesh && (m.name === B.body || (m.parent && m.parent.name === B.body))) ok = true; });
          if (!ok) throw new Error(`pack body ${B.url}: no ${B.body}`);
        }
        joinPack(lib, gc.animations);
        dev.ok = true;
        const api = {
          bases: PACK_BASES, lib,
          spec: (spec) => packSpec(spec, named(spec)),
          hairUrl,
          work: packWork,
          idle: (spec) => packIdle(spec, named(spec)),
        };
        lib.pack = api;   // actors.js reads the work and idle choices off the body's own library (ch.lib.pack)
        return api;
      } catch (e) {
        dev.ok = false; dev.failed = String(e && e.message || e);
        console.warn('heroart pack: the game\'s own bodies stay', e);
        return null;
      }
    })());
  }
  return ready.get(L);
}
