// Low quality ground (look3 lane, 2026-12-01; rclook re-score rows "Lampfall PHONE" and Top 10 item 6). At Low quality
// (phones, ?q3d=low) and with ?ground=off the ground kit is off (ground_kit.js createGroundKit returns null), so its
// shader cobbles are not drawn. zone3d.js used to lay a Floor_UnevenBrick tile mesh on every plaza tile instead. At phone
// size that brick texture blurred to a flat smear, and a style tint multiplied straight onto it (Lampfall's granite
// #66686c, Highdrove's #6e5e50, the Rootbound's roots) took the yard to about a quarter of the desktop cobbles'
// brightness: at dusk Lampfall's plaza was a black void with stair-stepped tile edges.
//
// Now a stone plaza at Low quality is drawn by the ground shader itself (zone3d.js groundMaterial: the plaza is class 2,
// stone, painted in the zone's plaza colour, edges broken by noise), the way desktop draws it (the kit's cobbles are
// that same colour). Only a plank plaza keeps its tiles, exactly where the ground kit draws planks too.
//
//   plazaTilesWithoutKit(zone)   true: the zone's plaza is planks, drawn as tile meshes whenever the kit's cobbles are off
//   PLANK_STYLES                 the zone styles with a plank plaza (= ground_plan.js PLANK_PLAZA; qa/tests/low_ground
//                                .test.mjs keeps the two equal)

export const PLANK_STYLES = new Set(['mill']);

/** True when a zone's plaza is drawn as tiles where the ground kit's shader cobbles are off (a plank plaza). */
export function plazaTilesWithoutKit(zone) {
  return !!(zone && PLANK_STYLES.has(zone.style));
}
