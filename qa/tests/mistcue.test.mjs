// Lane mistcue (2026-12-24, verify_knock2 finding 1): at Tarn Hollow 15 Hollowfang waits "In the Mist" while either wolf
// pack lives (knock2, src/sim/dungeons.js `waits`), and a player got no clear cue: a spell at him said "You need a target
// for that." with him selected, and nothing marked him. Checked here: the snapshot's read-only `mist` flag (with how many
// pack foes still stand) on him only, gone when the mist lifts; a spell at him fails with the reason 'mist' (no mana
// spent), only for a misted boss (another untargetable foe still says 'target'); the log words for that reason and for a
// blow the mist turns away; the one-time lines (src/ui/mist_cue.js); the 3D MIST word's pixels. The mist rule itself is
// unchanged (qa/tests/knock2.test.mjs still checks it).
import { assert, eq } from './_helpers.mjs';
import { createWorld } from '../../src/sim/world.js';
import { buildContent } from '../../src/data/maps/index.js';
import { SUB, TILE } from '../../src/sim/constants.js';
import { eventLines } from '../../src/ui/eventlog.js';
import { createMistCue, mistLines, shortName } from '../../src/ui/mist_cue.js';
import { mistWordPixels } from '../../src/render3d/numbers3d.js';
import { buildViewModel } from '../../src/core/viewmodel.js';
import { buildHudModel } from '../../src/ui/uivm.js';

const C = buildContent();

/** A Scribe at 15 in her own Tarn Hollow copy, 2 tiles south of the Alpha, every ability known; the Alpha, his packs. */
function inTarn() {
  const w = createWorld({ seed: 2412, content: C });
  const id = w.addPlayer({ name: 'Ash', cls: 'scribe', level: 15 });
  w.learnAll(id);
  w.step();
  const p = w.get(id);
  const zid = w.internals.dungeons.enter(p, 'tarn_hollow');
  p.zone = zid; p.x = 22 * TILE + TILE / 2; p.y = 10 * TILE - SUB; p.dir = 'up';
  p.hpMax = 1e6; p.hp = 1e6;
  const hf = w.state.ents.find((e) => e.kind === 'mob' && e.zone === zid && e.template === 'hollowfang');
  const packs = hf.spawn.waits.slice();
  const pack = () => w.state.ents.filter((e) => e.kind === 'mob' && e.zone === zid && !e.dead && e.spawn && packs.includes(e.spawn.group));
  return { w, id, p, zid, hf, pack, K: w.internals.combat };
}
const snapOf = (w, id) => w.snapshot().entities.find((e) => e.id === id);
/** Cast `ability` at `target` now; this tick's cast_fail for her (or null) and whether a cast began. */
function castAt(w, p, ability, target) {
  p.gcdUntil = 0; p.cd = {}; p.cast = null;
  w.enqueue(p.id, { t: 'cast', ability, target });
  const ev = w.step();
  return { fail: ev.find((e) => e.type === 'cast_fail' && e.src === p.id) || null, began: ev.some((e) => e.type === 'cast_start' && e.src === p.id) || !!p.cast };
}

