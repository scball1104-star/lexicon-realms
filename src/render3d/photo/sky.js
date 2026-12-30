// The photo slice's light (lane photoreal, 2026-12-30): a photographed sky as the visible sky and the image-based
// light, with its own sun given back as the sun light. Only through photo/photo.js (?gfx=hd&photo=1).
//
// The pack's skies (assets3d/photo/_build/build_photo_pack.py) are Poly Haven 4k skies with the sun's core cut out,
// log-coded in 8-bit WebP (L = s * (2^(v k) - 1)), plus the cut sun's light (sunE, normal to the sun) and the sky's light
// on a level surface (skyE), in the photograph's own units. Two skies: noon (sun 48 degrees) and dusk (sun 6 degrees),
// weighted by the game sun's height. Each sky has a gain G (its units to the scene's: noon 1, dusk DUSK_G, a dusk being
// far dimmer than a noon though the two photographs were exposed alike); the sun light is G x sunE, the environment is
// the sky x G, so on a level ground the sun's share and the sky's share are the photograph's.
//
//   const S = createPhotoSky(THREE, { renderer, scene, sun, hemi, pack, q, off })
//   S.key(dirV, s)            gfx_light.js hook: the sun light's direction before the cascades (as low as the sky's sun)
//   S.frame({ kit, on, camera }) -> dev     after the HD light each frame: dome, environment, sun, fog, exposure
//   S.ready()

const DUSK_G = 0.3;        // dusk sky's gain against noon's (a sun at 6 degrees lights a level field about a tenth of
                           // noon; the eye and camera open up, EXP_MAX below, so the frame is about 0.7 of noon's)
const DUSK_SUN = 4;        // the dusk photograph's sun sits behind a cloud bank (sunE 0.45 against noon's 4.4); the slice's
                           // dusk is the moment it breaks under it: its sun light x4, the sky left as photographed
const E_REF = 4.2;         // gfx_light.js E_REF: the level light that wants exposure 1
const EXP_MIN = 0.5, EXP_MAX = 2.6;
const SUN_R = 0.3 * Math.PI / 180;        // the drawn sun disc's angular radius (a touch over the real 0.27)
const SUN_MAX = 24000;                    // most radiance a sun pixel gets (half floats end at 65504)
const MIN_KEY_Y = Math.sin(5 * Math.PI / 180);   // the lowest the photo sun light goes (the dusk sky's sun is at 5.8)
const ENV_SIZE = 128;

