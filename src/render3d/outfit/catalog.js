// The outfit catalog: what every equipped armor piece looks like, by class family and tier. Plain data and pure
// functions (no three.js), so the sim side, tests and tools can read it.
//
//   outfitFor({ cls, look, base, equip, items, lk, app, low }) -> outfit spec for outfit/index.js buildOutfit
//   tierOf(itemDef, inst) -> 'starter' | 'band1'..'band4' | 'dungeon' | 'set' | 'raid' | 'legendary' | 'skill'
//   pieceFor(cls, slot, tier, rank, extra) -> [piece defs]   (every armor item maps here; unknown ones fall back)
//
// Families (one silhouette per class, read at a glance across the street):
//   Warden     plate: broad layered shoulders, a long tabard, belted; padded gambeson at the start
//   Mender     cloth: long flared robes, a sash and mantle, soft hood; layered skirts at the top
//   Scribe     cloth: the scholar's long open coat, standing collar, satchel strap; ink colours, parchment trim
//   Wayfinder  mail: a leather jerkin over mail, hooded mantle, bracers and tall boots; split skirts
//   Inkblade   leather: tight leathers, crossed straps, coat tails, mask and wraps
// Tiers: starter (common, levels 1 to 7) -> band1 to band4 (levels 1-9, 10-19, 20-29, 30+, the greens and blues of
// levelling) -> dungeon (named dungeon pieces) -> set (the Watchtower sets) -> raid (the Endmarket sets) ->
// legendary; 'skill' is a class's own skill legendary (legend_kit.js draws the item, the outfit matches it).

export const CLASS_ARMOR = { warden: 'plate', mender: 'cloth', scribe: 'cloth', wayfinder: 'mail', inkblade: 'leather' };
const ARMOR_FAMILY = { plate: 'warden', mail: 'wayfinder', leather: 'inkblade', cloth: 'mender' };
export const ARMOR_SLOTS = ['chest', 'legs', 'feet', 'hands', 'head'];
export const TIERS = ['bare', 'starter', 'band1', 'band2', 'band3', 'band4', 'dungeon', 'set', 'raid', 'legendary', 'skill'];
const RANK = { common: 0, magic: 1, rare: 2, epic: 2, legendary: 3, set: 3 };
const GLOW = { magic: '#6f8cff', rare: '#ffb050', epic: '#a335ee', legendary: '#ff8a2a', set: '#3cdc6a' };
export const SKILL_LOOKS = { second_fall_sabatons: 'warden', the_tolling_rod: 'mender', errata_quill: 'scribe', far_tether_bow: 'wayfinder', unwritten_cowl: 'inkblade' };

/** The look tier of one armor item. */
export function tierOf(def = {}, inst = null) {
  const rarity = (inst && inst.rarity) || def.rarity || 'common';
  if (SKILL_LOOKS[def.id]) return 'skill';
  if (rarity === 'legendary') return 'legendary';
  if (def.set && /endmarket/.test(def.dungeon || '')) return 'raid';
  if (def.set) return 'set';
  if (def.dungeon && (rarity === 'epic' || /endmarket/.test(def.dungeon))) return /endmarket/.test(def.dungeon) ? 'raid' : 'dungeon';
  const lv = (inst && inst.ilvl) || def.level || 1;
  if (rarity === 'common' && lv <= 7) return 'starter';
  return lv < 10 ? 'band1' : lv < 20 ? 'band2' : lv < 30 ? 'band3' : 'band4';
}

