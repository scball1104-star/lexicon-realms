// Bake every AnimForge clip and write assets3d/anim/lr_clips.json (quantized, keyframe-reduced).
//
//   node tools/animforge/build.mjs [--only LR_Bow_Draw,LR_Bow_Hold] [--check]   --check: bake and report, write nothing
//
// Prints one line per clip (duration, keys, the fastest bone turn, loop seam, foot slide) and the file size, then the
// machine-read sentinel ANIMFORGE_DONE: clips=<n> bytes=<n> warn=<n>. A warning: a loop that does not close (seam over
// 0.02 rad or 2 mm), a planted clip whose feet slide over 2 cm, or a pop (one frame turning 25 rad/s past 2.5x its neighbours; a strike's contact frame is fast by design).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { buildRig } from './rig.mjs';
import { createForge, encode } from './forge.mjs';
import { ALL } from './clips/index.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const only = args.includes('--only') ? new Set(args[args.indexOf('--only') + 1].split(',')) : null;
const checkOnly = args.includes('--check');
const g = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets3d/ubc/Superhero_Male_FullBody.gltf'), 'utf8'));
const rig = buildRig(THREE, g);
const F = createForge(THREE, rig);
const defs = ALL.filter((d) => !only || only.has(d.name));
const names = new Set();
let warn = 0;
const baked = [];
for (const d of defs) {
  if (names.has(d.name)) throw new Error('duplicate clip ' + d.name);
  names.add(d.name);
  const b = F.bake(d);
  const c = b.checks, w = [];
  if (d.loop && (c.seam > 0.02 || c.seamP > 0.002)) w.push('LOOP SEAM');
  if (d.plant && c.slide > 0.02) w.push('FOOT SLIDE');
  if (c.pop > 25) w.push('POP');
  warn += w.length;
  console.log(`${d.name.padEnd(24)} ${b.dur.toFixed(2)}s ${String(b.frames.length).padStart(3)}f speed ${String(c.speed).padStart(5)} pop ${String(c.pop).padStart(5)} (${c.popAt}) seam ${c.seam} slide ${c.slide} ankle ${c.lowestAnkle} ${w.join(' ')}`);
  baked.push(b);
}
const J = encode(THREE, baked, { pelvisLen: rig.pelvisLen });
const text = JSON.stringify(J);
if (!checkOnly && !only) fs.writeFileSync(path.join(ROOT, 'assets3d/anim/lr_clips.json'), text + '\n');
console.log(`ANIMFORGE_DONE: clips=${baked.length} bytes=${text.length + 1} warn=${warn}`);
