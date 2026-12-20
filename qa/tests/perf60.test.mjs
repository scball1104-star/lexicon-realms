// perf60 (2026-12-15): the frame's hidden costs stay gone. The depth prepass shows three.js the same lights as the real pass
// (else every lit material looks its program up again each frame), world matrices are worked out once a frame, the built
// scenery is out of the walk, and a hidden body places only its root.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { assert, eq } from './_helpers.mjs';
import { bodyWalk, createPrepass, PRE_LAYER } from '../../src/render3d/lod_kit.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

export const tests = [
  {
    name: 'perf60: the prepass sees every visible light, walks the matrices once, and puts the scene back',
    async fn() {
      const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
      const lamps = new THREE.Group(), sun = new THREE.DirectionalLight(), lamp = new THREE.PointLight();
      lamps.add(lamp); scene.add(sun, lamps);
      const mat = new THREE.MeshStandardMaterial(); mat.userData.lrSee = true; mat.userData.lrPre = true;
      const m = new THREE.Mesh(new THREE.BoxGeometry(), mat); m.layers.enable(PRE_LAYER); scene.add(m);
      const seen = [];
      const fake = {
        autoClear: true, autoClearDepth: true, shadowMap: { autoUpdate: true, needsUpdate: false }, info: { render: { calls: 0 } }, clear() {},
        render(s, c) { const l = []; s.traverseVisible((o) => { if (o.isLight && o.layers.test(c.layers)) l.push(o); }); seen.push({ lights: l.length, walk: s.matrixWorldAutoUpdate }); },
      };
      const pre = createPrepass(fake, scene, camera);
      pre.active = true;
      fake.render(scene, camera);
      await new Promise((r) => setTimeout(r, 0));
      seen.length = 0;
      fake.render(scene, camera);
      eq(seen.length, 2, 'the depth pass and the real pass');
      eq(seen[0].lights, 2, 'the depth pass sees both lights'); eq(seen[1].lights, 2, 'as the real pass does');
      eq(seen[0].walk, true, 'the first pass places everything'); eq(seen[1].walk, false, 'the second does not do it again');
      eq(scene.matrixWorldAutoUpdate, true, 'put back');
    },
  },
  {
    name: 'perf60: a hidden body places its root only, and every bone again the frame it shows',
    fn() {
      const scene = new THREE.Scene(), root = new THREE.Group(), bone = new THREE.Bone(), tip = new THREE.Bone();
      bone.add(tip); root.add(bone); scene.add(root); root.updateMatrixWorld = bodyWalk;
      tip.position.y = 1;
      root.position.x = 2; scene.updateMatrixWorld();
      eq(tip.matrixWorld.elements[12], 2, 'shown: the whole body follows');
      root.visible = false; root.position.x = 5; scene.updateMatrixWorld();
      eq(root.matrixWorld.elements[12], 5, 'hidden: the root follows'); eq(tip.matrixWorld.elements[12], 2, 'its bones wait');
      eq(tip.getWorldPosition(new THREE.Vector3()).x, 5, 'and anyone who asks for one still gets the true spot (a lantern\'s light)');
      root.visible = true; scene.updateMatrixWorld();
      eq(tip.matrixWorld.elements[12], 5, 'shown again without moving: placed at once');
    },
  },
  {
    name: 'perf60: the built scenery cells leave the per-frame walk',
    fn() {
      assert(/c\.g\.updateMatrixWorld = STILL;/.test(src('src/render3d/zone3d.js')), 'zone3d.js: a built cell skips the walk with its children');
      assert(/a\.root\.updateMatrixWorld = bodyWalk;/.test(src('src/render3d/actors.js')), 'actors.js: every body root uses bodyWalk');
    },
  },
  {
    name: 'perf60: the held shadow frame is the welcome screen\'s alone, never two running, never behind the loading card',
    fn() {
      assert(/shadowHeld = !!view\.sceneAt && snap\.tick !== shadowTick && !shadowHeld && !trans;/.test(src('src/render3d/renderer3d.js')), 'renderer3d.js draw');
    },
  },
];
