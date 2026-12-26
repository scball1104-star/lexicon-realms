// The HD tier's code (gfxint F3, 2026-12-25): gfx_light.js, gfx_tier.js, world_hd.js and sky_phys.js (gfx_hdri.js comes
// with gfx_light.js) are fetched only with the HD flag on (gfx_flag.js, ?gfx=hd). With it off no HD module is requested
// and the stubs below answer "off". With it on, the top-level await holds every module that imports this one until the
// four are in, so they are used as plainly as a static import was (the same order, the same frame).
import { gfxHD } from './gfx_flag.js';

const on = gfxHD();
const [light, tier, world, phys] = on
  ? await Promise.all([import('./gfx_light.js'), import('./gfx_tier.js'), import('./world_hd.js'), import('./sky_phys.js')])
  : [null, null, null, null];

/** light: gfx_light.js or null; tier: gfx_tier.js or a stub whose gfxTier() is null; world: world_hd.js or a stub whose
 *  HDW.on is false (every world_hd.js call sits behind it); phys: sky_phys.js or null. */
export const HD = Object.freeze({
  on,
  light,
  tier: tier || Object.freeze({ gfxTier: () => null }),
  world: world || Object.freeze({ HDW: Object.freeze({ on: false }) }),
  phys,
});