// ---------------------------------------------------------------- palettes
// primary: the main cloth (robe, tabard, coat), secondary: leather and under-layers, trim: edges; metal: plate and
// mail (one per outfit, from the chest). 'cape' = the hero's look colour (its cape), so a look keeps its colour.
const P = {
  warden: {
    bare: { primary: '#cbbd9e', secondary: '#3a3028', trim: '#8a7a5c', metal: '#9aa1aa' },
    // look1 (2026-12-01): the padded jerkin was a pale tan that read as bare skin under torch light (the Warden looked
    // shirtless in the Barrow, the Stacks, the mine and the raid); a slate grey-blue gambeson with a dark leather
    // edge at the collar, cuffs and hem now reads as cloth in any light
    starter: { primary: '#56657a', secondary: '#5b4330', trim: '#2e2620', metal: '#9aa1aa' },
    band1: { primary: 'cape', secondary: '#4f3a28', trim: '#b89a5a', metal: '#a7aeb7' },
    band2: { primary: 'cape', secondary: '#4a3424', trim: '#c9a24c', metal: '#b4bbc4' },
    band3: { primary: 'cape', secondary: '#3e2c1e', trim: '#d4ad52', metal: '#c0c7cf' },
    band4: { primary: 'cape', secondary: '#33251a', trim: '#e0b85a', metal: '#cdd3da' },
    dungeon: { primary: '#5a1c1c', secondary: '#2e221a', trim: '#d8b05a', metal: '#8d939c' },
    set: { primary: '#22345e', secondary: '#2c2218', trim: '#e2bc5e', metal: '#c6ccd4' },
    raid: { primary: '#3a1616', secondary: '#1e1a1c', trim: '#e8b44a', metal: '#5a5662' },
    legendary: { primary: '#2a1810', secondary: '#1e1612', trim: '#ff8a2a', metal: '#6a6470' },
  },
  mender: {
    bare: { primary: '#d8ccb0', secondary: '#3e3226', trim: '#a8946c', metal: '#c9a24c' },
    starter: { primary: '#d6c9a6', secondary: '#7a5a3a', trim: '#8a6a3a', metal: '#b8923a' },
    band1: { primary: '#e4dcc4', secondary: 'cape', trim: '#b8923a', metal: '#c9a24c' },
    band2: { primary: '#ece4cc', secondary: 'cape', trim: '#c9a24c', metal: '#d0aa50' },
    band3: { primary: 'cape', secondary: '#efe7cf', trim: '#d4ad52', metal: '#d8b45a' },
    band4: { primary: 'cape', secondary: '#f2ead4', trim: '#e0b85a', metal: '#e0bc60' },
    dungeon: { primary: '#2c4a3a', secondary: '#e8dfc4', trim: '#d8b05a', metal: '#d0aa50' },
    set: { primary: '#f0e6c8', secondary: '#7a4a1c', trim: '#ffcf70', metal: '#d8b45a' },
    raid: { primary: '#f4ecd6', secondary: '#3a5a4a', trim: '#f0c060', metal: '#e8c468' },
    legendary: { primary: '#efe2c0', secondary: '#6a3a14', trim: '#ff8a2a', metal: '#d8a040' },
  },
  scribe: {
    bare: { primary: '#d4ccb8', secondary: '#4a3a30', trim: '#8a7a64', metal: '#a08a5a' },
    starter: { primary: '#5a5a68', secondary: '#3a2c22', trim: '#c8b890', metal: '#a08a5a' },
    band1: { primary: 'cape', secondary: '#3a2c24', trim: '#d8c8a0', metal: '#b09a6a' },
    band2: { primary: 'cape', secondary: '#2e2420', trim: '#e0d0a8', metal: '#b8a070' },
    band3: { primary: 'cape', secondary: '#241c1a', trim: '#e8d8b0', metal: '#c8a868' },
    band4: { primary: 'cape', secondary: '#1c1618', trim: '#f0e0b8', metal: '#d0b070' },
    dungeon: { primary: '#2a1a3a', secondary: '#141018', trim: '#c8b080', metal: '#a89060' },
    set: { primary: '#141a2e', secondary: '#0e0e16', trim: '#7aa8e8', metal: '#8a9ab8' },
    raid: { primary: '#5a1424', secondary: '#1a1014', trim: '#f0d8a0', metal: '#d8b870' },
    legendary: { primary: '#1a1420', secondary: '#100c10', trim: '#ff8a2a', metal: '#c08040' },
  },
  wayfinder: {
    bare: { primary: '#c8bca0', secondary: '#3a3024', trim: '#7a6a4a', metal: '#8a9096' },
    starter: { primary: '#6a7a4a', secondary: '#4a3020', trim: '#7a5a34', metal: '#8a9096' },
    band1: { primary: 'cape', secondary: '#4a3020', trim: '#8a6a3a', metal: '#959ba2' },
    band2: { primary: 'cape', secondary: '#45301e', trim: '#a8884a', metal: '#a0a6ad' },
    band3: { primary: 'cape', secondary: '#402c1c', trim: '#b8984e', metal: '#aab0b7' },
    band4: { primary: 'cape', secondary: '#463220', trim: '#c8a456', metal: '#b4bac1' },
    dungeon: { primary: '#3a4a2a', secondary: '#4a3420', trim: '#c8a456', metal: '#8a9096' },
    set: { primary: '#4a5a3a', secondary: '#5a3e26', trim: '#d0b060', metal: '#a8aeb5' },
    raid: { primary: '#1e2430', secondary: '#3a2a1e', trim: '#a8c0d8', metal: '#6a7280' },
    legendary: { primary: '#3a2a1a', secondary: '#2a1c10', trim: '#ff8a2a', metal: '#8a7a6a' },
  },
  // Inkblade (outfit2): the first pass was near black and read as a ninja suit at play distance. Still the darkest
  // family, but a charcoal-plum leather over warm brown straps, with pale trims that catch the light
  inkblade: {
    bare: { primary: '#b8b0a0', secondary: '#3a3230', trim: '#6a6058', metal: '#7a7a80' },
    starter: { primary: '#625a64', secondary: '#5a4434', trim: '#8a7864', metal: '#8a8a90' },
    band1: { primary: 'cape', secondary: '#584238', trim: '#948270', metal: '#8a8a94' },
    band2: { primary: 'cape', secondary: '#523c3a', trim: '#a8929e', metal: '#92929c' },
    band3: { primary: 'cape', secondary: '#4c3838', trim: '#bca6b4', metal: '#9a9aa4' },
    band4: { primary: 'cape', secondary: '#463434', trim: '#ccb6c8', metal: '#a4a4ae' },
    dungeon: { primary: '#4a3e5a', secondary: '#3e2e34', trim: '#b494d4', metal: '#8a8a94' },
    set: { primary: '#46444e', secondary: '#3a3036', trim: '#e0d8c6', metal: '#8a8a92' },
    raid: { primary: '#5a2e3c', secondary: '#382428', trim: '#e8586a', metal: '#7e767e' },
    legendary: { primary: '#3e3848', secondary: '#30282e', trim: '#ff8a2a', metal: '#7a7a84' },
  },
};

