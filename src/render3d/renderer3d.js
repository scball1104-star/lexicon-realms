// 3D renderer (three.js r170, vendored in src/vendor/three/). Same contract as the 2D renderer (src/render/renderer.js,
// docs/CONTRACTS.md section 9), so src/main.js picks one by the URL flag ?r=3d.
//
//   const r = createRenderer3D(canvas, assets, { zones, abilities, items })   throws when WebGL is not available
//   r.draw(prevSnap, snap, alpha, view)   r.feed(events)   r.drawHud(fn)   r.pick(devX, devY)   r.devToWorld(dx, dy)
//   r.worldToHud(wx, wy)   r.anchorOf(id)   r.layout   r.setPlayer(id)   r.loading   r.dev
//
// How it sits on the page: a WebGL canvas is inserted under the game canvas (#game). The game canvas keeps its 2D
// context and now holds only the floating combat numbers, nameplates and the HUD (drawn by src/ui exactly as with the
// 2D renderer, through the same layout), so input, the HUD and every driver keep working unchanged.
//
// Camera: the approved action-RPG angle (mockups3d_hero still 3): 40 degrees down, following from the south, at three
// zoom distances (view.zoom 1, 1.5, 2: 20, 13.3, 10 m; phones 10% further). In a town (zone kind 'town', or in the one
// world the area under the focus with regions[].kind 'town') it looks down steeper (57 degrees) from 1.3 times as
// far, so the narrow lanes between houses stay in sight; crossing a zone join or the town's edge eases between the two
// over about half a second (real time). It stays north-up, so screen up is world
// north (W walks up the screen as in 2D and on the minimap) and a point h px "above" a 2D anchor maps to the same screen
// spot as a point h px north on the ground: anchorOf() returns that h, measured each frame by projection. Picking,
// devToWorld and worldToHud all go through the live camera, so they follow any angle.
//
// Horizon camera (wave 5b, approved 2026-11-24, an option; view.cam, horizon_cam.js): free orbit and zoom to the shoulder, with
// the fog, far plane and draw distance pushed back at a low pitch. Off (view.cam null) everything above is unchanged.
//
// Cutaway: static scenery between the camera and the hero, and between the camera and the hero's target, fades to
// about 25% (zone3d.js SEE); a low prop (zone3d.js LOW: a well with its roof, a cart, a fence) stays solid and thins
// only where it hides the hero's head, so the spawn by a well shows no checker box (look1). On top of that a building whose roof or upper walls cover the hero, the target or an NPC
// with a quest mark on screen fades its whole roof and upper walls out (smoothly, the same fade), while its lower
// walls stay to show what blocks the way. Since look4 the fade is real alpha, not a dither: the opaque pass leaves the
// thinned fragments out and see_ghost.js lays them back on as smooth panes (?seefade=dither for the old look). Bodies outside the view frustum are hidden and not animated (draw calls, CPU).
// Zones next to the shown one are built in the background in small time slices and their shaders compiled before
// they are needed, so walking into a zone does not stall.
//
// Quality: touch devices (or ?q3d=low, or view.fx 'low' for the post effects) drop shadows, bloom and the grade pass,
// cap point lights at 2 (desktop 6), skip grass and flowers, and render at most 1.5 device px per css px.
// On top of that, Settings Quality (view.quality3d: 'auto' by default, 'high', 'medium', 'low'; autoquality.js) steps
// the work down at run time: render scale 1.0 / 0.85 / 0.7, then the sun's shadows, the ground dressing, the far reach
// and the post effects. Auto measures the frame time and steps to hold 40 fps (mean frame under 25 ms, p95 under 34 ms:
// autoquality.js says why not a 25 ms p95). ?aq=high|medium|low|auto pins the setting over Options (drivers).
// Sky (wave 5, sky_kit.js / sky_rig.js): desktop gets the sky dome, light rig, 3D rain, storms and far hills; phones the
// dome and light rig only; ?q3d=low, ?sky=off or view.fx 'low' keep today's flat sky exactly. Underground has no sky.
// Assets load in the background with a progress line on the HUD layer; a load failure or a lost GL context falls back
// to the 2D renderer with a console warning.
import * as THREE from '../vendor/three/three.module.min.js';
import { EffectComposer } from '../vendor/three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../vendor/three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from '../vendor/three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from '../vendor/three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from '../vendor/three/addons/environments/RoomEnvironment.js';
import { layoutFor } from '../render/camera.js';
import { labelSpot } from '../ui/layout.js';
import { dayFraction, skyAt } from '../render/daycycle.js';
import { createFx } from '../render/fx.js';
import { numCeil } from '../render/feel_numbers.js';   // wave 6 combat feel: numbers stop under the toast line
import { motionScale } from './feel_recipes.js';   // feel2: the camera kick for phones, reduce motion and the Settings switch
import { isTouchDevice } from '../input/touch.js';
import { BitmapFont } from '../core/font.js';
import { createLoader, WINDOW_LIT } from './loader.js';
import { buildZone, BLD_CUT, flushBuildingFade, LAMP_GLASS, SEE, setBuildingFade, tickWater } from './zone3d.js';
import { tickRealm3d, makeVehicle, rideAshore, boarded, bridgeLift, tickMoored } from './realm3d.js';   // wave 3: lava glow, tide water, ride vehicles
// cap 35 the Millrace's wheel turns, cap 40 Keepers' Terrace's root knots follow the root clock: zone3d.js passes these on
// to mill3d.js and terrace3d.js once a zone that needs them has loaded them (lazy3d lane, 2026-11-29)
import { tickMill3d, tickTerrace3d } from './zone3d.js';
import { tickLampfall3d } from './zone3d.js';   // cap 45: Lampfall's lamps, the mine's cages (lampfall3d.js, lazy)
import { tickMargin3d } from './zone3d.js';     // cap 50: the Far Margin's inked and drafted ground (margin3d.js, lazy)
import { tickUnderwater3d } from './zone3d.js';   // Under the Water: bubbles, kelp, floor light (underwater3d.js, lazy)
import { duskTod } from '../data/lampfall.js';   // cap 45: Lampfall's late-dusk light floor (decision 5)
import { createActors } from './actors.js';
import { createCreature } from './creatures.js';
import { createFx3d } from './fx3d.js';
import { createNumbers3d } from './numbers3d.js';   // foedebuffs: the floating numbers, coloured by school (fire, poison, crit)
import { plateDebuffs, plateIconOf, plateLeft, sharedIcons, PLATE_ICON } from '../ui/debuffs.js';   // foedebuffs: party debuffs under a foe's bar
import { createLegend3d } from './legend3d.js';   // the skill legendaries' skill tells (2026-11-27)
import { createDloot3d } from './dloot3d.js';   // wave 10 dloot: light columns at drops
import { regionInfo } from '../data/maps/compose.js';
import { zoneBase } from '../data/maps/copies.js';
import { CUT } from './dungeon3d.js';
import { makeBird, tickBird } from './bird.js';   // big world: the Lantern Kite
import { createRealms2Fx3 } from './realms2_3d.js';   // wave 3 realms2: lantern cones, fog banks, the sandstorm
import { isPlaceZone, doorMouths } from '../render/dungeon_plan.js';
import { createSkyKit } from './sky_kit.js';     // wave 5 Track A: sky dome, light rig, 3D weather, far hills
import { skyTier, weatherState } from './sky_rig.js';
import { gfxHD } from './gfx_flag.js';
import { HD } from './gfx_hd.js';   // gfxint: the HD tier's modules, fetched only with the flag on (stubs with it off)
const { createGfxLight } = HD.light || {};   // gfxlight: the HD tier's light, sky light, shadows, fog (?gfx=hd)
import { createTownLife } from './townlife3d.js';   // wave 7 world life: townsfolk, critters, showers (townlife_plan.js)
import { showerAt } from './townlife_plan.js';
import { waterTier, waterSky, setSprayScale } from './water_kit.js';   // wave 7 water kit
import { horizonPose, H_PITCH, H_PITCH_LITE } from './horizon_cam.js';   // wave 5b: the optional horizon camera (view.cam)
import { createAutoQuality, LEVELS } from './autoquality.js';   // speed lane: Settings Quality (Auto by default) and its steps
import { createPrepass, horizonLod, SHADOW_TRIM } from './lod_kit.js';   // wave 8: the horizon camera's level of detail (null for today's camera)
import { createTurntable } from './turntable.js';   // wave 6: the creation screen's 3D hero (view.stage)   // wave 5b: the optional horizon camera (view.cam)
import { createTalkCam } from './talk_cam.js';   // wave 6 quest scenes: the talk camera (view.talk)
import { bossFrame } from './boss_cam.js';   // wave 6: the boss intro push-in (view.bossCam, src/ui/boss_card.js)
import { createNearCam, camNear, buildingRects } from './near_cam.js';   // nearcam: the close low camera out of combat (?cam=near, desktop only)
import { tickGround } from './ground_kit.js';   // wave 5 ground kit: the grass wind clock
import { groundY, setGroundY } from './ground_plan.js';
import { createBossMarks } from './boss_marks3d.js';   // wave 10 dbosses: share, notch, letters, tether and the red slot   // the shown zone's visible ground height (gentle hills)
import { titleText } from '../data/titles.js';   // cap 50: the title line on a hero's nameplate
const { gfxTier, createDrs, createGpuTimer, raiseAnisotropy, hdNoteSeen } = HD.tier;   // gfxgpu: the HD tier (null with the HD flag off)
import { gfxHD as gfxHDPost } from './gfx_flag.js';   // gfxpost: the HD post stack (?gfx=hd); its own alias, so other gfx lanes' gfxHD import merges beside it
import { physOn, PHYS_GATE } from './phys_flag.js';   // phys lane: render-only physics (?phys=1, desktop; src/render3d/phys/)
// gfxwebgpu (2026-12-26): ?gfx=hd&gpu=webgpu draws with WebGPU (src/render3d/gpu/). index.html maps three.js to r188 only
// then, so THREE.WebGPURenderer exists only then and gpu_boot.js is fetched only then; the flag off, plain ?gfx=hd and a
// browser without WebGPU (gpu_boot.js reloads into today's path) leave GPU null and nothing below changes
const GPU = THREE.WebGPURenderer ? await import('./gpu/gpu_boot.js').then((m) => m.bootGpu(THREE), (e) => {
  console.warn('gfxwebgpu: could not load the WebGPU path', e);
  try { sessionStorage.setItem('lr_gpu_fail', 'load'); } catch { /* no storage */ }
  location.reload(); return new Promise(() => {});
}) : null;

