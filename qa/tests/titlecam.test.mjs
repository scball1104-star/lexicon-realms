// titlecam (backlog 15, 2026-12-04): the welcome screen's camera keeps the menu column clear WITHOUT new models.
// look1's title camera (2026-12-01) moved the look point, so the renderer built a different set of bodies round it and the
// first load pulled extra NPC models (8.36 MB, verify_int22.md); it was held. This frame moves only the lens.
//   1. the look point (where the renderer builds bodies and scenery round) is base's: the spot plus base's photo step,
//      with or without a saved hero (the stand-in may stand elsewhere; the step takes its offset back)
//   2. the npc and foe filter is base's, and the body / scenery reach (horizon_cam.js, from the tilt) is base's, so the
//      title's npc set, and the models it fetches, equal base's
//   3. no prop within 6 m of the lens projects into the menu column (base's south-lane lamp post did, 3 m from the lens),
//      and the stand-in stands in view, right of the column, across the whole drift, desktop and phone
// The title section of src/main.js is run here as written (sliced out of the file), with small stubs round it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { assert } from './_helpers.mjs';
import { heldEquip } from '../../src/sim/hands.js';   // greatbag: main.js imports it for the stand-in's gear
import { horizonPose } from '../../src/render3d/horizon_cam.js';
import { buildContent } from '../../src/data/maps/index.js';
import WILLOWMERE from '../../src/data/maps/willowmere.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TILE = 16, PX = 16;   // main.js TILE, renderer3d.js PX: world px per tile and per m
const content = buildContent();
const corner = content.regionAt.willowmere;

// base (origin/main 4162252) title frame, as constants: spot tile, photo step per frame, camera, npc lane filter
const BASE = { tile: [21, 19], step: { title: -1.8, select: 0.3 }, cam: { yaw: 0, pitch: 11, dist: 5.5, touchDist: 5.2 } };
const baseSpot = () => ({ x: (corner[0] + BASE.tile[0]) * TILE + 8, y: (corner[1] + BASE.tile[1]) * TILE + 15 });
const baseLane = (e, at) => !(e.zone === content.worldId && (e.kind === 'npc' || e.kind === 'mob') && Math.abs(e.x - at.x) < 5 * TILE && e.y > at.y - 3 * TILE && e.y < at.y + 10 * TILE);

/** main.js's title section (TITLE_TILE .. endTitleView), run with stubs; returns frame(want, touch, nowMs, entities). */
function titleSection() {
  const m = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
  const a = m.indexOf('  const TITLE_TILE'), b = m.indexOf('  function endTitleView');
  assert(a > 0 && b > a, 'the title section is in src/main.js');
  const body = m.slice(a, b);
  const make = new Function('content', 'view', 'ui', 'TILE', 'canvas', 'heldEquip', `let titleKeep = null, snap = null, prev = null; function endTitleView() { titleKeep = null; }
${body}
return { run(s, p, nowMs) { snap = s; prev = p; return titleView(nowMs); }, TITLE_CAM };`);
  const view = {}, ui = { want: null, titleScene() { return this.want; } };
  const canvas = { width: 844, height: 390 };   // a desktop or a phone held sideways (the tall phone pose is checked by its stills)
  const sec = make(content, view, ui, TILE, canvas, heldEquip);
  return {
    TITLE_CAM: sec.TITLE_CAM,
    frame(want, touch, nowMs, entities) {
      ui.want = want; view.touch = touch;
      const s = { tick: 1, entities };
      const out = sec.run(s, s, nowMs);
      const hero = out.snap.entities.find((e) => e.id === view.followId) || null;
      // renderer3d.js: the focus is the followed body (or view.sceneAt with none) plus the photo step, in m
      const fx = (hero ? hero.x : view.sceneAt.x) / PX + view.photo.dx, fz = (hero ? hero.y : view.sceneAt.y) / PX + view.photo.dz;
      return { view: { ...view, cam: { ...view.cam }, photo: { ...view.photo } }, hero, focus: { x: fx, z: fz }, kept: out.snap.entities.filter((e) => e !== hero) };
    },
  };
}
const HERO = { id: 1, name: 'Probe', cls: 'warden', look: 0, level: 3 };
// nowMs where the drift is at -1, 0 and +1 of its swing (yaw = TC.yaw + sin(t / 9) * drift)
const DRIFT_T = [-1, -0.5, 0, 0.5, 1].map((s) => Math.asin(s) * 9 * 1000 + 9 * 2 * Math.PI * 1000 * 3);

