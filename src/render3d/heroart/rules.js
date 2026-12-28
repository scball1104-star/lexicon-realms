// heroart (BACKLOG 245, 2026-12-26): which look each material on a body gets in the HD tier. Pure: no three.js, no DOM,
// read by node tests. Loaded only behind the HD flag (actors.js imports heroart/index.js dynamically when gfxHD()).
//
// Parts (each can be switched off for an A/B: ?heroart=noskin,noeyes,nohair,norim,nocontact,noatc; ?heroart=0 is all off):
//   skin     wrap lighting with a red-shifted terminator (light scattered under the skin), on the base body's skin
//   eyes     a wet eye: low roughness, a fixed catchlight, darker towards the lids (the eye's rim)
//   hair     a two-lobe strand highlight (Kajiya-Kay) running down from the crown, on hair, beards and brows
//   atc      hair edges thinned with alpha-to-coverage (the HD post draws the scene with MSAA); OFF unless ?heroart=atc
//   rim      a hint of sunlight on every body's outline, by its own albedo; OFF unless ?heroart=rim
//   contact  a soft contact shadow under each body's feet (one instanced draw for every body); OFF unless ?heroart=contact
export const HA_PARTS = ['skin', 'eyes', 'hair', 'atc', 'rim', 'contact'];
// off unless named (?heroart=atc,contact): atc showed no difference by eye at the close camera (round 1, 2026-12-27);
// contact could not be seen in two tries (3 cm, then 8 cm up): from the play camera the body covers it, and the sun's
// soft shadow already sits the feet on the ground. rim off too (verify_heroart 12/27): at the play camera it read as a
// pale outline that made dark cloth look see-through and ringed shields; it also doubles the programs of every cloth
// material shared with the world (135 vs 117 in town). The albedo-scaled hint stays behind ?heroart=rim.
export const HA_OFF = ['atc', 'contact', 'rim'];

/** The parts on for this page: search is location.search ('' in node). Returns { on, parts: Set }. */
export function heroArtOpts(search = '') {
  let q = null;
  try { q = new URLSearchParams(search || '').get('heroart'); } catch (e) { q = null; }
  if (q === '0' || q === 'off') return { on: false, parts: new Set() };
  const words = String(q || '').split(',');
  const drop = new Set(words.filter((s) => s.startsWith('no')).map((s) => s.slice(2)));
  const parts = new Set(HA_PARTS.filter((p) => !drop.has(p) && (!HA_OFF.includes(p) || words.includes(p))));
  return { on: parts.size > 0, parts };
}

export const SKIN_RE = /Regular|Superhero|SuperHero/;
export const EYES_RE = /Eyes/;
export const HAIR_RE = /Hair|Beard|Brow/i;

/** The look a material on a body gets: 'skin' | 'eyes' | 'hair' | 'rim' | null (left alone).
 *  mat: a three.js material (plain fields only are read). */
export function classifyActorMat(mat) {
  if (!mat || !mat.isMeshStandardMaterial) return null;          // basic, lambert, sprites, shader materials: never
  if (mat.userData && (mat.userData.hdSkip || mat.userData.haSkip)) return null;
  if (mat.transparent || mat.opacity < 1 || mat.blending > 1) return null;   // glows, ghosts, fades, ink doubles
  const name = mat.name || '';
  if (EYES_RE.test(name)) return 'eyes';
  if (SKIN_RE.test(name)) return 'skin';
  if (HAIR_RE.test(name)) return 'hair';
  const emis = mat.emissive ? Math.max(mat.emissive.r, mat.emissive.g, mat.emissive.b) * (mat.emissiveIntensity ?? 1) : 0;
  if (emis > 0.6 && !(mat.userData && (mat.userData.outfit || mat.userData.dye))) return null;   // lamps, runes, embers
  return 'rim';
}

/** Contact shadow radius (m) for a body of height h (m) and footprint radius r (m, 0 if unknown). */
export function contactRadius(h, r = 0) {
  const fromH = Math.max(0.3, Math.min(1.6, (h || 1.7) * 0.24));
  return r > 0 ? Math.max(fromH, Math.min(2.2, r * 0.9)) : fromH;
}
