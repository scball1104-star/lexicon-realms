// Gear: which outfit parts, dyes, helms, capes and weapons a hero wears, from the player's class, look and EQUIPPED
// items (snapshot `equip`), plus the code-built pieces the free packs do not have. The code-built pieces are ported
// from the approved hero mockup (D:\LQOnline\mockups3d_hero\js\gear.js).
//
//   heroSpec(cls, look, equip, items) -> spec   (spec.sig changes whenever the hero would look different)
//   npcSpec(template, sprite)         -> spec   (townsfolk and trainers wear the same outfits)
//   await dress(L, ch, spec, layer)   -> { lights: [{ obj, color, k }] }  weapons, helm, cape, rare effects onto an assembled body
import * as THREE from '../vendor/three/three.module.min.js';
import { mergeGeometries } from '../vendor/three/addons/utils/BufferGeometryUtils.js';
import { addCape, dyeMaterial } from './hero.js';
import { radial, woodTex, leatherTex, woolTex, seeded } from './textures.js';
import { LOOKS, HAIRS, HEIGHTS, DYES, NPC_BODY, appFor, lookWithApp, fromLook } from '../data/appearance.js';   // wave 6: the customization kit
import { SPECIES } from '../data/species.js';   // species slice 1: a people's first-pass look (species_kit.js); null/Hearthkin = today's
import { TUBE, wearQuiver } from './quiver_fit.js';   // propfix: the quiver laid on the wearer's own back, with its strap
import { legendsWorn, dressLegend, LEGEND_ITEMS } from './legend_kit.js';   // the five skill legendaries' looks (2026-11-27)
import { outfitFor, liftTo, LUM_FLOOR } from './outfit/catalog.js';   // our own garments (outfitforge, 2026-11-28): what is worn shows
import { greatsword, twoHandGrip } from './twohand.js';   // greatbag: Greatblade's sword in both hands
import { holdInHand, onForearm, wristTo, turnWrist, shieldArm, keepWrist, wristLimit } from './grip_fit.js';   // gearfit: a held weapon sits in the wearer's own closed hand
import { guardProps } from './body_guard.js';   // bodyfit: what is held does not pass through the hero
import { helmFit, helmFitKey, shapeHelm, chinUnderPlate } from './helm_fit.js';   // helmfit: a helm shaped for the head it sits on

// ?outfit=0: today's pack outfits (Peasant / Ranger) instead of our own, for an A/B look
export const OUTFITS_ON = !(typeof location !== 'undefined' && /[?&]outfit=0/.test(location.search || ''));

const RAR_GLOW = { magic: '#6f8cff', rare: '#ffb050', epic: '#a335ee', legendary: '#ff8a2a', set: '#3cdc6a' };
const RANK = { common: 0, magic: 1, rare: 2, epic: 2, legendary: 3, set: 3 };      // epic (purple, 2026-11-22): a rare's look, its own glow

// ---------- the five classes, three looks each (the art lane's look notes: assets/sprites/chars/<cls>.json) ----------
const SKIN = { light: '#fff0e4', medium: '#d8a283', dark: '#8f5d45' };
// today's three looks per class now live in src/data/appearance.js (wave 6: the UI and the sim read them too), unchanged
export { LOOKS };
const ALT_MAP = { peasant2: 'tex/T_Peasant_2_BaseColor.jpg', ranger3: 'tex/T_Ranger_3_BaseColor.jpg' };
const CLASS_ARMOR = { warden: 'plate', mender: 'cloth', scribe: 'cloth', wayfinder: 'mail', inkblade: 'leather' };
const CLASS_WEAPONS = { warden: ['sword', 'shield'], mender: ['rod', 'bell'], scribe: ['quill', 'book'], wayfinder: ['bow', null], inkblade: ['dagger', 'dagger'] };

/** One equip entry -> { id, rarity, armor, weapon } (unknown ids still give the slot's class default). */
function itemOf(entry, items, cls, slot) {
  if (!entry) return null;
  const id = typeof entry === 'string' ? entry : entry.item;
  const inst = typeof entry === 'string' ? null : entry.inst || null;
  const def = (items && items[id]) || {};
  const rarity = (inst && inst.rarity) || def.rarity || 'common';
  let armor = (inst && inst.armorType) || def.armorType || null;
  if (Array.isArray(armor)) armor = armor.includes(CLASS_ARMOR[cls]) ? CLASS_ARMOR[cls] : armor[0];
  if (armor === 'class' || (!armor && ['head', 'chest', 'legs', 'feet', 'hands'].includes(slot))) armor = CLASS_ARMOR[cls];
  let weapon = (inst && inst.weaponType) || def.weaponType || null;
  if (Array.isArray(weapon)) weapon = weapon.find((w) => CLASS_WEAPONS[cls].includes(w)) || weapon[0];
  if (!weapon && (slot === 'main' || slot === 'two')) weapon = CLASS_WEAPONS[cls][0];
  if (!weapon && slot === 'off') weapon = CLASS_WEAPONS[cls][1];
  return { id, rarity, armor, weapon, rank: RANK[rarity] || 0 };
}

function slotDye(base, it) {
  const d = { ...(base || { hue: 0, sat: 1, val: 1 }) };
  if (!it) return d;
  if (it.rank === 1) d.rim = [RAR_GLOW.magic, 0.1, 3.0];
  if (it.rank >= 2) { d.val = (d.val || 1) * 0.6; d.metalGlow = [RAR_GLOW[it.rarity] || RAR_GLOW.rare, 1.0]; d.rim = [RAR_GLOW[it.rarity] || RAR_GLOW.rare, 0.22, 3.0]; }
  return d;
}

/** The helm as drawn: a great helm's silhouette follows the head piece's tier (outfit): sallet for dungeon pieces, a
 *  crested helm for the sets, the horned great helm only for the raid. */
export function helmStyle(h, spec) {
  const ht = spec.outfit && spec.outfit.tiers ? spec.outfit.tiers.head : null;
  return h.style !== 'great' ? h.style : ht === 'raid' ? 'horned' : ht === 'set' ? 'crested' : ht === 'dungeon' ? 'sallet' : 'great';
}
export const CLOSED_HELMS = new Set(['great', 'crested', 'horned']);   // a face plate down to the chin
/** helmfit: under a face plate the beard is gone (it is under the steel, not through it). Taken off the body at
 *  dress time, so the spec, its signature and old saves stay exactly as they were. Returns true when it did. */
export function underHelm(ch, style) {
  if (!CLOSED_HELMS.has(style) || !ch.meshes || !(ch.meshes.beard || []).length) return false;
  for (const p of ch.meshes.beard) p.removeFromParent();
  ch.meshes.beard = [];
  return true;
}

