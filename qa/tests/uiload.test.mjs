// uiload lane (2026-11-29): the UI art loads once at startup.
//   Boot asks for the UI art three times (src/ui/ui.js, src/replay/replay_ui.js, src/chronicle/chronicle.js). Each call
//   used to fetch every image, icon atlas and class atlas again (about 100 duplicate title requests). loadUiArt now
//   shares one in-flight promise per font:
//   - the boot sequence's three calls fetch each asset exactly once and get the same art object
//   - three calls at the same moment (in flight together) also fetch once
//   - the art is the same as a fresh, unshared load gives (same keys, same json, same images)
//   - a different font gets its own load; a failed load is forgotten so the next call tries again
//   - the boot callers still go through loadUiArt (nothing fetches assets/ui/ around it)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assert, eq } from './_helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MOD = pathToFileURL(path.join(ROOT, 'src', 'ui', 'uiassets.js')).href;
let fresh = 0;

/** Browser stand-ins for Image and fetch that read the repo's files and log every URL asked for. */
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
// a fresh copy of the module (its cache is module state), so each test starts from boot
const load = () => import(`${MOD}?uiload=${++fresh}`);
const counts = (urls) => urls.reduce((m, u) => m.set(u, (m.get(u) || 0) + 1), new Map());
const font = () => ({ id: 'main', lineHeight: 11 });

export const tests = [
  {
    name: 'uiload: the boot sequence (HUD, then replays, then chronicle) fetches each UI asset once',
    fn: async () => {
      const b = stubBrowser();
      try {
        const m = await load(), f = font();
        const a1 = await m.loadUiArt({ font: f });   // src/ui/ui.js createUI
        const n1 = b.asked.length;
        const a2 = await m.loadUiArt({ font: f });   // src/replay/replay_ui.js createReplayUi
        const a3 = await m.loadUiArt({ font: f });   // src/chronicle/chronicle.js createChronicle
        assert(n1 > 40, `the first load asks for the whole set (${n1} urls)`);
        eq(b.asked.length, n1, 'the second and third calls fetch nothing');
        for (const [u, n] of counts(b.asked)) eq(n, 1, `${u} fetched`);
        assert(a1 === a2 && a2 === a3, 'every caller gets the same art object');
        eq(m.uiArtLoads(), 1, 'real loads');
      } finally { b.restore(); }
    },
  },
  {
    name: 'uiload: three calls in flight together still fetch once',
    fn: async () => {
      const b = stubBrowser();
      try {
        const m = await load(), f = font();
        const ps = [m.loadUiArt({ font: f }), m.loadUiArt({ font: f }), m.loadUiArt({ font: f })];
        assert(ps[0] === ps[1] && ps[1] === ps[2], 'one shared promise');
        const arts = await Promise.all(ps);
        assert(arts[0] === arts[2], 'one art object');
        for (const [u, n] of counts(b.asked)) eq(n, 1, `${u} fetched`);
        eq(m.uiArtLoads(), 1, 'real loads');
      } finally { b.restore(); }
    },
  },
  {
    name: 'uiload: the shared art is what a fresh load gives (no change in what is drawn)',
    fn: async () => {
      const b = stubBrowser();
      try {
        const f = font();
        const shared = await (await load()).loadUiArt({ font: f });
        const own = await (await load()).loadUiArt({ font: f });
        eq(Object.keys(shared).sort().join(), Object.keys(own).sort().join(), 'art keys');
        for (const k of ['ui', 'win', 'num', 'numBig', 'heads', 'portraits', 'party'])
          eq(JSON.stringify(shared[k]), JSON.stringify(own[k]), `art.${k}`);
        for (const k of ['chars', 'icons', 'npcArt'])
          eq(Object.keys(shared[k]).sort().join(), Object.keys(own[k]).sort().join(), `art.${k} entries`);
        for (const k of ['uiImg', 'winImg', 'numImg', 'headsImg', 'portraitsImg', 'logo', 'partyImg'])
          eq(shared[k].src, own[k].src, `art.${k}`);
        assert(Object.keys(shared.icons).length >= 5 && Object.keys(shared.chars).length === 5, 'icon and class atlases present');
        assert(shared.font === f && shared.large.fallback === f, 'the caller font is kept');
      } finally { b.restore(); }
    },
  },
  {
    name: 'uiload: another font loads its own art, and a failed load is tried again',
    fn: async () => {
      const b = stubBrowser();
      try {
        const m = await load();
        const a = await m.loadUiArt({ font: font() }), c = await m.loadUiArt({ font: font() });
        assert(a !== c && c.font !== a.font, 'per font');
        eq(m.uiArtLoads(), 2, 'two fonts, two loads');
      } finally { b.restore(); }
      let broken = true;
      const b2 = stubBrowser({ fail: (u) => broken && u === 'assets/ui/ui.png' });
      try {
        const m = await load(), f = font();
        let threw = false;
        try { await m.loadUiArt({ font: f }); } catch (e) { threw = /ui image failed/.test(e.message); }
        assert(threw, 'a missing required image still rejects, as before');
        broken = false;
        const art = await m.loadUiArt({ font: f });
        assert(art && art.uiImg, 'the next call loads again');
        eq(m.uiArtLoads(), 2, 'the failed load was not cached');
      } finally { b2.restore(); }
    },
  },
  {
    name: 'uiload: the boot callers go through loadUiArt and nothing else fetches the UI files',
    fn: () => {
      for (const f of ['src/ui/ui.js', 'src/replay/replay_ui.js', 'src/chronicle/chronicle.js']) {
        const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
        assert(/loadUiArt\(\{ font \}\)/.test(s), `${f} asks loadUiArt`);
      }
      const src = path.join(ROOT, 'src');
      const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []));
      for (const f of walk(src)) {
        if (f.endsWith(path.join('ui', 'uiassets.js'))) continue;
        const s = fs.readFileSync(f, 'utf8');
        assert(!/['"`]assets\/icons\/(abilities24|items16|talents16)\.(png|json)/.test(s), `${path.relative(ROOT, f)} fetches an icon atlas itself`);
      }
    },
  },
];
