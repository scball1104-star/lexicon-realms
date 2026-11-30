// Outfit sixth pass (outfit6, 2026-11-29): the off-hand stowed in the chair sit. The library's Sitting_Idle_Loop (the
// Lantern Kite flight and the chair-sit fallback in actors.js heroAnim) rests the left forearm on the thigh, so the
// Warden's shield (socketed on lowerarm_l) went through the lap and the tabard over it. While a hero is in that sit
// (or Sitting_Enter on the way down) and not fighting or casting, the off-hand prop is hidden; it is back the frame
// the clip changes or a fight starts, and it never toggles while the state holds (no flicker). The ground sit and the
// mounted sit keep it. Only the prop meshes inside the socket are hidden, so the emote kit's weapons-away stow (which
// hides the sockets) and this never undo each other.
import fs from 'node:fs';
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { buildContent } from '../../src/data/maps/index.js';

function stubDocument() {
  if (globalThis.document) return;
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => grad : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
}
stubDocument();
const { heroSpec, dress, seatStow, seatStowWanted, SEAT_CLIPS } = await import('../../src/render3d/gear.js');
const ITEMS = buildContent().items;
const read = (p) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

// a body with just the bones dress() sockets onto, and a loader whose props are one small mesh each
const BONES = ['hand_r', 'hand_l', 'lowerarm_l', 'spine_03', 'Head', 'neck_01'];
function fakeBody(spec) {
  const o = new THREE.Group(), bones = {};
  for (const n of BONES) { const b = new THREE.Bone(); b.name = n; o.add(b); bones[n] = b; }
  const ch = { o, bones, fx: [], post: [], spec };
  ch.socket = (n, { pos = [0, 0, 0] } = {}) => { const h = new THREE.Group(); h.position.set(...pos); bones[n].add(h); return h; };
  return ch;
}
const L = { gltf: async (url) => { const s = new THREE.Group(); const m = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshStandardMaterial()); m.name = url; s.add(m); return { scene: s }; } };
async function dressed(cls) {
  const spec = heroSpec(cls, 0, { main: 'x_main', off: cls === 'wayfinder' ? null : 'x_off' }, ITEMS, null);   // unknown ids: the class's own weapons
  delete spec.helm; delete spec.cape; delete spec.outfit; delete spec.trinket; delete spec.legend;
  const ch = fakeBody(spec);
  await dress(L, ch, spec, new THREE.Group(), {});
  return ch;
}
// what renders: the prop and every parent up to the body visible
const shows = (obj, root) => { for (let n = obj; n && n !== root; n = n.parent) if (!n.visible) return false; return true; };
const offProps = (ch) => (ch.offHand || []).flatMap((s) => s.children);
const mainProps = (ch) => ['hand_r', 'hand_l', 'lowerarm_l'].flatMap((n) => ch.bones[n].children).filter((s) => !s.userData.offHand).flatMap((s) => s.children);

