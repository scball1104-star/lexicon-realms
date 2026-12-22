// Lane peyfix (player notes 2026-12-21): lava looks like lava on the maps, every item has an icon that draws, every bag
// slot can be reached on a phone, the helmet can be hidden, and heroes 1 to 19 level faster while 20 and up do not change.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { assert, eq, newWorld } from './_helpers.mjs';
import { buildContent, ZONES } from '../../src/data/maps/index.js';
import { zoneFields, prepare, bakeVellum, mapName } from '../../src/ui/mapart.js';
import { createMinimapBook } from '../../src/ui/minimap.js';
import { createGfx, FALLBACK_ICON } from '../../src/ui/gfx.js';
import { bagShape, bagGrid, hitPx } from '../../src/ui/layout.js';
import { bagCapacity } from '../../src/sim/loot.js';
import { heroSpec } from '../../src/render3d/gear.js';
import { xpRate, killBand } from '../../src/sim/progression.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(src(p));

/** An 8-bit, non-interlaced PNG (RGBA, RGB or palette) as { w, alpha(x, y), lum(x, y) }. */
function png(file) {
  const b = fs.readFileSync(path.join(ROOT, file));
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20), type = b[25], bpp = { 6: 4, 2: 3, 3: 1 }[type];
  assert(b[24] === 8 && bpp && !b[28], `${file}: a PNG this test can read`);
  const idat = []; let pal = null, trns = null;
  for (let p = 8; p < b.length;) {
    const n = b.readUInt32BE(p), t = b.toString('latin1', p + 4, p + 8), d = b.subarray(p + 8, p + 8 + n);
    if (t === 'IDAT') idat.push(d); else if (t === 'PLTE') pal = d; else if (t === 'tRNS') trns = d;
    p += 12 + n;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), st = w * bpp, out = Buffer.alloc(st * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (st + 1)];
    for (let x = 0; x < st; x++) {
      const a = x >= bpp ? out[y * st + x - bpp] : 0, u = y ? out[(y - 1) * st + x] : 0, c = y && x >= bpp ? out[(y - 1) * st + x - bpp] : 0;
      const pa = Math.abs(u - c), pb = Math.abs(a - c), pc = Math.abs(a + u - 2 * c);
      const add = f === 1 ? a : f === 2 ? u : f === 3 ? (a + u) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? u : c) : 0;
      out[y * st + x] = (raw[y * (st + 1) + 1 + x] + add) & 255;
    }
  }
  const px = (x, y) => { const i = (y * w + x) * bpp; if (type === 3) { const k = out[i]; return [pal[k * 3], pal[k * 3 + 1], pal[k * 3 + 2], trns && k < trns.length ? trns[k] : 255]; } return [out[i], out[i + 1], out[i + 2], type === 6 ? out[i + 3] : 255]; };
  return { w, h, px };
}

const ATLASES = ['abilities24', 'abilities16', 'talents16', 'items16', 'prof16', 'mounts16', 'mounts24'];
/** The real icon lookup (gfx.js) over the real atlases, with images this test can read. */
function realGfx() {
  const icons = {};
  for (const k of ATLASES) icons[k] = { json: json(`assets/icons/${k}.json`), img: png(`assets/icons/${k}.png`) };
  return createGfx({ ui: json('assets/ui/ui.json'), uiImg: png('assets/ui/ui.png'), win: { frames: {}, colors: {} }, font: {}, icons, makeCanvas: () => null });
}
/** Why an icon cannot be seen, or null: it must resolve, lie inside its sheet, fill some of its box and not be all dark. */
function unseen(g, name) {
  const r = name ? g.iconSrc(name, true) : null;
  if (!r) return 'no atlas holds it';
  const [x0, y0, w, h] = r.f;
  if (x0 < 0 || y0 < 0 || x0 + w > r.img.w || y0 + h > r.img.h) return 'its frame is off the sheet';
  let solid = 0, bright = 0;
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) { const p = r.img.px(x, y); if (p[3] > 60) { solid++; if (Math.max(p[0], p[1], p[2]) > 90) bright++; } }
  return solid < w * h * 0.12 ? 'its pixels are empty' : bright < 10 ? 'it is all dark' : null;
}

const C = buildContent();
const hue = (r, g, b) => (r > g * 1.35 && r > b * 1.6 ? 'lava' : b >= r ? 'blue' : 'other');

