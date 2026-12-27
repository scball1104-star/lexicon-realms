// HD graphics flag (gfx lanes, 2026-12-24). On with ?gfx=hd, or localStorage lr_gfx = 'hd'.
export function gfxHD() {
  try {
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('gfx') === 'hd') return true;
    if (typeof localStorage !== 'undefined' && localStorage.getItem('lr_gfx') === 'hd') return true;
  } catch (e) { /* no storage */ }
  return false;
}
