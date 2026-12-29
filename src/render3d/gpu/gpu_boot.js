// The WebGPU path's start (gfxwebgpu lane, 2026-12-26). Loaded only on ?gfx=hd&gpu=webgpu, where index.html maps the
// game's three.js to r188 (src/vendor/three_r188/three_gpu.js); renderer3d.js imports this file only when
// THREE.WebGPURenderer exists, so the flag-off and plain ?gfx=hd paths never fetch it.
//
//   const GPU = await bootGpu(THREE)     before createRenderer3D: an initialised WebGPURenderer, or a reload into
//                                         today's WebGL path (lr_gpu_fail on this tab) when the browser has no adapter
//   GPU.renderer, GPU.canvas             what renderer3d.js uses in place of its WebGLRenderer and canvas
//   GPU.post(scene, camera, w, h, o)     the post chain in TSL (gpu_post.js), shaped like the EffectComposer it replaces
//   GPU.dev                              backend, adapter, the materials it ported and the ones it could not (drivers)
//
// The renderer keeps the WebGLRenderer surface renderer3d.js reads (getContext, capabilities, shadowMap.autoUpdate,
// info), answered in WebGPU's terms, so renderer3d.js needs only the hooks that choose this path. The game's custom
// shaders (onBeforeCompile GLSL patches and ShaderMaterials) do not run under WebGPURenderer; gpu_mats.js puts the
// node-material ports in the renderer's material library, so they are picked up as the scene is drawn.
import { installGpuMaterials, GPU_MATS } from './gpu_mats.js';
import { createGpuPost } from './gpu_post.js';
import { installClustered, gpuExtrasOpts, createGpuExtras, GPU_LIGHTS } from './gpu_extras.js';

const FAIL_KEY = 'lr_gpu_fail';

function failBack(why) {
  console.warn('Lexicon Realms: WebGPU could not start, using the WebGL HD path.', why);
  try { sessionStorage.setItem(FAIL_KEY, String(why).slice(0, 120) || '1'); } catch { /* no storage: the reload maps again, but stays on WebGL2 */ }
  location.reload();
  return new Promise(() => {});   // the page is going: hold the game's start until it does
}

/** A WebGL context's face for the few calls renderer3d.js makes on it: no extensions (so no GPU timer), no readback. */
function fakeGl(gpuName) {
  return {
    RGBA: 0x1908, UNSIGNED_BYTE: 0x1401,
    getExtension: (n) => (n === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 0x9246 } : null),
    getParameter: (p) => (p === 0x9246 ? gpuName : null),
    readPixels() {},
    isContextLost: () => false,
  };
}

/** a WebGPU step that never answers (a stuck GPU process) counts as a failure: the page goes on with WebGL */
const step = (p, what, ms = 8000) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('WebGPU ' + what + ': no answer in ' + ms / 1000 + ' s')), ms))]);

