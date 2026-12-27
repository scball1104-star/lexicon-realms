// The game's custom shaders as node materials, for the WebGPU path (gfxwebgpu lane, 2026-12-26).
//
// WebGPURenderer draws every material through a node material: a built-in one (MeshStandardMaterial...) is turned into
// its node twin by the renderer's material library as it is first drawn (all its fields copied). It never runs a
// material's onBeforeCompile GLSL patch, and a ShaderMaterial has no twin at all. So installGpuMaterials puts our own
// classes in that library:
//   - for MeshStandard / Physical / Lambert / Basic: the stock node twin plus the game's patches, re-done in TSL. A patch
//     is known by the program key its material already carries (customProgramCacheKey: 'lr_see5', 'lr_ground2',
//     'lr_water4', 'lr_dye_...', ...). Its live uniform objects are found by calling the material's own hook once on a
//     stand-in shader (every hook Object.assigns its uniforms into it), kept on the material as lrGpuU (not
//     enumerable, so clone(), toJSON and the program key never see it), and read through materialReference, so each
//     material's own values are bound per draw even where two materials share one program.
//   - for ShaderMaterial: a TSL port of each of the game's ShaderMaterials, known by its uniform names (the sky domes,
//     the far hills, rain, the HD sky light, the FX kit's quads, ribbons and shields, caustics, the falls curtain). One
//     it does not know draws nothing (and is counted in GPU_MATS.dev.unknown), never garbage and never an error.
// Not ported (drawn as the plain material; listed in done/gfxwebgpu.md): the townsfolk limb swing, the outfit's lap
// and leg push, the ink slime's wobble, the iris dye, face markings, the HD world's per-kind scene patches and splat,
// the ground kit's cobbles, the water kit's flow ripples and foam, the falls spray (points), materials_hd.js.
import * as THREE from '../../vendor/three/three.module.min.js';
import { T, gmod, h21, fbm, bayer, lrSky, lrTrans, lrPhaseM } from './gpu_tsl.js';
import { SKY_GAIN } from '../sky_phys.js';
import { LOW } from '../cutaway.js';
import { BLD_CUT } from '../zone3d.js';

const { Fn, If, float, int, vec2, vec3, vec4, bool, select, mix, smoothstep, clamp, pow, dot, normalize, length, max, min, abs,
  fract, floor, sin, cos, exp, sqrt, atan, step, reflect, cross, attribute, varying, texture, materialReference, uniform,
  positionLocal, positionWorld, positionGeometry, normalLocal, normalWorld, normalView, normalGeometry, positionView,
  cameraPosition, cameraViewMatrix, cameraProjectionMatrix, modelViewMatrix, modelWorldMatrix, screenCoordinate, uv,
  materialColor, materialEmissive, materialMetalness, diffuseColor, output } = T;

const BLD_N = 32;   // zone3d.js: the building fade texture is BLD_N x BLD_N
export const GPU_MATS = {
  dev: { shaders: {}, patches: {}, unknownShaders: [], unknownKeys: {}, errors: [] },
  softRadius: () => 4,
};
const dev = GPU_MATS.dev;
const bump = (o, k) => { o[k] = (o[k] || 0) + 1; };
const fail = (where, e) => { if (dev.errors.length < 40) dev.errors.push(`${where}: ${e && e.message ? e.message : e}`); console.warn('gfxwebgpu material port', where, e); };
const ON_BEFORE_COMPILE = THREE.Material.prototype.onBeforeCompile;

// ---------------------------------------------------------------- reading a material's live uniforms
function typeOf(v) {
  if (typeof v === 'number') return 'float';
  if (typeof v === 'boolean') return 'bool';
  if (!v) return null;
  if (v.isColor) return 'color';
  if (v.isVector2) return 'vec2';
  if (v.isVector3) return 'vec3';
  if (v.isVector4) return 'vec4';
  if (v.isMatrix4) return 'mat4';
  if (v.isMatrix3) return 'mat3';
  if (Array.isArray(v) && v.length) return typeOf(v[0]);
  return null;
}
const hide = (o, k, v) => Object.defineProperty(o, k, { value: v, enumerable: false, writable: true, configurable: true });
let STUB = null;
/** The material's program key and its hook's live uniforms (cached per material and key). */
function capture(orig, renderer) {
  let key = '';
  try { key = orig.customProgramCacheKey && orig.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey ? String(orig.customProgramCacheKey()) : ''; } catch { key = ''; }
  const hook = orig.onBeforeCompile;
  if (!hook || hook === ON_BEFORE_COMPILE) return { key: '', U: {} };
  if (orig.lrGpuCap && orig.lrGpuCap.key === key) return orig.lrGpuCap;
  if (!STUB) STUB = THREE.ShaderLib.standard;
  const sh = { uniforms: {}, defines: {}, vertexShader: STUB.vertexShader, fragmentShader: STUB.fragmentShader };
  try { hook.call(orig, sh, renderer); } catch (e) { fail('hook ' + key, e); }
  const cap = { key, U: sh.uniforms };
  hide(orig, 'lrGpuCap', cap); hide(orig, 'lrGpuU', sh.uniforms);
  return cap;
}

/** The node helpers one port works with: u(name) a live uniform, tex(name, uv) a texture sample, attr(name) */
function ctxFor(nm, builder, base, U, renderer) {
  const geo = builder.geometry;
  const has = (n) => !!(geo && geo.getAttribute && geo.getAttribute(n));
  const path = base.split('.');
  return {
    nm, builder, geo, object: builder.object, renderer, U,
    has,
    hasU: (n) => !!U[n],
    u(n) {
      const v = U[n] && U[n].value;
      const t = typeOf(v);
      if (!t) throw new Error('uniform ' + n + ' has no node type');
      if (Array.isArray(v)) return materialReference(`${base}.${n}.value`, t);
      // one uniform per drawn object, set from that object's material before it draws (two materials can share one
      // program: each keeps its own value; one without this uniform keeps the last, never an error)
      const node = uniform(v && v.clone ? v.clone() : v);
      node.onObjectUpdate(({ material }) => { const o = dig(material, path); const x = o && o[n]; return x && x.value !== undefined && x.value !== null ? x.value : undefined; });
      return node;
    },
    tex(n, uvNode) {
      const t0 = U[n] && U[n].value;
      const node = texture(t0 && t0.isTexture ? t0 : EMPTY(), uvNode);
      node.onObjectUpdate(({ material }) => {
        const o = dig(material, path);
        const v = o && o[n] && o[n].value;
        return v && v.isTexture ? v : undefined;
      });
      return node;
    },
    matTex(prop, uvNode) {   // one of the material's own maps (map, ...), sampled where a port wants it
      const node = texture(nm[prop] || EMPTY(), uvNode);
      node.onObjectUpdate(({ material }) => (material[prop] ? material[prop] : undefined));
      return node;
    },
    attr(n, type, dflt = 0) { return has(n) ? attribute(n, type) : T.nodeObject(type === 'float' ? float(dflt) : type === 'vec2' ? vec2(dflt) : type === 'vec3' ? vec3(dflt) : vec4(dflt)); },
  };
}
const dig = (o, path) => { for (const p of path) o = o ? o[p] : null; return o; };
let empty = null;
const EMPTY = () => {
  if (!empty) { empty = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); empty.needsUpdate = true; }
  return empty;
};