/** The look of a hero from class, look index and equipped items. */
export function heroSpec(cls, look, equip = {}, items = null, app = null, species = null) {
  const C = LOOKS[cls] ? cls : 'warden';
  // species slice 1: a people with its own look rides on a kit app (custom_kit.js tones the skin); Hearthkin, an unknown
  // id or none (every hero with the flag off: the snapshot carries no species then) is today's spec, byte for byte
  const sl = typeof species === 'string' && Object.hasOwn(SPECIES, species) && SPECIES[species].look ? SPECIES[species].look : null;
  if (sl && !app) app = fromLook(C, look);
  // wave 6: a hero's own appearance (src/data/appearance.js) laid over its look; no app = today's look, unchanged
  const a = appFor(C, look, app);
  const lk = a ? lookWithApp(LOOKS[C][Math.max(0, Math.min(2, look | 0))], a) : LOOKS[C][Math.max(0, Math.min(2, look | 0))];
  const sx = lk.base === 'female' ? 'Female' : 'Male';
  const bare = !!(equip && equip.head && equip.head.hidden);   // peyfix: the hero hides the helmet (sim noHelm): drawn as if none is worn
  if (bare) equip = { ...equip, head: null };
  const it = {};
  for (const s of ['main', 'off', 'two', 'head', 'chest', 'legs', 'feet', 'hands', 'trinket']) it[s] = itemOf(equip && equip[s], items, C, s);
  const main = it.two || it.main;
  const two = !!(main && equip.main && equip.main.twoHand && main.weapon === 'sword');   // greatbag: src/sim/hands.js marks it
  const chest = it.chest;
  const ranger = (a) => a === 'plate' || a === 'mail' || a === 'leather';
  const outfit = (a) => (ranger(a) ? 'Ranger' : 'Peasant');
  // plate's common starter chest is the padded jerkin: Peasant cut; magic and up plate is the Ranger kit with a pauldron
  const chestCut = chest ? (chest.armor === 'plate' && chest.rank === 0 ? 'Peasant' : outfit(chest.armor)) : (C === 'wayfinder' || C === 'inkblade' ? 'Ranger' : 'Peasant');
  const parts = {
    body: `${sx}_${chestCut}_Body`,
    arms: `${sx}_${it.hands ? outfit(it.hands.armor) : chestCut}_Arms`,
    legs: `${sx}_${it.legs ? outfit(it.legs.armor) : chestCut}_Legs`,
    feet: it.feet && ranger(it.feet.armor) ? (sx === 'Male' ? 'Male_Ranger_Feet_Boots' : 'Female_Ranger_Feet') : chestCut === 'Ranger' ? (sx === 'Male' ? 'Male_Ranger_Feet_Boots' : 'Female_Ranger_Feet') : `${sx}_Peasant_Feet`,
    head: null, shoulders: null,
  };
  const plateUp = (chest && chest.armor === 'plate' && chest.rank >= 1) || (it.head && it.head.armor === 'plate' && it.head.rank >= 1);
  if (plateUp || (chest && chest.armor === 'mail' && chest.rank >= 2)) parts.shoulders = sx === 'Male' ? 'Male_Ranger_Acc_Pauldron' : 'Female_Ranger_Acc_Pauldrons';
  let helm = null, hood = false;
  if (it.head) {
    if (it.head.armor === 'plate' || it.head.armor === 'mail') helm = { style: it.head.rank >= 2 ? 'great' : 'nasal', rank: it.head.rank, rarity: it.head.rarity };
    else hood = true;
  } else if (lk.helmed && !bare) helm = { style: 'nasal', rank: 0, rarity: 'common' };
  if (lk.hood && !helm) hood = true;
  // the skill legendaries (legend_kit.js): the Cowl is its own code-built hood, so no Ranger hood under it
  const legend = legendsWorn(equip);
  const cowl = legend.includes('unwritten_cowl') && it.head && it.head.id === 'unwritten_cowl';
  if (cowl) { helm = null; hood = true; }
  // the Surveyor's Brim (margin_legends.js) is its own hat: no helm or CC0 hood, no hair through its crown; the outfit's
  // head piece is worn close under it (as under a helm), and the hat is its one idle tell (no shoulder embers)
  const brim = legend.includes('surveyors_brim') && it.head && it.head.id === 'surveyors_brim';
  if (brim) { helm = null; hood = false; }
  if (hood && !cowl) parts.head = sx === 'Male' ? 'Male_Ranger_Head_Hood' : 'Female_Ranger_Head_Hood';
  const dye = {}, map = {};
  const per = { body: chest, arms: it.hands || chest, legs: it.legs, feet: it.feet, head: it.head, shoulders: chest };
  for (const s of Object.keys(parts)) {
    if (!parts[s]) continue;
    const cut = /Ranger/.test(parts[s]) ? 'ranger' : 'peasant';
    const rare = per[s] && per[s].rank >= 2;
    if (rare) map[s] = cut === 'ranger' ? ALT_MAP.ranger3 : ALT_MAP.peasant2;
    else if (lk.map && cut === 'peasant') map[s] = ALT_MAP[lk.map];
    dye[s] = slotDye(lk.dye, per[s]);
  }
  const topRank = Math.max(chest ? chest.rank : 0, it.head ? it.head.rank : 0);
  const cape = chest && chest.rank >= 1 ? { color: lk.cape, rank: chest.rank, rarity: chest.rarity } : null;
  const weapons = CLASS_WEAPONS[C];
  const spec = {
    kind: 'hero', cls: C, base: lk.base, hair: helm || hood || brim ? null : lk.hair, beard: lk.beard || null, hairColor: lk.hairColor,
    skinTint: SKIN[lk.skin], parts, dye, map, helm,
    cape, main: main ? { kind: main.weapon || weapons[0], rank: main.rank, rarity: main.rarity, ...(two ? { two } : {}) } : null,
    off: it.off && !two ? { kind: it.off.weapon || weapons[1], rank: it.off.rank, rarity: it.off.rarity } : null,
    trinket: it.trinket && it.trinket.rank >= 2 ? RAR_GLOW[it.trinket.rarity] || RAR_GLOW.rare : null,
    topRank, scale: 1,
  };
  spec.sig = JSON.stringify([C, look | 0, parts, map, dye, helm, cape, spec.main, spec.off, spec.trinket]);
  if (legend.length) { spec.legend = legend; spec.sig = JSON.stringify([spec.sig, legend]); }   // only then: every other spec stays as it was
  if (OUTFITS_ON) {
    // our own outfit: every armor slot's item picks its piece and tier (src/render3d/outfit/catalog.js)
    const dyeApp = a ? { dye: DYES[a.dye] && DYES[a.dye].hex, trim: DYES[a.trim] && DYES[a.trim].hex } : null;
    spec.outfit = outfitFor({ cls: C, base: lk.base, equip, items, lk, app: dyeApp, helmed: !!helm || brim });
    if (brim && spec.outfit.fx) spec.outfit = { ...spec.outfit, fx: null };
    spec.sig = JSON.stringify([spec.sig, spec.outfit.key]);
  }
  if (a) {     // the kit's finish (custom_kit.js) tones the skin, so no tint; height is the body's scale
    Object.assign(spec, { skinTint: null, app: a, codeHair: spec.hair ? HAIRS[a.hair].code || null : null, scale: HEIGHTS[a.height] });
    spec.sig = JSON.stringify([spec.sig, a]);
  }
  if (sl) {     // species slice 1: the parts go on a bare head only (a helm or hood folds them away, like hair)
    const bareHead = !helm && !hood && !brim;
    Object.assign(spec, { hair: null, codeHair: null, beard: null, species: { id: species, ...sl, bareHead }, app: { ...spec.app, build: sl.build, ...(sl.eyes != null ? { eyes: sl.eyes } : {}) } });
    if (sl.scale) spec.scale = sl.scale;
    if (sl.parts.includes('wings')) spec.cape = null;   // Lampwings: the folded wings are the cloak
    spec.sig = JSON.stringify([spec.sig, 'sp', species, bareHead]);
  }
  return spec;
}

