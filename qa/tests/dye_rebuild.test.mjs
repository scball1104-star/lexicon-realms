// Dyed clothes keep their colour across a shader rebuild (speed2 lane, 2026-11-28). src/render3d/hero.js dyeMaterial:
// every dyed material shares one program (the dye lives in uniforms), so the program key names the code, and a material
// must always draw with its own uniforms. The model below follows three.js r16x WebGLRenderer.getProgram: a material
// runs onBeforeCompile only for a program key it has not met before, and keeps the uniforms from that run.
import fs from 'node:fs';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { dyeMaterial, DYE_KEY } from '../../src/render3d/hero.js';

const ok = (c, m) => { if (!c) throw new Error(m); };
const FRAG = '#include <common>\nvoid main() {\n#include <color_fragment>\n#include <emissivemap_fragment>\n}';

function makeRenderer() {
  const cache = new Map();          // program key -> program (shared by every material with that key)
  const props = new WeakMap();      // material -> { programs: Map(key -> program), current, uniforms, version, env }
  const env = { shadows: true, lights: 1 };
  function getProgram(mat) {
    const key = `${env.shadows}|${env.lights}|` + mat.customProgramCacheKey();
    let p = props.get(mat);
    if (!p) props.set(mat, (p = { programs: new Map() }));
    let h = p.programs.get(key);
    if (!h) {
      const sh = { uniforms: {}, fragmentShader: FRAG };
      mat.onBeforeCompile(sh);
      h = cache.get(key);
      if (!h) { h = { key, src: sh.fragmentShader }; cache.set(key, h); }
      p.programs.set(key, h);
      p.uniforms = sh.uniforms;
    }
    p.current = h;
    return p;
  }
  /** what one draw of `mat` puts on screen: its program and the dye values it uploads */
  function draw(mat) {
    let p = props.get(mat);
    const envKey = `${env.shadows}|${env.lights}`;
    if (!p || p.version !== mat.version || p.env !== envKey) { p = getProgram(mat); p.version = mat.version; p.env = envKey; }
    const u = p.uniforms;
    return { program: p.current, hue: u.uHue ? u.uHue.value : null, sat: u.uSat ? u.uSat.value : null, own: u.uHue === mat.userData.dye.uHue };
  }
  return { env, draw, programs: () => cache.size };
}
const cloth = () => new THREE.MeshStandardMaterial({ color: '#c0a080' });

export const tests = [
  {
    name: 'a re-dye shows at once and stays the same after shadow and light rebuilds',
    fn() {
      const R = makeRenderer();
      const m = dyeMaterial(cloth(), { hue: 0.62, sat: 0.6 });
      ok(R.draw(m).hue === 0.62, 'first draw is the first dye');
      dyeMaterial(m, { hue: 0.85, sat: 0.4 });
      const a = R.draw(m);
      ok(a.hue === 0.85 && a.sat === 0.4, `a re-dye must show on the next draw, got hue ${a.hue}`);
      R.env.shadows = false; const b = R.draw(m);
      R.env.shadows = true; R.env.lights = 3; const c = R.draw(m);
      ok(b.hue === 0.85 && c.hue === 0.85, `the colour must not change on a rebuild: ${b.hue}, ${c.hue}`);
      ok(a.own && b.own && c.own, 'every draw binds the material\'s own uniforms');
    },
  },
  {
    name: 'two dyes share one program and each draws with its own values, before and after a rebuild',
    fn() {
      const R = makeRenderer();
      const teal = dyeMaterial(cloth(), { hue: 0.62 }), plum = dyeMaterial(cloth(), { hue: 0.85 });
      const t1 = R.draw(teal), p1 = R.draw(plum);
      ok(t1.program === p1.program, 'one program for every dye (the key names the code, not the dye)');
      ok(t1.hue === 0.62 && p1.hue === 0.85, 'each dye its own colour');
      R.env.shadows = false;
      const p2 = R.draw(plum), t2 = R.draw(teal);
      ok(t2.hue === 0.62 && p2.hue === 0.85, `after a rebuild: teal ${t2.hue}, plum ${p2.hue}`);
      ok(R.programs() === 2, `two programs in all (shadows on and off), got ${R.programs()}`);
      ok(/uniform float uHue/.test(t1.program.src) && /lr_hsv2rgb\(h\)/.test(t1.program.src), 'the program carries the dye code');
      // the branchless rgb->hsv (step/mix) compiled to two different colours in the shadows-on and -off builds on the
      // Intel UHD 630 (D3D11); the plain max/min form gives the reference colour in both
      ok(!/step\(c\.b,\s*c\.g\)/.test(t1.program.src) && /max\(c\.r, max\(c\.g, c\.b\)\)/.test(t1.program.src), 'plain max/min hsv, not the branchless form');
    },
  },
  {
    name: 'the dye program key is stable, names the hook code, and a clone (which copies no hook) dyes on its own',
    fn() {
      const a = dyeMaterial(cloth(), { hue: 0.1 }), b = dyeMaterial(cloth(), { hue: 0.7, rim: ['#ffcc00', 0.5] });
      ok(/^lr_dye_[0-9a-z]+$/.test(DYE_KEY), `key ${DYE_KEY}`);
      ok(a.customProgramCacheKey() === DYE_KEY && b.customProgramCacheKey() === DYE_KEY, 'the same key for any dye');
      const c = a.clone();
      dyeMaterial(c, { hue: 0.3 });
      ok(c.userData.dye !== a.userData.dye && c.userData.dye.uHue.value === 0.3 && a.userData.dye.uHue.value === 0.1, 'the clone has its own uniforms');
      ok(b.userData.dye.uRim.value.r > 0.4 && b.userData.dye.uRimPow.value === 2.5, 'rim kept');
      const v = a.version; dyeMaterial(a, { hue: 0.2 });
      ok(a.version === v, 're-dyeing a hooked material needs no program rebuild');
    },
  },
  {
    name: 'the character-creator dyes (custom_kit.js) use the same plain hsv',
    fn() {
      const src = fs.readFileSync(new URL('../../src/render3d/custom_kit.js', import.meta.url), 'utf8');
      ok(!/step\(c\.b,\s*c\.g\)/.test(src) && /max\(c\.r, max\(c\.g, c\.b\)\)/.test(src), 'custom_kit HSV_GLSL is the plain form');
    },
  },
];
