// The UI's own art loader (assets/ui/ + the class sprite atlases for the creation preview). Separate from
// src/core/assets.js so the HUD owns its files: copied from Lexicon Quest next/assets/ui (Scott's art) on 2026-11-19,
// plus logo_realms.png (qa/ui/make_logo.py).
//
//   const art = await loadUiArt({ font })     font: the BitmapFont main.js already built from assets/ui/font.json
//
// Loaded once per font (uiload lane, 2026-11-29): ui.js, the replays (src/replay/replay_ui.js) and the chronicle
// (src/chronicle/chronicle.js) all ask for the art at boot, and each call used to fetch every image and atlas again
// (about 100 duplicate title requests). Every caller now shares one in-flight promise and one art object, which no
// caller writes to. A failed load is forgotten so the next call tries again. uiArtLoads() counts real loads (qa).
import { BitmapFont, setNamedColors } from '../core/font.js';
import { loadImage as sharedImage, loadJson as sharedJson } from '../core/assets.js';

export const CLASS_IDS = ['warden', 'mender', 'scribe', 'wayfinder', 'inkblade'];

const IMAGES = {
  ui: 'assets/ui/ui.png', window: 'assets/ui/window.png', large: 'assets/ui/font_large.png', num: 'assets/ui/font_num.png',
  heads: 'assets/ui/heads.png', portraits: 'assets/ui/portraits.png', logo: 'assets/ui/logo_realms.png',
  party: 'assets/sprites/lq/party_field.png',   // (title_backdrop.png, Lexicon Quest's key art, is no longer loaded: Scott 2026-11-27)
};
const JSON_FILES = {
  ui: 'assets/ui/ui.json', window: 'assets/ui/window.json', large: 'assets/ui/font_large.json', num: 'assets/ui/font_num.json',
  numBig: 'assets/ui/font_num_big.json', heads: 'assets/ui/heads.json', portraits: 'assets/ui/portraits.json',
  party: 'assets/sprites/lq/party_field.json',
};

// Through the shared URL-keyed cache in core (uicache lane, 2026-11-29): the files src/core/assets.js also loads
// (font_num, party_field, the class atlas json) are fetched once between the two. The messages keep their "ui" prefix.
const loadImage = (url) => sharedImage(url).catch((e) => { throw new Error(`ui ${e.message}`); });
const loadJson = (url) => sharedJson(url).catch((e) => { throw new Error(`ui ${e.message}`); });
const optional = (p) => p.catch(() => null);

const cache = new WeakMap();   // font -> Promise<art>
const NO_FONT = {};
let loads = 0;
export const uiArtLoads = () => loads;

export function loadUiArt({ font }) {
  const key = font || NO_FONT;
  let p = cache.get(key);
  if (!p) {
    loads++;
    p = loadUiArtOnce(font);
    cache.set(key, p);
    p.catch(() => { if (cache.get(key) === p) cache.delete(key); });
  }
  return p;
}

async function loadUiArtOnce(font) {
  const img = {}, js = {};
  await Promise.all([
    ...Object.entries(IMAGES).map(([k, u]) => loadImage(u).then((v) => { img[k] = v; })),
    ...Object.entries(JSON_FILES).map(([k, u]) => loadJson(u).then((v) => { js[k] = v; })),
  ]);
  // class atlases (art agent): optional, the preview falls back to the LQ hero sprite
  const chars = {};
  await Promise.all(CLASS_IDS.map(async (c) => {
    const [j, i] = await Promise.all([optional(loadJson(`assets/sprites/chars/${c}.json`)), optional(loadImage(`assets/sprites/chars/${c}.png`))]);
    if (j && i) chars[c] = { json: j, img: i };
  }));
  // the Realms icon atlases (art lane, assets/icons/): optional, the HUD falls back to ui.png icons
  const icons = {};
  await Promise.all(['abilities24', 'abilities16', 'talents16', 'items16', 'prof16', 'mounts16', 'mounts24'].map(async (k) => {
    const [j, i] = await Promise.all([optional(loadJson(`assets/icons/${k}.json`)), optional(loadImage(`assets/icons/${k}.png`))]);
    if (j && i) icons[k] = { json: j, img: i };
  }));
  // npc heads and portraits (art lane, INTEGRATION_TODO 16): keyed by npc id through each json's `npcs` map; optional
  const npcArt = {};
  await Promise.all([['heads', 'npc_heads'], ['portraits', 'npc_portraits']].map(async ([k, f]) => {
    const [j, i] = await Promise.all([optional(loadJson(`assets/portraits/${f}.json`)), optional(loadImage(`assets/portraits/${f}.png`))]);
    if (j && i) npcArt[k] = { json: j, img: i };
  }));
  setNamedColors(js.ui.textColors);
  setNamedColors(js.ui.rarity);
  const large = new BitmapFont(js.large, img.large, { id: 'large', fallback: font });
  return {
    ui: js.ui, uiImg: img.ui, win: js.window, winImg: img.window,
    font, large, num: js.num, numBig: js.numBig, numImg: img.num,
    heads: js.heads, headsImg: img.heads, portraits: js.portraits, portraitsImg: img.portraits,
    logo: img.logo, party: js.party, partyImg: img.party, chars, icons, npcArt,
  };
}