// ---------- townsfolk ----------
const NPC_LOOKS = {
  mael: { base: 'male', hair: 'Hair_Long', beard: 'Hair_Beard', hairColor: '#c8c8c8', out: 'Peasant', map: 'peasant2', dye: { hue: 0.08, sat: 0.4, val: 1.3 }, main: 'rod', cape: '#4a3a6a' },
  hob: { base: 'male', hair: 'Hair_SimpleParted', beard: 'Hair_Beard', hairColor: '#3a2416', out: 'Peasant', dye: { hue: 0.03, sat: 0.8, val: 0.8 } },
  holt: { base: 'male', hair: null, beard: 'Hair_Beard', hairColor: '#3a2a1a', out: 'Ranger', shoulders: true, helm: 'nasal', dye: { hue: 0.62, sat: 0.6, val: 0.7 }, main: 'sword', off: 'shield', cape: '#2c3f6a' },
  hazel: { base: 'female', hair: 'Hair_Buns', hairColor: '#6a4428', out: 'Peasant', map: 'peasant2', dye: { hue: 0.25, sat: 0.6, val: 1.1 }, main: 'rod' },
  iris: { base: 'female', hair: 'Hair_Long', hairColor: '#2a1a14', out: 'Peasant', dye: { hue: 0.78, sat: 0.8, val: 0.55 }, off: 'book' },
  tess: { base: 'female', hair: 'Hair_Long', hairColor: '#b07a3a', out: 'Ranger', dye: null, main: 'bow' },
  sloe: { base: 'female', hair: null, out: 'Ranger', hood: true, dye: { hue: 0.6, sat: 0.4, val: 0.4 }, main: 'dagger', off: 'dagger' },
  garrick: { base: 'male', hair: 'Hair_Buzzed', beard: 'Hair_Beard', hairColor: '#2a1a10', out: 'Peasant', dye: { hue: 0.0, sat: 0.3, val: 0.45 }, main: 'sword' },
  oren: { base: 'male', hair: 'Hair_SimpleParted', hairColor: '#a07040', out: 'Peasant', map: 'peasant2', dye: { hue: 0.0, sat: 0.2, val: 1.7 } },
  pell: { base: 'male', hair: 'Hair_SimpleParted', beard: 'Hair_Beard', hairColor: '#5a4030', out: 'Peasant', dye: { hue: 0.1, sat: 0.7, val: 0.9 } },
  edda: { base: 'female', hair: 'Hair_Buns', hairColor: '#d0d0d0', out: 'Peasant', map: 'peasant2', dye: { hue: 0.85, sat: 0.4, val: 0.9 } },
  lark: { base: 'female', hair: 'Hair_Buns', hairColor: '#c08040', out: 'Peasant', dye: { hue: 0.5, sat: 0.6, val: 1.0 }, scale: 0.66 },
  lark_escort: { base: 'female', hair: 'Hair_Buns', hairColor: '#c08040', out: 'Peasant', dye: { hue: 0.5, sat: 0.6, val: 1.0 }, scale: 0.66 },
  wick: { base: 'male', hair: 'Hair_SimpleParted', hairColor: '#e0c080', out: 'Peasant', dye: { hue: 0.3, sat: 0.6, val: 1.0 }, scale: 0.66 },
  wynn: { base: 'female', hair: 'Hair_Buns', hairColor: '#8a5a30', out: 'Ranger', dye: { hue: 0.08, sat: 0.5, val: 0.75 } },   // mounts: the Stable Master
  odo: { base: 'male', hair: 'Hair_Long', beard: 'Hair_Beard', hairColor: '#9a9a9a', out: 'Ranger', dye: { hue: 0.1, sat: 0.4, val: 0.7 }, main: 'rod', cape: '#4a4a3a' },
  // cap 35: Ferrick the miller (src/data/weir_works.js), a big bearded man in a flour-grey smock; wet through in the cave
  mr_ferrick: { base: 'male', hair: 'Hair_Buzzed', beard: 'Hair_Beard', hairColor: '#6a5a48', out: 'Peasant', map: 'peasant2', dye: { hue: 0.1, sat: 0.2, val: 1.2 }, scale: 1.08 },
  mr_ferrick_hurt: { base: 'male', hair: 'Hair_Buzzed', beard: 'Hair_Beard', hairColor: '#4a3e32', out: 'Peasant', map: 'peasant2', dye: { hue: 0.1, sat: 0.25, val: 0.95 }, scale: 1.08 },
  // outfit7: Brannoch the elk herder at Last Lamp (src/data/mounts.js, sprite npc_elder): an older bearded man in a
  // weathered brown smock. Without an entry the id hash picked the female body for him
  // wardencall: the Warden's Ashsworn (Iron Muster), Emberpeak's gate guards: plated ranger cut, nasal helm, sword and shield,
  // iron-grey cloth (a hue shift cannot turn every Ranger part red: tried 0.97, 0.72, 0.85) under the Warden's red cape (src/data/appearance.js, the second Warden look)
  warden_ashsworn: { base: 'male', hair: null, beard: 'Hair_Beard', hairColor: '#3a2416', out: 'Ranger', shoulders: true, helm: 'nasal', dye: { hue: 0, sat: 0.2, val: 0.7 }, main: 'sword', off: 'shield', cape: '#6a1c1c' },
  lf_brannoch: { base: 'male', hair: 'Hair_Long', beard: 'Hair_Beard', hairColor: '#8a8478', out: 'Peasant', map: 'peasant2', dye: { hue: 0.07, sat: 0.45, val: 0.8 } },
};
/** heroart2: a townsperson with a hand-made look (NPC_LOOKS) rather than one from the template's hash. */
export const npcNamed = (template) => Object.prototype.hasOwnProperty.call(NPC_LOOKS, template);
export function npcSpec(template, sprite = '') {
  let lk = NPC_LOOKS[template];
  if (!lk) {
    // anyone else: a townsperson from a stable hash of the template id
    let h = 0;
    for (const c of String(template || sprite)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const { r } = seeded(h + 1);
    const fem = NPC_BODY[template] ? NPC_BODY[template] === 'female' : (/penny|nella|mira|tamsin|brindle|old_woman|child_b/.test(`${template} ${sprite}`) || r() < 0.4);
    const hairs = fem ? ['Hair_Long', 'Hair_Buns'] : ['Hair_SimpleParted', 'Hair_Buzzed'];
    lk = { base: fem ? 'female' : 'male', hair: hairs[Math.floor(r() * 2)], beard: !fem && r() < 0.5 && !/child/.test(sprite) ? 'Hair_Beard' : null,
      hairColor: ['#3a2416', '#6a4428', '#b07a3a', '#1a1410', '#8a8a8a'][Math.floor(r() * 5)], out: 'Peasant', map: r() < 0.5 ? 'peasant2' : null,
      dye: { hue: r(), sat: 0.4 + r() * 0.5, val: 0.7 + r() * 0.6 } };
  }
  const sx = lk.base === 'female' ? 'Female' : 'Male';
  const parts = { body: `${sx}_${lk.out}_Body`, arms: `${sx}_${lk.out}_Arms`, legs: `${sx}_${lk.out}_Legs`,
    feet: lk.out === 'Ranger' ? (sx === 'Male' ? 'Male_Ranger_Feet_Boots' : 'Female_Ranger_Feet') : `${sx}_Peasant_Feet`,
    head: lk.hood ? `${sx}_Ranger_Head_Hood` : null, shoulders: lk.shoulders ? (sx === 'Male' ? 'Male_Ranger_Acc_Pauldron' : 'Female_Ranger_Acc_Pauldrons') : null };
  const dye = {}, map = {};
  for (const s of Object.keys(parts)) if (parts[s]) { if (lk.dye) dye[s] = { ...lk.dye }; if (lk.map && /Peasant/.test(parts[s])) map[s] = ALT_MAP[lk.map]; }
  const spec = { kind: 'npc', cls: null, base: lk.base, hair: lk.hair, beard: lk.beard || null, hairColor: lk.hairColor, skinTint: SKIN[['light', 'medium', 'dark'][(String(template).length) % 3]],
    parts, dye, map, helm: lk.helm ? { style: lk.helm, rank: 0, rarity: 'common' } : null, cape: lk.cape ? { color: lk.cape, rank: 0 } : null,
    main: lk.main ? { kind: lk.main, rank: 0, rarity: 'common' } : null, off: lk.off ? { kind: lk.off, rank: 0, rarity: 'common' } : null,
    trinket: null, topRank: 0, scale: lk.scale || 1 };
  spec.sig = 'npc:' + template;
  return spec;
}

// ---------- materials ----------
const M = {
  steel: () => new THREE.MeshStandardMaterial({ color: '#b9c0c8', roughness: 0.3, metalness: 0.9 }),
  darkSteel: () => new THREE.MeshStandardMaterial({ color: '#4a4652', roughness: 0.32, metalness: 0.85 }),
  bronze: () => new THREE.MeshStandardMaterial({ color: '#a06b38', roughness: 0.4, metalness: 0.8 }),
  wood: (c) => new THREE.MeshStandardMaterial({ color: '#ffffff', map: woodTex(c), roughness: 0.8 }),
  leather: (c) => new THREE.MeshStandardMaterial({ color: '#ffffff', map: leatherTex(c), roughness: 0.85 }),
};
const castAll = (g) => { g.traverse((m) => { if (m.isMesh) m.castShadow = true; }); return g; };
/** Merge the rigid meshes of a code-built gear piece that look alike (same material kind, colour, map, side,
 *  emissive) into one mesh each: a quiver of arrows is 3 draw calls instead of 37. Sprites and Points stay. */
function compact(g) {
  g.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), m4 = new THREE.Matrix4();
  const groups = new Map(), drop = [];
  g.traverse((m) => {
    if (!m.isMesh) return;
    const t = m.material;
    const k = [t.type, t.color && t.color.getHexString(), t.map ? t.map.uuid : '', t.side, t.emissive ? t.emissive.getHexString() : '', t.emissiveIntensity || 0, t.metalness, t.roughness].join('|');
    if (!groups.has(k)) groups.set(k, { mat: t, geos: [], cast: false });
    const e = groups.get(k);
    const geo = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone());
    for (const n of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(n)) geo.deleteAttribute(n);
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    geo.applyMatrix4(m4.multiplyMatrices(inv, m.matrixWorld));
    e.geos.push(geo); e.cast = e.cast || m.castShadow; drop.push(m);
  });
  for (const m of drop) { m.parent.remove(m); m.geometry.dispose(); }
  for (const e of groups.values()) {
    const geo = mergeGeometries(e.geos, false);
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, e.mat); mesh.castShadow = e.cast; mesh.receiveShadow = true; g.add(mesh);
  }
  return g;
}

async function propMesh(L, name, { dye = null, scale = 1 } = {}) {
  const g = await L.gltf(`props/${name}.gltf`, { shareMaterials: false });
  const o = g.scene.clone(true);
  o.traverse((m) => { if (!m.isMesh) return; m.castShadow = true; m.receiveShadow = true; m.material = m.material.clone(); if (dye) dyeMaterial(m.material, dye); });
  o.scale.setScalar(scale);
  return o;
}

