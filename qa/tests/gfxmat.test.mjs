// gfxmat (2026-12-24): the HD material tier. texforge (tools/texforge) makes tileable PBR sets into assets3d/tex_hd/;
// src/render3d/materials_hd.js maps the game's surfaces and gear to them, ONLY behind the HD flag (gfx_flag.js).
//   1. the flag file is the shared one, byte for byte, and off in node; renderer3d.js never imports the layer statically
//   2. the pack: every set the tool knows ships, every file listed is there, the pack is within its 50 MB budget (GFX_BRIEF.md: gfxmat's share, CC0 included), the
//      normal and ORM conventions are written down, every set has colour, normal, ORM and height
//   3. the rule table: what the layer does with the kinds of material the game has (kit, code-built, gear, glows)
//   4. textures.js tags its canvas textures (no drawing change), the size pick
//   5. the shader layer lands in every mode on both three shaders, chains the earlier hook, extends the earlier key
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { assert, eq } from './_helpers.mjs';
import { gfxHD } from '../../src/render3d/gfx_flag.js';
import { classifyMaterial, pickSize, patchShader } from '../../src/render3d/materials_hd.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const HD = path.join(ROOT, 'assets3d', 'tex_hd');
const FLAG = `// HD graphics flag (gfx lanes, 2026-12-24). On with ?gfx=hd, or localStorage lr_gfx = 'hd'.
export function gfxHD() {
  try {
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('gfx') === 'hd') return true;
    if (typeof localStorage !== 'undefined' && localStorage.getItem('lr_gfx') === 'hd') return true;
  } catch (e) { /* no storage */ }
  return false;
}
`;
const std = (o) => new THREE.MeshStandardMaterial(o);