// ---------------------------------------------------------------- shared pieces
const rgb2hsv = (c) => {
  const mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)), d = mx.sub(mn);
  const sd = max(d, 1e-5);
  const hr = c.g.sub(c.b).div(sd), hg = c.b.sub(c.r).div(sd).add(2), hb = c.r.sub(c.g).div(sd).add(4);
  let h = select(mx.equal(c.r), hr, select(mx.equal(c.g), hg, hb));
  h = select(d.greaterThan(1e-5), fract(h.div(6).add(1)), float(0));
  return vec3(h, select(mx.greaterThan(1e-5), d.div(max(mx, 1e-5)), float(0)), mx);
};
const hsv2rgb = (c) => {
  const p = abs(fract(vec3(c.x, c.x, c.x).add(vec3(1, 2 / 3, 1 / 3))).mul(6).sub(3));
  return mix(vec3(1), clamp(p.sub(1), 0, 1), c.y).mul(c.z);
};
/** pow(1 - |n . v|, k): the rim light every dye hook adds (view space, as GLSL's normal and vViewPosition) */
const fresnel = (k, signed = false) => {
  const v = normalize(positionView.negate());
  const d = dot(normalView, v);
  return pow(float(1).sub(clamp(signed ? d : abs(d), 0, 1)), k);
};
const LUM = vec3(0.2126, 0.7152, 0.0722);