export async function bootGpu(THREE) {
  const q = new URLSearchParams(location.search);
  if (!navigator.gpu) return failBack('no navigator.gpu');
  let renderer, adapterInfo = null;
  try {
    // the adapter and device asked for here (core WebGPU): three's own request asks for a 'compatibility' adapter, which
    // headless Chrome on Windows (ANGLE D3D11) does not give, and then falls back to WebGL2 without saying why
    const adapter = await step(navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }), 'adapter');
    if (!adapter) return failBack('no WebGPU adapter');
    adapterInfo = adapter.info || null;
    const device = await step(adapter.requestDevice({ requiredFeatures: Array.from(adapter.features).filter((f) => typeof f === 'string' && !f.startsWith('chromium')) }), 'device');
    const touch = (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) || q.get('q3d') === 'low';
    renderer = new THREE.WebGPURenderer({ device, antialias: !touch, forceWebGL: false });
    await step(renderer.init(), 'init', 15000);
  } catch (e) { return failBack(e && e.message ? e.message : e); }
  if (!renderer.backend || !renderer.backend.isWebGPUBackend) { try { renderer.dispose(); } catch { /* gone */ } return failBack('no WebGPU adapter (three fell back to WebGL2)'); }

  const backend = renderer.backend;
  let gpuName = 'webgpu';
  try {
    const a = adapterInfo || backend.adapter || (backend.device && backend.device.adapterInfo) || null;
    const info = a && (a.info || a);
    if (info) gpuName = ['webgpu', info.vendor, info.architecture, info.device, info.description].filter(Boolean).join(' ');
  } catch { /* unknown */ }

  // the WebGLRenderer surface renderer3d.js reads
  const gl = fakeGl(gpuName);
  renderer.getContext = () => gl;
  if (!renderer.capabilities) {
    const lim = backend.device && backend.device.limits;
    renderer.capabilities = { isWebGL2: false, getMaxAnisotropy: () => (renderer.getMaxAnisotropy ? renderer.getMaxAnisotropy() : 16), maxTextureSize: lim ? lim.maxTextureDimension2D : 8192 };
  }
  // shadowMap.autoUpdate / needsUpdate (the game holds the sun's shadow frame while the welcome scene waits, and stops it
  // at the shadowless Quality steps): WebGPU keeps those per light, so they are passed on to every shadow-casting light
  const sm = renderer.shadowMap;
  let smAuto = true;
  const lights = new Set();
  Object.defineProperty(sm, 'autoUpdate', { configurable: true, get: () => smAuto, set: (v) => { smAuto = !!v; } });
  Object.defineProperty(sm, 'needsUpdate', { configurable: true, get: () => false, set: (v) => { if (v) for (const l of lights) l.shadow.needsUpdate = true; } });
  renderer.lrShadowLights = lights;
  const sync = (scene) => {
    lights.clear();
    for (const o of scene.children) if (o.isLight && o.castShadow && o.shadow && o.visible) lights.add(o);
    for (const l of lights) {
      if (l.userData.lrGpuAuto === undefined) l.userData.lrGpuAuto = l.shadow.autoUpdate !== false;
      l.shadow.autoUpdate = smAuto && l.userData.lrGpuAuto;
      // gfx_light.js marks its cascades for its GLSL contact-hardening filter with radius 1000 + penumbra; WebGPU's own
      // soft filter takes a plain radius (gpu_light.js gives the HD look's soft shadows), so the mark is read back here
      if (l.shadow.radius > 999) { l.userData.lrPcss = l.shadow.radius - 1000; l.shadow.radius = GPU_MATS.softRadius(l); }
    }
  };
  // every draw of a scene: its lights' shadow flags first (the post chain's scene pass comes through here too)
  // gfx_light.js's far cascade is a second sun at the sun's intensity; its GLSL light chunk gives each pixel one cascade
  // or the other by view depth. WebGPU's own lighting would add both (twice the sun, half-dark shadows), so here it
  // draws dark and casts nothing: the near cascade alone carries the sun (beyond its shadow box, unshadowed sunlight)
  const lightDev = { far: 0, sun: 0, hemi: 0, exposure: 0, env: 0 };
  const render0 = renderer.render.bind(renderer);
  renderer.render = (scene, camera) => {
    if (!scene || !scene.isScene) return render0(scene, camera);
    sync(scene);
    let far = null, fi = 0;
    for (const o of scene.children) {
      if (o.isDirectionalLight && o.name === 'gfx:sunFar') { far = o; if (o.castShadow) o.castShadow = false; fi = o.intensity; o.intensity = 0; }
      else if (o.isDirectionalLight && o.castShadow) lightDev.sun = +o.intensity.toFixed(3);
      else if (o.isHemisphereLight) lightDev.hemi = +o.intensity.toFixed(3);
    }
    lightDev.far = +fi.toFixed(3); lightDev.exposure = +renderer.toneMappingExposure.toFixed(3); lightDev.env = +(scene.environmentIntensity || 0).toFixed(3);
    try { return render0(scene, camera); } finally { if (far) far.intensity = fi; }
  };
  renderer.onDeviceLost = (info) => { failBack('device lost: ' + (info && info.message)); };

  installGpuMaterials(THREE, renderer);
  const xo = gpuExtrasOpts(q);   // slice 4, WebGPU only: clustered lights, sun shafts (?gpux=off for neither)
  let clustered = false;
  try { clustered = installClustered(renderer, xo); } catch (e) { console.warn('gfxwebgpu: clustered lighting', e); xo.lights = false; }

  const dev = { backend: 'webgpu', gpu: gpuName, three: THREE.REVISION, mats: GPU_MATS.dev, extras: { ...xo, clustered }, light: lightDev };
  if (typeof window !== 'undefined' && q.get('dev') === '1') window.__lrGpu = { renderer, dev };
  return {
    renderer,
    canvas: renderer.domElement,
    dev,
    lights: clustered ? GPU_LIGHTS : 0,   // renderer3d.js: the point-light pool on this path (0: today's)
    post: (scene, camera, w, h, opts) => createGpuPost(THREE, renderer, scene, camera, w, h, { ...opts, extras: createGpuExtras(renderer, scene, camera, xo) }),
  };
}