// ---------------------------------------------------------------- piece builders by family
// Each returns the piece defs for one slot. r = the item's rarity rank (0 common .. 3 legendary/set).
const tierN = (t) => ({ bare: 0, starter: 0, band1: 1, band2: 2, band3: 3, band4: 4, dungeon: 4, set: 5, raid: 6, legendary: 5, skill: 5 }[t] ?? 1);
// the belt changes by tier too (read from the game camera): a thin strap at the start, a broad belt with a pouch in
// levelling, a double belt with side plaques at the top end, a plated girdle for sets and raids
const belt = ({ n = 1, ...o } = {}) => {
  const off = o.off || 0.03;
  const w = n <= 0 ? 0.012 : n <= 2 ? 0.02 : n <= 4 ? 0.026 : 0.032;
  const prof = o.profile && n <= 2 ? o.profile : [[0, -w], [0.012, -w], [0.012, w], [0, w]];
  const p = [{ shape: 'ring', mat: n >= 5 ? 'plate' : 'leather', ch: n >= 5 ? 'metal' : 'secondary', ...o, profile: prof, off }];
  const bw = n <= 0 ? 0.04 : n <= 2 ? 0.055 : n <= 4 ? 0.07 : 0.085;
  p.push({ shape: 'buckle', y: 'belt', mat: 'plate', ch: n >= 5 ? 'trim' : 'metal', w: bw, h: bw * 0.85, dz: 0.012, off: off + 0.012 });
  if (n >= 1) p.push({ shape: 'buckle', y: 'belt', a: 1.45, mat: 'leather', ch: 'secondary', w: 0.07, h: 0.075, dz: 0.03, off: off + 0.018 });   // a pouch on the hip
  if (n >= 3) p.push({ shape: 'ring', mat: 'leather', ch: 'secondary', y: (o.y || null) == null ? undefined : o.y, off: off + 0.004, profile: [[0, -0.06], [0.01, -0.06], [0.01, -0.045], [0, -0.045]] });
  if (n >= 4) for (const a of [-1.6, 1.6]) p.push({ shape: 'buckle', y: 'belt', a, mat: 'plate', ch: 'trim', w: 0.045, h: 0.045, dz: 0.008, off: off + 0.012 });
  return p.map((d) => JSON.parse(JSON.stringify(d)));
};
const shirt = (o = {}) => ({ shape: 'torso', mat: 'cloth', sleeve: 0.9, hem: -0.3, off: 0.006, trim: 0, ...o });
// the bare tier (no chest item): not a painted-on shirt any more (outfit2, the bare female body read thin). A loose
// tunic with a hemmed neck and cuffs, a short split skirt over the hips and a thin rope belt
const bareTop = (o = {}) => [
  { shape: 'torso', mat: 'cloth', sleeve: 0.9, hem: -0.1, neck: 'scoop', off: 0.012, trim: 0.012, trimCh: 'secondary', ...o },
  { shape: 'skirt', mat: 'cloth', len: 0.2, flare: 0.04, open: 'split', off: 0.018, trim: 0.018, trimCh: 'secondary' },
  { shape: 'ring', mat: 'leather', ch: 'secondary', off: 0.024, profile: [[0, -0.008], [0.007, -0.008], [0.007, 0.008], [0, 0.008]] },
];