// ---------------------------------------------------------------- the patch ports (built-in materials)
// Each: test(key) and apply(c, S) where S collects { color(prev rgb -> rgb), emissive[], pos(prev -> pos), mask[],
// maskShadowOff, output(prev -> vec4), normal, rough, metal }.
const PATCHES = [
  { name: 'dye', test: (k) => k.includes('lr_dye_'), apply(c, S) {
    S.color.push((col) => { const h = rgb2hsv(max(col, 0)); return hsv2rgb(vec3(fract(h.x.add(c.u('uHue'))), clamp(h.y.mul(c.u('uSat')), 0, 1), h.z.mul(c.u('uVal')))); });
    S.emissive.push(() => c.u('uGlow').mul(smoothstep(0.35, 0.8, materialMetalness)).add(c.u('uRim').mul(fresnel(c.u('uRimPow')))));
  } },
  { name: 'kitDye', test: (k) => k.includes('lr_kit_dye'), apply(c, S) {
    S.color.push((col) => {
      const h = rgb2hsv(max(col, 0)), l = dot(col, LUM);
      const coloured = smoothstep(0.18, 0.38, h.y), cut = c.u('uCut').greaterThan(0.5);
      const cloth = select(cut, coloured.mul(smoothstep(0.13, 0.19, h.x)).mul(smoothstep(0.55, 0.62, h.x).oneMinus()), coloured.mul(smoothstep(0.12, 0.24, h.z)));
      const leather = select(cut, coloured.mul(smoothstep(0.11, 0.17, h.x).oneMinus()), coloured.mul(smoothstep(0.10, 0.2, h.z).oneMinus()));
      let o = hsv2rgb(vec3(fract(h.x.add(c.u('uHue'))), clamp(h.y.mul(c.u('uSat')), 0, 1), h.z.mul(c.u('uVal'))));
      const val = c.u('uVal'), dyeOn = c.u('uDyeOn');
      o = mix(o, min(c.u('uDye').mul(l.div(c.u('uRefA'))).mul(val), vec3(1)), cloth.mul(dyeOn));
      o = mix(o, min(c.u('uTrim').mul(l.div(c.u('uRefB'))).mul(val), vec3(1)), leather.mul(c.u('uTrimOn')).mul(cloth.mul(dyeOn).oneMinus()));
      return o;
    });
    S.emissive.push(() => c.u('uGlow').mul(smoothstep(0.35, 0.8, materialMetalness)).add(c.u('uRim').mul(fresnel(c.u('uRimPow')))));
  } },
  { name: 'skin', test: (k) => k.includes('lr_kit_skin'), apply(c, S) {
    S.color.push((col) => { const l = dot(col, LUM); const chroma = col.div(max(l, 1e-4)); return c.u('uSkin').mul(l.div(c.u('uSkinRef'))).mul(mix(vec3(1), chroma, 0.3)); });
  } },
  { name: 'outfit', test: (k) => k.includes('lr_outfit_'), apply(c, S) {
    const dye = c.attr('aDye', 'vec2');
    const ci = int(dye.x.add(0.5)), slot = min(ci.div(4), 4), role = ci.sub(ci.div(4).mul(4));
    const C = c.u('uC'), M = c.u('uM'), G = c.u('uGl');
    // the kind's detail, tri-planar in bind space (the position attribute before skinning)
    const p = positionGeometry.mul(c.u('uScale')), n = normalize(normalGeometry);
    const w0 = pow(abs(n), vec3(4)), w = w0.div(w0.x.add(w0.y).add(w0.z).add(1e-5));
    const det = c.tex('uDetail', p.zy).mul(w.x).add(c.tex('uDetail', p.xz).mul(w.y)).add(c.tex('uDetail', p.xy).mul(w.z));
    const dirt = clamp(dye.y.mul(c.u('uDirt')), 0, 1);
    const stitch = ci.lessThan(20).and(role.equal(3));
    const dash = step(0.45, fract(dot(positionGeometry, vec3(61, 67, 59))));
    const base0 = C.element(ci);
    const base = select(stitch, mix(C.element(slot.mul(4)).mul(0.45), C.element(slot.mul(4).add(2)).mul(1.1), dash), base0);
    const met = M.element(ci);
    S.color.push((col) => { let o = base.mul(det.r.add(0.5)); o = mix(o, o.mul(vec3(0.55, 0.5, 0.44)), dirt.mul(0.75)); return col.mul(o); });
    S.rough = clamp(c.u('uRough').add(det.b.sub(0.5).mul(0.7)).add(dirt.mul(0.25)).sub(met.mul(0.06).mul(dirt.oneMinus())), 0.3, 1);
    S.metal = met.mul(dirt.mul(0.5).oneMinus());
    const trim = select(ci.lessThan(20).and(role.equal(2)), float(1), float(0));
    S.emissive.push(() => G.element(slot).mul(trim).mul(sin(c.u('uTime').mul(2.2).add(positionGeometry.y.mul(7))).mul(0.25).add(0.75))
      .add(c.u('uRim').mul(fresnel(c.u('uRimPow')))));
  } },
  { name: 'creatureRim', test: (k) => k === 'ck_rim', apply(c, S) {
    S.emissive.push(() => { const fr = fresnel(1, true); return c.u('uRim').mul(pow(fr, 2.6)).add(vec3(1, 0.55, 0.35).mul(c.u('uFlash')).mul(1.5).mul(pow(fr, 3.5))); });
  } },
  { name: 'grass', test: (k) => k === 'lr_kit_grass1' || k === 'lr_kit_flower1' || k === 'lr_hd_grass1', apply(c, S, key) {
    const flower = key === 'lr_kit_flower1', hd = key === 'lr_hd_grass1';
    const ip = positionLocal;   // after instancing: the blade's own spot, near enough the clump's for the ground colour
    const W = c.u('uGSize');
    if (flower) {
      S.color.push((col) => col.mul(mix(vec3(0.13, 0.24, 0.07), vec3(1), c.attr('aHead', 'float'))));
    } else {
      const gc = c.tex('tGround', vec2(ip.x.div(W.x), float(1).sub(ip.z.div(W.y)))).rgb;
      S.color.push((col) => col.mul(gc).mul(1.7));
    }
    if (!hd) {
      const t = c.u('uTime');
      const gust = sin(ip.x.mul(0.15).add(t.mul(1.3))).mul(0.5).add(sin(ip.z.mul(0.23).add(ip.x.mul(0.07)).add(t.mul(2.1))).mul(0.35));
      const k = positionGeometry.y.mul(positionGeometry.y).mul(1.8);
      S.pos.push((p) => p.add(vec3(gust.mul(0.12).add(0.10).mul(k), 0, gust.mul(0.05).mul(k))));
    }
    S.normal = normalize(cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz);   // blades light like the ground under them
  } },
  { name: 'townfolk', test: (k) => k === 'lr_townfolk1' || k === 'lr_critters1', apply(c, S, key) {
    const folk = key === 'lr_townfolk1';
    const anim = c.attr('iAnim', 'vec4');
    const L = (hex) => { const x = new THREE.Color(hex); return vec3(x.r, x.g, x.b); };
    if (folk) {
      // aPart, aOpt, aNot packed into one attribute (WebGPU draws with at most 8 vertex buffers; these never change)
      const pk = packStatic(c, ['aPart', 'aOpt', 'aNot', 'aLimb']);
      const pt = int(pk.x.add(0.5)), o = int(anim.z.add(0.5)), a = int(pk.y.add(0.5)), nn = int(pk.z.add(0.5));
      // a hidden part (an option this one does not wear) collapses to a point, as the GLSL does (no limb swing here)
      const hide = a.notEqual(0).and(a.bitAnd(o).equal(0)).or(nn.bitAnd(o).notEqual(0));
      S.pos.push((p) => select(hide, vec3(0), p));
      const life = varying(select(pt.equal(0), c.attr('iSkin', 'vec3'), select(pt.equal(1), c.attr('iCloth', 'vec3'), select(pt.equal(2), c.attr('iCloth2', 'vec3'),
        select(pt.equal(3), c.attr('iHair', 'vec3'), select(pt.equal(4), L('#3a2a1e'), select(pt.equal(5), L('#d8cfb8'), select(pt.equal(6), L('#8a6a3a'), L('#ffc070')))))))));
      const glow = varying(select(pt.equal(7), float(1), float(0)));
      S.color.push((col) => col.mul(life));
      if (c.hasU('uLifeGlow')) S.emissive.push(() => life.mul(glow).mul(c.u('uLifeGlow')));
    } else {
      const kind = c.attr('aKind', 'float');
      S.pos.push((p) => select(abs(kind.sub(anim.w)).greaterThan(0.5), vec3(0), p));
      const pt = int(c.attr('aPart', 'float').add(0.5));
      const life = varying(select(pt.equal(0), c.attr('iCol', 'vec3'), select(pt.equal(1), c.attr('iCol2', 'vec3'), select(pt.equal(2), L('#d89a40'), L('#101010')))));
      const glow = varying(select(pt.equal(3).and(fract(anim.w).greaterThan(0.1)), float(0.6), float(0)));
      S.color.push((col) => col.mul(life));
      if (c.hasU('uLifeGlow')) S.emissive.push(() => life.mul(glow).mul(c.u('uLifeGlow')));
    }
  } },
  { name: 'ground', test: (k) => k.includes('lr_ground2'), apply(c, S) {
    const size = c.u('uSize');
    const tc = uv().mul(size);
    const mac = c.tex('tMacro', tc.mul(0.035)), jn = c.tex('tMacro', tc.mul(0.19).add(vec2(0.31, 0.77)));
    const uv2 = uv().add(jn.rg.sub(0.5).mul(1.15).div(size));
    const base = c.matTex('map', uv2).rgb;
    const w = smoothstep(0.28, 0.72, c.tex('tW', uv2).rgb);
    const wg = clamp(float(1).sub(w.r).sub(w.g).sub(w.b), 0, 1);
    const q = tc.mul(0.5);
    const det = c.tex('tGrass', q).rgb.mul(wg).add(c.tex('tDirt', q.mul(0.85)).rgb.mul(w.r)).add(c.tex('tStone', q.mul(0.6)).rgb.mul(w.g)).add(c.tex('tSand', q).rgb.mul(w.b))
      .div(max(0.001, wg.add(w.r).add(w.g).add(w.b)));
    let col = base.mul(det).mul(2).mul(mac.r.mul(0.4).add(0.8));
    col = col.mul(mix(vec3(1), vec3(1.14, 1.05, 0.7), smoothstep(0.5, 0.78, mac.g).mul(wg).mul(0.7)));
    col = col.mul(mix(vec3(1), vec3(0.78, 0.86, 0.74), smoothstep(0.55, 0.85, mac.g.oneMinus()).mul(wg).mul(0.6)));
    col = mix(col, vec3(dot(col, vec3(0.3, 0.59, 0.11))).mul(vec3(1.02, 1, 0.92)), wg.mul(0.2)).mul(mix(float(1), float(0.9), wg));
    S.replaceColor = () => materialReference('color', 'color').mul(col);
  } },
  { name: 'lampfallMoon', test: (k) => k.includes('_lfmoon1'), apply(c, S) {
    if (c.hasU('uLfMoon')) S.emissive.push(() => c.u('uLfMoon').mul(diffuseColor.rgb));
  } },
  { name: 'water', test: (k) => k.includes('lr_water4'), apply(c, S) {
    const vWW = c.attr('lrWorld', 'vec2'), vWM = uv();
    const size = c.u('uSize');
    const j = c.tex('tJit', vWW.mul(0.17).add(vec2(0.13, 0.61)));
    const m = c.tex('tWM', vWM.add(j.rg.sub(0.5).mul(1.1).div(size))).rgb;
    const a = max(m.r, max(m.g, m.b)), edge = smoothstep(0.32, 0.6, a);
    let col = vec3(0.11, 0.24, 0.31).mul(m.r).add(vec3(0.25, 0.42, 0.45).mul(m.g)).add(c.u('uInkCol').mul(m.b)).div(max(0.001, m.r.add(m.g).add(m.b)));
    col = col.mul(mix(float(1), float(0.7), smoothstep(0.75, 1, m.r)));
    const foam = smoothstep(0, 0.16, abs(a.sub(0.47))).oneMinus().mul(j.b.mul(0.45).add(0.55));
    col = mix(col, vec3(0.78, 0.84, 0.82), foam.mul(0.6));
    const alpha = edge.mul(mix(float(0.84), float(0.6), m.g.div(max(0.001, a))));
    const ink = m.b.mul(edge).mul(j.g.mul(0.25).add(0.75));
    const silt = c.u('uSilt');
    const sl = dot(col, vec3(0.3, 0.59, 0.11)), ss = max(0.001, dot(silt.rgb, vec3(0.3, 0.59, 0.11)));
    col = select(silt.a.greaterThan(0), mix(col, silt.rgb.mul(sl.div(ss)), silt.a.mul(ink.oneMinus())), col);
    S.replaceColor = () => vec4(col, alpha);
    S.mask.push(alpha.greaterThanEqual(0.01));
    S.emissive.push(() => c.u('uInkEm').mul(ink).mul(c.u('uInkGlow')));
    if (c.hasU('uHor') && c.hasU('uZen') && c.hasU('uSun')) {
      // the sky in the water (water_kit.js patchSurface, without its flow ripples): the reflected ray's height picks
      // the dome's horizon or zenith colour, a Fresnel share of it over the surface, the sun's glint
      S.output.push((o) => {
        const vd = normalize(positionWorld.sub(cameraPosition));
        const rw = reflect(vd, normalize(vec3(j.r.sub(0.5).mul(0.08), 1, j.g.sub(0.5).mul(0.08))));
        const el = clamp(rw.y, 0, 1);
        const skyc = mix(c.u('uHor'), c.u('uZen'), smoothstep(0.02, 0.6, el));
        const cosT = clamp(vd.y.negate(), 0, 1);
        const F = mix(float(0.1), float(0.62), pow(cosT.oneMinus(), 2));
        const sun = normalize(c.u('uSun')), sd = max(dot(rw, sun), 0);
        const glint = c.u('uSunCol').mul(pow(sd, 600).mul(9).add(pow(sd, 60).mul(0.6))).mul(c.u('uDay')).mul(smoothstep(-0.05, 0.1, sun.y));
        const k = float(1).sub(m.b).mul(foam.oneMinus());
        return vec4(mix(o.rgb, skyc, F.mul(k)).add(glint.mul(k)), max(o.a, F.mul(smoothstep(0.32, 0.6, o.a)).mul(k)));
      });
    }
  } },
  { name: 'cut', test: (k) => k.includes('|lr_cut_'), apply(c, S, key) {
    const squash = key.includes('|lr_cut_squash');
    S.pos.push((p) => {
      const w = modelWorldMatrix.mul(vec4(p, 1));
      const k = c.u('uCutOn').mul(smoothstep(c.u('uCutZ'), c.u('uCutZ').add(1.6), w.z));
      return squash ? vec3(p.x, mix(p.y, min(p.y, c.u('uLip')), k), p.z) : vec3(p.x, p.y.sub(k.mul(8)), p.z);
    });
  } },
  { name: 'hull', test: (k) => k.startsWith('legendHull'), apply(c, S, key) {
    const w = parseFloat(key.slice('legendHull'.length)) || 0.035;
    S.pos.push((p) => p.add(normalize(normalLocal).mul(w)));
  } },
  { name: 'ghost', test: (k) => k.includes('|lr_ghd1') || k.includes('|lr_ghc1'), apply(c, S) {
    // see_ghost.js's soft cutaway panes: the WebGPU path keeps the dither, so the panes draw nothing
    S.mask.push(bool(false)); S.ghost = true;
  } },
  { name: 'see', test: (k) => k.includes('|lr_see5'), apply(c, S) {
    S.mask.push(seeMask(c));
    S.maskShadowOff = true;   // the cutaway thins what the camera sees, never the shadows (zone3d.js)
  } },
];

