// The photo slice's small life (lane photoreal, 2026-12-30): weeds, nettles and dandelions in the angle between paving
// or path and a wall, ferns at the foot of walls on grass, dandelions and nettles scattered in the lawns and the long
// grass, and mossy stones in the field. Poly Haven scans (CC0), instanced, placed by rule from the world map (ground
// legend and collision), so nothing stands where the hero walks except plants a body passes through. Render only.
//
//   const R = createPhotoProps(THREE, { scene, pack, slice })
//   R.frame({ on }) -> dev
import { groundY } from '../ground_plan.js';
import { WORLD } from '../../data/maps/index.js';
import { cellInstances } from './cells.js';

const CAST = new Set(['fern_02', 'rock_moss_set_01', 'rock_moss_set_02', 'shrub_02', 'shrub_04']);

const hash = (a, b, s = 0) => { const v = Math.sin(a * 127.1 + b * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };

export function createPhotoProps(THREE, { scene, pack, slice }) {
  const dev = { placed: 0, models: 0, on: false, failed: 0 };
  const group = new THREE.Group(); group.name = 'photo:props'; group.visible = false;
  scene.add(group);
  const want = new Map();   // model id -> [{ x, z, ry, s }]
  const put = (id, x, z, ry, s) => { if (!want.has(id)) want.set(id, []); want.get(id).push({ x, z, ry, s }); };

  // ---- placement from the map
  const rows = WORLD.collision, ground = WORLD.ground, legend = WORLD.legend;
  const blocked = (x, y) => !rows[y] || rows[y][x] === '#';
  const kind = (x, y) => (ground[y] ? legend[ground[y][x]] : null);
  for (let y = slice.z0; y < slice.z1; y++) for (let x = slice.x0; x < slice.x1; x++) {
    if (blocked(x, y)) continue;
    const k = kind(x, y), h = (s) => hash(x, y, s);
    const nb = [[0, -1], [1, 0], [0, 1], [-1, 0]].filter(([dx, dy]) => blocked(x + dx, y + dy));
    if (nb.length) {
      // the angle between the ground and a wall: weeds tight to the wall's foot
      for (const [dx, dy] of nb) {
        const n = k === 'plaza' ? (h(1) < 0.35 ? 1 : 0) : (h(1) < 0.75 ? 1 + Math.floor(h(2) * 2) : 0);
        for (let i = 0; i < n; i++) {
          const t = hash(x, y, 10 + i * 3 + dx * 7 + dy * 13) - 0.5;
          const px = x + 0.5 + dx * 0.4 + (dx ? 0 : t * 0.9), pz = y + 0.5 + dy * 0.4 + (dy ? 0 : t * 0.9);
          const r = hash(x, y, 20 + i);
          const id = k === 'plaza' ? (r < 0.6 ? 'weed_plant_02' : 'moss_01') : r < 0.4 ? 'weed_plant_02' : r < 0.65 ? 'nettle_plant' : r < 0.8 ? 'dandelion_01' : 'fern_02';
          put(id, px, pz, r * 6.283, 0.6 + hash(x, y, 30 + i) * 0.6);
        }
      }
      continue;
    }
    if (k === 'grass' && h(3) < 0.1) put('dandelion_01', x + h(4), y + h(5), h(6) * 6.283, 0.7 + h(7) * 0.5);
    if (k === 'tallgrass') {
      if (h(3) < 0.14) put('nettle_plant', x + h(4), y + h(5), h(6) * 6.283, 0.8 + h(7) * 0.5);
      else if (h(3) < 0.2) put('dandelion_01', x + h(4), y + h(5), h(6) * 6.283, 0.8 + h(7) * 0.4);
      else if (h(3) < 0.215) put('rock_moss_set_01', x + h(4), y + h(5), h(6) * 6.283, 0.5 + h(7) * 0.4);
    }
  }

  // ---- instancing once a model is in
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3();
  for (const [id, list] of want) {
    pack.manP.then(() => pack.glb(id)).then((root) => {
      if (!root) throw new Error('no ' + id);
      root.updateMatrixWorld(true);
      // a set of several pieces (rock_moss_set): each placement takes one piece, centred
      const meshes = []; root.traverse((o) => { if (o.isMesh) meshes.push(o); });
      const pieces = /_set_/.test(id) ? meshes.map((m) => [m]) : [meshes];
      pieces.forEach((parts, pi) => {
        const mine = pieces.length > 1 ? list.filter((p, i) => i % pieces.length === pi) : list;
        if (!mine.length) return;
        const box = new THREE.Box3(); for (const m of parts) box.expandByObject(m);
        const cen = box.getCenter(new THREE.Vector3());
        const base = new THREE.Matrix4().makeTranslation(-cen.x, -box.min.y, -cen.z);
        for (const m of parts) {
          const mat = m.material; mat.userData.hdSkip = true;
          if (mat.map) mat.map.anisotropy = 8;
          const mats = mine.map((p) => {
            q.setFromAxisAngle(up, p.ry); sc.setScalar(p.s);
            v.set(p.x, groundY(p.x, p.z) + 0.02, p.z);
            return new THREE.Matrix4().compose(v, q, sc).multiply(base).multiply(m.matrixWorld);
          });
          // only plants that stand up cast (a weed's shadow is under its own leaves; each caster is drawn again per cascade)
          for (const im of cellInstances(THREE, m.geometry, mat, mats, { name: 'photo:' + id, cast: CAST.has(id) })) group.add(im);
        }
      });
      dev.placed += list.length; dev.models++;
    }).catch(() => { dev.failed++; });
  }

  const R = { dev };
  R.ready = () => dev.models + dev.failed >= want.size;
  R.frame = ({ on }) => { dev.on = on; group.visible = on; return dev; };
  return R;
}
