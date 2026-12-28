// heroart (BACKLOG 245, 2026-12-26): more lifelike bodies in the HD tier. src/render3d/heroart/ (rules.js, shaders.js,
// index.js) hooks skin, eyes, hair and a rim into the bodies' own materials and lays a contact shadow under each body,
// ONLY behind the HD flag: actors.js imports heroart/index.js dynamically when gfxHD() is on.
//   1. the wiring: no static import, the dynamic import sits behind gfxHD(), the per-frame hook is a null check
//   2. the URL switches (?heroart=0, ?heroart=no<part>) and the rule table (which material gets which look)
//   3. the shader text: three's chunks still carry the lines the hooks replace; every part lands in the real shader
//   4. the hook chains the material's own earlier hook and extends its program key; twice is once
//   5. the module in node: a hero body is hooked, its contact shadow laid, the rim follows the sun; ?heroart=0 does nothing
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { assert, eq } from './_helpers.mjs';
import { heroArtOpts, classifyActorMat, contactRadius, HA_PARTS, HA_OFF } from '../../src/render3d/heroart/rules.js';
import { litChunk, hookFragment, patchActorMat, DIFF_LINE, SPEC_LINE } from '../../src/render3d/heroart/shaders.js';
import { createHeroArt } from '../../src/render3d/heroart/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const std = (o) => new THREE.MeshStandardMaterial(o);
const FRAG = THREE.ShaderLib.physical.fragmentShader;

