// Test fixture for the cap 40 stage 2 content (Keepers' Terrace, the Sealed Stacks; 2026-11-28). Not a test file.
//
// The content lane builds levels 35 to 40 while the systems lane raises the cap (src/data/progression.js). Until both are
// merged the shipped cap may still be 35, so every test that needs a hero past 35 runs on a COPY of the content with
// maxLevel 40 and xpToNext for 35 to 39 by the brief's curve (BRIEF_cap40_terrace_stacks.md section 5: 25,600, 26,760,
// 27,960, 29,170, 30,410). If the shipped table already has those levels it is used as it is. The game's numbers are
// never touched here.
import { content } from './_harness.mjs';

/** The brief's XP to next for 35 to 39 (4 x kill XP x minutes, minutes 36 + 0.8 x (L - 30), rounded to tens). */
export const XP_35_39 = Object.freeze([25600, 26760, 27960, 29170, 30410]);
export const XP_AT_40 = 478250;

let C40 = null;
/** The real content with the cap at 40 (test only). */
export function content40() {
  if (C40) return C40;
  const C = content(), P = C.progression;
  const xp = [...P.xpToNext];
  for (let L = 35; L < 40; L++) if (xp[L] == null) xp[L] = XP_35_39[L - 35];
  const at = [...P.xpAtLevel];
  for (let L = 36; L <= 40; L++) if (at[L] == null) at[L] = at[L - 1] + xp[L - 1];
  C40 = { ...C, progression: { ...P, maxLevel: Math.max(40, P.maxLevel), xpToNext: xp, xpAtLevel: at } };
  return C40;
}
const only = new Map();
/** content40 with only the foes of the given zones (and every npc): the rest of the world's camps slow every step. */
export function contentOnly(...zones) {
  const k = zones.join(',');
  if (!only.has(k)) { const C = content40(); only.set(k, { ...C, spawns: C.spawns.filter((s) => s.npc || zones.includes(s.zone)), nightSpawns: [] }); }
  return only.get(k);
}
export function run(w, n, pred = null) {
  const out = [];
  for (let i = 0; i < n; i++) { const ev = w.step(); out.push(...ev); if (pred && ev.some(pred)) break; }
  return out;
}
export const noDash = (t) => !/[–—]/.test(t);
export const inCircle = (s, w) => Math.hypot(s.x * 16 + 8 - w.x, s.y * 16 + 8 - w.y) <= w.r;