export const tests = [
  { name: 'gfxmat: the shared HD flag, off by default; the layer loads only behind it', fn() {
    eq(src('src/render3d/gfx_flag.js').replace(/\r\n/g, '\n'), FLAG, 'gfx_flag.js is the brief\'s file exactly');
    eq(gfxHD(), false, 'off in node (no location, no storage)');
    const r = src('src/render3d/renderer3d.js');
    assert(!/^import[^;]*materials_hd/m.test(r), 'no static import of materials_hd.js');
    assert(/if \(gfxHD\(\)(?: && !GPU)?\) import\('\.\/materials_hd\.js'\)/.test(r), 'the dynamic import sits behind gfxHD() (gfxwebgpu: and the WebGL path)');
    assert(/if \(matsHD\) matsHD\.tick\(\)/.test(r), 'the per-frame hook is a null check when off');
  } },
  { name: 'gfxmat: the pack ships every set (texforge, and the scanned CC0 stand-ins with credits), within 50 MB', fn() {
    const man = JSON.parse(fs.readFileSync(path.join(HD, 'manifest.json'), 'utf8'));
    const want = ['stone', 'cobble', 'dirt', 'grass_ground', 'sand', 'planks', 'bark', 'plaster', 'roof_tile', 'brick',
      'iron', 'steel', 'gold', 'leather', 'wood', 'cloth_linen', 'cloth_wool', 'skin'];
    for (const s of want) assert(man.sets[s], `set ${s} in the manifest`);
    let bytes = 0;
    for (const [s, e] of Object.entries(man.sets)) {
      assert(e.tile_m > 0 && e.depth_m > 0 && Array.isArray(e.meanLinear) && e.meanLinear.length === 3, `${s}: tile, depth, mean colour`);
      assert(e.sizes['1024'], `${s}: a 1K size`);
      for (const [N, z] of Object.entries(e.sizes)) {
        for (const k of ['c', 'n', 'orm', 'h']) {
          const f = z.files[k];
          assert(f && fs.existsSync(path.join(HD, f.file)), `${s} ${N} ${k}: file there`);
          eq(fs.statSync(path.join(HD, f.file)).size, f.bytes, `${s} ${N} ${k}: bytes as listed`);
          assert(f.file.endsWith('.webp'), `${s} ${N} ${k}: WebP`);
          bytes += f.bytes;
        }
        assert(z.seam <= 1.05, `${s} ${N}: tiles without a seam (${z.seam})`);
      }
    }
    // the garment shader's HD detail packs (RGBA, the outfit/tex.js format)
    for (const k of ['cloth', 'quilt', 'leather', 'mail', 'plate', 'fur']) {
      const f = man.outfit && man.outfit.kinds[k];
      assert(f && fs.existsSync(path.join(HD, f.file)) && fs.statSync(path.join(HD, f.file)).size === f.bytes, `outfit ${k}: file there, bytes as listed`);
      assert(f.seam <= 1.05, `outfit ${k}: tiles`);
      bytes += f.bytes;
    }
    // scanned CC0 stand-ins (tools/texforge/cc0_fetch.py + texforge.py cc0): WebP only, under cc0/polyhaven/<asset>/,
    // each named in cc0/CREDITS.md with its page and licence
    const listed = new Set(['manifest.json', ...Object.values(man.outfit.kinds).map((f) => f.file)]);
    const cc = Object.entries(man.sets).filter(([, e]) => e.cc0);
    if (cc.length) {
      const cr = fs.readFileSync(path.join(HD, 'cc0', 'CREDITS.md'), 'utf8');
      listed.add('cc0/CREDITS.md');
      bytes += fs.statSync(path.join(HD, 'cc0', 'CREDITS.md')).size;
      for (const [s, e] of cc) {
        const c = e.cc0;
        eq(c.source, 'polyhaven', `${s}: CC0 from Poly Haven`); eq(c.license, 'CC0 1.0', `${s}: CC0`);
        assert(cr.includes(c.asset), `${s}: ${c.asset} credited`);
        assert(c.tile_m > 0 && c.sizes['1024'], `${s}: CC0 tile size and a 1K size`);
        for (const [N, z] of Object.entries(c.sizes)) for (const [k, f] of Object.entries(z.files)) {
          assert(f.file.startsWith(`cc0/polyhaven/${c.asset}/`) && f.file.endsWith('.webp'), `${s} cc0 ${N} ${k}: WebP in its asset folder`);
          eq(fs.statSync(path.join(HD, f.file)).size, f.bytes, `${s} cc0 ${N} ${k}: bytes as listed`);
          listed.add(f.file);
          bytes += f.bytes;
        }
      }
    }
    for (const e of Object.values(man.sets)) for (const z of Object.values(e.sizes)) for (const x of Object.values(z.files)) listed.add(x.file);
    const walk = (d, pre = '') => fs.readdirSync(d, { withFileTypes: true }).flatMap((x) => x.isDirectory() ? walk(path.join(d, x.name), pre + x.name + '/') : [pre + x.name]);
    // gfxint: gfxlight's 1K HDR skies share cc0/polyhaven/ and are checked by gfxlight.test.mjs, not counted in this 50 MB share
    for (const f of walk(HD)) if (!/^cc0\/polyhaven\/[^/]+\/[^/]+_1k\.hdr$/.test(f)) assert(listed.has(f), `${f}: listed (no stray files, no downloaded originals)`);
    assert(bytes <= 50e6, `pack ${(bytes / 1e6).toFixed(1)} MB within 50 MB`);
    assert(/OpenGL/.test(man.normal) && /R ambient occlusion, G roughness, B metalness/.test(man.orm), 'conventions written in the manifest');
  } },
  { name: 'gfxmat: the rule table (kit, code-built, gear, glows, the ground)', fn() {
    const c = (m, ctx) => classifyMaterial(m, ctx);
    const plaster = c(std({ name: 'MI_Plaster', map: new THREE.Texture() }));
    eq(plaster && plaster.set, 'plaster', 'kit plaster -> plaster');
    const rt = c(std({ name: 'MI_RoundTiles', map: new THREE.Texture() }));
    eq(`${rt.set}:${rt.mode}`, 'plaster:detail', "the kit's modelled roof keeps its own tiles, clay grain only");
    eq(c(std({ name: 'MI_WoodTrim', map: new THREE.Texture() })).mode, 'detail', 'a trim sheet keeps its map (detail)');
    eq(c(std({ name: 'dg_stone', color: '#7a7268', flatShading: true })).set, 'stone', 'dungeon stone');
    eq(c(std({ name: 'dg_iron', color: '#2a2420', metalness: 0.7 })).set, 'iron', 'dungeon iron');
    const skin = c(std({ name: 'MI_Regular_Male', map: new THREE.Texture() }), { skinned: true, onActor: true });
    eq(skin.set + ':' + skin.mode, 'skin:detail', 'skin: detail on its own texture');
    const steel = c(std({ color: '#b9c0c8', roughness: 0.3, metalness: 0.9 }), { onActor: true });
    eq(steel.set, 'steel', 'gear steel'); assert(steel.phys && steel.phys.clearcoat > 0, 'gear steel gets clearcoat');
    const gold = c(std({ color: '#d4a64a', roughness: 0.3, metalness: 0.9 }), { onActor: true });
    eq(gold.set, 'gold', 'gear gold'); assert(gold.phys.clearcoat >= 0.5, 'gold clearcoat');
    eq(c(std({ color: '#a06b38', roughness: 0.4, metalness: 0.8 }), { onActor: true }).set, 'gold', 'bronze rides the gold set (tinted)');
    eq(c(std({ color: '#25211f', roughness: 0.55, metalness: 0.6 })).set, 'iron', 'dark fittings: iron');
    const gem = c(std({ color: '#88ccff', emissive: '#2266ff', emissiveIntensity: 0.4, roughness: 0.25 }), { onActor: true });
    eq(gem.mode, 'phys', 'a gem on gear'); eq(gem.phys.clearcoat, 1, 'gem clearcoat');
    const wood = new THREE.Texture(); wood.userData.lrKind = 'wood';
    eq(c(std({ map: wood })).set, 'wood', 'code-built wood (textures.js tag)');
    const wool = new THREE.Texture(); wool.userData.lrKind = 'wool';
    const cape = c(std({ map: wool }), { onActor: true });
    eq(cape.set, 'cloth_wool', 'a cape'); assert(cape.phys && cape.phys.sheen > 0, 'cape sheen');
    eq(c(std({ name: 'lr_lampglass', emissive: '#ffae4a', emissiveIntensity: 1 })), null, 'lamp glass untouched');
    eq(c(std({ name: 'lr_window', color: '#ffcf8a' })), null, 'windows untouched');
    eq(c(std({ color: '#3d6f8c', transparent: true, opacity: 0.8 })), null, 'water untouched');
    const ground = std({ map: new THREE.Texture() }); ground.userData.U = {};
    eq(c(ground), null, 'the ground (lane gfxworld) untouched');
    const outfit = std({}); outfit.userData.outfit = {};
    eq(c(outfit), null, 'the outfit shader untouched');
    eq(c(new THREE.MeshBasicMaterial({ name: 'dg_flame' })), null, 'basic materials never');
    eq(c(new THREE.MeshLambertMaterial({ name: 'bw_flags' })), null, 'lambert never');
    eq(c(std({ name: 'Leaves_Pine', map: new THREE.Texture(), alphaTest: 0.5 })), null, 'leaves never');
    eq(c(std({ name: 'lr_hd_clutter', vertexColors: true, flatShading: true, roughness: 0.9 })), null, "other HD lanes' own materials never");
    const dgb = c(std({ name: 'dg_brick', map: new THREE.Texture() }));
    eq(dgb.set, 'stone', 'a textured brick wall gets stone grain, never a second brick pattern');
    eq(c(std({ name: 'crate_lid', map: new THREE.Texture() })).set, 'wood', 'a textured crate: wood grain, not a second set of boards');
  } },
  { name: 'gfxmat: the shader layer lands in every mode on the standard and the physical shader, and keeps earlier hooks', fn() {
    const marks = { tri: ['hdSetup();', 'hdTint * hdC4.rgb', 'hdO4.g * hdK.y', 'metalnessFactor = mix', 'hdTriNormal()', 'float hdA'],
      detail: ['hdSetup();', 'hdC4.rgb * hdTint, hdK.z', 'hdO4.g / max(hdRm', 'hdTriNormal()', 'float hdA'] };
    for (const lib of ['standard', 'physical']) for (const mode of ['tri', 'detail']) for (const bump of [false, true]) for (const world of [true, false]) {
      const m = new THREE.MeshStandardMaterial();
      let earlier = 0;
      m.onBeforeCompile = () => { earlier++; };
      m.customProgramCacheKey = () => 'earlier';
      patchShader(m, { hdC: { value: null } }, { mode, world, bump });
      const sh = { uniforms: {}, vertexShader: THREE.ShaderLib[lib].vertexShader, fragmentShader: THREE.ShaderLib[lib].fragmentShader };
      m.onBeforeCompile(sh);
      const tag = `${lib} ${mode} ${world ? 'world' : 'object'} ${bump ? 'bump' : 'normal'}`;
      eq(earlier, 1, `${tag}: the earlier hook still runs`);
      assert(sh.uniforms.hdC, `${tag}: uniforms`);
      assert(sh.vertexShader.includes(world ? 'vHdP = (hdM * vec4(position' : 'vHdP = position;'), `${tag}: vertex varyings`);
      for (const k of marks[mode].filter((x) => !(bump && x === 'hdTriNormal()'))) assert(sh.fragmentShader.includes(k), `${tag}: ${k}`);
      if (bump) assert(sh.fragmentShader.includes('normal = hdBump('), `${tag}: the skinned bump`);
      assert(m.customProgramCacheKey().startsWith('earlier|lr_hd_'), `${tag}: the key extends the earlier key`);
      eq(m.onBeforeCompile.toString(), m.customProgramCacheKey(), `${tag}: the hook's text is its key (old clones)`);
    }
    // zone3d.js seeThrough / dungeon3d.js cut: the earlier key is three's default bound to the material, which reads
    // mat.onBeforeCompile.toString(); patched, that must not call back into the key forever (2026-12-24: the 3D
    // renderer fell back to 2D with the HD flag on)
    const z = new THREE.MeshStandardMaterial();
    const zPrev = z.onBeforeCompile, zKey = z.customProgramCacheKey.bind(z);
    z.onBeforeCompile = (sh, r) => { zPrev(sh, r); };
    z.customProgramCacheKey = () => zKey() + '|lr_see5';
    patchShader(z, {}, { mode: 'tri', world: true, bump: false });
    let k1, k2;
    try { k1 = z.customProgramCacheKey(); k2 = z.customProgramCacheKey(); } catch (e) { assert(false, `a default-bound earlier key recursed: ${e.message}`); }
    assert(typeof k1 === 'string' && k1.endsWith('|lr_see5|lr_hd_triWN'), `the key ends with both lanes' marks: ${String(k1).slice(-40)}`);
    eq(k1, k2, 'the key is stable');
    const ghost = new THREE.MeshStandardMaterial(); ghost.onBeforeCompile = z.onBeforeCompile;   // an old clone, default key
    assert(ghost.customProgramCacheKey().length > 0, 'an old clone with the default key reads a finite key');
  } },
  { name: 'gfxmat: textures.js tags its canvas textures; the size pick', fn() {
    const t = src('src/render3d/textures.js');
    for (const k of ['wood', 'leather', 'wool']) assert(t.includes(`userData.lrKind = '${k}'`), `${k} tagged`);
    eq(pickSize('NVIDIA GeForce RTX 2060', { maxTex: 16384 }), 2048, 'a desktop GeForce: 2K');
    eq(pickSize('Intel(R) UHD Graphics 630', { maxTex: 16384 }), 1024, 'an Intel iGPU: 1K');
    eq(pickSize('NVIDIA GeForce RTX 2060', { maxTex: 16384, touch: true }), 1024, 'touch: 1K');
    eq(pickSize('Intel(R) UHD Graphics 630', { maxTex: 16384, q: '2k' }), 2048, '?gfxtex=2k pins it');
  } },
];
