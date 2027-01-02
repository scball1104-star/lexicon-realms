// heroart shader hooks (BACKLOG 245): skin, eyes, hair and rim on the bodies' own MeshStandard / MeshPhysical materials,
// added to whatever hooks a material already has (dye, outfit garment, materials_hd.js detail, cutaway). HD flag only.
// Every hook is a text replace on three's own chunks; a chunk that is not found leaves that part out (never a broken
// shader). The shared uniforms (U) are one set for every body: heroart/index.js sets them once a frame.
import * as THREE from '../../vendor/three/three.module.min.js';

export const DIFF_LINE = 'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );';
export const SPEC_LINE = 'reflectedLight.directSpecular += irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );';

const PARS = `
uniform vec3 uLrRim; uniform float uLrSss; uniform float uLrHair; uniform float uLrEye; uniform vec3 uLrSunW;
float lrHairShift = 0.0;
float lrIsSun( vec3 lrDir ) { return smoothstep( 0.995, 0.9995, dot( lrDir, normalize( ( viewMatrix * vec4( uLrSunW, 0.0 ) ).xyz ) ) ); }`;

// skin: the SUN's light wraps a little past the terminator, red furthest (scattered under the skin), so the shadow
// side is soft and the face is not lit like painted plastic. Lit side unchanged (the wrap is 1 where N.L is 1). Only the
// sun (its direction, uLrSunW), and uLrSss fades with the sun's strength: lamps and the moon get plain Lambert, so the
// skin never tints by itself (verify_heroart 12/27: lamps at night turned ears and faces red).
const SKIN_DIFF = `
	{ float lrNL = dot( geometryNormal, directLight.direction );
	  float lrSun = lrIsSun( directLight.direction );
	  vec3 lrW = vec3( 0.36, 0.16, 0.11 ) * uLrSss * lrSun;
	  vec3 lrWrap = clamp( ( vec3( lrNL ) + lrW ) / ( 1.0 + lrW ), 0.0, 1.0 );
	  reflectedLight.directDiffuse += directLight.color * lrWrap * BRDF_Lambert( material.diffuseColor ); }`;

// hair: two shifted strand lobes (Kajiya-Kay), the strand running down from the crown (the world's up, projected on the
// surface: true for every hair mesh the kit has), broken up by the hair texture's own strands. Lamps give 0.4 of it
// (fix 1, 12/28: by night the lamps' sheen greyed dark hair)
const HAIR_SPEC = `
	{ vec3 lrUp = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
	  vec3 lrT = lrUp - geometryNormal * dot( geometryNormal, lrUp );
	  float lrTl = length( lrT );
	  if ( lrTl > 1e-3 ) {
	    lrT /= lrTl;
	    vec3 lrH = normalize( directLight.direction + geometryViewDir );
	    vec3 lrT1 = normalize( lrT + geometryNormal * ( lrHairShift * 0.3 - 0.05 ) );
	    vec3 lrT2 = normalize( lrT + geometryNormal * ( lrHairShift * 0.3 + 0.16 ) );
	    float lrD1 = dot( lrT1, lrH ), lrD2 = dot( lrT2, lrH );
	    float lrS1 = pow( sqrt( max( 0.0, 1.0 - lrD1 * lrD1 ) ), 160.0 );
	    float lrS2 = pow( sqrt( max( 0.0, 1.0 - lrD2 * lrD2 ) ), 30.0 );
	    float lrV = smoothstep( -0.1, 0.4, dot( geometryNormal, directLight.direction ) ) * smoothstep( 0.0, 0.3, lrTl ) * mix( 0.4, 1.0, lrIsSun( directLight.direction ) );
	    reflectedLight.directSpecular += directLight.color * lrV * uLrHair * ( vec3( lrS1 ) * 0.018 * mix( vec3( 1.0 ), sqrt( max( material.diffuseColor, vec3( 0.0 ) ) ) * 1.6, 0.65 ) + lrS2 * 0.06 * sqrt( max( material.diffuseColor, vec3( 0.0 ) ) ) );
	  } }`;

const HAIR_MAP = `
#ifdef USE_MAP
	lrHairShift = texture2D( map, vMapUv ).g - 0.5;
#endif`;
// alpha-to-coverage: the hair thins out where it turns away from the eye, strand by strand (MSAA gives the steps)
const HAIR_ATC = `
	{ float lrE = abs( dot( normal, normalize( vViewPosition ) ) );
	  diffuseColor.a *= smoothstep( 0.02, 0.42, lrE + lrHairShift * 0.45 ); }`;

