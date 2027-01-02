// heroart2 (2026-12-28): the bought Quaternius packs (Universal Base Characters [Source], Universal Animation Library 2
// [Source], CC0 1.0) behind ?gfx=hd&heroart=pack, desktop only. src/render3d/heroart/pack_rules.js (pure rules),
// heroart/pack.js (loads the pack, joins its clips), hero.js / actors.js hooks, assets3d/heroart_pack/.
//   1. the wiring: no static import; the dynamic import sits behind gfxHD(), the flag and not-a-phone; flag off: null
//   2. the switch (packWanted and hero.js's own test agree) and the pure rules (hair, idle, work, retime)
//   3. the files: budgets, the same 65-joint rig as the game's bodies, every texture there, the license rows
//   4. the clips: library 2 joins the game's library, the game's own cuts stay (PACK_CLIPS is empty: the library's
//      sword cuts did not fit, 12/29); the re-make mechanism keeps a game clip's length, flags and contact time
//   5. the whole hero pipeline in its own process (tools/heroart_pack/pipeline_check.mjs): every class and look
//      assembles and dresses on the pack bodies with the same weapons, shields, books, helms and capes as today
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { assert, eq } from './_helpers.mjs';
import { packWanted, PACK_BASES, PACK_CLIPS, PACK_HAIR, PACK_CLIP_FILE, PACK_DIR, packSpec, packIdle, packWork, hairUrl, retimeAt, retimePairs } from '../../src/render3d/heroart/pack_rules.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const A3 = path.join(ROOT, 'assets3d');
function glbJson(rel) {
  const b = fs.readFileSync(path.join(A3, rel));
  eq(b.readUInt32LE(0), 0x46546c67, `${rel}: a glb`);
  return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8'));
}
const tris = (j) => (j.meshes || []).reduce((s, m) => s + m.primitives.reduce((t, p) => t + (p.indices != null ? j.accessors[p.indices].count / 3 : 0), 0), 0);
const jointNames = (j) => (j.skins && j.skins[0] ? j.skins[0].joints.map((i) => j.nodes[i].name) : []);
const PACK_FILES = () => fs.readdirSync(path.join(A3, 'heroart_pack'), { recursive: true }).map((p) => p.replace(/\\/g, '/')).filter((p) => /\.(glb|webp)$/.test(p));

let pipe = null;
function pipeline() {
  if (pipe) return pipe;
  const run = (args) => {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'heroart_pack', 'pipeline_check.mjs'), ...args], { cwd: ROOT, encoding: 'utf8', timeout: 150000, windowsHide: true });
    const m = /PACK_PIPELINE: (.*)/.exec(r.stdout || '');
    assert(m, `pipeline_check ${args.join(' ')}: no PACK_PIPELINE line (status ${r.status}) ${(r.stderr || '').slice(0, 400)}`);
    return JSON.parse(m[1]);
  };
  pipe = { pack: run([]), base: run(['--base']) };
  return pipe;
}

