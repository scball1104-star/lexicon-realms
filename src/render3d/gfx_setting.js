// The hidden Settings row for the HD tier (gfxgpu, 2026-12-24; its own file since gfxint F3, 2026-12-25, so Settings can
// offer HD with the flag off without fetching gfx_tier.js). gfx_tier.js re-exports these. Words are drafts for Scott.
const SEEN_KEY = 'lr_gfx_seen';
const ls = () => { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; } };
/** A visit with ?gfx=hd marks this device, so the Settings row shows from then on (players never see it otherwise). */
export function hdNoteSeen() {
  try { if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('gfx') === 'hd') { const s = ls(); if (s) s.setItem(SEEN_KEY, '1'); } } catch { /* no storage */ }
}
export function hdMenuShown() {
  try { const s = ls(); return !!(s && s.getItem(SEEN_KEY) === '1'); } catch { return false; }
}
/** Settings: On stores lr_gfx = 'hd' and reloads; Off removes it (and ?gfx=hd from the address) and reloads. */
export function setHd(on, loc = typeof location !== 'undefined' ? location : null) {
  const s = ls();
  try { if (s) { if (on) s.setItem('lr_gfx', 'hd'); else s.removeItem('lr_gfx'); } } catch { /* no storage */ }
  if (!loc) return;
  const u = new URL(loc.href);
  if (!on && u.searchParams.get('gfx') === 'hd') { u.searchParams.delete('gfx'); loc.replace(u.toString()); } else loc.reload();
}
