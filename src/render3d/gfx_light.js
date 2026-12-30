// HD lighting and atmosphere (gfxlight lane, 2026-12-24). Only built when gfxHD() is on (gfx_flag.js: ?gfx=hd or
// localStorage lr_gfx = 'hd'); with the flag off renderer3d.js never calls anything here, so every frame is today's.
//
//   const L = createGfxLight(THREE, { renderer, scene, camera, sun, hemi, pool, quality })   once, before any shader compiles
//   L.frame({ kit, under, now, rdt, areaSun, view })     each frame after the sky kit, before the render
//   L.lamps({ playerPos, lamps })                         each frame after assignLights (the point-light pool)
//   L.dev                                                            the last frame's numbers (dev overlay, shots)
//
// What it changes, behind the flag:
//  1. Sunlight from the physical sky (sky_phys.js, sky_kit.js kit.hdSky): the sun's direction is the dome's sun (the
//     game clock), its colour and strength the sunlight left after the air (warm and low at dusk, by itself), a cool
//     moon at night; the weather dims it, lightning flashes it. An area's own sun (the mill yard) still wins there.
//  2. Image-based light: the same sky (and a lit ground under it) drawn into a small cube and prefiltered by PMREM,
//     as scene.environment, so every PBR surface gets the sky's colour as ambient and its reflection on glossy ones.
//     Redrawn only when the sky changes (the sun moves about 0.15 degree a second). The hemisphere light drops to a
//     small share. Underground the cube is a dim warm room instead.
//  3. Shadows: in the game's own top-down view one cascade fitted to the ground the camera sees (as small as today's
//     18 m box at the default zoom); when the view reaches past 100 m (low cameras) two cascades (the sun, near; a second
//     light, far), each fitted to its slice of the view frustum by a bounding sphere. Both snapped to their texels in
//     light space, so they do not shimmer as the camera moves; a shader patch gives each fragment its cascade with a
//     short blend. Soft shadows with a contact-hardening penumbra (PCSS: a blocker search, then a filter sized by the
//     blocker's height).
//  4. Fog: the game's own fog (its far end still hides what the far plane culls) plus aerial perspective from HAZE_CLEAR m
//     out, thicker near the ground (height fog), with the sun's forward glow in it (the haze lights up toward a low sun).
//  5. Tone mapping and exposure: ACES (or ?tm=agx|neutral for look-dev), exposure eased by the scene's light.
//  6. Lamps and torches: inverse-square falloff (decay 2), a longer reach, the same pool of 6, and one that casts shadows
//     (the strongest fixed lamp or torch, never the hero's own light).
import { GLSL_ATMOS, SKY_GAIN, HD_SUN_E } from './sky_phys.js';
import { moonDir } from './sky_rig.js';
import { loadHdris } from './gfx_hdri.js';

// shared uniform values: Float32Arrays are not copied by UniformsUtils.clone, so every material reads these four
export const HAZE_A = new Float32Array(4);   // sun direction xyz, w: on
export const HAZE_B = new Float32Array(4);   // sun glow rgb (fog), w: Mie g
export const HAZE_C = new Float32Array(4);   // aerial density /m, height falloff /m, clear distance m, most aerial
export const CSM = new Float32Array(4);      // split depth (view m), blend width, on, spare

const HD_POOL = 6;           // point lights in the HD pool: today's desktop 6 (every light is looped in every pixel, lit
                             // or not; 8 missed 60 fps in town on the RTX profile)
const HD_SHADOW_LAMPS = 1;   // of them, casting shadows (each is a cube lookup in every pixel it reaches: one, measured)
const LAMP_K = 1.9;          // inverse-square needs more power at the same reach (decay 1.6 -> 2)
const HEMI_K = 0.22;         // the hemisphere fill's share once the sky lights the scene
const HEMI_NIGHT = 0.8;      // and at night (more, 1.0 or 1.2, made f 0.74 brighter than 0.73 with EXP_MAX 2.6: gfxint F1)
const HDRI_MIX = 0.75;       // how much of the environment's sky is the photographed sky's detail (gfx_hdri.js)
const ENV_K = 1.0;           // environment intensity outdoors
const TW_HOR = 0.35;         // the share of the rig's dusk horizon in the light's sky before the night (see frame())
const SUN_SOFT = 0.022;      // tan of the angle the penumbra opens at (a soft sun: about 1.3 degrees)
const CASCADE_MAP = 2048;
const LAMP_REDRAW = 24;      // frames between redraws of a still lamp's shadow cube
const GROUND_R_MAX = 18;     // the top-down cascade's largest radius: today's 18 m box (21 m at 1080p cost 1 to 2 ms of
                             // shadow pass in town on the RTX profile; the view's far corners go unshadowed as today)
const FAR_CSM_MIN = 100;     // the far cascade only when the view reaches this far (low cameras); the game's top-down view
                             // (far plane 70 to 80 m) fits one cascade, and the second shadow pass cost 5 ms on the UHD 630
const LIGHT_MIN_Y = 0.3;     // the sun light's lowest height (sin of 17 degrees): long shadows, but ground still lit
const E_REF = 4.2;           // the light on the scene at a clear noon (exposure 1 there)
const EXP_MAX = 2.6;         // the most the camera opens up by day (dusk, storms; 2.0 left the dusk dim once the haze no
                             // longer lit it, gfxlook)
