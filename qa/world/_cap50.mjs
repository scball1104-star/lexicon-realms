// Test fixture for the cap 50 stage 4 content (the Scriptorium, lane s4dun, and the Far Margin, lane s4zone; merged in int21 2026-12-02). Not a test file.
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
export const XP_AT_50 = 856300;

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
const only = new Map();
/** content50 with only the foes of the given zones (and every npc): the rest of the world's camps slow every step. */
export function contentOnly50(...zones) {
  const k = zones.join(',');
  if (!only.has(k)) { const C = content50(); only.set(k, { ...C, spawns: C.spawns.filter((s) => s.npc || zones.includes(s.zone)), nightSpawns: [] }); }
  return only.get(k);
}
export function run(w, n, pred = null) {
  const out = [];
  for (let i = 0; i < n; i++) { const ev = w.step(); out.push(...ev); if (pred && ev.some(pred)) break; }
  return out;
}
export const noDash = (t) => !/[–—]/.test(t);
export const inCircle = (s, w) => Math.hypot(s.x * 16 + 8 - w.x, s.y * 16 + 8 - w.y) <= w.r;
/** A teleport to a tile (sim sub-units: 256 a tile, feet at the bottom of the tile). */
export const at = (e, tx, ty) => { e.x = tx * 256 + 128; e.y = (ty + 1) * 256 - 16; };
