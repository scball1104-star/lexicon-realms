// heroart2 (2026-12-28): the bought Quaternius packs (Universal Base Characters [Source], Universal Animation Library 2
// [Source]; CC0 1.0, bought by the owner 12/27/2026) behind ?gfx=hd&heroart=pack, desktop only. Pure: no three.js, no
// DOM, read by node tests. The pack files are assets3d/heroart_pack/ (tools/heroart_pack/build_pack.py); heroart/pack.js
// loads them; hero.js asks for that module only when packWanted() says so, so with the flag off nothing here is fetched.
//
// What the flag changes (render only; the sim, its numbers and its timing are untouched):
//   bodies   every rigged human (heroes, townsfolk, humanoid foes) stands on the pack's "Regular" bodies, natural
//            proportions on the SAME 65-joint rig, head, eyes and brows as the Superhero bodies (only the arms and hips
//            sit 2 cm closer in on the male), with 1024 px normal maps (512 today)
//   clips    PACK_WORK: the library-2 gathering loops (mining, herbalism); PACK_IDLE: some unarmed townsfolk fold
//            their arms. PACK_CLIPS (a game clip re-made from library-2 moves at the game's own contact time) is empty:
//            the library's sword cuts did not fit (see below)
//   hair     PACK_HAIR: hashed townsfolk (no hand-made look) draw from a wider set of hairstyles
export const PACK_DIR = 'heroart_pack/';
export const PACK_BASES = {
  male: { url: PACK_DIR + 'Regular_Male.glb', body: 'RegularMale' },
  female: { url: PACK_DIR + 'Regular_Female.glb', body: 'Female_Regular' },
};
export const PACK_CLIP_FILE = PACK_DIR + 'UAL2_clips.glb';

/** Is the pack on for this page? search: location.search; coarse: a touch-first device (phones never load it). */
export function packWanted(search = '', hd = false, coarse = false) {
  if (!hd || coarse) return false;
  let q = null;
  try { q = new URLSearchParams(search || '').get('heroart'); } catch (e) { q = null; }
  return String(q || '').split(',').includes('pack');
}

// ---------- clips ----------
// A game clip -> library-2 clips played one after the other, and `hit`: the moment (s, in the joined clip) the weapon
// hand moves fastest. heroart/pack.js joinPack re-makes the game clip from them, retimed piecewise so that moment lands
// on the game clip's own contact (its ev.hit) and its end on the game clip's own end, so the swing still lands exactly
// when the sim's blow does. EMPTY ON PURPOSE (heroart2 verify, 12/29): the library's sword cuts (Sword_Regular_A/B and
// their recoveries, contact retimed to 0.30 s) were tried here and looked worse in a real fight: they are combo lunges
// (the hips drop 26 cm, the back bends 68 to 72 degrees, they start and end in another stance than the game's sword
// ready pose) and the left arm swings free through the shield. The game's own cuts (animforge) stay. The mechanism and
// its tests stay for a clip that fits, e.g. { LR_Sword_Slash: { from: ['Sword_Regular_A', 'Sword_Regular_A_Rec'], hit: 0.243 } }.
export const PACK_CLIPS = {};
// gathering (gather3d.js workClip): the library-2 loops for the work in hand, by profession (anything else: as today)
export const PACK_WORK = {
  mining: { name: 'Mining_Loop', loop: true },
  herbalism: { name: 'Farm_Harvest', loop: true },
};
// an unarmed hashed townsperson idles with folded arms one time in three (a stable hash of the template: never flickers)
export const PACK_IDLE = { clip: 'Idle_FoldArms_Loop', every: 3 };
export const PACK_HAIR = {
  male: ['Hair_SimpleParted', 'Hair_Buzzed', 'Hair_SlickBack', 'Hair_Balding', 'Hair_Ponytail'],
  female: ['Hair_Long', 'Hair_Buns', 'Hair_Bob', 'Hair_Ponytail_2'],
  face: ['Hair_Beard', 'Hair_MuttonChops', 'Hair_Moustache'],
  own: ['Hair_SlickBack', 'Hair_Balding', 'Hair_Ponytail', 'Hair_Bob', 'Hair_Ponytail_2', 'Hair_MuttonChops', 'Hair_Moustache'],
};

export const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

/** Piecewise-linear time map through [src, dst] pairs (ascending): t in source seconds -> game seconds. */
export function retimeAt(pairs, t) {
  if (t <= pairs[0][0]) return pairs[0][1];
  for (let i = 1; i < pairs.length; i++) {
    const [a0, b0] = pairs[i - 1], [a1, b1] = pairs[i];
    if (t <= a1) return b0 + (b1 - b0) * ((t - a0) / Math.max(1e-6, a1 - a0));
  }
  return pairs[pairs.length - 1][1];
}
/** The pairs for one PACK_CLIPS entry: srcDur the joined clip's length, game: { dur, hit } of the game's own clip. */
export function retimePairs(entry, srcDur, game) {
  const hit = Math.min(Math.max(game.hit, 0.02), game.dur - 0.02);
  return [[0, 0], [entry.hit, hit], [srcDur, game.dur]];
}

/** The work clip under the pack for entity e (null: the game's own). */
export function packWork(e) {
  const w = e && e.work;
  if (!w || w.kind !== 'gather') return null;
  return PACK_WORK[w.prof] || null;
}
/** The idle of a townsperson under the pack (null: the game's own). spec: its npcSpec; named: a hand-made look. */
export function packIdle(spec, named) {
  if (!spec || spec.kind !== 'npc' || named || spec.main || spec.off) return null;
  return hashStr(String(spec.sig)) % PACK_IDLE.every === 0 ? PACK_IDLE.clip : null;
}
/** A hashed townsperson's hair and face hair under the pack (a copy; named looks and heroes come back as they are). */
export function packSpec(spec, named) {
  if (!spec || spec.kind !== 'npc' || named || !spec.hair) return spec;
  const h = hashStr('hair|' + spec.sig);
  const fem = spec.base === 'female', pool = fem ? PACK_HAIR.female : PACK_HAIR.male;
  const out = { ...spec, hair: pool[h % pool.length] };
  // face hair only where the game's own hash gave one (never on a child: npcSpec leaves theirs bare)
  if (!fem && spec.beard) out.beard = PACK_HAIR.face[(h >>> 8) % PACK_HAIR.face.length];
  return out;
}
/** Where a hairstyle file lives: the pack's own (heroart_pack/hair/*.glb) or the game's (hair/*.gltf). */
export const hairUrl = (name) => (PACK_HAIR.own.includes(name) ? `${PACK_DIR}hair/${name}.glb` : `hair/${name}.gltf`);