const PX = 16;
const PITCH = THREE.MathUtils.degToRad(40);
const FOV = 30;
const DIST = 20;              // camera distance at zoom 1 (m); zoom 1.5 -> 13.3, zoom 2 -> 10
const PHONE_DIST = 1.1;       // phones sit a little further out (the screen is short)
const TOWN_PITCH = THREE.MathUtils.degToRad(57);   // towns: steeper and further out (narrow lanes, roofs)
const TOWN_DIST = 1.3;
const CAM_EASE = 5;           // 1/s: the field <-> town camera blend across a zone join
const BLD_EASE = 9;           // 1/s: a building's roof fading out or back in

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, vig: { value: 1.0 }, desat: { value: 0 }, tint: { value: new THREE.Vector3(1, 1, 1) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float vig; uniform float desat; uniform vec3 tint; varying vec2 vUv;
    void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb; float l = dot(c, vec3(0.299,0.587,0.114));
      c = mix(c, c * vec3(0.88,0.9,1.12) + vec3(0.006,0.008,0.02), 1.0 - smoothstep(0.0, 0.42, l));
      c = mix(c, c * vec3(1.07,1.0,0.88), smoothstep(0.42, 1.0, l));
      c = mix(c, vec3(l), desat) * tint;
      c = (c - 0.5) * 1.05 + 0.5;
      vec2 d = vUv - 0.5; c *= 1.0 - dot(d, d) * vig;
      gl_FragColor = vec4(max(c, 0.0), 1.0); }`,
};
const ZONE_MOOD = { moor: { desat: 0.25, tint: [0.92, 0.96, 1.06], fog: 0.75 } };
const NO_MOOD = { desat: 0, tint: [1, 1, 1], fog: 1 };
const MOOD_EASE = 1.2;        // 1/s: the moor's grey mood fades in and out over a couple of seconds as you cross its edge
// Dungeons and caves (zone kind 'dungeon' | 'cave', 2026-11-22). A party's copy is the zone id 'barrow#12': scenes are
// built and kept per place ('barrow'), so the copy reuses the one built while the hero walked up to the door.
const PREBUILD_R = 45;        // m: a place behind a door on the world is built in the background once the hero is this near
// Underground: no sky, near-black fog close round the hero, a faint cool fill, the fires make the light (applySky)
const UNDER = {
  dungeon: { hemi: '#6a7896', ground: '#2a1e14', hemiK: 0.62, fog: '#050406', near: 1, far: 19, grade: [1.04, 0.98, 0.92], desat: 0.08, vig: 1.35 },
  cave: { hemi: '#8a9a96', ground: '#3a2a1a', hemiK: 1.0, fog: '#040506', near: 1, far: 18, grade: [1.0, 1.0, 0.95], desat: 0.12, vig: 1.4 },
};
const WARM_BUDGET = 90;       // ms: a warm-up frame behind the loading card aims at about this (never near the 250 ms gate)
// Big world (piece 1, 2026-11-22): an outdoor zone of its own behind a pass (the Rootbound) is built in the background
// once the hero is this near the pass, from the spot the pass lands on (zone3d.js builds a big zone near that spot first)
const PASS_PREBUILD_R = 60;
// a cavern (zone.cavern: the Rootbound under the Great Willow): no sun or sky, a cool dark fog with a long reach, the
// lamps always lit (applySky)
const CAVERN = { hemi: '#a8b8e0', ground: '#4a3c2c', hemiK: 1.7, env: 0.14, fog: '#121826', near: 6, far: 56, grade: [0.98, 1.0, 1.06], desat: 0.05, vig: 1.0 };

export function webglAvailable() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}

export function createRenderer3D(canvas, assets, opts = {}) {
  if (!webglAvailable()) throw new Error('WebGL is not available');
  const { zones, abilities = null, items = null } = opts;
  const q = new URLSearchParams(location.search);
  const touchDev = isTouchDevice(window, q);
  const low = q.get('q3d') === 'low' || (q.get('q3d') !== 'high' && touchDev);
  const quality = { low, shadows: !low, bloom: !low, maxLights: low ? 2 : 6, grass: !low, maxScale: low ? 1.5 : 2, ground: !low && q.get('ground') !== 'off' };   // ground: the wave 5 ground kit (ground_kit.js)
  // speed lane: run-time steps (autoquality.js). They only ever take away from the build-time quality above
  // (Auto's floor: with MSAA on, dropping the post passes draws into the multisampled canvas, measured slower, so Auto
  // stops one step above Low; a phone has no MSAA and no post passes to drop)
  const aq = createAutoQuality({ setting: ['auto', 'high', 'medium', 'low'].includes(q.get('aq')) ? q.get('aq') : 'auto', floor: low ? LEVELS.length - 1 : LEVELS.length - 2 });
  const aqUrl = q.has('aq');   // ?aq=<setting>: drivers pin the setting over Options
  let aqLast = null, aqShadow = null;
  let shadowTick = null, shadowHeld = false;   // perf60: the welcome screen's held shadow frame (draw)
  // gfxgpu lane (2026-12-24): the HD tier (gfx_tier.js), only with the HD flag on (gfx_flag.js). Off, hd is null and
  // nothing below changes. On: the sun's bigger shadow map, the GPU's maximum anisotropic filtering, and dynamic
  // resolution (drs) under the Quality steps' render scale, holding the 3D draw inside the 60 fps budget
  const hd = gfxTier();
  if (hd) { quality.hd = hd; hdNoteSeen(); }
  if (GPU && GPU.lights && !low) quality.maxLights = GPU.lights;   // gfxwebgpu: clustered lights, a bigger lamp pool
  quality.water = waterTier({ q3d: q.get('q3d'), water: q.get('water'), touchLow: touchDev && q.get('q3d') !== 'high' });   // wave 7 water kit

  // ---- canvases: WebGL under, the game canvas (2D: numbers, nameplates, HUD) over it
  const gl = GPU ? GPU.canvas : document.createElement('canvas');   // gfxwebgpu: WebGPU's canvas
  gl.id = 'game3d';
  gl.style.cssText = 'position:fixed;left:0;top:0;display:block;pointer-events:none;';
  canvas.parentNode.insertBefore(gl, canvas);
  const ctx = canvas.getContext('2d');
  let renderer;
  try {
    renderer = GPU ? GPU.renderer : new THREE.WebGLRenderer({ canvas: gl, antialias: !low, powerPreference: 'high-performance' });
  } catch (e) { gl.remove(); throw e; }
  renderer.setPixelRatio(1);
  let drs = null, gpuT = null, hdInfo = null;   // gfxgpu: dynamic resolution and its GPU timer (HD only)
  if (hd) {
    drs = createDrs(hd.drs);
    if (q.has('drs')) drs.pin(+q.get('drs') || 1);   // ?drs=<0.7..1>: drivers and stills hold the HD render scale
    gpuT = createGpuTimer(renderer.getContext());
    hdInfo = { anisotropy: raiseAnisotropy(THREE, renderer.capabilities.getMaxAnisotropy(), hd.anisotropy), webgl2: !!renderer.capabilities.isWebGL2, timer: !!gpuT, shadowMap: hd.shadow.mapSize };
  }
  renderer.info.autoReset = false;   // one count per frame across the post passes
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = quality.shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  { const g = renderer.getContext(); const ext = g.getExtension('WEBGL_debug_renderer_info'); renderer.userData = { gpu: ext ? g.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown' }; }

  const scene = new THREE.Scene();
  const r2fx = createRealms2Fx3(scene);
  scene.background = new THREE.Color('#141a2e');
  scene.fog = new THREE.Fog('#141a2e', 30, 70);
  {
    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.25;
    pm.dispose();
  }
  // gfxmat (2026-12-24): the HD material layer (materials_hd.js, texture sets from tools/texforge), only with the HD flag
  let matsHD = null;
  if (gfxHD() && !GPU) import('./materials_hd.js').then((m) => { matsHD = m.createMaterialsHD({ renderer, scene, base: 'assets3d/tex_hd/' }); dev.matsHD = matsHD.dev; }, (e) => console.warn('materials_hd', e));
  const camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.5, 140);
  const hemi = new THREE.HemisphereLight('#c8d0ff', '#3a2e22', 1.0); scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff2dc', 2.0);
  sun.castShadow = quality.shadows;
  sun.shadow.mapSize.set(hd ? hd.shadow.mapSize : 2048, hd ? hd.shadow.mapSize : 2048);   // gfxgpu: HD 4096
  { const c = sun.shadow.camera; c.left = c.bottom = -18; c.right = c.top = 18; c.near = 1; c.far = 80; }
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3;
  scene.add(sun); scene.add(sun.target);
  const skyKit = createSkyKit(THREE, scene, { tier: skyTier({ q3d: q.get('q3d'), sky: q.get('sky'), touchLow: touchDev && q.get('q3d') !== 'high' }) });
  const townLife = createTownLife(THREE, scene, { quality, tilesDb: assets.has && assets.has('tiles') ? assets.json('tiles') : null, q });   // null with ?life=off
  // the target ring: a pulsing ring at the target's feet, coloured by faction (as in 2D)
  const ringMat = new THREE.MeshBasicMaterial({ color: '#ff5a3c', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const targetRing = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.52, 40).rotateX(-Math.PI / 2), ringMat);
  targetRing.renderOrder = 2; targetRing.visible = false; scene.add(targetRing);
  const RING_COL = { hostile: '#ff5a3c', friendly: '#ffd75a', player: '#8fe07a', neutral: '#ffd75a' };
  const pool = [];
  for (let i = 0; i < quality.maxLights; i++) { const l = new THREE.PointLight('#ffb35c', 0, 10, 1.6); scene.add(l); pool.push(l); }
  const hdLight = gfxHD() ? createGfxLight(THREE, { renderer, scene, camera, sun, hemi, pool, quality }) : null;   // gfxlight (HD flag only)
  let photo = null; if (gfxHD() && !low && !GPU && q.get('photo') === '1') globalThis.__lrPhotoP = import('./photo/photo.js').then((m) => (photo = m.createPhoto(THREE, { renderer, scene, camera, sun, hemi, q })), (e) => { console.warn('photo', e); return null; });   // photoreal: the photo slice (?gfx=hd&photo=1 only)
  // scanned (BACKLOG 248): the HD far views past each outdoor zone's edge (backdrop/backdrop.js), HD flag on desktop only
  let backdrop = null;
  if (gfxHD() && !low && skyKit && skyKit.tier === 'full') import('./backdrop/backdrop.js').then((m) => { backdrop = m.createBackdrop(THREE, scene, { q }); }, (e) => console.warn('backdrop', e));

  // ---- post
  let composer = null, bloom = null, grade = null;
  function setupPost(w, h) {
    if (GPU) { composer = GPU.post(scene, camera, w, h, { q, touch: low }); bloom = composer.bloom; grade = composer.grade; dev.gpuPost = composer.dev; return; }   // gfxwebgpu: the TSL post chain
    composer = new EffectComposer(renderer);
    composer.setPixelRatio(1); composer.setSize(w, h);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.45, 0.45, 0.85);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    grade = new ShaderPass(GradeShader);
    composer.addPass(grade);
    // gfxpost: ?gfx=hd swaps in the HD post stack (post/hd_post.js: MSAA, AO, PBR bloom, DOF, LUT, FXAA) once it loads
    if (gfxHDPost()) import('./post/hd_post.js').then((m) => { composer = m.createHdPost(THREE, renderer, scene, camera, gl.width, gl.height, { replaces: [composer, bloom], q }); bloom = composer.bloom; grade = composer.grade; dev.hdPost = composer.dev; }, (e) => console.warn('gfx hd post failed to load', e));
  }
  /** the bloom and grade passes this frame: the build-time quality, Effects (view.fx) and the Quality step */
  function postOn(fx) { return !!(quality.bloom && composer && fx !== 'low' && aq.knobs.post); }
  /** speed lane: apply the Quality step's shadows (sizeGl reads the render scale, cull the dressing and reach). The
   *  shadows go off without a shader change: the sun keeps its shadow map (so no program is rebuilt: a rebuild mid-game
   *  stalls and, measured 2026-11-28, turned some dyed clothes another colour), its shadow pass stops (draw() reads
   *  aqShadow for shadowMap.autoUpdate) and its shadow strength goes to 0 */
  function applyKnobs() {
    const sh = !!quality.shadows && aq.knobs.shadows;
    if (sh !== aqShadow) { aqShadow = sh; sun.shadow.intensity = sh ? 1 : 0; renderer.shadowMap.needsUpdate = sh; }
    SHADOW_TRIM.on = aq.knobs.trim;
  }

  // ---- content
  const L = createLoader('assets3d/');
  // Shader precompile. A program depends on where it draws: with the bloom composer the scene draws into a render target
  // (linear output, no tone mapping), on screen it does not. Compiling with no target set made the screen variant, so
  // the first real draw of every new material still linked its program (the prototype's 0.8 to 2 s first dungeon frame
  // was mostly this): compile against the composer's target when the composer is in use.
  function precompile(o) {
    if (!renderer.compileAsync) return Promise.resolve();
    const rt = renderer.getRenderTarget();
    if (postOn(lastFx)) renderer.setRenderTarget(composer.readBuffer);
    let p;
    try { p = renderer.compileAsync(o, camera, scene); } finally { renderer.setRenderTarget(rt); }
    return p;
  }
  const actors = createActors(scene, L, { items, quality, compile: (o) => precompile(o) });
  // effects: the FX kit (fx3d.js); who/mats let it pick a hero's blow and tint a struck body (body.mats)
  const feelOn = q.get('feel') !== '0';   // combat feel pass (wave 6): ?feel=0 keeps the look from before it
  // feel2: the system's reduce-motion setting (or ?motion=reduce) drops the camera kick; the hit stop stays (Settings owns it)
  const motionQ = q.get('motion') === 'reduce';
  const rmq = (() => { try { return typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null; } catch { return null; } })();
  const fx3 = createFx3d(scene, { abilities, low, feel: feelOn, who: (id) => { const a = actors.get(id); return a && a.e ? { kind: a.kind, cls: a.e.cls, height: a.height, rank: a.e.rank || null, rare: !!a.e.rare } : null; }, mats: (id) => { const a = actors.get(id); return a ? a.mats : null; } });
  const legend3 = createLegend3d(scene, { low });   // Ember Leap rings and chains, the Far Tether's rope, Inkwalk's pool and "?", Errata's outline
  const font = assets.has && assets.has('font') ? new BitmapFont(assets.json('font'), assets.img('font'), { id: 'r3d' }) : null;
  const fontFrom = (j, im) => (j && im ? new BitmapFont(j, im, { id: 'num' }) : null);
  let numFont = null;
  const fx2 = createFx({
    abilities,
    sheet: () => null,
    numFont: () => numFont || (numFont = assets.has('font_num') ? fontFrom(assets.json('font_num'), assets.img('font_num')) : null),
    bigFont: () => null,
    // combat feel: a number waits for its 3D bolt, own and hits-on-you numbers larger, phones smaller (feel_numbers.js)
    feel: feelOn, hold: (s) => fx3.pending(s.dst, s.src), phone: () => !!(layout && layout.touch), ceil: () => (layout ? numCeil(layout) : 0),
  });
  // foedebuffs: with the feel pass on (the default) the numbers are drawn here, coloured by school; ?feel=0 keeps fx2's
  const nums3 = feelOn ? createNumbers3d({ numFont: () => numFont || (numFont = assets.has('font_num') ? fontFrom(assets.json('font_num'), assets.img('font_num')) : null),
    hold: (s) => fx3.pending(s.dst, s.src), phone: () => !!(layout && layout.touch), ceil: () => (layout ? numCeil(layout) : 0), width: () => (layout ? layout.hudW : 0),
    // mistcue: a blow turned away by the mist (a boss waiting for its packs, snapshot `mist`) floats MIST, not IMMUNE
    wordFor: (s, ev) => { if (ev.result !== 'immune') return null; const a = actors.get(s.dst); return a && a.e && a.e.mist ? 'MIST' : null; } }) : null;

  const state = { preload: null, ready: false, failed: null, zones: new Map(), building: new Map(), buildK: new Map(), zoneId: null, playerId: null };
  const keyOf = (id) => (id == null ? id : zoneBase(id));
  const isPlace = (id) => id != null && isPlaceZone(zones[id]);
  // a build slice waits for the next frame (the game keeps drawing between slices)
  const idle = () => new Promise((r) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r()) : setTimeout(r, 0)));
  // load lane (2026-11-28): only the animation clips up front. Every model is asked for by what draws it (a zone part
  // near the hero, a body, a mount) through the loader's cache, so the first load is the hero's surroundings, not all of
  // assets3d/ (it was 16 MB before you could play).
  state.preload = L.clips()
    .then(() => { state.ready = true; })
    .catch((e) => { state.failed = e; });

  function zoneFor(zid, near = null) {
    const id = keyOf(zid);
    if (state.zones.has(id)) return state.zones.get(id);
    if (!state.building.has(id) && zones[id] && state.ready) {
      state.buildK.set(id, 0);
      const t0 = performance.now();
      // near: where the hero lands (a big zone builds out from there and is shown once that part is done; the rest
      // follows in the background, z.more)
      const p = buildZone(L, zones[id], { tilesDb: assets.json('tiles'), quality, yieldFn: idle, near, progress: (k) => state.buildK.set(id, k) })
        // compile its shaders before it is shown (parallel compile where the browser has it), so the first frame in
        // the new zone does not stall on program links
        .then((z) => precompile(z.group).catch(() => null).then(() => z))
        .then((z) => {
          state.zones.set(id, z); state.building.delete(id); state.buildK.delete(id);
          (dev.builds || (dev.builds = [])).push({ id, nearMs: +(performance.now() - t0).toFixed(0), parts: z.stats ? z.stats.partMs.slice() : null });
          // the rest of a big zone: compile any new shaders once it is in, so a far corner does not stall on first sight
          if (z.more) z.more.then(() => { const b = (dev.builds || []).find((o) => o.id === id && o.allMs == null); if (b) { b.allMs = +(performance.now() - t0).toFixed(0); b.parts = z.stats.partMs.slice(); } return precompile(z.group); }).catch(() => null);
          // keep the shown zone and its neighbours (the next walk), drop the rest
          const cur = keyOf(state.zoneId);
          const keep = new Set([cur, id, ...((zones[cur] || {}).joins || []).map((j) => j.to)]);
          for (const [k, v] of state.zones) if (!keep.has(k)) { v.dispose(); state.zones.delete(k); }
        })
        .catch((e) => { state.building.delete(id); state.buildK.delete(id); state.failed = e; });
      state.building.set(id, p);
    }
    return null;
  }
  let shown = null;
  let turntable = null;          // wave 6: made the first time a stage is asked for (turntable.js)
  let ownBar = false;                           // view.ownLoadBar: the welcome screen draws its own loading bar
  let photoClean = false, lastFx = null;        // wave 8 photo (view.photo): no plates, numbers, door labels, target ring or cutaway
  let flightView = null;          // big world: the flight camera's reach while the hero rides the Lantern Kite (M3)

  // ---- 2D layers
  const canvas2d = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.imageSmoothingEnabled = false; return [c, g]; };
  let [hud, hctx] = canvas2d(640, 360);
  let [over, octx] = canvas2d(640, 360);
  let layout = layoutFor(canvas.width, canvas.height, 1, { fill: true });
  let dloot3 = null;   // wave 10 dloot (src/render3d/dloot3d.js)
  const dev = { clock: null, stats: { ms: 0, avg: 0, n: 0 }, sky: null, quality, info: null, camDist: null };   // camDist: drivers' close-up
  // phys lane (2026-12-26, BACKLOG 246): with ?phys=1 on a desktop, phys3d.js (and the vendored Rapier it loads) moves
  // corpses and loose props; nothing is fetched with it off. It reads the events and moves drawn things only, never the sim
  let phys = null;
  if (physOn() && !touchDev) { PHYS_GATE.on = true; import('./phys/phys3d.js').then((m) => { phys = m.createPhys3d(THREE, { abilities }); actors.phys = phys; dev.phys = phys.dev; }, (e) => console.warn('phys3d', e)); }
  if (GPU) dev.gpu = GPU.dev;   // gfxwebgpu: backend, adapter, the ported and unported materials
  dev.nums = nums3;   // drivers (qa/ui/foedebuff_shots.py): the numbers on screen and their colours
  dev.three = () => ({ THREE, scene, camera, renderer, shown });   // drivers (speed lane bench and probes): the live scene
  let lastNow = null;
  let camK = null, camT = 0;     // camera blend: 0 field, 1 town (eased in real time)
  const talkCam = createTalkCam();
  const nearCam = camNear() ? createNearCam() : null;   // nearcam: null with the flag off (today's camera, untouched)
  let nearBldZ = null, nearBldN = 0, nearRects = null;
  let talkHide = false;          // quest scenes: no door labels over a talk
  let bossLabelsOff = false;     // wave 6: the door labels hide while the boss intro card is up
  const focus = new THREE.Vector3();
  const frustum = new THREE.Frustum(), projView = new THREE.Matrix4(), sph = new THREE.Sphere();
  /** Is a body (feet at p, h m tall) in or near the view? A margin keeps edge bodies and their shadows in. */
  const inView = (p, h) => { sph.center.set(p.x, p.y + h * 0.5, p.z); sph.radius = Math.max(1.0, h * 0.7) + 1.5; return frustum.intersectsSphere(sph); };
  const anchors = new Map();     // id -> { x, y, h (2D-equivalent px), dev: { fx, fy, hx, hy, hw } }
  let fallback = null;
  Object.defineProperty(dev, 'scene', { value: scene, enumerable: false });   // drivers and debugging only
  const prepass = createPrepass(renderer, scene, camera, { precompile });   // wave 8: the horizon camera's depth prepass (off: unchanged)
  // look4: in the horizon camera thinned scenery fades as smooth alpha panes drawn after the opaque pass (see_ghost.js).
  // Today's camera keeps the ordered dither (look1 already keeps the spawn clear, and the panes cost the Intel GPU about
  // a tenth of its frame in the town and dungeon views, 2026-12-02 A/B). ?seefade=dither: the dither everywhere,
  // ?seefade=soft: the panes in today's camera too (A/B switches). see_ghost.js is loaded on demand, the first frame that
  // wants the panes outside a photo (the title square), so the first load is unchanged; until it is in, the dither.
  let seeGhost = null, seeGhostP = null;
  const seeFade = q.get('seefade');
  const zoneRoots = [];   // the zone groups drawn this frame (filled before seeGhost.frame)
  Object.defineProperty(dev, 'see', { value: SEE, enumerable: false });
  Object.defineProperty(dev, 'camera', { value: camera, enumerable: false });   // drivers: what the view frustum holds
  Object.defineProperty(dev, 'programs', { get: () => (renderer.info.programs || []).map((pr) => pr.name), enumerable: false });   // drivers: shaders linked so far
  Object.defineProperty(dev, 'zonesBuilt', { get: () => [...state.zones.keys()], enumerable: false });
  Object.defineProperty(dev, 'building', { get: () => state.building.size, enumerable: false });
  /** Drivers: each building of the shown zone, its footprint (m), its fade now and the box its drawn pieces really fill
   *  (from the merged geometry), so a check can see that no roof or wall reaches past the footprint. */
  dev.buildingBoxes = () => {
    if (!shown || !shown.buildings) return [];
    const box = new Map(shown.buildings.map((bb) => [bb.id, { id: bb.id, foot: [bb.x0, bb.z0, bb.x0 + bb.w, bb.z0 + bb.d], top: +bb.top.toFixed(2), k: +(bb.k || 0).toFixed(2), min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }]));
    shown.group.traverse((m) => {
      const g = m.isMesh && !m.isInstancedMesh && m.geometry, a = g && g.attributes.lrBld;
      if (!a) return;
      const ps = g.attributes.position;
      for (let i = 0; i < a.count; i++) {
        const o = box.get(Math.round(a.getX(i)));
        if (!o) continue;
        const v = [ps.getX(i), ps.getY(i), ps.getZ(i)];
        for (let j = 0; j < 3; j++) { o.min[j] = Math.min(o.min[j], v[j]); o.max[j] = Math.max(o.max[j], v[j]); }
      }
    });
    return [...box.values()].map((o) => ({ ...o, min: o.min.map((v) => +v.toFixed(2)), max: o.max.map((v) => +v.toFixed(2)) }));
  };
  /** Drivers: what a body looks like now ({ kind, built, sig, spec }) or null. */
  dev.actor = (id) => { const a = actors.get(id); if (!a) return null; const b = a.body; return { kind: a.kind, built: !!b, sig: a.sig, building: a.building, type: b && b.type, spec: b && b.spec ? { parts: b.spec.parts, helm: b.spec.helm, cape: b.spec.cape, main: b.spec.main, off: b.spec.off } : null, anim: b && b.anim ? b.anim.name : null, mount: a.mount ? { kind: a.mount.kind, on: !!a.mountOn, gait: a.mount.gait, seatY: +a.mount.seatY.toFixed(2), bodyY: b && b.ch ? +b.ch.o.position.y.toFixed(2) : null } : null }; };   // mount: mount3d.js

  /** Drivers only: a row of foe bodies in front of the hero, for a look at every family at game zoom.
   *  list: [{ template, sprite, elite, rank }]; pose: 'idle' | 'walk' | 'attack' (the attack replays every 1.6 s). */
  let lineup = null;
  dev.lineup = async (list, { pose = 'idle', gap = 2.0, dz = -2.2 } = {}) => {
    dev.lineupClear();
    const g = new THREE.Group(); g.name = 'lineup'; scene.add(g);
    const bodies = await Promise.all(list.map((m) => createCreature(L, m.template, m.sprite || m.template, { elite: m.elite, rank: m.rank })));
    bodies.forEach((b, i) => { b.o.position.set(focus.x + (i - (bodies.length - 1) / 2) * gap, 0, focus.z + dz); g.add(b.o); });
    lineup = { g, bodies, pose };
    return bodies.map((b) => b.family);
  };
  dev.lineupClear = () => { if (lineup) { scene.remove(lineup.g); lineup = null; } };
  function animateLineup(now, dt) {
    if (!lineup) return;
    for (const b of lineup.bodies) {
      const st = { t: now, moving: lineup.pose === 'walk', speed: 2, cast: false, attackT: lineup.pose === 'attack' ? Math.floor(now / 1.6) * 1.6 : null, hurtT: null, deadT: null };
      b.update(dt, st);
    }
  }

  function useFallback(why) {
    if (fallback) return;
    console.warn('Lexicon Realms: the 3D renderer stopped, using the 2D renderer.', why);
    gl.style.display = 'none';
    Promise.all([import('../render/renderer.js'), assets.rest ? assets.rest() : null]).then(([m]) => {   // rest: the 2D images (core/assets.js)
      fallback = m.createRenderer(canvas, assets, opts);
      if (state.playerId != null) fallback.setPlayer(state.playerId);
    });
  }
  gl.addEventListener('webglcontextlost', (e) => { e.preventDefault(); useFallback('WebGL context lost'); });

  // ---- projection helpers
  const v3 = new THREE.Vector3(), ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  function toDev(p) { v3.copy(p).project(camera); return [(v3.x * 0.5 + 0.5) * canvas.width, (1 - (v3.y * 0.5 + 0.5)) * canvas.height, v3.z]; }
  function devToGround(dx, dy) {
    ndc.set((dx / canvas.width) * 2 - 1, -((dy / canvas.height) * 2 - 1));
    ray.setFromCamera(ndc, camera);
    const hit = new THREE.Vector3();
    if (!ray.ray.intersectPlane(ground, hit)) return null;
    // horizon camera: the visible ground (the ground kit's gentle hills, groundY) instead of the flat y = 0 plane. The
    // hills are smooth and low, so a few steps of "meet the plane at the height found last time" settle in a few cm
    if (hpose) for (let i = 0; i < 4; i++) { ground.constant = -groundY(hit.x, hit.z); const ok = ray.ray.intersectPlane(ground, hit); ground.constant = 0; if (!ok) return null; }
    return hit;
  }
  function devToWorld(dx, dy) {
    const h = devToGround(dx, dy);
    if (hpose) return h && Math.hypot(h.x - focus.x, h.z - focus.z) < H_REACH ? [h.x * PX, h.z * PX] : null;   // sky or far: no walk
    return h ? [h.x * PX, h.z * PX] : [0, 0];
  }
  // horizon camera: "h px above a body" (worldToHud(x, y - h), the 2D convention every HUD caller uses) is
  // not "h px north" once the camera turns, so a point straight above a body's anchor goes up the body in 3D instead;
  // a point behind the camera goes off screen
  let hpose = null;
  /** drivers: the ground point under a device px (x, y, z m) and the visible ground height there */
  dev.groundPoint = (dx, dy) => { const h = devToGround(dx, dy); return h ? [h.x, h.y, h.z, groundY(h.x, h.z)] : null; };
  const H_REACH = 60;
  function horizonToHud(wx, wy) {
    let p = null;
    for (const an of anchors.values()) {
      if (an.x !== wx || wy > an.y || an.y - wy > 4 * an.h + 40) continue;
      p = new THREE.Vector3(an.x / PX, (an.a.root.position.y || 0) + ((an.y - wy) / Math.max(4, an.h)) * an.a.height, an.y / PX); break;
    }
    const [dx, dy, dz] = toDev(p || new THREE.Vector3(wx / PX, 0, wy / PX));
    if (dz > 1) return [-9999, -9999];
    return [Math.round((dx - layout.ox) / layout.base), Math.round((dy - layout.oy) / layout.base)];
  }
  function worldToHud(wx, wy) {
    if (hpose) { const h = horizonToHud(wx, wy); if (h) return h; }
    const [dx, dy] = toDev(new THREE.Vector3(wx / PX, 0, wy / PX));
    return [Math.round((dx - layout.ox) / layout.base), Math.round((dy - layout.oy) / layout.base)];
  }

  // ---- sky and lights
  const C = (h) => new THREE.Color(h);
  const SKY_DAY = C('#9fb4cc'), SKY_NIGHT = C('#0e1424'), SUN_DAY = C('#fff1dc'), SUN_LOW = C('#ff9a5a'), MOON = C('#8fa2ff');
  // One world (2026-11-21): lighting and mood come from the area the camera looks at (zone.regions), or the zone itself
  // for a single zone. The mood is eased (moodK) so walking onto the moor greys the scene over a couple of seconds.
  let moodK = null;
  // millyard (backlog 40, 2026-12-07): an area's own sun (area.lighting.sun: { az, elev, color, k, hemi, env }) holds the day's
  // sun low and warm there (the Millrace mill yard: long evening shadows across the planks). Data-gated: an area or zone
  // without `sun` lights exactly as before. Eased like the mood, so crossing the area's edge never snaps the shadows.
  let sunK = null, sunLast = null;
  function applySky(snap, view, zone, target, area, rdt) {
    const sky = skyAt(dayFraction(snap, view));
    const lit = (area && area.lighting) || (zone && zone.lighting);
    if (lit && lit.dark) { const d = lit.dark; sky.amb = sky.amb.map((v) => v * (1 - d)); sky.lum *= 1 - d; sky.lamps = Math.max(sky.lamps, d); }
    dev.sky = sky;
    const f = dayFraction(snap, view);
    const dayK = Math.max(0, Math.min(1, (sky.lum - 0.45) / 0.45));
    const amb = new THREE.Color(sky.amb[0], sky.amb[1], sky.amb[2]);
    hemi.color.copy(C('#d0d8ff')).multiply(amb);
    hemi.groundColor.copy(C('#4a3a2a')).multiply(amb);
    hemi.intensity = 0.2 + 1.1 * sky.lum * sky.lum;
    scene.environmentIntensity = 0.05 + 0.22 * sky.lum;
    // the sun crosses from east (morning) to west (evening); at night a cool moon from high in the south-west
    const day = f > 0.22 && f < 0.82;
    const a = ((f - 0.25) / 0.5) * Math.PI;              // 0 at sunrise, PI at sunset
    let elev = day ? Math.max(0.25, Math.sin(Math.max(0.05, Math.min(Math.PI - 0.05, a)))) : 0.8;
    let az = day ? Math.cos(a) : -0.5;
    const ls = day && lit && lit.sun ? lit.sun : null;
    if (ls) sunLast = ls;
    sunK = sunK == null ? (ls ? 1 : 0) : sunK + ((ls ? 1 : 0) - sunK) * (1 - Math.exp(-(rdt || 0) * MOOD_EASE));
    if (!day) sunK = 0;                                  // the night keeps its moon
    if (sunK < 0.002) sunK = 0; else if (sunK > 0.998) sunK = 1;
    const sk0 = sunK > 0 && sunLast ? sunLast : null;
    if (sk0) { elev += ((sk0.elev ?? elev) - elev) * sunK; az += ((sk0.az ?? az) - az) * sunK; }
    sun.position.set(target.x + az * 20, target.y + elev * 24 + 4, target.z + 10);
    sun.target.position.copy(target);
    if (day) { sun.color.copy(SUN_LOW).lerp(SUN_DAY, Math.min(1, elev * 1.6)).multiply(new THREE.Color(1, 0.95 + 0.05 * dayK, 0.9 + 0.1 * dayK)); sun.intensity = 0.25 + 2.3 * dayK; }
    else { sun.color.copy(MOON); sun.intensity = 0.28; }
    if (sk0) {
      if (sk0.color) sun.color.lerp(C(sk0.color), sunK);
      sun.intensity *= 1 + ((sk0.k ?? 1) - 1) * sunK;
      hemi.intensity *= 1 + ((sk0.hemi ?? 1) - 1) * sunK;
      scene.environmentIntensity *= 1 + ((sk0.env ?? 1) - 1) * sunK;
    }
    dev.areaSun = sunK;
    // shadow camera follows the focus, snapped to its texels (no shimmer)
    if (quality.shadows) {
      const s = 36 / 2048;
      sun.target.position.set(Math.round(target.x / s) * s, 0, Math.round(target.z / s) * s);
      sun.position.x = sun.target.position.x + az * 20; sun.position.z = sun.target.position.z + 10;
    }
    const want = ZONE_MOOD[(area && area.id) || (zone && zone.id)] ? 1 : 0;
    moodK = moodK == null ? want : moodK + (want - moodK) * (1 - Math.exp(-rdt * MOOD_EASE));
    if (Math.abs(want - moodK) < 0.002) moodK = want;
    const M = ZONE_MOOD.moor, mk = moodK;
    const mood = mk > 0 ? { desat: M.desat * mk, tint: M.tint.map((v, i) => NO_MOOD.tint[i] + (v - NO_MOOD.tint[i]) * mk), fog: 1 + (M.fog - 1) * mk } : null;
    const sk = SKY_NIGHT.clone().lerp(SKY_DAY, Math.min(1, sky.lum * 1.1)).multiply(new THREE.Color(1, 0.97 + 0.03 * dayK, 1));
    if (mood) sk.lerp(C('#8090a8'), 0.25 * sky.lum * mk);
    scene.background.copy(sk); scene.fog.color.copy(sk);
    const dist = camera.position.distanceTo(target);
    scene.fog.near = dist + 8 - 6 * mk; scene.fog.far = dist + (48 - 18 * mk) * (mood ? mood.fog : 1);
    // nothing past the fog's far end can show (it is fog colour, the same as the sky behind it), so the far plane stops
    // there: frustum culling then drops the world's far chunks instead of drawing them into fog
    const far = scene.fog.far + 4;
    if (Math.abs(camera.far - far) > 0.5) { camera.far = far; camera.updateProjectionMatrix(); }
    WINDOW_LIT.emissiveIntensity = 0.15 + 1.5 * sky.lamps;
    LAMP_GLASS.emissiveIntensity = 0.3 + 2.4 * sky.lamps;
    if (shown && shown.halo) shown.halo.opacity = 0.9 * sky.lamps;
    if (grade) {
      grade.uniforms.desat.value = (mood ? mood.desat : 0) + sky.desat * 0.6;
      const t = mood ? mood.tint : [1, 1, 1];
      grade.uniforms.tint.value.set(t[0], t[1], t[2]);
      grade.uniforms.vig.value = 0.75 + 0.45 * sky.lamps;
    }
    // underground (a dungeon or cave): no sky and no sun to speak of. Near-black fog close round the hero, a faint
    // cool fill, the fires always lit (zone lamps) and a stronger light on the hero; the far plane comes in with the fog
    const U = zone && isPlaceZone(zone) ? (zone.under3d || UNDER[zone.kind]) :   /* cap 40: a place's own light (the Sealed Stacks) */ zone && zone.cavern ? CAVERN : zone && zone.atmos ? zone.atmos : null;   // atmos: the Hollow's foggy night
    if (U) {
      sky.lamps = 1; sky.lum = 0;
      hemi.color.set(U.hemi); hemi.groundColor.set(U.ground); hemi.intensity = U.hemiK;
      scene.environmentIntensity = U.env || 0.04;
      sun.color.set('#8090b0'); sun.intensity = 0;
      scene.background.set(U.fog); scene.fog.color.set(U.fog);
      scene.fog.near = dist + U.near; scene.fog.far = dist + U.far;
      const df = scene.fog.far + 4;
      if (Math.abs(camera.far - df) > 0.5) { camera.far = df; camera.updateProjectionMatrix(); }
      WINDOW_LIT.emissiveIntensity = 1.6; LAMP_GLASS.emissiveIntensity = 2.6;
      if (shown && shown.halo) shown.halo.opacity = 0.9;
      if (grade) { grade.uniforms.desat.value = U.desat; grade.uniforms.tint.value.set(...U.grade); grade.uniforms.vig.value = U.vig; }
    }
    // a long view (flight, drivers' dev.fogFar): the fog and the far plane pushed back
    const ff = dev.fogFar || (flightView && flightView.fogFar) || (hpose && !U && hpose.fogFar);
    if (ff) {
      scene.fog.near = Math.max(scene.fog.near, ff * 0.4); scene.fog.far = ff;
      if (Math.abs(camera.far - (ff + 4)) > 0.5) { camera.far = ff + 4; camera.updateProjectionMatrix(); }
    }
    return sky;
  }
  function assignLights(sky, target, playerPos) {
    const cand = [];
    if (shown) for (const l of shown.lamps) cand.push({ pos: l.pos, color: l.color, k: l.k * sky.lamps * (l.fire ? 1.2 + Math.sin(performance.now() / 90) * 0.1 : 1) });
    for (const l of actors.lights()) cand.push({ pos: l.pos, color: l.color, k: l.k * (l.lantern ? 0.35 + 0.65 * sky.lamps : 0.6 + 0.4 * sky.lamps) });
    for (const l of fx3.lights) cand.push(l);
    const under = isPlace(state.zoneId) || !!(zones[state.zoneId] && zones[state.zoneId].cavern);      // below ground the hero carries more light
    if (playerPos && sky.lamps > 0.05) cand.push({ pos: playerPos.clone().setY(2.6), color: under ? '#ffd2a0' : '#ffe2c0', k: (under ? 0.95 : 0.55) * sky.lamps });
    for (const c of cand) { const d2 = c.pos.distanceToSquared(target); c.score = c.k / (1 + d2 / 60); }
    cand.sort((a, b) => b.score - a.score);
    for (let i = 0; i < pool.length; i++) {
      const l = pool[i], c = cand[i];
      if (!c || c.k < 0.03) { l.intensity = 0; continue; }
      l.position.copy(c.pos); l.color.set(c.color); l.intensity = 7 * c.k; l.distance = 9 + 3 * Math.min(1, c.k);
    }
  }

  function sizeGl() {
    const dpr = window.devicePixelRatio || 1;
    const k = Math.min(1, quality.maxScale / dpr) * (drs ? Math.min(aq.knobs.scale, drs.scale) : aq.knobs.scale) * (dev.scaleK || 1);   // dev.scaleK: drivers' extra render scale; drs: gfxgpu HD dynamic resolution
    const w = Math.max(2, Math.round(canvas.width * k)), h = Math.max(2, Math.round(canvas.height * k));
    gl.style.width = canvas.style.width || '100vw'; gl.style.height = canvas.style.height || '100vh';
    if (gl.width !== w || gl.height !== h) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h; camera.updateProjectionMatrix();
      if (quality.bloom) { if (!composer) setupPost(w, h); else { composer.setSize(w, h); bloom.setSize(w / 2, h / 2); } }
      fx3.setScale(h / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2))));
      setSprayScale(h / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2))));
    }
  }

  // ---- big world: the Lantern Kite under every flying hero, and the flight camera for the one this view follows
  // The sim moves a flying hero along the route (src/sim/travel.js); actors.js lifts the body FLY_H m and seats it; here
  // the bird is hung under it, faces the way it flies and beats its wings. The camera then sits behind and above the
  // bird looking the way it flies (flightView: lower pitch, further out, the fog pushed back and the far-detail pass on).
  const kites = new Map();          // entity id -> bird group
  function rideKites(snap, view, now, rdt) {
    const flying = new Set(), afloat = [];
    for (const e of snap.entities) {
      if (e.kind !== 'player' || !e.flight || e.zone !== view.zone) continue;
      const a = actors.get(e.id);
      if (!a) continue;
      flying.add(e.id);
      let b = kites.get(e.id);
      // a ride (wave 3): the ore cart or the ferry on the ground under the hero, no bird
      if (e.flight.ride) {
        if (b && b.userData.vehicle !== e.flight.ride) { if (b.parent) b.parent.remove(b); b = null; }
        if (!b) { b = makeVehicle(e.flight.ride); kites.set(e.id, b); }
        if (b.parent !== a.root) a.root.add(b);
        // propfix: a boat floats where it is drawn (its floorboards at the hero's feet) and is not drawn on dry land
        const boat = e.flight.ride === 'ferry'; a.rideAshore = rideAshore(zones[view.zone], e.x, e.y, e.flight.ride);
        const afoot = a.rideAshore || !!e.flight.wait;
        b.rotation.z = boat ? Math.sin(now * 1.4) * 0.018 : 0;
        a.rideY = boat && !afoot ? bridgeLift(zones[view.zone], a.root.position.x, a.root.position.z) : null;   // on the water, and over a bridge's deck, not through it (actors.js sets it)
        b.visible = a.root.visible && !afoot;
        if (!afoot) afloat.push([e.x / PX, e.y / PX]);
        continue;
      }
      if (b && b.userData.vehicle) { if (b.parent) b.parent.remove(b); b = null; kites.delete(e.id); }
      if (!b) { b = makeBird(); kites.set(e.id, b); precompile(b).catch(() => null); }
      if (b.parent !== a.root) a.root.add(b);
      const k = Math.max(0, Math.min(1, e.flight.up));
      tickBird(b, now, k);
      b.position.set(0, -2.05 + (b.userData.bob || 0), 0.05);    // the saddle (about 2.1 m up the bird) under the seated hero
      b.visible = a.root.visible;
    }
    tickMoored(shown && shown.group, afloat);
    for (const [id, b] of kites) if (!flying.has(id)) { if (b.parent) b.parent.remove(b); kites.delete(id); }
    // the flight camera for the followed hero
    const me = snap.entities.find((e) => e.id === view.followId);
    if (me && me.flight && me.zone === view.zone) {
      const a = actors.get(me.id);
      const yaw = a ? a.yaw : 0;
      const want = [-Math.sin(yaw), -Math.cos(yaw)];               // behind the bird (actors face +z at yaw 0)
      const up = Math.max(0, Math.min(1, me.flight.up)), k = up * up * (3 - 2 * up);
      if (!flightView) flightView = { back: [0, 1], k: 0 };
      const ease = 1 - Math.exp(-rdt * 1.6);
      flightView.back = [flightView.back[0] + (want[0] - flightView.back[0]) * ease, flightView.back[1] + (want[1] - flightView.back[1]) * ease];
      const L = Math.hypot(...flightView.back) || 1; flightView.back = [flightView.back[0] / L, flightView.back[1] / L];
      Object.assign(flightView, { k, pitch: THREE.MathUtils.degToRad(40 - 14 * k), dist: 20 + 16 * k, fov: FOV + 12 * k, lift: 14 * k,
        fogFar: 70 + 150 * k, cullR: 80 + 10 * k, farR: k > 0.2 ? 240 : 0 });
    } else flightView = null;
    dev.flight = flightView ? { k: +flightView.k.toFixed(2), kites: kites.size } : (kites.size ? { k: 0, kites: kites.size } : null);
  }

  // ---- dungeons and caves: the swap behind the loading card, ground telegraphs, the labels over the doors
  // A zone change into or out of a place (the local hero's 'zone' event: src/ui/loading.js shows the card on that same
  // tick, before this draw) is not drawn until the new scene is built and warmed up: the first draw of a fresh scene
  // uploads its buffers and textures, which froze the prototype for 0.8 to 2 s on this PC's GPU. While the card covers
  // the screen, the new scene is drawn with a few more of its meshes switched on each frame (frustum culling off, so
  // each is uploaded once), each frame synced and timed, the batch grown or shrunk to stay near WARM_BUDGET ms. Leaving
  // back to a scene that has been drawn before is instant (no card, no warm-up).
  let trans = null;
  const q2 = new URLSearchParams(location.search);
  function warmStart(z) {
    const list = [];
    // a big zone (z.more: built near the hero first): only the cells the play camera can reach from the landing spot;
    // the rest uploads as it comes into view, a few at a time
    const near = (o) => {
      if (!z.more) return true;
      const p = o.parent && o.parent.name && o.parent.name.startsWith('cell:') ? o.parent.name.slice(5).split(',').map(Number) : null;
      return !p || Math.hypot((p[0] + 0.5) * 48 - focus.x, (p[1] + 0.5) * 48 - focus.z) < 100;
    };
    z.group.traverse((o) => { if ((o.isMesh || o.isPoints) && !(o.name && o.name.startsWith('far:')) && near(o)) list.push(o); });
    for (const o of list) { o.userData.lrFC = o.frustumCulled; o.frustumCulled = false; o.visible = false; }
    trans.warm = { list, i: 0, batch: 4, final: false, finalFrame: false, z };
  }
  function warmBefore() {
    const w = trans.warm;
    const n = Math.min(w.list.length, w.i + w.batch);
    w.from = w.i;
    for (; w.i < n; w.i++) w.list[w.i].visible = true;
    if (w.i >= w.list.length && !w.final) { for (const o of w.list) o.frustumCulled = o.userData.lrFC !== false; w.final = true; w.finalFrame = true; }
    trans.k = 0.6 + 0.4 * (w.i / Math.max(1, w.list.length));
  }
  const px1 = new Uint8Array(4);
  function warmAfter(t0) {
    const g = renderer.getContext();
    g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px1);     // wait for the GPU: the time below is the real cost
    const ms = performance.now() - t0, w = trans.warm;
    trans.frames++; trans.maxMs = Math.max(trans.maxMs, ms);
    (dev.warmLog || (dev.warmLog = [])).push({ ms: +ms.toFixed(1), n: w.i - w.from, final: w.final, what: w.list.slice(w.from, w.i).map((o) => `${o.type}:${(o.material && o.material.name) || ''}:${o.geometry && o.geometry.attributes.position ? o.geometry.attributes.position.count : 0}`).slice(0, 6) });
    if (dev.warmLog.length > 60) dev.warmLog.shift();
    if (ms < WARM_BUDGET * 0.5) w.batch = Math.min(256, w.batch * 2); else if (ms > WARM_BUDGET * 1.4) w.batch = Math.max(1, Math.floor(w.batch / 2));
    // done once a whole normal frame (everything on, culling back) came in under budget
    if (w.final && !w.finalFrame && ms < WARM_BUDGET * 1.6) {
      w.z.warmed = true;
      dev.zoneChange = { ...dev.zoneChange, warmMs: +(performance.now() - trans.t0).toFixed(1), warmFrames: trans.frames, warmMaxMs: +trans.maxMs.toFixed(1), meshes: w.list.length, lastWarmMs: +ms.toFixed(1), doneAt: performance.now() };
      trans = null;
    } else w.finalFrame = false;
  }
  const tgMat = new THREE.MeshBasicMaterial({ color: '#ff2a1a', transparent: true, opacity: 0.2, depthWrite: false });
  const tgFill = new THREE.MeshBasicMaterial({ color: '#ff3a20', transparent: true, opacity: 0.34, depthWrite: false });
  const tgEdge = new THREE.MeshBasicMaterial({ color: '#ff5030', transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
  const tgLine = new THREE.LineBasicMaterial({ color: '#ff5030', transparent: true, opacity: 0.95, depthWrite: false });
  const tgGeo = {
    circle: [new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), new THREE.RingGeometry(0.94, 1.0, 64).rotateX(-Math.PI / 2)],
    line: [new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5), new THREE.EdgesGeometry(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5))],
  };
  const coneGeo = new Map();
  const coneOf = (deg) => {
    const k = Math.round(deg);
    if (!coneGeo.has(k)) {
      // a wedge around local +z (the facing), as a circle sector laid flat
      const a = THREE.MathUtils.degToRad(k);
      const flat = (g) => g.rotateX(-Math.PI / 2).rotateY(-Math.PI / 2);
      coneGeo.set(k, [flat(new THREE.CircleGeometry(1, 32, -a / 2, a)), flat(new THREE.RingGeometry(0.94, 1, 40, 1, -a / 2, a))]);
    }
    return coneGeo.get(k);
  };
  const bossMarks = createBossMarks(scene);   // wave 10 dbosses
  const tgPool = [];
  function telegraphMesh(i) {
    if (!tgPool[i]) {
      const g = new THREE.Group();
      const d = new THREE.Mesh(tgGeo.circle[0], tgMat); g.add(d);
      const f = new THREE.Mesh(tgGeo.circle[0], tgFill); f.position.y = 0.005; g.add(f);
      const e = new THREE.Mesh(tgGeo.circle[1], tgEdge); e.position.y = 0.01; g.add(e);
      const l = new THREE.LineSegments(tgGeo.line[1], tgLine); l.position.y = 0.01; g.add(l);
      g.children.forEach((m) => { m.renderOrder = 2; }); g.userData = { d, f, e, l }; scene.add(g); tgPool[i] = g;
    }
    return tgPool[i];
  }
  /** Ground warnings for casts with a telegraph (the sim's cast + the ability's area): a red circle, cone or line that
   *  fills as the cast runs. 'ground' circles sit where the cast aimed (cast.at), 'self' on the caster, 'target' on the
   *  target; a cone or a line points from the caster toward its target. */
  function drawTelegraphs(snap) {
    let n = 0;
    const abl = abilities || {};
    for (const e of snap.entities) {
      if (!e.cast || e.dead || e.zone !== state.zoneId) continue;
      const ab = abl[e.cast.ability];
      if (!ab || !ab.telegraph || !ab.area) continue;
      const self = actors.at(e.id, 'sim');   // meleeoverlap: the sim's spot (a body may be drawn a little aside), where the blow is tested
      if (!self) continue;
      const tgt = e.cast.target != null ? actors.at(e.cast.target, 'sim') : null;
      let p = self;
      if (ab.area.at === 'target' && tgt) p = tgt;
      else if (ab.area.at === 'ground') p = e.cast.at ? new THREE.Vector3(e.cast.at.x / PX, 0, e.cast.at.y / PX) : (tgt || self);
      const k = Math.max(0, Math.min(1, (snap.tick - e.cast.startTick) / Math.max(1, e.cast.endTick - e.cast.startTick)));
      const g = telegraphMesh(n++); g.visible = true;
      const { d, f, e: edge, l } = g.userData;
      const R = (ab.area.radius || 32) / PX;
      const shape = ab.telegraph === 'cone' || ab.area.shape === 'cone' ? 'cone' : ab.telegraph === 'line' || ab.area.shape === 'line' ? 'line' : 'circle';
      const yaw = tgt && shape !== 'circle' ? Math.atan2(tgt.x - self.x, tgt.z - self.z) : 0;
      g.position.set(p.x, groundY(p.x, p.z) + 0.04, p.z); g.rotation.y = shape === 'circle' ? 0 : yaw;
      if (shape === 'line') {
        const wd = (ab.area.width || 16) / PX;
        d.geometry = tgGeo.line[0]; f.geometry = tgGeo.line[0];
        d.scale.set(wd, 1, R); f.scale.set(wd, 1, Math.max(0.02, k) * R); edge.visible = false; l.visible = true; l.scale.set(wd, 1, R);
      } else {
        const [fillG, ringG] = shape === 'cone' ? coneOf(ab.area.angle || 90) : tgGeo.circle;
        d.geometry = fillG; f.geometry = fillG; edge.geometry = ringG; edge.visible = true; l.visible = false;
        d.scale.setScalar(R); edge.scale.setScalar(R); f.scale.setScalar(Math.max(0.02, k) * R);
      }
    }
    for (let i = n; i < tgPool.length; i++) tgPool[i].visible = false;
    dev.telegraphs = n;
  }
  const labelCache = new Map();
  function labelText(text, color) {
    const k = text + color;
    if (!labelCache.has(k)) {
      const w = Math.max(8, font.measure(text) + 4), h = font.lineHeight + 4;
      const [c, g] = canvas2d(w, h);
      font.draw(g, text, 2, 2, { color, outline: '#0a0810' });
      labelCache.set(k, { c, w, h });
    }
    return labelCache.get(k);
  }
  // wave 10 draid: on a phone the top row of buttons covers the HUD's top 30 px; a door label near the top drops under it
  const DOOR_LABEL_TOP_TOUCH = 30;
  /** "<name>" over "Dungeon, levels 10 to 12" above each door on the world within reach (HUD layer, under the HUD). */
  function drawDoorLabels() {
    const zone = zones[state.zoneId];
    if (!font || !zone || !zone.doors || !shown) return;
    for (const d of doorMouths(zone)) {
      const x = d.x + (d.w || 1) / 2, z = d.y + (d.face === 'n' ? (d.h || 1) : 0);
      if (Math.hypot(x - focus.x, z - focus.z) > 28) continue;
      const [dx, dy, dz] = toDev(v3.set(x, 3.1, z));
      if (dz > 1) continue;
      const hx = Math.round((dx - layout.ox) / layout.base), hy = Math.round((dy - layout.oy) / layout.base);
      if (hx < -80 || hy < -30 || hx > layout.hudW + 80 || hy > layout.hudH + 30) continue;
      const line2 = d.label || `${d.kind === 'cave' ? 'Cave' : 'Dungeon'}, levels ${d.levels[0]} to ${d.levels[1]}`;
      const t1 = labelText(d.name, 'gold'), t2 = labelText(line2, '#c8c0d8');
      const bw = Math.max(t1.w, t2.w) + 10, bh = t1.h + t2.h;
      // a door near the top edge keeps its label on screen (wave 10 draid: below a phone's top buttons); hudfix2: near a
      // side edge too (labelSpot, src/ui/layout.js)
      const { x: bx, y: by, cx } = labelSpot(hx, hy, bw, bh, layout.hudW, layout.touch ? DOOR_LABEL_TOP_TOUCH : 2);
      hctx.fillStyle = 'rgba(14,10,22,0.72)'; hctx.fillRect(bx, by, bw, bh);
      hctx.fillStyle = '#c9a24c'; hctx.fillRect(bx, by, bw, 1); hctx.fillRect(bx, by + bh - 1, bw, 1);
      hctx.drawImage(t1.c, Math.round(cx - t1.w / 2), by + 1);
      hctx.drawImage(t2.c, Math.round(cx - t2.w / 2), by + t1.h - 1);
    }
  }

  // speed lane: Settings Quality and the automatic steps (autoquality.js). Frames count only once the world is up and no
  // zone change is behind the card; the title square and the game are different views, so a switch between them (and
  // any new zone shown) starts a fresh window
  let aqScene = null, aqShown = null;
  function stepQuality(view, t) {
    if (!aqUrl && view.quality3d && aq.setting !== 'pinned') aq.set(view.quality3d);
    const sceneNow = !!view.sceneAt;
    if (sceneNow !== aqScene || shown !== aqShown) { aqScene = sceneNow; aqShown = shown; aq.reset(t); if (drs) drs.reset(t); }
    if (state.ready && shown && !trans && aqLast != null) aq.frame(t - aqLast, t);
    if (drs) {   // gfxgpu: HD dynamic resolution, fed the same frames plus the 3D draw's GPU time
      const g = gpuT ? gpuT.poll() : null;
      if (state.ready && shown && !trans && aqLast != null) drs.frame(t - aqLast, g, t);
      dev.hd = { ...hdInfo, ...drs.dev, gpuMs: gpuT ? gpuT.last : null };
    }
    aqLast = t;
    fpsShow = !!view.showFps;
    applyKnobs();
    dev.autoQ = aq.dev;
  }
  dev.pinQuality = (n) => aq.pin(n);   // drivers: hold one Quality step (autoquality.js LEVELS index), null lets go
  dev.pinHd = (sc) => { if (drs) drs.pin(sc); };   // gfxgpu: hold the HD render scale (0.7 to 1), null lets go
  let fpsShow = false, fpsT = 0, fpsN = 0, fpsTxt = '';
  function drawFps() {
    const t = performance.now();
    fpsN++;
    if (t - fpsT > 500) { fpsTxt = `${Math.round((fpsN * 1000) / (t - fpsT))} fps ${aq.knobs.name}${aq.setting === 'auto' ? ' (Auto)' : ''}`; fpsT = t; fpsN = 0; }
    if (!fpsShow || !font || !fpsTxt) return;
    const w = font.measure(fpsTxt) + 6, x = Math.floor((layout.hudW - w) / 2);
    hctx.fillStyle = 'rgba(20,16,30,0.7)'; hctx.fillRect(x, 1, w, font.lineHeight + 3);
    font.draw(hctx, fpsTxt, x + 3, 2, { color: 'gray' });
  }

  function draw(prevSnap, snap, alpha, view) {
    if (fallback) return fallback.draw(prevSnap, snap, alpha, view);
    if (state.failed) { useFallback(state.failed); return; }
    const t0 = performance.now();
    ownBar = !!view.ownLoadBar;
    layout = layoutFor(canvas.width, canvas.height, view.zoom || 1, { touch: !!view.touch, hud: view.hud || 'big', dpr: view.dpr || 1, inset: view.inset, fill: true });
    layout.worldOx = layout.wox; layout.worldOy = layout.woy;
    if (hud.width !== layout.hudW || hud.height !== layout.hudH) { [hud, hctx] = canvas2d(layout.hudW, layout.hudH); [over, octx] = canvas2d(layout.hudW, layout.hudH); }
    stepQuality(view, t0);
    sizeGl();
    const now = dev.clock != null ? dev.clock : view.time || 0;
    const dt = lastNow == null ? 0 : Math.max(0, Math.min(0.1, now - lastNow));
    lastNow = now;
    if (view.followId != null) { state.playerId = view.followId; fx2.setPlayer(view.followId); if (nums3) nums3.setPlayer(view.followId); }
    const zone = zones[view.zone];
    // into or out of a dungeon or cave: hold the swap behind the loading card until the new scene is built and warm
    // (big world, 2026-11-22: any zone change now, so a pass between two outdoor zones holds behind the card too)
    if (state.zoneId != null && keyOf(view.zone) !== keyOf(state.zoneId)) {
      const zt = state.zones.get(keyOf(view.zone));
      if (trans && trans.warm) for (const o of trans.warm.list) { o.visible = true; o.frustumCulled = o.userData.lrFC !== false; }
      trans = zt && zt.warmed ? null : { key: keyOf(view.zone), t0: performance.now(), k: 0, warm: null, frames: 0, maxMs: 0 };
      dev.zoneChange = { to: view.zone, from: state.zoneId, into: isPlace(view.zone), prebuilt: !!zt, warmedBefore: !!(zt && zt.warmed), t0: performance.now() };
      aq.reset(performance.now());   // a new place: a fresh frame-time window after a short grace
    }
    if (trans && trans.key !== keyOf(view.zone)) {                  // went somewhere else meanwhile: undo a half warm-up
      if (trans.warm) for (const o of trans.warm.list) { o.visible = true; o.frustumCulled = o.userData.lrFC !== false; }
      trans = null;
    }
    const meE0 = view.followId != null ? snap.entities.find((e) => e.id === view.followId) : null;
    // the welcome screen's scene (view.sceneAt, world px): no hero in the world yet, the camera looks at the square
    const sAt = !meE0 && view.sceneAt ? view.sceneAt : null;
    const z = zoneFor(view.zone, meE0 && meE0.zone === view.zone ? { x: Math.floor(meE0.x / PX), y: Math.floor(meE0.y / PX) } : sAt ? { x: Math.floor(sAt.x / PX), y: Math.floor(sAt.y / PX) } : null);
    if (trans && !z) {
      // still building (in time slices): the old frame stays on the WebGL canvas under the card; nothing new is drawn
      trans.k = 0.6 * (state.buildK.get(trans.key) || 0);
      state.zoneId = view.zone;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    if (trans && z && !trans.warm && dev.zoneChange && dev.zoneChange.buildMs == null) dev.zoneChange.buildMs = +(performance.now() - trans.t0).toFixed(1);
    if (z !== shown) {
      if (shown) { scene.remove(shown.group); for (const bb of shown.buildings || []) { bb.k = 0; setBuildingFade(bb.id, 0); } }
      shown = z;
      if (shown) scene.add(shown.group);
      setGroundY(shown && shown.groundY);   // bodies and ground marks stand on the ground kit's hills (flat when off)
      actors.clear(view.followId);     // the hero keeps its body across zones (no rebuild on the step through)
    }
    state.zoneId = view.zone;
    if (trans && shown && !trans.warm) warmStart(shown);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // wave 6: the creation screen or the mirror asks for its turntable (view.stage); the screen covers the world, so only it draws
    if (view.stage && view.stage.rect && !view.stage.inset) { (turntable || (turntable = createTurntable(L, { items, quality, environment: scene.environment }))).render(renderer, view.stage, layout, gl, canvas, now); dev.turntable = turntable.dev; return; }
    if (!shown) {
      renderer.setClearColor('#0b0a12'); renderer.clear();
      return;
    }
    // camera: follow the player (or the zone's arrival point before a hero exists)
    const meE = view.followId != null ? snap.entities.find((e) => e.id === view.followId) : null;
    if (meE && meE.zone === view.zone) {
      const pe = prevSnap && prevSnap.entities.find((e) => e.id === view.followId);
      const k = pe && pe.zone === meE.zone && !boarded(pe, meE) ? alpha : 1;
      focus.set(((pe ? pe.x : meE.x) + (meE.x - (pe ? pe.x : meE.x)) * k) / PX, 0, ((pe ? pe.y : meE.y) + (meE.y - (pe ? pe.y : meE.y)) * k) / PX);
    } else if (view.sceneAt) focus.set(view.sceneAt.x / PX, 0, view.sceneAt.y / PX);   // the welcome screen's scene
    else if (zone) { const ar = zone.arrival || [zone.w / 2, zone.h / 2]; focus.set(ar[0] + 0.5, 0, ar[1] + 0.5); }
    if (view.photo) { focus.x += view.photo.dx || 0; focus.z += view.photo.dz || 0; }   // wave 8 photo: the free camera's step off the hero (m)
    photoClean = !!(view.photo && view.photo.clean);
    const target = focus.clone().setY(0.9);
    const tnow = performance.now(), rdt = Math.min(0.1, Math.max(0, (tnow - camT) / 1000));
    camT = tnow;
    // the area under the camera's focus (one world: zone.regions; null in the wilds or in a single zone)
    const area = zone ? regionInfo(zone, Math.floor(focus.x), Math.floor(focus.z)) : null;
    dev.area = area ? area.id : null;
    const townWant = zone && (zone.kind === 'town' || (area && area.kind === 'town')) ? 1 : 0;
    if (camK == null) camK = townWant;
    else { camK += (townWant - camK) * (1 - Math.exp(-rdt * CAM_EASE)); if (Math.abs(townWant - camK) < 0.002) camK = townWant; }
    const ck = camK * camK * (3 - 2 * camK);
    const pitch = PITCH + (TOWN_PITCH - PITCH) * ck, distK = 1 + (TOWN_DIST - 1) * ck;
    dev.cam = { pitch: +THREE.MathUtils.radToDeg(pitch).toFixed(1), distK: +distK.toFixed(3) };
    let dist = dev.camDist || (DIST * distK * (layout.touch ? PHONE_DIST : 1)) / (view.zoom || 1);
    // big world: the flight camera (behind the bird, lower and further out, facing the way it flies) and the drivers'
    // long view (dev.camPitch / camDist / fov / camLift). Otherwise the approved north-up play camera, unchanged.
    let pitchC = pitch, bx = 0, bz = 1;
    const fv = flightView;
    if (fv) { pitchC = fv.pitch; dist = dev.camDist || fv.dist; bx = fv.back[0]; bz = fv.back[1]; target.y += fv.lift; }
    // wave 5b: the horizon camera (horizon_cam.js), an option (view.cam); never in flight or below ground
    // phones and Low quality (lite) get the shorter view and the tilt stop (horizon_cam.js H_TIER); the stop is written
    // back to the camera state so a drag cannot pull below it
    const hLite = quality.low || view.fx === 'low' || aq.knobs.lite;
    if (view.cam && view.cam.mode === 'horizon' && view.cam.lite !== hLite) { view.cam.lite = hLite; view.cam.minPitch = hLite ? H_PITCH_LITE : H_PITCH[0]; view.cam.pitch = Math.max(view.cam.pitch, view.cam.minPitch); }
    hpose = view.cam && view.cam.mode === 'horizon' && !fv && (!isPlace(view.zone) || view.replayCam) ? horizonPose(view.cam, { lite: hLite }) : null;
    dev.horizon = hpose ? { yaw: view.cam.yaw, pitch: view.cam.pitch, dist: +hpose.dist.toFixed(2), k: hpose.k, low: hpose.low, lite: hpose.lite, fogFar: +hpose.fogFar.toFixed(1), farR: hpose.farR, cullR: +hpose.cullR.toFixed(1), grassR: +hpose.grassR.toFixed(1), grass: shown && shown.kit ? shown.kit.stats || null : null } : null;
    if (hpose) {
      pitchC = hpose.pitch; dist = dev.camDist || hpose.dist; bx = -Math.sin(hpose.yaw); bz = Math.cos(hpose.yaw);
      target.y += hpose.lift + groundY(focus.x, focus.z); target.x += Math.cos(hpose.yaw) * hpose.side; target.z += Math.sin(hpose.yaw) * hpose.side;
    }
    let nearFov = 0;
    // nearcam (near_cam.js, ?cam=near): close and low out of combat, today's top-down in a fight; phones never
    if (nearCam) {
      const nbl = shown && shown.buildings; if (nearBldZ !== nbl || (nbl && nearBldN !== nbl.length)) { nearBldZ = nbl; nearBldN = nbl ? nbl.length : 0; nearRects = nbl && nbl.length ? buildingRects(nbl) : null; }   // houses only (a bush is a blocked cell too)
      const ncm = nearCam.frame({ on: true, touch: touchDev || !!layout.touch, flight: !!fv, horizon: !!hpose || !!(view.cam && view.cam.mode === 'horizon'), combat: !!(meE && meE.inCombat && !meE.dead),
        boss: !!view.bossCam, place: isPlace(view.zone), hero: meE && meE.zone === view.zone ? { x: focus.x, z: focus.z } : null, zoom: view.zoom || 1 },
        rdt, { pitch: pitchC, dist, fov: FOV, target }, { horizonPose, groundY, rects: nearRects, lite: hLite });
      dev.near = nearCam.dev;
      if (ncm) { pitchC = ncm.pitch; dist = ncm.dist; nearFov = ncm.fov; target.set(ncm.target.x, ncm.target.y, ncm.target.z); if (ncm.hpose) hpose = ncm.hpose; }
    }
    // wave 6 quest scenes (talk_cam.js): view.talk eases the camera to the talk pose and back; never in flight
    const tcm = talkCam.frame(fv ? null : view.talk, rdt, { yaw: Math.atan2(-bx, bz), pitch: pitchC, dist, target, fov: nearFov || (hpose ? hpose.fov : FOV) }, { place: isPlace(view.zone), lite: hLite || !!view.touch, groundY, horizonPose });
    if (tcm) { pitchC = tcm.pitch; dist = tcm.dist; bx = -Math.sin(tcm.yaw); bz = Math.cos(tcm.yaw); target.set(tcm.target.x, tcm.target.y, tcm.target.z); if (tcm.hpose) hpose = tcm.hpose; }
    talkHide = !!(view.talk && view.talk.hideLabels);
    if (dev.camPitch != null) pitchC = THREE.MathUtils.degToRad(dev.camPitch);
    if (dev.camLift != null) target.y += dev.camLift;
    const fov = dev.fov || (fv ? fv.fov : tcm ? tcm.fov : nearFov || (hpose ? hpose.fov : FOV));
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
    // wave 6: the boss intro card's push-in (boss_cam.js); view.bossCam null: today's camera, and the door labels show
    bossLabelsOff = !!(view.bossCam && view.bossCam.k > 0);
    if (view.bossCam && !fv) { const bf = bossFrame(view.bossCam, { tx: target.x, ty: target.y, tz: target.z, pitch: pitchC, dist, bx, bz, fov, aspect: camera.aspect, gy: groundY }); target.set(bf.tx, bf.ty, bf.tz); pitchC = bf.pitch; dist = bf.dist; }
    const hz = dist * Math.cos(pitchC);
    camera.position.set(target.x + bx * hz, target.y + dist * Math.sin(pitchC), target.z + bz * hz);
    if (hpose) camera.position.y = Math.max(camera.position.y, groundY(camera.position.x, camera.position.z) + 0.35);   // never under a hill
    camera.lookAt(target);
    if (composer && composer.hd) composer.lens(tcm ? talkCam.k : view.bossCam && !fv ? view.bossCam.k || 0 : 0, dist);   // gfxpost: depth of field in the talk and boss cameras
    // the FX kit's gentle kick on the player's own big hits and crits (Options: Screen shake off turns it off)
    // feel2: plus a short push toward the view's target on a crit (screen.punch); none with reduce motion, half on a phone
    { const mk = motionScale(view.shake === false, motionQ || !!(rmq && rmq.matches), touchDev);
      dev.kick = mk;
      const sh = mk * fx3.screen.shake; if (sh > 0.01) { camera.position.x += Math.sin(now * 83) * sh * 0.25; camera.position.y += Math.cos(now * 71) * sh * 0.2; }
      const pu = mk * fx3.screen.punch;
      if (pu > 0.005) { const dx = target.x - camera.position.x, dy = target.y - camera.position.y, dz = target.z - camera.position.z, d = Math.hypot(dx, dy, dz) || 1, k = Math.min(pu, d * 0.06) / d; camera.position.x += dx * k; camera.position.y += dy * k; camera.position.z += dz * k; } }
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    // distance culling (the one world is far bigger than any view): only the 48 m cells within reach of the focus stay
    // in the scene walk. The camera far plane ends at the fog's far end, about 70 m from the camera and less from the
    // focus; 80 m keeps every cell that can show or throw a shadow into the view
    // big world: past that reach a cell may show its cheap far version instead (zone3d.js), out to farR when the view
    // reaches that far (dev.farR: drivers' long views; flight sets its own, below)
    const farR = dev.farR != null ? dev.farR : (flightView ? flightView.farR : hpose ? hpose.farR : 0);
    // (a warm-up behind the card draws everything it uploads: the whole small place, or a big zone's first part)
    const warmR = shown.more ? 170 : 1e6;
    if (shown.kit) shown.kit.density = aq.knobs.dress;   // speed lane: the ground kit's grass and flowers thin out at the lower steps
    if (shown.kit) shown.kit.view = hpose ? { r: hpose.grassR, dx: Math.sin(hpose.yaw) * hpose.grassAhead, dz: -Math.cos(hpose.yaw) * hpose.grassAhead } : null;   // grass ahead of the hero
    dev.lod = hpose && !(trans && trans.warm) && dev.lodOff !== true ? horizonLod(hpose, camera.position) : null;   // drivers: dev.lodOff = true for an A/B
    prepass.active = !!(dev.lod && dev.lod.prepass && dev.preOff !== true && aq.knobs.prepass); prepass.plan = dev.lod; prepass.reach = dev.preReach != null ? dev.preReach : (dev.lod ? dev.lod.preR || 0 : 0); dev.pre = prepass.active ? prepass.info : null;
    // (80 m keeps every cell that can throw a shadow into the view; with the shadows and the far reach stepped down, 64)
    const reach0 = aq.knobs.lite && !aqShadow ? 64 : 80;
    if (shown.cull) dev.cells = shown.cull(focus.x, focus.z, trans && trans.warm ? warmR : (dev.cullR || (flightView ? flightView.cullR : hpose ? hpose.cullR : reach0)), farR, dev.lod, aq.knobs.dress);
    dev.far = shown.lastCull ? shown.lastCull.far : 0;
    fx3.lite = hLite;   // combat feel: Low quality and phones play the small spark size only
    // hit stop slows the drawn bodies only, never the sim (Options: "Screen shake and hit stop" Off turns it off)
    actors.viewer = view.followId != null ? view.followId : state.playerId;   // Under the Water: dive spots show to a swimmer
    actors.ground = zones[view.zone] || null;   // meleeoverlap: bodies pushed apart stay out of walls
    actors.sync(prevSnap, snap, alpha, view.zone, now, fx3.screen.hitstop > 0 && view.shake !== false ? dt * fx3.stopRate : dt, fx3, focus, hpose ? dev.actorR || hpose.actorR : (14 + 18 / (view.zoom || 1)) * distK, inView);
    if (phys) phys.step(fx3.screen.hitstop > 0 && view.shake !== false ? dt * fx3.stopRate : dt, now, { zoneKey: keyOf(view.zone), zone, group: shown && shown.group, actors: actors.list });   // phys lane
    const me = view.followId != null ? actors.get(view.followId) : null;
    rideKites(snap, view, now, rdt);
    // wave 7 world life (townlife3d.js): passing showers from the sim tick when no weather is set (?showers=0 off), and
    // the townsfolk and critters of a town near the focus, who go indoors at night and in the rain
    const shower = view.weather == null && q.get('showers') !== '0' ? showerAt(snap.tick, zone) : 0;
    const wview = shower > 0 ? { ...view, weather: { rain: shower } } : view;
    // cap 45: a zone with a dusk floor (Lampfall) is never brighter than late dusk, whatever the clock or a ?tod says
    const tview = zone && zone.duskFloor ? { ...view, tod: duskTod(dayFraction(snap, view), zone.duskFloor) } : view;
    const openSky = !!zone && !isPlaceZone(zone) && !zone.cavern && !zone.atmos;
    if (townLife && !townLife.compiled) { townLife.compiled = true; for (const o of [townLife.mesh, townLife.critterMesh]) { o.visible = true; precompile(o).catch(() => null); } }   // their shaders, once
    if (townLife) dev.life = townLife.frame({ zone: isPlace(view.zone) ? null : zone, kit: shown.kit, snap, f: dayFraction(snap, tview), rain: openSky ? weatherState(wview.weather, zone, area).rain : 0, now, focus, inView });
    // the zones next door are built in the background (one at a time) once the shown one is up, so a step through
    // a zone edge finds its neighbour ready. A dungeon or cave behind a door on the world only once the hero is near
    // that door (five small places nobody needs on the road); ?nopre=1 turns this off (drivers: the cold path)
    if (zone && !state.building.size && !trans && q2.get('nopre') !== '1') {
      for (const j of zone.joins || []) {
        if (!zones[j.to] || state.zones.has(keyOf(j.to))) continue;
        const dj = Math.hypot(j.x + (j.w || 1) / 2 - focus.x, j.y + (j.h || 1) / 2 - focus.z);
        if (isPlace(j.to) && !isPlace(view.zone) && dj > PREBUILD_R) continue;
        // an outdoor zone of its own behind a pass: only once the hero is near the pass, built out from where it lands
        if (!isPlace(j.to) && !isPlace(view.zone) && dj > PASS_PREBUILD_R) continue;
        zoneFor(j.to, { x: j.tx, y: j.ty }); break;
      }
    }
    // the wall cut (dungeon3d.js): walls south of the hero drop to a lip; shadows are not redrawn underground (no sun)
    const under = isPlace(view.zone);
    CUT.uCutOn.value = under ? 1 : 0;
    CUT.uCutZ.value = (me ? me.root.position.z : focus.z) + 0.35;
    // perf60: the welcome screen's camera box and sun stand still and nobody near it runs, so a frame that also carries a sim
    // tick (20 a second) keeps the shadow map of the frame before: the two costs no longer land in one frame
    shadowHeld = !!view.sceneAt && snap.tick !== shadowTick && !shadowHeld && !trans; shadowTick = snap.tick;
    renderer.shadowMap.autoUpdate = !under && !(zone && zone.cavern) && aqShadow !== false && !shadowHeld;   // (speed lane: off at the shadowless Quality steps)
    const tgA = view.targetId != null && view.targetId !== view.followId ? actors.get(view.targetId) : null;
    SEE.uCam.value.copy(camera.position);
    SEE.uNearR.value = hpose ? hpose.nearR : 0;   // horizon camera: lamp posts, trunks and roof corners at the lens fade out
    SEE.uFocus.value.copy(me ? me.root.position : focus).setY(hpose && hpose.seeY != null ? hpose.seeY : 1.0); SEE.uSeeR.value = me ? 3.2 : 0;
    if (tgA && tgA.e && !tgA.e.dead && tgA.kind !== 'object') { SEE.uFocus2.value.copy(tgA.root.position).setY(Math.min(1.2, tgA.height * 0.55)); SEE.uSeeR2.value = 1.9; } else SEE.uSeeR2.value = 0;
    if (photoClean) { SEE.uSeeR.value = 0; SEE.uSeeR2.value = 0; }   // wave 8 photo: no see-through hole round the hero (the shot is framed by hand)
    cutBuildings(snap, view, photoClean ? null : me, photoClean ? null : tgA, rdt);
    zoneRoots.length = 0;
    for (const c of scene.children) if (c.visible && c.name.startsWith('zone:')) zoneRoots.push(c);
    const ghostOn = seeFade === 'soft' || (seeFade !== 'dither' && !!hpose);
    if (ghostOn && !photoClean && !seeGhostP) seeGhostP = import('./see_ghost.js').then((m) => { seeGhost = m.createSeeGhost(scene, { precompile }); }, () => {});   // look4: the soft cutaway (a failed load keeps the dither)
    if (seeGhost) dev.seeGhost = seeGhost.frame({ on: ghostOn, roots: zoneRoots, see: SEE, buildings: shown && shown.buildings, cutLo: BLD_CUT.lo });
    tickWater(now); tickGround(now);
    if (shown) tickRealm3d(shown.group, snap.tick, now);
    if (shown) tickTerrace3d(shown.group, snap.tick, now);
    if (shown) tickLampfall3d(shown.group, snap, now, state.zoneId, view.followId);   // cap 45: the lamps, rings, cages, snuff rings, the soot blind
    if (shown) tickMargin3d(shown.group, snap, now, state.zoneId, view.followId);     // cap 50: the followed hero's own map (inked or drafted ground)
    if (shown) tickUnderwater3d(shown.group, now);                                     // Under the Water (only a zone with `underwater`)
    if (shown) tickMill3d(shown.group, now, snap.entities.some((e) => e.template === 'wheel_keeper' && !e.dead && e.zone === state.zoneId && e.hpMax > 0 && e.hp <= e.hpMax * 0.5));   // the Weir Works: the wheel runs fast at half
    animateLineup(now, dt);
    renderer.info.reset();
    const sky = applySky(snap, tview, zone, target, area, rdt);
    if (skyKit) dev.skyKit = skyKit.frame({ f: dayFraction(snap, tview), sky, view: wview, zone, area, now, camera, focus, hemi, sun, under: !!(zone && (isPlaceZone(zone) || zone.cavern || zone.atmos)), dev });
    if (hdLight) dev.gfxLight = hdLight.frame({ kit: skyKit, under: !!(zone && (isPlaceZone(zone) || zone.cavern || zone.atmos)), now, rdt, areaSun: dev.areaSun, view });
    if (backdrop) dev.backdrop = backdrop.frame({ zoneId: view.zone, zone, camera, kit: skyKit, under: !!(zone && (isPlaceZone(zone) || zone.cavern || zone.atmos)), fx: view.fx, now });   // scanned
    if (quality.water !== 'off') { const dm = skyKit && skyKit.objects[0] && skyKit.objects[0].visible ? skyKit.objects[0].material.uniforms : null; waterSky(dm, scene.fog, sun, hemi); dev.water = quality.water; }
    if (photo) dev.photo = photo.frame({ kit: skyKit, zoneId: view.zone, under: !!(zone && (isPlaceZone(zone) || zone.cavern || zone.atmos)), camera, composer, nearK: nearCam ? nearCam.k : 0, dist, lensBusy: !!(tcm || view.bossCam) });   // photoreal (?gfx=hd&photo=1)
    dev.realms2 = r2fx.update(snap, view.zone, actors, camera, now, focus);
    if (view.dloot) { const dl = view.dloot(); dloot3 = dloot3 || createDloot3d(scene); dloot3.sync(dl.drops, view.zone, dl.now, groundY); dev.dloot = dloot3.count; }   // wave 10 dloot
    const tg = view.targetId != null && view.targetId !== view.followId ? actors.get(view.targetId) : null;
    if (tg && tg.e && !tg.e.dead && tg.kind !== 'object' && !photoClean) {
      targetRing.visible = true;
      targetRing.position.copy(tg.root.position).setY(groundY(tg.root.position.x, tg.root.position.z) + 0.04);
      const r = Math.max(0.8, Math.min(2.2, tg.height * 0.55));
      targetRing.scale.setScalar(r * (1 + 0.06 * Math.sin(now * 6)));
      ringMat.color.set(RING_COL[tg.e.faction] || RING_COL.neutral);
      ringMat.opacity = 0.75 + 0.25 * Math.sin(now * 6);
    } else targetRing.visible = false;
    const at = (id, w) => actors.at(id, w);
    fx3.update(dt, now, at, camera);
    legend3.update(snap, alpha, { viewerId: view.followId != null ? view.followId : state.playerId, zone: view.zone }, actors, now, dt, at, (id) => fx3.hints(id));
    dev.legend = legend3.counts;
    assignLights(sky, target, me ? me.root.position : null);
    if (hdLight) hdLight.lamps({ playerPos: me ? me.root.position : null, lamps: shown && shown.lamps });
    drawTelegraphs(snap);
    dev.bossMarks = bossMarks.draw(snap.bossMarks, state.zoneId, PX, now);   // wave 10 dbosses
    if (trans && trans.warm) warmBefore();
    const tr0 = performance.now();
    lastFx = view.fx;
    if (gpuT) gpuT.begin();   // gfxgpu: the HD tier times the 3D draw on the GPU (dynamic resolution)
    if (matsHD) matsHD.tick();   // gfxmat: upgrades materials it has not seen yet (every half second; HD flag only)
    if (postOn(view.fx)) composer.render();
    else renderer.render(scene, camera);
    if (gpuT) gpuT.end();
    if (trans && trans.warm) warmAfter(tr0);
    // the Character window's doll (view.stage.inset): the real 3D hero drawn into the window's niche over the world
    if (view.stage && view.stage.rect && view.stage.inset) { (turntable || (turntable = createTurntable(L, { items, quality, environment: scene.environment }))).render(renderer, view.stage, layout, gl, canvas, now); dev.turntable = turntable.dev; }
    else if (!shown.warmed) shown.warmed = true;          // a scene drawn whole once is warm (leaving back to it is instant)
    if (!trans && dev.zoneChange && dev.zoneChange.firstFrameAt == null) { dev.zoneChange.firstFrameAt = performance.now(); dev.zoneChange.firstFrameMs = +(performance.now() - dev.zoneChange.t0).toFixed(1); dev.zoneChange.firstDrawMs = +(performance.now() - t0).toFixed(1); }

    // anchors (2D-equivalent): feet px and the north-on-the-ground height that lands on the head
    anchors.clear();
    for (const a of actors.list()) {
      const p = a.root.position;
      const [fx, fy, fz] = toDev(p);
      const head = new THREE.Vector3(p.x, p.y + a.height, p.z);
      const [hx, hy] = toDev(head);
      const g = devToGround(hx, hy);
      // (horizon camera: the ground under the head says nothing once the camera turns or looks level; a fixed 1 m = 16 px)
      const h2 = hpose ? a.height * PX : g ? Math.max(4, (p.z - g.z) * PX) : 24;
      const [rx] = toDev(v3.set(p.x + 0.45, p.y, p.z));
      anchors.set(a.id, { x: Math.round(p.x * PX), y: Math.round(p.z * PX), h: Math.round(h2), dev: { fx, fy, hx, hy, hw: Math.max(10, Math.abs(rx - fx)), z: fz }, a });
    }
    if (nums3) nums3.update(now, (id) => { const an = anchors.get(id); return an ? { x: an.x, y: an.y, h: an.h + 12 } : null; });   // numbers start above the nameplate
    else fx2.update(now, (id) => { const an = anchors.get(id); return an ? { x: an.x, y: an.y, h: an.h + 12, hand: null } : null; });

    // overlay: nameplates for the target and foes on you, then the floating numbers (HUD px, crisp at every zoom)
    octx.clearRect(0, 0, layout.hudW, layout.hudH);
    if (!photoClean) { drawPlates(snap, view); if (nums3) nums3.draw(octx, worldToHud, now); else fx2.drawNumbers(octx, worldToHud, now); }   // wave 8 photo: a clean picture
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(over, 0, 0, layout.hudW, layout.hudH, layout.ox, layout.oy, layout.hudW * layout.base, layout.hudH * layout.base);
    const ms = performance.now() - t0;
    const s = dev.stats; s.ms = ms; s.n++; s.avg += (ms - s.avg) / Math.min(s.n, 120);
    dev.info = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, actors: actors.list().length, programs: renderer.info.programs ? renderer.info.programs.length : null, geometries: renderer.info.memory.geometries, gpu: renderer.userData.gpu };
  }

  // ---- building cutaway: which buildings cover someone who must stay visible. A ray from the camera to a few points
  // on each kept body (feet, middle, head, and a little to each side, so standing beside a wall counts) is tested
  // against each building's box above the cut line.
  const cutRay = new THREE.Ray(), cutBox = new THREE.Box3(), cutHit = new THREE.Vector3(), cutP = new THREE.Vector3();
  /** Bodies that must never hide behind a roof: the hero, the target, NPCs with a quest mark. [{ p, h, pad }] */
  function keepVisible(snap, view, me, tgA) {
    const out = [];
    if (me && me.root) out.push({ p: me.root.position, h: me.height || 1.8, pad: 0.6 });
    if (tgA && tgA.root && tgA.e && !tgA.e.dead) out.push({ p: tgA.root.position, h: tgA.height || 1.7, pad: 0.4 });
    const h = snap.hud && view.followId != null ? snap.hud[view.followId] : null;
    if (h && h.npcMarkers) {
      for (const id of Object.keys(h.npcMarkers)) {
        const a = actors.get(Number(id));
        if (!a || !a.root || !a.root.visible) continue;
        v3.copy(a.root.position).project(camera);
        if (Math.abs(v3.x) > 1.05 || v3.y < -1.05 || v3.y > 1.3) continue;      // on screen only (a head may peek in at the top)
        out.push({ p: a.root.position, h: a.height || 1.7, pad: 0.3 });
      }
    }
    return out;
  }
  function covers(bb, k) {
    cutBox.min.set(bb.x0, BLD_CUT.lo, bb.z0); cutBox.max.set(bb.x0 + bb.w, bb.top, bb.z0 + bb.d);
    for (const dx of [0, -k.pad, k.pad]) {
      for (const y of [0.25, k.h * 0.55, k.h + 0.25]) {
        cutP.set(k.p.x + dx, y, k.p.z);
        cutRay.origin.copy(camera.position); cutRay.direction.copy(cutP).sub(camera.position);
        const L = cutRay.direction.length(); cutRay.direction.divideScalar(L);
        if (cutRay.intersectBox(cutBox, cutHit) && cutHit.distanceTo(camera.position) < L - 0.05) return true;
      }
    }
    return false;
  }
  function cutBuildings(snap, view, me, tgA, rdt) {
    const list = shown && shown.buildings;
    if (!list || !list.length) { flushBuildingFade(); return; }
    const keep = keepVisible(snap, view, me, tgA);
    const ease = 1 - Math.exp(-rdt * BLD_EASE);
    let n = 0;
    for (const bb of list) {
      let want = 0;
      for (const k of keep) {
        if (Math.abs(k.p.x - (bb.x0 + bb.w / 2)) > bb.w / 2 + 12 || Math.abs(k.p.z - (bb.z0 + bb.d / 2)) > bb.d / 2 + 12) continue;
        if (covers(bb, k)) { want = 1; break; }
      }
      bb.k = bb.k == null ? want : bb.k + (want - bb.k) * ease;
      if (Math.abs(want - bb.k) < 0.01) bb.k = want;
      setBuildingFade(bb.id, bb.k);
      if (bb.k > 0.5) n++;
    }
    dev.cut = n;
    flushBuildingFade();
  }

  // foedebuffs: who counts as the party for the icons under a foe's bar (you, party mates, and pets of either); reused
  const partyIds = new Set(), plateList = [], isParty = (id) => partyIds.has(id);
  function fillParty(snap, me) {
    partyIds.clear();
    if (me == null) return;
    partyIds.add(me);
    let mine = null;
    for (const e of snap.entities) if (e.id === me) { mine = e.party; break; }
    for (const e of snap.entities) if (e.kind === 'player' && mine != null && e.party === mine) partyIds.add(e.id);
    for (const e of snap.entities) if (e.owner != null && partyIds.has(e.owner)) partyIds.add(e.id);
  }
  /** The party's debuffs on a foe, small icons centred under its bar at (x, y): yours gold-edged, a mate's red, a time
   *  line under each (orange in its last 3 s), "+N" past PLATE_MAX. */
  function drawPlateDebuffs(e, x, y, tick) {
    const g = sharedIcons();
    if (!g || !g.iconScaled) return;
    const more = plateDebuffs(e.auras, isParty, view0.me, tick, plateList);
    const n = plateList.length;
    if (!n) return;
    const S = PLATE_ICON, step = S + 3, tw = more ? font.measure(`+${more}`) + 2 : 0;
    let cx = Math.round(x - (n * step - 1 + tw) / 2);
    for (const a of plateList) {
      octx.fillStyle = '#14101e'; octx.fillRect(cx, y, S + 2, S + 4);
      g.iconScaled(octx, plateIconOf(g, a), cx + 1, y + 1, S);
      octx.fillStyle = a.src === view0.me ? '#f9d77a' : '#c0453a';
      octx.fillRect(cx, y, S + 2, 1); octx.fillRect(cx, y + S + 1, S + 2, 1); octx.fillRect(cx, y, 1, S + 2); octx.fillRect(cx + S + 1, y, 1, S + 2);
      if (a.until != null) {
        const k = plateLeft(a, tick);
        octx.fillStyle = a.until - tick <= 60 ? '#ff9a3a' : '#f6f4ee'; octx.fillRect(cx + 1, y + S + 2, Math.max(1, Math.round(S * k)), 1);
      }
      if (a.stacks > 1) font.draw(octx, String(a.stacks), cx + S + 2, y + S - 7, { align: 'right', color: 'white', outline: '#14101e' });
      cx += step;
    }
    if (more) font.draw(octx, `+${more}`, cx + 1, y + 1, { color: '#f2e6c8', outline: '#14101e' });
  }
  const view0 = { me: null };
  const MIST_INK = '#cfe4ff';   // mistcue: the plate's mist words and veiled bar (the HUD's target frame uses the same ink)

  function drawPlates(snap, view) {
    if (!font) return;
    const me = view.followId;
    view0.me = me; fillParty(snap, me);
    for (const [id, an] of anchors) {
      const e = an.a.e;
      if (!e || e.dead || e.kind === 'object' || id === me) continue;
      const isTarget = id === view.targetId;
      const onMe = e.kind === 'mob' && (e.aggro === me || e.target === me);
      // Errata (the Errata Quill): a rewritten elite always shows its plate, the name struck through in red ink
      const errata = e.kind === 'mob' && e.elite ? (e.auras || []).find((x) => x.id === 'scribe_rewritten') : null;
      if (!isTarget && !onMe && e.kind !== 'player' && !errata) continue;
      const [x, y] = worldToHud(an.x, an.y - an.h - 6);
      if (x < -40 || y < -20 || x > layout.hudW + 40 || y > layout.hudH + 20) continue;
      const col = errata ? '#ff5a4a' : e.faction === 'hostile' ? '#ff8a6a' : e.kind === 'player' ? '#8fe07a' : '#ffd75a';
      if (isTarget || e.kind === 'player' || errata) font.draw(octx, e.name || '', x, y - 9, { align: 'center', color: col, outline: '#14101e' });
      if (e.kind === 'player' && e.deepMark >= 10) {   // BACKLOG 219: the Long Descent's depth mark, a small lantern left of the name (src/sim/world.js deepMark)
        const lx = Math.round(x - Math.max(16, font.measure(e.name || '')) / 2 - 8), ly = Math.round(y - 10);
        octx.fillStyle = '#14101e'; octx.fillRect(lx - 1, ly - 1, 7, 10);
        octx.fillStyle = '#4fd8c4'; octx.fillRect(lx + 1, ly, 3, 1); octx.fillRect(lx, ly + 1, 5, 6); octx.fillRect(lx + 1, ly + 7, 3, 1);
        octx.fillStyle = '#f4ffd8'; octx.fillRect(lx + 1, ly + 2, 3, 4);
      }
      if (errata) {
        const tw = Math.max(16, font.measure(e.name || '')), lh = font.lineHeight || 8;
        const sy = Math.round(y - 9 + lh / 2) - 1;
        octx.fillStyle = '#d81e28'; octx.fillRect(Math.round(x - tw / 2 - 2), sy - 1, tw + 4, 1); octx.fillRect(Math.round(x - tw / 2 - 2), sy + 1, tw + 4, 1);
        const left = errata.until != null && errata.startTick != null ? Math.max(0, Math.min(1, (errata.until - snap.tick) / Math.max(1, errata.until - errata.startTick))) : 1;
        octx.fillStyle = '#14101e'; octx.fillRect(x - 14, y + 4, 28, 3);
        octx.fillStyle = '#e0242e'; octx.fillRect(x - 13, y + 5, Math.round(26 * left), 1);
      }
      if (isTarget && e.rare) font.draw(octx, 'Rare', x, y - 18, { align: 'center', color: '#d4dce8', outline: '#14101e' });   // a rare named foe (src/data/rares.js)
      if (isTarget && e.mist) font.draw(octx, 'In the Mist', x, y - 18, { align: 'center', color: MIST_INK, outline: '#14101e' });   // mistcue: a boss waiting for its packs
      if (e.kind === 'player' && titleText(e.title)) font.draw(octx, titleText(e.title), x, y + 5, { align: 'center', color: '#d8c98a', outline: '#14101e' });   // cap 50: a friend's title under the name (src/data/titles.js)
      if (e.hpMax > 0 && (e.kind === 'mob' || e.kind === 'player')) {
        const w = 26, k = Math.max(0, Math.min(1, e.hp / e.hpMax));
        octx.fillStyle = '#14101e'; octx.fillRect(x - w / 2 - 1, y - 1, w + 2, 4);
        octx.fillStyle = e.mist ? MIST_INK : e.faction === 'hostile' ? '#e06b39' : '#8fe07a'; octx.fillRect(x - w / 2, y, Math.round(w * k), 2);   // mistcue: a pale bar in the mist
        if (e.kind === 'mob') drawPlateDebuffs(e, x, y + (errata ? 9 : 5), snap.tick);   // foedebuffs
      }
    }
  }

  function drawHud(fn) {
    if (fallback) return fallback.drawHud(fn);
    hctx.clearRect(0, 0, layout.hudW, layout.hudH);
    if (!trans && !talkHide && !photoClean && !bossLabelsOff) drawDoorLabels();   // hidden over a talk and under the boss intro card (wave 6)
    fn(hctx, layout);
    drawFps();   // Settings: the small fps readout (off by default)
    // loading line (over the title too, so the title never looks frozen while the 3D world loads)
    if ((!state.ready || !shown) && !ownBar) {   // the welcome screen draws its own bar on Continue
      const p = L.progress, k = p.total ? p.done / p.total : 0;
      const w = Math.min(220, layout.hudW - 40), x = Math.floor((layout.hudW - w) / 2), y = layout.hudH - 14;
      hctx.fillStyle = 'rgba(20,16,30,0.8)'; hctx.fillRect(x - 2, y - 11, w + 4, 16);
      hctx.fillStyle = '#4a4560'; hctx.fillRect(x, y + 1, w, 2);
      hctx.fillStyle = '#f9d77a'; hctx.fillRect(x, y + 1, Math.round(w * (state.ready ? 1 : k)), 2);
      if (font) font.draw(hctx, state.ready ? 'Building the 3D world...' : `Loading the 3D world ${Math.round(k * 100)}%`, x + w / 2, y - 9, { align: 'center', color: 'gray' });
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(hud, 0, 0, layout.hudW, layout.hudH, layout.ox, layout.oy, layout.hudW * layout.base, layout.hudH * layout.base);
  }

  function pick(devX, devY) {
    if (fallback) return fallback.pick(devX, devY);
    const pad = layout.touch ? 8 * (window.devicePixelRatio || 1) : 0;
    let best = null, self = null;
    for (const [id, an] of anchors) {
      const e = an.a.e;
      if (!e || (e.dead && e.kind === 'mob') || (an.a.body && an.a.body.type === 'object' && an.a.body.o.userData.ground)) continue;
      const d = an.dev;
      const nb = nearCam && nearCam.k > 0;   // nearcam: from above a body leans away from the screen centre, so the box spans head and feet
      const top = Math.min(d.hy, d.fy) - pad, bot = (nb ? Math.max(d.fy, d.hy) : d.fy) + Math.max(6, d.hw * 0.3) + pad;
      if (devX < (nb ? Math.min(d.fx, d.hx) : d.fx) - d.hw - pad || devX > (nb ? Math.max(d.fx, d.hx) : d.fx) + d.hw + pad || devY < top || devY > bot) continue;
      if (nearCam && nearCam.k > 0 && id === state.playerId) { self = id; continue; }   // nearcam: the hero's back stands in front of what is clicked; itself only if nothing else is there
      if (!best || d.z < best.z) best = { id, z: d.z };
    }
    return best ? best.id : self;
  }

  const api = {
    draw, drawHud,
    feed(events) {
      if (fallback) return fallback.feed(events);
      const now = dev.clock != null ? dev.clock : lastNow || 0;
      if (nums3) nums3.feed(events, now); else fx2.feed(events, now);
      fx3.feed(events, now, state.playerId, (id, w) => actors.at(id, w));
      if (phys) phys.feed(events, now, (id, w) => actors.at(id, w));   // phys lane: blows and blasts knock corpses and props
      legend3.feed(events, now, (id, w) => actors.at(id, w), (id) => { const a = actors.get(id); return a ? a.e : null; });
    },
    setPlayer(id) { state.playerId = id; fx2.setPlayer(id); if (nums3) nums3.setPlayer(id); if (fallback) fallback.setPlayer(id); },
    get layout() { return fallback ? fallback.layout : layout; },
    get camera() { return fallback ? fallback.camera : { x: camera.position.x * PX, y: camera.position.z * PX }; },
    pick,
    devToWorld(dx, dy) { return fallback ? fallback.devToWorld(dx, dy) : devToWorld(dx, dy); },
    worldToHud(wx, wy) { return fallback ? fallback.worldToHud(wx, wy) : worldToHud(wx, wy); },
    anchorOf(id) { if (fallback) return fallback.anchorOf(id); const a = anchors.get(id); return a ? { x: a.x, y: a.y, h: a.h } : null; },
    /** 3D only (drivers): device px of an entity's body centre, or null. */
    entDev(id) { const a = anchors.get(id); return a ? [a.dev.fx, (a.dev.fy + a.dev.hy) / 2] : null; },
    dev,
    is3d: true,
    get stageOk() { return !fallback; },     // wave 6: the creation screen can show the 3D hero (not after a fall back to 2D)
    /** range3d lane: what the training range's own 3D stage (range3d.js) builds its hero from; null after a fall back to 2D. */
    get kit3d() { return fallback ? null : { L, items, quality }; },
    get ready() { return !fallback && state.ready && !trans && !!shown && shown === state.zones.get(keyOf(state.zoneId)); },
    get loading() { return fallback ? fallback.loading : (state.ready && shown ? 0 : 1); },
    /** The zone swap behind the loading card (src/ui/loading.js): { to, k: 0..1, ready }. */
    get zoneLoad() {
      if (fallback) return fallback.zoneLoad;
      if (trans) return { to: trans.key, k: trans.k, ready: false };
      const k = keyOf(state.zoneId);
      return { to: k, k: 1, ready: !!shown && shown === state.zones.get(k) };
    },
    /** Is this zone's scene built and drawn before (a step into it needs no card)? */
    zoneReady(id) { if (fallback) return true; const z = state.zones.get(keyOf(id)); return !!(z && z.warmed); },
    get progress() { return { ...L.progress, ready: state.ready, zone: !!shown, failed: state.failed ? String(state.failed) : null }; },
    get fxCounts() { return fx3.counts; },
    get gpu() { return renderer.userData.gpu; },
    /** Frame timing probe like the mockups' render.py: renders n frames back to back and reads a pixel each. */
    measure(n = 30) {
      const g = renderer.getContext(), px = new Uint8Array(4), t = performance.now();
      for (let i = 0; i < n; i++) { if (postOn(lastFx)) composer.render(); else renderer.render(scene, camera); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); }
      const per = (performance.now() - t) / n;
      return { uncappedMs: +per.toFixed(2), uncappedFps: +(1000 / per).toFixed(1), calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, size: [gl.width, gl.height], quality, autoQ: aq.dev };
    },
    /** wave 8 photo: the 3D picture as it is now, drawn once more and copied to a 2D canvas (never the HUD). */
    capture() {
      if (fallback || !shown) return null;
      if (postOn(lastFx)) composer.render(); else renderer.render(scene, camera);
      const c = document.createElement('canvas'); c.width = gl.width; c.height = gl.height;
      c.getContext('2d').drawImage(gl, 0, 0);
      return c;
    },
    invalidate(zoneId) { const z = state.zones.get(keyOf(zoneId)); if (z) { z.dispose(); state.zones.delete(keyOf(zoneId)); } },
  };
  return api;
}
