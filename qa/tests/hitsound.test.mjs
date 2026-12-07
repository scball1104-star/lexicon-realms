// hitsound lane (backlog 41, Scott 2026-12-06 "yes, queue the hit sound fix"): in 3D a hero's own weapon blow sound
// waits MELEE_LEAD s, the same time fx3d.js holds that blow's impact flash and flinch for the blade. 2D, spells, DoT
// ticks, blocks, foes hitting the hero and friends' hits play at once, as before. MELEE_LEAD lives once, in
// src/render3d/feel_recipes.js; the hold queue (sfx_table.js) drops a held sound once late, in another zone, or cleared.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { blowDelay, createHeldSounds, HELD_STALE_MS, soundsFor } from '../../src/audio/sfx_table.js';
import { MELEE_LEAD, heroBlow } from '../../src/render3d/feel_recipes.js';
import { buildContent } from '../../src/data/maps/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const content = buildContent();
const ME = 1, FRIEND = 2, FOE = 9;
const dmg = (extra) => ({ type: 'damage', src: ME, dst: FOE, ability: 'auto', school: 'physical', result: 'hit', amount: 10, ...extra });
const ctx3d = (cls) => ({ me: ME, cls, lead: MELEE_LEAD, blow: heroBlow, abilities: content.abilities });
const ctx2d = (cls) => ({ me: ME, cls, lead: 0, blow: null, abilities: content.abilities });

// every own hit the table can sound: [cls, event extra, the sound it makes, is it a weapon blow]
const CASES = [
  ['warden', {}, 'sword_slash', true],
  ['warden', { crit: true }, 'crit', true],
  ['warden', { ability: 'warden_strike' }, 'sword_slash', true],
  ['warden', { ability: 'warden_shield_bash' }, 'hit_heavy', true],
  ['warden', { ability: 'warden_sweeping_blow', crit: true }, 'crit', true],
  ['inkblade', {}, 'sword_slash', true],
  ['inkblade', { ability: 'inkblade_spill' }, 'hit_heavy', true],
  ['inkblade', { ability: 'inkblade_nick', crit: true }, 'crit', true],
  ['mender', {}, 'staff_hit', true],
  ['scribe', {}, 'staff_hit', true],
  ['mender', { ability: 'mender_brand', school: 'light' }, 'fire', false],
  ['mender', { ability: 'mender_kindle', school: 'light' }, 'fire', false],
  ['scribe', { ability: 'scribe_inkbolt', school: 'ink' }, 'ink_gurgle', false],
  ['scribe', { ability: 'scribe_scrawl', school: 'ink', crit: true }, 'crit', false],
  ['wayfinder', {}, 'hit_light', false],
  ['wayfinder', { ability: 'wayfinder_aimed_shot' }, 'hit_heavy', false],
];

// fx3d.js in node: its FX kit paints an atlas on a canvas, so a do-nothing 2D context stands in for this test only
async function withFx3d(fn) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const ctx2 = new Proxy({}, {
    get: (t, k) => (k in t ? t[k] : /^create(Radial|Linear)Gradient$/.test(String(k)) ? () => ({ addColorStop() {} })
      : k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : () => {}),
    set: (t, k, v) => { t[k] = v; return true; },
  });
  if (!had) globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ctx2 }) };
  try {
    const THREE = await import('../../src/vendor/three/three.module.min.js');
    const { createFx3d } = await import('../../src/render3d/fx3d.js');
    return await fn(THREE, createFx3d);
  } finally { if (!had) delete globalThis.document; }
}