const EXP_NIGHT = 2.8;       // and at night (1.8 left the town's edges, away from the lamps, near black: gfxlook;
                             // 2.85 and up would make the night brighter than the dusk: gfxint F1)
const EXP_UNDER = 1.1;       // underground (1.25 flattened the Barrow: the torches already reach further)
// gfxlook (2026-12-26): the aerial haze starts this far from the camera. The game's own top-down views see the ground
// from 15 to about 35 m, where real air is clear; at 0.0035 /m from the lens the haze laid a 6 to 10% veil of the bright
// horizon colour over the whole frame (measured, town noon: saturation 0.29 with it, 0.43 without; the 5th percentile
// 48 of 255 with it, 28 without). Long views (the low camera, flight: 100 m and more) still fade into it. Mist and rain bring it in to the lens.
const HAZE_CLEAR = 35;
// gfxlook: in the blue hour, before the true night, the key light is the sunset's afterglow (warm, from the west's
// glowing sky), not yet the moon; it cools to the moon as the night comes in. Colour only: its strength is unchanged.
const GLOW_COL = '#ffb07c';
const MOON_COL = '#8fa2ff';

let installed = false;
/** Patch three's shader chunks and built-in uniforms once (HD only), before any program compiles. */
/** The key and fill strengths for one frame of the HD sky (kit.hdSky): the sun through the air, the moon, and dk, how
 *  far into the blue hour and the night (0 by day, 1 at night). dk follows the sky's twilight weight (twK), which comes
 *  in as the sun sets, not the rig's day count, which only falls after it: so the moon and the night fill arrive while
 *  the sun goes and the light falls without a hole between them (gfxint F1: f 0.76 was darker than the night). */
/** The share of the afterglow's warm colour in the handed-over key light (the rest is the moon's): all of it in the
 *  blue hour, none once the true night is in (nightK 0.55). */
export function hdGlowShare(nightK) { return 1 - Math.min(1, Math.max(0, nightK) / 0.55); }
/** The aerial haze for one frame (HAZE_C): density /m, height falloff /m, clear distance m, most aerial. */
export function hdHaze(mist = 0, rain = 0) { return [0.0035 * (1 + 2.5 * mist + 1.2 * rain), 0.035, HAZE_CLEAR * (1 - mist), 0.4 + 0.3 * mist]; }
/** The aerial share the fog shader gives a point len m from a camera camY m up, the ray dropping dy m (the GLSL in
 *  installHdShaders, written out for the tests). */
export function hdAerialShare(hz, len, camY, dy) {
  const k = hz[1], h0 = Math.max(camY, 0), e0 = Math.exp(-k * h0);
  const int = Math.abs(dy) > 0.05 ? (e0 - Math.exp(-k * Math.max(h0 + dy, -20))) / (k * dy) : e0;
  return Math.min(1 - Math.exp(-hz[0] * Math.max(len - hz[2], 0) * Math.max(int, 0)), hz[3]);
}
export function hdKeyLight(hs) {
  const dk = Math.min(1, (hs.twK != null ? hs.twK : hs.nightK) / 0.55);
  const sunI = Math.max(hs.sunG.r, hs.sunG.g, hs.sunG.b);
  return { dk, sunI, moonI: 0.34 * (1 - 0.6 * hs.cover) * dk, hemiK: HEMI_K + (HEMI_NIGHT - HEMI_K) * dk };
}
/** The light on an average surface (the sun on ground and walls, the sky, the fill) and the exposure the camera wants
 *  for it: most of the way open by day, only a little by night (the night stays dark). */
export function hdSceneE(keyI, keyY, skyUp, hemiI) {
  return keyI * Math.max(keyY, 0.3) + Math.PI * 1.3 * ENV_K * (0.2126 * skyUp.r + 0.7152 * skyUp.g + 0.0722 * skyUp.b) + 0.3 * hemiI;
}
/** The key light's colour for one frame of the HD sky (frame() sets sun.color with it, gfxlook2): the sunlight left
 *  after the air, handed to the moon by their strengths; in the blue hour the moon's share is the afterglow's warm colour,
 *  cooling to the moon's as the night comes in (hdGlowShare). out: a THREE.Color, k: hdKeyLight(hs). */
let keyC = null;
export function hdKeyColor(THREE, out, hs, k = hdKeyLight(hs)) {
  if (!keyC) keyC = { moon: new THREE.Color(MOON_COL), glow: new THREE.Color(GLOW_COL), t: new THREE.Color() };
  const s = Math.max(k.sunI, 1e-4);
  out.setRGB(hs.sunG.r / s, hs.sunG.g / s, hs.sunG.b / s);
  if (k.moonI > 0) out.lerp(keyC.t.copy(keyC.moon).lerp(keyC.glow, hdGlowShare(hs.nightK)), k.moonI / (k.moonI + k.sunI));
  return out;
}
export function hdExposureWant(E, nightK) {
  const nk = Math.min(1, nightK / 0.55);
  return Math.max(0.85, Math.min(EXP_MAX + (EXP_NIGHT - EXP_MAX) * nk, Math.pow(E_REF / Math.max(E, 1e-3), 0.8)));
}