// the npcs and foes the world places, plus a grid of stand-ins round the spot: every body the title could be handed
function bodies() {
  const z = content.zones[content.worldId], out = [];
  let id = 100;
  for (const n of z.npcs || []) out.push({ id: id++, kind: 'npc', zone: content.worldId, x: n.x * TILE + 8, y: n.y * TILE + 15, name: n.npc || n.id });
  const at = baseSpot();
  for (let dx = -14; dx <= 14; dx++) for (let dy = -14; dy <= 14; dy++) out.push({ id: id++, kind: dy % 2 ? 'npc' : 'mob', zone: content.worldId, x: at.x + dx * TILE, y: at.y + dy * TILE });
  return out;
}

/** The renderer's horizon camera for view.cam round the focus (renderer3d.js: target, side, lift, back, height). */
function lens(cam, focus, W, H, lite) {
  const hp = horizonPose({ ...cam, pitch: Math.max(cam.pitch, lite ? 10 : 3) }, { lite });
  const target = new THREE.Vector3(focus.x + Math.cos(hp.yaw) * hp.side, 0.9 + hp.lift, focus.z + Math.sin(hp.yaw) * hp.side);
  const hz = hp.dist * Math.cos(hp.pitch);
  const c = new THREE.PerspectiveCamera(hp.fov, W / H, 0.1, 500);
  c.position.set(target.x - Math.sin(hp.yaw) * hz, target.y + hp.dist * Math.sin(hp.pitch), target.z + Math.cos(hp.yaw) * hz);
  c.lookAt(target); c.updateMatrixWorld(); c.updateProjectionMatrix();
  return c;
}

// the square's props in local tiles -> m, as zone3d.js places them: [x, z, half-width, half-depth, top, kind, bottom = 0]
// (a lamp post: the pole, and the lantern on its arm 0.56 m south)
function props() {
  const out = [];
  for (const d of WILLOWMERE.decor) {
    const x = d.x + 0.5, z = d.y + 0.5;
    if (d.t === 'lamp_post') { out.push([x, z, 0.1, 0.1, 3.1, d.t]); out.push([x, z + 0.56, 0.18, 0.18, 3.0, d.t + ' lantern', 2.4]); }
    else if (/^market_stall/.test(d.t)) out.push([d.x + 1.5, z, 1.4, 0.7, 2.4, d.t]);
    else if (d.t === 'well') out.push([d.x + 1, z, 1.15, 1.15, 2.55, d.t]);
    else if (d.t === 'signboard') out.push([x, z, 0.45, 0.1, 1.6, d.t]);
    else if (d.t === 'bench') out.push([d.x + 1, z, 0.9, 0.3, 0.6, d.t]);
    else if (/^tree_/.test(d.t)) out.push([x, z, 1.2, 1.2, 5.2, d.t]);
  }
  return out;
}
/** Screen box (px) of a prop, or null when it is behind the lens or off screen. */
function box(cam, W, H, [px, pz, hw, hd, top, , bot = 0]) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, front = false;
  for (const [ox, oz] of [[-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd]]) for (const y of [bot, top]) {
    const v = new THREE.Vector3(px + ox, y, pz + oz).applyMatrix4(cam.matrixWorldInverse);
    if (v.z > -0.1) continue;
    front = true;
    v.applyMatrix4(cam.projectionMatrix);
    const sx = (v.x + 1) / 2 * W, sy = (1 - v.y) / 2 * H;
    x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
  }
  if (!front || x1 < 0 || x0 > W || y1 < 0 || y0 > H) return null;
  return [x0, y0, x1, y1];
}
const hits = (b, r) => b && b[0] < r[2] && b[2] > r[0] && b[1] < r[3] && b[3] > r[1];
// the menu column, css px (measured on the welcome screen at 1280x720 and 1600x900, and on a phone at 844x390): a first
// visit's three buttons and a returning player's Continue plus four
const VIEWS = [
  { name: 'desktop 1280', W: 1280, H: 720, touch: false, lite: false, rects: [[70, 265, 505, 420], [70, 265, 505, 557]] },
  { name: 'desktop 1600', W: 1600, H: 900, touch: false, lite: false, rects: [[70, 265, 505, 420], [70, 265, 505, 557]] },
  { name: 'phone (Low)', W: 844, H: 390, touch: true, lite: true, rects: [[21, 223, 235, 322], [21, 223, 235, 373]] },
  { name: 'phone (High)', W: 844, H: 390, touch: true, lite: false, rects: [[21, 223, 235, 322], [21, 223, 235, 373]] },
];
const NEAR = 6;   // m: a prop this close to the lens is big on screen (base's lamp post stood 3 m off)
const local = (focus) => ({ x: focus.x - corner[0], z: focus.z - corner[1] });

