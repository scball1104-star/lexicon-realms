// Test fixture for the cap 50 stage 4 dungeon (the List-Writer's Scriptorium; lane s4dun, 2026-12-01). Not a test file.
//
// The dungeon lane builds levels 47 to 50 while the systems lane raises the cap (src/data/progression.js, lane s4sys).
// Until both are merged the shipped cap may still be 45, so every test that needs a hero past 45 runs on a COPY of the
// content with maxLevel 50 and xpToNext for 45 to 49 by the brief's table (BRIEF_cap50_far_margin.md section 6.1: 38,400,
// 39,820, 41,270, 42,740, 44,240). If the shipped table already has those levels it is used as it is. The game's numbers
// are never touched here. The bots on this copy play without s4sys's PAST_45 points and affix tier 12, so after the merge
// the bosses die a little faster (re-run qa/sim/scriptorium_times.mjs then).
import { content } from './_harness.mjs';

/** The brief's XP to next for 45 to 49. */
export const XP_45_49 = Object.freeze([38400, 39820, 41270, 42740, 44240]);

let C50 = null;
/** The real content with the cap at 50 (test only). */
export function content50() {
  if (C50) return C50;
  const C = content(), P = C.progression;
  const xp = [...P.xpToNext];
  for (let L = 45; L < 50; L++) if (xp[L] == null) xp[L] = XP_45_49[L - 45];
  const at = [...P.xpAtLevel];
  for (let L = 46; L <= 50; L++) if (at[L] == null) at[L] = at[L - 1] + xp[L - 1];
  C50 = { ...C, progression: { ...P, maxLevel: Math.max(50, P.maxLevel), xpToNext: xp, xpAtLevel: at } };
  return C50;
}
export function run(w, n, pred = null) {
  const out = [];
  for (let i = 0; i < n; i++) { const ev = w.step(); out.push(...ev); if (pred && ev.some(pred)) break; }
  return out;
}
export const noDash = (t) => !/[–—]/.test(t);
