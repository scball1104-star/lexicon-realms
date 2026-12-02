// The List-Writer's Scriptorium in 3D (cap 50 stage 4, lane s4dun, 2026-12-01): src/render3d/scriptorium3d.js loads the
// lazy3d way (never imported up front; zone3d.js asks for it with import() only for a zone with sc_ props, the
// scriptorium and its copies), every sc_ prop the map places has a builder that builds headless, and the Writing Room
// carries the still's pieces (the dais, the great desk, the Hand with its cold nib light, the list across the floor,
// lancet windows on the walls, the ink-wells). The game's 2D renderer is unchanged.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { ZONES } from '../../src/data/maps/index.js';
import { stripJs } from '../../tools/build/jsstrip.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

/** A do-nothing canvas for the code-built textures (the lazy3d test's stand-in). */
function stubDocument() {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'document'), prev = globalThis.document;
  const fn = () => ctx;
  const ctx = new Proxy(fn, {
    get: (t, k) => (k === 'data' ? new Uint8ClampedArray(4 * 512 * 512) : k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : ctx),
    set: () => true,
    apply: () => ctx,
  });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => ctx, toDataURL: () => '' }) };
  return () => { if (had) globalThis.document = prev; else delete globalThis.document; };
}
async function withModules(fn) {
  const undo = stubDocument();
  try { return await fn(await import('../../src/render3d/zone3d.js'), await import('../../src/render3d/scriptorium3d.js')); } finally { undo(); }
}
const contentOnce = () => ({ zones: ZONES });   // the zones as the game builds them (no full content build: it is slow)
const srcFiles = () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'vendor' ? [] : walk(path.join(d, e.name))) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []));
  return walk(path.join(ROOT, 'src'));
};

export const tests = [
  {
    name: 'scriptorium3d: never imported up front; zone3d.js asks for it with import(), and the site build keeps that path',
    fn() {
      for (const f of srcFiles()) {
        const s = fs.readFileSync(f, 'utf8');
        const stat = s.match(/^\s*import\s[^;]*?from\s+['"][^'"]*\/scriptorium3d\.js['"]/gm) || [];
        assert(!stat.length, `${path.relative(ROOT, f)} imports scriptorium3d.js up front`);
      }
      const z = read('src/render3d/zone3d.js');
      assert(/import\('\.\/scriptorium3d\.js'\)/.test(z), 'zone3d.js loads it with import()');
      assert(/import\('\.\/scriptorium3d\.js'\)/.test(stripJs(z).code), 'the stripped build keeps the import() path');
    },
  },
  {
    name: 'scriptorium3d: only the scriptorium (and its copies) asks for it; a load gives the module once',
    fn: () => withModules(async (z) => {
      const content = contentOnce();
      const want = [];
      for (const zone of Object.values(content.zones)) if (z.zoneDressNeeds(zone).scriptorium) want.push(zone.id);
      eq(want.join(), 'scriptorium', 'only the scriptorium');
      assert(z.zoneDressNeeds(content.zones['scriptorium#party9']).scriptorium, 'a copy asks too');
      for (const id of ['world', 'lampblack_mine', 'sealed_stacks', 'lampfall']) assert(!z.zoneDressNeeds(content.zones[id]).scriptorium, `${id} does not`);
      const a = await z.loadZoneDress(content.zones.scriptorium), b = await z.loadZoneDress(content.zones.scriptorium);
      assert(a.scriptorium && a.scriptorium === b.scriptorium, 'one module object');
    }),
  },
  {
    name: 'scriptorium3d: every sc_ prop on the map builds headless; the Writing Room has the dais, the great desk, the Hand (a cold nib light), the list, windows and ink-wells',
    fn: () => withModules(async (z, S) => {
      const zone = contentOnce().zones.scriptorium;
      const ids = [...new Set(zone.decor.filter((d) => /^sc_/.test(d.t)).map((d) => d.t))].sort();
      for (const t of ids) assert(S.SC_DECOR.includes(t), `${t} has a builder`);
      for (const t of ['sc_dais', 'sc_great_desk', 'sc_hand', 'sc_list', 'sc_lancet', 'sc_ink_well', 'sc_desk', 'sc_lines', 'sc_copy_desk']) assert(ids.includes(t), `the map places ${t}`);
      let meshes = 0, lights = 0;
      for (const d of zone.decor.filter((x) => /^sc_/.test(x.t))) {
        const r = S.scriptoriumDecor(d.t, d);
        assert(r && r.g && r.g.isObject3D, `${d.t} builds`);
        r.g.traverse((m) => { if (m.isMesh) { meshes++; assert(m.geometry && m.material, `${d.t}: a mesh with a material`); } });
        lights += (r.lights || []).length;
        for (const l of r.lights || []) assert(l.pos && Number.isFinite(l.pos.x) && l.color && l.k > 0, `${d.t}: a light spot`);
      }
      const hand = S.scriptoriumDecor('sc_hand', zone.decor.find((d) => d.t === 'sc_hand'));
      assert(hand.lights.length === 1 && /^#[89a-f]/i.test(hand.lights[0].color), 'the nib burns cold blue');
      eq(S.scriptoriumDecor('sc_nothing', { x: 1, y: 1 }), null, 'an unknown id is not drawn');
      // the props merge by material in zone3d.js; this keeps the prop count honest (a desk is about 20 meshes)
      assert(meshes < 2600, `meshes before merging: ${meshes}`);
      assert(lights >= 20 && lights <= 70, `light spots for the zone's light pool to pick from: ${lights}`);
    }),
  },
];
