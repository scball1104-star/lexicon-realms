// The dye shader (src/render3d/hero.js dyeMaterial) and the outfit material (src/render3d/outfit/material.js).
// The 2026-11-28 bug: every dyed material shared the program key 'lr_dye' and its hook copied a snapshot of its
// uniforms, so a runtime shader rebuild (shadows or lights changing) could show a different colour than before (teal
// cloth turned purple). This models how three.js r170 compiles a material (WebGLRenderer.getProgram: a fresh uniforms
// object per compile, onBeforeCompile on it, the program keyed by customProgramCacheKey) and checks that a dye shows
// at once, holds through rebuilds, and never borrows another material's values.
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { assert, eq } from './_helpers.mjs';
import { dyeMaterial, DYE_PROGRAM_KEY, DYE_GLSL } from '../../src/render3d/hero.js';
import { outfitMaterial, redyeOutfit, OUTFIT_PROGRAM_KEY, channelOf, METAL_CH } from '../../src/render3d/outfit/material.js';

/** One compile the way three.js does it: fresh shader uniforms, the material's hook, the cache key. */
function compile(mat) {
  const sh = { uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms), vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  mat.onBeforeCompile(sh, null);
  return { key: mat.customProgramCacheKey(), sh };
}
// the plain rgb->hsv->rgb of DYE_GLSL, in JS (the shader's own arithmetic)
function rgb2hsv([r, g, b]) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 1e-5) { h = mx === r ? (g - b) / d : mx === g ? 2 + (b - r) / d : 4 + (r - g) / d; h = (h / 6 + 1) % 1; }
  return [h, mx > 1e-5 ? d / mx : 0, mx];
}
function hsv2rgb([h, s, v]) {
  const f = (k) => { const p = Math.abs(((h + k) % 1) * 6 - 3); return v * (1 - s + s * Math.min(1, Math.max(0, p - 1))); };
  return [f(1), f(2 / 3), f(1 / 3)];
}
const dyed = (rgb, { hue = 0, sat = 1, val = 1 }) => { const h = rgb2hsv(rgb); return hsv2rgb([(h[0] + hue) % 1, Math.min(1, h[1] * sat), h[2] * val]); };

export const tests = [
  {
    name: 'dye: two dyed materials share one program key yet each compile gets its own values',
    fn() {
      const a = dyeMaterial(new THREE.MeshStandardMaterial(), { hue: 0.5, sat: 0.8 });
      const b = dyeMaterial(new THREE.MeshStandardMaterial(), { hue: 0.1, val: 0.6 });
      const ca = compile(a), cb = compile(b);
      eq(ca.key, cb.key, 'one program for every dye');
      eq(ca.key, DYE_PROGRAM_KEY, 'the key is the hook-code hash');
      assert(ca.key !== 'lr_dye', 'not the old shared key');
      eq(ca.sh.uniforms.uHue.value, 0.5, 'a has its hue'); eq(cb.sh.uniforms.uHue.value, 0.1, 'b has its hue');
      assert(ca.sh.uniforms.uHue !== cb.sh.uniforms.uHue, 'separate uniform objects');
      assert(ca.sh.uniforms.uHue === a.userData.dye.uHue, 'the compile holds the material\'s own live uniform');
      assert(/lr_rgb2hsv/.test(ca.sh.fragmentShader) && /uHue/.test(ca.sh.fragmentShader), 'the hook is in the shader');
    },
  },
  {
    name: 'dye: a re-dye shows at once and holds through runtime rebuilds (shadows, lights)',
    fn() {
      const m = dyeMaterial(new THREE.MeshStandardMaterial(), { hue: 0.62, sat: 0.9, val: 0.8 });
      const first = compile(m);
      dyeMaterial(m, { hue: 0.3, sat: 1.1, val: 0.7 });            // a re-dye after the program exists
      eq(first.sh.uniforms.uHue.value, 0.3, 'the live program sees the new hue without a rebuild');
      eq(first.sh.uniforms.uVal.value, 0.7, 'and the new value');
      const rebuilt = compile(m);                                   // e.g. shadows switched on: a new program
      eq(rebuilt.sh.uniforms.uHue.value, 0.3, 'the rebuild keeps the same hue (no jump to a stale value)');
      eq(rebuilt.key, first.key, 'and the same key');
      const again = compile(m);
      eq(again.sh.uniforms.uSat.value, 1.1, 'a third rebuild still the same');
      // the key never depends on the dye values
      const other = dyeMaterial(new THREE.MeshStandardMaterial(), { hue: 0.9, rim: ['#ff0000', 0.5, 2] });
      eq(compile(other).key, first.key, 'rim and hue do not change the key');
    },
  },
  {
    name: 'dye: the hsv code is the plain max/min form (stable across builds) and keeps a colour at hue 0',
    fn() {
      assert(!/step\(c\.b,\s*c\.g\)/.test(DYE_GLSL), 'no branchless step/mix hsv (it compiled to two hues on the Intel GPU)');
      assert(/max\(c\.r, max\(c\.g, c\.b\)\)/.test(DYE_GLSL), 'max/min hsv');
      const teal = [0.1, 0.55, 0.5];
      const same = dyed(teal, {});
      for (let k = 0; k < 3; k++) assert(Math.abs(same[k] - teal[k]) < 1e-6, 'identity dye keeps teal');
      const shifted = dyed(teal, { hue: 0.5 });
      assert(shifted[0] > shifted[1] && shifted[0] > shifted[2], 'half a turn takes teal to red, not purple');
    },
  },
  {
    name: 'outfit material: own uniforms per hero, one program key, a re-dye writes in place, channels in range',
    fn() {
      const a = outfitMaterial('cloth', { dyes: { chest: { primary: '#2a5a8a' } } });
      const b = outfitMaterial('cloth', { dyes: { chest: { primary: '#8e2420' } } });
      const ca = compile(a), cb = compile(b);
      eq(ca.key, OUTFIT_PROGRAM_KEY); eq(cb.key, OUTFIT_PROGRAM_KEY);
      assert(ca.sh.uniforms.uC !== cb.sh.uniforms.uC, 'separate colour tables');
      eq('#' + ca.sh.uniforms.uC.value[channelOf('chest', 'primary')].getHexString(), '#2a5a8a', 'a keeps its blue');
      eq('#' + cb.sh.uniforms.uC.value[channelOf('chest', 'primary')].getHexString(), '#8e2420', 'b keeps its red');
      redyeOutfit(a, 'chest', { primary: '#4a6a2a' });
      eq('#' + ca.sh.uniforms.uC.value[0].getHexString(), '#4a6a2a', 're-dye shows in the live program');
      eq('#' + compile(a).sh.uniforms.uC.value[0].getHexString(), '#4a6a2a', 'and survives a rebuild');
      eq(ca.sh.uniforms.uC.value.length, METAL_CH + 1, 'four channels per slot plus metal');
      eq(channelOf('head', 'stitch'), 19); eq(channelOf('chest', 'metal'), METAL_CH);
      for (const k of ['cloth', 'quilt', 'leather', 'mail', 'plate', 'fur']) eq(compile(outfitMaterial(k)).key, OUTFIT_PROGRAM_KEY, `${k} shares the program`);
    },
  },
];
