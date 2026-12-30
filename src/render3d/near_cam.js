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
//   softRoom(fx, fz, run, rects) -> m   how far south (the lens's side, yaw 0) of the look point (fx, fz) the lens may
//       stand, run at most, -ROOM_NEG at least, given the buildings' footprints plus eaves (buildingRects). A smooth
//       function of position (it changes by at most SOFT x the distance the hero moves), so the tilt never jumps as a
//       corner passes: a house straight behind holds the lens PULL_GAP in front of its north face; a house beside the
//       lens's line counts less the further its edge is to the side (SOFT m of room per m clear); one the hero stands in
//       (a door, under the eaves) puts the lens north of its face (room below zero, but never over a house north of the
//       hero); one mostly north of the hero lets go as the hero walks out of it to the south (ROOM_SOUTH)
//   cranePose(run0, y0, room) -> { run, y, shift }   the lens's ground run back and its height over the look point when only
//       room m are clear behind (room >= run0: the near pose as it is). The lens stands room m south of the hero (never
//       over the building); the tilt climbs evenly with the room from the near pose to CRANE_MAX (so an even room is an
//       even tilt), the height toward CRANE_Y (over the roofs), PULL_MIN from the look point at least; the look point
//       steps north by shift so the lens still stands where the room allows
//   buildingRects(buildings, pad = EAVES) -> [{ x0, x1, z0, z1 }]   each building's footprint plus its eaves (pad m), from
//       the zone's building list ([{ x0, z0, w, d }] m, renderer3d.js shown.buildings). Only buildings count: a bush or a
//       rock is a blocked map cell too, but the lens looks over it (and the see-through thins it over the hero's legs)
//   buildingSolid(buildings, pad = EAVES) -> (tx, ty) => bool   the 1 m cells those rectangles cover (tests, probes)
//   createNearCam() -> { frame(spec, dt, base, opts), k, want, dev }
//       spec: nearWant's input plus { hero: { x, z } (m), zoom }; base: today's camera this frame
//       { pitch (rad), dist (m), fov (deg), target { x, y, z } (m) }; opts: { horizonPose, groundY, rects, lite }
//       (rects: buildingRects of the zone shown).
//       Returns null when fully out (k = 0: today's camera exactly), else { yaw: 0, pitch, dist, fov, target, hpose? }:
//       hpose (outdoors) is the horizon camera's view settings at the blended tilt, so the fog, far cells, grass and
//       the scenery fade at the lens (zone3d.js SEE.uNearR) are the ones a low view needs.
//
// Occluders: (1) outdoors, a house behind the hero: the lens comes forward to stand in front of it and cranes up
// (softRoom, cranePose). The room is followed at once when it shrinks (it is smooth, so that is never a snap, and the
// lens is never inside or over the building) and let go of at RISE m/s when it grows; (2) scenery within the horizon pose's nearR of the lens fades out;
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
export const SOFT = 0.8;                                // m of room per m a building's edge stands clear of the lens's strip:
                                                        // a corner coming past tilts the view over the metres before it
export const ROOM_NEG = 1;                              // m: the room may go this far below zero (lens north of the hero, the
                                                        // look point stepped north), so a hero under the eaves of a house
                                                        // behind is shot from in front of it (further and the hero sinks
                                                        // under the action bar; deep in a north door the lens is over the eaves)
export const ROOM_SOUTH = 3;                            // m: a house the hero stands in counts less as less than this much of
                                                        // it lies south of the hero (walking out of a south door lets go evenly)
export const RISE = 4;                                  // m/s: the most the followed room grows (coming down from the crane)
const SIDE_IN = 4, SIDE_OUT = 1;                        // 1/s: the shoulder step over the hero (in: quick, it only ever opens
                                                        // the room, which then grows at RISE; out again: slow)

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

export function buildingRects(buildings, pad = EAVES) {
  return (buildings || []).map((b) => ({ x0: b.x0 - pad, x1: b.x0 + b.w + pad, z0: b.z0 - pad, z1: b.z0 + b.d + pad }));
}

export function buildingSolid(buildings, pad = EAVES) {
  const cells = new Set();
  for (const r of buildingRects(buildings, pad)) {
    for (let ty = Math.floor(r.z0); ty < Math.ceil(r.z1); ty++) {
      for (let tx = Math.floor(r.x0); tx < Math.ceil(r.x1); tx++) cells.add(tx * 4096 + ty);
    }
  }
  return (tx, ty) => cells.has(tx * 4096 + ty);
}