/** bodyfit: a bow is held across the palm (string towards the arm), and the wrist sets it upright for the draw */
export const BOW_GRIP = { across: true, aim: true, slide: true, turn: 0.7 };

/** bodyfit: a closed book turned to the frame of a book in the hand (grip_fit.js seatBook): spine along y at the back
 *  edge (z = 0), the pages running out to +z, its thickness along x, centred. */
export function bookInHand(bk) {
  const g = new THREE.Group(), turn = new THREE.Group(); g.add(turn); turn.add(bk);
  bk.updateMatrixWorld(true);
  const s = new THREE.Box3().setFromObject(bk).getSize(new THREE.Vector3()), ord = ['x', 'y', 'z'].sort((a, b) => s[a] - s[b]);   // thin, wide, tall
  const ax = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
  // rows: where the model's thin, tall and wide sides go (x, y, z); kept a turn, never a mirror
  const X = ax[ord[0]], Y = ax[ord[2]].clone(), Z = ax[ord[1]].clone(); if (new THREE.Vector3().crossVectors(X, Y).dot(Z) < 0) Y.negate();
  turn.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z).transpose());
  g.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(turn); turn.position.set(-(b.min.x + b.max.x) / 2, -(b.min.y + b.max.y) / 2, -b.min.z);
  g.userData.thick = b.max.x - b.min.x;
  return g;
}

export function wield(ch, obj, hand = 'R', { pos = null, rot = null, grip = {} } = {}) {
  const p = pos || (hand === 'R' ? [0.03, 0.09, 0.03] : [-0.03, 0.09, 0.03]);
  const r = rot || [Math.PI / 2, 0, 0];
  const s = ch.socket(hand === 'R' ? 'hand_r' : 'hand_l', { pos: p, rot: r });
  s.add(obj);
  holdInHand(ch, s, obj, hand === 'R' ? 'r' : 'l', grip);   // gearfit: the hand closes round it, the handle in the fist
  return s;
}

export function helm(style = 'nasal', { color = '#a9b1bb', trim = '#c9a24c', glow = null } = {}) {
  const g = new THREE.Group();
  // helmfit: the steel is open shells (dome, guards, visor, face plate) seen from inside through the face opening, so
  // both sides draw; the dome used to face inward (its points ran top to bottom), so from outside it was see-through
  const steel = new THREE.MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.85, side: THREE.DoubleSide });
  const gold = new THREE.MeshStandardMaterial({ color: trim, roughness: 0.3, metalness: 0.9 });
  const pts = [];
  for (let i = 0; i <= 10; i++) { const a = i / 10 * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(a) * 0.128 + 0.001, Math.sin(a) * 0.15)); }
  const dome = new THREE.Mesh(new THREE.LatheGeometry(pts, 18), steel); dome.scale.set(1, 1, 1.14); dome.userData.band = true; g.add(dome);
  // helmfit: the band stands just out of the face plate and visor, and rounder (it was 0.134 round in 18 sides: its flat
  // sides dipped under the visor's and the plate's, which showed through it in teeth)
  // fit3: and it lies on the steel under it, ring by ring (hugBand below): at 0.141 round it stood 12 mm off the dome's
  // back, an open gold flap in a big swing's side view (verify_helmfit)
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.141, 0.141, 0.032, 36, 8, true), gold); band.scale.set(1, 1, 1.14); band.position.y = 0.012; g.add(band);
  const ridge = new THREE.Mesh(new THREE.TorusGeometry(0.131, 0.009, 6, 18, Math.PI), gold); ridge.rotation.y = Math.PI / 2; ridge.scale.set(1, 1.12, 1.14); g.add(ridge);
  if (style === 'nasal') {
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.11, 0.014), steel); nose.position.set(0, -0.045, 0.152); nose.rotation.x = -0.12; g.add(nose);
    for (const sx of [-1, 1]) {
      const cheek = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.12, 0.11, 10, 1, true, sx > 0 ? 1.15 : Math.PI * 2 - 2.05, 0.9), steel);
      cheek.scale.set(1, 1, 1.14); cheek.position.y = -0.06; g.add(cheek);
    }
  } else if (style === 'sallet') {
    // a sallet (dungeon pieces): the dome sweeps into a long tail over the neck, a visor with one eye slit
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.17, 0.12, 18, 1, true, Math.PI * 0.45, Math.PI * 1.1), steel);
    tail.scale.set(1, 1, 1.14); tail.position.set(0, -0.06, -0.012); tail.rotation.x = 0.18; g.add(tail);
    const visor = new THREE.Mesh(new THREE.CylinderGeometry(0.136, 0.128, 0.1, 18, 1, true, -Math.PI * 0.42, Math.PI * 0.84), steel);
    visor.scale.set(1, 1, 1.16); visor.position.y = -0.03; g.add(visor);
    const slit = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.012, 0.03), new THREE.MeshBasicMaterial({ color: glow || '#120e12' })); slit.position.set(0, -0.02, 0.15); g.add(slit);
  } else {
    const face = new THREE.Mesh(new THREE.CylinderGeometry(0.134, 0.122, 0.19, 18, 1, true, -Math.PI * 0.64, Math.PI * 1.28), steel);
    face.scale.set(1, 1, 1.14); face.position.y = -0.094; face.userData.band = true; g.add(face);
    const slitMat = new THREE.MeshBasicMaterial({ color: glow || '#120e12' });
    const slit = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.016, 0.03), slitMat); slit.position.set(0, -0.035, 0.146); g.add(slit);
    const vslit = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.07, 0.03), slitMat); vslit.position.set(0, -0.075, 0.146); g.add(vslit);
    if (style === 'crested') {
      // the set helm: a tall fin crest front to back, no horns
      const crest = new THREE.Shape(); crest.moveTo(-0.13, 0); crest.quadraticCurveTo(-0.05, 0.12, 0.1, 0.06); crest.lineTo(0.13, 0); crest.lineTo(-0.13, 0);
      const fin = new THREE.Mesh(new THREE.ExtrudeGeometry(crest, { depth: 0.014, bevelEnabled: false }), gold);
      fin.rotation.y = -Math.PI / 2; fin.position.set(0.007, 0.12, 0); g.add(fin);
    }
    if (style === 'horned') for (const sx of [-1, 1]) {
      const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(sx * 0.12, 0.06, 0), new THREE.Vector3(sx * 0.18, 0.08, -0.02), new THREE.Vector3(sx * 0.21, 0.14, -0.06), new THREE.Vector3(sx * 0.2, 0.2, -0.11)]);
      const geo = new THREE.TubeGeometry(curve, 12, 0.024, 7);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) { const t = Math.floor(i / 8) / 12; const c = curve.getPointAt(Math.min(1, t)); const k = 1 - t * 0.85; p.setXYZ(i, c.x + (p.getX(i) - c.x) * k, c.y + (p.getY(i) - c.y) * k, c.z + (p.getZ(i) - c.z) * k); }
      geo.computeVertexNormals();
      g.add(new THREE.Mesh(geo, gold));
    }
  }
  hugBand(g, band);
  return compact(castAll(g));
}
/** fit3: the band laid on the steel it rides: each of its vertices moved in (or out) along its own level line to the
 *  outermost dome or face plate there, plus BAND_OFF, so it hugs the dome and a closed helm's plate.
 *  Once per helm built (a few hundred vertices against a few hundred triangles); the fit (helm_fit.js) then bends band
 *  and steel alike, so it stays on. */
