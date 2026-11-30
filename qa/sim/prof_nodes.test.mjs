// Gather nodes in the 20 to 30 lands (lane nodes, 2026-11-29): Lampsilver and Inkthorn (skill 90) in Larchhill (20 to
// 25), Embersteel and Moorstar (120) in Drovers' Reach (25 to 30). Before this, those four nodes stood nowhere, so Mining
// and Herbalism could not be levelled from 135 to 150 at all (and 90 to 135 only green, off the Moor's 60 nodes), and
// Smithing, Alchemy and Inscription had no makeable trainer recipe from about 100 to 150. The points come from
// tools/prof/place_nodes.mjs (per named place in these big zones).
import { assert, eq } from './_fixtures.mjs';
import { createWorld } from '../../src/sim/index.js';
import { spotFree } from '../../src/sim/collision.js';
import { buildContent } from '../../src/data/maps/index.js';
import { NODE_AREAS, NODE_KINDS, RANKS, nodeColor, recipeColor } from '../../src/data/professions.js';
import { reach } from '../../tools/maps/kit.mjs';

let _C = null;
const content = () => _C || (_C = buildContent());
const world = (seed = 5) => createWorld({ seed, content: content() });
const run = (w, n) => { const all = []; for (let i = 0; i < n; i++) all.push(...w.step()); return all; };
const nodes = (w, pred = () => true) => w.state.ents.filter((e) => e.kind === 'object' && e.node && e.node.gather && pred(e));
const standBy = (p, e) => { p.x = e.x - 10 * 16; p.y = e.y; };
const NEW = [['larchhill', 'lampsilver_vein', 'inkthorn', [20, 25]], ['drovers_reach', 'embersteel_vein', 'moorstar', [25, 30]]];
const HERB_GROUND = new Set(['grass', 'tallgrass', 'moss', 'x1_moor_turf', 'x1_heath', 'x1_bracken']);
const ORE_GROUND = new Set([...HERB_GROUND, 'x1_drystone', 'x1_peat']);
const GROWS = (C, kind) => Object.values(C.professions.pools).filter((p) => p.points.length).map((p) => ({ pool: p, K: C.professions.nodes[p.node] })).filter((x) => !kind || x.K.prof === kind);
// the skill a foe of level L asks of a skinner, (L - 4) x 5: the same yardstick for "a node of fitting level"
const bandSkill = (L) => Math.max(1, (L - 4) * 5);
// The Keeper band (stage 3, cap 45): the skinner's yardstick tops out at (45 - 4) x 5 = 205, but the Keeper rank asks 225
// to 300 of a hero at 45. Its nodes start at the Grandmaster cap (225: a Grandmaster gathers them, the skill climbs once
// Keeper is trained at 45), so a zone whose top foes are within 5 of the Keeper's level may ask up to that cap. Every
// zone under 40 keeps the plain yardstick; a node over 225 still fails anywhere.
const KEEPER = RANKS.find((r) => r.id === 'keeper'), GM = RANKS[RANKS.indexOf(KEEPER) - 1];
const topSkill = (L) => Math.max(bandSkill(L) + 15, L >= KEEPER.level - 5 ? GM.cap : 0);

