// The HD post stack (gfxpost lane, 2026-12-24), only behind ?gfx=hd (src/render3d/gfx_flag.js). renderer3d.js loads this
// file on demand and swaps it in for the base EffectComposer; it answers the same calls (render, setSize, readBuffer,
// bloom.setSize, grade.uniforms), so the renderer's other code paths (measure, capture, precompile, the zone mood) run
// unchanged. With the flag off this file is never loaded.
//
// Pass order (linear HDR until the one tone map at the end):
//   1. scene  -> sceneRT   half float, MSAA 4x, with a depth texture (the base composer had no MSAA at all)
//   2. AO     half res: depth-only ambient obscurance, then a depth-aware blur in x and y
//   3. AO apply, full res: bilateral upsample of the AO, multiplied into the HDR colour -> hdrA
//   4. DOF    (talk and boss cameras only, eased in with the camera): hdrA -> hdrB
//   5. bloom  6-level mip chain (13-tap down with a Karis average, tent up), no threshold, low strength
//   6. final  bloom mixed in, exposure + the renderer's tone mapping (whatever gfxlight sets, read each frame), sRGB,
//             the zone mood (desat, tint), the cinematic 3D LUT (hd_lut.js, built here), vignette, dither -> ldrRT
//   7. AA     FXAA 3.11 quality over the MSAA frame -> the canvas
// The HUD, nameplates and floating numbers are drawn on the 2D game canvas above the WebGL canvas (renderer3d.js), so
// none of these passes can blur or bloom them.
//
// Dev (window.__realms.renderer.dev.hdPost): opts { ao, bloom, dof, lut, aa, msaa } can be switched live for A/B frame
// times; ?hdpost=noao,nobloom,nolut,noaa,nomsaa sets them at start, ?hdpost=dof turns the depth of field on (off by
// default until its still is approved).
import { FullScreenQuad } from '../../vendor/three/addons/postprocessing/Pass.js';
import { VERT, AO_FRAG, AO_BLUR_FRAG, AO_APPLY_FRAG, DOF_FRAG, BLOOM_DOWN_FRAG, BLOOM_UP_FRAG, FINAL_FRAG, FXAA_FRAG } from './hd_shaders.js';
import { buildLut, LUT_SIZE } from './hd_lut.js';

const LEVELS = 6;              // bloom mips: 1/2 .. 1/64
const BLOOM_STRENGTH = 0.09;   // share of the (level-averaged) glow mixed over the frame (0.05 lost the torch glow in the Barrow)
const AO = { radius: 0.9, intensity: 1.6, bias: 0.06, fadeNear: 45, fadeFar: 75 };
const DOF_MAX_PX = 11;         // at 1080 lines; scales with the frame height

