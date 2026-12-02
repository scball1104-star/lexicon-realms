// wayfix (2026-12-02): a new Wayfinder in Saffron Haven died 3 to 4 times in her first 10 minutes and never reached
// level 2 (rcfirst audit). The cause was the start realm, not the class: a Scribe or a Warden played the same way in
// Saffron died as often (2.5 to 2.7 a run in the sim), and a Wayfinder in the Rootbound did not die at all. Its first
// quest foe, the Sand Scorpion, was a normal foe with a venom sting on top, where the other realms' first foes are weak
// (src/data/saffron.js: now weak, its venom kept; Old Glasstail keeps its numbers). And the oasis pool sat across the
// town's only short road south, so the walk to that quest was 269 tiles west and round through the Glass Flats, where the
// same scorpions stand at levels 2 to 3 (tools/maps/zone_saffron.mjs: the road crosses the pool on a causeway).
// These tests hold every start realm to the same shape: a first quest foe that is weak or has no attack of its own, a
// short walk from the hub to it, and no foe of it at two levels over a new hero beside that walk.
import { buildContent } from '../../src/data/maps/index.js';
import { createWorld } from '../../src/sim/index.js';
import { cellAt } from '../../src/sim/collision.js';
import { WALK, LEDGE_DIR } from '../../src/sim/constants.js';

function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function eq(a, b, msg) { if (a !== b) throw new Error(`${msg}: ${JSON.stringify(a)} !== ${JSON.stringify(b)}`); }
let _c = null;
const content = () => _c || (_c = buildContent());

/** Shortest walk (4-way, tiles) from (sx, sy) to the nearest cell within r of (gx, gy); the path as a list of cells. */
function walk(zone, sx, sy, gx, gy, r) {
  const W = zone.w, H = zone.h, prev = new Int32Array(W * H).fill(-2);
  const ok = (x, y) => { const c = cellAt(zone, x, y); return c === WALK || !!LEDGE_DIR[c]; };
  const q = [sy * W + sx]; prev[q[0]] = -1;
  for (let i = 0; i < q.length; i++) {
    const x = q[i] % W, y = (q[i] / W) | 0;
    if (Math.hypot(x - gx, y - gy) <= r) { const out = []; for (let k = q[i]; k >= 0; k = prev[k]) out.push([k % W, (k / W) | 0]); return out.reverse(); }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const X = x + dx, Y = y + dy;
      if (X < 0 || Y < 0 || X >= W || Y >= H || prev[Y * W + X] !== -2 || !ok(X, Y)) continue;
      prev[Y * W + X] = q[i]; q.push(Y * W + X);
    }
  }
  return null;
}

/** Each start realm: its hub, its first kill quest's area (tiles) and foe, and the walk between them. */
function firstQuestWalks() {
  const c = content();
  return Object.entries(c.startRealms).map(([cls, R]) => {
    const q = Object.values(c.quests).find((x) => x.zone === R.zone && x.level === 1 && (x.objectives || []).some((o) => o.kind === 'kill'));
    const o = q.objectives.find((x) => x.kind === 'kill');
    const w = o.where[0], gx = w.x / 16, gy = w.y / 16, r = w.r / 16;
    const zone = c.zones[R.zone];
    const path = walk(zone, R.x, R.y, Math.round(gx), Math.round(gy), Math.max(2, r / 2));
    return { cls, zone, R, q, mob: o.mob, gx, gy, path, straight: Math.hypot(gx - R.x, gy - R.y) };
  });
}

