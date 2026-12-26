// ccphone (BACKLOG 233, 2026-12-24): Scott's iPhone in landscape on New Character, Class tab, Warden: "Can't see on the
// left. Wrist is bent backwards." These pin the layout half: the title screens' HUD layer covers the notch strips (their
// art fills them), so New Character lays its controls out inside the safe area (layout.js safeInsetHud, ui.js env.safe,
// create_screen.js phoneRects), and the Training range button keeps off the class name (create_screen.js stageTop).
// The wrist half is in the second part of this file. Before / after shots and numbers: D:\LQOnline\roadmap\done\ccphone.md.
import fs from 'node:fs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { assert, eq } from './_helpers.mjs';
import { safeInsetHud } from '../../src/ui/layout.js';
import { phoneRects, stageTop } from '../../src/ui/create_screen.js';
import { layoutFor } from '../../src/render/camera.js';
import { hitPx } from '../../src/ui/layout.js';

const src = (p) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const inside = (r, a) => r.x >= a.x - 1e-9 && r.y >= a.y - 1e-9 && r.x + r.w <= a.x + a.w + 1e-9 && r.y + r.h <= a.y + a.h + 1e-9;
const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
// css size, dpr, and the notch's inset in css px on the left or the right (iOS Safari reports 47 to 59, the home bar 21)
const PHONES = [[844, 390, 3, 47], [932, 430, 3, 59], [667, 375, 2, 47], [812, 375, 3, 44]];

/** the title screens' layer for a phone (the renderer's own layout: touch, 'win', no inset given) and the safe area */
function phoneLayer(w, h, dpr, ins) {
  const devW = w * dpr, devH = h * dpr;
  const l = layoutFor(devW, devH, 1, { touch: true, hud: 'win', dpr, inset: null });
  const dev = { l: ins.l * dpr, t: ins.t * dpr, r: ins.r * dpr, b: ins.b * dpr };
  return { l, devW, devH, safe: safeInsetHud(l, dev, devW, devH), mh: hitPx(l.base / dpr) };
}