const FAMILY = {
  warden: {
    chest(t, r) {
      const n = tierN(t);
      if (t === 'bare') return bareTop({ sleeve: 0.45 });
      if (n === 0) return [{ shape: 'torso', mat: 'quilt', sleeve: 0.92, hem: 0.12, off: 0.012, neck: 'crew' }, { shape: 'skirt', mat: 'quilt', len: 0.36, flare: 0.05, open: 'sides', off: 0.018 },   // rideknock: slit at the hips, whole in front (it gaped open there in a wide stance)
        // bodyfit (playtest 12/21, "warden heavy"): iron on the shoulders and a small breastplate from the first jerkin on
        { shape: 'cuirass', mat: 'plate', ch: 'metal', low: 1.1, off: 0.024, trim: 0.014, stitch: false, neck: 'scoop' },
        { shape: 'pauldron', mat: 'plate', ch: 'metal', r: 0.115, lames: 2, off: 0.042, trim: 0.012, stitch: false }, ...belt({ n })];
      const p = [{ shape: 'torso', mat: 'mail', ch: 'metal', sleeve: n >= 3 ? 0.62 : 0.5, hem: 0.25, off: 0.009, trim: 0.012, trimCh: 'metal', stitch: false }];
      // the tabard: front and back panels down to the knee and below
      p.push({ shape: 'panel', mat: 'cloth', w: n >= 5 ? 0.12 : 0.085, off: 0.042, back: true, low: null, trim: 0.016 });
      p.push({ shape: 'skirt', mat: 'cloth', len: n >= 5 ? 0.62 : 0.45, flare: 0.04, open: 'panels', gap: n >= 5 ? 0.42 : 0.36, off: 0.05, trim: 0.03 });
      if (n >= 1) p.push({ shape: 'cuirass', mat: 'plate', ch: 'metal', off: 0.026, trim: 0.014, stitch: false, neck: 'crew' });
      if (n >= 3) p.push({ shape: 'lames', mat: 'plate', ch: 'metal', n: n >= 5 ? 4 : 3, off: 0.03, trim: 0.01, stitch: false });
      if (n >= 3) p.push({ shape: 'skirt', mat: 'plate', ch: 'metal', len: n >= 6 ? 0.3 : 0.22, flare: 0.02, open: 'tassets', off: 0.05, bands: n >= 5 ? 3 : 2, trim: 0.015, legFollow: 0.85 });
      p.push({ shape: 'pauldron', mat: 'plate', ch: 'metal', r: n >= 6 ? 0.18 : n >= 4 ? 0.165 : n >= 2 ? 0.15 : 0.135, lames: n >= 5 ? 4 : n >= 2 ? 3 : 2, off: n >= 6 ? 0.058 : n >= 3 ? 0.054 : 0.048, trim: 0.012, stitch: false });
      if (n >= 4) p.push({ shape: 'ring', y: 'neck', mat: 'plate', ch: 'metal', off: 0.02, profile: [[0, -0.02], [0.012, -0.02], [0.022, 0.04], [0.008, 0.04]] });
      if (n >= 4 || r >= 2) p.push({ shape: 'emblem', mat: 'plate', ch: 'trim', sigil: 'shield', y: 'chest', off: 0.052, size: n >= 5 ? 1.25 : 1 });
      p.push(...belt({ n, off: 0.05 }));
      if (n >= 6) p.push({ shape: 'mantle', mat: 'fur', ch: 'secondary', drop: 0.06, wide: 0.0, off: 0.07 });
      return p;
    },
    legs(t, r) {
      const n = tierN(t);
      const p = [{ shape: 'trousers', mat: n >= 1 ? 'mail' : 'cloth', ch: n >= 1 ? 'metal' : 'secondary', off: 0.007, trim: 0, stitch: false }];
      if (n >= 2) p.push({ shape: 'kneecop', mat: 'plate', ch: 'metal', r: n >= 5 ? 0.085 : 0.07, off: 0.03, trim: 0.01, stitch: false });
      if (n >= 4) p.push({ shape: 'trousers', mat: 'plate', ch: 'metal', len: 0.42, front: true, off: 0.022, trim: 0.012, stitch: false });
      return p;
    },
    feet(t, r) {
      const n = tierN(t);
      const p = [{ shape: 'boots', mat: n >= 3 ? 'plate' : 'leather', ch: n >= 3 ? 'metal' : 'secondary', top: n >= 3 ? 0.35 : n >= 1 ? 0.8 : 0.5, cuff: n >= 3 ? 0 : n >= 1 ? 0.016 : 0.006, off: n >= 3 ? 0.016 : 0.012, trim: n >= 3 ? 0.012 : 0.02, shin: n < 2 }];
      p.push({ shape: 'greaves', mat: 'plate', ch: 'metal', off: n >= 1 ? 0.026 : 0.022, trim: 0.012, stitch: false, wrap: n >= 5 ? 0.04 : 0.0 });
      return p;
    },
    hands(t, r) {
      const n = tierN(t);
      return [{ shape: 'gloves', mat: n >= 2 ? 'plate' : 'leather', ch: n >= 2 ? 'metal' : 'secondary', cuff: n >= 2 ? 0.1 : 0.05, flare: n >= 2 ? 0.02 : 0.006, off: 0.006, trim: 0.012 }];
    },
    head(t, r) {
      const n = tierN(t);
      return n >= 1 ? [{ shape: 'hood', mat: 'mail', ch: 'metal', off: 0.012, faceW: 0.07, drape: 0.02, trim: 0.008, trimCh: 'metal', stitch: false, coif: true }] : [{ shape: 'cap', mat: 'quilt', off: 0.012 }];
    },
  },
  mender: {
    chest(t, r) {
      const n = tierN(t);
      if (t === 'bare') return bareTop();
      const p = [{ shape: 'torso', mat: 'cloth', sleeve: 0.95, bell: n === 0 ? 0.02 : n >= 4 ? 0.05 : 0.036, hem: -0.05, off: 0.008, neck: n >= 4 ? 'high' : 'scoop', trim: n >= 1 ? 0.02 : 0.012 }];
      p.push({ shape: 'skirt', mat: 'cloth', len: n === 0 ? 0.72 : 0.94, flare: n === 0 ? 0.09 : 0.12 + 0.01 * n, open: n >= 3 ? 'split' : null, off: 0.014, trim: n >= 1 ? 0.04 : 0.025 });
      if (n >= 3) p.push({ shape: 'skirt', mat: 'cloth', ch: 'secondary', len: 0.72, flare: 0.15 + 0.01 * n, open: 'front', gap: 0.5, off: 0.03, trim: 0.03 });
      if (n >= 6) p.push({ shape: 'skirt', mat: 'cloth', len: 0.42, flare: 0.2, open: null, off: 0.046, trim: 0.03 });
      if (n >= 1) p.push({ shape: 'strap', mat: 'cloth', ch: 'secondary', tilt: 0.0, w: 0.07, off: 0.024, trim: 0.012 });
      else p.push({ shape: 'ring', mat: 'leather', ch: 'secondary', profile: [[0, -0.012], [0.008, -0.012], [0.008, 0.012], [0, 0.012]] });
      if (n >= 2) p.push({ shape: 'mantle', mat: 'cloth', ch: n >= 5 ? 'secondary' : 'primary', drop: n >= 5 ? 0.16 : 0.1, wide: 0.05, off: 0.028, trim: 0.022 });
      if (n >= 4) p.push({ shape: 'pauldron', mat: 'cloth', ch: n >= 6 ? 'trim' : 'secondary', r: n >= 6 ? 0.13 : 0.11, lames: n >= 5 ? 2 : 1, off: 0.05, trim: 0.014 });   // puffed shoulder caps
      p.push(...belt({ n: Math.min(n, 4), off: n >= 2 ? 0.032 : 0.022, profile: [[0, -0.012], [0.008, -0.012], [0.008, 0.012], [0, 0.012]] }).filter((d) => d.shape !== 'ring' || n >= 3));
      if (n >= 3) p.push({ shape: 'panel', mat: 'cloth', ch: 'trim', w: 0.035, off: 0.04, low: 0.62, trim: 0.008, back: false, trimCh: 'secondary' });
      if (n >= 4 || r >= 2) p.push({ shape: 'emblem', mat: 'plate', ch: 'trim', sigil: n >= 5 ? 'lamp' : 'bell', y: 'chest', off: n >= 2 ? 0.06 : 0.035 });
      if (n >= 5) p.push({ shape: 'ring', y: 'neck', mat: 'cloth', ch: 'trim', off: 0.012, profile: [[0, -0.015], [0.01, -0.015], [0.03, 0.05], [0.018, 0.05]] });
      return p;
    },
    legs(t) { return [{ shape: 'trousers', mat: 'cloth', ch: 'secondary', off: 0.006, trim: 0, stitch: false }]; },
    feet(t) { const n = tierN(t); return [{ shape: 'boots', mat: 'leather', ch: 'secondary', top: n >= 5 ? 0.6 : n >= 3 ? 0.35 : n >= 1 ? 0.24 : 0.16, off: 0.011, trim: n >= 3 ? 0.02 : 0.014, cuff: n >= 3 ? 0.012 : 0.006 }]; },
    hands(t) { const n = tierN(t); return n >= 3 ? [{ shape: 'gloves', mat: 'cloth', ch: 'primary', cuff: 0.06, off: 0.005 }] : [{ shape: 'bracers', mat: 'cloth', ch: 'secondary', from: 0.55, to: 0.98, off: 0.01, trim: 0.01 }]; },
    head(t) { const n = tierN(t); return [{ shape: 'hood', mat: 'cloth', off: 0.024, peak: n >= 3, drape: 0.06, trim: 0.018 }]; },
  },
  scribe: {
    chest(t, r) {
      const n = tierN(t);
      if (t === 'bare') return bareTop();
      const p = [shirt({ sleeve: 0.95, ch: 'trim', hem: -0.2 })];
      if (n === 0) {
        p.push({ shape: 'torso', mat: 'cloth', sleeve: 0, hem: 0.02, neck: 'v', off: 0.014, trim: 0.01 });
        // bodyfit ("mender scholar light"): the scholar's gown from the first day, open down the front, a belt round it
        p.push({ shape: 'skirt', mat: 'cloth', len: 0.62, flare: 0.07, open: 'front', gap: 0.42, off: 0.02, trim: 0.025 });
        p.push(...belt({ n, off: 0.03 }));
        p.push({ shape: 'strap', mat: 'leather', ch: 'secondary', tilt: 0.72, w: 0.04, off: 0.024, trim: 0, stitch: false });
        return p;
      }
      p.push({ shape: 'torso', mat: 'cloth', sleeve: 0.96, bell: n >= 4 ? 0.036 : 0.024, hem: 0.05, neck: n >= 3 ? 'high' : 'v', off: 0.014, open: 0.05, openTop: null, trim: 0.018 });
      p.push({ shape: 'skirt', mat: 'cloth', len: n >= 4 ? 0.88 : 0.7, flare: 0.07, open: 'front', gap: 0.42, off: 0.022, trim: 0.03 });
      if (n >= 4) p.push({ shape: 'skirt', mat: 'cloth', ch: 'secondary', len: 0.95, flare: 0.04, open: 'front', gap: 0.6, off: 0.012, trim: 0.02 });
      p.push({ shape: 'ring', y: 'neck', mat: 'cloth', ch: 'primary', off: 0.016, profile: n >= 3 ? [[0, -0.02], [0.012, -0.02], [0.028, 0.07], [0.016, 0.07]] : [[0, -0.015], [0.01, -0.015], [0.016, 0.03], [0.006, 0.03]] });
      p.push(...belt({ n, off: 0.03, profile: [[0, -0.016], [0.01, -0.016], [0.01, 0.016], [0, 0.016]] }));
      p.push({ shape: 'strap', mat: 'leather', ch: 'secondary', tilt: 0.72, w: 0.035, off: 0.034, trim: 0, stitch: false });
      if (n >= 2) p.push({ shape: 'mantle', mat: 'cloth', ch: n >= 5 ? 'secondary' : 'primary', drop: n >= 4 ? 0.1 : 0.06, wide: 0.02, off: 0.03, trim: 0.016 });
      if (n >= 4) p.push({ shape: 'pauldron', mat: 'leather', ch: 'secondary', r: n >= 6 ? 0.12 : 0.1, lames: n >= 5 ? 3 : 2, off: 0.045, trim: 0.012 });
      if (n >= 5) p.push({ shape: 'panel', mat: 'cloth', ch: 'trim', w: 0.03, off: 0.044, low: 0.6, back: false, trim: 0.006, trimCh: 'secondary' });
      if (n >= 4 || r >= 2) p.push({ shape: 'emblem', mat: 'plate', ch: 'trim', sigil: 'nib', y: 'chest', off: 0.045 });
      return p;
    },
    legs(t) { return [{ shape: 'trousers', mat: 'cloth', ch: 'secondary', off: 0.006, trim: 0, stitch: false }]; },
    feet(t) { const n = tierN(t); return [{ shape: 'boots', mat: 'leather', ch: 'secondary', top: n >= 4 ? 0.9 : n >= 2 ? 0.7 : n >= 1 ? 0.45 : 0.3, off: 0.011, trim: n >= 4 ? 0.022 : 0.012, cuff: n >= 4 ? 0.02 : n >= 2 ? 0.012 : 0 },
      ...(n >= 5 ? [{ shape: 'kneecop', mat: 'plate', ch: 'trim', r: 0.05, off: 0.03, trim: 0 }] : [])]; },
    hands(t) { const n = tierN(t); return [{ shape: 'gloves', mat: 'leather', ch: 'secondary', cuff: n >= 3 ? 0.08 : 0.04, flare: n >= 3 ? 0.014 : 0, off: 0.004, trim: 0.01 }]; },
    head(t) { const n = tierN(t); return n >= 4 ? [{ shape: 'hood', mat: 'cloth', off: 0.026, peak: true, drape: 0.04, trim: 0.016 }] : [{ shape: 'cap', mat: 'cloth', off: 0.014 }]; },
  },
  wayfinder: {
    chest(t, r) {
      const n = tierN(t);
      if (t === 'bare') return bareTop();
      const p = [];
      if (n === 0) {
        p.push(shirt({ sleeve: 0.92, ch: 'primary', hem: -0.1, trim: 0.012 }));
        p.push({ shape: 'torso', mat: 'leather', ch: 'secondary', sleeve: 0, hem: 0.1, neck: 'v', off: 0.016, trim: 0.014 });
        p.push({ shape: 'skirt', mat: 'leather', ch: 'secondary', len: 0.26, flare: 0.04, open: 'split', off: 0.022, trim: 0.016 });   // bodyfit: a jerkin with a skirt
        p.push(...belt({ n, off: 0.032 }));
        return p;
      }
      p.push({ shape: 'torso', mat: 'mail', ch: 'metal', sleeve: n >= 3 ? 0.6 : 0.5, hem: n >= 5 ? 0.35 : 0.2, off: 0.009, trim: 0.01, trimCh: 'metal', stitch: false });
      p.push({ shape: 'torso', mat: 'leather', ch: 'secondary', sleeve: 0, hem: 0.08, neck: 'v', off: 0.02, trim: 0.014 });
      p.push({ shape: 'skirt', mat: 'leather', ch: 'secondary', len: n >= 5 ? 0.5 : 0.3, flare: 0.04, open: 'split', off: 0.026, trim: 0.02 });
      if (n >= 2) p.push({ shape: 'mantle', mat: n >= 6 ? 'fur' : 'cloth', ch: 'primary', drop: n >= 4 ? 0.14 : 0.1, wide: 0.06, off: n >= 6 ? 0.05 : 0.03, trim: n >= 6 ? 0 : 0.016 });
      if (n >= 3) p.push({ shape: 'panel', mat: 'cloth', ch: 'primary', w: 0.1, off: 0.034, back: true, trim: 0.014 });
      if (n >= 3) p.push({ shape: 'skirt', mat: 'cloth', ch: 'primary', len: 0.42, flare: 0.03, open: 'panels', gap: 0.34, off: 0.04, trim: 0.025 });
      if (n >= 1) p.push({ shape: 'pauldron', mat: n >= 5 ? 'mail' : 'leather', ch: n >= 5 ? 'metal' : 'secondary', r: n >= 6 ? 0.15 : n >= 4 ? 0.13 : 0.1, lames: n >= 6 ? 3 : n >= 3 ? 2 : 1, off: n >= 4 ? 0.05 : 0.04, trim: 0.012 });
      if (n >= 6) p.push({ shape: 'lames', mat: 'leather', ch: 'secondary', n: 3, off: 0.034, trim: 0.01, top: 0.9 });
      p.push(...belt({ n, off: n >= 3 ? 0.046 : 0.034 }));
      p.push({ shape: 'strap', mat: 'leather', ch: 'secondary', tilt: -0.7, w: 0.035, off: n >= 3 ? 0.05 : 0.036, trim: 0, stitch: false });
      if (n >= 4 || r >= 2) p.push({ shape: 'emblem', mat: 'plate', ch: 'trim', sigil: 'star', y: 'chest', off: n >= 3 ? 0.05 : 0.038, size: 0.8 });
      return p;
    },
    legs(t) { const n = tierN(t); return [{ shape: 'trousers', mat: n >= 4 ? 'mail' : 'leather', ch: n >= 4 ? 'metal' : 'secondary', off: 0.007, trim: 0, stitch: false }, ...(n >= 2 ? [{ shape: 'kneecop', mat: 'leather', ch: 'secondary', r: 0.06, off: 0.02, trim: 0 }] : [])]; },
    feet(t) { const n = tierN(t); return [{ shape: 'boots', mat: 'leather', ch: 'secondary', top: n >= 2 ? 0.95 : n >= 1 ? 0.75 : 0.55, cuff: n >= 3 ? 0.02 : 0.012, off: 0.012, trim: 0.018, shin: n < 3 },
      ...(n >= 3 ? [{ shape: 'greaves', mat: n >= 5 ? 'mail' : 'leather', ch: n >= 5 ? 'metal' : 'secondary', off: 0.03, trim: 0.01 }] : [])]; },
    hands(t) { const n = tierN(t); return [{ shape: 'gloves', mat: 'leather', ch: 'secondary', cuff: 0.03, off: 0.004, trim: 0.008, strap: n < 1 }, ...(n >= 1 ? [{ shape: 'bracers', mat: 'leather', ch: 'secondary', off: 0.016, trim: 0.01 }] : [])]; },
    head(t) { const n = tierN(t); return n >= 4 && t !== 'raid' ? [{ shape: 'hood', mat: 'mail', ch: 'metal', off: 0.012, faceW: 0.07, drape: 0.03, trim: 0.008, trimCh: 'metal', stitch: false, coif: true }] : [{ shape: 'hood', mat: 'cloth', off: 0.026, peak: true, drape: 0.06, trim: 0.016 }]; },
  },
  inkblade: {
    chest(t, r) {
      const n = tierN(t);
      if (t === 'bare') return bareTop();
      const p = [];
      if (n === 0) {
        p.push(shirt({ sleeve: 0.95, ch: 'primary', hem: -0.1 }));
        p.push({ shape: 'torso', mat: 'leather', ch: 'secondary', sleeve: 0, hem: -0.1, neck: 'crew', off: 0.014, trim: 0.012 });
        p.push({ shape: 'skirt', mat: 'leather', ch: 'secondary', len: 0.34, flare: 0.04, open: 'tails', off: 0.02, trim: 0.014 });   // bodyfit: coat tails, as the family's better coats
        p.push(...belt({ n, off: 0.03 }));
        return p;
      }
      p.push({ shape: 'torso', mat: 'leather', ch: 'primary', sleeve: 0.97, hem: 0.0, neck: n >= 3 ? 'high' : 'crew', off: 0.01, trim: 0.012 });
      p.push({ shape: 'strap', mat: 'leather', ch: 'secondary', tilt: 0.62, w: 0.03, off: 0.024, mirror: true, trim: 0, stitch: false });
      p.push(...belt({ n, off: 0.026, profile: [[0, -0.014], [0.01, -0.014], [0.01, 0.014], [0, 0.014]] }));
      if (n >= 2) p.push({ shape: 'skirt', mat: 'leather', ch: 'primary', len: n >= 5 ? 0.62 : 0.42, flare: 0.05, open: 'tails', off: 0.018, trim: 0.02 });
      if (n >= 3) p.push({ shape: 'mantle', mat: 'leather', ch: 'secondary', drop: 0.05, wide: 0.0, off: 0.024, trim: 0.012 });
      if (n >= 4) p.push({ shape: 'strap', mat: 'leather', ch: 'secondary', y: null, tilt: 0, w: 0.025, off: 0.034, trim: 0, stitch: false });
      if (n >= 2) p.push({ shape: 'pauldron', mat: 'leather', ch: 'secondary', r: n >= 6 ? 0.13 : n >= 4 ? 0.11 : 0.09, lames: n >= 5 ? 3 : n >= 3 ? 2 : 1, off: n >= 4 ? 0.036 : 0.03, trim: 0.01 });
      if (n >= 6) p.push({ shape: 'lames', mat: 'leather', ch: 'secondary', n: 3, off: 0.026, trim: 0.008, top: 0.95 });
      if (n >= 6) p.push({ shape: 'skirt', mat: 'leather', ch: 'secondary', len: 0.8, flare: 0.04, open: 'tails', off: 0.012, trim: 0.015 });
      if (n >= 4 || r >= 2) p.push({ shape: 'emblem', mat: 'plate', ch: 'trim', sigil: 'crescent', y: 'chest', off: 0.03, size: 0.8 });
      return p;
    },
    legs(t) { return [{ shape: 'trousers', mat: 'leather', ch: 'secondary', off: 0.006, trim: 0, stitch: false }]; },
    feet(t) { const n = tierN(t); return [{ shape: 'boots', mat: 'leather', ch: 'secondary', top: n >= 2 ? 0.85 : n >= 1 ? 0.6 : 0.45, off: 0.009, trim: 0.012, cuff: n >= 4 ? 0.016 : 0, strap: n < 3 },
      ...(n >= 3 ? [{ shape: 'strap', mat: 'leather', ch: 'trim', y: 0.3, w: 0.022, off: 0.024, trim: 0, stitch: false }, { shape: 'strap', mat: 'leather', ch: 'trim', y: 0.22, w: 0.022, off: 0.024, trim: 0, stitch: false }] : [])]; },
    hands(t) { const n = tierN(t); return [{ shape: 'gloves', mat: 'leather', ch: 'secondary', cuff: 0.02, off: 0.004, trim: 0.006, strap: false }, { shape: 'bracers', mat: 'cloth', ch: 'secondary', from: 0.1, to: 0.9, off: 0.01, trim: 0, stitch: false }]; },
    head(t) { const n = tierN(t); return [{ shape: 'hood', mat: 'cloth', ch: 'primary', off: 0.022, peak: true, drape: 0.03, trim: 0.012 }, ...(n >= 2 ? [{ shape: 'mask', mat: 'cloth', ch: 'secondary', off: 0.008, trim: 0 }] : [])]; },
  },
};