export const BAND_OFF = 0.0028;
function hugBand(g, band) {
  g.updateMatrixWorld(true);
  const tris = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), M = new THREE.Matrix4();
  g.traverse((m) => {
    // (the dome and a closed helm's face plate: a visor, a sallet's tail, a nasal's bar and cheeks stand off the dome and
    // cover the band where they cross it; riding over them it stepped out 2 to 3 cm in a jag)
    if (!m.isMesh || !m.userData.band) return;
    M.copy(m.matrixWorld).premultiply(new THREE.Matrix4().copy(g.matrixWorld).invert());
    const P = m.geometry.attributes.position, I = m.geometry.index, n = I ? I.count : P.count;
    for (let i = 0; i + 2 < n; i += 3) {
      a.fromBufferAttribute(P, I ? I.getX(i) : i).applyMatrix4(M); b.fromBufferAttribute(P, I ? I.getX(i + 1) : i + 1).applyMatrix4(M); c.fromBufferAttribute(P, I ? I.getX(i + 2) : i + 2).applyMatrix4(M);
      tris.push(new THREE.Triangle(a.clone(), b.clone(), c.clone()));
    }
  });
  const P = band.geometry.attributes.position, ray = new THREE.Ray(), hit = new THREE.Vector3(), p = new THREE.Vector3(), d = new THREE.Vector3();
  const toG = new THREE.Matrix4().copy(band.matrix), toB = toG.clone().invert();
  for (let i = 0; i < P.count; i++) {
    p.fromBufferAttribute(P, i).applyMatrix4(toG);
    const r = Math.hypot(p.x, p.z / 1.14); if (r < 1e-4) continue;
    d.set(-p.x, 0, -p.z).normalize();
    ray.set(new THREE.Vector3(p.x, p.y, p.z).addScaledVector(d, -0.08), d);   // from well outside, inward
    let best = Infinity;
    for (const t of tris) if (ray.intersectTriangle(t.a, t.b, t.c, false, hit)) best = Math.min(best, hit.distanceTo(ray.origin));
    // nothing there (below the brim at the back of an open helm): the dome's own foot
    const k = best < Infinity ? (Math.hypot(p.x, p.z) + 0.08 - best + BAND_OFF) / Math.hypot(p.x, p.z) : (0.129 + BAND_OFF) / r;
    p.x *= k; p.z *= k;
    P.setXYZ(i, ...p.applyMatrix4(toB).toArray());
  }
  P.needsUpdate = true;
  band.geometry.computeVertexNormals(); band.geometry.computeBoundingSphere();
}
export function dagger({ len = 0.46, glow = null, steel = '#c2c8cf' } = {}) {
  const g = new THREE.Group(); const bl = len * 0.62;
  const shape = new THREE.Shape();
  shape.moveTo(0, 0); shape.lineTo(0.022, 0.01); shape.quadraticCurveTo(0.026, bl * 0.55, 0.0, bl); shape.quadraticCurveTo(-0.018, bl * 0.6, -0.02, 0.01); shape.lineTo(0, 0);
  const blade = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.004, bevelSegments: 1 }),
    new THREE.MeshStandardMaterial({ color: steel, roughness: 0.22, metalness: 0.95, emissive: glow || '#000', emissiveIntensity: glow ? 0.22 : 0 }));
  blade.position.set(0, 0.012, -0.002); g.add(blade);
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.012, 0.018), M.darkSteel()); g.add(guard);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.013, len * 0.3, 8), M.leather('#2a1e18')); grip.position.y = -len * 0.15; g.add(grip);
  const pom = new THREE.Mesh(new THREE.SphereGeometry(0.017, 8, 6), M.darkSteel()); pom.position.y = -len * 0.31; g.add(pom);
  g.userData.blade = blade;
  return castAll(g);
}
export function bow({ h = 1.32, wood = '#6b4527', glow = null } = {}) {
  const g = new THREE.Group(); const half = h / 2; const pts = [];
  // the grip sits at the origin (the hand socket): the belly used to bow 16 cm forward of it, so the bow floated in
  // front of the fist; now the limbs sweep back from the grip to the tips and the string runs behind the hand
  for (let i = 0; i <= 16; i++) { const t = i / 16 * 2 - 1; const y = t * half; const a = Math.abs(t); pts.push(new THREE.Vector3(0, y, 0.16 * (1 - a * a) - (a > 0.82 ? (a - 0.82) * 0.5 : 0) - 0.16)); }
  const curve = new THREE.CatmullRomCurve3(pts);
  const limbMat = M.wood(wood);
  if (glow) { limbMat.emissive = new THREE.Color(glow); limbMat.emissiveIntensity = 0.12; }
  g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.016, 6), limbMat));
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.16, 8), M.leather('#2b1d14')); g.add(grip);
  const top = curve.getPointAt(1), bot = curve.getPointAt(0);
  const d = bot.clone().sub(top);
  const str = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, d.length(), 4), new THREE.MeshBasicMaterial({ color: glow || '#d9d2c0' }));
  str.position.copy(top).addScaledVector(d, 0.5); g.add(str);
  return compact(castAll(g));
}
export function arrowMesh({ len = 0.7, glow = null } = {}) {
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, len, 5), M.wood('#9a7a52')); shaft.position.y = len / 2; g.add(shaft);
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.06, 4), glow ? new THREE.MeshBasicMaterial({ color: glow }) : M.steel()); head.position.y = len + 0.02; g.add(head);
  const fl = new THREE.MeshStandardMaterial({ color: '#d8d2c4', side: THREE.DoubleSide, roughness: 0.9 });
  for (let i = 0; i < 3; i++) { const f = new THREE.Mesh(new THREE.PlaneGeometry(0.03, 0.1), fl); f.position.y = 0.07; f.rotation.y = i * Math.PI * 2 / 3; f.translateX(0.015); g.add(f); }
  return g;
}
/** A quiver with its origin at the mouth, the tube hanging down -y (quiver_fit.js lays it on the wearer's back). Two
 *  draw calls: the leather, and everything else in one mesh coloured by vertex. */
export function quiver({ n = 7 } = {}) {
  const { R } = seeded(4242);
  const g = new THREE.Group(), bits = [];
  const mat = M.leather('#5a3a26'); mat.side = THREE.DoubleSide;
  const bit = (geo, color, x = 0, y = 0, z = 0, rot = null) => {
    const b = geo.index ? geo.toNonIndexed() : geo, c = new THREE.Color(color), k = b.attributes.position.count, col = new Float32Array(k * 3);
    if (rot) b.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(rot));
    b.translate(x, y, z); b.deleteAttribute('uv');
    for (let i = 0; i < k; i++) c.toArray(col, i * 3);
    b.setAttribute('color', new THREE.BufferAttribute(col, 3)); bits.push(b);
  };
  const L = TUBE.len;
  g.add(new THREE.Mesh(mergeGeometries([new THREE.CylinderGeometry(TUBE.r1, TUBE.r0, L, 12, 1, true).translate(0, -L / 2, 0), new THREE.CircleGeometry(TUBE.r0, 12).rotateX(Math.PI / 2).translate(0, -L, 0)]), mat));
  for (const [y, r] of [[0, TUBE.r1], [-0.1, TUBE.r1 - 0.002], [-L + 0.05, TUBE.r0 + 0.002]]) bit(new THREE.TorusGeometry(r, y ? 0.005 : 0.008, 5, 14), y ? '#2b1d14' : '#a06b38', 0, y, 0, new THREE.Euler(Math.PI / 2, 0, 0));
  for (let i = 0; i < n; i++) {
    const x = R(-0.034, 0.034), z = R(-0.034, 0.034), up = R(0.13, 0.18), e = new THREE.Euler(R(-0.05, 0.05), R(0, 6), R(-0.05, 0.05));
    // carried points down, as archers do: what shows at the mouth is the fletching and the nocks
    bit(new THREE.CylinderGeometry(0.005, 0.005, up + 0.12, 5).translate(0, (up - 0.12) / 2, 0), '#9a7a52', x, 0, z, e);
    for (let f = 0; f < 3; f++) bit(new THREE.BoxGeometry(0.024, 0.085, 0.002).translate(0.014, up - 0.06, 0).rotateY(f * Math.PI * 2 / 3), f ? '#d8d2c4' : '#b4503a', x, 0, z, e);
  }
  g.add(new THREE.Mesh(mergeGeometries(bits), new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.75 })));
  g.traverse((m) => { if (m.isMesh) m.receiveShadow = true; });
  return castAll(g);
}
const iron = () => new THREE.MeshStandardMaterial({ color: '#2a2522', roughness: 0.5, metalness: 0.7 });
// visuals4 (playtest 12/24): "the light from the staff from the mender, it's so bright you can't even see your
// character's face"; loading in as a Mender in town "it makes my character look like the sun". The lantern hangs at
// head height 0.79 m from the face (the in-game probe, D:/LQOnline/roadmap/notes/visuals4), and three things met
// there: the light (k 2.5: by the pool's falloff 25.6 on the face at night, 91 times the moon, and 8.9 by day, 3.5 times
// the noon sun), the halo (a 0.9 m additive sprite, wider than the gap to the face) and the glass (emissive 2.6, a bloom
// blob). Now the light stands `away` m further out from the body than the lantern, level with it (it still lights the
// ground and the hero's side; the face is 1.31 m off it), at `k` (2.5 at night, 0.87 by day, a third of the sun); the
// halo is `halo` m across; the glass glows at `glass` (still over the bloom threshold, so it reads as a lit lantern).
// kGlow / glassGlow: an epic or better staff (its rarity colour).
export const STAFF_LIGHT = { k: 0.55, kGlow: 0.7, away: 0.6, glass: 1.3, glassGlow: 1.6, halo: 0.36, haloOpacity: 0.8 };
/** where a light request shines from: the object, raised by `y`, moved `away` m out from `root` (level). Shared by the
 *  world's light pool (actors.js) and the two preview stages (turntable.js, range3d.js). */
