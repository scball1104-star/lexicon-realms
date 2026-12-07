// Stage 3 follow-ups (lane s3follow, 2026-11-30; each a 24 h default of yes from the stage 3 lanes):
//   q_s3sys_rift45       rifts follow the cap to 45 (src/data/rift.js RIFT_RULES.maxLevel), scaled as the lower tiers
//                        (rift50 lane: the cap is 50 now; qa/tests/rift50.test.mjs)
//   q_s3zone_wick_patterns  the Wick-Eater drops one Keeper Pattern per crafting profession (professions4.js
//                        RECIPES4_BOSS, BOSS_DROPS4), with the mine's two materials
//   q_s3elk_tied_elk     a tied Lampfall Elk at Brannoch's hitching post (mounts.js LAMP_HOOK), a look only
//   q_s3elk_stag_seat    the live Moor Stag gets the Elk's measured seat and leg pose (mount3d.js), so the rider sits on
//                        the back, not in it
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { GLTFLoader } from '../../src/vendor/three/addons/loaders/GLTFLoader.js';
import { createWorld } from '../../src/sim/index.js';
import { buildContent } from '../../src/data/maps/index.js';
import { buildRift, parseRiftId, riftPlace, bandPlace, weekWord, riftId, RIFT_RULES } from '../../src/data/rift.js';
import { PROGRESSION } from '../../src/data/progression.js';
import { RECIPES } from '../../src/data/professions.js';
import { RECIPES4_BOSS, BOSS_DROPS4, GEAR4_IDS } from '../../src/data/professions4.js';
import { LAMP_HOOK, BRANNOCH_SPOT, MOUNTS } from '../../src/data/mounts.js';
import { createMount } from '../../src/render3d/mount3d.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const C = buildContent();
const CRAFTS = ['smithing', 'leatherwork', 'tailoring', 'alchemy', 'inscription'];
const DASH = new RegExp(`[${String.fromCharCode(0x2013)}${String.fromCharCode(0x2014)}]`);
const sum = (s) => Object.entries(s || {}).filter(([k]) => k !== 'crit' && k !== 'speed').reduce((a, [, b]) => a + b, 0);
function cleanup() {   // rifts made here leave the shared tables as they were for the next test file
  for (const id of Object.keys(C.zones)) if (parseRiftId(id)) delete C.zones[id];
  for (const id of Object.keys(C.dungeons)) if (C.dungeons[id] && C.dungeons[id].rift) delete C.dungeons[id];
  for (const id of Object.keys(C.wordDoors)) if (C.wordDoors[id] && C.wordDoors[id].rift) delete C.wordDoors[id];
}
const parseGlb = (buf) => new Promise((res, rej) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', res, rej));
let glbs = null;
async function L() {
  if (!glbs) { glbs = {}; for (const f of ['Horse', 'Stag']) glbs[`animals/${f}.glb`] = await parseGlb(fs.readFileSync(path.join(ROOT, 'assets3d', 'animals', `${f}.glb`))); }
  return { gltf: async (u) => glbs[u] };
}
/** The seat and the rider's legs against the body round the seat (the elk.test.mjs measure). */
function seatCheck(m) {
  m.o.updateMatrixWorld(true);
  const z = m.seatZ, v = new THREE.Vector3(), pts = [];
  m.o.traverse((x) => { if (!x.isSkinnedMesh || /Horns/.test(x.name)) return; const p = x.geometry.attributes.position; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(x.matrixWorld); if (Math.abs(v.z - z) < 0.2) pts.push(v.clone()); } });
  const halfAt = (y) => Math.max(0, ...pts.filter((q) => Math.abs(q.y - y) < 0.06).map((q) => Math.abs(q.x)));
  const top = Math.max(...pts.map((q) => q.y));
  const dir = (x, y, zz) => new THREE.Vector3(x, y, zz).normalize();
  const hip = new THREE.Vector3(0.1, m.seatY, 0);
  const legs = (G) => { const knee = hip.clone().addScaledVector(dir(G.splay, -G.pitch, 0.75), 0.42); return { knee, ankle: knee.clone().addScaledVector(dir(G.calfOut ?? 0.18, -1, G.calf), 0.42) }; };
  return { top, halfAt, legs };
}