// ---------------------------------------------------------------- items -> pieces
function resolve(entry, items, cls, slot) {
  if (!entry) return null;
  const id = typeof entry === 'string' ? entry : entry.item;
  const inst = typeof entry === 'string' ? null : entry.inst || null;
  const def = (items && items[id]) || { id };
  const rarity = (inst && inst.rarity) || def.rarity || 'common';
  let armor = (inst && inst.armorType) || def.armorType || null;
  if (Array.isArray(armor)) armor = armor.includes(CLASS_ARMOR[cls]) ? CLASS_ARMOR[cls] : armor[0];
  if (!armor || armor === 'class') armor = CLASS_ARMOR[cls];
  return { id, def: { ...def, id }, inst, rarity, armor, rank: RANK[rarity] || 0, tier: tierOf({ ...def, id }, inst), slot };
}
// bodyfit: how far each family's cloth stands off the body's hollows (shapes.js looseFill): robes and plate hide the
// skin's shape, leathers follow it more. One number per family, every piece of it, so its layers keep their order.
const LOOSE = { warden: 1, mender: 1, scribe: 1, wayfinder: 0.8, inkblade: 0.65 };
const looseOf = (d, fam) => (d.shape !== 'trousers' ? LOOSE[fam] : fam === 'inkblade' ? 0.4 : 0);   // under a skirt the trousers stay close, or they come through it
/** The pieces for one slot of one class family (the family comes from the armor type: a class's own armor uses its
 *  own family; another armor type borrows that type's family). Unknown tier -> band1. */