export function lightPos(l, root, out) {
  l.obj.getWorldPosition(out); if (l.y) out.y += l.y;
  if (l.away && root) { const dx = out.x - root.x, dz = out.z - root.z, h = Math.hypot(dx, dz); if (h > 1e-4) { out.x += dx / h * l.away; out.z += dz / h * l.away; } }
  return out;
}
export function lanternStaff({ h = 1.75, light = '#ffc46b', glass = '#ffe2a8', k = STAFF_LIGHT.glass } = {}) {
  const g = new THREE.Group();
  const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, h, 8), M.wood('#5a3d24')); staff.position.y = h / 2 - 1.0; g.add(staff);
  const hook = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.012, 6, 12, Math.PI * 1.3), iron()); hook.position.set(0.07, h - 0.97, 0); hook.rotation.z = -0.3; g.add(hook);
  const lan = new THREE.Group(); lan.position.set(0.16, h - 1.17, 0); g.add(lan);
  const gm = new THREE.MeshStandardMaterial({ color: glass, emissive: light, emissiveIntensity: k, roughness: 0.25 });
  lan.add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.15, 8), gm));
  for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.18, 0.012), iron()); const a = i / 4 * Math.PI * 2 + 0.4; b.position.set(Math.cos(a) * 0.064, 0, Math.sin(a) * 0.064); lan.add(b); }
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.09, 8), iron()); cap.position.y = 0.12; lan.add(cap);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: radial('rgba(255,236,190,0.95)', 'rgba(255,180,80,0.35)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: STAFF_LIGHT.haloOpacity }));
  halo.scale.setScalar(STAFF_LIGHT.halo); lan.add(halo);   // visuals4: was 0.9 m, full opacity
  g.userData.lantern = lan; g.userData.halo = halo;
  g.traverse((m) => { if (m.isMesh) m.castShadow = m.material !== gm; });
  return g;
}
/** bodyfit: a hand bell held like one: the turned handle through the fist (origin), the bell beyond the thumb. The handle
 *  used to be modelled inside the bell, so the hand had nothing to hold and the bell sat round the fingers. */
export function handBell({ glow = null } = {}) {
  const g = new THREE.Group();
  const prof = [[0.001, 0.2], [0.03, 0.197], [0.042, 0.18], [0.048, 0.15], [0.054, 0.115], [0.068, 0.085], [0.086, 0.068], [0.09, 0.06], [0.082, 0.062], [0.05, 0.09]].map(([r, y]) => new THREE.Vector2(r, 0.268 - y));
  const mat = new THREE.MeshStandardMaterial({ color: '#d4a64a', roughness: 0.3, metalness: 0.9, side: THREE.DoubleSide, emissive: glow || '#000', emissiveIntensity: glow ? 0.18 : 0 });
  const bell = new THREE.Mesh(new THREE.LatheGeometry(prof, 16), mat); g.add(bell);
  const wood = M.wood('#5a3d24');
  const handle = new THREE.Mesh(new THREE.LatheGeometry([[0.001, -0.085], [0.017, -0.08], [0.02, -0.068], [0.013, -0.052], [0.0145, 0], [0.013, 0.045], [0.018, 0.062], [0.018, 0.074]].map(([r, y]) => new THREE.Vector2(r, y)), 10), wood); g.add(handle);
  const clap = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), mat); clap.position.y = 0.2; g.add(clap);
  return compact(castAll(g));
}
/** visuals4: the hand bell held mouth down, as a hand bell is rung ("I know the bell is pointed upward... just point it
 *  downward", playtest 12/24). handBell() is authored with the bell past the thumb, so across the palm (grip_fit.js:
 *  the thing's y runs from the little finger to the first) its mouth opened upward. Turned end for end round the fist
 *  (half a turn about its x), the handle stays in the fist, its knob above the thumb, and the bell hangs below the
 *  little finger. userData.mouth: the way the mouth opens, in this group's frame (the probes and tests read it). */
export function bellDown(bell) {
  const g = new THREE.Group();
  bell.rotation.x = Math.PI; g.add(bell);
  g.userData.mouth = [0, -1, 0];
  return g;
}
/** visuals4: and it hangs. Below the little finger alone the mouth pointed where the knuckles did: forward and only
 *  partly down at idle (70 to 76 degrees off straight down, the in-game probe), up past level in a staff strike. Each
 *  frame after the pose (ch.post) the bell turns about the handle in the fist, the mouth toward straight down by
 *  BELL_HANG.w of the way, never more than BELL_HANG.max radians off the fist's line (so the handle stays across the
 *  fingers). The hand, wrist and socket are not moved. */
export const BELL_HANG = { w: 1, max: 1.2 };
export function hangDown(ch, sock) {
  const bell = sock.children[0], q0 = bell.quaternion.clone(), m0 = new THREE.Vector3(...(bell.userData.mouth || [0, -1, 0]));
  const pq = new THREE.Quaternion(), inv = new THREE.Quaternion(), r = new THREE.Quaternion(), id = new THREE.Quaternion(), m = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0);
  ch.post.push(() => {
    bell.quaternion.copy(q0);
    sock.getWorldQuaternion(pq);
    m.copy(m0).applyQuaternion(q0).applyQuaternion(pq);
    const ang = m.angleTo(down);
    if (ang < 1e-4) return;
    r.setFromUnitVectors(m, down);
    r.copy(id.identity().slerp(r, Math.min(BELL_HANG.w, BELL_HANG.max / ang)));
    bell.quaternion.copy(inv.copy(pq).invert()).multiply(r).multiply(pq).multiply(q0);
    bell.updateMatrixWorld(true);
  });
}
/** bodyfit: a feather, not a blade: a curved shaft through the fist, the vane swept off it and notched, the inked nib
 *  below the little finger. Origin where the fingers hold it. */
export function quillPen({ glow = '#8fdcff' } = {}) {
  const g = new THREE.Group();
  const bend = (y) => -0.55 * Math.max(0, y) * Math.max(0, y), top = 0.36, y0 = 0.075;
  const pos = [], idx = [], n = 12;
  for (let i = 0; i <= n; i++) {
    const t = i / n, y = y0 + (top - y0) * t, x = bend(y), w = Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.9)) ** 0.7 * 0.034, nick = i === 4 || i === 8 ? 0.55 : 1;
    // the barbs sweep up from the shaft, and the vane is a shallow V, so it catches light from every side
    pos.push(x - w * nick, y + 0.02, 0.008, x, y, 0, x + w * 0.6 * (i === 6 ? 0.6 : 1), y + 0.02, 0.008);
    if (i < n) { const a = i * 3; idx.push(a, a + 1, a + 4, a, a + 4, a + 3, a + 1, a + 2, a + 5, a + 1, a + 5, a + 4); }
  }
  const vg = new THREE.BufferGeometry(); vg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); vg.setIndex(idx); vg.computeVertexNormals();
  g.add(new THREE.Mesh(vg, new THREE.MeshStandardMaterial({ color: '#f2ede0', roughness: 0.85, side: THREE.DoubleSide, emissive: glow, emissiveIntensity: 0.12 })));
  const horn = new THREE.MeshStandardMaterial({ color: '#a8956a', roughness: 0.6 });
  const pts = [-0.075, 0, 0.1, 0.2, 0.3, top].map((y) => new THREE.Vector3(bend(y), y, 0));
  g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, 0.005, 5), horn));
  const nib = new THREE.Mesh(new THREE.ConeGeometry(0.0065, 0.04, 5), horn); nib.rotation.x = Math.PI; nib.position.y = -0.093; g.add(nib);
  return compact(castAll(g));
}
const glyphTexes = new Map();
function glyphTex(col, v) {
  const k = col + v;
  if (!glyphTexes.has(k)) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const gg = c.getContext('2d'); gg.strokeStyle = col; gg.lineWidth = 4; gg.lineCap = 'round'; gg.shadowColor = col; gg.shadowBlur = 7;
    gg.beginPath();
    if (v) { gg.moveTo(20, 15); gg.lineTo(32, 49); gg.lineTo(44, 15); gg.moveTo(23, 32); gg.lineTo(41, 32); } else { gg.arc(32, 32, 15, 0.4, 5.2); gg.moveTo(32, 17); gg.lineTo(32, 47); }
    gg.stroke();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; glyphTexes.set(k, t);
  }
  return glyphTexes.get(k);
}
export function glyphRing({ r = 0.32, n = 6, col = '#8fdcff', size = 0.13 } = {}) {
  const g = new THREE.Group();
  for (let i = 0; i < n; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glyphTex(col, i % 2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, color: col }));
    const a = i / n * Math.PI * 2; s.position.set(Math.cos(a) * r, Math.sin(a * 2) * 0.04, Math.sin(a) * r); s.scale.setScalar(size); g.add(s);
  }
  const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: radial('rgba(200,240,255,1)', 'rgba(60,120,255,0.4)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  core.scale.setScalar(0.28); g.add(core);
  return g;
}

