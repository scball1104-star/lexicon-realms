// The HD post chain in TSL, for the WebGPU path (gfxwebgpu lane, 2026-12-26). It stands in for post/hd_post.js and
// answers the same calls renderer3d.js makes of its composer (render, setSize, readBuffer, bloom.setSize,
// grade.uniforms.{vig, desat, tint}), so the renderer's other code paths run unchanged.
//
// One RenderPipeline, linear HDR until the one tone map, in hd_post.js's order:
//   scene pass (half float; MSAA 4x with ?gpupost=msaa) -> GTAO (half res, normals from depth) multiplied in -> bloom (no
//   threshold, low strength, as hd_post.js) -> exposure and the renderer's tone mapping, sRGB -> the zone mood (desat,
//   tint) -> the same cinematic 3D LUT (post/hd_lut.js buildLut, read only) -> vignette, dither -> FXAA to the canvas.
// Plus, WebGPU only (gpu_extras.js): sun light shafts through the fog (GodraysNode), screen space before the tone map.
// Dev (window.__realms.renderer.dev.gpuPost): opts { ao, bloom, lut, aa, shafts } switch live (the pipeline rebuilds);
// ?gpupost=noao,nobloom,nolut,noaa,noshafts sets them at start.
import * as THREE from '../../vendor/three/three.module.min.js';
import { bloom as bloomNode } from '../../vendor/three_r188/addons/tsl/display/BloomNode.js';
import { ao as aoNode } from '../../vendor/three_r188/addons/tsl/display/GTAONode.js';
import { fxaa } from '../../vendor/three_r188/addons/tsl/display/FXAANode.js';
import { buildLut, LUT_SIZE } from '../post/hd_lut.js';
import { T } from './gpu_tsl.js';

const { pass, uniform, vec2, vec3, vec4, float, mix, dot, clamp, fract, screenCoordinate, screenUV, texture3D, renderOutput, Fn } = T;
const BLOOM_STRENGTH = 0.09;   // hd_post.js
const LUM601 = vec3(0.299, 0.587, 0.114);

export function createGpuPost(THREE_, renderer, scene, camera, w, h, { q = null, touch = false, extras = null } = {}) {
  const off = new Set(String((q && q.get && q.get('gpupost')) || '').split(',').filter(Boolean));
  const opts = { ao: !off.has('noao'), bloom: !off.has('nobloom'), lut: !off.has('nolut'), aa: !off.has('noaa'), shafts: !off.has('noshafts'), msaa: off.has('msaa'), bare: off.has('bare'), none: off.has('none') };
  const dev = { opts, frames: 0, builds: 0, errors: [] };

  const lut = new THREE.Data3DTexture(buildLut(LUT_SIZE), LUT_SIZE, LUT_SIZE, LUT_SIZE);
  lut.format = THREE.RGBAFormat; lut.type = THREE.UnsignedByteType;
  lut.minFilter = lut.magFilter = THREE.LinearFilter; lut.wrapS = lut.wrapT = lut.wrapR = THREE.ClampToEdgeWrapping;
  lut.generateMipmaps = false; lut.needsUpdate = true;

  // the zone mood, set by renderer3d.js each frame as it set GradeShader's (grade.uniforms.X.value)
  const U = { vig: uniform(1.0), desat: uniform(0.0), tint: uniform(new THREE.Vector3(1, 1, 1)), lutOn: uniform(1.0) };
  const grade = { uniforms: { vig: U.vig, desat: U.desat, tint: U.tint } };

  const pipe = new THREE.RenderPipeline(renderer);
  pipe.outputColorTransform = false;   // the tone map and sRGB happen below, before the grade (as hd_post.js)
  let built = null;
  function build() {
    // MSAA only on request (?gpupost=msaa). samples must be said: left out, PassNode takes renderer.samples (4 with
    // antialias on desktop), and the multisampled scene target broke every desktop frame (texture usage errors, black)
    const scenePass = pass(scene, camera, { samples: opts.msaa && !touch ? 4 : 0 });
    let col = scenePass.getTextureNode('output');
    let c = vec4(col);
    if (opts.bare) {   // dev: the scene pass alone, tone mapped (?gpupost=bare)
      pipe.outputNode = renderOutput(c, renderer.toneMapping, THREE.SRGBColorSpace); pipe.needsUpdate = true;
      built = { tm: renderer.toneMapping, key: JSON.stringify(opts), xr: true }; dev.builds++; return;
    }
    if (opts.ao) {
      try {
        const depth = scenePass.getTextureNode('depth');
        const A = aoNode(depth, null, camera);
        A.resolutionScale = 0.5; A.radius.value = 0.9; A.samples.value = touch ? 8 : 12;
        c = vec4(c.rgb.mul(A.getTextureNode().r), c.a);
      } catch (e) { dev.errors.push('ao: ' + e.message); }
    }
    if (opts.shafts && extras && extras.shafts) {
      try { c = extras.shafts(c, scenePass); } catch (e) { dev.errors.push('shafts: ' + e.message); }
    }
    if (opts.bloom) {
      try { const B = bloomNode(c, BLOOM_STRENGTH, 0.35, 0); c = vec4(c.rgb.mul(1 - BLOOM_STRENGTH).add(B.rgb), c.a); } catch (e) { dev.errors.push('bloom: ' + e.message); }
    }
    const tm = renderer.toneMapping;
    // its own name: the Fn below is built lazily, so a closure over a reassigned "o" read the chain's own output
    // (FXAA on: the texture fed back into itself, every desktop frame black; FXAA off: endless recursion)
    const toned = renderOutput(c, tm, THREE.SRGBColorSpace);
    let o = Fn(() => {
      let g = clamp(toned.rgb, 0, 1);
      const l = dot(g, LUM601);
      g = clamp(mix(g, vec3(l), U.desat).mul(U.tint), 0, 1);
      if (opts.lut) g = mix(g, texture3D(lut, g.mul((LUT_SIZE - 1) / LUT_SIZE).add(0.5 / LUT_SIZE)).rgb, U.lutOn);
      const dv = screenUV.sub(0.5);
      g = g.mul(float(1).sub(dot(dv, dv).mul(U.vig)));
      const ign = fract(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715))).mul(52.9829189));
      g = g.add(ign.sub(0.5).div(255));
      return vec4(g, 1);
    })();
    if (opts.aa) { try { o = fxaa(o); } catch (e) { dev.errors.push('fxaa: ' + e.message); } }
    pipe.outputNode = o;
    pipe.needsUpdate = true;
    built = { tm, key: JSON.stringify(opts), xr: !!(extras && extras.ready()) };
    if (extras) dev.extras = extras.dev;
    dev.builds++;
  }

  function render() {
    if (opts.none) { renderer.render(scene, camera); dev.frames++; return; }   // dev: no post at all (?gpupost=none)
    if (!built || built.tm !== renderer.toneMapping || built.key !== JSON.stringify(opts) || (extras && !built.xr && extras.ready())) build();
    pipe.render();
    dev.frames++;
  }
  return {
    hd: false,   // no depth of field here (renderer3d.js calls lens() only when hd is true)
    gpu: true,
    readBuffer: null,
    render,
    setSize() {},   // the pass follows the renderer's drawing size
    bloom: { setSize() {}, dispose() {} },
    grade,
    dev,
    dispose() { pipe.dispose(); lut.dispose(); },
  };
}
