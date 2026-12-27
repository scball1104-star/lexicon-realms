// Near camera (nearcam lane, BACKLOG 244, Scott 2026-12-25 "approved for all recs"). An OPTION behind ?cam=near
// (camNear below, read the same way as gfx_flag.js; gfx_flag.js itself stays the shared file byte for byte); with the flag off renderer3d.js never calls this file and today's camera is untouched.
// Pure: no THREE, no DOM, no sim (tests run it in Node).
//
// Out of combat on a desktop the camera comes in close and low behind the hero's right shoulder: the town, a talk
// scene (talk_cam.js eases from this camera, so a talk starts from the close view) and a boss entrance (boss_cam.js
// pushes in from it, so the boss card is shot low). When a fight starts it eases back out to today's top-down camera,
// and once the fight has been over for CALM seconds it eases in again. It stays north-up (yaw 0: screen up is world
// north), so the keys, the minimap and click-to-move mean what they mean today; the click picks the ground through
// the live camera (renderer3d.js devToGround), so it follows this one too. While it is in, a click never picks the
// hero's own body (from behind the shoulder it stands in front of whoever the player clicks: renderer3d.js pick).
//
//   nearWant({ on, touch, flight, horizon, combat, boss, place }) -> 0 | 1   the camera this frame wants
//       on: the flag; touch: a phone or tablet (never: phones keep today's camera); flight: the Lantern Kite;
//       horizon: the player's own horizon camera is on (it wins); combat: the followed hero is in combat;
//       boss: the boss intro card is up (view.bossCam: the entrance is shot close even though the fight has begun);
//       place: indoors or below ground (only the boss entrance comes in there, to the NEAR_PLACE pose)
//   nearPose({ place, zoom }) -> { pitch (deg), dist (m) }   the full near pose; the zoom keys still move it a little
//   clearRun(fx, fz, run, solid) -> m   how far south (the lens's side, yaw 0) of the look point (fx, fz) the lens may
//       stand: PULL_GAP short of the first blocked cell (solid(tx, ty), 1 m cells) in a strip LENS_W wide, run at most
//   cranePose(run0, y0, room) -> { run, y, shift }   the lens's ground run back and its height over the look point when only
//       room m are clear behind (room >= run0: the near pose as it is). It never stands over the building: the run
//       shrinks to the room and the lens climbs toward CRANE_Y (toward today's top-down), PULL_MIN from the look point
//       at least, tilt CRANE_MAX at most
//   buildingSolid(buildings, pad = EAVES) -> (tx, ty) => bool   the cells a building stands on, its eaves (pad m) too, from
//       the zone's building list ([{ x0, z0, w, d }] m, renderer3d.js shown.buildings). Only buildings count: a bush or a
//       rock is a blocked map cell too, but the lens looks over it (and the see-through thins it over the hero's legs)
//   createNearCam() -> { frame(spec, dt, base, opts), k, want, dev }
//       spec: nearWant's input plus { hero: { x, z } (m), zoom }; base: today's camera this frame
//       { pitch (rad), dist (m), fov (deg), target { x, y, z } (m) }; opts: { horizonPose, groundY, solid, lite }.
//       Returns null when fully out (k = 0: today's camera exactly), else { yaw: 0, pitch, dist, fov, target, hpose? }:
//       hpose (outdoors) is the horizon camera's view settings at the blended tilt, so the fog, far cells, grass and
//       the scenery fade at the lens (zone3d.js SEE.uNearR) are the ones a low view needs.
//
// Occluders: (1) outdoors, a wall or house cell behind the hero: the lens comes forward to stand in front of it and
// cranes up (cranePose), eased fast in and slow out so it never pops, so it is never inside or over the building; (2) scenery within the horizon pose's nearR of the lens fades out;
// (3) the cutaway (renderer3d.js) fades any roof or upper wall that covers the hero, the target or a quest giver;
// (4) low props (bushes, fences, carts: cutaway.js lrLow) thin where they cover the hero's body: near in, the band is
// aimed lower (hpose.seeY, the hero's legs and waist instead of the chest), since a low lens looks at the legs through them.

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
// The flag. On with ?cam=near, or localStorage lr_cam = 'near'. Desktop only: nearWant drops it on a touch device.
export function camNear() {
  try {
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('cam') === 'near') return true;
    if (typeof localStorage !== 'undefined' && localStorage.getItem('lr_cam') === 'near') return true;
  } catch (e) { /* no storage */ }
  return false;
}

