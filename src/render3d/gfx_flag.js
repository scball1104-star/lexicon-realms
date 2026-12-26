// HD graphics flag (gfx lanes, 2026-12-24). On with ?gfx=hd, or localStorage lr_gfx = 'hd'.
export function gfxHD() {
  try {
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('gfx') === 'hd') return true;
    if (typeof localStorage !== 'undefined' && localStorage.getItem('lr_gfx') === 'hd') return true;
  } catch (e) { /* no storage */ }
  return false;
}

// Render-only physics flag (phys lane, 2026-12-26, BACKLOG 246). On with ?phys=1, or localStorage lr_phys = '1'. Desktop
// only: renderer3d.js also checks the device and sets PHYS_GATE.on before any zone is built. With it off nothing new is
// fetched (src/render3d/phys/ and the vendored Rapier load only behind it). Physics never feeds the sim.
export function physOn() {
  try {
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('phys') === '1') return true;
    if (typeof localStorage !== 'undefined' && localStorage.getItem('lr_phys') === '1') return true;
  } catch (e) { /* no storage */ }
  return false;
}
/** Set once by renderer3d.js (physOn() on a desktop): zone3d.js then keeps the loose props (barrels, crates, sacks)
 *  as instances, not merged, so src/render3d/phys/ can move them. Off: today's merge, byte for byte. */
export const PHYS_GATE = { on: false };
