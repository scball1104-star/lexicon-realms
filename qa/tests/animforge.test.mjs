// AnimForge (tools/animforge, 2026-11-28, Scott: "create our own"): the exported clip file is up to date with the clip
// sources, decodes into THREE.AnimationClip, every clip the game maps to exists, loops close, idles keep the feet
// still, and the game keeps a fallback when the file is missing.
import fs from 'node:fs';
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { decodeClips, LR_COMBAT_IDLE, LR_SIT, LR_RIDE, attackClipFor, castClipFor, releaseClipFor, hitClipFor } from '../../src/render3d/anim_clips.js';
import { buildRig } from '../../tools/animforge/rig.mjs';
import { createForge, encode } from '../../tools/animforge/forge.mjs';
import { ALL } from '../../tools/animforge/clips/index.mjs';

const read = (p) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const J = JSON.parse(read('assets3d/anim/lr_clips.json'));

export const tests = [
  { name: 'animforge: the exported clips match the sources (node tools/animforge/build.mjs), small, listed in the manifest', fn() {
    const rig = buildRig(THREE, JSON.parse(read('assets3d/ubc/Superhero_Male_FullBody.gltf')));
    const F = createForge(THREE, rig);
    const fresh = encode(THREE, ALL.map((d) => F.bake(d)), { pelvisLen: rig.pelvisLen });
    eq(JSON.stringify(fresh), JSON.stringify(J), 'assets3d/anim/lr_clips.json is the build of tools/animforge/clips (re-run the build)');
    const bytes = fs.statSync(new URL('../../assets3d/anim/lr_clips.json', import.meta.url)).size;
    assert(bytes < 200000, `the clip file stays small (${bytes} bytes)`);
    assert(JSON.parse(read('assets3d/manifest.json')).files.includes('anim/lr_clips.json'), 'preloaded with the rest of assets3d');
    assert(/anim\/lr_clips\.json/.test(read('assets3d/LICENSES.md')), 'its license line');
  } },
  { name: 'animforge: every clip decodes, loops close, the game\'s mapping names only clips that exist', fn() {
    const m = decodeClips(THREE, J, 0.95);
    eq(m.size, J.clips.length, 'all decode');
    for (const c of m.values()) {
      assert(c.duration > 0 && c.tracks.length >= 21, c.name + ' has tracks');
      for (const t of c.tracks) for (const v of t.values) assert(Number.isFinite(v), c.name + ' finite');
      if (c.userData.loop) for (const t of c.tracks) {
        if (t.times.length < 2) continue;
        const n = t.getValueSize(), a = t.values.slice(0, n), b = t.values.slice(-n);
        let d = 0; for (let i = 0; i < n; i++) d = Math.max(d, Math.abs(a[i] - b[i]));
        assert(d < 0.02, `${c.name} ${t.name} loops without a pop (${d.toFixed(4)})`);
      }
    }
    const names = new Set(m.keys());
    const want = [...Object.values(LR_COMBAT_IDLE), LR_SIT, LR_RIDE, 'LR_Sit_Down', 'LR_Jump', 'LR_Bow_Hold', 'LR_Shield_Raise', 'LR_Shield_Hold', 'LR_Shield_Impact',
      'LR_Wave', 'LR_Cheer', 'LR_Dance', 'LR_Emote_Bow', 'LR_Laugh', 'LR_TwoHand_Overhead', 'LR_Dagger_Stab', 'LR_Bow_Shot'];
    const a = {};
    for (const ab of [null, 'auto', 'warden_shield_bash', 'warden_sweeping_blow', 'warden_strike', 'inkblade_nick', 'inkblade_spill', 'inkblade_bleed_line']) for (const cls of ['warden', 'inkblade']) { const n = attackClipFor(cls, ab, a, 0); if (n) want.push(n); }
    for (let i = 0; i < 4; i++) want.push(attackClipFor('inkblade', 'auto', a, i * 0.5));
    for (const cls of ['wayfinder', 'mender', 'scribe']) for (const k of ['cast', 'channel']) want.push(castClipFor(cls, k));
    for (const cls of ['wayfinder', 'mender', 'scribe']) for (const f of [true, false]) want.push(releaseClipFor(cls, f));
    for (const r of [0, 1.6, -1.6, 3.1]) want.push(hitClipFor(r));
    for (const n of want) assert(names.has(n), 'clip exists: ' + n);
    eq([hitClipFor(0), hitClipFor(Math.PI), hitClipFor(Math.PI / 2), hitClipFor(-Math.PI / 2)].join(), 'LR_Hit_Front,LR_Hit_Back,LR_Hit_Left,LR_Hit_Right', 'hit sides');
    const c = {};
    eq([10, 10.5, 11, 11.5, 20].map((t) => attackClipFor('inkblade', 'auto', c, t)).join(), 'LR_Dagger_Combo1,LR_Dagger_Combo2,LR_Dagger_Combo3,LR_Dagger_Combo1,LR_Dagger_Combo1', 'the 3-hit combo chains, and starts again after a pause');
  } },
  { name: 'animforge: idles keep the feet planted, every clip bakes without pops past the checker, root motion off', fn() {
    const rig = buildRig(THREE, JSON.parse(read('assets3d/ubc/Superhero_Male_FullBody.gltf')));
    const F = createForge(THREE, rig);
    for (const d of ALL) {
      const b = F.bake(d);
      if (d.loop && d.plant) assert(b.checks.slide < 0.005, `${d.name}: feet still (${b.checks.slide} m)`);
      if (d.loop) assert(b.checks.seam < 0.02, `${d.name}: the loop closes (${b.checks.seam})`);
      for (const f of b.frames) assert(Math.abs(f.p[0]) < 0.2 && Math.abs(f.p[1] - (d.additive ? 0 : 0.043)) < 0.35, `${d.name}: the hips never travel`);
    }
  } },
  { name: 'animforge: hooked in with fallbacks (loader joins the clips, ?lrclips=0 and a failed fetch keep today), no QAL assets', fn() {
    const loader = read('src/render3d/loader.js'), actors = read('src/render3d/actors.js'), em = read('src/render3d/emote_kit.js');
    assert(/lrclips=0/.test(loader) && /catch\(\(\) => null\)/.test(loader) && /if \(!m\.has\(k\)\)/.test(loader), 'loader: optional, never replaces a library clip');
    assert(/an\.play\(LR_COMBAT_IDLE\[cls\], \{ now \}\)\) return;/.test(actors), 'combat idle falls through to the library clip when ours is missing');
    assert(/if \(!an\.play\(LR_SIT/.test(actors), 'sit falls back');
    assert(/b\.emJumpOk\) return 'clip';/.test(em), 'jump falls back to the library hop');
    for (const f of fs.readdirSync(new URL('../../tools/animforge/clips/', import.meta.url))) assert(!/Fantasy Races|Bestiary/i.test(read('tools/animforge/clips/' + f)), 'no QAL or Bestiary source in ' + f);
  } },
];