export const NEAR = { pitch: 18, dist: 6.2 };          // outdoors: a little over head height and a few steps back
export const NEAR_PLACE = { pitch: 28, dist: 13 };     // indoors and below ground (boss entrances only): lower than today's
                                                        // 40 degrees but far enough back that boss_cam.js fits the hero and
                                                        // the boss in the band (closer, the boss leaves the top of the frame)
export const NEAR_DIST = [4.4, 7.6];                    // m: the zoom keys move the outdoor pose inside this
export const LOOK_Y = 1.2;                              // m over the ground at the hero: the whole body stands above the action bar
export const EASE_IN = 0.9;                             // s: in, once the fight is over (and at a talk or a boss card)
export const EASE_OUT = 0.45;                           // s: out, when a fight starts (quick: the fight needs the view)
export const CALM = 0.8;                                // s out of combat before it comes back in (no flicker between pulls)
export const PULL_MIN = 4.5;                            // m: the closest the lens comes to the look point (closer and the
                                                        // hero fills the screen): with a wall close behind it climbs instead
export const PULL_GAP = 0.5;                            // m: kept between the lens and the first blocked cell
export const LENS_W = 0.5;                              // m each side of the lens's line: the strip that must be clear
export const CRANE_Y = 7.5;                             // m over the look point with a wall right behind: the view from above
export const CRANE_MAX = 85;                            // degrees: the steepest tilt (straight down has no up for lookAt)
export const EAVES = 0.6;                               // m: a roof stands this far out past a building's walls
export const SEE_Y = 0.35;                              // m over the ground: the see-through's focus near in (renderer: 1.0)
const PULL_IN = 8, PULL_OUT = 2.5;                      // 1/s

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (k) => { const t = clamp(k, 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, s) => a + (b - a) * s;

export function nearWant({ on = false, touch = false, flight = false, horizon = false, combat = false, boss = false, place = false } = {}) {
  if (!on || touch || flight || horizon) return 0;
  if (boss) return 1;
  if (place || combat) return 0;
  return 1;
}

export function nearPose({ place = false, zoom = 1 } = {}) {
  if (place) return { pitch: NEAR_PLACE.pitch, dist: NEAR_PLACE.dist };
  return { pitch: NEAR.pitch, dist: clamp(NEAR.dist / Math.sqrt(zoom || 1), NEAR_DIST[0], NEAR_DIST[1]) };
}

export function clearRun(fx, fz, run, solid) {
  if (!solid) return run;
  for (let s = 0.25; s <= run + PULL_GAP; s += 0.25) {
    const ty = Math.floor(fz + s);
    if (solid(Math.floor(fx - LENS_W), ty) || solid(Math.floor(fx), ty) || solid(Math.floor(fx + LENS_W), ty)) return clamp(s - 0.25 - PULL_GAP, 0, run);
  }
  return run;
}

export function buildingSolid(buildings, pad = EAVES) {
  const cells = new Set();
  for (const b of buildings || []) {
    for (let ty = Math.floor(b.z0 - pad); ty < Math.ceil(b.z0 + b.d + pad); ty++) {
      for (let tx = Math.floor(b.x0 - pad); tx < Math.ceil(b.x0 + b.w + pad); tx++) cells.add(tx * 4096 + ty);
    }
  }
  return (tx, ty) => cells.has(tx * 4096 + ty);
}

export function cranePose(run0, y0, room) {
  if (!(room < run0)) return { run: run0, y: y0, shift: 0 };
  const r = Math.max(0, room), t = 1 - r / run0;
  let y = Math.max(y0 + (CRANE_Y - y0) * smooth(t), Math.sqrt(Math.max(0, PULL_MIN * PULL_MIN - r * r)));
  y = Math.max(y, y0);
  const run = Math.max(r, y / Math.tan(CRANE_MAX * D2R));   // the steepest tilt
  return { run, y, shift: run - r };   // shift: the look point steps north by this, so the lens still stands in front of the wall
}

export function createNearCam() {
  let k = null, calm = CALM, pull = 1, want = 0, sideK = 1;
  const dev = { k: 0, want: 0, pull: 1, calm: CALM };
  return {
    get k() { return k || 0; },
    get want() { return want; },
    dev,
    frame(spec, dt, base, { horizonPose = null, groundY = null, solid = null, lite = false } = {}) {
      const step = clamp(dt || 0, 0, 0.1);
      const s0 = spec || {};
      calm = s0.combat ? 0 : Math.min(CALM, calm + step);
      want = nearWant(s0) && (s0.boss || calm >= CALM) ? 1 : 0;
      if (k == null) k = want;   // the first frame lands where it should (a load into town starts close)
      else k = want ? Math.min(1, k + step / EASE_IN) : Math.max(0, k - step / EASE_OUT);
      Object.assign(dev, { k: +k.toFixed(3), want, calm: +calm.toFixed(2) });
      if (k <= 0 || !s0.hero) { pull = 1; sideK = 1; dev.pull = 1; return null; }
      const s = smooth(k), place = !!s0.place;
      const P = nearPose({ place, zoom: s0.zoom });
      const gy = (x, z) => { const v = groundY ? groundY(x, z) : 0; return Number.isFinite(v) ? v : 0; };
      const hp0 = !place && horizonPose ? horizonPose({ yaw: 0, pitch: P.pitch, dist: P.dist, lite }, { lite }) : null;
      // a wall or a house behind the hero: come forward of it and crane up (fast); let go slowly
      const lift = hp0 ? hp0.lift : 0.3, side0 = hp0 ? hp0.side : 0, side = side0 * sideK;
      const pr = P.pitch * D2R, run0 = P.dist * Math.cos(pr), y0 = P.dist * Math.sin(pr);
      const room = place ? 1 : clearRun(s0.hero.x + side, s0.hero.z, run0, solid) / run0;   // below ground: no crane (the boss push-in frames it)
      pull = room < pull ? lerp(pull, room, 1 - Math.exp(-step * PULL_IN)) : lerp(pull, room, 1 - Math.exp(-step * PULL_OUT));
      if (Math.abs(pull - room) < 0.002) pull = room;
      dev.pull = +pull.toFixed(3);
      const cp = cranePose(run0, y0, run0 * pull);
      // the shoulder offset would hang the lens over a building beside the hero: step it over the hero (eased)
      if (solid && !place) {
        const lz = Math.floor(s0.hero.z - cp.shift + cp.run), over = solid(Math.floor(s0.hero.x + side0), lz) || solid(Math.floor(s0.hero.x + side0 - LENS_W), lz) || solid(Math.floor(s0.hero.x + side0 + LENS_W), lz);
        const sw = over ? 0 : 1;
        sideK = lerp(sideK, sw, 1 - Math.exp(-step * (sw < sideK ? PULL_IN : PULL_OUT)));
        if (Math.abs(sideK - sw) < 0.002) sideK = sw;
      }
      const nPitch = Math.atan2(cp.y, cp.run), nDist = Math.hypot(cp.run, cp.y);
      const tt = { x: s0.hero.x + side, y: gy(s0.hero.x, s0.hero.z) + (hp0 ? LOOK_Y : 0.9 + lift), z: s0.hero.z - cp.shift };
      const pitch = lerp(base.pitch, nPitch, s), dist = lerp(base.dist, nDist, s);
      const fov = lerp(base.fov, hp0 ? hp0.fov : base.fov, s);
      const out = {
        yaw: 0, pitch, dist, fov,
        target: { x: lerp(base.target.x, tt.x, s), y: lerp(base.target.y, tt.y, s), z: lerp(base.target.z, tt.z, s) },
      };
      // outdoors: the horizon camera's view settings at the blended tilt (fog, far cells, grass, the fade at the lens)
      if (hp0) {
        out.hpose = { ...horizonPose({ yaw: 0, pitch: pitch * R2D, dist, lite }, { lite }), yaw: 0, pitch, dist, fov };
        out.hpose.seeY = lerp(1.0, gy(s0.hero.x, s0.hero.z) + SEE_Y, s);   // the see-through's focus (renderer: 1.0 today)
      }
      return out;
    },
  };
}