export const tests = [
  {
    name: 'data: every Mining and Herbalism node kind grows somewhere, in a zone whose foes fit its skill (Lampsilver and Inkthorn in Larchhill, Embersteel and Moorstar in Drovers\' Reach)',
    fn() {
      const C = content(), P = C.professions;
      for (const [zone, ore, herb, lv] of NEW) {
        const a = NODE_AREAS[zone];
        assert(a && a.zone === zone && a.ore === ore && a.herb === herb, `${zone} grows ${ore} and ${herb}`);
        eq(String(C.zones[zone].levels), String(lv), `${zone} levels`);
        assert(a.level >= lv[0] && a.level <= lv[1], `${zone} node level in the zone's band`);
        for (const kind of ['ore', 'herb']) {
          const pool = P.pools[`${zone}:${kind}`];
          assert(pool && pool.zone === zone && pool.points.length >= 60, `${zone} ${kind}: a pool of 60 or more points`);
        }
      }
      // every node kind of the two gathering crafts has a pool, and the pool's zone has foes of fitting level
      const foes = {};
      for (const s of [...C.spawns, ...(C.nightSpawns || [])]) {
        const m = s.mob && C.mobs[s.mob];
        if (!m) continue;
        const l = s.level ?? m.level, [a, b] = Array.isArray(l) ? l : [l, l];
        const f = (foes[s.zone] ||= [99, 0]);
        f[0] = Math.min(f[0], a); f[1] = Math.max(f[1], b);
      }
      for (const K of Object.values(NODE_KINDS).filter((k) => k.prof === 'mining' || k.prof === 'herbalism')) {
        const at = GROWS(C).filter((x) => x.K.id === K.id);
        assert(at.length, `${K.name} (${K.skill}) grows nowhere`);
        for (const { pool } of at) {
          const f = foes[pool.zone];
          assert(f, `${K.name}: no foes in ${pool.zone}`);
          // a world pool: the area's own level stands in for its foes (the world zone holds every region)
          const lo = pool.zone === C.worldId ? pool.level - 3 : f[0], hi = pool.zone === C.worldId ? pool.level + 3 : f[1];
          assert(K.skill <= topSkill(hi) && K.skill >= bandSkill(lo) - 15, `${K.name} (${K.skill}) in ${pool.zone} (foes ${lo} to ${hi}) does not fit`);
        }
      }
    },
  },
  {
    name: 'data: the new points stand on open, walkable ground reached from the arrival, in a named place (not the safe town), clear of doors, joins, people and water, and spread out',
    fn() {
      const C = content();
      for (const [zone] of NEW) {
        const Z = C.zones[zone];
        const seen = reach(Z, Z.arrival[0], Z.arrival[1]);
        const walk = (x, y) => Z.collision[y] && Z.collision[y][x] === '.';
        const people = [...C.spawns, ...(C.nightSpawns || [])].filter((s) => s.zone === zone && s.npc);
        const places = (Z.areas || []).filter((a) => !a.safe);
        const safe = (Z.areas || []).filter((a) => a.safe);
        const inside = (a, x, y) => x >= a.x && y >= a.y && x < a.x + a.w && y < a.y + a.h;
        const pools = { ore: C.professions.pools[`${zone}:ore`].points, herb: C.professions.pools[`${zone}:herb`].points };
        const all = [...pools.ore, ...pools.herb];
        eq(new Set(all.map(String)).size, all.length, `${zone}: no two nodes share a tile`);
        for (const [kind, pts] of Object.entries(pools)) {
          for (const [x, y] of pts) {
            const at = `${zone} ${kind} (${x},${y})`;
            assert(walk(x, y) && seen[y * Z.w + x] === 1, `${at}: walkable and reached from the arrival`);
            assert(spotFree(Z, x, y), `${at}: the sim's spot check`);
            let open = 0;
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (walk(x + dx, y + dy)) open++;
            assert(open >= 7, `${at}: room to walk up to it`);
            const ground = Z.legend[Z.ground[y][x]] || Z.under;
            assert((kind === 'ore' ? ORE_GROUND : HERB_GROUND).has(ground), `${at}: on ${ground} (no road, plaza, sand or water)`);
            assert(!safe.some((a) => inside(a, x, y)), `${at}: in the safe town`);
            assert(places.some((a) => inside(a, x, y)), `${at}: in a named place`);
            for (const d of Z.doors || []) assert(Math.abs(d.x + 1 - x) > 7 || Math.abs(d.y - y) > 7, `${at}: near a door`);
            for (const j of Z.joins || []) assert(Math.abs(j.x + ((j.w || 1) >> 1) - x) > 6 || Math.abs(j.y + ((j.h || 1) >> 1) - y) > 6, `${at}: near a join`);
            for (const s of people) assert(Math.abs(s.x - x) > 5 || Math.abs(s.y - y) > 5, `${at}: near ${s.npc}`);
            for (const n of Z.nodes || []) assert(Math.abs(n.x - x) > 4 || Math.abs(n.y - y) > 4, `${at}: on quest node ${n.id}`);
          }
          // spread: every named place has some, and no two of a kind closer than 6 tiles
          for (const a of places) assert(pts.some(([x, y]) => inside(a, x, y)), `${zone} ${kind}: none in ${a.name}`);
          for (let i = 0; i < pts.length; i++) for (let k = i + 1; k < pts.length; k++) {
            assert(Math.hypot(pts[i][0] - pts[k][0], pts[i][1] - pts[k][1]) >= 6, `${zone} ${kind}: (${pts[i]}) and (${pts[k]}) are stacked`);
          }
        }
      }
    },
  },
  {
    name: 'data: from skill 1 to 224 Mining and Herbalism always have a node that still gives skill, and Smithing, Alchemy and Inscription a trainer recipe whose reagents the world grows',
    fn() {
      const C = content(), P = C.professions;
      for (const prof of ['mining', 'herbalism']) {
        const kinds = GROWS(C, prof).map((x) => x.K);
        for (let s = 1; s < 225; s++) assert(kinds.some((K) => ['orange', 'yellow', 'green'].includes(nodeColor(s, K.skill))), `${prof}: nothing gives skill at ${s}`);
        // 90 to 150 in particular: never only green (25%), a node orange or yellow at every point
        for (let s = 90; s < 150; s++) assert(kinds.some((K) => ['orange', 'yellow'].includes(nodeColor(s, K.skill))), `${prof}: only green at ${s}`);
      }
      // what the nodes give (the item, stone, sand and rare) reaches the crafts that use it
      const grown = new Set();
      for (const { K } of GROWS(C)) for (const i of [K.item, K.stone, K.sand, K.rare]) if (i) grown.add(i);
      for (const i of ['lampsilver_ore', 'embersteel_ore', 'inkthorn', 'moorstar', 'bright_stone', 'ember_stone', 'ember_garnet']) assert(grown.has(i), `${i} grows`);
      const NODE_ITEMS = new Set(Object.values(NODE_KINDS).flatMap((K) => [K.item, K.stone, K.sand, K.rare]).filter(Boolean));
      for (const prof of ['smithing', 'alchemy', 'inscription']) {
        const list = Object.values(P.recipes).filter((r) => r.prof === prof && r.source === 'trainer');
        // a recipe is makeable when every node-made reagent grows (other reagents come from vendors, foes and crafts)
        const ok = (r) => r.reagents.every(([i]) => !NODE_ITEMS.has(i) || grown.has(i));
        for (let s = 90; s < 150; s++) assert(list.some((r) => ['orange', 'yellow', 'green'].includes(recipeColor(s, r.skill)) && ok(r)), `${prof}: nothing makeable to skill on at ${s}`);
      }
    },
  },
  {
    name: 'play: a miner and a herbalist level from 90 to 150 by gathering alone, Larchhill to 120 and Drovers\' Reach to 150; nodes come back after use',
    fn() {
      const w = world(31);
      const P = content().professions;
      const kill = (zone) => { for (const m of w.state.ents) if (m.kind === 'mob' && m.zone === zone) { m.dead = true; m.respawnAt = 1e12; } };
      // gathers until the skill reaches `to` (or the budget runs out), then returns the hero's save
      const level = (zone, save, prof, to) => {
        const node = (e) => e.zone === zone && P.nodes[e.node.gather.node].prof === prof;
        const first = nodes(w, node)[0];
        assert(first, `${zone}: a ${prof} node is up at start`);
        const pt = first.node.gather.pt;
        const id = w.addPlayer({ name: `${prof}_${zone}`, cls: 'warden', zone, x: pt[0], y: pt[1], level: zone === 'larchhill' ? 24 : 28, ...save });
        const p = w.get(id);
        kill(zone);
        let gathers = 0;
        for (let guard = 0; guard < 400 && p.prof.skills[prof].v < to; guard++) {
          let up = nodes(w, node);
          if (!up.length) {
            // every node of the pool used: bring the respawns forward (5 minutes each) and let the tick spawn them
            for (const q of w.state.prof.pending) q.at = 0;
            run(w, 2);
            up = nodes(w, node);
            assert(up.length, `${zone}: ${prof} nodes come back`);
          }
          const n = up[0];
          eq(n.zone, zone, 'the node is in its zone');
          standBy(p, n);
          p.bag = []; p.inCombat = false; p.hp = p.hpMax;
          w.enqueue(p.id, { t: 'interact', id: n.id });
          run(w, 45);
          assert(!w.get(n.id), `${zone}: the ${prof} node was gathered (guard ${guard})`);
          gathers++;
        }
        assert(p.prof.skills[prof].v >= to, `${prof} reached ${to} in ${zone} (at ${p.prof.skills[prof].v} after ${gathers} gathers)`);
        const out = JSON.parse(JSON.stringify(w.saveFields(p.id)));
        w.removePlayer(p.id);
        return { save: out, gathers };
      };
      for (const prof of ['mining', 'herbalism']) {
        const start = { prof: { skills: { [prof]: { v: 90, rank: 5 } }, recipes: [] } };
        const a = level('larchhill', start, prof, 120);
        eq(a.save.prof.skills[prof].v, 120, `${prof} 120 in Larchhill`);
        const b = level('drovers_reach', { prof: a.save.prof }, prof, 150);
        eq(b.save.prof.skills[prof].v, 150, `${prof} 150 in Drovers' Reach`);
        assert(a.gathers + b.gathers < 200, `${prof}: 90 to 150 in a sane number of gathers (${a.gathers} + ${b.gathers})`);
      }
    },
  },
];