export function installHdShaders(THREE) {
  if (installed) return;
  installed = true;
  const C = THREE.ShaderChunk;
  // ---- fog: aerial perspective, height fog and the sun's glow on top of the game's own fog
  C.fog_pars_vertex = '#ifdef USE_FOG\n\tvarying float vFogDepth;\n\tvarying vec3 vLrFogDir;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\n\tvFogDepth = - mvPosition.z;\n\tvLrFogDir = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;\n#endif';
  C.fog_pars_fragment = C.fog_pars_fragment.replace('varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying vec3 vLrFogDir;\n\tuniform vec4 lrHazeA;\n\tuniform vec4 lrHazeB;\n\tuniform vec4 lrHazeC;');
  C.fog_fragment = `#ifdef USE_FOG
	#ifdef FOG_EXP2
		float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
	#else
		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
	#endif
	vec3 lrFogCol = fogColor;
	if ( lrHazeA.w > 0.5 ) {
		float lrLen = length( vLrFogDir );
		vec3 lrDir = vLrFogDir / max( lrLen, 1e-4 );
		float lrH0 = max( cameraPosition.y, 0.0 );
		float lrDy = vLrFogDir.y, lrK = lrHazeC.y;
		float lrE0 = exp( - lrK * lrH0 );
		float lrInt = abs( lrDy ) > 0.05 ? ( lrE0 - exp( - lrK * max( lrH0 + lrDy, - 20.0 ) ) ) / ( lrK * lrDy ) : lrE0;
		float lrAer = min( 1.0 - exp( - lrHazeC.x * max( lrLen - lrHazeC.z, 0.0 ) * max( lrInt, 0.0 ) ), lrHazeC.w );
		fogFactor = 1.0 - ( 1.0 - fogFactor ) * ( 1.0 - lrAer );
		float lrG = lrHazeB.w, lrMu = dot( normalize( vec3( lrDir.x, 0.05, lrDir.z ) ), lrHazeA.xyz );
		lrFogCol += lrHazeB.rgb * ( 0.0795775 * ( 1.0 - lrG * lrG ) / pow( 1.0 + lrG * lrG - 2.0 * lrG * lrMu, 1.5 ) );
	}
	gl_FragColor.rgb = mix( gl_FragColor.rgb, lrFogCol, fogFactor );
#endif`;
  // ---- cascades: with two shadowed directional lights (the main scene in HD), light 0 is the near cascade and light 1
  // the far one; each fragment takes one by its view depth, blended over lrCsm.y m at the split
  C.lights_pars_begin = 'uniform vec4 lrCsm;\n' + C.lights_pars_begin;
  C.lights_fragment_begin = C.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', `getDirectionalLightInfo( directionalLight, directLight );
		#if defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS == 2 ) && ( UNROLLED_LOOP_INDEX < 2 )
		if ( lrCsm.z > 0.5 ) {
			float lrB = smoothstep( lrCsm.x - lrCsm.y, lrCsm.x, vViewPosition.z );
			float lrW = ( UNROLLED_LOOP_INDEX == 0 ) ? 1.0 - lrB : lrB;
			directLight.color *= lrW;
			directLight.visible = directLight.visible && lrW > 0.0;
		}
		#endif`);
  // ---- PCSS: a shadow whose radius is over 999 (only the HD cascades set that) gets a contact-hardening soft shadow
  const sig = 'float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {';
  let disk = '';
  for (let i = 0; i < 12; i++) { const r = Math.sqrt((i + 0.5) / 12), t = i * 2.39996323; disk += `${i ? ', ' : ''}vec2(${(Math.cos(t) * r).toFixed(5)}, ${(Math.sin(t) * r).toFixed(5)})`; }
  const pcss = `
	const vec2 LR_DISK[ 12 ] = vec2[ 12 ]( ${disk} );
	float lrIGN( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }
	float lrPcss( sampler2D shadowMap, vec2 shadowMapSize, float k, vec4 sc ) {
		float texel = 1.0 / shadowMapSize.x;
		float zr = sc.z;
		float ang = lrIGN( gl_FragCoord.xy ) * 6.2831853;
		mat2 rot = mat2( cos( ang ), sin( ang ), - sin( ang ), cos( ang ) );
		float search = clamp( k * 0.12, 3.0 * texel, 26.0 * texel );
		float bs = 0.0, bn = 0.0;
		for ( int i = 0; i < 12; i += 3 ) {
			float d = unpackRGBAToDepth( textureLod( shadowMap, sc.xy + rot * LR_DISK[ i ] * search, 0.0 ) );
			if ( d < zr ) { bs += d; bn += 1.0; }
		}
		if ( bn < 0.5 ) return 1.0;
		float pen = clamp( ( zr - bs / bn ) * k, 1.25 * texel, search );
		float s = 0.0;
		for ( int i = 0; i < 12; i ++ ) s += step( zr, unpackRGBAToDepth( textureLod( shadowMap, sc.xy + rot * LR_DISK[ i ] * pen, 0.0 ) ) );
		return s / 12.0;
	}
	`;
  C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.replace(sig, pcss + sig)
    .replace('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )\n', '#elif defined( SHADOWMAP_TYPE_PCF_SOFT )\n\t\t\tif ( shadowRadius > 999.0 ) shadow = lrPcss( shadowMap, shadowMapSize, shadowRadius - 1000.0, shadowCoord ); else {\n')
    .replace('\t\t#elif defined( SHADOWMAP_TYPE_VSM )\n\t\t\tshadow = VSMShadow(', '\t\t\t}\n\t\t#elif defined( SHADOWMAP_TYPE_VSM )\n\t\t\tshadow = VSMShadow(');
  // ---- the shared uniforms into every built-in material (and the libraries ShaderMaterials merge from)
  const add = (u) => {
    if (u.fogColor) { u.lrHazeA = { value: HAZE_A }; u.lrHazeB = { value: HAZE_B }; u.lrHazeC = { value: HAZE_C }; }
    if (u.directionalLights) u.lrCsm = { value: CSM };
  };
  for (const k of Object.keys(THREE.ShaderLib)) add(THREE.ShaderLib[k].uniforms);
  add(THREE.UniformsLib.fog); add(THREE.UniformsLib.lights);
}

