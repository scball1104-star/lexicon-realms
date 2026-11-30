// Test fixture for the cap 45 stage 3 content (Lampfall, the Lampblack Mine; 2026-11-29). Not a test file.
//
// The content lane builds levels 40 to 45 while the systems lane raises the cap (src/data/progression.js, lane s3sys).
// Until both are merged the shipped cap may still be 40, so every test that needs a hero past 40 runs on a COPY of the
// content with maxLevel 45 and xpToNext for 40 to 44 by the brief's curve (BRIEF_cap45_lampfall.md section 4: 31,680,
// 32,970, 34,290, 35,640, 37,000). If the shipped table already has those levels it is used as it is. The game's
// numbers are never touched here.
import { content } from './_harness.mjs';

/** The brief's XP to next for 40 to 44. */
export const XP_40_44 = Object.freeze([31680, 32970, 34290, 35640, 37000]);
export const XP_AT_45 = 649830;

let C45 = null;
/** The real content with the cap at 45 (test only). */
export function content45() {
  if (C45) return C45;
  const C = content(), P = C.progression;
  const xp = [...P.xpToNext];
  for (let L = 40; L < 45; L++) if (xp[L] == null) xp[L] = XP_40_44[L - 40];
  const at = [...P.xpAtLevel];
  for (let L = 41; L <= 45; L++) if (at[L] == null) at[L] = at[L - 1] + xp[L - 1];
  C45 = { ...C, progression: { ...P, maxLevel: Math.max(45, P.maxLevel), xpToNext: xp, xpAtLevel: at } };
  return C45;
}
const only = new Map();
/** content45 with only the foes of the given zones (and every npc): the rest of the world's camps slow every step. */
export function contentOnly45(...zones) {
  const k = zones.join(',');
  if (!only.has(k)) { const C = content45(); only.set(k, { ...C, spawns: C.spawns.filter((s) => s.npc || zones.includes(s.zone)), nightSpawns: [] }); }
  return only.get(k);
}
export function run(w, n, pred = null) {
  const out = [];
  for (let i = 0; i < n; i++) { const ev = w.step(); out.push(...ev); if (pred && ev.some(pred)) break; }
  return out;
}
export const noDash = (t) => !/[–—]/.test(t);
export const inCircle = (s, w) => Math.hypot(s.x * 16 + 8 - w.x, s.y * 16 + 8 - w.y) <= w.r;
