// WebGPU-only extras for the HD path (gfxwebgpu lane, 2026-12-26, slice 4). Off with ?gpux=off; one at a time with
// ?gpux=nolights / noshafts.
//   - many lights: three's clustered lighting (compute: the point lights sorted into screen tiles and depth slices,
//     each pixel loops only the lights of its cluster), so the lamp pool grows from 6 to GPU_LIGHTS: every lamp,
//     torch, lantern and spell light near the hero lights the scene, not the six strongest
//   - sun shafts: screen-space light shafts through the air, raymarched against the sun's shadow map (GodraysNode),
//     added before the tone map with the sun's own colour and strength, fading out at night and underground
import { ClusteredLighting } from '../../vendor/three_r188/addons/lighting/ClusteredLighting.js';
import { godrays } from '../../vendor/three_r188/addons/tsl/display/GodraysNode.js';
import { T } from './gpu_tsl.js';

const { reference, uniform, vec4, float, clamp } = T;
export const GPU_LIGHTS = 24;   // the point-light pool on the WebGPU path (the WebGL path: 6)
const SHAFT_K = 0.15;           // share of the sun's light the shafts add at full density

export function gpuExtrasOpts(q) {
  const x = String((q && q.get && q.get('gpux')) || '');
  const off = x === 'off', has = (k) => x.split(',').includes(k);
  return { lights: !off && !has('nolights'), shafts: !off && !has('noshafts') };
}

/** before any material compiles: the clustered lighting (renderer.lighting) */
export function installClustered(renderer, opts) {
  if (!opts.lights) return false;
  renderer.lighting = new ClusteredLighting(64, 32, 24, 32);
  return true;
}

/** the post chain's hooks (gpu_post.js): shafts(colour, scenePass) and ready() */
export function createGpuExtras(renderer, scene, camera, opts) {
  const dev = { shafts: false, light: null };
  const sunOf = () => { for (const o of scene.children) if (o.isDirectionalLight && o.castShadow) return o; return null; };
  return {
    dev,
    /** the shafts need the sun's shadow map, made at its first shadow pass */
    ready: () => { const s = sunOf(); return !opts.shafts || !!(s && s.shadow && s.shadow.map); },
    shafts(c, scenePass) {
      const sun = sunOf();
      if (!opts.shafts || !sun || !sun.shadow || !sun.shadow.map) return c;
      const G = godrays(scenePass.getTextureNode('depth'), camera, sun);
      G.resolutionScale = 0.5; G.raymarchSteps.value = 40; G.density.value = 0.6; G.maxDensity.value = 0.5;
      const k = uniform(1);
      const g = G.getTextureNode().r;
      const light = reference('color', 'color', sun).mul(reference('intensity', 'float', sun)).mul(reference('intensity', 'float', sun.shadow));
      dev.shafts = true; dev.light = sun.name || 'sun';
      return vec4(c.rgb.add(light.mul(clamp(g, 0, 1)).mul(float(SHAFT_K)).mul(k)), c.a);
    },
  };
}
