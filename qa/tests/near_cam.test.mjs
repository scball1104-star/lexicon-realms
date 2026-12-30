// Near camera (nearcam lane, BACKLOG 244): the flag, the state machine (near in town, out in combat, back in after,
// phones and the horizon camera ignore it), the crane in front of walls (never in or over a house), and the ground pick through the near camera.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { camNear } from '../../src/render3d/near_cam.js';
import { horizonPose } from '../../src/render3d/horizon_cam.js';
import {
  createNearCam, nearWant, nearPose, softRoom, cranePose, NEAR, NEAR_PLACE, EASE_IN, EASE_OUT, CALM, PULL_MIN, PULL_GAP, LENS_W, CRANE_MAX, SEE_Y,
  SOFT, ROOM_NEG, EAVES, buildingSolid, buildingRects,
} from '../../src/render3d/near_cam.js';

const D2R = Math.PI / 180;
// today's town camera at zoom 1 (renderer3d.js: TOWN_PITCH 57 degrees, DIST 20 x TOWN_DIST 1.3, FOV 30)
const BASE = () => ({ pitch: 57 * D2R, dist: 26, fov: 30, target: { x: 159.5, y: 0.9, z: 145.5 } });
const TOWN = { on: true, hero: { x: 159.5, z: 145.5 }, zoom: 1 };
const DT = 1 / 60;
const opts = { horizonPose, groundY: () => 0 };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The lens's world position for a pose (renderer3d.js draw, yaw 0). */
const lensOf = (f) => ({ x: f.target.x, y: f.target.y + f.dist * Math.sin(f.pitch), z: f.target.z + f.dist * Math.cos(f.pitch) });
const inRect = (x, z, r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;
/** Every outdoor zone's houses as zone3d.js lays them out (the decor's tile footprint; zone3d.js BUILDING names). */
const HOUSE = /^(house_small|house_medium|house_large|hero_home|bakery|item_shop|smithy|inn|library|chapel_bell_tower|x1_cottage_a|x1_cottage_b|x1_loomhouse|x1_turf_hut|x1_watchtower)$/;
let townsMemo = null;
function towns() {
  if (townsMemo) return townsMemo;
  const tiles = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'tiles', 'tiles.json'), 'utf8')).objects || {};
  const C = buildContent(), out = [];
  for (const [key, z] of Object.entries(C.zones)) {
    if (!z.collision || !z.decor) continue;
    const blds = [];
    for (const d of z.decor) {
      if (!HOUSE.test(d.t)) continue;
      const fp = tiles[d.t] && tiles[d.t].footprint;
      let x0 = d.x, z0 = d.y, w = 1, dd = 1;
      if (Array.isArray(fp) && Array.isArray(fp[0])) { const xs = fp.map((q) => q[0]), ys = fp.map((q) => q[1]); x0 = d.x + Math.min(...xs); z0 = d.y + Math.min(...ys); w = Math.max(...xs) - Math.min(...xs) + 1; dd = Math.max(...ys) - Math.min(...ys) + 1; }
      blds.push({ x0, z0, w, d: dd });
    }
    if (blds.length) out.push({ key, col: z.collision, blds, rects: buildingRects(blds) });
  }
  return (townsMemo = out);
}

/** Run `frames` frames of spec through cam; returns every frame's output. */
function run(cam, spec, frames, base = BASE) { const out = []; for (let i = 0; i < frames; i++) out.push(cam.frame(spec, DT, base(), opts)); return out; }

/** The renderer's own camera placement (renderer3d.js draw: hz = dist cos(pitch), lookAt(target)) for a pose. */
function place(pose, aspect = 16 / 9) {
  const cam = new THREE.PerspectiveCamera(pose.fov, aspect, 0.5, 200);
  const hz = pose.dist * Math.cos(pose.pitch);
  cam.position.set(pose.target.x, pose.target.y + pose.dist * Math.sin(pose.pitch), pose.target.z + hz);   // yaw 0: bx 0, bz 1
  cam.lookAt(new THREE.Vector3(pose.target.x, pose.target.y, pose.target.z));
  cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  return cam;
}
/** renderer3d.js devToGround on flat ground: the ray through an NDC point meets y = 0. */
function pickGround(cam, nx, ny) {
  const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(nx, ny), cam);
  const hit = new THREE.Vector3();
  return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit) ? hit : null;
}