export const tests = [
  {
    name: 'ccphone safe area: the insets the layer still covers, in HUD px (rounded out); none when the layer already keeps clear',
    fn() {
      const l = layoutFor(2532, 1170, 1, { touch: true, hud: 'win', dpr: 3, inset: null });
      eq(l.base, 3, 'a 844x390 iPhone layer at 3 device px per HUD px');
      const s = safeInsetHud(l, { l: 141, t: 0, r: 0, b: 63 }, 2532, 1170);
      eq(s.l, 47, 'the notch: 141 device px is 47 HUD px'); eq(s.r, 0, 'no right inset'); eq(s.b, 21, 'the home bar');
      eq(JSON.stringify(safeInsetHud(l, null, 2532, 1170)), JSON.stringify({ l: 0, t: 0, r: 0, b: 0 }), 'no insets: nothing');
      // in play the renderer's layer already stands inside the inset: what is left over is nothing
      const g = layoutFor(2532, 1170, 1, { touch: true, hud: 'win', dpr: 3, inset: { l: 141, t: 0, r: 141, b: 63 } });
      const z = safeInsetHud(g, { l: 141, t: 0, r: 141, b: 63 }, 2532, 1170);
      assert(z.l === 0 && z.r === 0 && z.b === 0, `the play layer already clears the notch: ${JSON.stringify(z)}`);
      // a remainder that centres the layer counts toward the inset (ox device px already off the edge)
      const odd = { ox: 2, oy: 0, base: 3, hudW: 843, hudH: 390 };
      eq(safeInsetHud(odd, { l: 141 }, 2532, 1170).l, 47, '(141 - 2) / 3 rounded up');
    },
  },
  {
    name: 'ccphone New Character on a phone: with the notch on the left, the right or both, every class button, the stage, tabs and the bottom row sit inside the safe area',
    fn() {
      for (const [w, h, dpr, n] of PHONES) for (const ins of [{ l: n, t: 0, r: 0, b: 21 }, { l: 0, t: 0, r: n, b: 21 }, { l: n, t: 0, r: n, b: 21 }]) {
        const { l, safe, mh } = phoneLayer(w, h, dpr, ins);
        const at = `${w}x${h} inset ${JSON.stringify(ins)}`;
        const area = { x: safe.l, y: safe.t, w: l.hudW - safe.l - safe.r, h: l.hudH - safe.t - safe.b };
        for (const tabs of [5, 4]) {
          const P = phoneRects(l.hudW, l.hudH, mh, { tabs, safe });
          const all = [...P.cls, P.S, P.D, ...P.tabs, P.content, P.presets, P.name, P.back, P.create];
          for (const r of all) assert(inside(r, area), `${at}: ${JSON.stringify(r)} outside the safe area ${JSON.stringify(area)}`);
          // the class column clears the notch by at least the margin it always had at the edge
          assert(P.cls.every((r) => r.x >= safe.l + 8), `${at}: class column at ${P.cls[0].x}, notch ${safe.l}`);
          assert(P.D.x + P.D.w <= l.hudW - safe.r - 8, `${at}: panel right edge ${P.D.x + P.D.w}`);
          // still a phone screen: hit sizes kept, the stage at least 150 wide, nothing overlaps
          assert(P.cls.every((r) => r.w >= 40) && P.create.h === mh && P.S.w >= 150, `${at}: sizes kept`);
          for (let i = 0; i < P.cls.length; i++) assert(!hit(P.cls[i], P.S) && !hit(P.cls[i], P.D), `${at}: class ${i} overlaps`);
          assert(!hit(P.S, P.D), `${at}: stage and panel overlap`);
        }
      }
      // no inset: exactly the layout the phone had (the class column 8 px in)
      const P0 = phoneRects(844, 390, 44), P1 = phoneRects(844, 390, 44, { safe: { l: 0, t: 0, r: 0, b: 0 } });
      eq(JSON.stringify(P0.cls), JSON.stringify(P1.cls), 'no inset, no change'); eq(P0.cls[0].x, 8, 'the class column 8 px in');
      eq(JSON.stringify({ S: P0.S, D: P0.D, create: P0.create }), JSON.stringify({ S: { x: 58, y: 22, w: 253, h: 360 }, D: { x: 317, y: 24, w: 519, h: 358 }, create: { x: 661, y: 330, w: 164, h: 44 } }), 'the 844x390 layout as before (aef9f0e phoneRects)');
    },
  },
  {
    name: 'ccphone New Character: the Training range button never covers the class name, and stays on the stage',
    fn() {
      for (const S of [{ x: 58, y: 22, w: 253, h: 360 }, { x: 105, y: 22, w: 239, h: 339 }, { x: 58, y: 22, w: 172, h: 345 }, { x: 58, y: 22, w: 150, h: 300 }]) {
        for (const nameW of [44, 62, 78, 96]) for (const bh of [24, 44]) {
          const t = stageTop(S, nameW, 78, bh);
          const at = `stage ${S.w} name ${nameW} bh ${bh}`;
          assert(!hit(t.name, t.range), `${at}: the button covers the name ${JSON.stringify(t)}`);
          assert(inside(t.range, S) && inside(t.name, S), `${at}: off the stage`);
          assert(t.range.w >= 78 + 12 && t.range.h === bh, `${at}: the label fits its button`);
          // beside the name, or under it with a clear gap
          assert(t.range.y === t.name.y ? t.range.x >= t.name.x + t.name.w + 6 : t.range.y >= t.name.y + t.name.h + 6, `${at}: no clear gap`);
        }
      }
    },
  },
  {
    name: 'ccphone wiring: main.js hands the UI the insets its layer does not exclude; ui.js turns them into env.safe; New Character and the mirror lay out in it',
    fn() {
      const m = src('src/main.js'), u = src('src/ui/ui.js'), c = src('src/ui/create_screen.js');
      assert(/safeInset: \(\) => \(view\.inset \? null : insets\)/.test(m), 'main.js hook: the insets only where the layer covers them');
      assert(/view\.inset = ui\.mode === 'game' \? insets : null/.test(m), 'title screens keep the art under the notch');
      assert(/env\.safe = st\.metrics\.touch \? safeInsetHud\(devL, hooks\.safeInset/.test(u), 'ui.js env.safe');
      assert(/phoneRects\(LW, LH, Math\.max\(24, env\.L\.minHit \|\| 24\), \{ safe: env\.safe \}\)/.test(c), 'createPhone lays out in the safe area');
      assert(/\{ tabs: 4, safe: env\.safe \}/.test(c), 'the mirror too');
      assert(/stageTop\(P\.S, g\.textW\(ci\.name, true\), g\.textW\('Training range'\)/.test(c), 'the Training range button placed by stageTop');
    },
  },
  // ---------- the wrist (grip_fit.js wristLimit, called in gear.js dress before the body guard) ----------
  {
    name: 'ccphone wrist: the Warden on New Character (LR_Sword_Ready, blade lean on) holds the sword with a straight wrist, both bodies (it was 113 degrees, folded)',
    async fn() {
      for (const body of [0, 1]) {
        const b = await heroW('warden', body);
        const r = runW(b, IDLE_PREVIEW.warden, { preview: true });
        assert(r.r, `body ${body}: the sword hand holds`);
        assert(r.r.bend <= 30, `body ${body}: the sword wrist is ${r.r.bend} degrees off the forearm (113 before)`);
        assert(r.r.flex[1] <= 30 && r.r.flex[0] >= -30, `body ${body}: sword wrist flex ${r.r.flex}`);
      }
    },
  },
  {
    name: 'ccphone wrist: every class and body, holding its weapons, in the preview idle, the world idle, the combat idle and the run: no wrist past 55 degrees, none bent back past 46 (one case open, below)',
    async fn() {
      const actors = src('src/render3d/actors.js');
      const map = (name) => Object.fromEntries([...actors.match(new RegExp(`const ${name} = \\{([^}]*)\\}`))[1].matchAll(/(\w+): '(\w+)'/g)].map((m) => [m[1], m[2]]));
      const WORLD = map('CLASS_IDLE'), COMBAT = map('CLASS_COMBAT');
      eq(WORLD.warden, 'Sword_Idle', 'the world idle map was read');
      const bad = [];
      for (const cls of ['warden', 'mender', 'scribe', 'wayfinder', 'inkblade']) for (const body of [0, 1]) {
        const b = await heroW(cls, body);
        const clips = [[IDLE_PREVIEW[cls], true], [WORLD[cls], false], [COMBAT[cls], false], ['LR_Run_Loop', false]];
        if (LR_COMBAT[cls]) clips.push([LR_COMBAT[cls], false]);
        for (const [clip, preview] of clips) {
          const r = runW(b, clip, { preview });
          // (one known case past this, left open in done/ccphone.md: the male Wayfinder's run swings the bow into his thigh
          // and the body guard, after the limiter, turns the wrist back 60 to 64 degrees to get it out, as it did before)
          const cap = cls === 'wayfinder' && body === 0 && clip === 'LR_Run_Loop' ? 66 : 55;
          for (const [s, h] of Object.entries(r)) if (h.bend > cap || h.flex[0] < -Math.max(46, cap - 2)) bad.push(`${cls} ${body} ${clip} ${s}: bend ${h.bend} flex ${h.flex} dev ${h.dev}`);
        }
      }
      assert(!bad.length, `wrists out of range:\n  ${bad.join('\n  ')}`);
    },
  },
  {
    name: 'ccphone wrist: the blows are left as authored (verify_ccphone 12/25): the Warden\'s blade in LR_Sword_Slash at 0.25, 0.45 and 0.65 of the cut, and in the backhand and the shield bash, points where it does without the limit (within 3 degrees), both bodies',
    async fn() {
      const bad = [];
      for (const body of [0, 1]) for (const clip of ['LR_Sword_Slash', 'LR_Sword_Backhand', 'LR_Shield_Bash']) {
        const b = await heroW('warden', body);
        const lane = blowW(b, clip, true), base = blowW(b, clip, false);
        for (const p of Object.keys(base)) {
          const d = Math.acos(Math.max(-1, Math.min(1, lane[p].dot(base[p])))) * 180 / Math.PI;
          if (d > 3) bad.push(`${body} ${clip} at ${p}: the blade ${d.toFixed(1)} degrees off`);
        }
      }
      assert(!bad.length, bad.join('; '));
      // and the stance is still the limit's: the combat idle under the cut keeps the New Character wrist (25)
      const b = await heroW('warden', 0);
      assert(runW(b, 'LR_Sword_Ready', { preview: true }).r.bend <= 30, 'the stance wrist');
    },
  },
  {
    name: 'ccphone wrist: wiring (the limiter runs after every other hand turn and before the guard; a bow while drawing, the two-hand grip and the upright staff are their own)',
    fn() {
      const gear = src('src/render3d/gear.js'), gf = src('src/render3d/grip_fit.js'), bg = src('src/render3d/body_guard.js');
      const i = gear.indexOf('wristLimit(ch);'), j = gear.indexOf('guardProps(ch, spec.base);');
      assert(i > 0 && j > i, 'dress calls wristLimit just before guardProps');
      assert(/sock\.userData\.upright = true/.test(gear), 'upright() marks its socket');
      assert(/g\.aim && \(ch\.aimW \|\| 0\) > 0\.01/.test(gf) && /sock\.userData\.twoHand/.test(gf), 'bow draw and two-hand are skipped');
      assert(/turnWrist\(h\.rig, h\.hand/.test(gf), 'the turn goes through turnWrist (keepWrist undoes it before the next clip frame)');
      assert(/rec\.depth = \(s\) =>/.test(bg), 'the guard tells the limiter how deep a held thing is');
      assert(/ch\.lrAct = act/.test(src('src/render3d/anim_clips.js')) && /ch\.armBusy != null \? ch\.armBusy : Math\.max\(ch\.lrAct/.test(gf), 'the limit steps aside in a blow, a cast or a block');
    },
  },
];

// ---- the wrist harness: the real hero (turntable.js heroBody: assemble, dress, finishApp) on a node loader ----
const IDLE_PREVIEW = { warden: 'LR_Sword_Ready', mender: 'Idle_Torch_Loop', scribe: 'Idle_Loop', wayfinder: 'Idle_Loop', inkblade: 'Idle_Loop' };
const LR_COMBAT = { wayfinder: 'LR_Bow_Ready', inkblade: 'LR_Dual_Idle', warden: 'LR_Sword_Ready' };
let kit = null;
async function harness() {
  if (kit) return kit;
  if (!globalThis.document) {
    const grad = { addColorStop() {} };
    const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => grad : k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
    globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
  }
  const { loadGltf } = await import('../../tools/outfitforge/node_gltf.mjs');
  const { decodeClips, createClipLayer } = await import('../../src/render3d/anim_clips.js');
  const { heroBody, IDLE } = await import('../../src/render3d/turntable.js');
  const { buildContent } = await import('../../src/data/maps/index.js');
  const { fromLook } = await import('../../src/data/appearance.js');
  for (const k of Object.keys(IDLE_PREVIEW)) eq(IDLE[k], IDLE_PREVIEW[k], `turntable IDLE.${k}`);
  const cache = new Map();
  const gltf = (rel) => { if (!cache.has(rel)) cache.set(rel, loadGltf('assets3d/' + rel)); return cache.get(rel); };
  let cp = null;
  const clips = () => cp || (cp = gltf('ual/UAL_clips.glb').then((g) => {
    let pel = null; g.scene.traverse((b) => { if (b.name === 'pelvis') pel = b; });
    const m = new Map(g.animations.map((c) => [c.name, c])); m.pelvisLen = pel ? pel.position.length() : 1;
    const J = JSON.parse(src('assets3d/anim/lr_clips.json'));
    for (const [k, c] of decodeClips(THREE, J, m.pelvisLen)) if (!m.has(k)) m.set(k, c);
    return m;
  }));
  const L = { gltf, clips, tex: async () => new THREE.Texture(), progress: { done: 0, total: 0, failed: [] }, shared: new Map() };
  kit = { L, heroBody, content: buildContent(), fromLook, createClipLayer };
  return kit;
}
const heroes = new Map();
async function heroW(cls, body) {
  const key = `${cls}${body}`;
  if (heroes.has(key)) return heroes.get(key);
  const { L, heroBody, content, fromLook } = await harness();
  const b = await heroBody(L, { cls, look: 0, equip: content.classes[cls].startGear || {}, app: { ...fromLook(cls, 0), body } }, { items: content.items });
  b.palm = {};
  for (const s of ['r', 'l']) {
    const rig = b.ch[`grip_${s}`], m = b.ch.bones[`middle_01_${s}`]; if (!rig || !rig.fist || !m) continue;
    const F = m.position.clone().normalize(), N = rig.fist.clone(); N.addScaledVector(F, -N.dot(F)).normalize(); b.palm[s] = N;
  }
  heroes.set(key, b);
  return b;
}
/** the wrist, measured here on its own (not grip_fit's): bend off the forearm, split into flex (+ toward the palm, -
 *  bent back) and dev (to the side), degrees */
function wristNow(ch, s, palm) {
  const B = ch.bones, V = () => new THREE.Vector3();
  const A = B[`hand_${s}`].getWorldPosition(V()).sub(B[`lowerarm_${s}`].getWorldPosition(V())).normalize();
  const F = B[`middle_01_${s}`].getWorldPosition(V()).sub(B[`hand_${s}`].getWorldPosition(V())).normalize();
  const N = palm.clone().applyQuaternion(B[`hand_${s}`].getWorldQuaternion(new THREE.Quaternion())); N.addScaledVector(F, -N.dot(F)).normalize();
  const S = V().crossVectors(F, N), d = (x) => +(x * 180 / Math.PI).toFixed(1);
  const th = Math.acos(Math.max(-1, Math.min(1, A.dot(F)))), sn = Math.hypot(A.dot(N), A.dot(S)) || 1;
  return { bend: d(th), flex: d(th * -A.dot(N) / sn), dev: d(th * -A.dot(S) / sn) };
}
/** a blow as the game plays it (actors.js lrMoments): the combat idle on the mixer, the blow on the clip layer over it,
 *  then every post hook. The held socket's long axis (the blade) at 0.25, 0.45 and 0.65 of the blow, with the wrist
 *  limit's hook in ch.post or taken out (the same pose without it) */
function blowW(b, clip, withLimit) {
  const ch = b.ch, hook = ch.wristLimit && ch.wristLimit.hook, at = ch.post.indexOf(hook);
  assert(hook && at >= 0, 'the wrist limit hook');
  if (!withLimit) ch.post.splice(at, 1);
  try {
    if (!ch.lr) ch.lr = kit.createClipLayer(THREE, ch);
    ch.lr.reset();
    ch.mixer.stopAllAction(); ch.o.rotation.y = 0.5; ch.o.updateMatrixWorld(true);
    const act = ch.mixer.clipAction(ch.clip('LR_Sword_Ready')); act.reset(); act.play();
    ch.bladeOut = 0; ch.armBusy = undefined; ch.aimW = 0; ch.lrAct = 0;
    if (ch.guard) ch.guard.reset();
    for (const h of ch.wristLimit) h.t = 0;
    const dt = 1 / 60, step = () => { ch.mixer.update(dt); ch.lr.update(dt, false); ch.applyPost(); ch.o.updateMatrixWorld(true); };
    for (let i = 0; i < 40; i++) step();
    assert(ch.lr.play(clip, { restart: true, fade: 0.06 }), `the clip layer plays ${clip}`);
    const dur = ch.clip(clip).duration, out = {};
    const sock = ch.grip_r.holders.find((k) => k.visible && k.children.some((c) => c.visible));
    for (let i = 1; i * dt <= dur * 0.66; i++) {
      step();
      for (const p of [0.25, 0.45, 0.65]) if (!out[p] && i * dt >= dur * p) out[p] = sock.userData.grip.axis.clone().applyQuaternion(sock.getWorldQuaternion(new THREE.Quaternion())).normalize();
    }
    return out;
  } finally {
    if (!withLimit) ch.post.splice(at, 0, hook);
    if (ch.lr) ch.lr.reset();
    ch.lrAct = 0;
  }
}
/** one clip through the mixer and every post hook (as the game steps it, 60 a second); each holding hand's range */
function runW(b, clip, { preview = false, busy = false } = {}) {
  const ch = b.ch, c = ch.clip(clip);
  assert(c, `clip ${clip}`);
  ch.mixer.stopAllAction(); ch.o.rotation.y = 0.5; ch.o.updateMatrixWorld(true);
  const act = ch.mixer.clipAction(c); act.reset(); act.play();
  ch.bladeOut = preview && b.spec.cls === 'warden' ? 0.5 : 0; ch.armBusy = busy ? 1 : undefined;
  ch.aimW = /^LR_Bow_(Draw|Release|Shot|Hold)/.test(clip) ? 1 : 0;
  if (ch.guard) ch.guard.reset();
  for (const h of ch.wristLimit || []) h.t = 0;
  const dt = 1 / 60, out = {};
  const step = () => { ch.mixer.update(dt); ch.applyPost(); ch.o.updateMatrixWorld(true); };
  for (let i = 0; i < 30; i++) step();
  const n = Math.max(12, Math.round(c.duration / dt));
  for (let i = 0; i < n; i++) {
    step();
    for (const s of Object.keys(b.palm)) {
      const rig = ch[`grip_${s}`]; if (!rig.holders.some((k) => k.visible && k.children.some((x) => x.visible))) continue;
      const w = wristNow(ch, s, b.palm[s]), h = out[s] || (out[s] = { bend: 0, flex: [999, -999], dev: [999, -999] });
      h.bend = Math.max(h.bend, w.bend); h.flex = [Math.min(h.flex[0], w.flex), Math.max(h.flex[1], w.flex)]; h.dev = [Math.min(h.dev[0], w.dev), Math.max(h.dev[1], w.dev)];
    }
  }
  return out;
}
