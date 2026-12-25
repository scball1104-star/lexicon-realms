// Lane knock2 (BACKLOG 222, Peyton 2026-12-22): a foe's knockback "threw him halfway across the map". A wolf's Lunge throws
// the hero 4 tiles back, and a pack lunging in a row passed her along (three wolves, about 12 tiles). src/sim/combat.js
// shoveHero now gives every foe's shove of a hero one budget: FOE_SHOVE_MAX (64 px, one Lunge) in FOE_SHOVE_WINDOW (5 s)
// from the first. Checked here, in a Tarn Hollow copy: five Lunges in a row move her 4 tiles at most; one Lunge alone is
// unchanged; a Lunge after the window throws her in full again; a throw stops at a wall and at the exit join; a big foe
// knockback is cut to the cap; the hero's own knockback on a foe is not capped. And Tarn Hollow's Hollowfang (dungeons.js
// `waits`): with no throw to carry a hero down the corridor, his packs are fought in the shrine room, so he waits in the
// mist while they live (no hits, no pulls, not even a packmate's call) and, after, fights only when struck.
// knock3 (BACKLOG 234, 2026-12-24) replaced the budget: a foe's ability never moves a hero (qa/tests/knock3.test.mjs). The
// throw checks below now expect 0 px where they expected the 64 px cap; the wall, join and Hollowfang checks are unchanged.
import { assert, eq } from './_helpers.mjs';
import { createWorld } from '../../src/sim/world.js';
import { buildContent } from '../../src/data/maps/index.js';
import { SUB, TILE } from '../../src/sim/constants.js';
import { feetTile, inJoin } from '../../src/sim/collision.js';

const C = buildContent();
const CAP = 64;   // px, FOE_SHOVE_MAX in src/sim/combat.js

/** A hero at 15 in her own Tarn Hollow copy at (tx, ty), facing `dir`, too tough to die here; the copy's wolves. */
function inTarn(tx, ty, dir) {
  const w = createWorld({ seed: 222, content: C });
  const id = w.addPlayer({ name: 'Ash', cls: 'scribe', level: 15 });
  w.step();
  const p = w.get(id);
  const zid = w.internals.dungeons.enter(p, 'tarn_hollow');
  p.zone = zid; p.x = tx * TILE + TILE / 2; p.y = (ty + 1) * TILE - SUB; p.dir = dir;
  p.hpMax = 1e6; p.hp = 1e6;
  const wolves = w.state.ents.filter((e) => e.kind === 'mob' && e.zone === zid && e.template === 'hollow_wolf');
  return { w, p, zid, wolves, K: w.internals.combat };
}
const LUNGE = C.mobAbilities.mob_wolf_lunge;
const lungeMove = LUNGE.effects.filter((fx) => fx.type === 'move');
const px = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / SUB;
/** Run `n` ticks; the farthest she got from `from` (px). */
function farthest(w, p, from, n) { let far = px(p, from); for (let i = 0; i < n; i++) { w.step(); far = Math.max(far, px(p, from)); } return far; }