export function pieceFor(cls, slot, tier, rank = 0, armor = null) {
  const fam = armor && armor !== CLASS_ARMOR[cls] ? (armor === 'cloth' && cls === 'scribe' ? 'scribe' : ARMOR_FAMILY[armor] || cls) : cls;
  const F = FAMILY[fam] || FAMILY.warden;
  const fn = F[slot];
  if (!fn) return [];
  const list = fn(TIERS.includes(tier) ? tier : 'band1', rank);
  // the bare tier's trousers: a little looser, with a hemmed cuff
  if (tier === 'bare' && slot === 'legs') return list.map((d) => (d.shape === 'trousers' ? { ...d, off: Math.max(d.off || 0, 0.01), trim: 0.016, slot } : { ...d, slot }));
  return list.map((d) => ({ ...d, ...(slot === 'feet' ? null : { loose: looseOf(d, fam) }), slot }));
}

const hex = (s) => s.replace('#', '');
const mixHex = (a, b, t) => { const pa = parseInt(hex(a), 16), pb = parseInt(hex(b), 16); const c = (s) => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t); return '#' + ((c(16) << 16) | (c(8) << 8) | c(0)).toString(16).padStart(6, '0'); };
const lighten = (a, t) => mixHex(a, '#ffffff', t);
const lum = (a) => { const p = parseInt(hex(a), 16); return (0.2126 * ((p >> 16) & 255) + 0.7152 * ((p >> 8) & 255) + 0.0722 * (p & 255)) / 255; };
/** Lift a colour to at least luminance `min`, keeping its hue (scale first, then towards white if a channel tops out). */
export function liftTo(a, min) {
  const l = lum(a);
  if (l >= min) return a;
  const p = parseInt(hex(a), 16), k = l > 0.01 ? min / l : 0;
  let c = [(p >> 16) & 255, (p >> 8) & 255, p & 255].map((v) => Math.min(255, Math.round(k ? v * k : min * 255)));
  let out = '#' + ((c[0] << 16) | (c[1] << 8) | c[2]).toString(16).padStart(6, '0');
  for (let i = 0; i < 8 && lum(out) < min - 0.005; i++) out = mixHex(out, '#ffffff', 0.08);
  return out;
}
// outfit2: the floor under which a garment colour stops reading at play distance and under night light (folds and
// trims vanish); a darker look or dye is lifted to it, its hue kept
export const LUM_FLOOR = { primary: 0.13, secondary: 0.085 };
// Mender shoes: the cream and gold of the robes read as bare feet at the higher tiers, so the feet always wear a
// leather of their own (gold straps and cuff from the trim), whatever the robe and dye colours are
// Inkblade (outfit2): its brown strap leather on the trousers and boots read as bare skin on the darker skins once the
// family was lifted out of black, so the legs and feet keep a dark charcoal-plum leather of their own
const LEGS = { inkblade: '#4a4250' };
const SHOE = { inkblade: { bare: '#3e3640', starter: '#3e3640', band1: '#3c343e', band2: '#3a323c', band3: '#38303a', band4: '#362e38', dungeon: '#3a2e44', set: '#34323a', raid: '#3e2a32', legendary: '#342e3c' },
  mender: { bare: '#6a4c34', starter: '#6a4a30', band1: '#664630', band2: '#62422c', band3: '#5a3c28', band4: '#563824', dungeon: '#4e3424', set: '#5a3420', raid: '#4a3a30', legendary: '#4e2e1c' } };