export const tests = [
  { name: 'heroart pack: loads only behind ?gfx=hd&heroart=pack on a desktop (no static import; flag off: the same chain as before)', fn() {
    for (const f of ['src/render3d/hero.js', 'src/render3d/actors.js', 'src/render3d/gear.js', 'src/render3d/renderer3d.js', 'src/main.js']) {
      assert(!/^import[^;]*heroart\/pack/m.test(src(f)), `${f}: no static import of the pack`);
    }
    const h = src('src/render3d/hero.js');
    assert(/!gfxHD\(\) \|\| !\/\(\^\|\[\?&\]\)heroart=\(\[\^&\]\*,\)\?pack\(,\|&\|\$\)\/\.test\(location\.search\)\) return null;/.test(h), 'the module is asked for only with gfx HD and the pack word');
    assert(/matchMedia\('\(pointer: coarse\)'\)\.matches\) return null;\s*\/\/ phones: never/.test(h), 'never on a phone');
    assert(/return import\('\.\/heroart\/pack\.js'\)\.catch\(/.test(h), 'a dynamic import, a failed load is no pack');
    assert(/const pack = PACK \? await PACK\.then\(\(m\) => \(m \? m\.packFor\(L\) : null\)\) : null;/.test(h), 'flag off: no await on anything new');
    assert(/const B = \(pack \? pack\.bases : BASES\)\[spec\.base \|\| 'male'\];/.test(h) && /pack \? pack\.lib : L\.clips\(\)/.test(h), 'flag off: the game\'s bodies and clips');
    const a = src('src/render3d/actors.js');
    assert(/const pk = b\.ch\.lib && b\.ch\.lib\.pack;/.test(a), 'actors read the pack off the body\'s own library (null with the flag off)');
    eq((a.match(/\(pk && pk\.work\(e\)\) \|\| workClip\(e\)/g) || []).length, 2, 'both work-clip calls fall back to the game\'s own');
    assert(/\(pk && pk\.idle\(b\.spec\)\) \|\| 'Idle_Loop'/.test(a), 'the townsfolk idle falls back to the game\'s own');
    assert(!/heroart_pack/.test(src('assets3d/manifest.json')), 'nothing of the pack is in the preload manifest');
    assert(!/heroart=pack|packWanted/.test(src('src/render3d/heroart/rules.js')), 'heroart\'s own switches are untouched (the pack word leaves the default parts on)');
  } },
  { name: 'heroart pack: the switch (packWanted agrees with hero.js\'s own test) and the pure rules', fn() {
    const re = /(^|[?&])heroart=([^&]*,)?pack(,|&|$)/;
    const cases = ['', '?heroart=pack', '?gfx=hd&heroart=pack', '?heroart=pack&x=1', '?heroart=rim,pack', '?heroart=pack,rim', '?heroart=packs', '?heroart=0',
      '?heroart=nopack', '?xheroart=pack', '?heroart=rim', '?a=1&heroart=nocontact,pack&b=2'];
    for (const q of cases) {
      eq(packWanted(q, true, false), re.test(q), `packWanted agrees with hero.js on ${q || '(none)'}`);
      eq(packWanted(q, false, false), false, `no HD, no pack: ${q}`);
      eq(packWanted(q, true, true), false, `a phone, no pack: ${q}`);
    }
    // hair: a hashed townsperson draws from the wider pool, stable; a named look and a hero come back untouched
    const npc = { kind: 'npc', sig: 'npc:townsfolk_c', base: 'male', hair: 'Hair_SimpleParted', beard: 'Hair_Beard' };
    const a = packSpec(npc, false), b = packSpec({ ...npc }, false);
    assert(PACK_HAIR.male.includes(a.hair) && PACK_HAIR.face.includes(a.beard), 'from the pools');
    eq(JSON.stringify(a), JSON.stringify(b), 'stable');
    assert(packSpec(npc, true) === npc, 'a hand-made look stays');
    const hero = { kind: 'hero', sig: 'x', base: 'male', hair: 'Hair_Buzzed' };
    assert(packSpec(hero, false) === hero, 'heroes keep the hair the player chose');
    eq(packSpec({ ...npc, beard: null }, false).beard, null, 'no face hair where the game gave none');
    const fem = packSpec({ kind: 'npc', sig: 'npc:x', base: 'female', hair: 'Hair_Long', beard: null }, false);
    assert(PACK_HAIR.female.includes(fem.hair) && fem.beard == null, 'a woman: the women\'s pool, no beard');
    for (const n of [...PACK_HAIR.male, ...PACK_HAIR.female, ...PACK_HAIR.face]) {
      const u = hairUrl(n), f = path.join(A3, u);
      assert(fs.existsSync(f), `hairstyle ${n}: ${u} exists`);
      eq(u.startsWith(PACK_DIR), PACK_HAIR.own.includes(n), `${n}: the pack's own file only for the pack's own styles`);
    }
    // idle: about one in three unarmed hashed townsfolk, never an armed or named one
    let n = 0;
    for (let i = 0; i < 300; i++) if (packIdle({ kind: 'npc', sig: 'npc:t' + i }, false)) n++;
    assert(n > 60 && n < 140, `about a third fold their arms (${n}/300)`);
    for (let i = 0; i < 30; i++) {
      eq(packIdle({ kind: 'npc', sig: 'npc:t' + i, main: { kind: 'sword' } }, false), null, 'armed: the game\'s idle');
      eq(packIdle({ kind: 'npc', sig: 'npc:t' + i }, true), null, 'named: the game\'s idle');
    }
    // work: gathering ore and herbs only
    eq(packWork({ work: { kind: 'gather', prof: 'mining' } }).name, 'Mining_Loop', 'mining');
    eq(packWork({ work: { kind: 'gather', prof: 'herbalism' } }).name, 'Farm_Harvest', 'herbalism');
    eq(packWork({ work: { kind: 'gather', prof: 'skinning' } }), null, 'skinning: as today');
    eq(packWork({ work: { kind: 'craft', prof: 'smithing' } }), null, 'crafting: as today');
    eq(packWork({}), null, 'no work');
    // retime: the library's blow lands on the game's contact, its end on the game's end
    const P = retimePairs({ hit: 0.243 }, 1.4, { dur: 0.9, hit: 0.3 });
    assert(Math.abs(retimeAt(P, 0.243) - 0.3) < 1e-9 && Math.abs(retimeAt(P, 1.4) - 0.9) < 1e-9 && retimeAt(P, 0) === 0, 'retime pairs');
    for (let t = 0; t < 1.4; t += 0.05) assert(retimeAt(P, t + 0.05) > retimeAt(P, t), 'retime is monotonic');
  } },
  { name: 'heroart pack: the files (budgets, the game\'s own rig, textures there, license rows)', fn() {
    const ref = { male: glbJsonGltf('ubc/Superhero_Male_FullBody.gltf'), female: glbJsonGltf('ubc/Superhero_Female_FullBody.gltf') };
    let total = 0;
    for (const f of PACK_FILES()) total += fs.statSync(path.join(A3, 'heroart_pack', f)).size;
    assert(total < 6000000, `the pack folder stays under 6 MB as stored (${total}); the site build packs it smaller`);
    for (const [sex, B] of Object.entries(PACK_BASES)) {
      const j = glbJson(B.url), t = tris(j), bytes = fs.statSync(path.join(A3, B.url)).size;
      assert(t <= 15000, `${B.url}: ${t} triangles (budget 15000, today's Superhero ${tris(ref[sex])})`);
      assert(bytes <= 1200000, `${B.url}: ${bytes} bytes`);
      eq(jointNames(j).join(','), jointNames(ref[sex]).join(','), `${B.url}: the game's 65-joint rig, same names and order`);
      assert(j.nodes.some((n) => n.name === B.body), `${B.url}: the body node ${B.body}`);
      for (const im of j.images || []) assert(im.uri && fs.existsSync(path.join(A3, path.posix.dirname(B.url), im.uri)), `${B.url}: image ${im.uri}`);
      assert((j.images || []).some((im) => /T_Regular_.*_Normal\.webp$/.test(im.uri)), `${B.url}: its own normal map`);
    }
    for (const n of PACK_HAIR.own) {
      const rel = hairUrl(n), j = glbJson(rel);
      assert(fs.statSync(path.join(A3, rel)).size <= 400000, `${rel}: bytes`);
      assert(jointNames(j).includes('Head') || j.nodes.some((x) => x.name === 'Head'), `${rel}: on the head bone`);
      for (const im of j.images || []) assert(fs.existsSync(path.join(A3, path.posix.dirname(rel), im.uri)), `${rel}: image ${im.uri}`);
    }
    const c = glbJson(PACK_CLIP_FILE);
    const names = (c.animations || []).map((a) => a.name);
    for (const e of Object.values(PACK_CLIPS)) for (const n of e.from) assert(names.includes(n), `${PACK_CLIP_FILE}: ${n}`);
    for (const n of ['Mining_Loop', 'Farm_Harvest', 'Idle_FoldArms_Loop']) assert(names.includes(n), `${PACK_CLIP_FILE}: ${n}`);
    const lic = src('assets3d/LICENSES.md');
    assert(/\| `heroart_pack\/` \| Universal Base Characters \[Source\] and Universal Animation Library 2 \[Source\] \(Quaternius\), bought by the owner 12\/27\/2026 \| CC0 1\.0 \|/.test(lic), 'the pack row');
    for (const f of PACK_FILES()) assert(lic.includes('`heroart_pack/' + f + '`'), `license row for heroart_pack/${f}`);
  } },
  { name: "heroart pack: the clip join (library 2 added, the game's cuts kept; a re-made clip keeps the game's length, flags, contact and grip)", async fn() {
    const { loadGltf } = await import('../../tools/outfitforge/node_gltf.mjs');
    const { decodeClips } = await import('../../src/render3d/anim_clips.js');
    const { joinPack } = await import('../../src/render3d/heroart/pack.js');
    const g = await loadGltf('assets3d/ual/UAL_clips.glb');
    let pel = null; g.scene.traverse((b) => { if (b.name === 'pelvis') pel = b; });
    const fresh = () => {
      const lib = new Map(g.animations.map((c) => [c.name, c])); lib.pelvisLen = pel.position.length();
      for (const [k, c] of decodeClips(THREE, JSON.parse(src('assets3d/anim/lr_clips.json')), lib.pelvisLen)) lib.set(k, c);
      return lib;
    };
    const p = await loadGltf('assets3d/' + PACK_CLIP_FILE);
    // as shipped: the library-2 clips join, every game clip stays exactly as it was (the sword cuts did not fit, 12/29)
    eq(Object.keys(PACK_CLIPS).length, 0, 'no game clip is re-made today');
    const lib = fresh(), before = new Map([...lib]);
    joinPack(lib, p.animations);
    for (const [k, c] of before) assert(lib.get(k) === c, `${k}: untouched`);
    for (const n of ['Mining_Loop', 'Farm_Harvest', 'Idle_FoldArms_Loop']) assert(lib.get(n), `${n} joined`);
    // the mechanism, on a stand-in entry: a re-made clip keeps the game's length, events, flags, bones and grip
    const lib2 = fresh(), b2 = new Map([...lib2]);
    joinPack(lib2, p.animations, { LR_Sword_Slash: { from: ['Mining_Loop'], hit: 0.09 } });
    const a = b2.get('LR_Sword_Slash'), b = lib2.get('LR_Sword_Slash');
    assert(a && b && a !== b, 're-made');
    eq(b.duration, a.duration, 'the game\'s length');
    eq(JSON.stringify(b.userData.ev), JSON.stringify(a.userData.ev), `the game's events (contact ${a.userData.ev && a.userData.ev.hit})`);
    eq(b.userData.lr, true, 'still a clip-layer clip'); eq(b.userData.mask, a.userData.mask, 'mask'); eq(b.userData.pack, 'Mining_Loop', 'says where it came from');
    const own = new Set(a.tracks.map((t) => t.name));
    assert(b.tracks.every((t) => own.has(t.name)), 'only the bones the game\'s clip moves');
    for (const t of a.tracks.filter((t) => /^(index|middle|ring|pinky|thumb)_/.test(t.name))) assert(b.tracks.includes(t), `the game's own grip (${t.name})`);
    for (const t of b.tracks) { assert(t.times[t.times.length - 1] <= a.duration + 1e-4, `${t.name}: inside the clip`); for (const v of t.values) assert(Number.isFinite(v), 'finite'); }
  } },
  { name: 'heroart pack: every class and look, townsfolk too, build on the pack bodies with the same gear as today (own process)', fn() {
    const { pack, base } = pipeline();
    eq(pack.errors.length, 0, `pack pipeline errors: ${pack.errors.join(' | ')}`);
    eq(base.errors.length, 0, `base pipeline errors: ${base.errors.join(' | ')}`);
    eq(pack.swapped.join(','), Object.keys(PACK_CLIPS).join(','), 'the cuts swapped');
    eq(pack.heroes.length, base.heroes.length, 'the same heroes');
    pack.heroes.forEach((h, i) => {
      const o = base.heroes[i], k = `${h.cls}/${h.look}/${h.gear}`;
      eq(h.body, 1, `${k}: one pack body`);
      eq(JSON.stringify(h.held), JSON.stringify(o.held), `${k}: the same things in hand, on the arm, on the back and on the head`);
      eq(h.cape, o.cape, `${k}: cape`); eq(h.helm, o.helm, `${k}: helm`); eq(h.main, o.main, `${k}: weapon`); eq(h.off, o.off, `${k}: off hand`);
      eq(h.outfit, o.outfit, `${k}: outfit pieces`);
      assert(h.tris <= o.tris * 1.12 + 500, `${k}: triangles ${h.tris} vs ${o.tris}`);
    });
    pack.npcs.forEach((n, i) => {
      const o = base.npcs[i];
      eq(n.body, 1, `${n.t}: one pack body`);
      eq(JSON.stringify(n.held), JSON.stringify(o.held), `${n.t}: the same things in hand`);
      assert(n.tris <= o.tris * 1.12 + 500, `${n.t}: triangles ${n.tris} vs ${o.tris}`);
    });
    // four heroes and twelve townsfolk: the scene's body triangles stay where they are today
    const mean = (l) => l.reduce((s, x) => s + x.tris, 0) / l.length;
    const scene = (r) => 4 * mean(r.heroes) + 12 * mean(r.npcs);
    assert(scene(pack) <= scene(base) * 1.05, `4 heroes + 12 townsfolk: ${Math.round(scene(pack))} vs ${Math.round(scene(base))} triangles`);
    // the blows: the game's own cuts on the pack bodies, the sword hand at its fastest where it is today
    for (const n of ['LR_Sword_Slash', 'LR_Sword_Backhand']) {
      const c = pack.clips[n], o = base.clips[n];
      assert(c && o && c.pack == null && Math.abs(c.peak - o.peak) <= 0.02, `${n}: the blow at ${c && c.peak} s (today ${o && o.peak} s, contact ${o && o.hit} s)`);
    }
  } },
];

function glbJsonGltf(rel) { return JSON.parse(fs.readFileSync(path.join(A3, rel), 'utf8')); }
