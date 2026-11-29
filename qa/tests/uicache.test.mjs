// uicache lane (2026-11-29): one request per URL between the core and UI asset loaders, and the world map's zone picker
// names the place actually shown.
//   - src/core/assets.js and src/ui/uiassets.js read through one exported URL-keyed promise cache in core, so the files
//     both ask for at the title (font_num.json/png, party_field.json, the 5 class atlas json files) are fetched once
//   - both callers get the same image element and the same parsed json
//   - asks in flight together share one promise; a failed load is forgotten and the next ask tries again
//   - neither loader keeps a private Image / fetch of its own
//   - the picker: in a Barrow copy (barrow#p1) it names the Barrow, not the first zone in the list, and stepping away and
//     back returns to the copy
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { mapPickerZones, zoneEntry } from '../../src/ui/menus.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CORE = pathToFileURL(path.join(ROOT, 'src', 'core', 'assets.js')).href;
const UI = pathToFileURL(path.join(ROOT, 'src', 'ui', 'uiassets.js')).href;

/** Browser stand-ins for Image and fetch that read the repo's files and log every URL asked for (as uiload.test.mjs). */
function stubBrowser({ fail = null } = {}) {
  const asked = [];
  const saved = { Image: globalThis.Image, fetch: globalThis.fetch };
  globalThis.Image = class {
    constructor() { this.onload = null; this.onerror = null; this.width = 0; this.height = 0; }
    set src(u) {
      this._src = u; asked.push(u);
      setTimeout(() => {
        const ok = fs.existsSync(path.join(ROOT, u)) && !(fail && fail(u));
        if (ok) { this.width = this.height = 1; if (this.onload) this.onload(); } else if (this.onerror) this.onerror();
      }, 1);
    }
    get src() { return this._src; }
  };
  globalThis.fetch = async (u) => {
    asked.push(u);
    await new Promise((r) => setTimeout(r, 1));
    const f = path.join(ROOT, u);
    if (!fs.existsSync(f) || (fail && fail(u))) return { ok: false, status: 404, json: async () => null };
    const body = fs.readFileSync(f, 'utf8');
    return { ok: true, status: 200, json: async () => JSON.parse(body) };
  };
  return { asked, restore: () => { globalThis.Image = saved.Image; globalThis.fetch = saved.fetch; } };
}
const counts = (urls) => urls.reduce((m, u) => m.set(u, (m.get(u) || 0) + 1), new Map());
const font = () => ({ id: 'main', lineHeight: 11 });
const SHARED = ['assets/ui/font_num.json', 'assets/ui/font_num.png', 'assets/sprites/lq/party_field.json',
  ...['warden', 'mender', 'scribe', 'wayfinder', 'inkblade'].map((c) => `assets/sprites/chars/${c}.json`)];