export function softRoom(fx, fz, run, rects) {
  let room = run, floor = -ROOM_NEG;
  if (!rects) return room;
  for (const b of rects) {
    const e = Math.max(0, Math.max(b.x0 - fx, fx - b.x1) - LENS_W);   // how far the lens's strip stands clear to the side
    const a = b.z0 - fz, c = b.z1 - fz;                                  // its north and south faces, south of the look point
    // in front of the north face; less as less of the house lies south of the hero (only once the hero is past its north
    // face, so a house wholly behind always counts in full); less the further its edge stands to the side
    const d = Math.max(a - PULL_GAP, -ROOM_NEG) + Math.max(0, Math.min(-a, ROOM_SOUTH - c)) + SOFT * e;
    if (d < room) room = d;
    // a room below zero must not put the lens over a house north of the hero: south of its south face, PULL_GAP clear
    const fl = PULL_GAP - Math.abs(c) - SOFT * e;
    if (fl > floor) floor = fl;
  }
  return Math.max(floor, room);
}

export function cranePose(run0, y0, room) {
  if (!(room < run0)) return { run: run0, y: y0, shift: 0 };
  const r = Math.max(-ROOM_NEG, room), t = clamp(1 - r / run0, 0, 1);
  const p0 = Math.atan2(y0, run0), p = p0 + (CRANE_MAX * D2R - p0) * t;   // the tilt climbs evenly with the room
  let y = Math.max(r * Math.tan(p), y0 + (CRANE_Y - y0) * smooth(t), y0);   // up toward CRANE_Y over the roofs as the room closes
  if (y / Math.sin(p) < PULL_MIN) y = PULL_MIN * Math.sin(p);              // never closer than PULL_MIN to the look point
  const run = y / Math.tan(p);
  return { run, y, shift: run - r };   // shift: the look point steps north by this, so the lens stands r m south of the hero
}

export function createNearCam() {
  let k = null, calm = CALM, roomE = null, want = 0, sideK = 1;
  const dev = { k: 0, want: 0, pull: 1, calm: CALM, room: null };
  return {
    get k() { return k || 0; },
    get want() { return want; },
    dev,
    frame(spec, dt, base, { horizonPose = null, groundY = null, rects = null, lite = false } = {}) {
      const step = clamp(dt || 0, 0, 0.1);
      const s0 = spec || {};
      calm = s0.combat ? 0 : Math.min(CALM, calm + step);
      want = nearWant(s0) && (s0.boss || calm >= CALM) ? 1 : 0;
      if (k == null) k = want;   // the first frame lands where it should (a load into town starts close)
      else k = want ? Math.min(1, k + step / EASE_IN) : Math.max(0, k - step / EASE_OUT);
      Object.assign(dev, { k: +k.toFixed(3), want, calm: +calm.toFixed(2) });
      if (k <= 0 || !s0.hero) { roomE = null; sideK = 1; dev.pull = 1; dev.room = null; return null; }
      const s = smooth(k), place = !!s0.place;
      const P = nearPose({ place, zoom: s0.zoom });
      const gy = (x, z) => { const v = groundY ? groundY(x, z) : 0; return Number.isFinite(v) ? v : 0; };
      const hp0 = !place && horizonPose ? horizonPose({ yaw: 0, pitch: P.pitch, dist: P.dist, lite }, { lite }) : null;
      const lift = hp0 ? hp0.lift : 0.3, side0 = hp0 ? hp0.side : 0;
      const pr = P.pitch * D2R, run0 = P.dist * Math.cos(pr), y0 = P.dist * Math.sin(pr);
      const hx = s0.hero.x, hz = s0.hero.z, walls = rects && !place ? rects : null;   // below ground: no crane (the boss push-in frames it)
      // the shoulder offset would hang the lens over a house beside the hero, or close the room behind: step the lens
      // over the hero (SIDE_IN; back out at SIDE_OUT, so the look point slides and the room with it changes evenly)
      if (walls && side0) {
        const xs = hx + side0, rS = softRoom(xs, hz, run0, walls), lz = hz + Math.max(-ROOM_NEG, rS);
        const inside = (x, z, b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1;
        const over = walls.some((b) => inside(xs, lz, b) && !inside(hx, hz, b));
        const sw = over || rS < softRoom(hx, hz, run0, walls) - 0.5 ? 0 : 1;
        sideK += clamp(sw - sideK, -SIDE_IN * step, SIDE_OUT * step);
      } else sideK = 1;
      const side = side0 * sideK;
      // a house behind the hero: come forward of it and crane up. The room is smooth in the hero's position, so it is
      // followed at once when it shrinks (the lens is never over the house) and let go of at RISE m/s when it grows
      const room = softRoom(hx + side, hz, run0, walls);
      roomE = roomE == null || room < roomE ? room : Math.min(room, roomE + RISE * step);
      dev.pull = +(roomE / run0).toFixed(3); dev.room = +roomE.toFixed(3);
      const cp = cranePose(run0, y0, roomE);
      const nPitch = Math.atan2(cp.y, cp.run), nDist = Math.hypot(cp.run, cp.y);
      const tt = { x: hx + side, y: gy(hx, hz) + (hp0 ? LOOK_Y : 0.9 + lift), z: hz - cp.shift };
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