// ---- the environment cube's sky: the dome's model without the sun disc (the sun light gives that highlight), the
// clouds as an even veil, and a ground lit by the sun and the sky under the horizon
const ENV_FRAG = GLSL_ATMOS + `
  uniform vec3 uSun, uSunE, uNightZen, uNightHor, uGround, uFog, uSunG, uUnderCol; uniform float uTurb, uNightK, uCover, uDark, uUnder, uFlash;
  uniform sampler2D uHdrA, uHdrB; uniform vec2 uHdrW, uHdrRot; uniform float uHdrMix;
  // a photographed sky's detail on the model's sky: its light relative to its own blurred light (LOD 5: about 11 degrees),
  // times the model's light, its colour pulled most of the way to the model's (the hour sets the colour, not the photo)
  vec3 lrHdr(sampler2D t, vec3 d, float rot, vec3 phys) {
    vec2 uv = vec2(atan(d.z, d.x) * 0.15915494 + rot, acos(clamp(d.y, -1.0, 1.0)) * 0.31830989);
    vec3 hi = textureLod(t, uv, 0.0).rgb, lo = textureLod(t, uv, 5.0).rgb;
    float rl = dot(lo, vec3(0.2126, 0.7152, 0.0722)) + 1e-5, pl = dot(phys, vec3(0.2126, 0.7152, 0.0722)) + 1e-5;
    vec3 tint = mix(vec3(1.0), (phys / pl) / max(lo / rl, vec3(0.05)), 0.6);
    return hi / rl * pl * tint;
  }
  varying vec3 vDir;
  void main(){
    vec3 d = normalize(vDir);
    vec3 col;
    if (uUnder > 0.5) {
      col = uUnderCol * (0.55 + 0.45 * smoothstep(-0.6, 0.8, d.y));
    } else {
      float up = max(d.y, 0.0);
      vec3 da = normalize(vec3(d.x, max(d.y, 0.003), d.z));
      vec3 sky = lrSky(da, uSun, uSunE, uTurb, ${SKY_GAIN.toFixed(2)}) + mix(uNightHor, uNightZen, sqrt(up)) * uNightK;
      if (uHdrMix > 0.0) {
        vec3 h = lrHdr(uHdrA, da, uHdrRot.x, sky) * uHdrW.x;
        if (uHdrW.y > 0.0) h += lrHdr(uHdrB, da, uHdrRot.y, sky) * uHdrW.y;
        sky = mix(sky, h, uHdrMix * smoothstep(0.0, 0.08, d.y));
      }
      vec3 skyUp = lrSky(vec3(0.0, 1.0, 0.0), uSun, uSunE, uTurb, ${SKY_GAIN.toFixed(2)}) + uNightZen * uNightK;
      vec3 cloud = (skyUp * 1.6 + uSunG * 0.07) * (1.0 - uDark * 0.7);
      sky = mix(sky, cloud, clamp(uCover * 0.75 - 0.15, 0.0, 1.0) * smoothstep(0.0, 0.3, d.y));
      float l = dot(sky, vec3(0.2126, 0.7152, 0.0722));
      sky = mix(sky, vec3(l) * vec3(0.92, 0.96, 1.04) * 0.75, uDark * 0.6);
      sky = mix(uFog, sky, smoothstep(-0.02, 0.07, d.y));
      col = d.y >= 0.0 ? sky : mix(uFog, uGround, smoothstep(0.0, -0.18, d.y));
      col += vec3(0.6, 0.66, 0.8) * uFlash * 0.4;
    }
    gl_FragColor = vec4(col, 1.0);
  }`;

