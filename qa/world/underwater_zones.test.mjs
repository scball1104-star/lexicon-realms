// Under the Water, slice 1 (D:/LQOnline/underwater/BRIEF.md "Tests"): the two underwater zones. Every dive spot reaches a
// rise shaft; every chest and node is reachable; from every tile an air pocket or a rise shaft is within 30 s at base
// speed (and within 40 tiles: "air pockets sit every 40 tiles or less"). The checked-in zone files are exactly what
// tools/maps/zone_underwater.mjs makes. A band the hero is not ready for is a soft wall that says so. The look module
// builds headless (kelp, bubbles, shafts, pockets; no floor ripples at Low or on a phone) and two co-op friends agree
// on each other's breath.
import { assert, eq } from '../tests/_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { buildContent } from '../../src/data/maps/index.js';
import { applyUnderwater, UW_ZONES } from '../../src/data/underwater_content.js';
import { buildPool, buildGrotto, buildAll, checkZone, reachFrom } from '../../tools/maps/zone_underwater.mjs';
import { DIVE_SPOTS } from '../../src/data/underwater_quests.js';
import { SWIM, WORDS, KIT } from '../../src/data/underwater.js';
import { createWorld } from '../../src/sim/world.js';
import { spotFree, inJoin } from '../../src/sim/collision.js';
import { PLAYER_SPEED, TICK_HZ } from '../../src/sim/constants.js';
import { framesFor, createFrameState, applyFrame } from '../../src/net/frames.js';
import { extendZones } from '../../src/data/maps/copies.js';

const UC = applyUnderwater(buildContent());
const T = 256;
const KIT1 = { kit: ['reed_breather'], found: [], gift: false };

/** Tile steps from every walkable tile to the nearest air tile (a pocket's circle or a shaft's reach). */
function airSteps(z) {
  const u = z.underwater, W = z.w, H = z.h, d = new Int32Array(W * H).fill(-1), q = [];
  const walk = (x, y) => x >= 0 && y >= 0 && x < W && y < H && z.collision[y][x] === '.';
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!walk(x, y)) continue;
    const air = u.pockets.some((p) => (x - p.x) ** 2 + (y - p.y) ** 2 <= p.r * p.r)
      || u.shafts.some((s) => x >= s.x - SWIM.shaftReach && x < s.x + (s.w || 1) + SWIM.shaftReach && y >= s.y - SWIM.shaftReach && y <= s.y + SWIM.shaftReach);
    if (air) { d[y * W + x] = 0; q.push([x, y]); }
  }
  for (let i = 0; i < q.length; i++) {
    const [x, y] = q[i];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!walk(nx, ny) || d[ny * W + nx] >= 0) continue;
      d[ny * W + nx] = d[y * W + x] + 1; q.push([nx, ny]);
    }
  }
  return d;
}