const VERT = 'varying vec3 vDir; void main(){ vDir = (modelMatrix * vec4(position, 0.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const FRAG = `
  uniform sampler2D tA, tB; uniform vec4 pA, pB;   // s, k, rows share (stored rows / full rows), azimuth turn
  uniform vec3 gW;                                  // weight x gain of A, of B, and 1 to draw the sun
  uniform vec3 uSunDir, uSunL, uGround; uniform float uSunCos;
  varying vec3 vDir;
  vec3 skyAt(sampler2D t, vec4 p, vec3 d) {
    float u = fract(atan(d.z, d.x) * 0.15915494 + 0.5 + p.w);
    float v = acos(clamp(d.y, -1.0, 1.0)) * 0.31830989 / p.z;
    vec3 e = texture2D(t, vec2(u, 1.0 - min(v, 0.999))).rgb;
    return p.x * (exp2(e * p.y) - 1.0);
  }
  void main(){
    vec3 d = normalize(vDir);
    vec3 col = vec3(0.0);
    if (gW.x > 0.0) col += skyAt(tA, pA, d) * gW.x;
    if (gW.y > 0.0) col += skyAt(tB, pB, d) * gW.y;
    col = mix(col, uGround, smoothstep(-0.02, -0.09, d.y));
    if (gW.z > 0.5) {
      float c = dot(d, uSunDir);
      if (c > uSunCos) { float r = sqrt(max(0.0, 1.0 - (1.0 - c) / (1.0 - uSunCos))); col += uSunL * (0.4 + 0.6 * r); }
    }
    gl_FragColor = vec4(col, 1.0);
  }`;

export function createPhotoSky(THREE, { renderer, scene, sun, hemi, pack, q, off }) {
  const sunGain = q.has('psun') ? +q.get('psun') : 1;      // dev: the sun's share x (A/B)
  const expK = q.has('pexp') ? +q.get('pexp') : 1;         // dev: exposure x
  const dev = { on: false, w: null, E: 0, exposure: 0, sunI: 0, env: 0 };
  let tex = null, man = null;
  const U = {
    tA: { value: null }, tB: { value: null }, pA: { value: new THREE.Vector4() }, pB: { value: new THREE.Vector4() },
    gW: { value: new THREE.Vector3() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunL: { value: new THREE.Vector3() },
    uGround: { value: new THREE.Vector3() }, uSunCos: { value: Math.cos(SUN_R) },
  };
  const mkMat = (sunOn) => new THREE.ShaderMaterial({ uniforms: sunOn ? U : { ...U, gW: { value: new THREE.Vector3() } }, vertexShader: VERT, fragmentShader: FRAG,
    side: THREE.BackSide, depthWrite: false, toneMapped: false, fog: false });
  const domeMat = mkMat(true);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(380, 96, 48), domeMat);
  dome.name = 'photo:sky'; dome.frustumCulled = false; dome.renderOrder = -10; dome.visible = false;
  scene.add(dome);
  // the environment: the same sky without the sun disc (the sun is the sun light), in a cube, prefiltered
  const envMat = mkMat(false);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 64, 32), envMat));
  const cubeRT = new THREE.WebGLCubeRenderTarget(ENV_SIZE, { type: THREE.HalfFloatType, generateMipmaps: false });
  const cubeCam = new THREE.CubeCamera(0.1, 50, cubeRT);
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envRT = null, envKey = '', hdEnv = null, wasOn = false;
  const far = () => scene.getObjectByName('gfx:sunFar');

  pack.manP.then(() => {
    man = pack.man && pack.man.sky;
    if (!man) return;
    tex = {};
    for (const k of ['noon', 'dusk']) {
      const t = pack.tex(`sky/${man[k].file}`, { repeat: false });
      t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
      tex[k] = t;
    }
  });

  const v = new THREE.Vector3(), lum = (a) => 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
  const S = { dev };
  S.ready = () => !!tex;
  S.key = (dirV, s) => {
    if (!S.live || s[1] <= 0) return;
    v.set(s[0], 0, s[2]).normalize();
    const y = Math.max(s[1], MIN_KEY_Y), hz = Math.sqrt(1 - y * y);
    dirV.set(v.x * hz, y, v.z * hz);
  };
  S.live = false;
  S.frame = ({ kit, on, camera }) => {
    const hs = kit && kit.hdSky;
    const live = !!(on && tex && hs && hs.sun[1] > -0.01 && !off.has('nosky'));
    S.live = live;
    if (!live) {
      dome.visible = false;
      if (wasOn && hdEnv) { scene.environment = hdEnv; }
      wasOn = false; dev.on = false;
      return dev;
    }
    if (!wasOn) hdEnv = scene.environment;
    wasOn = true; dev.on = true;
    const s = hs.sun;
    const y = s[1];
    const wN = Math.min(1, Math.max(0, (y - 0.2) / 0.35)), sm = wN * wN * (3 - 2 * wN);
    const W = { noon: sm, dusk: 1 - sm }, G = { noon: 1, dusk: DUSK_G }, SG = { noon: 1, dusk: DUSK_SUN };
    const phiG = Math.atan2(s[2], s[0]) / (2 * Math.PI) + 0.5;
    const set = (slot, P, T) => { const m = man[slot]; P.set(m.s, m.k, m.h / m.hFull, m.sunU - phiG); T.value = tex[slot]; };
    set('noon', U.pA.value, U.tA); set('dusk', U.pB.value, U.tB);
    U.gW.value.set(W.noon * G.noon, W.dusk * G.dusk, 1);
    envMat.uniforms.gW.value.set(W.noon * G.noon, W.dusk * G.dusk, 0);
    // the sun light: the photographs' own suns, weighted
    const sE = [0, 0, 0], kE = [0, 0, 0];
    for (const k of ['noon', 'dusk']) for (let i = 0; i < 3; i++) { sE[i] += W[k] * G[k] * SG[k] * man[k].sunE[i] * sunGain; kE[i] += W[k] * G[k] * man[k].skyE[i]; }
    const sI = Math.max(sE[0], sE[1], sE[2], 1e-5);
    sun.color.setRGB(sE[0] / sI, sE[1] / sI, sE[2] / sI);
    sun.intensity = sI;
    const fl = far(); if (fl && fl.intensity > 0) { fl.color.copy(sun.color); fl.intensity = sI; }
    hemi.intensity = 0;
    v.subVectors(sun.position, sun.target.position).normalize();
    const keyY = Math.max(v.y, 0);
    U.uSunDir.value.set(s[0], Math.max(s[1], MIN_KEY_Y), s[2]).normalize();
    const om = 2 * Math.PI * (1 - Math.cos(SUN_R));
    U.uSunL.value.set(Math.min(SUN_MAX, sE[0] / om), Math.min(SUN_MAX, sE[1] / om), Math.min(SUN_MAX, sE[2] / om));
    // the ground under the horizon (the env's lower half): a mid albedo lit by the sun and the sky
    const Eh = lum(sE) * keyY + lum(kE);
    const alb = [0.16, 0.15, 0.12];
    U.uGround.value.set(alb[0] * (sE[0] * keyY + kE[0]) / Math.PI, alb[1] * (sE[1] * keyY + kE[1]) / Math.PI, alb[2] * (sE[2] * keyY + kE[2]) / Math.PI);
    // fog and haze toward the photographed horizon
    if (scene.fog) {
      const h = [0, 0, 0];
      for (const k of ['noon', 'dusk']) for (let i = 0; i < 3; i++) h[i] += W[k] * G[k] * man[k].horizon[i];
      scene.fog.color.setRGB(h[0], h[1], h[2]);
    }
    // the environment: redrawn when the sky's weights or the sun's bearing move
    const key = `${Math.round(sm * 50)},${Math.round(phiG * 360)},${tex.noon.image ? 1 : 0}${tex.dusk.image ? 1 : 0}`;
    if (key !== envKey && tex.noon.image && tex.dusk.image) {
      cubeCam.update(renderer, envScene);
      envRT = pmrem.fromCubemap(cubeRT.texture, envRT);
      envKey = key; dev.env++;
    }
    if (envRT) { scene.environment = envRT.texture; scene.environmentIntensity = 1; }
    dome.visible = true;
    dome.position.copy(camera.position);
    if (kit.objects && kit.objects[0]) kit.objects[0].visible = false;   // the game's own dome: the photograph replaces it
    // one exposure for this light (no easing): the HD rule on the photographs' level light
    const ex = Math.max(EXP_MIN, Math.min(EXP_MAX, Math.pow(E_REF / Math.max(Eh, 1e-3), 0.8 - 0.15 * (1 - sm)))) * expK;   // a dusk is let stay a little darker than a noon
    renderer.toneMappingExposure = ex;
    dev.w = { noon: +sm.toFixed(3) }; dev.E = +Eh.toFixed(3); dev.exposure = +ex.toFixed(3); dev.sunI = +sI.toFixed(3); dev.keyY = +keyY.toFixed(3);
    return dev;
  };
  return S;
}