/** WebGPU draws with at most 8 vertex buffers: the static per-vertex attributes a port needs, packed into one vec4. */
function packStatic(c, names) {
  const geo = c.geo, key = 'lrPack_' + names.join('_');
  if (!geo.getAttribute(key)) {
    const n = geo.getAttribute('position').count, out = new Float32Array(n * 4);
    names.forEach((nm, k) => { const a = geo.getAttribute(nm); if (a) for (let i = 0; i < n; i++) out[i * 4 + k] = a.getX(i); });
    geo.setAttribute(key, new THREE.BufferAttribute(out, 4));
  }
  return attribute(key, 'vec4');
}

/** The see-through cutaway (zone3d.js seeThrough, the dither form, with cutaway.js lrLow): true = draw */
function seeMask(c) {
  return Fn(() => {
    const P = positionWorld, cam = c.u('uCam');
    const cover = (F, R) => {
      const d = F.sub(cam), L = length(d), n = d.div(max(L, 1e-4)), t = dot(P.sub(cam), n);
      const Rt = R.mul(smoothstep(0.2, 0.75, t.div(max(L, 1e-4))));
      const v = mix(float(0.25), float(1), smoothstep(Rt.mul(0.55), Rt, length(P.sub(cam.add(n.mul(t))))));
      return select(R.lessThanEqual(0).or(t.lessThanEqual(0)).or(t.greaterThan(L.sub(0.45))), float(1), v);
    };
    const low = () => {
      const F = c.u('uFocus'), R = c.u('uSeeR');
      const d = F.sub(cam), L = length(d), n = d.div(max(L, 1e-4)), t = dot(P.sub(cam), n);
      const r0 = cross(n, vec3(0, 1, 0)), r = select(dot(r0, r0).greaterThan(1e-6), normalize(r0), vec3(1, 0, 0)), uu = cross(r, n);
      const A = vec3(F.x, F.y.add(LOW.lo - 1), F.z).sub(cam), B = vec3(F.x, F.y.add(LOW.hi - 1), F.z).sub(cam);
      const pc = P.sub(cam);
      const sp = vec2(dot(pc, r), dot(pc, uu)).div(max(t, 1e-4)), sa = vec2(dot(A, r), dot(A, uu)).div(dot(A, n)), ab = vec2(dot(B, r), dot(B, uu)).div(dot(B, n)).sub(sa);
      const k = clamp(dot(sp.sub(sa), ab).div(max(dot(ab, ab), 1e-8)), 0, 1);
      const v = mix(float(LOW.floor), float(1), smoothstep(LOW.r0, LOW.r1, length(sp.sub(sa).sub(ab.mul(k))).mul(L)));
      return select(R.lessThanEqual(0).or(t.lessThanEqual(0)).or(t.greaterThan(L.sub(0.3))), float(1), v);
    };
    const inst = !!(c.object && c.object.isInstancedMesh);
    const bld0 = c.attr('lrBld', 'float', 0);
    const bld = inst ? min(bld0, 0) : bld0;
    const keep = bool(true).toVar();
    If(P.y.greaterThan(0.3), () => {
      const lc = select(bld.lessThan(-0.5), low(), min(cover(c.u('uFocus'), c.u('uSeeR')), cover(c.u('uFocus2'), c.u('uSeeR2')))).toVar();
      const nearR = c.u('uNearR');
      If(nearR.greaterThan(0), () => { lc.assign(min(lc, smoothstep(nearR.mul(0.45), nearR, length(P.sub(cam))))); });
      If(bld.greaterThan(0.5), () => {
        const i = floor(bld.add(0.5));
        const f = c.tex('uBld', vec2(gmod(i, BLD_N), floor(i.div(BLD_N))).add(0.5).div(BLD_N)).r;
        lc.assign(min(lc, float(1).sub(f.mul(1 - BLD_CUT.floor).mul(smoothstep(BLD_CUT.lo, BLD_CUT.hi, P.y)))));
      });
      If(lc.lessThan(0.999).and(lc.lessThanEqual(bayer(screenCoordinate.xy).add(0.001))), () => { keep.assign(false); });
    });
    return keep;
  })();
}