// eyes: darker towards the lids (the eye sits in the socket's shadow, and the dark rim round the iris), then a wet
// catchlight from a fixed light above and to the left of the eye (view space: every eye catches it the same way)
const EYE_DARK = `
	{ float lrE = abs( dot( normal, normalize( vViewPosition ) ) ); diffuseColor.rgb *= mix( 0.4, 1.0, smoothstep( 0.12, 0.7, lrE ) ); }`;
const EYE_WET = `
	{ vec3 lrR = reflect( -normalize( vViewPosition ), normal );
	  float lrC = pow( max( dot( lrR, normalize( vec3( -0.35, 0.6, 0.72 ) ) ), 0.0 ), 220.0 );
	  totalEmissiveRadiance += vec3( lrC ) * uLrEye; }`;

// rim: a hint of sunlight on the outline only, as much as the surface itself reflects (its own albedo: dark cloth stays
// dark, never a pale fill), less on metal (its look is its reflections). verify_heroart 12/27: the old rim divided by
// the albedo's brightest channel, so black trousers got the full rim and read see-through from the play camera.
const RIM = `
	{ float lrF = 1.0 - clamp( abs( dot( normal, normalize( vViewPosition ) ) ), 0.0, 1.0 ); lrF = smoothstep( 0.55, 1.0, lrF ); lrF *= lrF;
	  totalEmissiveRadiance += uLrRim * lrF * diffuseColor.rgb * ( 1.0 - 0.85 * clamp( metalnessFactor, 0.0, 1.0 ) ); }`;

/** The lighting chunk for a kind, or null if three's text did not match (that part is then left out). */
export function litChunk(kind) {
  const c = THREE.ShaderChunk.lights_physical_pars_fragment;
  if (kind === 'skin') return c.includes(DIFF_LINE) ? c.replace(DIFF_LINE, SKIN_DIFF) : null;
  if (kind === 'hair') return c.includes(SPEC_LINE) ? c.replace(SPEC_LINE, SPEC_LINE + HAIR_SPEC) : null;
  return null;
}

/** Rewrite a material's fragment shader text for a kind. Returns the new text (same text if nothing applied). */
export function hookFragment(f, kind, { rim = true, atc = false } = {}) {
  if (f.includes('uLrRim')) return f;   // already hooked (a hook chain that runs twice)
  f = f.replace('#include <common>', '#include <common>' + PARS);
  const lit = litChunk(kind);
  if (lit) f = f.replace('#include <lights_physical_pars_fragment>', lit);
  if (kind === 'hair') {
    f = f.replace('#include <map_fragment>', '#include <map_fragment>' + HAIR_MAP);
    if (atc) f = f.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>' + HAIR_ATC);
  }
  if (kind === 'eyes') {
    f = f.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>' + EYE_DARK)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>' + EYE_WET);
  } else if (rim) f = f.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>' + RIM);
  return f;
}

const hooked = new WeakSet();
/** Add the hook to a material, keeping every hook it has (called first) and extending its program key. */
export function patchActorMat(mat, kind, U, { rim = true, atc = false } = {}) {
  if (hooked.has(mat)) return false;
  hooked.add(mat);
  const prev = mat.onBeforeCompile;
  const own = Object.prototype.hasOwnProperty.call(mat, 'customProgramCacheKey');
  const prevKey = own ? mat.customProgramCacheKey.bind(mat) : (prev && prev !== THREE.Material.prototype.onBeforeCompile ? () => prev.toString() : () => '');
  const variant = `|lr_ha_${kind}${rim && kind !== 'eyes' ? 'R' : ''}${atc ? 'A' : ''}`;
  mat.onBeforeCompile = function (sh, r) {
    if (prev) prev.call(this, sh, r);
    Object.assign(sh.uniforms, U);
    sh.fragmentShader = hookFragment(sh.fragmentShader, kind, { rim, atc });
  };
  const key = () => prevKey() + variant;
  mat.customProgramCacheKey = key;
  // as materials_hd.js patchShader: a twin that keys on onBeforeCompile.toString() sees this variant, never a loop
  const hook = mat.onBeforeCompile;
  let busy = false;
  hook.toString = () => {
    if (busy) return Function.prototype.toString.call(hook);
    busy = true;
    try { return key(); } finally { busy = false; }
  };
  if (kind === 'eyes') { mat.roughness = Math.min(mat.roughness ?? 1, 0.08); mat.envMapIntensity = Math.max(mat.envMapIntensity ?? 1, 1.3); }
  if (kind === 'hair' && atc) mat.alphaToCoverage = true;
  mat.userData.ha = kind;
  mat.needsUpdate = true;
  return true;
}