export const tests = [
  { name: 'underwater zones: the checked-in maps are the generator\'s, both pass its checks, both band 1 (the Shallows), no mounts, their own fog', fn() {
    eq(JSON.stringify(UW_ZONES.larchwater_pool), JSON.stringify(buildPool()), 'larchwater_pool.js is tools/maps/zone_underwater.mjs output');
    eq(JSON.stringify(UW_ZONES.under_bridge), JSON.stringify(buildGrotto()), 'under_bridge.js is tools/maps/zone_underwater.mjs output');
    for (const z of buildAll()) eq(JSON.stringify(UW_ZONES[z.id]), JSON.stringify(z), `${z.id}.js is tools/maps/zone_underwater.mjs output (slice 2: all eight)`);
    eq(Object.keys(UW_ZONES).length, 8, 'eight underwater zones (two from slice 1, six from slice 2)');
    for (const z of Object.values(UW_ZONES)) {
      eq(checkZone(z).length, 0, `${z.id}: ${checkZone(z).join('; ')}`);
      assert(z.underwater.bands.every((r) => /^1+$/.test(r)), `${z.id}: band 1 only (slices 1 and 2)`);
      eq(z.mounts, false, `${z.id}: no mounts`);
      eq(z.kind, 'field', `${z.id}: kind field (no dungeon copies: friends dive into the same water)`);
      assert(z.atmos && z.atmos.fog && z.atmos.far <= 40, `${z.id}: its own fog`);
    }
    eq(`${UW_ZONES.larchwater_pool.w}x${UW_ZONES.larchwater_pool.h}`, '48x32', 'the Larchwater Pool is about 48 by 32');
    eq(`${UW_ZONES.under_bridge.w}x${UW_ZONES.under_bridge.h}`, '24x16', 'the Grotto is about 24 by 16');
  } },
  { name: 'underwater zones: every dive spot reaches a rise shaft; every chest and node is reachable; the shafts and rises land on a free bank', fn() {
    for (const sp of DIVE_SPOTS) {
      const z = UC.zones[sp.to];
      assert(spotFree(z, sp.tx, sp.ty), `${sp.id}: the landing tile is free`);
      const seen = reachFrom(z.collision, z.w, z.h, sp.tx, sp.ty);
      const ok = (x, y) => seen[y * z.w + x] === 1;
      assert(z.joins.some((j) => j.rise && ok(j.x, j.y)), `${sp.id}: a rise shaft is reachable from the landing`);
      for (const s of z.secrets) assert(ok(s.chest.x, s.chest.y), `${sp.id}: chest ${s.chest.id} reachable`);
      for (const n of z.nodes) assert(ok(n.x, n.y), `${sp.id}: node ${n.id} reachable`);
      for (const p of z.underwater.pockets) assert(ok(p.x, p.y), `${sp.id}: pocket ${p.x},${p.y} reachable`);
      const s = z.underwater.surface, to = UC.zones[s.zone];
      eq(s.zone, sp.zone, `${sp.id}: you come up where you went in`);
      assert(spotFree(to, s.x, s.y) && !inJoin(to, s.x, s.y), `${sp.id}: the bank ${s.x},${s.y} is free and not in a join`);
      assert(Math.hypot(s.x - sp.x, s.y - sp.y) <= 8, `${sp.id}: the bank is beside the dive spot`);
      for (const j of z.joins) { eq(j.to, s.zone, 'a shaft goes up to the surface zone'); eq(`${j.tx},${j.ty}`, `${s.x},${s.y}`, 'onto the bank'); }
    }
  } },
  { name: 'underwater zones: from every tile an air pocket or a shaft is within 30 s at base speed, and within 40 tiles', fn() {
    const tilesPer30s = (PLAYER_SPEED * SWIM.speed * TICK_HZ * 30) / T;   // swimming, no speed buffs
    for (const z of Object.values(UW_ZONES)) {
      const d = airSteps(z);
      let worst = 0, unreached = 0;
      for (let y = 0; y < z.h; y++) for (let x = 0; x < z.w; x++) {
        if (z.collision[y][x] !== '.') continue;
        const v = d[y * z.w + x];
        if (v < 0) unreached++; else worst = Math.max(worst, v);
      }
      eq(unreached, 0, `${z.id}: every tile reaches air`);
      assert(worst <= tilesPer30s, `${z.id}: worst ${worst} tiles to air, 30 s of swimming is ${tilesPer30s.toFixed(1)}`);
      assert(worst <= 40, `${z.id}: air every 40 tiles or less (worst ${worst})`);
    }
  } },
  { name: 'underwater zones: a band the hero is not ready for is a soft wall that says why', fn() {
    const z0 = UC.zones.larchwater_pool;
    // a test copy of the pool with its east half marked band 2 (The Blue)
    const bands = z0.underwater.bands.map((r) => r.slice(0, 24) + '2'.repeat(r.length - 24));
    const z = { ...z0, underwater: { ...z0.underwater, bands } };
    const C = { ...UC, zones: extendZones(UC.zones, { larchwater_pool: z }) };
    const w = createWorld({ seed: 3, content: C });
    for (const m of w.state.ents) if (m.kind === 'mob' && m.zone === 'larchwater_pool') { m.dead = true; m.respawnAt = 1e9; }
    let sx = -1, sy = -1;
    for (let y = 2; y < z.h - 2 && sx < 0; y++) for (let x = 15; x < 23; x++) if ([0, 1, 2, 3].every((k) => z.collision[y][x + k] === '.') && z.collision[y][24] === '.' && z.collision[y][25] === '.') { sx = x; sy = y; break; }
    assert(sx >= 0, 'a row that crosses into the east half');
    const id = w.addPlayer({ name: 'Wall', cls: 'warden', level: 22, zone: 'larchwater_pool', x: sx, y: sy, swim: KIT1 });
    const ev = [];
    for (let i = 0; i < 120; i++) { w.enqueue(id, { t: 'move', dx: 1, dy: 0 }); ev.push(...w.step()); }
    const e = w.get(id);
    assert(Math.floor(e.x / T) < 24, 'the swimmer stops at the band line');
    assert(ev.some((x) => x.type === 'swim_fail' && x.id === id && x.reason === 'band'), 'and is told why');
    eq(WORDS.band, 'The water presses in. You cannot go deeper yet.', 'the brief\'s words');
    // with the Pressure Pearl the Blue opens
    const w2 = createWorld({ seed: 3, content: C });
    const id2 = w2.addPlayer({ name: 'Pearl', cls: 'warden', level: 22, zone: 'larchwater_pool', x: sx, y: sy, swim: { kit: ['reed_breather', 'pressure_pearl'], found: [], gift: false } });
    for (let i = 0; i < 60; i++) { w2.enqueue(id2, { t: 'move', dx: 1, dy: 0 }); w2.step(); }
    assert(Math.floor(w2.get(id2).x / T) >= 24, 'the Pressure Pearl opens band 2');
    assert(KIT.pressure_pearl.band === 2, 'the pearl is band 2');
  } },
  { name: 'underwater co-op: two clients, one dives and one stays, then both dive into the Grotto; both breath bars agree', fn() {
    const w = createWorld({ seed: 9, content: UC });
    for (const m of w.state.ents) if (m.kind === 'mob' && m.zone === 'under_bridge') { m.dead = true; m.respawnAt = 1e9; }
    const sp = DIVE_SPOTS.find((s) => s.id === 'uw_dive_bridge');
    const host = w.addPlayer({ name: 'Host', cls: 'warden', level: 24, party: 1, zone: 'world', x: sp.x + 5, y: sp.y - 2, swim: KIT1 });
    const guest = w.addPlayer({ name: 'Guest', cls: 'scribe', level: 24, party: 1, zone: 'world', x: sp.x + 5, y: sp.y - 2, swim: KIT1 });
    const spot = w.state.ents.find((o) => o.kind === 'object' && o.dive && o.dive.id === sp.id);
    const tx = framesFor(guest), rx = createFrameState(guest);
    const H = w.get(host), G = w.get(guest);
    const check = (snap, label) => {
      const view = applyFrame(rx, tx.frame(snap, []));
      const mine = view.hud[guest] && view.hud[guest].swim;
      assert(mine, `${label}: the guest has its breath block`);
      eq(mine.breath, G.uw.breath, `${label}: the guest's own bar matches the host's sim`);
      const hostSeen = view.entities.find((e) => e.id === host);
      if (hostSeen) eq(hostSeen.swim.breath, H.uw.breath, `${label}: the host's bar as the guest sees it`);
      const guestOnHost = snap.entities.find((e) => e.id === guest);
      eq(guestOnHost.swim.breath, mine.breath, `${label}: the host draws the guest's bar the same`);
      return !!hostSeen;
    };
    // the guest dives, the host stays on the bank
    G.x = spot.x; G.y = spot.y;
    w.enqueue(guest, { t: 'interact', id: spot.id }); w.step();
    eq(G.zone, 'under_bridge', 'the guest dived');
    eq(H.zone, 'world', 'the host stayed');
    for (let i = 0; i < 200; i++) { w.step(); check(w.snapshot(), `tick ${i}, one under`); }
    assert(G.uw.breath < KIT.reed_breather.breath, 'the guest has used breath');
    eq(H.uw.breath, KIT.reed_breather.breath, 'the host on the bank has not');
    // the host follows: both in the Grotto
    H.x = spot.x; H.y = spot.y;
    w.enqueue(host, { t: 'swim_dive' }); w.step();
    eq(H.zone, 'under_bridge', 'the host dived too');
    let sawHost = false;
    for (let i = 0; i < 200; i++) { w.step(); sawHost = check(w.snapshot(), `tick ${i}, both under`) || sawHost; }
    assert(sawHost, 'the guest sees the host under water with them');
    const hostSeen = applyFrame(rx, tx.frame(w.snapshot(), [])).entities.find((e) => e.id === host);
    assert(hostSeen && hostSeen.swim.under, 'and draws them swimming');
  } },
  { name: 'underwater look: builds headless (kelp, bubbles, shafts, pockets); no floor ripples at Low or on a phone; the tick runs', async fn() {
    if (!globalThis.document) {
      const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
      globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
    }
    const { buildUnderwater3d, tickUnderwater3d } = await import('../../src/render3d/underwater3d.js');
    for (const low of [false, true]) {
      const g = new THREE.Group();
      const h = buildUnderwater3d(UW_ZONES.larchwater_pool, g, null, { low });
      assert(h && g.userData.uw === h, 'the handle is on the group');
      const names = []; g.traverse((o) => names.push(o.name));
      for (const n of ['uw_kelp', 'uw_bubbles', 'uw_shaft', 'uw_pocket']) assert(names.includes(n), `${n} built (low ${low})`);
      eq(names.includes('uw_caustics'), !low, `floor ripples ${low ? 'off' : 'on'}`);
      tickUnderwater3d(g, 1.5); tickUnderwater3d(g, 2.5);
      const pos = h.bubbles.pos; assert(Number.isFinite(pos[1]) && pos.some((v, i) => i % 3 === 1 && v > 0.5), 'bubbles rise');
    }
    eq(buildUnderwater3d({ id: 'x', w: 4, h: 4 }, new THREE.Group()), null, 'a zone without `underwater`: nothing');
  } },
];