function applyPatches(nm, builder, renderer) {
  const orig = builder.material || nm;
  const cap = capture(orig, renderer);
  if (!cap.key) return;
  hide(nm, 'lrGpuU', cap.U);
  const c = ctxFor(nm, builder, 'lrGpuU', cap.U, renderer);
  const S = { color: [], emissive: [], pos: [], mask: [], output: [], replaceColor: null, maskShadowOff: false, normal: null, rough: null, metal: null };
  let any = false;
  for (const P of PATCHES) {
    if (!P.test(cap.key)) continue;
    any = true;
    try { P.apply(c, S, cap.key); bump(dev.patches, P.name); } catch (e) { fail(P.name + ' ' + cap.key, e); }
  }
  if (!any) { bump(dev.unknownKeys, cap.key.slice(0, 60)); return; }
  try {
    if (S.replaceColor || S.color.length) {
      const base = S.replaceColor ? vec4(S.replaceColor()) : vec4(materialColor);
      let rgb = base.rgb;
      for (const f of S.color) rgb = f(rgb);
      nm.colorNode = vec4(rgb, base.a);
    }
    if (S.emissive.length) { let e = materialEmissive; for (const f of S.emissive) e = e.add(f()); nm.emissiveNode = e; }
    if (S.pos.length) { let p = positionLocal; for (const f of S.pos) p = f(p); nm.positionNode = p; }
    if (S.mask.length) { let m = bool(S.mask[0]); for (let i = 1; i < S.mask.length; i++) m = m.and(S.mask[i]); nm.maskNode = m; if (S.maskShadowOff && !S.ghost) nm.maskShadowNode = bool(true); }
    if (S.output.length) { let o = output; for (const f of S.output) o = f(o); nm.outputNode = o; }
    if (S.normal) nm.normalNode = S.normal;
    if (S.rough && 'roughnessNode' in nm) nm.roughnessNode = S.rough;
    if (S.metal && 'metalnessNode' in nm) nm.metalnessNode = S.metal;
  } catch (e) { fail('compose ' + cap.key, e); }
}

// ---------------------------------------------------------------- the ShaderMaterial ports
function shaderKind(m) {
  const u = m.uniforms || {}, has = (k) => k in u, vs = m.vertexShader || '';
  if (has('uHdrA') && has('uUnderCol')) return 'env';
  if (has('uSunE') && has('uNightZen') && has('uFogMie')) return 'domeHD';
  if (has('uZen') && has('uStars') && has('uSunCol')) return 'dome';
  if (has('uHaze') && has('uSunDir')) return 'hills';
  if (has('uSpeed') && has('uLen') && has('uWind')) return 'rain';
  if (has('uPat') && has('uHit')) return 'shield';
  if (has('map') && vs.includes('iTile')) return 'fxQuad';
  if (has('map') && vs.includes('attribute vec4 color')) return 'fxRibbon';
  if (has('uC') && has('uT') && vs.includes('vW = w.xz')) return 'caustic';
  if (has('uW') && has('fogColor')) return 'curtain';
  return null;
}
const farZ = (k) => Fn(() => { const p = cameraProjectionMatrix.mul(modelViewMatrix).mul(vec4(positionLocal, 1)); return vec4(p.x, p.y, p.w.mul(k), p.w); })();

