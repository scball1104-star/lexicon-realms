// Near camera (nearcam lane, BACKLOG 244): the flag, the state machine (near in town, out in combat, back in after,
// phones and the horizon camera ignore it), the crane in front of walls (never in or over a house), and the ground pick through the near camera.
import { assert, eq } from './_helpers.mjs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { camNear } from '../../src/render3d/near_cam.js';
import { horizonPose } from '../../src/render3d/horizon_cam.js';
import {
  createNearCam, nearWant, nearPose, clearRun, cranePose, NEAR, NEAR_PLACE, EASE_IN, EASE_OUT, CALM, PULL_MIN, PULL_GAP, LENS_W, CRANE_MAX, SEE_Y, buildingSolid,
} from '../../src/render3d/near_cam.js';

const D2R = Math.PI / 180;
// today's town camera at zoom 1 (renderer3d.js: TOWN_PITCH 57 degrees, DIST 20 x TOWN_DIST 1.3, FOV 30)
const BASE = () => ({ pitch: 57 * D2R, dist: 26, fov: 30, target: { x: 159.5, y: 0.9, z: 145.5 } });
const TOWN = { on: true, hero: { x: 159.5, z: 145.5 }, zoom: 1 };
const DT = 1 / 60;
const opts = { horizonPose, groundY: () => 0 };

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
    name: 'near camera: open ground leaves the pose; the clear strip behind stops PULL_GAP short of a wall',
    fn() {
      const fx = 10.5, fz = 10.5, run0 = NEAR.dist * Math.cos(NEAR.pitch * D2R);
      eq(clearRun(fx, fz, run0, () => false), run0, 'open');
      eq(clearRun(fx, fz, run0, null), run0, 'no map');
      const r5 = clearRun(fx, fz, run0, (tx, ty) => ty >= 16);   // a wall whose north face is 5.5 m south of the look point
      assert(r5 <= 5.5 - PULL_GAP && r5 >= 5.5 - PULL_GAP - 0.25, `PULL_GAP short of a wall 5.5 m back (${r5.toFixed(2)})`);
      const side = clearRun(fx, fz, run0, (tx, ty) => tx === 11 && ty >= 13);   // a wall corner 0.5 m to the lens's right
      assert(side <= 2.5 - PULL_GAP, `the strip is LENS_W wide (${side.toFixed(2)})`);
      eq(cranePose(run0, 1.9, run0 + 1).run, run0, 'room enough: the near pose as it is');
    },
  },
  {
    name: 'near camera: a house 1 to 7 m behind the hero: the lens never stands in or over it, cranes up toward the top-down, hero in frame',
    fn() {
      const hero = { x: 164.5, z: 131.5 };
      let lastPitch = 0;
      for (const d of [7, 5, 4, 3, 2, 1]) {
        const solid = (tx, ty) => ty >= 131 + d;   // the verifier's d: the d-th cell south of the hero's is a wall, and all past it
        const cam = createNearCam(), o = { ...opts, solid };
        let f = null; for (let i = 0; i < 120; i++) f = cam.frame({ on: true, hero, zoom: 1 }, DT, BASE(), o);
        const run = f.dist * Math.cos(f.pitch), lens = { x: f.target.x, y: f.target.y + f.dist * Math.sin(f.pitch), z: f.target.z + run };
        for (const dx of [-LENS_W, 0, LENS_W]) assert(!solid(Math.floor(lens.x + dx), Math.floor(lens.z)), `d ${d}: lens over the house at ${lens.x.toFixed(2)}, ${lens.z.toFixed(2)}`);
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
        if (d === 7) assert(Math.abs(f.pitch - NEAR.pitch * D2R) < 1e-6, 'room enough: the low view');
      }
      // eased, not snapped: a camera that was in the open walks up to the wall over a few frames
      const cam = createNearCam(), wall = { ...opts, solid: (tx, ty) => ty >= 132 };
      cam.frame({ on: true, hero, zoom: 1 }, DT, BASE(), opts);
      const steps = []; for (let i = 0; i < 30; i++) steps.push(cam.frame({ on: true, hero, zoom: 1 }, DT, BASE(), wall).pitch);
      assert(steps[0] < steps[29] - 20 * D2R, 'it climbs');
      for (let i = 1; i < steps.length; i++) assert(steps[i] - steps[i - 1] < 12 * D2R, `no snap (frame ${i}: ${((steps[i] - steps[i - 1]) / D2R).toFixed(1)} deg)`);
      // a house beside the hero on the shoulder side, right behind: the lens steps over the hero, not over the house
      const beside = (tx, ty) => tx >= 165 && ty >= 131;   // hero at 164.5, 131.5: the cell east of the hero's is a house
      const sc = createNearCam(); let sf = null;
      for (let i = 0; i < 200; i++) sf = sc.frame({ on: true, hero, zoom: 1 }, DT, BASE(), { ...opts, solid: beside });
      const sl = { x: sf.target.x, z: sf.target.z + sf.dist * Math.cos(sf.pitch) };
      assert(!beside(Math.floor(sl.x), Math.floor(sl.z)), `lens at ${sl.x.toFixed(2)}, ${sl.z.toFixed(2)} stands over the house`);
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
