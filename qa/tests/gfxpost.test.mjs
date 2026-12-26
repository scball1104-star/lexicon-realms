// gfxpost (2026-12-24): the HD post stack behind ?gfx=hd (src/render3d/post/). The GPU passes are checked in a browser
// (D:\LQOnline\roadmap\notes\gfx\gfxpost\gfxpost_probe.py); here: the flag, the LUT's math, the hook staying behind the
// flag (flag off = the base composer, untouched), the stack answering the calls renderer3d.js makes on a composer, and
// the tone map running once.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { assert, eq } from './_helpers.mjs';
import { gfxHD } from '../../src/render3d/gfx_flag.js';
import { buildLut, gradeColor, CINEMATIC, LUT_SIZE } from '../../src/render3d/post/hd_lut.js';
import * as SH from '../../src/render3d/post/hd_shaders.js';
import { createHdPost } from '../../src/render3d/post/hd_post.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const FLAG = `// HD graphics flag (gfx lanes, 2026-12-24). On with ?gfx=hd, or localStorage lr_gfx = 'hd'.
export function gfxHD() {
  try {
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('gfx') === 'hd') return true;
    if (typeof localStorage !== 'undefined' && localStorage.getItem('lr_gfx') === 'hd') return true;
  } catch (e) { /* no storage */ }
  return false;
}
`;

export const tests = [
  { name: 'gfxpost: gfx_flag.js is the shared file word for word, off by default, on with ?gfx=hd', fn() {
    eq(src('src/render3d/gfx_flag.js'), FLAG);
    eq(gfxHD(), false);
    const had = Object.prototype.hasOwnProperty.call(globalThis, 'location'), prev = globalThis.location;
    try {
      globalThis.location = { search: '?r=3d&gfx=hd' }; eq(gfxHD(), true);
      globalThis.location = { search: '?r=3d&gfx=low' }; eq(gfxHD(), false);
    } finally { if (had) globalThis.location = prev; else delete globalThis.location; }
  } },
  { name: 'gfxpost: the LUT keeps black, white and grey neutral, rises monotonically, amount 0 is the identity', fn() {
    for (const v of [0, 0.1, 0.33, 0.5, 0.77, 1]) {
      const c = gradeColor(v, v * 0.5, 1 - v, { ...CINEMATIC, amount: 0 });
      assert(Math.abs(c[0] - v) < 1e-9 && Math.abs(c[1] - v * 0.5) < 1e-9 && Math.abs(c[2] - (1 - v)) < 1e-9, `identity at ${v}`);
    }
    const k = gradeColor(0, 0, 0), w = gradeColor(1, 1, 1);
    assert(k.every((x) => x <= 0.01), `black stays black ${k}`);
    assert(w.every((x) => x >= 0.995), `white stays white ${w}`);
    let last = -1;
    for (let i = 0; i <= 64; i++) {
      const c = gradeColor(i / 64, i / 64, i / 64);
      const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      assert(l >= last - 1e-9, `grey ramp monotonic at ${i}`); last = l;
      assert(Math.max(...c) - Math.min(...c) < 0.04, `grey ${i} stays near neutral: ${c}`);
    }
    const mid = gradeColor(0.5, 0.5, 0.5);
    assert(Math.abs(mid[1] - 0.5) < 0.03, `middle grey barely moves ${mid}`);
    const lut = buildLut(LUT_SIZE);
    eq(lut.length, LUT_SIZE ** 3 * 4);
    eq([lut[0], lut[1], lut[2], lut[3]].join(), [2, 2, 2, 255].join());   // black (with the tiny film toe)
    const e = lut.length - 4;
    eq([lut[e], lut[e + 1], lut[e + 2]].join(), '255,255,255');
  } },
  { name: 'gfxpost: renderer3d.js loads the HD stack only behind gfxHD() and keeps the base composer as it was', fn() {
    const r = src('src/render3d/renderer3d.js');
    assert(!/^import[^\n]*\.\/post\//m.test(r), 'no static import of post/ (flag off loads nothing new)');
    assert(/if \(gfxHDPost\(\)\) import\('\.\/post\/hd_post\.js'\)/.test(r), 'dynamic import behind gfxHD() (imported as gfxHDPost)');
    assert(/import \{ gfxHD as gfxHDPost \} from '\.\/gfx_flag\.js';/.test(r), 'own alias: no duplicate binding when other gfx lanes import gfxHD');
    for (const s of ['composer.addPass(new RenderPass(scene, camera));', 'bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.45, 0.45, 0.85);', 'composer.addPass(new OutputPass());', 'grade = new ShaderPass(GradeShader);'])
      assert(r.includes(s), `base post unchanged: ${s}`);
    assert(/composer && composer\.hd\) composer\.lens\(/.test(r), 'the lens hook runs only for the HD composer');
    const hooks = r.split('\n').filter((l) => /composer\.hd|hd_post/.test(l));   // this lane's lines (other gfx lanes add their own gfxHD() hooks)
    assert(hooks.length <= 3, `a few lines only (${hooks.length})`);
  } },
  { name: 'gfxpost: one tone map, at the end; the HDR passes never tone map', fn() {
    const tm = /ToneMapping\(|tonemapping_pars/;
    for (const k of ['AO_FRAG', 'AO_BLUR_FRAG', 'AO_APPLY_FRAG', 'DOF_FRAG', 'BLOOM_DOWN_FRAG', 'BLOOM_UP_FRAG', 'FXAA_FRAG']) assert(!tm.test(SH[k]), `${k} has no tone map`);
    assert(tm.test(SH.FINAL_FRAG), 'the final pass tone maps');
    assert(/sRGBTransferOETF/.test(SH.FINAL_FRAG) && !/colorspace_pars_fragment/.test(SH.FINAL_FRAG), 'sRGB from three\'s own prefix (no second include)');
  } },
  { name: 'gfxpost: the stack answers renderer3d.js\'s composer calls (readBuffer, setSize, bloom, grade, lens, dev toggles)', fn() {
    const renderer = { toneMapping: THREE.ACESFilmicToneMapping, outputColorSpace: THREE.SRGBColorSpace, toneMappingExposure: 1 };
    const disposed = [];
    const p = createHdPost(THREE, renderer, new THREE.Scene(), new THREE.PerspectiveCamera(30, 16 / 9, 0.5, 140), 64, 36,
      { replaces: [{ dispose: () => disposed.push('composer') }, { dispose: () => disposed.push('bloom') }], q: new URLSearchParams('hdpost=noao,nolut') });
    eq(disposed.join(), 'composer,bloom');
    eq(p.hd, true);
    assert(p.readBuffer && p.readBuffer.depthTexture && p.readBuffer.samples === 4, 'scene target: MSAA 4x with a depth texture');
    eq(p.readBuffer.texture.type, THREE.HalfFloatType);
    for (const u of ['desat', 'tint', 'vig']) assert(p.grade.uniforms[u], `grade.uniforms.${u} (the zone mood writes it)`);
    p.grade.uniforms.tint.value.set(0.9, 1, 1.1);
    assert(typeof p.bloom.setSize === 'function', 'bloom.setSize');
    p.setSize(100, 50); eq(p.dev.size.join(), '100,50'); eq(p.readBuffer.width, 100);
    eq(p.dev.opts.ao, false); eq(p.dev.opts.lut, false); eq(p.dev.opts.bloom, true); eq(p.dev.opts.aa, true);
    eq(p.dev.opts.dof, false);   // depth of field: off until its still is approved (?hdpost=dof)
    const p2 = createHdPost(THREE, renderer, new THREE.Scene(), new THREE.PerspectiveCamera(30, 16 / 9, 0.5, 140), 64, 36, { q: new URLSearchParams('hdpost=dof') });
    eq(p2.dev.opts.dof, true); eq(p2.dev.opts.ao, true); p2.dispose();
    p.lens(2, 7.5); p.lens(-1, 0);
    p.dispose();
  } },
];