export const tests = [
  {
    name: 'uicache: the 3D title boot (core assets, then the UI art) asks for each URL once, the 8 shared files included',
    fn: async () => {
      const b = stubBrowser();
      try {
        const core = await import(CORE), ui = await import(`${UI}?uicache=1`);
        const assets = await core.loadAssets(core.MANIFEST, { only3d: true });   // src/main.js
        const art = await ui.loadUiArt({ font: font() });                         // src/ui/ui.js createUI
        const c = counts(b.asked);
        for (const u of SHARED) eq(c.get(u), 1, `${u} fetched`);
        for (const [u, n] of c) eq(n, 1, `${u} fetched`);
        assert(assets.json('party_field') === art.party, 'one parsed party_field.json for both');
        assert(assets.json('font_num') === art.num && assets.img('font_num') === art.numImg, 'one font_num for both');
        assert(assets.json('char_warden') === art.chars.warden.json, 'one class atlas json for both');
        // the 2D renderer's rest() reuses the class atlas images the UI already loaded
        const before = b.asked.length;
        await assets.rest();
        const fresh = b.asked.slice(before);
        assert(!fresh.includes('assets/sprites/chars/warden.png'), 'rest() reuses the UI\'s warden.png');
        for (const [u, n] of counts(b.asked)) eq(n, 1, `${u} fetched after rest()`);
      } finally { b.restore(); }
    },
  },
  {
    name: 'uicache: the 2D boot (whole manifest, then the UI art) also asks for each URL once',
    fn: async () => {
      const b = stubBrowser();
      try {
        const core = await import(CORE), ui = await import(`${UI}?uicache=2`);
        await core.loadAssets(core.MANIFEST);
        await ui.loadUiArt({ font: font() });
        for (const u of [...SHARED, 'assets/sprites/chars/warden.png']) eq(counts(b.asked).get(u), 1, `${u} fetched`);
        for (const [u, n] of counts(b.asked)) eq(n, 1, `${u} fetched`);
      } finally { b.restore(); }
    },
  },
  {
    name: 'uicache: asks in flight share one promise; a failed load is forgotten and tried again',
    fn: async () => {
      let broken = true;
      const b = stubBrowser({ fail: (u) => broken && /party_field\.json|font_num\.png/.test(u) });
      try {
        const core = await import(CORE);
        const j1 = core.loadJson('assets/ui/font.json'), j2 = core.loadJson('assets/ui/font.json');
        assert(j1 === j2, 'one promise for one json URL');
        const i1 = core.loadImage('assets/ui/font.png'), i2 = core.loadImage('assets/ui/font.png');
        assert(i1 === i2, 'one promise for one image URL');
        assert((await j1) === (await j2) && (await i1) === (await i2), 'one value');
        let msg = '';
        try { await core.loadJson('assets/sprites/lq/party_field.json'); } catch (e) { msg = e.message; }
        assert(/json failed to load: assets\/sprites\/lq\/party_field\.json \(404\)/.test(msg), `json error message (${msg})`);
        msg = '';
        try { await core.loadImage('assets/ui/font_num.png'); } catch (e) { msg = e.message; }
        assert(/image failed to load: assets\/ui\/font_num\.png/.test(msg), `image error message (${msg})`);
        broken = false;
        const j = await core.loadJson('assets/sprites/lq/party_field.json'), im = await core.loadImage('assets/ui/font_num.png');
        assert(j && j.frames && im && im.width === 1, 'the next ask loads again');
        eq(counts(b.asked).get('assets/sprites/lq/party_field.json'), 2, 'party_field.json asked twice (failed, then again)');
        eq(counts(b.asked).get('assets/ui/font.json'), 1, 'font.json asked once');
      } finally { b.restore(); }
    },
  },
  {
    name: 'uicache: neither loader keeps a private Image or fetch; uiassets reads through core',
    fn: () => {
      const ui = fs.readFileSync(path.join(ROOT, 'src', 'ui', 'uiassets.js'), 'utf8');
      assert(!/new Image\(|\bfetch\(/.test(ui), 'uiassets.js loads nothing itself');
      assert(/from '\.\.\/core\/assets\.js'/.test(ui), 'uiassets.js imports the shared loaders');
      const core = fs.readFileSync(path.join(ROOT, 'src', 'core', 'assets.js'), 'utf8');
      assert(/export function loadImage/.test(core) && /export function loadJson/.test(core), 'core exports the cache');
      eq((core.match(/new Image\(/g) || []).length, 1, 'one Image in core');
      eq((core.match(/\bfetch\(/g) || []).length, 1, 'one fetch in core');
    },
  },
  {
    name: 'uicache: the world map zone picker names the place shown (a dungeon copy reads as its place)',
    fn: () => {
      const content = buildContent();
      const zones = Object.keys(content.zones).map((id) => ({ id, name: content.zoneNames[id] || id }));   // src/ui/ui.js
      const kind = (id) => (content.zones[id] || {}).kind;
      const fields = zones.filter((z) => kind(z.id) === 'field');
      assert(zones[0].id !== 'barrow' && kind('barrow') === 'dungeon', 'the Barrow is a dungeon and not first in the list');
      eq(zoneEntry(zones, 'barrow#p1').name, content.zoneNames.barrow, 'a copy id names its place');
      eq(zoneEntry(zones, 'nowhere'), null, 'an unknown id has no entry');
      // standing in the copy, looking at it (the reported case)
      let t = mapPickerZones(zones, 'barrow#p1', 'barrow#p1', kind);
      let ci = t.findIndex((z) => z.id === 'barrow#p1');
      assert(ci >= 0, 'the copy is in the picker under its own id');
      eq(t[ci].name, content.zoneNames.barrow, 'the label');
      eq(t.length, fields.length + 1, 'outdoor zones plus the Barrow');
      eq(t.filter((z) => z.id === 'barrow' || z.id === 'barrow#p1').length, 1, 'one Barrow slot');
      // one step forward and back comes home to the copy (st.mapZone takes the slot id)
      const next = t[(ci + 1) % t.length].id;
      t = mapPickerZones(zones, next, 'barrow#p1', kind);
      const ni = t.findIndex((z) => z.id === next);
      eq(t[(ni - 1 + t.length) % t.length].id, 'barrow#p1', 'back to the copy you stand in');
      // outdoors, nothing changes: the base list, in order
      t = mapPickerZones(zones, 'world', 'world', kind);
      eq(t.map((z) => z.id).join(), fields.map((z) => z.id).join(), 'outdoor picker unchanged');
      // looking at a plain dungeon id from outdoors still works as before
      t = mapPickerZones(zones, 'barrow', 'world', kind);
      eq(t.find((z) => z.id === 'barrow').name, content.zoneNames.barrow, 'a dungeon you look at from outside');
      // an id with no entry is named by itself, never as the first zone
      t = mapPickerZones(zones, 'devzone_x', 'world', kind);
      eq(t[0].id, 'devzone_x', 'an unknown id is shown first under its own id');
    },
  },
];