export const tests = [
  {
    name: 'wayfix: every start realm\'s first kill quest foe is a weak foe, or a normal one with no attack of its own (the Sand Scorpion was normal with a venom sting)',
    fn() {
      const c = content();
      for (const f of firstQuestWalks()) {
        const t = c.mobs[f.mob];
        const kinds = Array.isArray(t.kind) ? t.kind : [t.kind];
        const hurts = (t.abilities || []).some((a) => {
          const ab = c.mobAbilities[a.id] || c.abilities[a.id];
          return ab && JSON.stringify(ab.effects || []).includes('"damage"');
        });
        assert(kinds.includes('weak') || (kinds.every((k) => k === 'normal' || k === 'armored') && !hurts),
          `${f.cls}: ${f.mob} is ${kinds.join('+')}${hurts ? ' with an attack of its own' : ''}`);
      }
      eq(c.mobs.sh_scorpion.kind, 'weak', 'the Sand Scorpion');
      // the venom stays: the scorpion is still the one first foe that poisons
      assert(JSON.stringify(c.mobAbilities.mob_r2_sting).includes('sand_venom'), 'Sand Venom');
    },
  },
  {
    name: 'wayfix: Old Glasstail, the scorpion rare, keeps a normal foe\'s numbers (350 health, 9 to 12 a hit)',
    fn() {
      const r = content().mobs.sh_rare_glasstail;
      eq(r.hp, 350, 'hp'); eq(r.damage.join('-'), '9-12', 'damage'); eq(r.attackSpeed, 2, 'attack speed');
    },
  },
  {
    name: 'wayfix: every start realm\'s first kill quest is a short walk from the hub (Saffron Haven: the south road crosses the oasis pool, not 269 tiles round by the Glass Flats)',
    fn() {
      for (const f of firstQuestWalks()) {
        assert(f.path, `${f.cls}: no walk from ${f.R.zone} ${f.R.x},${f.R.y} to ${f.q.id}`);
        const len = f.path.length - 1;
        // a road bends: up to 1.6x the straight line plus a little, never a loop round another area
        assert(len <= 1.6 * f.straight + 12, `${f.cls}: the walk to ${f.q.id} is ${len} tiles for ${Math.round(f.straight)} in a straight line`);
      }
    },
  },
  {
    name: 'wayfix: the walk to the first kill quest passes no spawn of that quest\'s foe at level 3 or more within 12 tiles (a level 3 Sand Scorpion takes about 80% of a level 1 hero)',
    fn() {
      for (const f of firstQuestWalks()) {
        for (const s of f.zone.spawns) {
          if (s.mob !== f.mob || (s.level || 1) < 3) continue;
          let d = 1e9;
          for (const [x, y] of f.path) d = Math.min(d, Math.hypot(x - s.x, y - s.y));
          assert(d >= 12, `${f.cls}: the walk to ${f.q.id} passes a level ${s.level} ${f.mob} at ${s.x},${s.y} (${d.toFixed(1)} tiles)`);
        }
      }
    },
  },
  {
    name: 'wayfix: in the sim a new Wayfinder walks straight south from Saffron Haven over the causeway to the Oasis Wells',
    fn() {
      const c = content();
      const R = c.startRealms.wayfinder;
      const w = createWorld({ seed: 7, content: c });
      const pid = w.addPlayer({ name: 'Ann', cls: 'wayfinder', zone: R.zone, x: 192, y: 214, lantern: { ...R.lantern }, home: { inn: R.home }, lanternStone: true, newHero: true });
      const p = w.get(pid);
      w.enqueue(pid, { t: 'move', dx: 0, dy: 1 });
      const ty = () => Math.floor((p.y - 1) / 256);
      for (let i = 0; i < 20 * 12 && ty() < 234; i++) w.step();
      assert(p.zone === 'saffron' && ty() >= 234, `the hero stopped at tile ${Math.floor(p.x / 256)},${ty()} (the pool at rows 220 to 228)`);
      // the causeway is the road's ground, walkable on both sides of it the pool stays water
      const z = c.zones.saffron;
      for (let y = 220; y <= 228; y++) for (let x = 191; x <= 193; x++) assert(z.collision[y][x] === WALK && z.ground[y][x] === '=', `causeway cell ${x},${y}`);
      assert(z.collision[224][186] === '~' && z.collision[224][197] === '~', 'the pool is still there either side of the causeway');
    },
  },
];