/** Props within NEAR m of the lens that land on the column, for one camera. */
function nearInColumn(cam, V) {
  const out = [];
  for (const p of props()) {
    const d = Math.hypot(p[0] - cam.position.x, p[1] - cam.position.z) - Math.max(p[2], p[3]);
    if (d > NEAR) continue;
    // in eight height slices: a tall thin post leans on screen, and one box round all of it would cover the corner it misses
    const bot = p[6] || 0, sl = [];
    for (let i = 0; i < 8; i++) sl.push(box(cam, V.W, V.H, [p[0], p[1], p[2], p[3], bot + (p[4] - bot) * (i + 1) / 8, p[5], bot + (p[4] - bot) * i / 8]));
    if (sl.some((b) => V.rects.some((r) => hits(b, r)))) out.push(`${p[5]} at (${p[0]}, ${p[1]}) ${d.toFixed(1)} m off`);
  }
  return out;
}

export const tests = [
  {
    name: 'titlecam: the look point is base\'s (spot plus base\'s photo step), with and without a saved hero, title and Heroes frames, desktop and phone',
    fn() {
      const S = titleSection(), at = baseSpot();
      let n = 0;
      for (const frame of ['title', 'select']) for (const hero of [null, HERO]) for (const touch of [false, true]) for (const t of DRIFT_T) {
        const f = S.frame({ hero, frame }, touch, t, []);
        const want = { x: at.x / PX + BASE.step[frame], z: at.y / PX };
        assert(Math.abs(f.focus.x - want.x) < 1e-9 && Math.abs(f.focus.z - want.z) < 1e-9,
          `${frame} hero=${!!hero} touch=${touch}: look point (${f.focus.x.toFixed(3)}, ${f.focus.z.toFixed(3)}) is not base's (${want.x.toFixed(3)}, ${want.z.toFixed(3)})`);
        assert(f.view.sceneAt.x === at.x && f.view.sceneAt.y === at.y, 'view.sceneAt is base\'s spot');
        n++;
      }
      assert(n === 40, `cases ${n}`);
    },
  },
  {
    name: 'titlecam: the title hands the renderer base\'s npcs and foes, at base\'s body and scenery reach (so base\'s models)',
    fn() {
      const S = titleSection(), at = baseSpot(), all = bodies();
      const keptBase = all.filter((e) => baseLane(e, at)).map((e) => e.id).sort((a, b) => a - b);
      for (const frame of ['title', 'select']) for (const hero of [null, HERO]) for (const touch of [false, true]) {
        const f = S.frame({ hero, frame }, touch, DRIFT_T[0], all.map((e) => ({ ...e })));
        const kept = f.kept.map((e) => e.id).sort((a, b) => a - b);
        assert(JSON.stringify(kept) === JSON.stringify(keptBase), `${frame} hero=${!!hero} touch=${touch}: ${kept.length} bodies kept, base keeps ${keptBase.length}`);
        // reach: horizonPose's body / scenery / far radii follow the tilt only; equal to base's camera at the same quality
        for (const lite of [false, true]) {
          const mine = horizonPose({ ...f.view.cam, pitch: Math.max(f.view.cam.pitch, lite ? 10 : 3) }, { lite });
          const base = horizonPose({ yaw: 0, pitch: BASE.cam.pitch, dist: touch ? BASE.cam.touchDist : BASE.cam.dist }, { lite });
          for (const k of ['actorR', 'cullR', 'farR', 'low']) assert(mine[k] === base[k], `${frame} touch=${touch} lite=${lite}: ${k} ${mine[k]} vs base ${base[k]}`);
        }
      }
      // the named townsfolk the title builds (within reach of the look point, past the filter) are base's, by name
      const focus = { x: at.x / PX + BASE.step.title, z: at.y / PX };
      for (const lite of [false, true]) {
        const R = horizonPose({ yaw: 0, pitch: 11, dist: 5.5 }, { lite }).actorR;
        const names = (fr) => fr.kept.filter((e) => e.name && Math.hypot(e.x / PX - fr.focus.x, e.y / PX - fr.focus.z) <= R).map((e) => e.name).sort();
        const mine = names(S.frame({ hero: HERO, frame: 'title' }, false, DRIFT_T[4], all.map((e) => ({ ...e }))));
        const base = all.filter((e) => e.name && baseLane(e, at) && Math.hypot(e.x / PX - focus.x, e.y / PX - focus.z) <= R).map((e) => e.name).sort();
        assert(mine.length > 5 && JSON.stringify(mine) === JSON.stringify(base), `lite=${lite}: npcs ${mine.join(',')} vs base ${base.join(',')}`);
      }
    },
  },
  {
    name: 'titlecam: no prop within 6 m of the lens on the menu column, the hero in view right of it, across the drift (base\'s lamp post fails this)',
    fn() {
      const S = titleSection();
      let checked = 0;
      for (const V of VIEWS) for (const t of DRIFT_T) for (const hero of [null, HERO]) {
        const f = S.frame({ hero, frame: 'title' }, V.touch, t, []);
        const exact = lens(f.view.cam, local(f.focus), V.W, V.H, V.lite);   // in Willowmere's own tiles (the props' frame)
        const bad = nearInColumn(exact, V);
        assert(!bad.length, `${V.name} yaw ${f.view.cam.yaw.toFixed(1)} hero=${!!hero}: ${bad.join('; ')}`);
        if (hero) {
          const hx = f.hero.x / PX - corner[0], hz = f.hero.y / PX - corner[1];
          const hb = box(exact, V.W, V.H, [hx, hz, 0.4, 0.4, 1.8]);
          assert(hb, `${V.name}: the hero is off screen`);
          const right = Math.max(...V.rects.map((r) => r[2]));
          assert(hb[0] > right + 10 && hb[2] < V.W - 10, `${V.name} yaw ${f.view.cam.yaw.toFixed(1)}: the hero spans x ${hb[0].toFixed(0)}..${hb[2].toFixed(0)}, the column ends at ${right}`);
        }
        checked++;
      }
      assert(checked === VIEWS.length * DRIFT_T.length * 2, `frames checked ${checked}`);
      // the check would have caught base's frame: its south-lane lamp post, 3 m from the lens, on the column
      const at = baseSpot(), focus = local({ x: at.x / PX + BASE.step.title, z: at.y / PX });
      const base = nearInColumn(lens({ yaw: 0, pitch: 11, dist: 5.5 }, focus, 1280, 720, false), VIEWS[0]);
      assert(base.some((s) => s.startsWith('lamp_post')), `base frame: ${base.join('; ') || 'nothing'} (expected the lamp post)`);
      // and the stand-in faces the lens's way, never with its back to it
      const f = S.frame({ hero: HERO, frame: 'title' }, false, DRIFT_T[2], []);
      assert(['down', 'right'].includes(f.hero.dir), `the hero faces ${f.hero.dir}`);
    },
  },
];
