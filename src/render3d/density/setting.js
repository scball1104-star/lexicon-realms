// The HD density setting (density lane, 2026-12-26): its own file so Settings (src/ui/menus.js) can read and set it
// without fetching the density code. Stored on this device in localStorage lr_gfx_density; ?density=<level> wins for
// drivers. Words on the Settings row are drafts for Scott.
export const DENSITY_NAMES = ['off', 'low', 'med', 'high'];
const ls = () => { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; } };
/** 'off' | 'low' | 'med' | 'high' (default 'high'). */
export function densityLevel() {
  try {
    if (typeof location !== 'undefined') { const v = new URLSearchParams(location.search).get('density'); if (DENSITY_NAMES.includes(v)) return v; }
    const s = ls(), v = s && s.getItem('lr_gfx_density');
    if (DENSITY_NAMES.includes(v)) return v;
  } catch { /* no storage */ }
  return 'high';
}
/** Settings: store the level and reload (the zone is rebuilt with it). */
export function setDensity(v, loc = typeof location !== 'undefined' ? location : null) {
  if (!DENSITY_NAMES.includes(v)) return;
  const s = ls();
  try { if (s) s.setItem('lr_gfx_density', v); } catch { /* no storage */ }
  if (!loc) return;
  const u = new URL(loc.href);
  if (u.searchParams.has('density')) { u.searchParams.delete('density'); loc.replace(u.toString()); } else loc.reload();
}