export const tests = [
  {
    name: 'mistcue: the snapshot marks the misted Alpha (mist.left = his pack foes still standing), nobody else, and drops it when the mist lifts',
    fn() {
      const { w, p, hf, pack, K } = inTarn();
      const n0 = pack().length;
      assert(n0 > 0, 'his packs stand');
      const s0 = snapOf(w, hf.id);
      assert(s0.mist && typeof s0.mist === 'object', 'the Alpha carries `mist`');
      eq(s0.mist.left, n0, 'left = every living foe of his two packs');
      const others = w.snapshot().entities.filter((e) => e.id !== hf.id && e.mist !== undefined);
      eq(others.length, 0, `no other entity carries mist (${others.map((e) => e.template || e.kind).join(', ')})`);
      K.kill(pack()[0], p);
      eq(snapOf(w, hf.id).mist.left, n0 - 1, 'one pack foe down: one fewer');
      for (const o of pack()) K.kill(o, p);
      eq(snapOf(w, hf.id).mist.left, 0, 'all down, before the once-a-second check: still misted, none left');
      for (let i = 0; i < 25; i++) w.step();
      eq(hf.spawn.waits, undefined, 'the mist lifted (the rule, unchanged)');
      eq(snapOf(w, hf.id).mist, undefined, 'and the snapshot no longer marks him');
    },
  },
  {
    name: 'mistcue: a spell at the misted Alpha fails with reason "mist", spends nothing, and casts once the mist lifts',
    fn() {
      const { w, p, hf, pack, K } = inTarn();
      const res0 = p.res ? p.res.cur : null;
      const r = castAt(w, p, 'scribe_inkbolt', hf.id);
      assert(r.fail, 'the cast is refused');
      eq(r.fail.reason, 'mist', 'with the mist reason, not "target"');
      assert(!r.began, 'no cast began');
      if (res0 != null) eq(p.res.cur >= res0, true, 'no ink spent');
      eq(hf.hp, hf.hpMax, 'he is untouched');
      for (const o of pack()) K.kill(o, p);
      for (let i = 0; i < 25; i++) w.step();
      const r2 = castAt(w, p, 'scribe_inkbolt', hf.id);
      assert(!r2.fail || r2.fail.reason !== 'mist', `after the lift no mist refusal (${r2.fail && r2.fail.reason})`);
      assert(r2.began, 'the Inkbolt begins');
    },
  },
  {
    name: 'mistcue: another untargetable foe (not waiting in the mist) still fails with "target"; no target still fails with "target"',
    fn() {
      const { w, p, pack } = inTarn();
      const wolf = pack()[0];
      wolf.x = p.x + 3 * TILE; wolf.y = p.y;
      wolf.auras.push({ id: 'test_veil', src: wolf.id, stacks: 1, startTick: w.tick, until: null, nextTick: null, absorb: 0, data: {},
        def: { id: 'test_veil', name: 'Veil', icon: 'icon_feather', kind: 'buff', flags: ['untargetable'] } });
      eq(castAt(w, p, 'scribe_inkbolt', wolf.id).fail.reason, 'target', 'an untargetable pack wolf: the old reason');
      eq(castAt(w, p, 'scribe_inkbolt', null).fail.reason, 'target', 'nothing selected: the old reason');
    },
  },
  {
    name: 'mistcue: the log words: the mist refusal names the mist (not "You need a target"), a blow the mist turns away says so',
    fn() {
      const me = 7, boss = 9, nameOf = (id) => (id === boss ? 'Hollowfang, Alpha of the Mist' : `#${id}`);
      const fail = eventLines({ type: 'cast_fail', src: me, ability: 'scribe_inkbolt', reason: 'mist' }, { me, nameOf });
      eq(fail.length, 1, 'one line');
      eq(fail[0].text, mistLines.failLine, 'the mist words');
      assert(!/need a target/.test(fail[0].text), 'not "You need a target for that."');
      eq(eventLines({ type: 'cast_fail', src: me, reason: 'target' }, { me, nameOf })[0].text, 'You need a target for that.', 'the old reason keeps its words');
      const hit = { type: 'damage', src: me, dst: boss, ability: null, amount: 0, result: 'immune' };
      eq(eventLines(hit, { me, nameOf, isMist: (id) => id === boss })[0].text, 'Your attack is lost in the mist around Hollowfang, Alpha of the Mist.', 'misted: the mist line');
      eq(eventLines(hit, { me, nameOf })[0].text, 'Your attack fails against Hollowfang, Alpha of the Mist.', 'not misted (or no isMist given): as before');
    },
  },
  {
    name: 'mistcue: the one-time lines: the first blocked blow or spell tells once per boss; the lift is told once, only in his place',
    fn() {
      const me = 1, boss = 2;
      const snap = (mist, zone = 'tarn#1', target = boss) => ({ entities: [{ id: me, kind: 'player', zone: 'tarn#1', target },
        { id: boss, kind: 'mob', zone, template: 'hollowfang', name: 'Hollowfang, Alpha of the Mist', dead: false, ...(mist ? { mist: { left: 5 } } : {}) }] });
      const cue = createMistCue();
      eq(cue.snap(snap(true), me).length, 0, 'misted: nothing to tell yet');
      assert(cue.isMist(boss, snap(true)) && !cue.isMist(boss, snap(false)), 'isMist reads the flag');
      const first = cue.event({ type: 'damage', src: me, dst: boss, result: 'immune' }, me, snap(true));
      assert(first && first.kind === 'first' && first.left === 5, 'the first turned-away blow is told');
      eq(mistLines.first(first), 'The mist shields Hollowfang. Slay his wolves first.', 'in these words');
      eq(cue.event({ type: 'damage', src: me, dst: boss, result: 'immune' }, me, snap(true)), null, 'once');
      eq(cue.event({ type: 'cast_fail', src: me, reason: 'mist' }, me, snap(true)), null, 'a refused spell after it: not told again');
      const cue2 = createMistCue();
      assert(cue2.event({ type: 'cast_fail', src: me, reason: 'mist' }, me, snap(true)), 'a refused spell first is told too (his id from my target)');
      eq(cue2.event({ type: 'damage', src: 5, dst: boss, result: 'immune' }, me, snap(true)), null, 'a friend\'s blow is not mine');
      const lift = cue.snap(snap(false), me);
      eq(lift.length, 1, 'the mist lifts: told');
      eq(lift[0].short, 'Hollowfang', 'by his short name');
      eq(cue.snap(snap(false), me).length, 0, 'once');
      const cue3 = createMistCue();
      cue3.snap(snap(true), me);
      eq(cue3.snap({ entities: [{ id: me, kind: 'player', zone: 'moor' }] }, me).length, 0, 'left the place: no lift line');
      eq(shortName('Hollowfang, Alpha of the Mist'), 'Hollowfang', 'short name');
    },
  },
  {
    name: 'mistcue: the HUD model\'s target (both HUDs draw from it) carries the mist while he is misted, and not after',
    fn() {
      const { w, id, p, hf, pack, K } = inTarn();
      p.target = hf.id;
      const tgt = () => { const snap = w.snapshot(); return buildHudModel(buildViewModel(snap, id, { zoneNames: C.zoneNames }), snap, { zoneNames: C.zoneNames }).target; };
      const t0 = tgt();
      assert(t0 && t0.id === hf.id, 'he is the target');
      assert(t0.mist && t0.mist.left === pack().length, `the target carries mist.left (${JSON.stringify(t0.mist)})`);
      for (const o of pack()) K.kill(o, p);
      for (let i = 0; i < 25; i++) w.step();
      eq(tgt().mist, null, 'the mist lifted: the frame is plain again');
    },
  },
  {
    name: 'mistcue: the 3D MIST word is 11 px high like MISS and IMMUNE, every pixel inside with room for its outline',
    fn() {
      const { w, h, px } = mistWordPixels();
      eq(h, 11, 'height');
      assert(w >= 20 && w <= 40, `width ${w}`);
      assert(px.length > 40, 'four letters of pixels');
      assert(px.every(([x, y]) => x >= 1 && y >= 1 && x <= w - 2 && y <= h - 2), 'one px clear on every side for the ink outline');
    },
  },
];