/** Particles streaming off a moving point (embers off a blade, motes off a lantern). World space, in `layer`. */
export function emberTrail(anchor, layer, { n = 60, color = '#ffb060', inner = 'rgba(255,240,200,1)', mid = 'rgba(255,140,40,0.8)', size = 0.06, rise = 0.6, spread = 0.18, life = 1.0, span = [0.25, 1.0] } = {}) {
  const { R } = seeded(777);
  const geo = new THREE.BufferGeometry();
  const P0 = new Float32Array(n * 3), age = new Float32Array(n), vel = new Float32Array(n * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(P0, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size, map: radial(inner, mid), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  pts.frustumCulled = false; layer.add(pts);
  const tmp = new THREE.Vector3();
  const respawn = (i) => { tmp.set(R(-0.02, 0.02), R(span[0], span[1]), R(-0.02, 0.02)); anchor.localToWorld(tmp); P0[i * 3] = tmp.x; P0[i * 3 + 1] = tmp.y; P0[i * 3 + 2] = tmp.z; age[i] = 0; vel[i * 3] = R(-spread, spread); vel[i * 3 + 1] = R(0.3, 1) * rise; vel[i * 3 + 2] = R(-spread, spread); };
  let warm = false;
  const step = (dt) => {
    if (!warm) { warm = true; for (let i = 0; i < n; i++) { respawn(i); age[i] = R(0, life); } }
    for (let i = 0; i < n; i++) { age[i] += dt; for (let k = 0; k < 3; k++) P0[i * 3 + k] += vel[i * 3 + k] * dt; if (age[i] > life) respawn(i); }
    geo.attributes.position.needsUpdate = true;
  };
  return { pts, step };
}

/** Keep a held item upright in the world (a staff stays vertical whatever the hand does). */
export function upright(ch, sock, tilt = 0) {
  const g = sock.userData.grip, ax = new THREE.Vector3();   // gearfit: the turned handle back onto the fist, after the turn
  const pq = new THREE.Quaternion(), yaw = new THREE.Quaternion(), tq = new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, 0, 0)), te = new THREE.Euler();
  sock.userData.upright = true;   // ccphone: wristLimit turns this hand round the staff only, never off the vertical
  ch.post.push(() => {
    ch.o.getWorldQuaternion(yaw);
    // visuals3: a strike leans the staff forward (ch.staffTilt, radians, set by the clip layer from the clip's events)
    tq.setFromEuler(te.set(tilt + (ch.staffTilt || 0), 0, 0));
    if (g && g.seated) wristTo(g.rig, g.hand, ax.set(0, 1, 0).applyQuaternion(tq).applyQuaternion(yaw));   // bodyfit: the palm turned to the staff
    sock.parent.getWorldQuaternion(pq);
    sock.quaternion.copy(pq.invert().multiply(yaw.multiply(tq)));
  });
  if (g && g.place) ch.post.push(() => { g.place(); sock.updateMatrixWorld(true); });
}

// ---------- outfit6: the off-hand stowed in the chair sit ----------
// The library's chair sit (Sitting_Idle_Loop, and Sitting_Enter on the way down) rests the left forearm on the thigh, so
// a shield socketed on lowerarm_l passes through the lap and the tabard over it. That sit is the Lantern Kite flight
// and the chair-sit fallback (actors.js heroAnim). While a hero is in it and not fighting or casting, the off-hand
// prop (shield, off dagger, book, bell) is hidden; it is back the frame the clip changes (stand, land) or a fight
// starts. Only the prop meshes inside the socket are hidden, never the socket itself, so this never fights the emote
// kit's weapons-away stow (emote_kit.js stow), which hides the sockets. LR_Sit_Ground and LR_Mount_Sit clear the
// tabard (outfit5 stills) and keep the shield.
export const SEAT_CLIPS = new Set(['Sitting_Idle_Loop', 'Sitting_Enter']);
/** true when the off-hand should be stowed: the body is in the chair sit and the hero is not fighting or casting */
export function seatStowWanted(clipName, e = null) {
  if (!SEAT_CLIPS.has(clipName)) return false;
  return !(e && (e.inCombat || e.autoOn || e.cast));
}
/** hide (on) or show the off-hand props dress() put on this body; cheap to call every frame (a flag guards it) */
export function seatStow(ch, on) {
  on = !!on;
  if (!ch || !!ch.seatStowed === on) return false;
  ch.seatStowed = on;
  for (const s of ch.offHand || []) for (const c of s.children) c.visible = !on;
  return true;
}

/** Weapons, helm, cape and rare effects onto an assembled body. Returns the light requests and the swing blade.
 *  opts.low (Low quality): a worn skill legendary is a flat orange tint, its idle tell still (legend_kit.js). */