const SHADERS = {
  dome(c) {
    const d = normalize(positionLocal), up = max(d.y, 0);
    const uHor = c.u('uHor'), uZen = c.u('uZen'), uSunCol = c.u('uSunCol'), uSun = c.u('uSun'), uMoon = c.u('uMoon');
    const uCover = c.u('uCover'), uDark = c.u('uDark'), uStars = c.u('uStars'), uT = c.u('uT'), uFlash = c.u('uFlash'), uDay = c.u('uDay');
    return Fn(() => {
      const col = mix(uHor, uZen, pow(up, 0.5)).toVar();
      const sd = max(dot(d, uSun), 0);
      col.addAssign(uSunCol.mul(pow(sd, 6).mul(0.22).add(pow(sd, 80).mul(0.5))).mul(uDay).mul(uDark.mul(0.8).oneMinus()));
      col.addAssign(uSunCol.mul(smoothstep(0.9993, 0.9997, sd)).mul(5).mul(uDay).mul(uCover.mul(0.9).mul(step(0.7, uCover)).oneMinus()));
      const md = max(dot(d, uMoon), 0);
      col.addAssign(vec3(0.85, 0.9, 1).mul(smoothstep(0.9988, 0.9993, md)).mul(1.4).mul(uDay.oneMinus()).mul(uDark.oneMinus()));
      col.addAssign(vec3(0.3, 0.36, 0.55).mul(pow(md, 40)).mul(0.35).mul(uDay.oneMinus()));
      const s = h21(floor(d.xz.div(d.y.add(0.3)).mul(170)));
      col.addAssign(vec3(1).mul(step(0.9968, s)).mul(uStars).mul(smoothstep(0.03, 0.25, d.y)).mul(sin(uT.mul(3).add(s.mul(50))).mul(0.4).add(0.6)));
      If(d.y.greaterThan(0), () => {
        const cu = d.xz.div(d.y.add(0.08)).mul(0.9);
        const n = fbm(cu.mul(1.3).add(vec2(uT.mul(0.010), uT.mul(0.004)))).mul(0.65).add(fbm(cu.mul(4.1).add(3).add(vec2(uT.mul(0.026), uT.mul(0.009)))).mul(0.35));
        const cc0 = smoothstep(uCover.oneMinus().sub(0.08), uCover.oneMinus().add(0.28), n).mul(smoothstep(0.01, 0.3, d.y));
        const lit = clamp(dot(normalize(vec3(d.x, 0, d.z).add(0.001)), normalize(vec3(uSun.x, 0, uSun.z).add(0.001))).mul(0.5).add(0.5), 0, 1);
        const base = mix(uHor.mul(0.8).add(0.03), vec3(0.95, 0.95, 1).mul(uDay.mul(0.75).add(0.25)), 0.55);
        const cc = mix(base.mul(uDark.mul(0.7).oneMinus()), uSunCol.mul(uDay.mul(0.6).add(0.6)), lit.mul(0.45).mul(uDark.oneMinus())).add(vec3(0.75, 0.8, 1).mul(uFlash).mul(n.mul(0.8).add(0.5)));
        col.assign(mix(col, cc, cc0.mul(0.95)));
      });
      col.assign(mix(col, col.mul(0.6).add(uHor.mul(0.25)), uDark.mul(0.55)));
      col.assign(mix(col, uHor, smoothstep(-0.02, 0.07, d.y).oneMinus()));
      return vec4(col, 1);
    })();
  },
  domeHD(c) {
    const d = normalize(positionLocal), up = max(d.y, 0);
    const g = (n) => c.u(n);
    return Fn(() => {
      const uSun = g('uSun'), uSunE = g('uSunE'), uTurb = g('uTurb'), uDark = g('uDark'), uCover = g('uCover'), uDay = g('uDay'), uT = g('uT'), uNightK = g('uNightK');
      const da = normalize(vec3(d.x, max(d.y, 0.003), d.z));
      const col = lrSky(da, uSun, uSunE, uTurb, float(SKY_GAIN)).toVar();
      col.addAssign(mix(g('uNightHor'), g('uNightZen'), pow(up, 0.5)).mul(uNightK));
      const sunG = uSunE.mul(lrTrans(max(uSun.y, 0), uTurb)).mul(smoothstep(-0.06, 0.02, uSun.y));
      const sd = dot(d, uSun);
      const clear = uCover.mul(0.9).mul(step(0.7, uCover)).oneMinus();
      col.addAssign(uSunE.mul(lrTrans(up, uTurb)).mul(smoothstep(0.99955, 0.99975, sd)).mul(60).mul(clear).mul(uDark.oneMinus()));
      const md = max(dot(d, g('uMoon')), 0);
      col.addAssign(vec3(0.85, 0.9, 1).mul(smoothstep(0.9988, 0.9993, md)).mul(1.2).mul(uDay.oneMinus()).mul(uDark.oneMinus()));
      col.addAssign(vec3(0.3, 0.36, 0.55).mul(pow(md, 40)).mul(0.05).mul(uDay.oneMinus()));
      const s = h21(floor(d.xz.div(d.y.add(0.3)).mul(170)));
      col.addAssign(vec3(0.6).mul(step(0.9968, s)).mul(g('uStars')).mul(smoothstep(0.03, 0.25, d.y)).mul(sin(uT.mul(3).add(s.mul(50))).mul(0.4).add(0.6)));
      const skyUp = lrSky(vec3(0, 1, 0), uSun, uSunE, uTurb, float(SKY_GAIN)).add(g('uNightZen').mul(uNightK));
      If(d.y.greaterThan(0), () => {
        const cu = d.xz.div(d.y.add(0.08)).mul(0.9);
        const n = fbm(cu.mul(1.3).add(vec2(uT.mul(0.010), uT.mul(0.004)))).mul(0.65).add(fbm(cu.mul(4.1).add(3).add(vec2(uT.mul(0.026), uT.mul(0.009)))).mul(0.35));
        const cv = smoothstep(uCover.oneMinus().sub(0.08), uCover.oneMinus().add(0.28), n).mul(smoothstep(0.01, 0.3, d.y));
        const lit = clamp(dot(normalize(vec3(d.x, 0, d.z).add(0.001)), normalize(vec3(uSun.x, 0, uSun.z).add(0.001))).mul(0.5).add(0.5), 0, 1);
        const thick = smoothstep(0.45, 1, n);
        let cc = skyUp.mul(1.6).add(vec3(0.002, 0.0025, 0.004)).add(sunG.mul(lit.mul(0.10).add(0.05).add(pow(max(sd, 0), 6).mul(0.45))).mul(thick.mul(0.55).oneMinus()));
        cc = cc.mul(uDark.mul(0.7).oneMinus()).mul(mix(float(1), float(0.7), thick.mul(uCover)));
        cc = cc.add(vec3(0.75, 0.8, 1).mul(g('uFlash')).mul(n.mul(0.8).add(0.5)).mul(0.6));
        col.assign(mix(col, cc, cv.mul(0.95)));
      });
      const l = dot(col, LUM);
      col.assign(mix(col, vec3(l).mul(vec3(0.92, 0.96, 1.04)).mul(0.75), uDark.mul(0.6)));
      const fogD = g('uHor').add(g('uFogMie').mul(lrPhaseM(dot(normalize(vec3(d.x, 0.05, d.z)), uSun), 0.6)));
      col.assign(mix(col, fogD, smoothstep(-0.02, 0.07, d.y).oneMinus()));
      return vec4(col, 1);
    })();
  },
  hills(c) {
    const vK = varying(clamp(length(positionLocal.xz).sub(135).div(330 - 135), 0, 1));
    c.nm.vertexNode = Fn(() => { const p = cameraProjectionMatrix.mul(modelViewMatrix).mul(vec4(positionLocal, 1)); return vec4(p.x, p.y, p.w.mul(vK.mul(0.00007).add(0.9999)), p.w); })();
    const n = normalize(normalLocal), vCol = c.attr('color', 'vec3', 1), vH = positionLocal.y;
    const amb = mix(c.u('uGround'), c.u('uSky'), n.y.mul(0.5).add(0.5));
    const col = vCol.mul(amb.add(c.u('uSunCol').mul(max(dot(n, c.u('uSunDir')), 0)))).add(vec3(0.5, 0.55, 0.7).mul(c.u('uFlash')).mul(0.25));
    const haze = clamp(c.u('uHaze').mul(smoothstep(0, 30, vH).mul(0.38).oneMinus()), 0, 1);
    return vec4(mix(col, c.u('uFog').mul(vec3(0.84, 0.88, 0.95)), haze), 1);
  },
  env(c) {
    const g = (n) => c.u(n);
    const d = normalize(positionLocal);
    const hdr = (name, dd, rot, phys) => {
      const uvh = vec2(atan(dd.z, dd.x).mul(0.15915494).add(rot), T.acos(clamp(dd.y, -1, 1)).mul(0.31830989));
      const hi = c.tex(name, uvh).rgb, lo = c.tex(name, uvh).level(5).rgb;
      const rl = dot(lo, LUM).add(1e-5), pl = dot(phys, LUM).add(1e-5);
      const tint = mix(vec3(1), phys.div(pl).div(max(lo.div(rl), vec3(0.05))), 0.6);
      return hi.div(rl).mul(pl).mul(tint);
    };
    return Fn(() => {
      const col = vec3(0).toVar();
      If(g('uUnder').greaterThan(0.5), () => { col.assign(g('uUnderCol').mul(smoothstep(-0.6, 0.8, d.y).mul(0.45).add(0.55))); }).Else(() => {
        const up = max(d.y, 0), da = normalize(vec3(d.x, max(d.y, 0.003), d.z));
        const uSun = g('uSun'), uSunE = g('uSunE'), uTurb = g('uTurb'), uNightK = g('uNightK');
        const sky = lrSky(da, uSun, uSunE, uTurb, float(SKY_GAIN)).add(mix(g('uNightHor'), g('uNightZen'), sqrt(up)).mul(uNightK)).toVar();
        If(g('uHdrMix').greaterThan(0), () => {
          const W = g('uHdrW'), R = g('uHdrRot');
          const h = hdr('uHdrA', da, R.x, sky).mul(W.x).add(select(W.y.greaterThan(0), hdr('uHdrB', da, R.y, sky).mul(W.y), vec3(0)));
          sky.assign(mix(sky, h, g('uHdrMix').mul(smoothstep(0, 0.08, d.y))));
        });
        const skyUp = lrSky(vec3(0, 1, 0), uSun, uSunE, uTurb, float(SKY_GAIN)).add(g('uNightZen').mul(uNightK));
        const cloud = skyUp.mul(1.6).add(g('uSunG').mul(0.07)).mul(g('uDark').mul(0.7).oneMinus());
        sky.assign(mix(sky, cloud, clamp(g('uCover').mul(0.75).sub(0.15), 0, 1).mul(smoothstep(0, 0.3, d.y))));
        const l = dot(sky, LUM);
        sky.assign(mix(sky, vec3(l).mul(vec3(0.92, 0.96, 1.04)).mul(0.75), g('uDark').mul(0.6)));
        sky.assign(mix(g('uFog'), sky, smoothstep(-0.02, 0.07, d.y)));
        col.assign(select(d.y.greaterThanEqual(0), sky, mix(g('uFog'), g('uGround'), smoothstep(0, -0.18, d.y))));
        col.addAssign(vec3(0.6, 0.66, 0.8).mul(g('uFlash')).mul(0.4));
      });
      return vec4(col, 1);
    })();
  },
  rain(c) {
    const seed = c.attr('aSeed', 'vec3'), end = c.attr('aEnd', 'float');
    const uC = c.u('uC'), uB = c.u('uB'), uH = c.u('uH');
    const x = uC.x.add(gmod(seed.x.mul(uB).sub(uC.x), uB)).sub(uB.mul(0.5));
    const z = uC.z.add(gmod(seed.y.mul(uB).sub(uC.z), uB)).sub(uB.mul(0.5));
    const y = uH.sub(gmod(seed.z.mul(uH).add(c.u('uT').mul(c.u('uSpeed')).mul(seed.x.mul(0.3).add(0.85))), uH));
    const w = c.u('uWind');
    const p = vec3(x, y, z).add(vec3(w.x, 1, w.y).mul(c.u('uLen')).mul(end));
    const dd = abs(vec2(x.sub(uC.x), z.sub(uC.z))).div(uB.mul(0.5));
    const edge = smoothstep(0.7, 1, max(dd.x, dd.y)).oneMinus();
    const cd = length(p.sub(c.u('uCam')));
    const vA = varying(edge.mul(smoothstep(1.5, 4, cd)).mul(smoothstep(30, 48, cd).oneMinus()).mul(smoothstep(0, 1.5, y)).mul(end.mul(0.45).add(0.55)));
    c.nm.vertexNode = cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(p, 1));
    return vec4(c.u('uCol'), c.u('uA').mul(vA));
  },
  fxQuad(c) {
    const iPos = c.attr('iPos', 'vec3'), iVel = c.attr('iVel', 'vec3'), iCol = c.attr('iCol', 'vec4'), iSz = c.attr('iSz', 'vec4'), iTile = c.attr('iTile', 'vec2');
    const cr = positionGeometry.xy;
    const size = iSz.x, stretch = iSz.y, rot = iSz.z, onGround = iSz.w;
    const cs = cos(rot), sn = sin(rot);
    const q0 = vec2(cr.x.mul(cs).sub(cr.y.mul(sn)), cr.x.mul(sn).add(cr.y.mul(cs))).mul(size);
    const vv = cameraViewMatrix.mul(vec4(iVel, 0)).xyz, dl = length(vv.xy), dn = vv.xy.div(max(dl, 1e-4)), nrm = vec2(dn.y.negate(), dn.x);
    const qs = dn.mul(cr.x).mul(size.add(stretch.mul(dl))).add(nrm.mul(cr.y).mul(size).mul(0.5));
    const q = select(stretch.greaterThan(0).and(dl.greaterThan(1e-4)), qs, q0);
    const mvG = cameraViewMatrix.mul(vec4(iPos.add(vec3(q0.x, 0, q0.y)), 1));
    const mv0 = cameraViewMatrix.mul(vec4(iPos, 1));
    const mvB = vec4(mv0.x.add(q.x), mv0.y.add(q.y), mv0.z.add(iTile.y), mv0.w);
    const mv = select(onGround.greaterThan(0.5), mvG, mvB);
    c.nm.vertexNode = cameraProjectionMatrix.mul(mv);
    const tile = vec2(gmod(iTile.x, 4), float(3).sub(floor(iTile.x.div(4))));
    const vUv = varying(tile.add(0.03).add(uv().mul(0.94)).mul(0.25));
    const vCol = varying(iCol);
    return fxFrag(c, vUv, vCol);
  },
  fxRibbon(c) {
    const vCol = varying(c.attr('color', 'vec4', 1));
    return fxFrag(c, uv(), vCol);
  },
  shield(c) {
    const vN = normalWorld, vV = normalize(cameraPosition.sub(positionWorld)), vP = positionLocal;
    const hexEdge = (p0) => {
      const p = p0.mul(6), r = vec2(1, 1.732), h = r.mul(0.5);
      const a = gmod(p, r).sub(h), b = gmod(p.sub(h), r).sub(h);
      const g = select(dot(a, a).lessThan(dot(b, b)), a, b), qq = abs(g);
      return smoothstep(0.40, 0.47, max(qq.x.mul(0.866).add(qq.y.mul(0.5)), qq.y));
    };
    const uT = c.u('uT'), uHit = c.u('uHit');
    const f = pow(float(1).sub(abs(dot(normalize(vN), normalize(vV)))), 2.2);
    const sp = vec2(atan(vP.z, vP.x).div(6.2832).mul(2), vP.y.mul(0.5).add(0.5));
    const pat = select(c.u('uPat').greaterThan(0.5), hexEdge(sp.add(vec2(0, uT.mul(0.05)))), sin(sp.y.mul(40).sub(uT.mul(6))).mul(0.5).add(0.5));
    const band = smoothstep(0, 0.15, fract(sp.y.sub(uT.mul(0.4)))).mul(0.25);
    const a = f.mul(0.85).add(pat.mul(f.mul(0.3).add(0.05))).add(band.mul(f)).add(uHit.mul(0.5)).mul(c.u('uA'));
    const col = mix(c.u('uCol'), c.u('uCore'), clamp(f.mul(0.6).add(uHit), 0, 1));
    return vec4(col.mul(uHit.mul(1.5).add(1)), a);
  },
  caustic(c) {
    const p = positionWorld.xz.mul(1.1), uT = c.u('uT');
    const band = (pp, t) => sin(pp.x.mul(1.7).add(sin(pp.y.mul(1.3).add(t)).mul(1.4))).mul(sin(pp.y.mul(1.9).add(sin(pp.x.mul(1.1).sub(t.mul(0.8))).mul(1.4))));
    const k = pow(float(1).sub(abs(band(p, uT))), 7).add(pow(float(1).sub(abs(band(p.mul(1.6).add(3.1), uT.mul(1.3)))), 9).mul(0.6));
    return vec4(c.u('uC').mul(k).mul(0.42), 1);
  },
  curtain(c) {
    const vUv = uv(), y = vUv.y, fall = y.oneMinus(), x = vUv.x.mul(c.u('uW')).mul(3.2);
    const s = c.u('uT').mul(fall.mul(2.2).add(1.3));
    const lrn = (p) => { const i = floor(p), f = fract(p), u2 = f.mul(f).mul(f.mul(-2).add(3)); return mix(mix(h21(i), h21(i.add(vec2(1, 0))), u2.x), mix(h21(i.add(vec2(0, 1))), h21(i.add(vec2(1, 1))), u2.x), u2.y); };
    const n = lrn(vec2(x.mul(9), y.mul(1.4).add(s))).mul(0.6).add(lrn(vec2(x.mul(23), y.mul(2.6).add(s.mul(1.5)))).mul(0.4));
    const streak = smoothstep(0.38, 0.8, n), gap = smoothstep(0.25, 0.45, lrn(vec2(x.mul(5), y.mul(0.7).add(s.mul(0.6)))));
    const col = mix(vec3(0.16, 0.32, 0.38), vec3(0.9, 0.95, 0.97), clamp(streak.mul(0.8).add(fall.mul(fall).mul(fall).mul(0.6)).add(smoothstep(0.9, 1, y).mul(0.7)), 0, 1));
    const edge = smoothstep(0, 0.12, vUv.x).mul(smoothstep(1, 0.88, vUv.x));
    const a = streak.mul(gap).mul(0.5).add(0.35).add(fall.mul(fall).mul(0.25)).mul(edge).mul(smoothstep(0, 0.06, y.negate().add(0.04)).oneMinus());
    return vec4(col.mul(c.hasU('uLight') ? c.u('uLight') : vec3(1)), clamp(a, 0, 0.97));
  },
};
function fxFrag(c, vUv, vCol) {
  return Fn(() => {
    const t = c.tex('map', vUv);
    const a = t.a.mul(vCol.a);
    T.Discard(a.lessThan(0.003));
    return vec4(vCol.rgb.mul(t.rgb), a);
  })();
}

