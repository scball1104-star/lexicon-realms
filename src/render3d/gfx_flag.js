// HD graphics flag (gfx lanes, 2026-12-24). On with ?gfx=hd, or localStorage lr_gfx = 'hd'.
export function gfxHD() {
  try {
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('gfx') === 'hd') return true;
    if (typeof localStorage !== 'undefined' && localStorage.getItem('lr_gfx') === 'hd') return true;
  } catch (e) { /* no storage */ }
  return false;
}
// Near camera flag (nearcam lane, BACKLOG 244, 2026-12-26). On with ?cam=near, or localStorage lr_cam = 'near'.
// Desktop only: renderer3d.js ignores it on a touch device (near_cam.js nearWant).
export function camNear() {
  try {
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('cam') === 'near') return true;
    if (typeof localStorage !== 'undefined' && localStorage.getItem('lr_cam') === 'near') return true;
  } catch (e) { /* no storage */ }
  return false;
}