export const tests = [
  {
    name: 'outfit6: the off-hand is stowed only in the chair sit, and not while fighting or casting; the ground sit and the mounted sit keep it',
    fn() {
      for (const c of ['Sitting_Idle_Loop', 'Sitting_Enter']) {
        eq(seatStowWanted(c, {}), true, c);
        eq(seatStowWanted(c, null), true, c + ' (no entity: the preview)');
        for (const k of ['inCombat', 'autoOn', 'cast']) eq(seatStowWanted(c, { [k]: k === 'cast' ? 'x' : true }), false, `${c} with ${k}`);
      }
      for (const c of ['LR_Sit_Ground', 'LR_Mount_Sit', 'LR_Sit_Down', 'Idle_Loop', 'Walk_Loop', 'Sword_Idle', 'Jump_Land', 'Death01', '', undefined]) eq(seatStowWanted(c, {}), false, String(c));
      eq(SEAT_CLIPS.size, 2, 'two clips');
    },
  },
  {
    name: 'outfit6: dress() registers every off-hand (shield, bell, book, off dagger) and seatStow hides only those, never the main hand',
    async fn() {
      const want = { warden: 'lowerarm_l', mender: 'hand_r', scribe: 'hand_r', inkblade: 'hand_l' };
      for (const [cls, bone] of Object.entries(want)) {
        const ch = await dressed(cls);
        eq((ch.offHand || []).length, 1, cls + ' one off-hand socket');
        eq(ch.offHand[0].parent.name, bone, cls + ' off-hand bone');
        const off = offProps(ch), main = mainProps(ch);
        assert(off.length >= 1, cls + ' off-hand holds a prop');
        assert(main.length >= 1, cls + ' has a main hand prop');
        eq(seatStow(ch, true), true, cls + ' stow toggles');
        assert(off.every((m) => !shows(m, ch.o)), cls + ' off-hand hidden');
        assert(main.every((m) => shows(m, ch.o)), cls + ' main hand still shows');
        eq(seatStow(ch, false), true, cls + ' show toggles');
        assert(off.every((m) => shows(m, ch.o)), cls + ' off-hand back');
      }
      // the Wayfinder has no off-hand: nothing to do, no error
      const wf = await dressed('wayfinder');
      eq((wf.offHand || []).length, 0, 'wayfinder has no off-hand');
      seatStow(wf, true); assert(mainProps(wf).every((m) => shows(m, wf.o)), 'the bow stays');
    },
  },
  {
    name: 'outfit6: frame by frame the shield goes when the Warden sits or flies, comes back the frame she stands, lands or fights, and never flickers',
    async fn() {
      const ch = await dressed('warden');
      const shield = offProps(ch)[0], sword = mainProps(ch)[0];
      // [clip actors.js plays, entity state, shield shows?]
      const frames = [
        ['Idle_Loop', {}, true],
        ['Sitting_Enter', { sitting: true }, false],          // the chair sit-down (fallback, no animforge sit)
        ...Array.from({ length: 30 }, () => ['Sitting_Idle_Loop', { sitting: true }, false]),
        ['Idle_Loop', {}, true],                              // stands
        ['Sitting_Idle_Loop', { flight: { up: 0.2 } }, false], // takes off on the Lantern Kite
        ...Array.from({ length: 30 }, () => ['Sitting_Idle_Loop', { flight: { up: 1 } }, false]),
        ['Sitting_Idle_Loop', { flight: { up: 1 }, inCombat: true }, true],   // a fight starts in the air
        ['Sitting_Idle_Loop', { flight: { up: 1 } }, false],
        ['Walk_Loop', {}, true],                              // lands and walks
        ['LR_Sit_Ground', { sitting: true }, true],           // the animforge ground sit keeps it
        ['LR_Mount_Sit', { mount: 'x' }, true],               // and the saddle
      ];
      let toggles = 0, prev = shows(shield, ch.o), flips = 0;
      for (const [clip, e, want] of frames) {
        if (seatStow(ch, seatStowWanted(clip, e))) toggles++;
        const now = shows(shield, ch.o);
        eq(now, want, `${clip} ${JSON.stringify(e)}`);
        if (now !== prev) flips++;
        prev = now;
        assert(shows(sword, ch.o), 'the sword never hides');
      }
      eq(toggles, flips, 'seatStow only touches the meshes when the state changes');
      eq(flips, 6, 'six changes over the whole run (sit, stand, fly, fight, fight over, land)');
    },
  },
  {
    name: 'outfit6: the emote kit\'s weapons-away stow and the seat stow never undo each other',
    async fn() {
      const ch = await dressed('warden');
      const sock = ch.offHand[0], shield = sock.children[0];
      // emote stow (emote_kit.js) hides the socket; the seat stow hides the mesh inside it
      sock.visible = false; seatStow(ch, true); sock.visible = true;   // the emote ends while seated
      assert(!shows(shield, ch.o), 'still stowed after the emote ends in the sit');
      sock.visible = false; seatStow(ch, false);
      assert(!shows(shield, ch.o), 'standing up during an emote leaves the emote\'s stow in charge');
      sock.visible = true;
      assert(shows(shield, ch.o), 'back when both are done');
      const em = read('src/render3d/emote_kit.js');
      assert(/for \(const c of bone\.children\) if \(!c\.isBone && c\.visible/.test(em), 'the emote stow still hides the bone\'s children (the sockets)');
    },
  },
  {
    name: 'outfit6: actors.js runs the seat stow once per hero frame, after the clip is picked, and every chair sit it plays is a seat clip',
    fn() {
      const act = read('src/render3d/actors.js');
      eq((act.match(/seatStow\(b\.ch, seatStowWanted\(b\.anim\.name, e\)\)/g) || []).length, 1, 'one call');
      const i = act.indexOf('seatStow(b.ch'), j = act.indexOf('if (!em) heroAnim(a, e, st);');
      assert(j > 0 && i > j, 'after heroAnim picked the clip');
      const played = [...act.matchAll(/an\.play\('(Sitting_[A-Za-z_]+)'/g)].map((m) => m[1]);
      assert(played.length >= 3, 'actors.js plays the chair sit for the kite, the saddle fallback and the chair');
      for (const c of played) assert(SEAT_CLIPS.has(c), c + ' is a seat clip');
      const em = read('src/render3d/emote_kit.js');
      for (const m of em.matchAll(/an\.play\('(Sitting_[A-Za-z_]+)'/g)) assert(SEAT_CLIPS.has(m[1]), m[1] + ' (emote kit) is a seat clip');
      const pv = read('tools/outfitforge/preview.html');
      assert(/seatStow\(ch, seatStowWanted\(/.test(pv) && /stow'\) !== '0'/.test(pv), 'the preview shows the game\'s stow, stow=0 turns it off');
    },
  },
];