export const tests = [
  { name: 'heroart: loads only behind the HD flag (no static import; the frame hook is a null check)', fn() {
    const s = src('src/render3d/actors.js');
    assert(!/^import[^;]*heroart/m.test(s), 'no static import of heroart');
    assert(/gfxHD\(\) && !\(typeof matchMedia !== 'undefined' && matchMedia\('\(pointer: coarse\)'\)\.matches\)\s*\? import\('\.\/heroart\/index\.js'\)/.test(s), 'the dynamic import sits behind gfxHD(), desktop only (verify 12/27: phones loaded it)');
    assert(/\(haWait \? buildBody\(a, e\)\.then\(haHook\) : buildBody\(a, e\)\)\.then\(\(b\) => \(b && compile \?/.test(s), 'a new body is hooked before its pre-compile (no relink on first sight); flag off: the very same chain as main');
    assert(/const haHook = \(b\) => haWait\.then\(/.test(s), 'the hook waits for the module');
    assert(/if \(heroArt\) heroArt\.frame\(now\)/.test(s), 'the per-frame hook is a null check when off');
    for (const f of ['rules.js', 'shaders.js', 'index.js']) assert(!/gfx_hd\.js|materials_hd\.js/.test(src('src/render3d/heroart/' + f).split('\n').filter((l) => l.startsWith('import')).join('\n')), `${f} imports no other HD module`);
  } },
  { name: 'heroart: URL switches and the rule table', fn() {
    eq(heroArtOpts('').on, true, 'on by default (the flag decides if it loads at all)');
    eq([...heroArtOpts('').parts].join(','), HA_PARTS.filter((p) => !HA_OFF.includes(p)).join(','), 'every part but the off-by-default ones');
    eq(HA_OFF.join(','), 'atc,contact,rim', 'alpha-to-coverage hair, contact shadows and the rim are off unless named (no gain by eye; verify 12/27)');
    assert(heroArtOpts('?heroart=atc').parts.has('atc') && heroArtOpts('?heroart=atc').parts.has('skin') && !heroArtOpts('?heroart=atc').parts.has('rim'), '?heroart=atc adds it to the rest');
    eq(heroArtOpts('?heroart=0').on, false, '?heroart=0: all off');
    const p = heroArtOpts('?gfx=hd&heroart=norim').parts;
    assert(!p.has('rim') && !p.has('atc') && p.has('skin') && p.has('hair') && !p.has('contact'), 'no<part> drops only that part');
    eq(classifyActorMat(std({ name: 'MI_Superhero_Male' })), 'skin');
    eq(classifyActorMat(std({ name: 'MI_Superhero_Female' })), 'skin');
    eq(classifyActorMat(std({ name: 'MI_Eyes' })), 'eyes');
    eq(classifyActorMat(std({ name: 'MI_Hair_1' })), 'hair');
    eq(classifyActorMat(std({ name: 'MI_Peasant' })), 'rim', 'pack clothes: rim');
    const garment = std({}); garment.userData.outfit = {}; eq(classifyActorMat(garment), 'rim', 'our garments: rim');
    eq(classifyActorMat(std({ emissive: '#ffaa44', emissiveIntensity: 2 })), null, 'a lamp or rune glow: left alone');
    eq(classifyActorMat(std({ transparent: true, opacity: 0.5 })), null, 'a fade or a ghost: left alone');
    eq(classifyActorMat(std({ blending: THREE.AdditiveBlending })), null, 'additive: left alone');
    eq(classifyActorMat(new THREE.MeshBasicMaterial()), null, 'basic: never');
    eq(classifyActorMat(new THREE.MeshLambertMaterial()), null, 'lambert: never');
    const skip = std({ name: 'MI_Superhero_Male' }); skip.userData.haSkip = true; eq(classifyActorMat(skip), null, 'haSkip');
    eq(contactRadius(1.82), 1.82 * 0.24); assert(contactRadius(0.2) >= 0.3 && contactRadius(30) <= 1.6, 'radius bounds');
  } },
  { name: 'heroart: three\'s chunks carry the replaced lines; every part lands in the real shader', fn() {
    const c = THREE.ShaderChunk.lights_physical_pars_fragment;
    assert(c.includes(DIFF_LINE), 'the direct diffuse line (skin wrap)');
    assert(c.includes(SPEC_LINE), 'the direct specular line (hair strands)');
    assert(litChunk('skin').includes('lrWrap') && !litChunk('skin').includes(DIFF_LINE), 'skin: the wrap replaces the diffuse');
    assert(litChunk('hair').includes('lrS2') && litChunk('hair').includes(SPEC_LINE), 'hair: the strands add to the specular');
    eq(litChunk('rim'), null); eq(litChunk('eyes'), null);
    const skin = hookFragment(FRAG, 'skin');
    assert(skin.includes('uniform vec3 uLrRim') && skin.includes('lrWrap') && skin.includes('lrF *= lrF'), 'skin: wrap and rim');
    assert(!skin.includes('#include <lights_physical_pars_fragment>'), 'skin: the chunk is inlined');
    const hair = hookFragment(FRAG, 'hair', { atc: true });
    assert(hair.includes('lrHairShift = texture2D( map, vMapUv )') && hair.includes('lrS1') && hair.includes('diffuseColor.a *='), 'hair: strands, shift, coverage');
    assert(!hookFragment(FRAG, 'hair').includes('diffuseColor.a *='), 'hair without atc: no coverage');
    const eyes = hookFragment(FRAG, 'eyes');
    assert(eyes.includes('lrC') && eyes.includes('mix( 0.4, 1.0') && !eyes.includes('lrF *= lrF'), 'eyes: wet and dark rim, no body rim');
    const rim = hookFragment(FRAG, 'rim');
    assert(rim.includes('lrF *= lrF') && rim.includes('#include <lights_physical_pars_fragment>'), 'rim only: three\'s lighting kept');
    assert(!hookFragment(FRAG, 'rim', { rim: false }).includes('lrF *= lrF'), 'rim off');
    // verify 12/27: the rim is the surface's own albedo (dark cloth stays dark), never a hue normalised to full value,
    // and less on metal; the skin wrap is the sun's only (lamps and the moon: plain Lambert)
    assert(!rim.includes('/ lrM') && rim.includes('uLrRim * lrF * diffuseColor.rgb * ( 1.0 - 0.85 * clamp( metalnessFactor'), 'rim: albedo-scaled, less on metal');
    assert(skin.includes('uLrSunW') && skin.includes('lrW = vec3( 0.36, 0.16, 0.11 ) * uLrSss * lrSun'), 'skin: the wrap is the sun\'s, faded by it');
    eq(hookFragment(rim, 'rim'), rim, 'a second pass changes nothing');
  } },
  { name: 'heroart: the hook chains the earlier one and extends its key; once only', fn() {
    const m = std({ name: 'MI_Superhero_Male' });
    let prevRan = 0;
    m.onBeforeCompile = (sh) => { prevRan++; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n// dye'); };
    m.customProgramCacheKey = () => 'lr_dye_x';
    const U = { uLrRim: { value: new THREE.Color() }, uLrSss: { value: 1 }, uLrHair: { value: 1 }, uLrEye: { value: 1 } };
    eq(patchActorMat(m, 'skin', U), true);
    eq(patchActorMat(m, 'skin', U), false, 'a second patch is refused');
    eq(m.customProgramCacheKey(), 'lr_dye_x|lr_ha_skinR', 'key: the earlier key plus this variant');
    const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: FRAG };
    m.onBeforeCompile(sh, null);
    eq(prevRan, 1, 'the earlier hook ran');
    assert(sh.fragmentShader.includes('// dye') && sh.fragmentShader.includes('lrWrap'), 'both hooks in the text');
    assert(sh.uniforms.uLrRim === U.uLrRim, 'the shared uniforms, not a copy');
    eq(m.onBeforeCompile.toString(), m.customProgramCacheKey(), 'twins keyed on the hook text see the variant');
    const e = std({ name: 'MI_Eyes', roughness: 0.35 }); patchActorMat(e, 'eyes', U);
    assert(e.roughness <= 0.08, 'eyes: wet (low roughness)');
    eq(e.customProgramCacheKey(), '|lr_ha_eyes', 'eyes: no rim in the key');
    const h = std({ name: 'MI_Hair_1' }); patchActorMat(h, 'hair', U, { atc: true });
    eq(h.alphaToCoverage, true, 'hair with atc: alpha to coverage on'); eq(h.transparent, false, 'never sorted as transparent');
  } },
  { name: 'heroart: the module hooks a body, lays its contact shadow, follows the sun; ?heroart=0 does nothing', async fn() {
    const mk = () => {
      const scene = new THREE.Scene();
      const sun = new THREE.DirectionalLight('#fff2dc', 2.0); sun.castShadow = true; scene.add(sun);
      scene.add(new THREE.HemisphereLight('#c8d0ff', '#3a2e22', 1.0));
      const layer = new THREE.Group(); scene.add(layer);
      const o = new THREE.Group();
      const skin = std({ name: 'MI_Superhero_Male' }), cloth = std({ name: 'MI_Peasant' }), glow = std({ name: 'rune', emissive: '#fff', emissiveIntensity: 3 });
      o.add(new THREE.Mesh(new THREE.BoxGeometry(), skin), new THREE.Mesh(new THREE.BoxGeometry(), cloth), new THREE.Mesh(new THREE.BoxGeometry(), glow));
      const root = new THREE.Group(); root.position.set(3, 0.5, -2); root.add(o); layer.add(root);
      const actors = new Map([[1, { root, body: { type: 'hero', ch: { o }, height: 1.82 }, height: 1.82, e: { kind: 'player' } }],
        [2, { root: new THREE.Group(), body: { type: 'hero', ch: { o: new THREE.Group() } }, height: 1.7, e: { kind: 'npc', dead: true } }]]);
      return { scene, layer, actors, skin, cloth, glow };
    };
    const w = mk();
    const ha = createHeroArt({ scene: w.scene, layer: w.layer, actors: w.actors, search: '?gfx=hd&heroart=contact,rim' });
    ha.frame(1.0);
    eq(w.skin.userData.ha, 'skin'); eq(w.cloth.userData.ha, 'rim'); eq(w.glow.userData.ha, undefined, 'the glow left alone');
    eq(ha.dev.contact, 1, 'one contact shadow (the dead body has none)');
    const cs = w.scene.getObjectByName('heroart_contact');
    assert(cs && cs.count === 1, 'the instanced shadow is in the scene');
    const m = new THREE.Matrix4(); cs.getMatrixAt(0, m); const p = new THREE.Vector3().setFromMatrixPosition(m);
    assert(Math.abs(p.x - 3) < 1e-6 && Math.abs(p.z + 2) < 1e-6 && p.y > 0.5 && p.y < 0.62, 'under the feet (just above the ground: the HD ground hid it at 3 cm)');
    assert(ha.dev.rim > 0 && ha.dev.rim <= 0.5, `the rim follows the light, small (${ha.dev.rim})`);
    const w2 = mk();
    const off = createHeroArt({ scene: w2.scene, layer: w2.layer, actors: w2.actors, search: '?gfx=hd&heroart=0' });
    off.frame(1.0);
    eq(w2.skin.userData.ha, undefined, '?heroart=0: no material touched');
    eq(w2.scene.getObjectByName('heroart_contact'), undefined, '?heroart=0: no contact shadows');
    const w3 = mk(); const def = createHeroArt({ scene: w3.scene, layer: w3.layer, actors: w3.actors, search: '?gfx=hd' }); def.frame(1.0);
    eq(w3.skin.userData.ha, 'skin', 'default: skin hooked'); eq(w3.scene.getObjectByName('heroart_contact'), undefined, 'default: no contact shadows (off by default)');
    assert(def.uniforms.uLrSss.value > 0.99, `noon sun: full wrap (${def.uniforms.uLrSss.value})`);
    // night: the key light is the moon (weak): no wrap, a near-zero rim
    const w4 = mk(); w4.scene.children[0].intensity = 0.28; w4.scene.children[0].color.set('#8090b0');
    const night = createHeroArt({ scene: w4.scene, layer: w4.layer, actors: w4.actors, search: '?gfx=hd' }); night.frame(1.0);
    eq(night.uniforms.uLrSss.value, 0, 'night: no skin wrap (verify 12/27: faces went red under lamps)');
    assert(night.dev.rim < 0.03, `night: rim near zero (${night.dev.rim})`);
    // a new body is hooked before its pre-compile
    const w5 = mk(); const ha5 = createHeroArt({ scene: w5.scene, layer: w5.layer, actors: new Map(), search: '?gfx=hd' });
    const fo = new THREE.Group(), fm = std({ name: 'MI_Superhero_Male' }); fo.add(new THREE.Mesh(new THREE.BoxGeometry(), fm));
    const b5 = { type: 'creature', c: { o: fo } };
    eq(ha5.hookNew(b5), b5, 'hookNew hands the body on'); eq(fm.userData.ha, 'skin', 'and hooked it first');
    eq(fm.customProgramCacheKey(), '|lr_ha_skin', 'default: skin without the rim in its key');
    eq(w3.cloth.userData.ha, undefined, 'default: cloth left alone (rim off: no extra programs)');
    // the drivers' line-up: hooked, then out of the scene until its programs are compiled (fix 1, 12/28: first-sight stalls)
    const w6 = mk(); let done; const comp = []; const lu = new THREE.Group(); lu.name = 'lineup';
    const lm = std({ name: 'MI_Superhero_Female' }); lu.add(new THREE.Mesh(new THREE.BoxGeometry(), lm)); w6.scene.add(lu);
    const ha6 = createHeroArt({ scene: w6.scene, layer: w6.layer, actors: new Map(), search: '?gfx=hd', compile: (o) => { comp.push(o); return new Promise((r) => { done = r; }); } });
    ha6.frame(1.0);
    eq(lm.userData.ha, 'skin', 'line-up hooked'); eq(lu.parent, null, 'out of the scene while it compiles');
    await Promise.resolve(); await Promise.resolve(); eq(comp[0], lu, 'its programs compiled'); done();
    for (let k = 0; k < 4; k++) await Promise.resolve();
    eq(lu.parent, w6.scene, 'back once compiled'); ha6.frame(1.1); eq(lu.parent, w6.scene, 'only once');
    assert(src('src/render3d/heroart/shaders.js').includes('mix( 0.4, 1.0, lrIsSun( directLight.direction ) )'), 'hair: lamps give 0.4 of the highlight');
  } },
];