export function createHdPost(THREE, renderer, scene, camera, w, h, { replaces = [], q = null } = {}) {
  for (const o of replaces) if (o && o.dispose) o.dispose();
  const off = new Set(String((q && q.get('hdpost')) || '').split(',').filter(Boolean));
  // dof: built but OFF until its talk-camera still is looked at (gfxpost done file); ?hdpost=dof turns it on
  const opts = { ao: !off.has('noao'), bloom: !off.has('nobloom'), dof: off.has('dof'), lut: !off.has('nolut'), aa: !off.has('noaa'), msaa: off.has('nomsaa') ? 0 : 4 };
  const dev = { opts, size: [w, h], lens: 0, toneMapping: null, frames: 0 };

  const HF = THREE.HalfFloatType, LIN = THREE.LinearFilter, NEAR = THREE.NearestFilter;
  const mkRT = (rw, rh, o = {}) => new THREE.WebGLRenderTarget(Math.max(1, rw), Math.max(1, rh), { type: HF, minFilter: LIN, magFilter: LIN, depthBuffer: false, ...o });
  const mat = (frag, uniforms, extra = {}) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra });
  const quad = new FullScreenQuad(null);
  const draw = (m, target) => { quad.material = m; renderer.setRenderTarget(target); quad.render(renderer); };

  // ---- the LUT (our own, built at start)
  const lut = new THREE.Data3DTexture(buildLut(LUT_SIZE), LUT_SIZE, LUT_SIZE, LUT_SIZE);
  lut.format = THREE.RGBAFormat; lut.type = THREE.UnsignedByteType;
  lut.minFilter = lut.magFilter = LIN; lut.wrapS = lut.wrapT = lut.wrapR = THREE.ClampToEdgeWrapping;
  lut.unpackAlignment = 1; lut.generateMipmaps = false; lut.needsUpdate = true;

  // ---- targets (built in setSize)
  let sceneRT = null, aoA = null, aoB = null, hdrA = null, hdrB = null, ldr = null, mips = [];
  const depthU = () => ({ tDepth: { value: null }, cameraNear: { value: 0.5 }, cameraFar: { value: 140 }, projXY: { value: new THREE.Vector2(1, 1) } });

  const aoMat = mat(AO_FRAG, { ...depthU(), fullTexel: { value: new THREE.Vector2() }, radius: { value: AO.radius }, intensity: { value: AO.intensity }, bias: { value: AO.bias }, fadeNear: { value: AO.fadeNear }, fadeFar: { value: AO.fadeFar } });
  const blurMat = mat(AO_BLUR_FRAG, { tAO: { value: null }, dir: { value: new THREE.Vector2() } });
  const applyMat = mat(AO_APPLY_FRAG, { ...depthU(), tColor: { value: null }, tAO: { value: null }, aoSize: { value: new THREE.Vector2() }, aoOn: { value: 1 } });
  const dofMat = mat(DOF_FRAG, { ...depthU(), tColor: { value: null }, texel: { value: new THREE.Vector2() }, focusZ: { value: 10 }, cocScale: { value: 1 }, maxPx: { value: 0 } });
  const downMat = mat(BLOOM_DOWN_FRAG, { tSrc: { value: null }, srcTexel: { value: new THREE.Vector2() }, karis: { value: 0 } });
  const upMat = mat(BLOOM_UP_FRAG, { tSrc: { value: null }, srcTexel: { value: new THREE.Vector2() }, spread: { value: 1 } },
    { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });
  // grade: the same uniform names as renderer3d.js's base GradeShader, so its zone mood code writes here unchanged
  const finalMat = mat(FINAL_FRAG, {
    tColor: { value: null }, tBloom: { value: null }, tLut: { value: lut }, lutOn: { value: 1 }, lutSize: { value: LUT_SIZE },
    bloomStrength: { value: BLOOM_STRENGTH }, bloomNorm: { value: 1 / LEVELS }, toneMappingExposure: { value: 1 },
    vig: { value: 1.0 }, desat: { value: 0 }, tint: { value: new THREE.Vector3(1, 1, 1) },
  });
  const aaMat = mat(FXAA_FRAG, { tDiffuse: { value: null }, texel: { value: new THREE.Vector2() }, aaOn: { value: 1 } });

  function disposeTargets() {
    for (const t of [sceneRT, aoA, aoB, hdrA, hdrB, ldr, ...mips]) if (t) { if (t.depthTexture) t.depthTexture.dispose(); t.dispose(); }
    mips = [];
  }
  let msaaBuilt = -1;
  function setSize(nw, nh) {
    w = Math.max(2, nw | 0); h = Math.max(2, nh | 0);
    disposeTargets();
    const dt = new THREE.DepthTexture(w, h); dt.type = THREE.UnsignedIntType; dt.minFilter = dt.magFilter = NEAR;
    sceneRT = mkRT(w, h, { depthBuffer: true, depthTexture: dt, samples: opts.msaa }); msaaBuilt = opts.msaa;
    const hw = Math.ceil(w / 2), hh = Math.ceil(h / 2);
    aoA = mkRT(hw, hh, { minFilter: NEAR, magFilter: NEAR }); aoB = mkRT(hw, hh, { minFilter: NEAR, magFilter: NEAR });
    hdrA = mkRT(w, h); hdrB = mkRT(w, h);
    ldr = mkRT(w, h, { type: THREE.UnsignedByteType });
    for (let i = 1; i <= LEVELS; i++) mips.push(mkRT(Math.ceil(w / (1 << i)), Math.ceil(h / (1 << i))));
    dev.size = [w, h];
    api.readBuffer = sceneRT;
  }

  // the tone map defines follow the renderer (gfxlight may change toneMapping or the exposure at run time)
  let tmKey = null;
  function syncToneMap() {
    const key = renderer.toneMapping + '|' + renderer.outputColorSpace;
    if (key === tmKey) return;
    tmKey = key;
    const d = {};
    if (THREE.ColorManagement.getTransfer(renderer.outputColorSpace) === THREE.SRGBTransfer) d.SRGB_TRANSFER = '';
    const tm = renderer.toneMapping;
    if (tm === THREE.LinearToneMapping) d.LINEAR_TONE_MAPPING = '';
    else if (tm === THREE.ReinhardToneMapping) d.REINHARD_TONE_MAPPING = '';
    else if (tm === THREE.CineonToneMapping) d.CINEON_TONE_MAPPING = '';
    else if (tm === THREE.ACESFilmicToneMapping) d.ACES_FILMIC_TONE_MAPPING = '';
    else if (tm === THREE.AgXToneMapping) d.AGX_TONE_MAPPING = '';
    else if (tm === THREE.NeutralToneMapping) d.NEUTRAL_TONE_MAPPING = '';
    finalMat.defines = d; finalMat.needsUpdate = true;
    dev.toneMapping = Object.keys(d).join(' ');
  }

  let lensK = 0, lensDist = 10, dofWarm = false;
  function setDepthU(m) {
    m.uniforms.tDepth.value = sceneRT.depthTexture;
    m.uniforms.cameraNear.value = camera.near; m.uniforms.cameraFar.value = camera.far;
    m.uniforms.projXY.value.set(camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]);
  }

  function render() {
    if (msaaBuilt !== opts.msaa) setSize(w, h);
    syncToneMap();
    const prevTarget = renderer.getRenderTarget(), prevAuto = renderer.autoClear;
    // 1. scene
    renderer.setRenderTarget(sceneRT);
    renderer.render(scene, camera);
    renderer.autoClear = false;
    const hw = aoA.width, hh = aoA.height;
    // 2. AO (half res) and its blur
    if (opts.ao) {
      setDepthU(aoMat); aoMat.uniforms.fullTexel.value.set(1 / w, 1 / h);
      draw(aoMat, aoA);
      blurMat.uniforms.tAO.value = aoA.texture; blurMat.uniforms.dir.value.set(1 / hw, 0); draw(blurMat, aoB);
      blurMat.uniforms.tAO.value = aoB.texture; blurMat.uniforms.dir.value.set(0, 1 / hh); draw(blurMat, aoA);
    }
    // 3. AO applied (also the plain copy out of the MSAA target when AO is off)
    setDepthU(applyMat);
    applyMat.uniforms.tColor.value = sceneRT.texture; applyMat.uniforms.tAO.value = aoA.texture;
    applyMat.uniforms.aoSize.value.set(hw, hh); applyMat.uniforms.aoOn.value = opts.ao ? 1 : 0;
    draw(applyMat, hdrA);
    let src = hdrA;
    // 4. depth of field (talk and boss cameras). The first frame draws it once at zero size, so its shader is compiled
    // (and any error shows) at start, not as a hitch when the first talk opens
    dev.lens = +lensK.toFixed(3);
    if (opts.dof && (lensK > 0.01 || !dofWarm)) {
      setDepthU(dofMat);
      dofMat.uniforms.tColor.value = hdrA.texture; dofMat.uniforms.texel.value.set(1 / w, 1 / h);
      dofMat.uniforms.focusZ.value = lensDist; dofMat.uniforms.cocScale.value = 1.6;
      dofMat.uniforms.maxPx.value = DOF_MAX_PX * (h / 1080) * lensK;
      draw(dofMat, hdrB);
      if (dofWarm) src = hdrB;
      dofWarm = true;
    }
    // 5. bloom
    if (opts.bloom) {
      let prev = src;
      for (let i = 0; i < LEVELS; i++) {
        downMat.uniforms.tSrc.value = prev.texture; downMat.uniforms.srcTexel.value.set(1 / prev.width, 1 / prev.height);
        downMat.uniforms.karis.value = i === 0 ? 1 : 0;
        draw(downMat, mips[i]); prev = mips[i];
      }
      for (let i = LEVELS - 1; i > 0; i--) {
        upMat.uniforms.tSrc.value = mips[i].texture; upMat.uniforms.srcTexel.value.set(1 / mips[i].width, 1 / mips[i].height);
        draw(upMat, mips[i - 1]);
      }
    }
    // 6. tone map, grade, LUT
    finalMat.uniforms.tColor.value = src.texture; finalMat.uniforms.tBloom.value = mips[0].texture;
    finalMat.uniforms.bloomStrength.value = opts.bloom ? BLOOM_STRENGTH : 0;
    finalMat.uniforms.toneMappingExposure.value = renderer.toneMappingExposure;
    finalMat.uniforms.lutOn.value = opts.lut ? 1 : 0;
    draw(finalMat, ldr);
    // 7. AA to the canvas
    aaMat.uniforms.tDiffuse.value = ldr.texture; aaMat.uniforms.texel.value.set(1 / w, 1 / h); aaMat.uniforms.aaOn.value = opts.aa ? 1 : 0;
    draw(aaMat, null);
    renderer.autoClear = prevAuto;
    renderer.setRenderTarget(prevTarget);
    dev.frames++;
  }

  const api = {
    hd: true,
    readBuffer: null,
    render,
    setSize,
    /** talk and boss cameras: k 0..1 eases the depth of field in with the camera, dist is the camera's distance to its focus (m) */
    lens(k, dist) { lensK = Math.max(0, Math.min(1, +k || 0)); if (dist > 0.1) lensDist = dist; },
    bloom: { setSize() {}, dispose() {} },   // renderer3d.js resizes the base bloom with the composer; here setSize does all
    grade: finalMat,
    dev,
    dispose() { disposeTargets(); for (const m of [aoMat, blurMat, applyMat, dofMat, downMat, upMat, finalMat, aaMat]) m.dispose(); lut.dispose(); quad.dispose(); },
  };
  setSize(w, h);
  return api;
}