export function createGfxLight(THREE, { renderer, scene, camera, sun, hemi, pool, quality }) {
  installHdShaders(THREE);
  const q = new URLSearchParams(location.search);
  const TM = { agx: THREE.AgXToneMapping, neutral: THREE.NeutralToneMapping, aces: THREE.ACESFilmicToneMapping };
  renderer.toneMapping = TM[q.get('tm')] || THREE.ACESFilmicToneMapping;
  const dev = { mode: null, env: 0, envMs: 0, exposure: 1, csm: null, lamps: 0, shadowLamps: 0, ms: 0, hdri: null };
  const L = { dev };

  // ---- the environment cube and its PMREM (one render target kept for the session: same texture, no recompiles)
  const eU = {
    uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunE: { value: new THREE.Vector3(HD_SUN_E, HD_SUN_E, HD_SUN_E) }, uNightZen: { value: new THREE.Color() },
    uNightHor: { value: new THREE.Color() }, uGround: { value: new THREE.Color() }, uFog: { value: new THREE.Color() }, uSunG: { value: new THREE.Color() },
    uUnderCol: { value: new THREE.Color(0.05, 0.04, 0.035) }, uTurb: { value: 1.6 }, uNightK: { value: 0 }, uCover: { value: 0.4 }, uDark: { value: 0 },
    uUnder: { value: 0 }, uFlash: { value: 0 },
    uHdrA: { value: null }, uHdrB: { value: null }, uHdrW: { value: new THREE.Vector2(0, 0) }, uHdrRot: { value: new THREE.Vector2(0, 0) }, uHdrMix: { value: 0 },
  };
  // the photographed skies (CC0, Poly Haven): fetched once, blended in as they arrive; none there, none used
  const blank = new THREE.DataTexture(new Uint16Array([0, 0, 0, 0x3c00]), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType); blank.needsUpdate = true;
  eU.uHdrA.value = blank; eU.uHdrB.value = blank;
  let hdriN = 0;
  const hdri = q.get('hdri') === '0' ? null : loadHdris(THREE, { onLoad: () => { hdriN++; envKey = ''; } });
  L.hdri = hdri;
  const envScene = new THREE.Scene();
  const envMat = new THREE.ShaderMaterial({ uniforms: eU, side: THREE.BackSide, depthWrite: false, depthTest: false,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: ENV_FRAG });
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), envMat));
  const cubeRT = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType, generateMipmaps: false });
  const cubeCam = new THREE.CubeCamera(0.1, 50, cubeRT);
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envRT = null, envKey = '', envAge = 1e9;
  function drawEnv() {
    const t = performance.now();
    cubeCam.update(renderer, envScene);
    envRT = pmrem.fromCubemap(cubeRT.texture, envRT);
    dev.env++; dev.envMs = +(performance.now() - t).toFixed(2);
  }
  drawEnv();
  scene.environment = envRT.texture;
  scene.environmentIntensity = ENV_K;

  // ---- the far cascade: a second sun with its own shadow map (only where today's sun casts shadows)
  const csmOn = !!quality.shadows;
  let far = null;
  if (csmOn) {
    far = new THREE.DirectionalLight(0xffffff, 0);
    far.castShadow = true; far.shadow.mapSize.set(CASCADE_MAP, CASCADE_MAP);
    far.name = 'gfx:sunFar';
    scene.add(far); scene.add(far.target);
    sun.shadow.mapSize.set(CASCADE_MAP, CASCADE_MAP);
  }
  // ---- the HD lamp pool: more lights, two of them with cube shadows (index order does not matter: lamps() fills them)
  const shadowLamps = [];
  if (pool) {
    const extra = Math.max(0, HD_POOL - pool.length);
    for (let i = 0; i < extra; i++) { const l = new THREE.PointLight('#ffb35c', 0, 12, 2); scene.add(l); pool.push(l); }
    // the shadow casters are lights of the pool (lamps() gives them the fixed lamps; today's pool has none that cast)
    if (quality.shadows) for (let i = pool.length - 1; i >= 0 && shadowLamps.length < HD_SHADOW_LAMPS; i--) {
      const l = pool[i]; if (l.castShadow) continue;
      l.castShadow = true; l.shadow.mapSize.set(256, 256); l.shadow.bias = -0.004; l.shadow.normalBias = 0.02; l.shadow.radius = 2;
      l.shadow.camera.near = 0.15; l.shadow.autoUpdate = false; shadowLamps.push(l);
    }
    for (const l of pool) l.decay = 2;
  }

  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), fwd = new THREE.Vector3(), ctr = new THREE.Vector3(), dirV = new THREE.Vector3();
  const basis = new THREE.Matrix4(), right = new THREE.Vector3(), upV = new THREE.Vector3(), zV = new THREE.Vector3();
  const tmpC = new THREE.Color(), baseCol = new THREE.Color();
  const addC = (c, o, k) => { c.r += o.r * k; c.g += o.g * k; c.b += o.b * k; return c; };
  let exposure = 1, lastUnder = null, farN = 0, wasFar = false, farOn = false;

  /** One cascade: the bounding sphere of the view frustum between n and f (m along the view), its centre snapped to
   *  the shadow map's texels in the light's own frame, the light put r + back m up the light direction from it. */
  function fitCascade(light, n, f, back) {
    const tanY = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), tanX = tanY * camera.aspect, k2 = tanX * tanX + tanY * tanY;
    let c = ((f + n) * (1 + k2)) / 2; if (c > f) c = f;
    let r = Math.sqrt(f * f * k2 + (f - c) * (f - c));
    r = Math.ceil(r * 2) / 2;                                    // half-metre steps: the size holds while the zoom eases
    camera.getWorldDirection(fwd);
    ctr.copy(camera.position).addScaledVector(fwd, c);
    return place(light, r, back);
  }

  /** The game's own top-down view: one cascade over the ground the camera sees (its four corner rays met with the
   *  ground at the focus height), not the whole frustum, whose far corners lie under the ground. Casters standing in it
   *  or up the light from it are in the box; the radius moves in 1 m steps (a fixed size while the zoom eases). */
  const ndc = [[-1, -1], [1, -1], [1, 1], [-1, 1]], gp = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  function fitGround(light, groundY, back) {
    camera.updateMatrixWorld();
    ctr.set(0, 0, 0);
    for (let i = 0; i < 4; i++) {
      v1.set(ndc[i][0], ndc[i][1], 0.5).unproject(camera).sub(camera.position).normalize();
      const t = v1.y < -1e-3 ? (groundY - camera.position.y) / v1.y : camera.far;
      gp[i].copy(camera.position).addScaledVector(v1, Math.min(Math.max(t, 0), camera.far));
      ctr.add(gp[i]);
    }
    ctr.multiplyScalar(0.25);
    let r = 0; for (const p of gp) r = Math.max(r, p.distanceTo(ctr));
    r = Math.min(GROUND_R_MAX, Math.ceil(r + 3));                 // 3 m for what stands at the edges
    return place(light, r, back);
  }

  function place(light, r, back) {
    basis.lookAt(dirV, zV.set(0, 0, 0), v1.set(0, 1, 0));        // the shadow camera's own axes (as three builds them)
    right.setFromMatrixColumn(basis, 0); upV.setFromMatrixColumn(basis, 1);
    const texel = (2 * r) / light.shadow.mapSize.x;
    const cx = ctr.dot(right), cy = ctr.dot(upV);
    ctr.addScaledVector(right, Math.round(cx / texel) * texel - cx).addScaledVector(upV, Math.round(cy / texel) * texel - cy);
    light.target.position.copy(ctr);
    light.position.copy(ctr).addScaledVector(dirV, r + back);
    const cam = light.shadow.camera;
    cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r; cam.near = 0.5; cam.far = 2 * r + back;
    cam.updateProjectionMatrix();
    const range = cam.far - cam.near;
    light.shadow.bias = -0.03 / range;                           // about 3 cm whatever the depth range
    light.shadow.normalBias = 0.6 * texel + 0.01;
    light.shadow.radius = 1000 + (SUN_SOFT * range) / (2 * r);   // PCSS: penumbra (shadow uv) per unit of depth
    return r;
  }

  L.frame = ({ kit, under, now = 0, rdt = 0, areaSun = 0, view = {} }) => {
    const t0 = performance.now();
    const hs = kit && kit.hdSky;
    // ---- the environment's sky for this frame, and the key that says when to redraw it
    let mode;
    if (under) mode = 'under';
    else if (hs) mode = 'sky';
    else mode = 'plain';
    dev.mode = mode;
    if (mode === 'sky') {
      const s = hs.sun;
      eU.uUnder.value = 0;
      eU.uSun.value.set(s[0], s[1], s[2]); eU.uSunE.value.setScalar(hs.E); eU.uTurb.value = hs.turb; eU.uNightK.value = hs.twK;
      eU.uNightZen.value.copy(hs.nightZen);
      // the rig's horizon in the blue hour is a sunset glow on one side, not a ring: in the light's sky (walls see the
      // horizon) only 35% of it until the true night comes in (town f 0.74 rose over 0.73 at the full ring)
      const nf = hs.twK > 1e-4 ? hs.nightK / hs.twK : 1;
      eU.uNightHor.value.copy(hs.nightHor).multiplyScalar(nf + (1 - nf) * TW_HOR); eU.uFog.value.copy(hs.fog); eU.uSunG.value.copy(hs.sunG);
      eU.uCover.value = hs.cover; eU.uDark.value = hs.dark; eU.uFlash.value = hs.flash;
      // which photographed skies (two at most), turned so a day sky's sun stands at the game's sun
      const pk = hdri ? hdri.pick({ sunY: s[1], nightK: hs.nightK, cover: hs.cover }) : [];
      eU.uHdrMix.value = pk.length ? HDRI_MIX : 0;
      eU.uHdrW.value.set(0, 0);
      const phiG = Math.atan2(s[2], s[0]) / (2 * Math.PI);
      for (let i = 0; i < pk.length; i++) {
        const S = hdri.slots[pk[i].slot], rot = pk[i].slot === 'night' ? 0 : S.sunU - phiG;
        if (i === 0) { eU.uHdrA.value = S.tex; eU.uHdrW.value.x = pk[i].w; eU.uHdrRot.value.x = rot; } else { eU.uHdrB.value = S.tex; eU.uHdrW.value.y = pk[i].w; eU.uHdrRot.value.y = rot; }
      }
      dev.hdri = pk.length ? pk.map((e) => `${e.slot}:${e.w.toFixed(2)}`).join(' ') : (hdri ? `none (${hdriN} loaded)` : 'off');
      // the ground under the horizon: a mid albedo lit by the sun (by its height) and the sky
      const sy = Math.max(0, s[1]);
      addC(addC(eU.uGround.value.copy(hs.sunG).multiplyScalar(0.16 * sy / Math.PI), hs.skyUp, 0.16 * 1.6), hs.nightHor, 0.1 * hs.twK);
    } else if (mode === 'under') {
      eU.uUnder.value = 1;
    }
    const key = mode === 'sky' ? [mode, Math.round(hs.sun[0] * 300), Math.round(hs.sun[1] * 300), Math.round(hs.cover * 40), Math.round(hs.dark * 40), Math.round(hs.twK * 60), Math.round(hs.nightK * 20), Math.round(hs.turb * 20), hs.flash > 0.05 ? Math.round(hs.flash * 10) : 0, hdriN, Math.round(eU.uHdrW.value.x * 20)].join(',') : mode;
    envAge++;
    if (mode !== 'plain' && key !== envKey && (envAge > 20 || mode !== lastUnder || (hs && hs.flash > 0.05))) { drawEnv(); envKey = key; envAge = 0; }
    lastUnder = mode;

    if (mode === 'sky') {
      // ---- the sun (or the moon) as the key light
      const s = hs.sun;
      baseCol.copy(sun.color);
      const baseI = sun.intensity;
      v2.subVectors(sun.position, sun.target.position).normalize();                       // today's (or the area's) sun
      const kl = hdKeyLight(hs), { sunI, moonI, hemiK } = kl, m = moonDir();
      dirV.set(s[0], 0, s[2]).normalize().multiplyScalar(Math.sqrt(1 - LIGHT_MIN_Y * LIGHT_MIN_Y)); if (s[1] > LIGHT_MIN_Y) dirV.set(s[0], s[1], s[2]); else dirV.y = LIGHT_MIN_Y;   // the light never lower than LIGHT_MIN_Y (playable shadows; the camera looks down)
      if (globalThis.__lrPhoto && globalThis.__lrPhoto.key) globalThis.__lrPhoto.key(dirV, s);   // photoreal (?gfx=hd&photo=1): the photographed sun's height
      hdKeyColor(THREE, sun.color, hs, kl);   // the sun's colour, handed to the afterglow and the moon (gfxlook2: one helper, tested)
      sun.intensity = sunI;
      if (moonI > 0) {
        // one key light handed from the sun to the moon by their strengths (the direction turns as the sun fades)
        const w = moonI / (moonI + sunI);
        dirV.lerp(v1.set(m[0], m[1], m[2]).normalize(), w).normalize();
        sun.intensity = sunI + moonI;
      }
      if (areaSun > 0) {                                                                    // the mill yard's held evening sun
        dirV.lerp(v2, areaSun).normalize();
        sun.color.lerp(baseCol, areaSun * 0.7);
        sun.intensity += (baseI * 1.25 - sun.intensity) * areaSun;
      }
      if (hs.flash > 0) { sun.intensity += hs.flash * 2.5; sun.color.lerp(tmpC.set('#d8e4ff'), Math.min(0.6, hs.flash)); }
      hemi.intensity *= hemiK;   // the night sky gives little: keep more fill
      scene.environmentIntensity = ENV_K * (1 - 0.25 * hs.dark);
      // ---- the haze
      HAZE_A[0] = s[0]; HAZE_A[1] = s[1]; HAZE_A[2] = s[2]; HAZE_A[3] = 1;
      HAZE_B[0] = hs.mie.r; HAZE_B[1] = hs.mie.g; HAZE_B[2] = hs.mie.b; HAZE_B[3] = 0.6;   // a broader, lower glow than the clear sky's (the dome's band uses the same g)
      HAZE_C.set(hdHaze(hs.mist, hs.rain));
    } else {
      HAZE_A[3] = 0;
      v2.subVectors(sun.position, sun.target.position).normalize();
      dirV.copy(v2);
      if (mode === 'under') {
        // underground the cube is a dim warm room; today's small env strength, a touch more so stone and metal catch it
        eU.uUnderCol.value.setRGB(0.05, 0.04, 0.032);
        scene.environmentIntensity = Math.max(scene.environmentIntensity, 0.04) * 3.0;   // applySky set this frame's zone value
      }
    }

    // ---- the cascades
    CSM[2] = 0;
    if (far) {
      far.shadow.intensity = sun.shadow.intensity;
      const outdoor = mode !== 'under' && sun.intensity > 0.001;
      if (outdoor) {
        const dist = Math.max(camera.near + 1, camera.position.distanceTo(sun.target.position));   // about the focus
        farOn = camera.far > FAR_CSM_MIN;
        if (farOn) {
          const split = Math.min(camera.far * 0.7, Math.max(14, dist + 7));
          const r0 = fitCascade(sun, camera.near, split, 40);
          const r1 = fitCascade(far, Math.max(camera.near, split - 4), Math.min(camera.far, 170), 60);
          far.color.copy(sun.color); far.intensity = sun.intensity;
          CSM[0] = split; CSM[1] = 4; CSM[2] = 1;
          dev.csm = { split: +split.toFixed(1), r0, r1, far: +camera.far.toFixed(0), d: +dist.toFixed(1) };
        } else {
          // one cascade over the whole view; the far light stays (no recompile) but weighs nothing, so its pixels skip it
          const r0 = fitGround(sun, sun.target.position.y, 40);
          far.intensity = 0; CSM[0] = 1e5; CSM[1] = 4; CSM[2] = 1;
          dev.csm = { split: 0, r0, r1: 0, far: +camera.far.toFixed(0), d: +dist.toFixed(1) };
        }
      } else { far.intensity = 0; farOn = false; dev.csm = null; }
      // underground the world stops its shadow updates; the cascades too (no sun there). The far cascade redraws every
      // other frame (its texels are 4 to 8 cm and its shadow matrix moves with its map, so a skipped frame never slides)
      sun.shadow.autoUpdate = outdoor; far.shadow.autoUpdate = false;
      if (outdoor && farOn && (++farN % 2 === 0 || !wasFar)) far.shadow.needsUpdate = true;
      wasFar = outdoor && farOn;
    } else if (mode === 'sky') {
      sun.position.copy(sun.target.position).addScaledVector(dirV, 30);
    }

    // ---- exposure: a camera that adapts to the light on the scene (a low sun or an overcast sky is several times dimmer
    // than noon, as in life; the eye and the camera open up), most of the way by day, only a little by night (the night
    // stays dark) and underground. E is the light falling on an average surface: the sun on ground and walls plus the sky.
    let want;
    if (mode === 'sky') {
      const E = hdSceneE(sun.intensity, dirV.y, hs.skyUp, hemi.intensity);
      want = hdExposureWant(E, hs.nightK);
      dev.E = +E.toFixed(3);
    } else want = mode === 'under' ? EXP_UNDER : 1;
    exposure += (want - exposure) * (1 - Math.exp(-(rdt || 0.016) * 1.5));
    renderer.toneMappingExposure = exposure;
    dev.exposure = +exposure.toFixed(3);
    dev.ms = +(performance.now() - t0).toFixed(2);
    return dev;
  };

  // ---- lamps: inverse square, more reach, and the shadow casters
  const lampKey = (p) => `${Math.round(p.x * 4)},${Math.round(p.y * 4)},${Math.round(p.z * 4)}`;
  const lampSet = new Set(); let lampSrc = null;
  const slots = [];
  let frameN = 0;
  L.lamps = ({ playerPos = null, lamps = null } = {}) => {
    if (!pool) return;
    const shadowsOn = sun.shadow.intensity > 0;                      // the Quality steps that drop shadows drop these too
    for (const l of shadowLamps) l.shadow.intensity = shadowsOn ? 1 : 0;
    frameN++;
    if (lamps !== lampSrc) { lampSrc = lamps; lampSet.clear(); if (lamps) for (const l of lamps) lampSet.add(lampKey(l.pos)); }
    // what assignLights gave each light this frame
    slots.length = 0;
    for (const l of pool) if (l.intensity > 0) slots.push({ p: l.position.clone(), c: l.color.clone(), i: l.intensity, d: l.distance, fixed: lampSet.has(lampKey(l.position)) && !(playerPos && Math.abs(l.position.x - playerPos.x) < 0.3 && Math.abs(l.position.z - playerPos.z) < 0.3) });
    for (const l of pool) l.intensity = 0;
    // the shadow lights take the strongest fixed lamps (assignLights sorted them by score), the rest the others
    const free = pool.filter((l) => !l.castShadow);
    let si = 0, fi = 0, shadowN = 0;
    for (const s of slots) {
      let l = null;
      if (s.fixed && si < shadowLamps.length) { l = shadowLamps[si++]; shadowN++; } else if (fi < free.length) l = free[fi++]; else if (si < shadowLamps.length) l = shadowLamps[si++];
      if (!l) break;
      // moved: against where this light's shadow was last drawn from (assignLights rewrites every pool light's position each
      // frame before this runs, so the light's own position says nothing); 0.3 m, so a flame's flicker is not a new lamp
      const last = l.userData.lrShadowAt;
      const moved = l.castShadow && (!last || last.distanceToSquared(s.p) > 0.09);
      l.position.copy(s.p); l.color.copy(s.c);
      l.intensity = s.i * LAMP_K; l.distance = s.d * 1.35;
      if (l.castShadow) {
        l.shadow.camera.far = l.distance;
        // a moved shadow light redraws now; a still one every LAMP_REDRAW frames (the people walking past it): its six
        // faces in one frame showed as a dropped frame at 60 fps (RTX profile, town at dusk), so seldom
        if (shadowsOn && (moved || frameN % LAMP_REDRAW === 0)) {
          (l.userData.lrShadowAt || (l.userData.lrShadowAt = new THREE.Vector3())).copy(s.p); l.shadow.needsUpdate = true; if (!renderer.shadowMap.autoUpdate) renderer.shadowMap.needsUpdate = true; }
      }
    }
    dev.lamps = slots.length; dev.shadowLamps = shadowN;
  };
  return L;
}
