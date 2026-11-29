// Representative equip maps for the outfit tools (preview, stills, clipping check) and tests: for a class and a look
// tier, real items from the game's own catalog (src/data/items.js via buildContent), so what the tools show is what a
// hero wearing those items shows in the game.
//
//   equipFor(cls, tier, items) -> { main, off, chest, legs, feet, hands, head }  (entries { item, inst })
import { CLASS_ARMOR, SKILL_LOOKS, tierOf, ARMOR_SLOTS } from '../../src/render3d/outfit/catalog.js';

export const TOOL_TIERS = ['bare', 'starter', 'band1', 'band2', 'band3', 'band4', 'dungeon', 'set', 'raid', 'skill'];
export const CLASSES = ['warden', 'mender', 'scribe', 'wayfinder', 'inkblade'];
const WEAPONS = { warden: ['sword', 'shield'], mender: ['rod', 'bell'], scribe: ['quill', 'book'], wayfinder: ['bow', null], inkblade: ['dagger', 'dagger'] };
const RAR = { starter: 'common', band1: 'magic', band2: 'magic', band3: 'rare', band4: 'rare', dungeon: 'epic', set: 'set', raid: 'set', skill: 'legendary' };

function armorOk(def, cls) {
  const a = def.armorType;
  if (!a || a === 'class') return true;
  return Array.isArray(a) ? a.includes(CLASS_ARMOR[cls]) : a === CLASS_ARMOR[cls];
}
export function equipFor(cls, tier, items) {
  const eq = {};
  const all = Object.values(items);
  const [w0, w1] = WEAPONS[cls];
  const rar = RAR[tier] || 'magic';
  const weapon = (slot, type) => {
    const list = all.filter((d) => (d.slot === slot || (slot === 'main' && d.slot === 'two')) && [].concat(d.weaponType || []).includes(type));
    const want = list.find((d) => d.rarity === (rar === 'set' ? 'epic' : rar)) || list[0];
    return want ? { item: want.id, inst: { rarity: want.rarity, weaponType: type, ilvl: want.level } } : null;
  };
  if (tier !== 'bare') { eq.main = weapon('main', w0); if (w1) eq.off = weapon('off', w1); }
  if (tier === 'bare') return eq;
  for (const s of ARMOR_SLOTS) {
    // the class's own pieces first (a set made for it), then anything it can wear
    const fits = all.filter((d) => d.slot === s && armorOk(d, cls) && (d.classes ? d.classes.includes(cls) || !d.classes.length : true))
      .sort((x, y) => (y.classes && y.classes.length === 1 ? 1 : 0) - (x.classes && x.classes.length === 1 ? 1 : 0));
    let pick = null;
    if (tier === 'skill') {
      const id = Object.keys(SKILL_LOOKS).find((k) => SKILL_LOOKS[k] === cls && items[k] && items[k].slot === s);
      if (id) pick = items[id];
      else pick = fits.find((d) => tierOf(d) === 'band4');
    } else pick = fits.find((d) => tierOf(d) === tier) || null;
    if (!pick && tier === 'dungeon') pick = fits.find((d) => tierOf(d) === 'band4');
    if (!pick) continue;
    const armor = pick.armorType === 'class' || !pick.armorType ? CLASS_ARMOR[cls] : pick.armorType;
    eq[s] = { item: pick.id, inst: { rarity: pick.rarity, ilvl: pick.level, armorType: Array.isArray(armor) ? CLASS_ARMOR[cls] : armor } };
  }
  if (tier === 'skill') {
    const id = Object.keys(SKILL_LOOKS).find((k) => SKILL_LOOKS[k] === cls);
    const d = items[id];
    if (d && (d.slot === 'main' || d.slot === 'two')) eq.main = { item: id, inst: { rarity: 'legendary', ilvl: d.level } };
  }
  return eq;
}
