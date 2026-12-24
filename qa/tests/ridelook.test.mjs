// Lane rideknock (playtest 2026-12-22, Peyton), its looks only (int102): "the carts and boats are buggy as all get out". The ore
// cart was a solid box with a lid, and a boat ran through the bridges it passes. The rest of the lane (foes that leap instead of
// throwing heroes, rides that keep two friends' boats apart) is not in this train: back in its own lane (rideknock tests there).
import { assert, eq } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import * as THREE from '../../src/vendor/three/three.module.min.js';

const { oreCart, CART_FLOOR, SEAT_Y } = await import('../../src/render3d/boats.js');
const { propOf, makeVehicle, rideFloor, bridgeLift, boarded } = await import('../../src/render3d/realm3d.js');
const C = buildContent();

export const tests = [
  {
    name: 'ridelook: the ore cart is hollow: open above, a floor and a bench inside, four walls round them',
    fn() {
      const g = makeVehicle('cart'); g.updateMatrixWorld(true);
      eq(rideFloor('cart'), CART_FLOOR); eq(rideFloor('ferry'), 0);
      const m = oreCart(); m.updateMatrixWorld(true);
      const ray = new THREE.Raycaster(), hit = (o, d) => { ray.set(new THREE.Vector3(...o), new THREE.Vector3(...d)); const h = ray.intersectObject(g, true); return h.length ? h[0] : null; };
      const down = (x, z) => hit([x, 5, z], [0, -1, 0]).point.y;
      for (const [x, z] of [[0, 0.4], [0.35, 0.5], [-0.35, 0.3], [0.3, -0.6], [0, -0.6]]) assert(Math.abs(down(x, z) - CART_FLOOR) < 0.03, `the floor at ${x},${z} (${down(x, z).toFixed(2)})`);
      assert(Math.abs(down(0, -0.12) - CART_FLOOR - SEAT_Y) < 0.03, 'the bench under the rider');
      for (const d of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) for (const y of [0.4, 0.6, 0.8]) assert(hit([0, y, 0.2], d) && hit([0, y, 0.2], d).distance > 0.3, `a wall at ${y} toward ${d}`);
      m.geometry.computeBoundingBox(); assert(m.geometry.boundingBox.min.y > -0.02, 'the wheels stand on the ground');
      assert(SEAT_Y + CART_FLOOR < 0.9 && !hit([0, 1.0, 0], [0, 1, 0]), 'nothing over her');
      const st = propOf({ t: 'ep_ore_cart', x: 384, y: 276 }); assert(st.userData.moored && st.getObjectByName('ore_cart'), 'the cart at the station is the same cart, and gives way to a ride there');
    },
  },
  {
    name: 'ridelook: a ferry rises over the bridges it passes, lies on the water elsewhere, and stepping aboard is not drawn as a dart',
    fn() {
      const W = C.zones.world, V = C.zones.valewyn;
      assert(bridgeLift(V, 350.5, 72) > 0.4 && bridgeLift(V, 350.5, 97) > 0.4 && bridgeLift(W, 246.5, 145) > 0.4, 'over the decks');
      eq(bridgeLift(V, 350.5, 50), 0); eq(bridgeLift(W, 236.5, 116), 0, 'at the pier she floats');
      assert(boarded({ x: 0, y: 0 }, { x: 80, y: 0, flight: {} }) && !boarded({ x: 0, y: 0, flight: {} }, { x: 6, y: 0, flight: {} }) && !boarded({ x: 0, y: 0 }, { x: 80, y: 0 }), 'only a ride\'s own jump');
    },
  },
];