export async function dress(L, ch, spec, layer, { low = false } = {}) {
  const out = { lights: [], blade: null, gearMats: [], legendTells: {} };
  // weapons and shields look made, like the armour: a rare is better steel and wood, not a light; epic and up add a
  // thin glowing edge (rim) and a few embers, never a flat glowing blade
  const glowOf = (w) => (w && ['epic', 'legendary', 'set'].includes(w.rarity) ? RAR_GLOW[w.rarity] : null);
  const edge = (gc, k = 0.35) => (gc ? { rim: [gc, k, 4.0] } : {});
  const mn = spec.main, off = spec.off;
  const legendHand = (spec.legend || []).some((id) => LEGEND_ITEMS[id].slot === 'main' || LEGEND_ITEMS[id].slot === 'two');
  if (spec.legend) {
    const lg = dressLegend(ch, spec, layer, { low, wield, upright });
    out.lights.push(...lg.lights); out.gearMats = lg.gearMats; out.legendTells = lg.tells;
    if ((spec.legend || []).includes('errata_quill')) {
      const ring = glyphRing({ col: RAR_GLOW.legendary }); const rs = ch.socket('hand_l', { pos: [0, 0.14, 0.05] }); rs.add(ring);
      ch.fx.push((dt, c, t) => { ring.rotation.y = t * 0.9; });
      out.glyphs = ring;
    }
  }
  let both = null;   // greatbag: the grip of a sword held in both hands
  if (mn && !legendHand) {
    const gc = glowOf(mn);
    if (mn.kind === 'sword') {
      const sw = await propMesh(L, 'Sword_Bronze', mn.rank === 0 ? {} : mn.rank === 1 ? { dye: { hue: 0.55, sat: 0.1, val: 1.3 } } : { dye: { hue: 0.58, sat: 0.22, val: 1.05, ...edge(gc) } });
      if (mn.two) greatsword(sw); else if (mn.rank >= 2) sw.scale.setScalar(1.15);
      const ws = wield(ch, sw, 'R'); out.blade = sw;
      // bodyfit: on the turntable (ch.bladeOut, radians) the blade leans out past the shoulder, clear of the face
      const gr = ws.userData.grip, bl = new THREE.Vector3(), bq = new THREE.Quaternion();
      if (gr && gr.rig && gr.rig.frame) ch.post.push(() => { if (ch.bladeOut) turnWrist(gr.rig, gr.hand, bq.setFromAxisAngle(bl.set(0, 0, 1).applyQuaternion(ch.o.getWorldQuaternion(bq)), ch.bladeOut)); });
      if (mn.two) both = twoHandGrip(ch, ws);
      if (gc) { const t = emberTrail(sw, layer, { n: 18, span: [0.3, 1.0], color: gc, size: 0.035, rise: 0.25 }); ch.fx.push(t.step); out.lights.push({ obj: sw, color: gc, k: 1.2, y: 0.7 }); }
    } else if (mn.kind === 'dagger') {
      const d = dagger({ glow: gc }); wield(ch, d, 'R'); out.blade = d;
      if (gc) { const t = emberTrail(d, layer, { n: 12, span: [0.08, 0.3], color: gc, size: 0.03, rise: 0.25 }); ch.fx.push(t.step); out.lights.push({ obj: d, color: gc, k: 0.9 }); }
    } else if (mn.kind === 'rod') {
      // visuals4: glass 2.6 / 3.2 and light 2.5 / 3 before (STAFF_LIGHT)
      const st = lanternStaff({ light: gc || '#ffc46b', k: gc ? STAFF_LIGHT.glassGlow : STAFF_LIGHT.glass }); const ss = wield(ch, st, 'L'); upright(ch, ss, 0.12);
      out.lights.push({ obj: st.userData.lantern, color: gc || '#ffc46b', k: gc ? STAFF_LIGHT.kGlow : STAFF_LIGHT.k, lantern: true, away: STAFF_LIGHT.away });
      const t = emberTrail(st.userData.lantern, layer, { n: 24, color: '#ffe0a0', size: 0.045, rise: 0.25, spread: 0.12, life: 1.6, span: [-0.05, 0.05] }); ch.fx.push(t.step);
    } else if (mn.kind === 'quill') {
      const q = quillPen({ glow: gc || '#8fdcff' }); wield(ch, q, 'L', { grip: { across: true, slide: true, curl: 0.9 } });
      const ring = glyphRing({ col: gc || '#8fdcff' }); const rs = ch.socket('hand_l', { pos: [0, 0.14, 0.05] }); rs.add(ring);
      ch.fx.push((dt, c, t) => { ring.rotation.y = t * 0.9; });
      out.glyphs = ring;
    } else if (mn.kind === 'bow') {
      const b = bow({ glow: gc }); wield(ch, b, 'L', { grip: BOW_GRIP });
      if (gc) out.lights.push({ obj: b, color: gc, k: 0.8 });
    }
  }
  // a scriptorium off-hand legendary (the Margin Door, the Last Desk Lamp, the Fair Copy) is drawn by margin_legends.js
  const legendOff = (spec.legend || []).some((id) => LEGEND_ITEMS[id].slot === 'off');
  if (off && !legendOff) {
    const gc = glowOf(off);
    let os = null;   // outfit6: the off-hand's socket (seatStow hides what it holds in the chair sit)
    if (off.kind === 'shield') {
      const sh = await propMesh(L, 'Shield_Wooden', off.rank === 0 ? {} : off.rank === 1 ? { dye: { hue: 0.03, sat: 0.45, val: 0.7 } } : { dye: { hue: 0.0, sat: 0.85, val: 0.72, ...edge(gc, 0.22) } });
      sh.scale.setScalar(off.rank === 0 ? 1.0 : 1.18);
      os = ch.socket('lowerarm_l', { pos: [0.0, 0.16, 0.0] }); os.add(sh); onForearm(ch, os, sh, 'l'); shieldArm(ch, os);   // gearfit: off the arm; bodyfit: the arm carries it
      holdInHand(ch, os, sh, 'l', { seat: false });   // rideknock: the hand closes on the strap (it hung open, thumb up); the shield stays where the forearm has it
    } else if (off.kind === 'dagger') {
      os = wield(ch, dagger({ glow: gc }), 'L');
    } else if (off.kind === 'book') {
      const bk = await propMesh(L, 'Book_7', { dye: { hue: 0.0, sat: 0.6, val: 0.7, ...edge(gc, 0.25) } }); bk.scale.setScalar(1.25);
      os = wield(ch, bookInHand(bk), 'R', { grip: { book: true } });
    } else if (off.kind === 'bell') {
      os = wield(ch, bellDown(handBell({ glow: gc })), 'R', { grip: { across: true, slide: true } }); hangDown(ch, os);   // visuals4: mouth down
    }
    if (os) { os.userData.offHand = true; (ch.offHand || (ch.offHand = [])).push(os); }
  }
  if (spec.helm) {
    const h = spec.helm;
    // the helm's silhouette follows the head piece's tier (outfit): sallet for dungeon pieces, a crested helm for the
    // sets, the horned great helm only for the raid; its steel and trim are the outfit's own; the visor only glows for
    // epic and up
    const gc = ['epic', 'legendary', 'set'].includes(h.rarity) ? RAR_GLOW[h.rarity] : null;
    const style = helmStyle(h, spec);
    const oc = spec.outfit ? { color: spec.outfit.metal, trim: (spec.outfit.dyes.head || spec.outfit.dyes.chest || {}).trim || '#c9a24c' } : null;
    const hm = helm(style, style !== 'nasal' ? { color: oc ? oc.color : '#3d3846', trim: oc ? oc.trim : '#c08a3a', glow: gc } : oc ? oc : h.rank === 1 ? { color: '#c0c6ce' } : {});
    // helmfit: shaped for this head (helm_fit.js: measured once per body and head piece); the old fixed seat only if
    // the head cannot be measured
    const bare = underHelm(ch, style);
    const fit = helmFit(ch, helmFitKey(spec) + (bare ? '|no beard' : ''), style);
    if (fit) { shapeHelm(hm, fit); ch.socket('Head', { pos: [0, fit.y0, fit.cz] }).add(hm); }
    else ch.socket('Head', { pos: [0, 0.165, 0.01], scale: 0.9 }).add(hm);
    if (CLOSED_HELMS.has(style)) chinUnderPlate(ch, keepWrist);   // fit3: the plate's edge stays off the bib
  }
  if (spec.cape) {
    const c = spec.cape;
    const gc = c.rank >= 2 ? RAR_GLOW[c.rarity] || RAR_GLOW.rare : null;
    // outfit3: the look's cape colour gets the garments' brightness floor (catalog.js LUM_FLOOR, outfit2), so a near
    // black one (the Inkblade looks' #1c1c28, a black dye) reads as dark cloth, its hue kept; a little over the floor,
    // because the wool texture's weave, folds and hem shadow darken it by about a tenth
    // outfit7: that floor still left the Inkblade's capes near black (#242433) beside a coat of the same look colour
    // that reads slate grey, plum or blue-grey: the coat takes the look colour lightened (catalog.js, 'cape' primary),
    // the cape took it nearly raw. An Inkblade cape now wears its coat's own colour (the chest's primary: the lightened
    // look colour on the band tiers, the palette's plum, charcoal or wine above them, a dye when one is chosen)
    const coat = spec.cls === 'inkblade' && spec.outfit && spec.outfit.dyes && spec.outfit.dyes.chest ? spec.outfit.dyes.chest.primary : null;
    const capeCol = coat || liftTo(c.color, LUM_FLOOR.primary / 0.9);
    addCape(ch, layer, { map: woolTex(capeCol, gc || '#c9a24c', c.rank >= 1 ? gc || '#c9a24c' : null), len: c.rank >= 2 ? 1.15 : 1.08, bottom: c.rank >= 2 ? 0.7 : 0.62, emissive: gc });
  }
  wristLimit(ch);              // ccphone: each holding wrist kept in its range (after every other hand turn, before the guard)
  guardProps(ch, spec.base);   // bodyfit: last of the hand hooks (the grip, the upright staff), so it has the final say
  if (both) both.left();         // greatbag: then the left hand closes on the grip
  // after the cape, so the quiver hangs outside it: any bow, the Far Tether included (propfix: one mount, not two copies)
  if ((mn && !legendHand && mn.kind === 'bow') || (spec.legend || []).includes('far_tether_bow')) wearQuiver(ch, quiver());
  if (spec.outfit && spec.outfit.fx && !low) {
    // a legendary armor piece: a few embers rising off the shoulders (one recipe, at most 16 points; none on Low)
    const fx = spec.outfit.fx;
    const piv = ch.socket('spine_03', { pos: [0, 0.12, -0.02] });
    const m = emberTrail(piv, layer, { n: Math.min(16, fx.motes), color: fx.color, size: 0.035, rise: 0.35, spread: 0.12, life: 1.4, span: [-0.05, 0.1] });
    m.pts.userData.outfitFx = true; m.pts.userData.particles = Math.min(16, fx.motes);
    ch.fx.push(m.step);
  }
  if (spec.trinket) {
    const mote = new THREE.Sprite(new THREE.SpriteMaterial({ map: radial('rgba(255,255,255,1)', 'rgba(255,255,255,0.3)'), color: spec.trinket, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    mote.scale.setScalar(0.18);
    const piv = ch.socket('spine_03', {}); piv.add(mote);
    ch.fx.push((dt, c, t) => { mote.position.set(Math.cos(t * 2.1) * 0.45, 0.1 + Math.sin(t * 3.3) * 0.08, Math.sin(t * 2.1) * 0.45); });
  }
  return out;
}