function portShader(nm, builder, renderer) {
  const orig = builder.material || nm;
  const kind = shaderKind(orig);
  const c = ctxFor(nm, builder, 'uniforms', orig.uniforms || {}, renderer);
  if (!kind || !SHADERS[kind]) {
    const name = orig.name || (orig.fragmentShader || '').slice(0, 40).replace(/\s+/g, ' ');
    if (dev.unknownShaders.length < 30 && !dev.unknownShaders.includes(name)) dev.unknownShaders.push(name);
    nm.fragmentNode = vec4(0); nm.maskNode = bool(false);
    return;
  }
  try {
    if (kind === 'dome' || kind === 'domeHD') nm.vertexNode = farZ(0.99999);
    nm.fragmentNode = SHADERS[kind](c);
    bump(dev.shaders, kind);
  } catch (e) {
    fail('shader ' + kind, e);
    nm.vertexNode = null; nm.fragmentNode = vec4(0); nm.maskNode = bool(false);
  }
}

// ---------------------------------------------------------------- the library classes
export function installGpuMaterials(THREE_, renderer) {
  const lib = renderer.library;
  // every patched material's live uniforms, found the first time a port reads them (a material drawn with a program
  // another material built never runs setup, so its own values are captured here, on first read)
  Object.defineProperty(THREE.Material.prototype, 'lrGpuU', { configurable: true, get() { return capture(this, renderer).U; } });
  // a port that throws while the program is built: dropped (the plain material draws, or nothing for a ShaderMaterial),
  // logged in GPU_MATS.dev.errors, and the build goes on, so one bad port never stops a frame
  const PORT_NODES = ['colorNode', 'emissiveNode', 'positionNode', 'maskNode', 'maskShadowNode', 'outputNode', 'normalNode', 'roughnessNode', 'metalnessNode', 'vertexNode', 'fragmentNode'];
  const wrap = (Base) => class extends Base {
    setup(builder) {
      try { applyPatches(this, builder, renderer); } catch (e) { fail('patch', e); }
      try { super.setup(builder); } catch (e) {
        fail('build ' + ((builder.material && builder.material.name) || this.type), e);
        for (const k of PORT_NODES) if (k in this) this[k] = null;
        super.setup(builder);
      }
    }
  };
  const map = lib.materialNodes;
  for (const [type, Cls] of [['MeshStandardMaterial', THREE.MeshStandardNodeMaterial], ['MeshPhysicalMaterial', THREE.MeshPhysicalNodeMaterial],
    ['MeshLambertMaterial', THREE.MeshLambertNodeMaterial], ['MeshBasicMaterial', THREE.MeshBasicNodeMaterial], ['MeshPhongMaterial', THREE.MeshPhongNodeMaterial]]) {
    if (Cls) map.set(type, wrap(Cls));
  }
  class LrShaderNodeMaterial extends THREE.NodeMaterial {
    setup(builder) {
      try { portShader(this, builder, renderer); } catch (e) { fail('shader', e); this.fragmentNode = vec4(0); this.maskNode = bool(false); }
      try { super.setup(builder); } catch (e) {
        fail('build shader ' + ((builder.material && builder.material.name) || ''), e);
        this.vertexNode = null; this.fragmentNode = vec4(0); this.maskNode = bool(false);
        super.setup(builder);
      }
    }
  }
  map.set('ShaderMaterial', LrShaderNodeMaterial);
  map.set('RawShaderMaterial', LrShaderNodeMaterial);
}