/** The whole outfit for a hero. */
export function outfitFor({ cls = 'warden', base = 'male', equip = {}, items = null, lk = {}, app = null, dyes = null, low = false, helmed = false } = {}) {
  const C = FAMILY[cls] ? cls : 'warden';
  const worn = {};
  for (const s of ARMOR_SLOTS) worn[s] = resolve(equip && equip[s], items, C, s);
  const skill = Object.values(equip || {}).map((e) => (e && typeof e === 'object' ? e.item : e)).find((id) => SKILL_LOOKS[id] === C) || null;
  const pieces = [];
  const dy = {};
  const cape = lk.cape || '#3a4a6a';
  const chestTier = worn.chest ? worn.chest.tier : 'bare';
  for (const s of ARMOR_SLOTS) {
    const w = worn[s];
    let tier = w ? w.tier : s === 'chest' || s === 'legs' || s === 'feet' ? 'bare' : null;
    // the skill legendaries: the matching look sits on the chest (weapons) or on its own slot (cowl, sabatons)
    if (skill && ((s === 'chest' && !['second_fall_sabatons', 'unwritten_cowl'].includes(skill)) || (w && w.id === skill))) tier = 'skill';
    if (!tier) continue;
    if (s === 'head' && skill === 'unwritten_cowl' && w && w.id === 'unwritten_cowl') { /* legend_kit's own deep hood: no piece */ }
    else if (s === 'feet' && skill === 'second_fall_sabatons' && w && w.id === skill) {
      // legend_kit's sabatons are the feet: greaves and a dark low boot under them
      pieces.push(...pieceFor(C, 'feet', 'band3', 3).map((d) => ({ ...d, top: d.shape === 'boots' ? 0.2 : d.top })));
    } else {
      const pt = tier === 'skill' ? 'legendary' : tier;
      pieces.push(...pieceFor(C, s, pt, w ? w.rank : 0, w ? w.armor : null));
    }
    const palTier = tier === 'skill' ? 'legendary' : tier;
    const pal = { ...(P[C][palTier] || P[C].band1) };
    // the look's colour; a very dark one is lifted so the cloth still reads (folds, trims) under night light
    for (const k of ['primary', 'secondary']) if (pal[k] === 'cape') pal[k] = k === 'primary' ? lighten(cape, lum(cape) < 0.15 ? 0.22 : 0.12) : cape;
    const d = { primary: pal.primary, secondary: pal.secondary, trim: pal.trim };
    if (w && w.rank === 1) d.trim = lighten(d.trim, 0.15);
    if (w && w.rank >= 2) d.trimMetal = true;
    if (w && (w.rarity === 'epic' || w.rarity === 'legendary' || w.rarity === 'set') || tier === 'skill') d.glow = [GLOW[tier === 'skill' ? 'legendary' : w.rarity], w && w.rarity === 'set' ? 0.25 : tier === 'skill' || (w && w.rarity === 'legendary') ? 0.9 : 0.5];
    if (app && app.dye) d.primary = app.dye;
    if (app && app.trim) d.secondary = app.trim;
    if (dyes && dyes[s]) Object.assign(d, dyes[s]);
    d.primary = liftTo(d.primary, LUM_FLOOR.primary); d.secondary = liftTo(d.secondary, LUM_FLOOR.secondary);
    if (s === 'feet' && SHOE[C]) d.secondary = SHOE[C][palTier] || SHOE[C].band1;
    if (s === 'legs' && LEGS[C] && palTier !== 'bare') d.secondary = LEGS[C];
    dy[s] = d;
  }
  const metal = (P[C][chestTier === 'skill' ? 'legendary' : chestTier] || P[C].band1).metal;
  // a legendary armor piece (not a skill legendary: legend_kit draws its own tell) adds one light effect: a few
  // embers rising off the shoulders (16 points, one recipe; none on Low)
  const legendary = ARMOR_SLOTS.some((s) => worn[s] && worn[s].rarity === 'legendary' && worn[s].tier !== 'skill');
  const fx = legendary && !low ? { motes: 16, color: GLOW.legendary } : null;
  // under a helm (gear.js) a hood is worn close, as a coif: the full cowl would push out through the helm
  if (helmed) for (let i = 0; i < pieces.length; i++) if (pieces[i].shape === 'hood') pieces[i] = { ...pieces[i], coif: true, peak: false, vol: 0.5 };
  const shapeKey = hashJson(pieces);
  const key = shapeKey + ':' + hashJson([dy, metal, fx]);
  const tiers = Object.fromEntries(ARMOR_SLOTS.map((s) => [s, worn[s] ? worn[s].tier : null]));
  return { key, shapeKey, pieces, dyes: dy, metal, fx, glowing: Object.values(dy).some((d) => d.glow), tiers, skill, rim: null };
}
function hashJson(o) { const s = JSON.stringify(o); let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }

/** For tools and tests: every family's pieces for one slot and tier. */
export const FAMILIES = Object.keys(FAMILY);
export const PALETTES = P;