export const tests = [
  {
    name: 'near camera: ?cam=near or lr_cam turns the flag on; nothing else does',
    fn() {
      const keep = { loc: globalThis.location, ls: globalThis.localStorage };
      try {
        eq(camNear(), false, 'Node, no location: off');
        globalThis.location = { search: '?gfx=hd&cam=near' }; eq(camNear(), true, '?cam=near');
        globalThis.location = { search: '?cam=horizon' }; eq(camNear(), false, '?cam=horizon is not near');
        globalThis.location = { search: '?gfx=hd' }; eq(camNear(), false, '?gfx=hd alone');
        globalThis.localStorage = { getItem: (k) => (k === 'lr_cam' ? 'near' : null) }; eq(camNear(), true, 'lr_cam = near');
      } finally {
        if (keep.loc === undefined) delete globalThis.location; else globalThis.location = keep.loc;
        if (keep.ls === undefined) delete globalThis.localStorage; else globalThis.localStorage = keep.ls;
      }
    },
  },
  {
    name: 'near camera: who wants it (desktop town yes; a fight, a phone, flight, the horizon camera, indoors no; a boss entrance yes)',
    fn() {
      eq(nearWant({ on: true }), 1, 'desktop, out of combat');
      eq(nearWant({ on: false }), 0, 'flag off');
      eq(nearWant({ on: true, combat: true }), 0, 'in a fight');
      eq(nearWant({ on: true, touch: true }), 0, 'a phone keeps today\'s camera even with the flag');
      eq(nearWant({ on: true, touch: true, boss: true }), 0, 'a phone: not even for a boss card');
      eq(nearWant({ on: true, flight: true }), 0, 'flying');
      eq(nearWant({ on: true, horizon: true }), 0, 'the horizon camera is the player\'s own');
      eq(nearWant({ on: true, place: true }), 0, 'indoors and below ground: today\'s camera');
      eq(nearWant({ on: true, place: true, boss: true }), 1, 'a boss entrance below ground');
      eq(nearWant({ on: true, combat: true, boss: true }), 1, 'the boss card holds it while the pull starts');
      eq(nearPose({ place: true }).pitch, NEAR_PLACE.pitch);
      eq(nearPose({}).dist, NEAR.dist, 'zoom 1');
      assert(nearPose({ zoom: 2 }).dist < NEAR.dist && nearPose({ zoom: 2 }).dist >= 4.4, 'zoom in comes a little closer');
    },
  },
  {
    name: 'near camera: in town it is close and low from the first frame; a fight eases it out; it eases back in after',
    fn() {
      const cam = createNearCam();
      const a = run(cam, TOWN, 1)[0];
      assert(a, 'town: near');
      eq(cam.k, 1, 'lands in on the first frame');
      assert(Math.abs(a.pitch - NEAR.pitch * D2R) < 1e-6 && Math.abs(a.dist - NEAR.dist) < 1e-6, `near pose ${a.pitch / D2R} ${a.dist}`);
      assert(a.hpose && a.hpose.fogFar > 100, 'the low view gets the horizon camera\'s far fog');
      eq(a.yaw, 0, 'north-up: screen up stays world north');
      // the fight: eases out over EASE_OUT, with no jump bigger than one frame's share
      const fight = run(cam, { ...TOWN, combat: true }, Math.ceil(EASE_OUT / DT) + 2);
      eq(fight[fight.length - 1], null, 'out: today\'s camera exactly (null)');
      const outF = fight.findIndex((f) => f === null);
      assert(outF >= Math.floor(EASE_OUT / DT) - 1, `not a snap: out after ${outF} frames`);
      let prev = a;
      for (const f of fight) {
        const p = f ? f.pitch : BASE().pitch, d = f ? f.dist : BASE().dist;
        assert(Math.abs(p - prev.pitch) < 4 * D2R, `pitch step ${(p - prev.pitch) / D2R}`);
        assert(Math.abs(d - prev.dist) < 2.2, `distance step ${d - prev.dist}`);
        prev = { pitch: p, dist: d };
      }
      // the fight ends: it waits CALM, then eases in over EASE_IN
      const calmF = run(cam, TOWN, Math.floor(CALM / DT) - 2);
      assert(calmF.every((f) => f === null), 'still out while the fight has only just ended');
      const back = run(cam, TOWN, Math.ceil(EASE_IN / DT) + 6);
      eq(cam.k, 1, 'back in');
      const inF = back.findIndex((f) => f && Math.abs(f.dist - NEAR.dist) < 1e-6);
      assert(inF >= Math.floor(EASE_IN / DT) - 1, `eased in (${inF} frames)`);
      // a pull that drops for a moment does not flicker the camera in
      cam.frame({ ...TOWN, combat: true }, DT, BASE(), opts);
      const dip = run(cam, TOWN, 10);
      assert(dip.every((f) => !f || f.dist <= NEAR.dist + 26), 'no jump');
      assert(cam.want === 0, 'a calm of 10 frames is not enough to come back');
    },
  },
  {
    name: 'near camera: a boss entrance holds it close while the card is up, then a fight takes it out',
    fn() {
      const cam = createNearCam();
      run(cam, TOWN, 2);
      const card = run(cam, { ...TOWN, combat: true, boss: true }, 60);
      assert(card.every((f) => f && Math.abs(f.dist - NEAR.dist) < 1e-6), 'close for the whole card');
      run(cam, { ...TOWN, combat: true }, Math.ceil(EASE_OUT / DT) + 2);
      eq(cam.k, 0, 'the card ends: out for the fight');
      // below ground the entrance comes in to the place pose, with no horizon settings (the place's own fog)
      const pc = createNearCam();
      eq(run(pc, { ...TOWN, place: true }, 3)[2], null, 'a dungeon: today\'s camera');
      const b = run(pc, { ...TOWN, place: true, combat: true, boss: true }, Math.ceil(EASE_IN / DT) + 2).pop();
      assert(b && Math.abs(b.pitch - NEAR_PLACE.pitch * D2R) < 1e-6 && !b.hpose, 'the place pose, no horizon settings');
      const pw = createNearCam(), wallO = { ...opts, solid: () => true };
      let w = null; for (let i = 0; i < 80; i++) w = pw.frame({ ...TOWN, place: true, boss: true }, DT, BASE(), wallO);
      assert(Math.abs(w.dist - NEAR_PLACE.dist) < 1e-6 && Math.abs(w.fov - 30) < 1e-6, 'below ground walls do not pull it in (the boss push-in frames the two)');
    },
  },
  {
    name: 'near camera: a phone, flight and the horizon camera never get it, even with the flag',
    fn() {
      for (const extra of [{ touch: true }, { flight: true }, { horizon: true }, { touch: true, boss: true }]) {
        const cam = createNearCam();
        const f = run(cam, { ...TOWN, ...extra }, 90);
        assert(f.every((x) => x === null), `${JSON.stringify(extra)}: always today's camera`);
        eq(cam.k, 0);
      }
    },
  },
  {
    name: 'near camera: the room behind the hero is PULL_GAP short of a house straight behind, and a smooth function of position',
    fn() {
      const fx = 10.5, fz = 10.5, run0 = NEAR.dist * Math.cos(NEAR.pitch * D2R);
      eq(softRoom(fx, fz, run0, []), run0, 'open');
      eq(softRoom(fx, fz, run0, null), run0, 'no map');
      const behind = buildingRects([{ x0: 8, z0: 16, w: 5, d: 4 }]);   // north face (eaves) 4.9 m south of the look point
      assert(Math.abs(softRoom(fx, fz, run0, behind) - (16 - EAVES - fz - PULL_GAP)) < 1e-9, `PULL_GAP short of the eaves (${softRoom(fx, fz, run0, behind).toFixed(2)})`);
      // a house whose edge stands to the side counts SOFT m less per m clear: a corner coming past is a slope, not a step
      const right = buildingRects([{ x0: 12.5, z0: 13, w: 5, d: 4 }]);   // eaves edge 1.4 m right of the look point
      const r = softRoom(fx, fz, run0, right), want = (13 - EAVES - fz - PULL_GAP) + SOFT * (12.5 - EAVES - fx - LENS_W);
      assert(Math.abs(r - want) < 1e-9, `beside: ${r.toFixed(2)} (want ${want.toFixed(2)})`);
      // a hero under the eaves of the house behind: the lens stands north of the house (room below zero), ROOM_NEG at most
      const door = softRoom(10.5, 15.6, run0, behind);
      assert(door < 0 && door >= -ROOM_NEG && 15.6 + door <= 16 - EAVES - PULL_GAP + 1e-9, `under the eaves: room ${door.toFixed(2)}`);
      eq(softRoom(10.5, 16.6, run0, behind), -ROOM_NEG, 'deep in a north door: ROOM_NEG');
      // walking out of a south door the house lets go evenly (no jump at the wall)
      const south = buildingRects([{ x0: 8, z0: 4, w: 5, d: 6 }]);   // south face 10, eaves 10.6
      let last = null;
      for (let z = 9.0; z < 14; z += 0.05) { const v = softRoom(10.5, z, run0, south); if (last != null) assert(Math.abs(v - last) <= 0.05 * 1.0001, `south door step at ${z.toFixed(2)}: ${(v - last).toFixed(3)}`); last = v; }
      eq(softRoom(10.5, 30, run0, south), run0, 'far south of it: the near pose');
      // Lipschitz: over random houses, the room changes by at most sqrt(1 + SOFT^2) x the distance moved (no step anywhere)
      let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const L = Math.hypot(1, SOFT) + 1e-6;
      for (let t = 0; t < 400; t++) {
        const rs = buildingRects(Array.from({ length: 6 }, () => ({ x0: rnd() * 30, z0: rnd() * 30, w: 2 + rnd() * 6, d: 2 + rnd() * 5 })));
        const x = rnd() * 34 - 2, z = rnd() * 34 - 2, ang = rnd() * 2 * Math.PI, h = 0.01 + rnd() * 0.3;
        const d = Math.abs(softRoom(x + h * Math.cos(ang), z + h * Math.sin(ang), run0, rs) - softRoom(x, z, run0, rs));
        assert(d <= L * h, `a step of ${h.toFixed(3)} m changed the room ${d.toFixed(3)} m at ${x.toFixed(2)}, ${z.toFixed(2)}`);
      }
      eq(cranePose(run0, 1.9, run0 + 1).run, run0, 'room enough: the near pose as it is');
      // the tilt climbs evenly with the room (an even room is an even tilt), up to CRANE_MAX
      const y0 = NEAR.dist * Math.sin(NEAR.pitch * D2R), slope = (CRANE_MAX - NEAR.pitch) / run0;
      for (let rr = -ROOM_NEG; rr < run0; rr += 0.1) {
        const c = cranePose(run0, y0, rr), p = Math.atan2(c.y, c.run) / D2R;
        const want2 = rr <= 0 ? CRANE_MAX : NEAR.pitch + slope * (run0 - rr);
        assert(Math.abs(p - want2) < 1e-6, `room ${rr.toFixed(1)}: tilt ${p.toFixed(2)} (want ${want2.toFixed(2)})`);
        assert(Math.abs(c.run - c.shift - rr) < 1e-9, 'the lens stands room m south of the hero');
        assert(Math.hypot(c.run, c.y) >= PULL_MIN - 1e-9, `room ${rr.toFixed(1)}: PULL_MIN`);
      }
    },
  },
  {
    name: 'near camera: a house 1 to 8 m behind the hero: the lens never stands in or over it, cranes up toward the top-down, hero in frame',
    fn() {
      const hero = { x: 164.5, z: 131.5 };
      let lastPitch = 0;
      for (const d of [8, 7, 5, 4, 3, 2, 1]) {
        const blds = [{ x0: 150, z0: 131 + d, w: 30, d: 6 }], rects = buildingRects(blds);   // the verifier's d: the d-th cell south of the hero's is the house's wall
        const cam = createNearCam(), o = { ...opts, rects };
        let f = null; for (let i = 0; i < 120; i++) f = cam.frame({ on: true, hero, zoom: 1 }, DT, BASE(), o);
        const lens = lensOf(f);
        for (const dx of [-LENS_W, 0, LENS_W]) assert(!rects.some((r) => inRect(lens.x + dx, lens.z, r)), `d ${d}: lens over the house (eaves too) at ${lens.x.toFixed(2)}, ${lens.z.toFixed(2)}`);
        assert(lens.z <= rects[0].z0 - PULL_GAP + 1e-9, `d ${d}: PULL_GAP in front of the eaves`);
        assert(f.dist >= PULL_MIN - 1e-6, `d ${d}: ${f.dist.toFixed(2)} m from the look point`);
        assert(f.pitch <= CRANE_MAX * D2R + 1e-6, `d ${d}: tilt ${(f.pitch / D2R).toFixed(1)}`);
        assert(f.pitch >= lastPitch - 1e-9, `d ${d}: the closer the wall, the steeper (${(f.pitch / D2R).toFixed(1)} after ${(lastPitch / D2R).toFixed(1)})`);
        lastPitch = f.pitch;
        const c = place(f);
        for (const y of [0, 1.9]) {
          const v = new THREE.Vector3(hero.x, y, hero.z).project(c);
          assert(Math.abs(v.x) < 0.9 && Math.abs(v.y) < 0.9 && v.z < 1, `d ${d}: hero ${y ? 'head' : 'feet'} in frame (${v.x.toFixed(2)}, ${v.y.toFixed(2)})`);
        }
        if (d === 1) assert(f.pitch > 70 * D2R, `a wall right behind: close to the top-down (${(f.pitch / D2R).toFixed(1)})`);
        if (d === 8) assert(Math.abs(f.pitch - NEAR.pitch * D2R) < 1e-6, 'room enough: the low view');
      }
      // a hero under the eaves of the house behind or in its north door: the lens stands north of the house's walls (and of
      // its eaves while the hero is within ROOM_NEG - PULL_GAP of their edge), and the hero stays above the action bar
      for (const hz of [131.2, 131.4, 131.6, 132.1]) {
        const blds = [{ x0: 160, z0: 131.6, w: 8, d: 6 }], rects = buildingRects(blds);
        const cam = createNearCam(); let f = null;
        for (let i = 0; i < 120; i++) f = cam.frame({ on: true, hero: { x: 163.5, z: hz }, zoom: 1 }, DT, BASE(), { ...opts, rects });
        const lens = lensOf(f);
        assert(lens.z < 131.6, `door at ${hz}: lens ${lens.x.toFixed(2)}, ${lens.z.toFixed(2)} over the walls`);
        if (hz - rects[0].z0 <= ROOM_NEG - PULL_GAP) assert(!rects.some((r) => inRect(lens.x, lens.z, r)), `door at ${hz}: lens over the eaves`);
        const c = place(f);
        for (const y of [0, 1.9]) { const v = new THREE.Vector3(163.5, y, hz).project(c); assert(Math.abs(v.x) < 0.9 && v.y > -0.55 && v.y < 0.9 && v.z < 1, `door at ${hz}: hero ${y ? 'head' : 'feet'} above the action bar (${v.x.toFixed(2)}, ${v.y.toFixed(2)})`); }
      }
      // a house beside the hero on the shoulder side: the lens steps over the hero, not over the house
      const beside = buildingRects([{ x0: 165.4, z0: 125, w: 6, d: 12 }]);   // eaves edge 0.3 m east of the hero
      const sc = createNearCam(); let sf = null;
      for (let i = 0; i < 200; i++) sf = sc.frame({ on: true, hero, zoom: 1 }, DT, BASE(), { ...opts, rects: beside });
      const sl = lensOf(sf);
      assert(!beside.some((r) => inRect(sl.x, sl.z, r)), `lens at ${sl.x.toFixed(2)}, ${sl.z.toFixed(2)} stands over the house`);
      // only buildings count (a bush or a rock is a blocked map cell, but the lens looks over it): footprint plus eaves
      const bs = buildingSolid([{ x0: 10, z0: 20, w: 4, d: 3 }]);
      assert(bs(9, 19) && bs(14, 23) && bs(12, 21), 'the footprint and the eaves');
      assert(!bs(8, 21) && !bs(15, 21) && !bs(12, 18) && !bs(12, 24), 'nothing past the eaves');
      assert(!buildingSolid([])(0, 0) && !buildingSolid(null)(0, 0), 'no buildings');
      // near in, the see-through aims at the legs and waist (low props thin there); the renderer's 1.0 when out
      const fin = run(createNearCam(), TOWN, 3).pop();
      assert(Math.abs(fin.hpose.seeY - SEE_Y) < 1e-9, `see focus ${fin.hpose.seeY}`);
    },
  },
  {
    name: 'near camera: walking every street of every town past house corners, the tilt moves at most 4 degrees in a 50 ms frame and the lens never stands over a house',
    fn() {
      // every straight run of open cells (rows east and west, columns north and south, and diagonals), at the hero's
      // walking speed (PLAYER_SPEED: 4.5 tiles/s, 0.225 m in a 50 ms frame); the verifier's street was world row 123 from x 57
      const STEP = 0.225, DTF = 0.05, CAP = 4;
      let worst = { dp: 0 }, walks = 0, frames = 0, overHouse = 0, overEaves = 0, heroOut = 0, sawWorld123 = false, maxD = 0;
      const tally = { 'larger than 2 degrees': 0 }, seen = [];
      for (const T of towns()) {
        const { col, rects, blds } = T, H = col.length, W = col[0].length;
        const open = (x, y) => y >= 0 && y < H && x >= 0 && x < W && col[y][x] === '.';
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
          const norm = Math.hypot(dx, dy);
          for (let y0 = 1; y0 < H - 1; y0 += dx && dy ? 5 : (dy ? 1 : 2)) {
            for (let x0 = 1; x0 < W - 1; x0 += dx && dy ? 5 : (dy ? 2 : 1)) {
              if (!open(x0, y0) || open(x0 - dx, y0 - dy)) continue;   // a run starts here
              let n = 0; while (open(x0 + dx * (n + 1), y0 + dy * (n + 1))) n++;
              if (n < 10) continue;
              walks++;
              if (T.key === 'world' && y0 === 123 && dy === 0 && dx === 1 && x0 <= 57 && x0 + n >= 57) sawWorld123 = true;
              const cam = createNearCam(); let prev = null;
              const len = n * norm;
              for (let s = 0, i = 0; s <= len; s += STEP, i++) {
                const hx = x0 + 0.5 + dx / norm * s, hz = y0 + 0.5 + dy / norm * s;
                const f = cam.frame({ on: true, hero: { x: hx, z: hz }, zoom: 1 }, DTF, BASE(), { ...opts, rects });
                frames++;
                const lens = lensOf(f), heroIn = rects.some((r) => inRect(hx, hz, r));
                if (!heroIn) {
                  heroOut++;
                  if (blds.some((b) => lens.x > b.x0 && lens.x < b.x0 + b.w && lens.z > b.z0 && lens.z < b.z0 + b.d)) { overHouse++; if (seen.length < 4) seen.push({ zone: T.key, hero: [+hx.toFixed(2), +hz.toFixed(2)], lens: [+lens.x.toFixed(2), +lens.y.toFixed(2), +lens.z.toFixed(2)], dir: [dx, dy], i }); }
                  if (rects.some((r) => inRect(lens.x, lens.z, r))) overEaves++;
                }
                if (prev) {
                  const dp = Math.abs(f.pitch - prev.pitch) / D2R;
                  if (dp > 2) tally['larger than 2 degrees']++;
                  if (dp > worst.dp) worst = { dp, zone: T.key, at: [+hx.toFixed(2), +hz.toFixed(2)], dir: [dx, dy] };
                  const dl = Math.hypot(lens.x - prev.lens.x, lens.y - prev.lens.y, lens.z - prev.lens.z);
                  if (dl > maxD) maxD = dl;
                }
                prev = { pitch: f.pitch, lens };
              }
            }
          }
        }
      }
      assert(walks > 1000 && sawWorld123, `walks ${walks}, the verifier's street ${sawWorld123}`);
      assert(worst.dp <= CAP, `tilt step ${worst.dp.toFixed(2)} degrees in one frame: ${JSON.stringify(worst)}`);
      eq(overHouse, 0, `lens over a house's walls in ${overHouse} of ${heroOut} frames with the hero outside every house and its eaves ${JSON.stringify(seen)}`);
      // the shoulder step takes a moment to slide over (SIDE_IN): the lens may cross the eaves' edge meanwhile, never the walls
      assert(overEaves <= heroOut * 0.001, `lens over the eaves in ${overEaves} of ${heroOut} frames`);
      assert(maxD < 1, `the lens moved ${maxD.toFixed(2)} m in one frame`);
    },
  },
  {
    name: 'near camera: the ground pick goes through the near camera (round trip, hero in frame, screen up is north)',
    fn() {
      const cam = createNearCam();
      const hero = { x: 40.5, z: 30.5 };
      const pose = cam.frame({ on: true, hero, zoom: 1 }, DT, { pitch: 40 * D2R, dist: 20, fov: 30, target: { x: hero.x, y: 0.9, z: hero.z } }, opts);
      const c = place(pose);
      // the hero's feet sit in the lower-middle of the frame, a little left of centre (the right shoulder view)
      const feet = new THREE.Vector3(hero.x, 0, hero.z).project(c);
      assert(feet.x < 0 && feet.x > -0.45 && feet.y < 0 && feet.y > -0.95, `feet at ${feet.x.toFixed(2)}, ${feet.y.toFixed(2)}`);
      const head = new THREE.Vector3(hero.x, 1.9, hero.z).project(c);
      assert(head.y < 0.6 && head.y > feet.y, 'the head is in frame');
      // a click on any ground point near the hero lands on that point (to 1 cm)
      for (const [dx, dz] of [[0, 0], [3, -4], [-2, -8], [5, -1], [-1, 1.2]]) {
        const p = new THREE.Vector3(hero.x + dx, 0, hero.z + dz), n = p.clone().project(c);
        const hit = pickGround(c, n.x, n.y);
        assert(hit && hit.distanceTo(p) < 0.01, `pick ${dx},${dz}: ${hit && hit.toArray().map((v) => v.toFixed(2))}`);
      }
      // a click above the hero on screen walks north, right of the hero walks east (the keys and the minimap agree)
      const up = pickGround(c, feet.x, feet.y + 0.25), right = pickGround(c, feet.x + 0.25, feet.y);
      assert(up.z < hero.z - 1 && hero.z - up.z > 4 * Math.abs(up.x - hero.x), `up the screen is north (${up.x.toFixed(2)}, ${up.z.toFixed(2)})`);
      assert(right.x > hero.x + 0.5 && right.x - hero.x > 4 * Math.abs(right.z - hero.z), `right on screen is east (${right.x.toFixed(2)}, ${right.z.toFixed(2)})`);
      // a click on the sky meets no ground (the renderer then sends no walk)
      eq(pickGround(c, 0, 0.98), null, 'sky');
    },
  },
];
