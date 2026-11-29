// speed2 lane (2026-11-28): perf changes that must not change what is drawn or what the sim does.
//   bodies: same-material skinned parts merged (src/render3d/hero.js mergeBody) skin every vertex exactly as before
//   far leaves: the title's far crowns keep their outer cards (src/render3d/lod_kit.js leafLo)
//   sim: entity lists by kind (src/sim/entcache.js), quests by npc (src/sim/quests.js offersAt), same answers
//   HUD: fmtInt without the locale call, and the drawn-text cache (src/core/font.js) draws the same glyphs
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { mergeBody } from '../../src/render3d/hero.js';
import { leafLo, LEAF_KEEP } from '../../src/render3d/lod_kit.js';
import { entsOfKind, touchEnts } from '../../src/sim/entcache.js';
import { createWorld } from '../../src/sim/world.js';
import { buildContent } from '../../src/data/maps/index.js';
import { fmtInt } from '../../src/ui/hud.js';
import { BitmapFont, setCanvasFactory, TEXT_CACHE } from '../../src/core/font.js';

const ok = (c, m) => { if (!c) throw new Error(m); };

// ---- a tiny skeleton and two skinned parts with their own (different) bind poses, like the outfit files
function rig() {
  const root = new THREE.Bone(); root.name = 'root';
  const a = new THREE.Bone(); a.name = 'a'; a.position.set(0, 1, 0); root.add(a);
  const b = new THREE.Bone(); b.name = 'b'; b.position.set(0, 1, 0); a.add(b);
  const holder = new THREE.Group(); holder.add(root); holder.updateMatrixWorld(true);
  return { holder, bones: [root, a, b] };
}
function part(bones, holder, mat, shift, seed) {
  const n = 12, pos = [], si = [], sw = [], idx = [];
  let s = seed;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) { pos.push(r() - 0.5, r() * 2, r() - 0.5); const j = i % 3, k = (i + 1) % 3, w = 0.3 + 0.4 * r(); si.push(j, k, 0, 0); sw.push(w, 1 - w, 0, 0); }
  for (let i = 0; i + 2 < n; i += 3) idx.push(i, i + 1, i + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((v, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(idx);
  const m = new THREE.SkinnedMesh(g, mat);
  holder.add(m); holder.updateMatrixWorld(true);
  // this part's file had its bones a few cm off the body's: its own inverses, and its own bind matrix
  const inv = bones.map((bn) => new THREE.Matrix4().copy(bn.matrixWorld).invert().premultiply(new THREE.Matrix4().makeTranslation(shift, 0, -shift)));
  m.bind(new THREE.Skeleton(bones, inv), new THREE.Matrix4().makeTranslation(0, shift * 2, 0));
  return m;
}
const skinned = (m) => { const out = []; const v = new THREE.Vector3(); for (let i = 0; i < m.geometry.attributes.position.count; i++) { m.getVertexPosition(i, v); out.push(v.clone().applyMatrix4(m.matrixWorld)); } return out; };

export const tests = [
  {
    name: 'bodies: merged same-material parts skin every vertex where the separate parts did (any pose)',
    fn() {
      const { holder, bones } = rig();
      const cloth = new THREE.MeshStandardMaterial({ name: 'MI_Peasant', color: '#ffffff' });
      const p1 = part(bones, holder, cloth, 0.02, 7), p2 = part(bones, holder, cloth, -0.03, 11);
      const hair = part(bones, holder, new THREE.MeshStandardMaterial({ name: 'MI_Hair_1' }), 0, 5);
      const meshes = { base: [hair], body: [p1], legs: [p2] };
      // pose the skeleton, read every vertex where the parts put it
      bones[1].rotation.set(0.4, 0.2, -0.3); bones[2].rotation.set(-0.5, 0.1, 0.6); bones[0].position.set(0.2, 0.1, 0);
      holder.updateMatrixWorld(true); for (const m of [p1, p2]) m.skeleton.update();
      const before = [...skinned(p1), ...skinned(p2)];
      const saved = mergeBody(meshes, { dye: { body: { hue: 0.1 }, legs: { hue: 0.1 } } }, {});
      ok(saved === 1, `one mesh saved, got ${saved}`);
      ok(meshes.legs.length === 0 && meshes.body.length === 1 && meshes.base.length === 1, 'the merged mesh stands in the first slot');
      const merged = meshes.body[0];
      ok(merged.isSkinnedMesh && merged.parent === holder && !p1.parent && !p2.parent, 'the parts left the body, the merged one joined it');
      holder.updateMatrixWorld(true); merged.skeleton.update();
      const after = skinned(merged);
      ok(after.length === before.length, 'same vertex count');
      let worst = 0; for (let i = 0; i < after.length; i++) worst = Math.max(worst, after[i].distanceTo(before[i]));
      ok(worst < 1e-5, `every vertex where it was, worst ${worst}`);
    },
  },
  {
    name: 'bodies: different dyes, or a part kept apart (spec.merge false is the caller\'s), are not merged',
    fn() {
      const { holder, bones } = rig();
      const cloth = new THREE.MeshStandardMaterial({ name: 'MI_Peasant' });
      const meshes = { body: [part(bones, holder, cloth, 0, 3)], legs: [part(bones, holder, cloth, 0, 4)] };
      ok(mergeBody(meshes, { dye: { body: { hue: 0.1 }, legs: { hue: 0.5 } } }, {}) === 0, 'two dyes: two draws');
      const eyes = new THREE.MeshStandardMaterial({ name: 'MI_Eyes' });
      const m2 = { base: [part(bones, holder, eyes, 0, 5), part(bones, holder, eyes, 0, 6)] };
      ok(mergeBody(m2, {}, {}) === 0, 'eyes stay apart (custom_kit measures the head by them)');
    },
  },
  {
    name: 'far leaves: the outer half of the cards, grown a little, the same buffers otherwise, bark untouched',
    fn() {
      // a crown of 200 two-triangle cards on a sphere-ish cloud, inner cards near the middle
      const pos = [], idx = [];
      let s = 9; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      for (let c = 0; c < 200; c++) {
        const d = c < 100 ? 0.3 * r() : 0.8 + 0.2 * r(), th = r() * Math.PI * 2, ph = r() * Math.PI;
        const cx = d * Math.sin(ph) * Math.cos(th), cy = 3 + d * Math.cos(ph), cz = d * Math.sin(ph) * Math.sin(th), v = pos.length / 3;
        pos.push(cx - 0.1, cy - 0.1, cz, cx + 0.1, cy - 0.1, cz, cx + 0.1, cy + 0.1, cz, cx - 0.1, cy + 0.1, cz);
        idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(pos.length / 3 * 2).fill(0), 2)); g.setIndex(idx);
      g.computeBoundingSphere();
      const proto = { url: 'test:tree', parts: [{ geometry: new THREE.BoxGeometry(0.2, 3, 0.2), material: { name: 'Bark_NormalTree' }, matrix: new THREE.Matrix4() }, { geometry: g, material: { name: 'Leaves_NormalTree' }, matrix: new THREE.Matrix4() }] };
      const lo = leafLo(proto, 1);
      ok(lo && lo.index.count === Math.ceil(200 * LEAF_KEEP) * 6, `half the cards kept, got ${lo && lo.index.count / 6}`);
      ok(lo.attributes.uv === g.attributes.uv && lo.attributes.position !== g.attributes.position, 'uv shared, positions its own (grown cards)');
      ok(lo.boundingSphere === g.boundingSphere, 'same bounds (culling unchanged)');
      // every kept card is an outer one
      const kept = new Set(); for (let i = 0; i < lo.index.count; i += 6) kept.add(Math.floor(lo.index.array[i] / 4));
      ok([...kept].every((c) => c >= 100), 'only the outer shell is kept');
      ok(leafLo(proto, 1) === lo, 'cached per tree part');
    },
  },
  {
    name: 'sim: entity lists by kind match a full walk of state.ents, in order, through adds and removes',
    fn() {
      const ents = [{ kind: 'mob', id: 1 }, { kind: 'player', id: 2 }, { kind: 'object', id: 3 }, { kind: 'mob', id: 4 }];
      const same = (k) => JSON.stringify(entsOfKind(ents, k).map((e) => e.id)) === JSON.stringify(ents.filter((e) => e.kind === k).map((e) => e.id));
      ok(same('mob') && same('player') && same('object'), 'first build');
      ents.push({ kind: 'player', id: 5 }); touchEnts(ents);
      ents.splice(1, 1); touchEnts(ents);
      ents.push({ kind: 'mob', id: 6 }); touchEnts(ents);
      ok(same('mob') && same('player') && same('object'), 'after adds and removes');
      ok(entsOfKind(ents, 'mob') === entsOfKind(ents, 'mob'), 'cached between touches');
    },
  },
  {
    name: 'sim: quest offers at every npc are those of a walk over every quest, and the marker follows',
    fn() {
      const C = buildContent();
      const w = createWorld({ seed: 5, content: C, day: 2 });
      const corner = C.regionAt.willowmere;
      const ids = [w.addPlayer({ name: 'Ash', cls: 'warden', level: 1, gearMode: 'design', zone: 'world', x: corner[0] + 21, y: corner[1] + 19 }),
        w.addPlayer({ name: 'Bryn', cls: 'mender', level: 24, gearMode: 'design', zone: 'world', x: corner[0] + 22, y: corner[1] + 19 })];
      for (let t = 0; t < 5; t++) w.step();
      const QS = w.quests, Q = C.quests;
      // the quest module's ORDER, built the way src/sim/quests.js builds it: the chain, every bounty, the side quests
      const CHAIN = C.questOrder || Object.keys(Q), BOARDS = (C.bounties && C.bounties.boards) || [];
      const BOUNTY = [...new Set(BOARDS.flatMap((b) => b.pools.flat()))].filter((id) => Q[id] && !CHAIN.includes(id));
      const SIDE = (C.sideQuests || []).filter((id) => Q[id] && !CHAIN.includes(id) && !BOUNTY.includes(id));
      const ORDER = [...CHAIN, ...BOUNTY, ...SIDE];
      const npcs = [...new Set(Object.values(Q).flatMap((q) => [q.giver, q.turnIn]).filter(Boolean))];
      // the second hero holds three quests (one ready to hand in), out of ORDER in its log, so turnins and progress show
      const held = ORDER.filter((qid) => Q[qid].turnIn && !Q[qid].bounty).slice(3, 6).reverse();
      const p2 = w.get(ids[1]); p2.quests = p2.quests || {};
      held.forEach((qid, i) => { p2.quests[qid] = { state: i === 0 ? 'ready' : 'active', counts: Q[qid].objectives.map(() => 0) }; });
      let checked = 0;
      for (const id of ids) {
        const p = w.get(id);
        for (const npc of npcs) {
          const got = QS.offersAt(p, npc), want = { offers: [], turnins: [], progress: [], soon: [] };
          for (const qid of ORDER) {   // the old walk: every quest in ORDER
            const q = Q[qid], st = QS.status(p, qid);
            if (q.giver === npc && st === 'available') want.offers.push(qid);
            if (q.giver === npc && st === 'soon') want.soon.push(qid);
            if (q.turnIn === npc && st === 'ready') want.turnins.push(qid);
            else if (q.turnIn === npc && st === 'active') want.progress.push(qid);
          }
          ok(JSON.stringify(got) === JSON.stringify(want), `${npc}: ${JSON.stringify(got)} vs ${JSON.stringify(want)}`);
          checked++;
        }
      }
      ok(checked > 50, `checked ${checked} npc views`);
      const snap = w.snapshot();
      ok(Object.keys(snap.hud[ids[0]].npcMarkers).length > 5, 'the level 1 hero sees quest marks in Willowmere');
    },
  },
  {
    name: 'HUD: fmtInt writes what toLocaleString(en-US) wrote',
    fn() {
      let s = 3; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      const vals = [0, -0, 0.4, -0.4, 0.5, -0.5, 999, 1000, -1000, 1234567, 2 ** 53, 1e21, NaN, Infinity, -Infinity];
      for (let i = 0; i < 5000; i++) vals.push((r() - 0.5) * 10 ** (r() * 13));
      for (const v of vals) ok(fmtInt(v) === Math.round(v).toLocaleString('en-US'), `fmtInt(${v}) = ${fmtInt(v)}`);
    },
  },
  {
    name: 'HUD: cached text puts the same glyphs on the same pixels as drawing them one by one',
    fn() {
      // a recording 2D context and canvas (node has no canvas)
      // drawImage(img, dx, dy) of a recorded canvas (the cache's bitmap) replays that canvas's glyph draws, moved
      let uid = 0;
      class Ctx {
        constructor() { this.calls = []; this.blits = 0; this.globalAlpha = 1; this.globalCompositeOperation = 'source-over'; this.t = [1, 0, 0, 1, 0, 0]; this.imageSmoothingEnabled = true; this.fillStyle = '#000'; }
        getTransform() { const [a, b, c, d, e, f] = this.t; return { a, b, c, d, e, f }; }
        translate(x, y) { this.t[4] += x; this.t[5] += y; }
        drawImage(img, ...a) {
          if (a.length === 2 && img.ctx) { this.blits++; for (const k of img.ctx.calls) this.calls.push([k[0], k[1], k[2], k[3], k[4], k[5] + a[0] + this.t[4], k[6] + a[1] + this.t[5]]); }
          else if (a.length === 8) this.calls.push([img.uid, a[0], a[1], a[2], a[3], a[4] + this.t[4], a[5] + this.t[5]]);
        }
        fillRect() {}
      }
      const canvas = (w, h) => { const c = { width: w, height: h, uid: 'c' + uid++ }; c.getContext = () => c.ctx || (c.ctx = new Ctx()); return c; };
      setCanvasFactory(canvas);
      const sheet = { width: 64, height: 64, uid: 'sheet' };
      const glyphs = {}; 'AshWarden0123/'.split('').forEach((ch, i) => { glyphs[ch] = [i * 4, 0, 3, 7, i % 3 - 1, i % 2 ? -1 : 1, 4]; });
      const font = new BitmapFont({ lineHeight: 9, glyphs }, sheet);
      const norm = (calls) => calls.map((c) => c.join(',')).sort();
      for (const opts of [{}, { outline: '#14101e', align: 'center' }, { align: 'right', color: 'gold' }, { width: 40, align: 'center', shadow: false }]) {
        TEXT_CACHE.on = false; const d = new Ctx(); font.draw(d, 'Ash 0123/0123', 17, 9, opts);
        TEXT_CACHE.on = true; const c1 = new Ctx(); font.draw(c1, 'Ash 0123/0123', 17, 9, opts);
        const c2 = new Ctx(); c2.translate(3, 4); const res = font.draw(c2, 'Ash 0123/0123', 14, 5, opts);
        ok(c1.blits === 0 && c2.blits === 1, `first sighting drawn glyph by glyph, the second one bitmap (${c1.blits}, ${c2.blits})`);
        ok(JSON.stringify(norm(d.calls)) === JSON.stringify(norm(c1.calls)), `first draw as before ${JSON.stringify(opts)}`);
        ok(JSON.stringify(norm(d.calls)) === JSON.stringify(norm(c2.calls)), `cached draw: the same glyphs on the same pixels ${JSON.stringify(opts)}`);
        ok(res.width === font.measure('Ash 0123/0123'), 'same measure');
        const a = new Ctx(); a.globalAlpha = 0.5; font.draw(a, 'Ash 0123/0123', 17, 9, opts);
        ok(a.blits === 0, 'a faded draw is never cached (alpha over overlapping passes)');
      }
      TEXT_CACHE.on = true;
    },
  },
];