export const tests = [
  {
    name: 'hitsound: own weapon blows (and their crit and heavy sounds) wait MELEE_LEAD in 3D, the sound itself unchanged',
    fn() {
      eq(MELEE_LEAD, 0.17, 'the lead the 3D impact uses');
      for (const [cls, extra, sound, blow] of CASES) {
        const ev = dmg(extra);
        const tag = `${cls} ${ev.ability}${ev.crit ? ' crit' : ''}`;
        eq(soundsFor(ev, { me: ME, cls }).map((s) => s.id).join(), sound, `${tag}: same sound as before`);
        eq(blowDelay(ev, ctx3d(cls)), blow ? MELEE_LEAD : 0, `${tag}: 3D delay`);
        eq(blowDelay(ev, ctx2d(cls)), 0, `${tag}: 2D plays at once`);
      }
    },
  },
  {
    name: 'hitsound: blocks, immune, DoT ticks, foes hitting the hero, friends and other events play at once in 3D',
    fn() {
      const c = ctx3d('warden');
      eq(blowDelay(dmg({ result: 'block', amount: 2 }), c), 0, 'my blow blocked: defend at once');
      eq(blowDelay(dmg({ result: 'immune', amount: 0 }), c), 0, 'immune');
      eq(blowDelay(dmg({ ability: 'inkblade_bleed_line', periodic: true, amount: 2 }), ctx3d('inkblade')), 0, 'DoT tick');
      eq(blowDelay(dmg({ src: FOE, dst: ME }), c), 0, 'a foe hits me');
      eq(blowDelay(dmg({ src: FOE, dst: ME, result: 'block' }), c), 0, 'I block a foe');
      eq(blowDelay(dmg({ src: FRIEND }), c), 0, "a friend's blow");
      eq(blowDelay(dmg({ dst: ME }), c), 0, 'my own splash on me');
      for (const type of ['heal', 'cast_start', 'projectile', 'death', 'loot', 'aura_add'])
        eq(blowDelay({ type, src: ME, id: ME, dst: FOE, ability: 'auto' }, c), 0, type);
      eq(blowDelay(dmg({}), { ...c, me: null }), 0, 'no hero yet');
      eq(blowDelay(dmg({}), { ...c, lead: MELEE_LEAD, blow: null }), 0, '3D asked but the rule never loaded: at once');
    },
  },
  {
    name: 'hitsound: the sound waits exactly as long as fx3d.js waits for the flinch (same rule, same constant)',
    async fn() {
      await withFx3d(async (THREE, createFx3d) => {
        for (const [cls, extra] of CASES) {
          const who = (id) => (id === ME ? { kind: 'player', cls, height: 1.7 } : { kind: 'mob', rank: 'normal', height: 1.7 });
          const F = createFx3d(new THREE.Scene(), { who, abilities: content.abilities });
          const at = () => new THREE.Vector3(0, 1, 0);
          const ev = dmg(extra), t0 = 10;
          F.feed([ev], t0, ME, at);
          // the frames the game draws; the flinch time fx3d sets is t0 (at once) or t0 + MELEE_LEAD (with the blade)
          let hurt = F.hints(FOE) ? F.hints(FOE).hurtT0 : undefined;
          for (let t = t0; hurt == null && t < t0 + 1; t += 1 / 60) { F.update(1 / 60, t, at, null); hurt = F.hints(FOE) && F.hints(FOE).hurtT0; }
          const lag = +(hurt - t0).toFixed(4);
          eq(lag, blowDelay(ev, ctx3d(cls)), `${cls} ${ev.ability}${ev.crit ? ' crit' : ''}: sound lag = flinch lag`);
        }
      });
    },
  },
  {
    name: 'hitsound: the hold queue plays on time, drops late sounds (pause, hidden tab), other-zone sounds and on clear',
    fn() {
      const H = createHeldSounds();
      const a = dmg({}), b = dmg({ crit: true });
      H.hold(a, MELEE_LEAD, 1000, 'world');
      H.hold(b, MELEE_LEAD, 1050, 'world');
      eq(H.due(1100, 'world').length, 0, 'not yet');
      eq(H.size, 2, 'both still held');
      const first = H.due(1170, 'world');
      eq(first.length, 1, 'the first is due at +170 ms'); assert(first[0] === a, 'the same event object');
      eq(H.due(1220, 'world')[0], b, 'then the second');
      eq(H.size, 0);
      // a paused loop or a hidden tab: no frames; on the next frame the blow is long over: dropped, not played late
      H.hold(a, MELEE_LEAD, 2000, 'world');
      eq(H.due(2000 + 170 + HELD_STALE_MS + 1, 'world').length, 0, 'too late: dropped');
      eq(H.size, 0, 'and gone');
      H.hold(a, MELEE_LEAD, 3000, 'world');
      eq(H.due(3000 + 170 + HELD_STALE_MS, 'world').length, 1, 'a slow frame inside the stale window still plays');
      // the hero left the zone (a door, a hearth, a portal) before the blade landed
      H.hold(a, MELEE_LEAD, 4000, 'world');
      eq(H.due(4100, 'barrow_thirteenth').length, 0, 'another zone: nothing');
      eq(H.size, 0, 'dropped at once');
      H.hold(a, MELEE_LEAD, 5000, 'world');
      H.clear();
      eq(H.due(5200, 'world').length, 0, 'cleared (died, quit, replay)');
    },
  },
  {
    name: 'hitsound: MELEE_LEAD is shared, not copied; main.js gates the hold on the 3D renderer',
    fn() {
      const fx3d = read('src/render3d/fx3d.js'), main = read('src/main.js'), sfx = read('src/audio/sfx_table.js');
      assert(!/const\s+MELEE_LEAD\s*=/.test(fx3d), 'fx3d.js no longer keeps its own MELEE_LEAD');
      assert(/MELEE_LEAD, heroBlow \} from '\.\/feel_recipes\.js'/.test(fx3d), 'fx3d.js imports MELEE_LEAD and heroBlow');
      assert(!/0\.17\b/.test(fx3d) && !/0\.17\b/.test(sfx), 'no copied 0.17 in fx3d.js or sfx_table.js');
      assert(/m\.MELEE_LEAD/.test(main) && /import\('\.\/render3d\/feel_recipes\.js'\)/.test(main), 'main.js reads MELEE_LEAD from feel_recipes.js');
      assert(!/0\.17\b/.test(main), 'no copied 0.17 in main.js');
      assert(/if \(renderer\.is3d\) import\('\.\/render3d\/feel_recipes\.js'\)/.test(main), 'the rule loads only with the 3D renderer');
      assert(/blowRule && renderer\.is3d && renderer\.stageOk !== false/.test(main), 'the hold needs 3D up (a fall back to 2D plays at once)');
      assert(/heldSounds\.due\(nowMs, me\.zone\)/.test(main) && /heldSounds\.clear\(\)/.test(main), 'render() flushes by zone and clears');
    },
  },
];
