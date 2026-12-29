// The density layer's entry (density lane, 2026-12-26). density3d.js is fetched only with the HD flag on (gfx_flag.js,
// ?gfx=hd); with it off DN is null, nothing is fetched and every hook (ground_kit.js, zone3d.js) is skipped. The
// top-level await holds the importing modules until it is in, as gfx_hd.js does for the other HD modules.
import { gfxHD } from '../gfx_flag.js';

export const DN = gfxHD() ? await import('./density3d.js') : null;