export const tests = [
  {
    name: 'peyfix map: Emberpeak lava paints orange on the vellum map and the flat map, its crossings read as crust',
    fn() {
      const z = ZONES.emberpeak, F = zoneFields(z);
      assert(F.names.includes('lava') && F.names.includes('lava_crust') && !F.names.includes('ink'), `names ${F.names}`);
      const li = F.names.indexOf('lava'), P = prepare(F);
      const isL = (x, y) => F.terr[y * z.w + x] === li;
      let seen = 0;
      for (let y = 2; y < z.h - 2 && seen < 12; y += 7) for (let x = 2; x < z.w - 2 && seen < 12; x++) {
        let all = true;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!isL(x + dx, y + dy)) all = false;
        if (!all) continue;
        const im = bakeVellum(P, 4, x, y, 1, 1);
        let r = 0, g = 0, b = 0; for (let i = 0; i < im.data.length; i += 4) { r += im.data[i]; g += im.data[i + 1]; b += im.data[i + 2]; }
        eq(hue(r, g, b), 'lava', `vellum at ${x},${y}: ${[r, g, b].map((v) => Math.round(v / 16))}`);
        seen++; x += 40;
      }
      assert(seen >= 6, `sampled ${seen} lava tiles`);
      const fills = [];
      const ctx = { fillRect(x, y) { fills.push([this.fillStyle, x, y]); } };
      createMinimapBook({ emberpeak: z }, () => ({ getContext: () => ctx }), { art: false }).image('emberpeak', 1);
      const lavaCells = fills.filter(([, x, y], i) => i < z.w * z.h && isL(x, y));
      assert(lavaCells.length > 3000 && lavaCells.every(([c]) => c === '#f0641e'), 'the flat map paints every lava tile orange');
    },
  },
  {
    name: 'peyfix map: ink and water in every other zone keep their names, so their maps do not change',
    fn() {
      for (const z of Object.values(ZONES)) {
        if (z.style === 'forge') continue;
        assert(!z.lava, `${z.id}: a lava zone outside the forge style needs a look`);
        for (const [ch, t] of Object.entries(z.legend)) eq(mapName(z, ch, t), t, `${z.id} ${ch}`);
        eq(prepare(zoneFields({ ...z, w: Math.min(z.w, 40), h: Math.min(z.h, 40), decor: [], overlays: [] })).lava, null, `${z.id}: no lava field`);
      }
    },
  },
  {
    name: 'peyfix icons: every item in the game has an icon that is in a loaded atlas and draws pixels you can see',
    fn() {
      const g = realGfx(), bad = [];
      for (const it of Object.values(C.items)) { const why = unseen(g, it.icon); if (why) bad.push(`${it.id} (${it.icon}): ${why}`); }
      assert(Object.keys(C.items).length > 1300, 'the whole item table');
      eq(bad.length, 0, `items you could not see: ${bad.slice(0, 60).join('; ')}`);
      // worn and rolled pieces pick their icon by armor and weapon type (sim/loot.js resolveItem)
      for (const slot of ['head', 'chest', 'legs', 'feet', 'hands']) for (const a of Object.keys(C.armorTypes)) eq(unseen(g, `armor_${slot}_${a}`), null, `armor_${slot}_${a}`);
      for (const w of Object.keys(C.weaponTypes)) eq(unseen(g, `weapon_${w}`), null, `weapon_${w}`);
    },
  },
  {
    name: 'peyfix icons: every item a foe, rare, chest or quest can give is in the item table (so the icon test covers it)',
    fn() {
      const miss = new Set(), need = (id, from) => { if (id && !C.items[id]) miss.add(`${id} from ${from}`); };
      for (const [id, m] of Object.entries(C.mobs)) { const L = m.loot || {}; need(L.junk, id); for (const r of L.table || []) need(r.item, id); }
      for (const [id, q] of Object.entries(C.quests)) { const r = q.rewards || {}; for (const it of [...(r.items || []), ...(r.choice || [])]) need(typeof it === 'string' ? it : it.item, id); }
      eq([...miss].join(', '), '', 'loot that is not an item');
    },
  },
  {
    name: 'peyfix icons: an icon no atlas holds draws the bag icon, never nothing',
    fn() {
      const g = realGfx(), drawn = [];
      const ctx = { globalAlpha: 1, drawImage: (...a) => drawn.push(a) };
      g.iconIn(ctx, 'no_such_icon', 0, 0, 20, 20);
      eq(drawn.length, 1, 'something is drawn');
      eq(JSON.stringify(drawn[0].slice(1, 5)), JSON.stringify(g.iconSrc(FALLBACK_ICON).f.slice(0, 4)), 'the bag icon');
      g.iconIn(ctx, null, 0, 0, 20, 20);
      eq(drawn.length, 1, 'no name still draws nothing');
      eq(unseen(g, FALLBACK_ICON), null, 'the fallback itself can be seen');
    },
  },
  {
    name: 'peyfix bags: every slot is on the screen or one page away, for every bag size, on PC and five phones',
    fn() {
      const packs = Math.max(...Object.values(C.items).map((i) => i.bagSlots || 0));
      const big = Object.values(C.items).find((i) => i.bagSlots === packs).id;
      const max = bagCapacity({ bags: ['starter_satchel', big, big, big], level: 50 }, C) + 2;
      for (const minHit of [15, hitPx(1.6), hitPx(1.3), hitPx(1.08), 44]) for (const foot of [26, 31]) for (const extra of [0, 34, 58, 102]) for (const wide of [false, true]) {
        for (let n = 12; n <= max; n++) {
          const s = bagShape(n, { minHit, foot, extra, wide }), tag = `n ${n} hit ${minHit} extra ${extra} wide ${wide}`;
          const r = { x: 616 - s.w, y: Math.max(20, 340 - s.h), w: s.w, h: s.h };
          assert(s.per * s.pages >= n, `${tag}: pages hold every slot`);
          assert(r.x >= 200 && r.y + r.h <= 352, `${tag}: window ${JSON.stringify(r)} on the 640x360 layer`);
          for (const c of bagGrid(r, s.per, { minHit })) assert(c.y + c.h <= r.y + r.h - foot - (s.btnH ? s.btnH + 2 : 0) + 1 && c.x >= r.x && c.x + c.w <= r.x + r.w, `${tag}: cell ${c.i} inside`);
        }
      }
      for (let n = 12; n <= max; n++) eq(bagShape(n, { minHit: 15 }).pages, 1, `PC never pages (${n})`);
    },
  },
  {
    name: 'peyfix helm: helm_show hides the worn helmet on the model only; stats stay; the snapshot, the save and a reload keep it',
    fn() {
      const { world, content } = newWorld(21);
      const app = { skin: 1, hair: 2, beard: 1 };
      const id = world.addPlayer({ name: 'Bare', cls: 'warden', level: 12, app });
      const e = world.state.ents.find((o) => o.id === id);
      const helm = Object.values(content.items).find((i) => i.slot === 'head' && i.kind === 'armor' && /rare|epic|set/.test(i.rarity) && (i.armorType === 'plate' || i.armorType === 'class' || (i.armorType || []).includes('plate')));
      e.equip.head = { item: helm.id }; world.internals.stats.recalc(e); world.step();
      const pub = () => world.snapshot().entities.find((o) => o.id === id);
      const spec = (p) => heroSpec(p.cls, p.look, p.equip, content.items, p.app);
      const on = pub(), sOn = spec(on), stats = JSON.stringify(on.stats);
      assert(sOn.helm && !sOn.hair, 'worn: a helm, no hair through it');
      assert(!('noHelm' in on) && !on.equip.head.hidden, 'the default adds nothing to the snapshot');
      world.enqueue(id, { t: 'helm_show', on: false }); world.step();
      const off = pub(), sOff = spec(off);
      eq(off.noHelm, true, 'the snapshot says so (co-op friends draw from it)');
      assert(!sOff.helm && sOff.hair && sOff.beard && sOff.parts.head === null, 'hidden: hair and beard are back');
      eq(sOff.outfit.key, spec({ ...on, equip: { ...on.equip, head: null } }).outfit.key, 'dressed exactly as with no helmet');
      assert(sOff.sig !== sOn.sig, 'the model rebuilds');
      eq(JSON.stringify(off.stats), stats, 'stats unchanged');
      eq(JSON.stringify(e.equip.head), JSON.stringify({ item: helm.id }), 'the worn item itself is untouched');
      const save = world.saveFields(id);
      eq(save.noHelm, true, 'saved');
      const w2 = newWorld(22).world, id2 = w2.addPlayer({ name: 'Bare', cls: 'warden', level: 12, app, equip: e.equip, noHelm: save.noHelm });
      w2.step(); eq(w2.snapshot().entities.find((o) => o.id === id2).noHelm, true, 'restored');
      world.enqueue(id, { t: 'helm_show', on: true }); world.step();
      assert(!pub().noHelm && spec(pub()).sig === sOn.sig, 'shown again, the same look as before');
      assert(!('noHelm' in world.saveFields(id)), 'an old save and a shown helmet look the same (no save version bump)');
      assert(/noHelm: s\.noHelm === true/.test(src('src/main.js')), 'main.js passes it back on load');
    },
  },
  {
    name: 'peyfix helm: taking the helmet off by the normal unequip works',
    fn() {
      const { world, content } = newWorld(23);
      const id = world.addPlayer({ name: 'Off', cls: 'warden', level: 5 });
      const e = world.state.ents.find((o) => o.id === id);
      const helm = Object.values(content.items).find((i) => i.slot === 'head' && i.kind === 'armor').id;
      e.equip.head = { item: helm };
      world.enqueue(id, { t: 'unequip', slot: 'head' }); world.step();
      assert(!e.equip.head && e.bag.some((s) => s.item === helm), 'off the head, into the bags');
    },
  },
  {
    name: 'peyfix xp: heroes 1 to 19 earn 1.25x to 1.35x a kill and about a tenth more a quest; 20 and up exactly as before',
    fn() {
      const P = C.progression, old = { xpRate: [[3, 1], [9, 0.75], [19, 0.65], [29, 1], [34, 0.9], [39, 0.7], [44, 0.6], [49, 0.55]] };
      for (let L = 1; L <= 50; L++) {
        const q = xpRate(P, L) / xpRate(old, L), k = q * killBand(P, L);
        if (L <= 19) assert(q >= 1.08 && q <= 1.12 && k >= 1.25 && k <= 1.35, `level ${L}: quest x${q.toFixed(3)}, kill x${k.toFixed(3)}`);
        else assert(q === 1 && k === 1, `level ${L} unchanged`);
      }
      eq(P.killXp.mul, 1.3, 'the global kill multiplier is not raised');
    },
  },
];