export const tests = [
  {
    name: 's3follow rifts: a level 45 rift spans 45 and 46 now that rifts run to 50 (rift50); a 44 spans 44 and 45; the floor never moves with the level',
    fn() {
      // rift50 lane (backlog 35, q_s4sys_rift50): the cap moved 45 to 50 with the 46 to 50 pool; qa/tests/rift50.test.mjs pins 50
      eq(RIFT_RULES.maxLevel, PROGRESSION.maxLevel, 'rifts follow the level cap');
      eq(parseRiftId('rift_ember_45').level, 45); eq(parseRiftId('rift_ember_46').level, 46);
      const z44 = buildRift('EMBER', { level: 44 }), z45 = buildRift('EMBER', { level: 45 });
      eq(z44.levels.join(','), '44,45', 'below the cap: its level and the next');
      eq(z45.levels.join(','), '45,46', 'below the cap: its level and the next');
      assert(z45.spawns.every((s) => s.level === 45 || s.level === 46), 'every foe at 45 or 46');
      eq(z45.dungeon.label, 'Rift, level 45');
      // the floor never changes with the level (the share link is the word): 40 and 45 build the same rooms
      eq(JSON.stringify(buildRift('EMBER', { level: 40 }).rift.rooms), JSON.stringify(z45.rift.rooms), 'same floor at 40 and 45');
    },
  },
  {
    name: 's3follow rifts: a level 45 rift scales as the lower tiers (copy tuning, chest gold and ilvl by level, the nearest epic pool)',
    fn() {
      const p40 = riftPlace(buildRift('EMBER', { level: 40 })), p45 = riftPlace(buildRift('EMBER', { level: 45 }));
      eq(JSON.stringify(p45.trash), JSON.stringify(RIFT_RULES.trash), 'the same copy tuning');
      eq(p45.chest.ilvl, 45, 'chest ilvl is the rift level'); eq(p45.chest.rarity, 'magic');
      eq(p45.chest.gold.join(','), `${Math.round(0.08 * 45 * 45 + 8)},${Math.round(0.12 * 45 * 45 + 12)}`, 'chest gold on the same curve');
      assert(p45.chest.gold[0] > p40.chest.gold[0], 'more gold than at 40');
      // the nearest place with an epic pool pays; since the minepool lane that is the Lampblack Mine (qa/tests/minepool.test.mjs)
      eq(bandPlace(45).id, 'lampblack_mine'); eq(p45.loot, 'lampblack_mine');
      assert(p45.drops[p45.bosses[0]].length >= 6 && p45.rare.length >= 1, 'the guardian rolls the mine pools');
    },
  },
  {
    name: 's3follow rifts: a level 45 hero at the Rift Stone opens a level 45 rift (the stone card says 45); its foes are level 45',
    fn() {
      try {
        const w = createWorld({ seed: 31, content: { ...C, spawns: [], nightSpawns: [] }, day: 20417 });
        const S = C.rift.stone;
        const id = w.addPlayer({ name: 'Ash', cls: 'warden', level: 45, gearMode: 'design', zone: 'world', x: S.x + 1, y: S.y + 2 });
        w.step();
        const a = w.get(id);
        eq(a.level, 45);
        eq(w.snapshot().hud[id].rift.stone.level, 45, 'the stone card');
        const wk = weekWord(20417);
        const ev = (w.enqueue(id, { t: 'rift_open', word: wk }), w.step());
        assert(ev.some((e) => e.type === 'rift' && e.kind === 'open' && e.level === 45), 'opened at 45');
        assert(String(a.zone).startsWith(`${riftId(wk, 45)}#`), `inside: ${a.zone}`);
        const foes = w.state.ents.filter((m) => m.kind === 'mob' && m.zone === a.zone);
        assert(foes.length > 5 && foes.every((m) => m.level === 45 || m.level === 46), `foes at 45 or 46 (rift50: 45 is no longer the cap): ${[...new Set(foes.map((m) => m.level))]}`);
      } finally { cleanup(); }
    },
  },
  {
    name: 's3follow Wick-Eater Patterns: one Keeper Pattern per crafting profession, boss-sourced, rare, ilvl 43 under the mine\'s 44 rares and lighter',
    fn() {
      const bd = C.professions.bossDrops.lampblack_mine;
      eq(JSON.stringify(bd), JSON.stringify(BOSS_DROPS4.lampblack_mine), 'merged as written');
      eq(bd.patterns.map((r) => RECIPES[r].prof).sort().join(), CRAFTS.slice().sort().join(), 'one per craft');
      eq(Object.keys(RECIPES4_BOSS).sort().join(), CRAFTS.slice().sort().join());
      const rares = C.dungeons.lampblack_mine.drops.lb_wick_eater.map((i) => C.items[i]).filter((i) => i.slot !== 'trinket');
      const rareTop = Math.min(...rares.map((i) => sum(i.stats)));
      for (const r of bd.patterns) {
        const R = RECIPES[r], pat = C.items[`pattern_${r}`];
        eq(R.source, 'boss:lampblack_mine', r);
        assert(R.skill > 225 && R.skill <= 300, `${r}: a Keeper recipe (${R.skill})`);
        assert(pat && pat.rarity === 'rare' && pat.use.recipe === r, `${r}: a gold Pattern that teaches it`);
        for (const [i] of R.reagents) assert(C.items[i], `${r} needs ${i}`);
        const made = C.items[R.makes.item];
        assert(made && !DASH.test(`${made.name} ${made.text || ''} ${pat.name} ${pat.text || ''}`), `${r}: made, no dashes`);
        if (made.slot) {
          eq(made.level, 43, `${r}: ilvl 43, one under the rares`); eq(made.rarity, 'rare');
          assert(sum(made.stats) < rareTop, `${r}: ${sum(made.stats)} points under the rares' ${rareTop}`);
          assert(GEAR4_IDS[made.id], `${r}: a new piece (no old save holds it)`);
        }
      }
      for (const [m] of bd.mats) assert(C.items[m] && !DASH.test(C.items[m].text || ''), `${m} is an item`);
    },
  },
  {
    name: 's3follow Wick-Eater Patterns: 400 kills give every crafting profession its Pattern and the mine\'s materials; its trash drops none',
    fn() {
      const w = createWorld({ seed: 11, content: C });
      const PF = w.internals.prof;
      const p = w.get(w.addPlayer({ name: 'Delver', cls: 'mender', level: 45 }));
      const roll = (template, zone, level, n) => {
        const got = {};
        for (let i = 0; i < n; i++) { const d = { gold: 0, items: [] }; PF.extraLoot({ template, zone, level }, p, d); for (const x of d.items) got[x.item] = (got[x.item] || 0) + x.qty; }
        return got;
      };
      const got = roll('lb_wick_eater', 'lampblack_mine#2', 44, 400);
      const boss = Object.keys(got).filter((k) => k.startsWith('pattern_') && RECIPES[k.slice(8)].source === 'boss:lampblack_mine');
      const profs = new Set(boss.map((k) => RECIPES[k.slice(8)].prof));
      eq([...profs].sort().join(), CRAFTS.slice().sort().join(), 'every craft got its Pattern');
      const n = boss.reduce((a, k) => a + got[k], 0);
      assert(n >= 55 && n <= 110, `about one kill in five drops one (${n} of 400)`);
      assert(got.vat_iron > 150 && got.lampblack_soot > 150, `the mine's materials (${got.vat_iron}, ${got.lampblack_soot})`);
      const trash = roll('lb_soot_blot', 'lampblack_mine#2', 43, 300);
      assert(!Object.keys(trash).some((k) => BOSS_DROPS4.lampblack_mine.patterns.includes(k.slice(8))), 'no boss Patterns from trash');
      assert(!trash.vat_iron && !trash.lampblack_soot, 'no boss materials from trash');
    },
  },
  {
    name: 's3follow tied Elk: one Lampfall Elk stands at lane s3zone\'s free cell (88, 86) by Brannoch\'s post, a look only (no sim entity, not rideable or lootable)',
    fn() {
      eq(LAMP_HOOK.zone, 'lampfall');
      eq(LAMP_HOOK.animals.length, 1); const a = LAMP_HOOK.animals[0];
      eq(a.kind, 'lampfall_elk'); assert(MOUNTS[a.kind], 'a mount kind the 3D view builds');
      eq(`${Math.floor(a.x)},${Math.floor(a.y)}`, '88,86', 'the free cell');
      const Z = C.zones.lampfall;
      eq(Z.collision[86][88], '.', 'the cell is open ground');
      eq(C.mounts.lampHook, LAMP_HOOK, 'content.mounts carries it');
      // beside the post (84..86, 84) and clear of Brannoch (85, 86): the head (1.3 m forward) is nearer the post than the body
      const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw), head = [a.x + 1.3 * fx, a.y + 1.3 * fz];
      const post = [86.9, 84.5];
      assert(Math.hypot(head[0] - post[0], head[1] - post[1]) < Math.hypot(a.x - post[0], a.y - post[1]), 'head to the post');
      assert(Math.hypot(a.x - (BRANNOCH_SPOT.x + 0.5), a.y - (BRANNOCH_SPOT.y + 0.5)) > 2.5, 'clear of Brannoch');
      // the sim knows nothing of it: no spawn, npc or object there, nothing to ride, loot or target
      assert(!C.spawns.some((s) => s.zone === 'lampfall' && Math.abs(s.x - 88) <= 1 && Math.abs(s.y - 86) <= 1), 'no spawn row');
      const w = createWorld({ seed: 3, content: C });
      const near = w.state.ents.filter((e) => e.zone === 'lampfall' && Math.hypot(e.x / 256 - a.x, e.y / 256 - a.y) < 1.5);
      eq(near.length, 0, `no entity at the Elk: ${near.map((e) => e.template || e.kind)}`);
    },
  },
  {
    name: 's3follow Moor Stag seat: the rider sits on the measured back with the Elk\'s leg pose; knee and ankle outside the barrel; the Elk unchanged',
    async fn() {
      const m = await createMount(await L(), 'moor_stag');
      const { top, halfAt, legs } = seatCheck(m);
      assert(m.seatY > top && m.seatY - top < 0.2, `the seat ${m.seatY.toFixed(2)} sits on the back ${top.toFixed(2)} (was 0.27 m under it)`);
      assert(m.leg && m.leg.splay > 0.35, 'its own leg pose, opened past the horse\'s');
      assert(m.seatZ > -0.05, `the saddle moved forward to the dip behind the withers (seatZ ${m.seatZ.toFixed(2)}, was -0.22)`);
      const { knee, ankle } = legs(m.leg);
      for (const [nm, p] of [['knee', knee], ['ankle', ankle]]) assert(p.x > halfAt(p.y) + 0.02, `the ${nm} (x ${p.x.toFixed(2)} at y ${p.y.toFixed(2)}) is outside the barrel (half width ${halfAt(p.y).toFixed(2)})`);
      let code = 0, sprites = 0, own = 0;
      m.o.traverse((x) => { if (x.isMesh && !x.isSkinnedMesh && x.parent !== m.o) code++; if (x.isSprite) sprites++; if (x.isLight) own++; });
      assert(code <= 12, `the Stag's tack in few draws (${code})`);
      eq(sprites, 0, 'no lanterns on the Stag'); eq(own, 0); eq(m.lights.length, 0);
      m.dispose();
      const e = await createMount(await L(), 'lampfall_elk');
      assert(Math.abs(e.seatY - 2.187) < 0.005 && Math.abs(e.seatZ - 0.065) < 0.005, `the Elk keeps its seat (${e.seatY.toFixed(3)}, ${e.seatZ.toFixed(3)})`);
      e.dispose();
      const h = await createMount(await L(), 'bay_horse');
      eq(h.leg, null, 'the horses keep createRider\'s LEG'); eq(h.seatZ, -0.22, 'and the old seat');
      h.dispose();
    },
  },
];