export const tests = [
  {
    name: 'knock2: the Lunge data is unchanged (a leap with no `to`, 4 tiles); knock3 makes it a cast pushback, not a throw',
    fn() {
      eq(lungeMove.length, 1, 'Lunge has one move effect');
      eq(lungeMove[0].kind, 'leap', 'a leap');
      eq(lungeMove[0].to, undefined, 'no `to`: the target (the hero) is moved');
      eq(lungeMove[0].distance, CAP, 'one Lunge is exactly the cap');
    },
  },
  {
    name: 'knock2: five wolves lunging in a row do not move her at all (open shrine floor); nor does one Lunge alone (knock3)',
    fn() {
      const { w, p, wolves, K } = inTarn(22, 12, 'right');
      assert(wolves.length >= 5, `five hollow wolves in the copy (${wolves.length})`);
      const at = { x: p.x, y: p.y };
      K.runEffects(wolves[0], lungeMove, { target: p, ab: LUNGE });
      const one = farthest(w, p, at, 6);
      eq(one, 0, 'knock3: the first Lunge does not throw her (px)');
      let far = one;
      for (const wolf of wolves.slice(1, 5)) { K.runEffects(wolf, lungeMove, { target: p, ab: LUNGE }); far = Math.max(far, farthest(w, p, at, 6)); }
      far = Math.max(far, farthest(w, p, at, 20));
      eq(far, 0, `knock3: five Lunges within 2 s moved her 0 px (knock2 cap ${CAP}; before knock2 about 4 x 64)`);
      assert(!p.forced, 'no throw left running');
    },
  },
  {
    name: 'knock2: a Lunge after knock2\'s 5 s window does not throw her either (knock3: no foe throws a hero)',
    fn() {
      const { w, p, wolves, K } = inTarn(22, 12, 'right');
      K.runEffects(wolves[0], lungeMove, { target: p, ab: LUNGE });
      for (let i = 0; i < 20; i++) w.step();
      K.runEffects(wolves[1], lungeMove, { target: p, ab: LUNGE });
      assert(!p.forced, 'a second Lunge 1 s later does not move her');
      for (let i = 0; i < 90; i++) w.step();   // 5.5 s after the first
      const at = { x: p.x, y: p.y };
      K.runEffects(wolves[2], lungeMove, { target: p, ab: LUNGE });
      const moved = farthest(w, p, at, 10);
      eq(moved, 0, 'knock3: the Lunge after the window moved her (px)');
    },
  },
  {
    name: 'knock2: a throw toward a wall stops at the wall (she stays on the floor, short of the throw)',
    fn() {
      // the shrine room's west wall: floor from tile x 6; she stands on tile 7 facing east, so a Lunge throws her west
      const { w, p, wolves, K } = inTarn(7, 12, 'right');
      const at = { x: p.x, y: p.y }, Z = C.zones[p.zone] || w.internals.zoneOf(p);
      for (const wolf of wolves.slice(0, 3)) { K.runEffects(wolf, lungeMove, { target: p, ab: LUNGE }); for (let i = 0; i < 6; i++) w.step(); }
      for (let i = 0; i < 20; i++) w.step();
      const [tx, ty] = feetTile(p);
      eq((Z.collision[ty] || '')[tx], '.', `her feet are on the floor (tile ${tx},${ty})`);
      assert(tx >= 6, `she is not inside the west wall (tile x ${tx})`);
      assert(w.internals.boxFree(Z, p.x, p.y), 'her box is free where she stopped');
      assert(at.x - p.x < CAP * SUB, `the wall stopped her short of the 64 px throw (moved ${((at.x - p.x) / SUB).toFixed(1)} px)`);
      eq(Math.round(p.y), Math.round(at.y), 'a straight throw into the wall does not slide her along it');
    },
  },
  {
    name: 'knock2: a pack lunging her toward the exit join stops at it; she stays in her copy',
    fn() {
      const { w, p, zid, wolves, K } = inTarn(21, 29, 'up');   // 2 tiles north of the only exit join (21-22, 31); she faces north, the throws go south
      const evs = [];
      for (const wolf of wolves.slice(0, 5)) { K.runEffects(wolf, lungeMove, { target: p, ab: LUNGE }); for (let i = 0; i < 6; i++) evs.push(...w.step()); }
      for (let i = 0; i < 20; i++) evs.push(...w.step());
      eq(evs.filter((e) => e.type === 'zone' && e.id === p.id).length, 0, 'no zone change');
      eq(p.zone, zid, 'still in her Tarn Hollow copy');
      eq(inJoin(C.zones[zid] || w.internals.zoneOf(p), ...feetTile(p)), null, 'her feet are not in the join');
    },
  },
  {
    name: 'knock2: a 160 px foe knockback does not move her (knock3); the hero\'s own knockback on a foe runs in full',
    fn() {
      const { w, p, wolves, K } = inTarn(22, 6, 'down');
      const big = [{ type: 'move', kind: 'knockback', distance: 160, speed: 400 }];
      const wolf = wolves[0];
      wolf.x = p.x; wolf.y = p.y - 2 * TILE;   // north of her: the knockback goes south, onto the open floor
      const at = { x: p.x, y: p.y };
      K.runEffects(wolf, big, { target: p });
      const moved = farthest(w, p, at, 20);
      eq(moved, 0, 'knock3: a 160 px foe knockback moved her (px; knock2 cut it to 64)');
      // the other way round: her knockback on a wolf runs its full distance
      const foe = wolves[1];
      foe.x = p.x; foe.y = p.y + 2 * TILE; foe.forced = null;
      const f0 = { x: foe.x, y: foe.y };
      K.runEffects(p, [{ type: 'move', kind: 'knockback', distance: 96, speed: 400 }], { target: foe });
      assert(foe.forced, 'the wolf is knocked back');
      let fmax = 0;
      for (let i = 0; i < 20; i++) { w.step(); fmax = Math.max(fmax, px(foe, f0)); }
      assert(fmax >= 90, `her 96 px knockback moved the wolf ${fmax.toFixed(1)} px (not capped)`);
    },
  },
  {
    name: 'knock2: Hollowfang waits in the mist while his packs live (no hit, no sight, no packmate call), then fights only when struck',
    fn() {
      const { w, p, zid, wolves, K } = inTarn(22, 9, 'up');   // 2 tiles south of the Alpha at the shrine
      const hf = w.state.ents.find((e) => e.kind === 'mob' && e.zone === zid && e.template === 'hollowfang');
      assert(hf && hf.spawn.waits, 'Hollowfang waits for his packs');
      const hp0 = hf.hp;
      for (let i = 0; i < 40; i++) w.step();
      assert(!hf.threat[p.id], 'he does not notice her beside him');
      eq(K.dealDamage(p, hf, 50, { school: 'physical' }), null, 'a hit on him does nothing');
      eq(hf.hp, hp0, 'no damage');
      const wolf = wolves[0];
      wolf.x = hf.x + 16 * SUB; wolf.y = hf.y;   // a packmate right beside him is pulled: its call does not reach him
      w.internals.ai.engage(wolf, p);
      for (let i = 0; i < 20; i++) w.step();
      assert(wolf.threat[p.id], 'the wolf fights her');
      assert(!hf.threat[p.id] && hf.ai.mode !== 'combat', 'Hollowfang stays out of it');
      for (const o of wolves) if (!o.dead) K.kill(o, p);
      const evs = [];
      for (let i = 0; i < 25; i++) evs.push(...w.step());
      eq(hf.spawn.waits, undefined, 'both packs dead: he steps out of the mist');
      assert(evs.some((e) => e.type === 'yell' && e.id === hf.id), 'with a line');
      for (let i = 0; i < 40; i++) w.step();
      assert(!hf.threat[p.id], 'he still does not come for her on his own (she stands 2 tiles off)');
      K.dealDamage(p, hf, 50, { school: 'physical' });
      for (let i = 0; i < 5; i++) w.step();
      assert(hf.hp < hp0, 'now a hit lands');
      assert(hf.threat[p.id] && hf.ai.mode === 'combat', 'and he fights her');
    },
  },
];
