// Prop shapes (townsolid, BACKLOG 193/180): what each placed prop draws at body height, as tiles. Dev only, never
// imported at runtime. prop_solid.mjs makes those tiles solid. The same measure is kept beside the lane's audit
// (D:/LQOnline/roadmap/notes/townsolid/measure.mjs) so the audit can run on a tree without this file.
//   const M = await measurer(root);  M.pieces(zone, objects) -> [{ src, t, x, y, tiles: [[x, y]...], thin, tree }]
// A tile counts as drawn when some point of the prop's surface between 0.2 and 1.6 m up lies in the tile's core
// (at least CORE m from every edge of it). A body's feet box lets it stand flush on a solid tile's edge, so a prop
// leaning 0.2 m or less over a tile edge is not a walk-through; one leaning further is.
// Trees count by trunk only (the crown is foliage over head height); trees are checked by their own tile.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
export const CORE = 0.2, LO = 0.2, HI = 1.6;
export async function measurer(R) {
  const imp = (p) => import(pathToFileURL(`${R}/${p}`).href);
  const g2 = { addColorStop() {} }, cx = new Proxy({}, { get: (t, k) => t[k] ?? (/Gradient/.test(String(k)) ? () => g2 : /ImageData/.test(String(k)) ? (w, h) => ({ data: new Uint8ClampedArray((w * h * 4) || 4) }) : /measureText/.test(String(k)) ? () => ({ width: 10 }) : () => {}), set: (t, k, v) => (t[k] = v, true) });
  globalThis.document ||= { createElement: () => ({ width: 1, height: 1, getContext: () => cx, style: {} }) };
  globalThis.window ||= globalThis; globalThis.location ||= { search: '' }; globalThis.navigator ||= { userAgent: 'node' };
  const THREE = await imp('src/vendor/three/three.module.min.js');
  const { buildRealm3d } = await imp('src/render3d/realm3d.js');
  const mods = {};
  for (const [k, p, f] of [['margin', 'src/render3d/margin3d.js', 'marginDecor'], ['terrace', 'src/render3d/terrace3d.js', 'stage2Decor'], ['lampfall', 'src/render3d/lampfall3d.js', 'stage3Decor'], ['script', 'src/render3d/scriptorium3d.js', 'scriptoriumDecor'], ['mill', 'src/render3d/mill3d.js', 'millProp'], ['fair', 'src/render3d/fair3d.js', 'fairProp'], ['dungeon', 'src/render3d/dungeon3d.js', 'brazier'], ['kit', 'src/render3d/ground_kit.js', 'squareProp']]) {
    try { mods[k] = (await imp(p))[f]; } catch (e) { mods[k] = null; console.error('cannot load', p, e.message.split('\n')[0]); }
  }
  // zone3d's code-built decor (not exported): lifted from its source so the audit measures the same shapes
  const src = fs.readFileSync(`${R}/src/render3d/zone3d.js`, 'utf8');
  const grab = (re) => { const m = src.match(re); if (!m) throw new Error('zone3d.js changed: ' + re); return m[0]; };
  const fnText = (name) => { const i = src.indexOf(`function ${name}(`); if (i < 0) throw new Error('no ' + name); let d = 0, j = src.indexOf('{', i); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(i, j + 1); };
  const body = [grab(/const WR = \{[^\n]*\n/), grab(/const WELL_ROOF_GEO = \(\(\) => \{[\s\S]*?\n\}\)\(\);/), ...['lampPost', 'well', 'wellRoof', 'post', 'hay', 'trough', 'hearth', 'chimePost', 'chainGate', 'scarecrow', 'townGate'].map(fnText)].join('\n');
  const mat = new THREE.MeshBasicMaterial(), MAT = new Proxy({}, { get: () => mat });
  const Z3 = new Function('THREE', 'MAT', body + '\nreturn { lampPost, well, post, hay, trough, hearth, chimePost, chainGate, scarecrow, townGate };')(THREE, MAT);
  const hashXY = (x, y, s = 0) => { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1103515245)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const M4 = (x, y, z, ry = 0, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(sx, sy, sz));
  // a glTF's triangles (positions only), cached
  const gl = new Map();
  const gltf = (url) => {
    if (gl.has(url)) return gl.get(url);
    const file = `${R}/assets3d/${url}`, J = JSON.parse(fs.readFileSync(file, 'utf8'));
    const bins = (J.buffers || []).map((b) => fs.readFileSync(file.replace(/[^/]+$/, '') + b.uri));
    const acc = (i) => { const a = J.accessors[i], v = J.bufferViews[a.bufferView], b = bins[v.buffer], off = (v.byteOffset || 0) + (a.byteOffset || 0), n = { SCALAR: 1, VEC3: 3 }[a.type];
      const C = a.componentType === 5126 ? Float32Array : a.componentType === 5125 ? Uint32Array : a.componentType === 5123 ? Uint16Array : Uint8Array; const stride = v.byteStride || n * C.BYTES_PER_ELEMENT;
      const out = new C(a.count * n); for (let k = 0; k < a.count; k++) { const row = new C(b.buffer.slice(b.byteOffset + off + k * stride, b.byteOffset + off + k * stride + n * C.BYTES_PER_ELEMENT)); out.set(row, k * n); } return out; };
    const g = new THREE.Group();
    const node = (i, parent) => { const N = J.nodes[i], o = new THREE.Group(); if (N.matrix) o.applyMatrix4(new THREE.Matrix4().fromArray(N.matrix)); if (N.translation) o.position.fromArray(N.translation); if (N.rotation) o.quaternion.fromArray(N.rotation); if (N.scale) o.scale.fromArray(N.scale); parent.add(o);
      if (N.mesh != null) for (const p of J.meshes[N.mesh].primitives) { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(acc(p.attributes.POSITION), 3)); if (p.indices != null) geo.setIndex(new THREE.BufferAttribute(Uint32Array.from(acc(p.indices)), 1)); o.add(new THREE.Mesh(geo, mat)); }
      for (const c of N.children || []) node(c, o); };
    for (const i of J.scenes[J.scene || 0].nodes) node(i, g);
    g.updateMatrixWorld(true); const box = new THREE.Box3().setFromObject(g);
    const r = { g, box }; gl.set(url, r); return r;
  };
  const place = (url, x, z, { h = null, s = 1, ry = 0, y = 0, sy = null, xz = 1 } = {}) => { const pr = gltf(url), bh = Math.max(0.05, pr.box.max.y - pr.box.min.y), k = h ? h / bh : s; const o = pr.g.clone(); o.matrixAutoUpdate = false; o.matrix.copy(M4(x, y - pr.box.min.y * k, z, ry, k * xz, sy != null ? sy * k : k, k * xz)); const w = new THREE.Group(); w.add(o); return w; };
  // the drawn tiles of a group (see CORE)
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), p = new THREE.Vector3();
  function drawn(o) {
    o.updateMatrixWorld(true); const hits = new Set();
    o.traverse((m) => { if (!m.isMesh || !m.geometry.attributes.position) return; const P = m.geometry.attributes.position, I = m.geometry.index, n = I ? I.count : P.count, v = (q, i) => q.fromBufferAttribute(P, I ? I.getX(i) : i).applyMatrix4(m.matrixWorld);
      for (let i = 0; i + 2 < n; i += 3) { v(a, i); v(b, i + 1); v(c, i + 2); if (Math.max(a.y, b.y, c.y) < LO || Math.min(a.y, b.y, c.y) > HI) continue; const N = Math.min(80, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.08));
        for (let u = 0; u <= N; u++) for (let w = 0; u + w <= N; w++) { p.copy(a).multiplyScalar(u / N).addScaledVector(b, w / N).addScaledVector(c, 1 - (u + w) / N); if (p.y < LO || p.y > HI) continue; const fx = p.x - Math.floor(p.x), fz = p.z - Math.floor(p.z); if (fx < CORE || fx > 1 - CORE || fz < CORE || fz > 1 - CORE) continue; hits.add(`${Math.floor(p.x)},${Math.floor(p.z)}`); } } });
    return [...hits].map((k) => k.split(',').map(Number));
  }
  // zone3d decor: the same switch as buildZone's decor loop, for the kinds that stand up
  const TREES = /^(tree_pine|tree_willow|root_column|x1_roots_stile)$/;
  function decorGroup(zone, d, fp) {
    const t = d.t, r = (s) => hashXY(d.x, d.y, s);
    let fx0 = d.x, fz0 = d.y, fw = 1, fd = 1;
    if (fp && Array.isArray(fp[0])) { const xs = fp.map((q) => q[0]), ys = fp.map((q) => q[1]); fx0 = d.x + Math.min(...xs); fz0 = d.y + Math.min(...ys); fw = Math.max(...xs) - Math.min(...xs) + 1; fd = Math.max(...ys) - Math.min(...ys) + 1; }
    else if (/bench|anvil|tree_willow/.test(t)) fw = 2; else if (/crates_barrels|hedge_flowers/.test(t)) fw = 3;
    const cx = fx0 + fw / 2, cz = fz0 + fd / 2, G = new THREE.Group(), add = (o) => G.add(o);
    if (t === 'town_gate') add(Z3.townGate(fx0, d.y + 0.5, fw));
    else if (t === 'well') add(Z3.well(cx, cz));
    else if (t === 'lamp_post') add(Z3.lampPost(d.x + 0.5, d.y + 0.5).g);
    else if (t === 'bush') add(place(r(1) < 0.25 ? 'nature/Bush_Common_Flowers.gltf' : 'nature/Bush_Common.gltf', d.x + 0.5, d.y + 0.5, { h: 0.9 + r(2) * 0.5, ry: r(3) * 6.28 }));
    else if (/^x1_gorse/.test(t)) add(place('nature/Bush_Common_Flowers.gltf', cx, d.y + 0.5, { h: 0.8 + r(2) * 0.4, ry: r(3) * 6.28 }));
    else if (t === 'hedge_flowers') for (let i = 0; i < 3; i++) add(place('nature/Bush_Common_Flowers.gltf', d.x + 0.5 + i, d.y + 0.5, { h: 0.9, ry: r(i) * 6.28 }));
    else if (t === 'x1_boulder_a') add(place(`nature/Rock_Medium_${Math.floor(r(1) * 3) + 1}.gltf`, d.x + 0.5, d.y + 0.5, { h: 0.6 + r(2) * 0.6, ry: r(3) * 6.28 }));
    else if (/^x1_menhir|x1_blank_slab|prop_milestone/.test(t)) add(place(`nature/Rock_Medium_${Math.floor(r(1) * 3) + 1}.gltf`, d.x + 0.5, d.y + 0.5, { h: t === 'prop_milestone' ? 0.8 : 2.3, ry: r(3) * 6.28 }));
    else if (t === 'x1_cairn_moor') for (let i = 0; i < 3; i++) add(place(`nature/Pebble_Round_${i % 2 ? 3 : 1}.gltf`, d.x + 0.5, d.y + 0.5, { h: 0.4 - i * 0.08, y: i * 0.32, ry: i * 2 }));
    else if (t === 'bench') add(place('props/Bench.gltf', cx, d.y + 0.5, {}));
    else if (t === 'anvil') add(place('props/Anvil.gltf', cx, d.y + 0.5, { h: 0.8 }));
    else if (t === 'barrel') add(place('props/Barrel.gltf', d.x + 0.5, d.y + 0.5, { h: 1.0, ry: r(3) * 6 }));
    else if (t === 'crate') add(place('props/Crate_Wooden.gltf', d.x + 0.5, d.y + 0.5, { h: 0.8, ry: r(3) }));
    else if (t === 'crates_barrels') { add(place('props/Barrel.gltf', d.x + 0.5, d.y + 0.5, { h: 1.0 })); add(place('props/Crate_Wooden.gltf', d.x + 1.5, d.y + 0.5, { h: 0.8, ry: 0.4 })); add(place('props/Barrel_Apples.gltf', d.x + 2.5, d.y + 0.5, { h: 1.0 })); }
    else if (t === 'x1_sack_stack') add(place('props/Bag.gltf', d.x + 0.5, d.y + 0.5, { h: 0.7, ry: r(2) * 6 }));
    else if (/^market_stall/.test(t)) add(place(t === 'market_stall_fruit' ? 'props/Stall_Cart_Empty.gltf' : 'props/Stall_Empty.gltf', cx, d.y + 0.5, { h: 2.4 }));
    else if (/^signboard|^signpost/.test(t)) add(Z3.post(d.x + 0.5, d.y + 0.5, 1.6, true));
    else if (t === 'x1_haybale') add(Z3.hay(d.x + 0.5, d.y + 0.5, 'bale'));
    else if (/^x1_haystack/.test(t)) add(Z3.hay(cx, d.y + 0.5, 'stack'));
    else if (/^x1_trough/.test(t)) add(Z3.trough(cx, d.y + 0.5, t === 'x1_trough'));
    else if (t === 'x1_hearth') add(Z3.hearth(cx, d.y + 0.5));
    else if (/^x1_chimepost/.test(t)) add(Z3.chimePost(d.x + 0.5, d.y + 0.5));
    else if (/chain/.test(t) && !/^dg_/.test(t)) add(Z3.chainGate(cx, d.y + 0.5, fw));
    else if (t === 'x1_scarecrow') add(Z3.scarecrow(d.x + 0.5, d.y + 0.5));
    else if (/^(kt|ss)_/.test(t) && mods.terrace) { const s = mods.terrace(t, d); if (s) add(s.g); }
    else if (/^lf_/.test(t) && mods.lampfall) { const s = mods.lampfall(t, d); if (s) add(s.g); }
    else if (/^sc_/.test(t) && mods.script) { const s = mods.script(t, d); if (s) add(s.g); }
    else if (/^fm_/.test(t) && mods.margin) { const s = mods.margin(t, d); if (s) add(s.g); }
    else if (t === 'dg_brazier' && mods.dungeon) add(mods.dungeon(d.x + 0.5, d.y + 0.5, 1).g);
    else if (/^dg_fair_/.test(t) && mods.fair) { const s = mods.fair({ ...d, id: t }); if (s) add(s.g); }
    else return null;
    return G;
  }
  // the kinds a player should be able to walk over or brush past (never made solid)
  const THIN = /^(lamp_post|signboard|signpost|signpost_arrow|x1_chimepost_\d|x1_scarecrow|prop_milestone|lf_lamp|sc_candle_stand|sc_porter_lamp)$/;
  return {
    THREE, drawn, hashXY, TREES, THIN, squareProp: mods.kit,
    /** every standing piece of a zone: decor, realm props, mill props; tiles drawn at body height */
    pieces(zone, objects = {}) {
      const out = [];
      for (const d of zone.decor || []) {
        if (d.t === 'x1_blank_slab' && zone.style === 'library') { out.push({ src: 'decor', t: 'bookcase', x: d.x, y: d.y, tiles: [[d.x, d.y]] }); continue; }   // zone3d bookcase(): 1 x 0.5 m in its tile
        if (TREES.test(d.t) || /^(inn|house_|item_shop|smithy|bakery|library|hero_home|chapel_bell_tower|x1_cottage|x1_loomhouse|x1_turf_hut|x1_watchtower|x1_barrow_door)/.test(d.t)) { out.push({ src: 'decor', t: d.t, x: d.x, y: d.y, tiles: TREES.test(d.t) ? [[d.x, d.y]] : null, tree: TREES.test(d.t) }); continue; }
        const g = decorGroup(zone, d, objects[d.t] && objects[d.t].footprint);
        out.push({ src: 'decor', t: d.t, x: d.x, y: d.y, tiles: g ? drawn(g) : null, thin: THIN.test(d.t) });
      }
      for (const q of zone.realmProps || []) { const g = new THREE.Group(); buildRealm3d({ realmProps: [q] }, g); out.push({ src: 'realm', t: q.t, x: q.x, y: q.y, tiles: drawn(g) }); }
      for (const q of zone.millProps || []) { const g = mods.mill && mods.mill(q, zone); out.push({ src: 'mill', t: q.t, x: q.x, y: q.y, tiles: g ? drawn(g) : null }); }
      return out;
    },
  };
}
