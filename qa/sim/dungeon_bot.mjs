// Dungeon clear bot (dungeons build, 2026-11-22): one hero of each class, at the band's level, clears a dungeon or cave
// solo on the real map data with careful play: pull one pack at a time, step out of every ground warning (the boss
// telegraphs), eat and sit to full between pulls, and walk back from the inside lantern after a death. It uses the
// played-well class bots of qa/sim/builds2.mjs (each class's named builds, design gear), and only the command API to act.
//
//   node qa/sim/dungeon_bot.mjs                         the Barrow at 11, the Watchtower at 19 and 20, the caves at 5, 8, 15, the Deep Halls at 28 and 30; every class, every build
//   node qa/sim/dungeon_bot.mjs --place barrow --level 11 --cls warden --builds first --seeds 3
//   node qa/sim/dungeon_bot.mjs --place barrow_deep --level 30 --depth 3   wave 10 dtiers: the same clear at a depth (src/sim/depths.js)
//   import { clearRun } from './dungeon_bot.mjs'
// Prints DUNGEON_BOT_DONE: runs=<n> cleared=<n> max_deaths=<n> gate=<pass|FAIL> (gate: every run clears with deaths at or
// under its build's own limit at that cell, GATE_LIMITS below, never above 2, and at most RESET_LIMIT (2) boss resets while
// alive, BACKLOG 122). Every named build plays by default
// (gatebuilds, BACKLOG 98: the first-build-only gate never saw the Scribe Wordstorm); --builds first is the old gate.
// A WORDSTORM line reports that build on its own (BACKLOG 88), and GATE_FAILED_BUILDS names any build over its limit
// (with the reset count and seed of any run over the reset limit).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWorld } from '../../src/sim/index.js';
import { buildContent } from '../../src/data/maps/index.js';
import { findPath } from '../../src/sim/path.js';
import { hasLos, losBetween } from '../../src/sim/los.js';
import { inJoin } from '../../src/sim/collision.js';
import { unitTo, DIR_VEC } from '../../src/sim/geom.js';
import { NAMED_ALL, BOTS2, MENDER_BOT, botView, botPrepare, B2_TAME, TAME_PET } from './builds2.mjs';
import { applyTaming, TAME_ID } from '../../src/data/taming.js';   // taming slice 1: TAME=1 is ?tame=1 (qa/sim/builds2.mjs reads it too)
import { PROGRESSION } from '../../src/data/progression.js';
import { applySpecies, SPECIES_IDS } from '../../src/data/species.js';   // species slice 1: clearRun({ species })
import { applyLinkSlots } from '../../src/data/link_slots.js';            // skill link slots: clearRun({ links }) or LR_LINKS=1
import { applyCalling } from '../../src/data/callings.js';                 // Epithets: clearRun({ calling }) or LR_CALLING=1

const SUB = 16, TILE = 256, MIN = 1200;
const RANGED = { scribe: true, wayfinder: true, mender: true };
const dpx = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / SUB;
const tileOf = (e) => [Math.floor(e.x / TILE), Math.floor((e.y - 1) / TILE)];
const flagW = (t, f) => (t.auras || []).some((a) => a.def && a.def.flags && a.def.flags.includes(f));
const heldW = (t) => flagW(t, 'root') || flagW(t, 'stun') || flagW(t, 'incap');
const slowedW = (t) => flagW(t, 'slow');

// wfskirmbot: Light Foot leaps 5 tiles straight back from the target (src/sim/combat.js moveEffect). builds2's open-field
// rule (`p.x > 14 * TILE`) cannot see a cave's mouth: in the Rootcellar it leapt the Grapple Skirmisher out through the
// door into the open world, Mudge reset, and she never cleared (0 of 15, done/wayfindermudge.md bug 1). Inside a dungeon
// a leap whose line reaches a zone exit, or a tile beside one, is not offered to the class bot.
const LEAPS = { wayfinder_light_foot: 80 };   // ability id: leap distance (px)
/** Would a backward leap of `dist` px from hero `p` (away from target `t`, or from its facing, or along its move) reach a join of zone `Z`? */
export function leapReachesExit(Z, p, t, dist) {
  if (!(Z.joins || []).length) return false;
  const dirs = [];
  if (t && t !== p && t.zone === p.zone) { const [ux, uy] = unitTo(p, t, p.dir); dirs.push([-ux, -uy]); }
  const [fx, fy] = DIR_VEC[p.dir] || [0, 1];
  dirs.push([-fx, -fy]);
  if (p.mx || p.my) { const m = Math.hypot(p.mx, p.my); dirs.push([p.mx / m, p.my / m]); }   // a Windrunner fork leaps along the move
  for (const [vx, vy] of dirs) for (let s = 0; s <= dist + 16; s += 4) {
    const [tx, ty] = tileOf({ x: p.x + vx * s * SUB, y: p.y + vy * s * SUB });
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) if (inJoin(Z, tx + ox, ty + oy)) return true;
    if ((Z.collision[ty] || '')[tx] !== '.') break;    // the leap stops at the wall
  }
  return false;
}

// wfcavebot: the Wayfinder's step-back in a cave or dungeon (builds2 `classFight` kites in an open arena with `dx: -1`).
// A foe she has held (rooted, stunned) or slowed beside her is stepped away from, out of her close-range cut, as a player
// would. Every step is checked: floor for two tiles, no zone exit within EXIT_GAP tiles, the target still in sight, and her
// spot no farther from each foe's leash home than LEASH_CAP of its leash (the foe follows her, so this keeps it well inside
// its leash; Mudge's is 480 px in the world content, the whole Rootcellar). The resets that stalled two earlier tries were
// not distance: see the cast rule in clearRun (src/sim/ai.js cannotReach).
const LEASH_CAP = 0.7, EXIT_GAP = 4, KITE_TICKS = 30, KITE_GAP = 56, REACH_IN = PROGRESSION.mobAi.meleeReach - 6;
const KDIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
const leashOf = (C0, m) => ((C0.mobs[m.template] || {}).leash ?? PROGRESSION.mobAi.leashDist) * ((m.spawn && m.spawn.leashMul) || 1);
const homeXY = (m) => (m.ai && m.ai.anchor) || m.spawn;
/** Is the point (sub-units) within EXIT_GAP tiles of a zone join? */
const nearExit = (Z, x, y) => { const [tx, ty] = tileOf({ x, y }); for (let ox = -EXIT_GAP; ox <= EXIT_GAP; ox++) for (let oy = -EXIT_GAP; oy <= EXIT_GAP; oy++) if (inJoin(Z, tx + ox, ty + oy)) return true; return false; };
/** The best step-back direction for hero `p` away from the foes in `from` (a list: the step must widen the smallest gap
 *  to any of them, so two foes on either side never flip her back and forth), or null: see the rules above. `C0` is the
 *  world's content (the leash the AI reads). */
export function stepBackDir(Z, C0, p, from, foes, t) {
  const fr = Array.isArray(from) ? from : [from];
  const minGap = (x, y) => Math.min(...fr.map((m) => Math.hypot(x - m.x, y - m.y)));
  const floor = (x, y) => { const [tx, ty] = tileOf({ x, y }); return (Z.collision[ty] || '')[tx] === '.'; };
  let best = null, bs = -Infinity;
  for (const [vx, vy] of KDIRS) {
    const n = Math.hypot(vx, vy), ux = vx / n, uy = vy / n;
    const x1 = p.x + ux * TILE, y1 = p.y + uy * TILE, x2 = p.x + ux * 2 * TILE, y2 = p.y + uy * 2 * TILE;
    if (!floor(x1, y1) || !floor(x2, y2) || nearExit(Z, x2, y2)) continue;
    if (foes.some((m) => { const H = homeXY(m); return H && Math.hypot(x2 - H.x, y2 - H.y) / SUB > LEASH_CAP * leashOf(C0, m); })) continue;
    if (t && !losBetween(Z, x2, y2, t.x, t.y)) continue;
    const gain = minGap(x2, y2) - minGap(p.x, p.y);
    if (gain < TILE / 2) continue;                                       // a step that does not open the gap is not worth it
    const H = homeXY(fr[0]), home = H ? Math.hypot(x2 - H.x, y2 - H.y) / SUB : 0;
    const sc = gain / SUB - home * 0.05;                                 // ties go toward the foe's home (into the room)
    if (sc > bs) { bs = sc; best = [vx, vy]; }
  }
  return best;
}

// scribebarrow: the Scribe in a dungeon (builds2's BOTS2.scribe is an open-arena bot). Two habits a player has and it
// lacked: (1) Bracket (10 s hold, breaks on damage, elites immune) on a second free foe when two or more are on her, so a
// pack of three Barrow Wethers or a boss's two Uncounted hit at two-thirds or half strength; the arena bot never cast it.
// (2) Ellipsis is a blink away from the foes onto open floor she can see, short of any pack not yet pulled and of the
// exit; the arena bot blinked 7 tiles due west (and only east of tile 12), which in the Barrow pulled the next pack
// onto her (done/scribebarrow.md). Every other pick is still BOTS2.scribe's.
const SCRIBE_HOLD = 'scribe_bracket', SCRIBE_BLINK = 'scribe_ellipsis';
const LEASH_WARN = 120;   // duelistlongwatch: 6 s
const heldByMe = (m, pid) => (m.auras || []).some((a) => a.id === SCRIBE_HOLD && a.src === pid);
const KDIRS16 = Array.from({ length: 16 }, (_, i) => [Math.cos((i * Math.PI) / 8), Math.sin((i * Math.PI) / 8)]);
/** The Scribe's pick in a dungeon fight: { ab, target?, at? } or null. `idle` are the zone's living foes not in the fight. */
export function scribeDungeonPick(w, Z, C0, p, t, v, b, fight, idle, st = {}) {
  const free = (m) => !heldW(m) && !m.dead && m.ai && m.ai.mode !== 'reset';
  // duelistlongwatch: a boss that has neither reached her nor been hurt for LEASH_WARN ticks of its 10 s leash clock
  // (src/sim/ai.js, CONTRACTS 5.7) gets her Underline, instant, whose ticks keep the clock fresh. Only then: a boss on
  // her, or one she keeps hurting, is played as before (Watchtower @20: the Sentinel of the Long Watch reset 9 times
  // over 60 seeds while she held and charmed its adds)
  const late = fight.find((m) => (C0.mobs[m.template] || {}).boss && !m.dead && m.ai && m.ai.mode === 'combat' && w.tick - Math.max(m.ai.reachTick || 0, (m.lastHurt && m.lastHurt.tick) || 0) > LEASH_WARN);
  if (late && v.knows('scribe_underline') && !(late.auras || []).some((a) => a.id === 'scribe_underline' && a.src === p.id) && v.can('scribe_underline', late)) return { ab: 'scribe_underline', target: late };
  // (2) the blink: when hurt with a free foe beside her
  const close = v.near(40);
  // the Duelist's only, as in BOTS2.scribe; a blink the cast refused (st.noBlink, set by clearRun) waits a second, never a stall
  // Not from a fast foe (it is on her again at once: Tarn Hollow's wolves), and never past LEASH_CAP of an engaged foe's leash
  // (Hollowfang reset to full health when she blinked out of his)
  const fast = (m) => ((C0.mobs[m.template] || {}).traits || []).includes('fast');
  if (close.some(free) && !close.some((m) => free(m) && fast(m)) && v.hp < 0.7 && b.signature === SCRIBE_BLINK && v.can(SCRIBE_BLINK) && !(w.tick < (st.noBlink ?? -1))) {
    const px = p.x / SUB, py = p.y / SUB;
    let best = null, bs = -Infinity;
    for (const [ux, uy] of KDIRS16) for (const r of [112, 88, 64]) {
      const x = px + ux * r, y = py + uy * r, sx = Math.round(x * SUB), sy = Math.round(y * SUB);   // the cast rounds `at` to sub-units (src/sim/combat.js)
      if ((Z.collision[Math.floor((y - 1) / 16)] || '')[Math.floor(x / 16)] !== '.' || !losBetween(Z, p.x, p.y, sx, sy)) continue;
      if (nearExit(Z, x * SUB, y * SUB)) continue;
      if (fight.some((m) => { const H = homeXY(m); return H && Math.hypot(sx - H.x, sy - H.y) / SUB > LEASH_CAP * leashOf(C0, m); })) continue;
      if (idle.some((m) => Math.hypot(m.x / SUB - x, m.y / SUB - y) < ((C0.mobs[m.template] || {}).aggroRadius || 80) + 40)) continue;
      const gap = Math.min(...fight.filter(free).map((m) => Math.hypot(m.x / SUB - x, m.y / SUB - y)));
      if (gap < 56) continue;
      if (gap > bs) { bs = gap; best = { x, y }; }
      break;                                                             // the longest open blink on this line
    }
    if (best) return { ab: SCRIBE_BLINK, at: best };
  }
  // (1) the hold: a second free foe that is on her, not an elite, with at least half her health (a Rootcellar piglet dies to
  // one Inkbolt: holding it is a wasted 1.5 s cast), while none of hers is held. Not while her Ink Hounds are
  // out: they hold the foes' eye themselves, and a bite breaks the hold at once (the Author re-cast it on one wether until she died)
  const pets = w.state.ents.some((o) => o.kind === 'object' && o.owner === p.id && o.obj && o.obj.def && o.obj.def.pet && !o.dead);
  // Not when her target is nearly dead (the Stair Captain at 10% outlived her while she held a sentinel): finish it first.
  if (v.knows(SCRIBE_HOLD) && !pets && t.hp >= t.hpMax * 0.25 && !fight.some((m) => heldByMe(m, p.id)) && fight.filter(free).length >= 2) {
    const other = fight.filter((m) => m !== t && free(m) && !(m.mob && m.mob.elite) && !(C0.mobs[m.template] || {}).elite && m.ai.target === p.id)
      .filter((m) => m.hp >= p.hpMax * 0.5).sort((a, c) => dpx(a, p) - dpx(c, p))[0];
    if (other && v.can(SCRIBE_HOLD, other)) return { ab: SCRIBE_HOLD, target: other };
  }
  // the rest is the arena bot's, without its blind blink, and no Exclamation (a burst around her) that would break her own hold
  const breaks = (id) => id === 'scribe_exclamation' && fight.some((m) => heldByMe(m, p.id) && dpx(m, p) <= 64);
  const no = (id) => id === SCRIBE_BLINK || breaks(id);
  return BOTS2.scribe(w, p, t, { ...v, can: (id, m) => !no(id) && v.can(id, m), ready: (id) => !no(id) && v.ready(id) }, b);
}

// duelistpull (backlog 125): a wolf's Lunge throws the hero up to 64 px. The Duelist stands still once she is in range, so two
// or three throws carried her into the next pack's aggro, and it joined with the first still up (Tarn Hollow @15: 59 of 60
// runs, 18 of her 53 deaths, done/duelisttarn.md). While a Lunge foe is in the fight she steps away from an idle foe that is
// within one throw plus a tile of its aggro radius. The Duelist only: the same rule cost the Wordstorm 14 deaths there.
// duelisttarn2 (backlog 250): since knock3 nothing throws her, so she stands where Hollowfang's fight began, beside the spot
// his two Hollow Wolves were called (src/sim/dungeons.js summon: 2 tiles from him). The wolf she Brackets is held 10 s; when
// the hold ends its 10 s leash clock (src/sim/ai.js) resets it, it walks back to that spot and, with her inside its 80 px
// aggro, comes straight back: both adds on her when he falls in 41 of 60 runs, 50 returns, and all 40 of her Tarn deaths
// (on 38319c1, before knock3: 5 returns, 4 deaths; done/duelisttarn2.md). As a player leaves room for a foe that evades,
// she now also steps away from the home of a foe walking home (mode reset) and of a foe her hold lets go within HOLD_END
// ticks. A foe with no home is skipped.
const THROW_PX = 64, THROW_ROOM = 16, HOLD_END = 60;
/** The Duelist's step [dx, dy] away from an unpulled foe a Lunge could throw her onto, or from the home of a foe that is
 *  walking home or that her Bracket lets go within HOLD_END ticks, or null to play on. `idle`: the living foes not in the
 *  fight. `tick`: the world tick (no tick: holds are not looked at). */
export function duelistPullStep(Z, C0, p, b, fight, idle, tick = null) {
  if (b.signature !== SCRIBE_BLINK || p.cast) return null;
  if (!fight.some((m) => (C0.mobs[m.template].abilities || []).some((a) => /lunge|pounce/.test(a.id)))) return null;
  const ending = (x) => tick != null && (x.auras || []).some((a) => a.id === SCRIBE_HOLD && a.src === p.id && a.until != null && a.until - tick <= HOLD_END);
  const home = (x) => (x.ai.anchor || x.spawn || null);   // as src/sim/ai.js homeOf
  const at = (x) => (x.ai.mode === 'reset' || ending(x) ? home(x) : x);
  const room = (m) => dpx(at(m), p) - ((C0.mobs[m.template] || {}).aggroRadius || 80);
  const m = [...idle.filter((x) => x.ai && ['idle', 'walk', 'patrol', 'reset'].includes(x.ai.mode)), ...fight.filter((x) => x.ai && ending(x))]
    .filter((x) => at(x)).sort((a, c) => room(a) - room(c))[0];
  if (!m || room(m) > THROW_PX + THROW_ROOM) return null;
  const q = at(m), dx = Math.sign(p.x - q.x), dy = Math.abs(p.y - q.y) > 2 * TILE ? Math.sign(p.y - q.y) : 0;
  const [tx, ty] = tileOf({ x: p.x + dx * TILE, y: p.y + dy * TILE });
  return (Z.collision[ty] || '')[tx] === '.' ? [dx, dy] : null;
}

// duelistwt19: the Watchtower's gallery patrol (two Tower Sentinels, pat_watch_gallery in src/data/patrols.js, a pair "you
// must time") walks past the Ink and Page Wraith pair. After scribebarrow the Scribe reached that pair as the patrol came by
// and pulled all four (Duelist @19: 5 of 10 deaths over 15 seeds, at about 2.8 min). Like a player timing a patrol, she
// waits before a pull while an unpulled patrol foe is within PATROL_GAP px of the pack or of her, at most PATROL_WAIT ticks
// from when she picked the pack (no stall: after that she pulls as before).
const PATROL_GAP = 160, PATROL_WAIT = 600;
function scribeWaitsForPatrol(foes, g, near, p, waited) {
  return waited < PATROL_WAIT && foes.some((m) => m.spawn && m.spawn.patrol && m.spawn.group !== g && !(m.ai && m.ai.mode === 'combat')
    && Math.min(dpx(m, near), dpx(m, p)) < PATROL_GAP);
}

let BASE = null;
const content = () => BASE || (BASE = B2_TAME ? applyTaming({ ...buildContent(), spawns: [], nightSpawns: [] }) : { ...buildContent(), spawns: [], nightSpawns: [] });   // taming: TAME=1
const SPC = new WeakMap();
const spContent = (c) => SPC.get(c) || (SPC.set(c, applySpecies(c)), SPC.get(c));   // species slice 1: one species content per base    // the open world's foes are not needed

// skill link slots (?links=1): LR_LINKS=1 in the environment turns them on for every run (the knock3 dgns.mjs bar passes
// no options), clearRun({ links }) for one. The hero slots its build's suggested link from 20 (src/data/link_slots.js).
const LINKS_ENV = process.env.LR_LINKS === '1';
const LKC = new WeakMap();
const lkContent = (c) => LKC.get(c) || (LKC.set(c, applyLinkSlots(c)), LKC.get(c));
// Epithets (?calling=1): LR_CALLING=1 or clearRun({ calling }). A hero past 40 takes its build's suggested Epithet and
// spends its points from 41 there (the tracks stop at 40), as qa/sim/builds2.mjs --calling does. Every dungeon cell today is
// level 30 or under, so the flag changes no cell; the bar runs it to show that.
const CALLING_ENV = process.env.LR_CALLING === '1';
const CLC = new WeakMap();
const clContent = (c) => CLC.get(c) || (CLC.set(c, applyCalling(c)), CLC.get(c));
function makeHero(w, build, level, species = null) {
  const pid = w.addPlayer({ name: 'Bot', cls: build.cls, level, gearMode: 'design', ...(species ? { species } : {}) });
  const p = w.get(pid), C = w.internals;
  p.build.firstKill = true; p.build.leaning = build.id;
  for (const lv of [1, 3, 6, 14, 25, 30]) if (level >= lv && build.picks[lv]) C.b2.pick(p, { level: lv, ability: build.picks[lv] });
  for (const [lv, id] of Object.entries(build.buy || {})) if (level >= Number(lv)) { p.gold = (p.gold || 0) + 200; C.b2.buyBack(p, id); }
  if (level >= 10 && build.signature) C.b2.pick(p, { level: 10, ability: build.signature });
  const sig2 = (build.signatures || []).find((id) => id !== build.signature);
  if (level >= 20 && sig2) C.b2.pick(p, { level: 20, ability: sig2 });
  const CL = C.content.callings, cid = CL && level > CL.level ? CL.suggested[build.id] : null;
  for (const id of build.path.slice(0, cid ? CL.level : level)) C.b2.learn(p, { node: id });
  if (cid) { p.build.calling = cid; p.build.callingTaken = true; p.build.callingRanks = {}; C.data.forget(p.id); for (const id of CL.byId[cid].path.slice(0, level - CL.level)) C.b2.learn(p, { node: id }); }
  const LS = C.content.linkSlots;
  if (LS && level >= LS.levels[0] && LS.suggested[build.id]) { p.build.links = [LS.suggested[build.id], null]; C.data.forget(p.id); }   // link slots: the suggested link
  if (p.known.includes(TAME_ID)) p.companion = { ...TAME_PET };   // taming slice 1: a Packfriend has bonded a wolf already
  C.stats.recalc(p); p.hp = p.hpMax; if (p.res.kind !== 'resolve') p.res.cur = p.res.max;
  p.bag.push({ item: 'honey_roll', qty: 20, uid: 900 });
  return pid;
}

/** One clear: { place, cls, build, level, cleared, minutes, deaths, xpKills, bosses: { id: s } }. */
export function clearRun(place, cls, level, { build = null, seed = 1, maxMin = 75, trace = false, depth = 0, withContent = null, probe = null, prep = null, until = null, species = null, links = LINKS_ENV, calling = CALLING_ENV } = {}) {   // wave 10 dtiers: depth; BACKLOG 219: prep, until
  // withContent: a test's own copy of the content (cap 40: qa/world/sealed_stacks.test.mjs plays the Stacks at 40 on a copy)
  if (species != null && !SPECIES_IDS.includes(species)) throw new Error(`no species ${species}`);
  const C1 = species ? spContent(withContent || content()) : withContent || content();   // species slice 1: the flag on, one people
  const C2 = links ? lkContent(C1) : C1;                                                 // skill link slots: the flag on
  const C0 = calling ? clContent(C2) : C2;                                               // Epithets: the flag on
  const w = createWorld({ seed: 7000 + seed, content: C0, day: 1 });
  const b = build || NAMED_ALL[cls][0];
  const pid = makeHero(w, { ...b, cls }, level, species);
  const p = w.get(pid);
  if (prep) prep(w, p);   // BACKLOG 219 (the Long Descent's class sample): the run hero's own gear instead of design gear
  const K = w.internals.combat;
  // into the hero's copy, at the entry
  if (depth > 0) { p.depths = { open: { [place]: depth }, runs: [], best: {}, coffer: null }; p.depthPick = { place, depth, candle: false }; }   // wave 10 dtiers: a depth run
  const zid = w.internals.dungeons.enter(p, place);
  const Z = C0.zones[zid];
  p.zone = zid; p.x = Z.arrival[0] * TILE + 128; p.y = (Z.arrival[1] + 1) * TILE - SUB;
  const R = { place, cls, build: b.id, level, cleared: false, minutes: 0, deaths: 0, xpKills: 0, bosses: {}, bossHp: {}, low: 100, resets: 0, deathResets: 0, bossTicks: 0, closeTicks: 0 };
  const last = C0.dungeons[place].last;
  // caveboss: a boss is a mob flagged `boss` or one the place's own data names (src/data/dungeons.js `bosses`): the caves'
  // Mother Mudge, Gutterwick and Hollowfang are only `elite` in src/data/mobs.js, so the low-boss switch, R.bosses and R.low skipped them
  const BOSS = new Set([...(C0.dungeons[place].bosses || []), ...Object.keys(C0.mobs).filter((t) => C0.mobs[t] && C0.mobs[t].boss)]);
  const isBoss = (m) => BOSS.has(m.template);
  const foesIn = () => w.state.ents.filter((e) => e.kind === 'mob' && e.zone === zid && !e.dead && e.faction === 'hostile');
  const groups = [...new Set(Z.spawns.map((s) => s.group))];
  let tgt = null, path = null, pathGoal = null, eating = 0, lastDeath = -1, bossStart = {}, pullAt = null, pullGroup = null;
  const scribeSt = { noBlink: -1 };   // scribebarrow: a refused Ellipsis waits 20 ticks
  let kite = null, kiteEnd = -999;   // wfcavebot: the Wayfinder's step-back { until, dir }
  const trapper = cls === 'wayfinder' && p.known.includes('wayfinder_briar_trap');   // wfcavebot: a build with Briar Trap (Falconer, Stormcaller)
  const myTraps = () => w.state.ents.filter((o) => o.kind === 'object' && o.owner === pid && o.obj && o.obj.def && o.obj.def.id === 'wayfinder_briar_trap' && !o.dead);
  const send = (cmd) => w.enqueue(pid, cmd);
  const moveTo = (gx, gy) => {
    const [sx, sy] = tileOf(p);
    if (!path || pathGoal !== `${gx},${gy}` || !path.length) { path = findPath(Z, sx, sy, gx, gy, 6000) || []; pathGoal = `${gx},${gy}`; }
    while (path.length && Math.abs(path[0][0] - sx) + Math.abs(path[0][1] - sy) === 0) path.shift();
    const [nx, ny] = path.length ? path[0] : [gx, gy];
    const cx = nx * TILE + 128, cy = (ny + 1) * TILE - SUB - 64;          // the middle of the tile (feet half a tile up)
    let dx = Math.sign(nx - sx), dy = Math.sign(ny - sy);
    if (!dx) dx = Math.abs(cx - p.x) > 2 * SUB ? Math.sign(cx - p.x) : 0;
    if (!dy) dy = Math.abs(cy - p.y) > 2 * SUB ? Math.sign(cy - p.y) : 0;
    if (nx === sx && ny === sy && path.length) path.shift();
    send({ t: 'move', dx, dy });
  };
  const stop = () => { if (p.mx || p.my) send({ t: 'move', dx: 0, dy: 0 }); };
  // a ground warning under me: the spot to step away from (a fixed circle or the boss's cone)
  function danger() {
    for (const m of foesIn()) {
      if (!m.cast) continue;
      const ab = C0.mobAbilities[m.cast.ability];
      if (!ab || !ab.area || !ab.telegraph) continue;
      const a = ab.area;
      const c = a.at === 'ground' && m.cast.at ? m.cast.at : a.at === 'self' ? { x: m.x, y: m.y } : null;
      if (!c) continue;
      const r = (a.radius || 32) + 14;
      if (Math.hypot(p.x - c.x, p.y - c.y) / SUB < r) return c;
    }
    // wave 10 dbosses: a boss's red slot (src/sim/boss_mech.js) is a ground warning of its own, read from the marks (px)
    const DG = w.internals.dungeons;
    for (const mk of DG && DG.bossMarks ? DG.bossMarks() : []) {
      if (mk.zone !== zid || (mk.kind !== 'red' && mk.kind !== 'ink')) continue;   // cap 40: the Blotter's ink pools are stepped out of too
      const ox = mk.x * SUB, oy = mk.y * SUB, dx = p.x - ox, dy = p.y - oy, d = Math.hypot(dx, dy) / SUB;
      if (mk.shape === 'circle' || mk.kind === 'ink') { if (d < mk.r + 14) return { x: ox, y: oy }; continue; }
      const cs = Math.cos(mk.dir), sn = Math.sin(mk.dir), along = (dx * cs + dy * sn) / SUB, across = (-dx * sn + dy * cs) / SUB;
      if (mk.shape === 'line' && along > -14 && along < mk.r + 14 && Math.abs(across) < mk.w / 2 + 14) return { x: ox + cs * along * SUB, y: oy + sn * along * SUB };
      if (mk.shape === 'cone' && d < mk.r + 14) return { x: ox, y: oy };
    }
    return null;
  }
  // a ground point the hero can see (a dash or a wall aimed into the rock is turned toward open floor)
  function openPoint(at) {
    const sees = (x, y) => losBetween(Z, p.x, p.y, x * SUB, y * SUB) && (Z.collision[Math.floor((y - 1) / 16)] || '')[Math.floor(x / 16)] === '.';
    if (sees(at.x, at.y)) return at;
    const px = p.x / SUB, py = p.y / SUB, r = Math.hypot(at.x - px, at.y - py) || 64, a0 = Math.atan2(at.y - py, at.x - px);
    for (let k = 1; k <= 8; k++) for (const sgn of [1, -1]) {
      const a = a0 + sgn * k * Math.PI / 8;
      for (const f of [1, 0.7, 0.45]) { const x = px + Math.cos(a) * r * f, y = py + Math.sin(a) * r * f; if (sees(x, y)) return { x, y }; }
    }
    return at;
  }
  // cap 40 (scribeunder): a boss reading me (src/sim/boss_mech.js `read`: the cast bar names me, and it lands only if it
  // can still see me) is hidden from behind the nearest stack or wall; the bot used to stand in it and eat a 4 s silence
  const readOf = (m) => { const f = (C0.bossFights || {})[m.template]; const mc = f && (f.mechs || []).find((x) => x.kind === 'read'); return mc ? mc.ability : null; };
  let cover = null;
  function hideFrom(m) {
    // the read is judged the tick after its cast bar ends: stay in cover a few ticks past it
    if (!m.cast || m.cast.target !== pid || m.cast.ability !== readOf(m)) return cover && cover.m === m && w.tick <= cover.end + 3 ? cover.at : null;
    if (cover && cover.cast === m.cast.startTick) { cover.end = m.cast.endTick; return cover.at; }
    const [sx, sy] = tileOf(p), seen = new Set([`${sx},${sy}`]), q = [[sx, sy, 0]];
    cover = { cast: m.cast.startTick, end: m.cast.endTick, m, at: null };
    while (q.length) {
      const [x, y, n] = q.shift();
      const cx = x * TILE + 128, cy = (y + 1) * TILE - SUB - 64;   // hidden across the whole tile, not only its middle
      if ([[0, 0], [80, 0], [-80, 0], [0, 56], [0, -80]].every(([ox, oy]) => !hasLos(Z, m, { x: cx + ox, y: cy + oy }))) { cover.at = [x, y]; break; }
      if (n >= 10) continue;
      for (const [vx, vy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const k = `${x + vx},${y + vy}`;
        if (!seen.has(k) && (Z.collision[y + vy] || '')[x + vx] === '.') { seen.add(k); q.push([x + vx, y + vy, n + 1]); }
      }
    }
    return cover.at;
  }
  // wfskirmbot: a leap whose line reaches the dungeon's exit is not offered to the class bot (leapReachesExit, top of file)
  const leapExits = (id) => !!LEAPS[id] && leapReachesExit(Z, p, p.target != null ? w.get(p.target) : null, LEAPS[id]);
  const view = (foes) => {
    const v = botView(w, p, foes);
    return { ...v, can: (id, m) => v.can(id, m) && !leapExits(id), ready: (id) => v.ready(id) && !leapExits(id) };
  };
  const engaged = () => foesIn().filter((m) => m.ai && m.ai.mode !== 'reset' && m.ai.mode !== 'idle' && ((m.threat && m.threat[pid] != null) || m.ai.target === pid));
  const end = maxMin * MIN;
  const wasReset = new Map();   // wfcavebot: a boss that goes into its leash reset (R.resets)
  let dodgeHome = null;   // dodgetie: where she stood when this fight began (in the Barrow and the Deep Halls, ties in the dodge below break toward it)
  const tieHome = place === 'barrow' || place === 'barrow_deep';   // deephallsdodgetie: the Deep Halls too (battlemenderresets A)
  const countResets = () => { for (const m of foesIn()) if (isBoss(m) && m.ai) { const r = m.ai.mode === 'reset'; if (r && !wasReset.get(m.id)) { if (p.dead) R.deathResets++; else R.resets++; } wasReset.set(m.id, r); } };
  while (w.tick < end) {
    countResets();
    if (trace && trace !== 3 && w.tick % 400 === 0) console.log(`t=${(w.tick / MIN).toFixed(1)} hp=${p.hp}/${p.hpMax} res=${Math.round(p.res.cur)} at=${tileOf(p)} fight=${engaged().map((m) => `${m.template}:${m.hp}/${m.hpMax}@${tileOf(m)}`).join(' ')} sit=${p.sitting}`);
    if (p.dead) { if (lastDeath !== w.tick) { R.deaths++; lastDeath = w.tick; if (trace) console.log(`DEATH t=${(w.tick / MIN).toFixed(1)} at ${tileOf(p)} by ${foesIn().filter((m) => m.ai && m.ai.target === pid).map((m) => `${m.template}:${m.hp}/${m.hpMax}`).join(' ')}`); } tgt = null; path = null; dodgeHome = null; w.step(); countResets(); while (p.dead && w.tick < end) { w.step(); countResets(); } continue; }
    const fight = engaged();
    if (fight.length) {
      eating = 0;
      if (!dodgeHome) dodgeHome = { x: p.x, y: p.y };
      const healerUp = fight.some((m) => m !== tgt && (C0.mobs[m.template].abilities || []).some((x) => (C0.mobAbilities[x.id] || {}).target === 'ally'));
      const bossLow = fight.some((m) => m !== tgt && isBoss(m) && m.hp < m.hpMax * 0.3);
      // barrowadds (backlog 94): a Wayfinder with no Briar Trap (the Grapple Skirmisher) turns to a dungeon boss's adds when
      // they come (the pick below puts adds first while the boss is above 30%). She kept shooting the boss she already had,
      // it died with its two adds at full health, and they killed her while low (Barrow @11: all 19 of her deaths over seeds
      // 1 to 60). Not the trap builds (they hold the adds; adds-first made the Falconer's Watchtower @19 bosses reset 3 -> 12)
      // and not a cave elite's litter (Mother Mudge's piglets: adds-first doubled the Stormcaller's Rootcellar @4 deaths)
      const addsUp = cls === 'wayfinder' && !trapper && tgt && isBoss(tgt) && (C0.mobs[tgt.template] || {}).boss && tgt.hp >= tgt.hpMax * 0.3 && fight.some((m) => m.bossAdd);
      if (!tgt || tgt.dead || !fight.includes(tgt) || ((healerUp || bossLow || addsUp) && w.tick % 10 === 0)) {
        // adds first (they hit soft), then the nearest
        // the boss once it is low; else whoever is hitting me (adds first: they hit soft), then the nearest
        const boss = fight.find((m) => isBoss(m) && m.hp < m.hpMax * 0.3);
        const healer = fight.find((m) => (C0.mobs[m.template].abilities || []).some((a) => (C0.mobAbilities[a.id] || {}).target === 'ally'));
        tgt = boss || healer || fight.slice().sort((a, b2) => (cls === 'scribe' && (heldByMe(a, pid) - heldByMe(b2, pid))) || ((b2.ai.target === pid) - (a.ai.target === pid)) || (!!b2.bossAdd - !!a.bossAdd) || dpx(a, p) - dpx(b2, p) || a.id - b2.id)[0];
        send({ t: 'target', id: tgt.id });
        if (!RANGED[cls] || cls === 'wayfinder' || (cls === 'mender' && b.melee)) send({ t: 'attack', id: tgt.id });   // mendermeleeswing: a melee Mender swings her rod (battlemenderkindle AT)
      }
      for (const m of fight) if (isBoss(m) && bossStart[m.template] == null) bossStart[m.template] = w.tick;
      if (fight.some((m) => isBoss(m))) R.low = Math.min(R.low, Math.round((100 * p.hp) / p.hpMax));   // the lowest health in a boss fight (%)
      // wfcavebot: boss-fight ticks, and those spent inside 2 tiles of the boss (the Wayfinder's close-range cut)
      { const bm = fight.find((m) => isBoss(m)); if (bm) { R.bossTicks++; if (dpx(bm, p) <= 32) R.closeTicks++; } }
      const d = danger();
      const reader = !d && fight.find((m) => hideFrom(m));
      if (reader) {
        const at = hideFrom(reader);
        if (hasLos(Z, reader, p) || tileOf(p).join() !== at.join()) moveTo(...at); else stop();
      } else if (d) {
        // step straight away from the warning's centre (a little sideways if that is a wall)
        let best = null, bd = -1, bh = Infinity;
        // wtsentineltie (backlog 137): at the Watchtower the same tie-break, but only while an engaged boss stands past half
        // its leash from home. A ranged hero's dodges drifted the Sentinel fight down the stair corridor to his 480 px leash,
        // so he reset (Tidehammer @19: 12 resets over seeds 1 to 60, 3 on seed 30). The tie-break the whole fight (dodgetie's
        // note below) costs deaths, so it waits for the boss to be half way out
        // wtwayfindertie (backlog 143): the Wayfinder is no longer left out: her Sentinel resets @19 8 -> 0, @20 7 -> 0 over
        // seeds 1 to 60 with deaths unchanged (a clamp on her tie point measured no effect on this tree and was removed)
        const tieNow = tieHome || (place === 'watchtower' && fight.some((m) => { if (!isBoss(m)) return false; const H = homeXY(m); return H && Math.hypot(m.x - H.x, m.y - H.y) / SUB > 0.5 * leashOf(C0, m); }));
        for (const [vx, vy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
          const [tx, ty] = tileOf({ x: p.x + vx * 2 * TILE, y: p.y + vy * 2 * TILE });
          const [ux, uy] = tileOf({ x: p.x + vx * TILE, y: p.y + vy * TILE });
          if ((Z.collision[ty] || '')[tx] !== '.' || (Z.collision[uy] || '')[ux] !== '.') continue;
          if (trapper && nearExit(Z, p.x + vx * 2 * TILE, p.y + vy * 2 * TILE)) continue;   // wfcavebot: a trapping Wayfinder holds the room, never dodges to the door
          const dd = Math.hypot(p.x + vx * 2 * TILE - d.x, p.y + vy * 2 * TILE - d.y);
          // dodgetie (backlog 103): in the Barrow, ways out equally far from the warning (one centred at her feet: the four
          // diagonals) break toward where she stood when the fight began. The first in the list, (1,1), won every such tie,
          // so each warning at her feet walked her 2 tiles south-east, and every class drifts the same way. Over seeds 1 to 60,
          // 15 builds, Barrow @11: 91 deaths -> 16 (Scribe Wordstorm 76 -> 9). Not the Watchtower: the same rule there took
          // @19 from 155 deaths to 333 (Stormcaller 15 -> 151, in the Sentinel and Captain fights), so it keeps the old pick
          const hd = tieNow ? Math.hypot(p.x + vx * 2 * TILE - dodgeHome.x, p.y + vy * 2 * TILE - dodgeHome.y) : 0;
          if (tieNow ? dd > bd + 1 || (dd > bd - 1 && hd < bh) : dd > bd) { bd = Math.max(bd, dd); best = [vx, vy]; bh = hd; }
        }
        if (best) send({ t: 'move', dx: best[0], dy: best[1] });
        if (trace === 3) console.log(`    t${w.tick} dodge ${best} me=${(p.x / 256).toFixed(1)},${(p.y / 256).toFixed(1)} c=${(d.x / 256).toFixed(1)},${(d.y / 256).toFixed(1)} mv=${p.mx},${p.my} sp=${p.moving}`);
      } else {
        const gap = dpx(tgt, p);
        const want = RANGED[cls] ? 100 : (cls === 'wayfinder' ? 28 : 30);
        const melee = !RANGED[cls] || (b.melee && cls === 'mender');
        // wfcavebot: the Wayfinder steps back from a held or slowed foe beside her (stepBackDir, top of file)
        let kiting = false;
        if (cls === 'wayfinder' && !p.cast) {
          const live = fight.filter((m) => !m.dead && m.ai && m.ai.mode !== 'reset');
          const close = live.filter((m) => dpx(m, p) <= 40);
          const near = close.slice().sort((a, b2) => dpx(a, p) - dpx(b2, p))[0];
          if (kite && (kite.until <= w.tick || !close.length || close.every((m) => dpx(m, p) >= KITE_GAP))) { kite = null; kiteEnd = w.tick; }
          // wickwright (backlog 95): no step-back from a caster (its spells reach 7 tiles, so the gap buys nothing). Stepping
          // back from the slowed Watch Wickwright walked her into the room's corner, where she could not dodge Wick Flare
          // (Stormcaller @19: 14 deaths to it over 30 seeds, base 7)
          const casterMob = (m) => [].concat((C0.mobs[m.template] || {}).kind || []).includes('caster');
          if (!kite && near && !close.some(casterMob)) {
            const held = close.every(heldW), hurt = p.hp / p.hpMax < 0.75 && close.some((m) => !heldW(m)) && close.every((m) => heldW(m) || slowedW(m)) && w.tick - kiteEnd > 40;
            if (held || hurt) { const dir = stepBackDir(Z, w.content, p, close, live, tgt); if (dir) kite = { until: w.tick + KITE_TICKS, dir }; }
          }
          if (kite) {
            const dir = stepBackDir(Z, w.content, p, close.length ? close : [tgt], live, tgt);
            if (dir) { kiting = true; kite.dir = dir; send({ t: 'move', dx: dir[0], dy: dir[1] }); } else { kite = null; kiteEnd = w.tick; }
          }
          // a free foe standing still in a long plain cast (Mudge's Wallow) while she is out of its melee reach counts the
          // cast as "stuck" (src/sim/ai.js cannotReach: 3 s without moving) and evades at the cast's end: walk back into
          // its reach before then (a cast with a ground warning is handled by the dodge above).
          // skirmbarrow: not a cast aimed at her (a Barrow Shade's 2 s Chilling Touch): its bolt already reaches her, and
          // walking at it every tick kept her moving, so she never cast (Grapple Skirmisher @11: 12 of 21 deaths, Focus at 100)
          const caster = !kiting && live.find((m) => m.cast && m.cast.target !== pid && !heldW(m) && dpx(m, p) > REACH_IN && !((C0.mobAbilities[m.cast.ability] || {}).area));
          if (caster) { kite = null; kiting = true; moveTo(...tileOf(caster)); if (dpx(caster, p) <= REACH_IN + 8) send({ t: 'move', dx: Math.sign(caster.x - p.x), dy: Math.sign(caster.y - p.y) }); }
        }
        // wfcavebot: Briar Trap at her feet when a free foe is on her and none of her traps is down (a held foe is then
        // stepped back from, above; a trap of hers left at an earlier pull does not count); builds2 `classFight` lays it the same way
        let trapped = false;
        if (cls === 'wayfinder' && !kiting && !p.cast && w.tick >= p.gcdUntil) {
          const v = view(fight);
          if (v.can('wayfinder_briar_trap') && v.near(40).some((m) => !heldW(m)) && !myTraps().some((o) => dpx(o, p) <= 40)) {
            const ground = w.internals.data.ability(p, 'wayfinder_briar_trap').target === 'ground';
            if (!ground || v.can('wayfinder_briar_trap', tgt)) { stop(); send({ t: 'cast', ability: 'wayfinder_briar_trap', ...(ground ? { target: tgt.id } : {}) }); trapped = true; }
          }
        }
        const away = cls === 'scribe' ? duelistPullStep(Z, C0, p, b, fight, foesIn().filter((m) => !fight.includes(m)), w.tick) : null;   // duelistpull
        if (kiting || trapped) void 0;
        else if (away) send({ t: 'move', dx: away[0], dy: away[1] });
        else if (melee ? gap > 34 : gap > want + 20) moveTo(...tileOf(tgt));
        else stop();
        // ... and she keeps the Focus for it: a shot that would leave her under the trap's cost when it is nearly ready waits
        const trapSoon = cls === 'wayfinder' && p.known.includes('wayfinder_briar_trap') && (p.cd.wayfinder_briar_trap || 0) - w.tick < 40
          && p.res.cur < 20 + 25 && fight.some((m) => dpx(m, p) <= 40 && !heldW(m)) && !myTraps().some((o) => dpx(o, p) <= 40);
        if (!kiting && !trapped && !trapSoon && !p.cast && w.tick >= p.gcdUntil && !(p.mx || p.my)) {
          const pick = cls === 'mender' ? MENDER_BOT(w, p, tgt, fight, b)
            : cls === 'scribe' ? scribeDungeonPick(w, Z, C0, p, tgt, view(fight), b, fight, foesIn().filter((m) => !fight.includes(m)), scribeSt)   // scribebarrow
            : BOTS2[cls](w, p, tgt, view(fight), b);
          if (pick && pick.at && pick.ab !== SCRIBE_BLINK) pick.at = openPoint(pick.at);
          if (pick) send({ t: 'cast', ability: pick.ab, ...(pick.target ? { target: pick.target.id } : {}), ...(pick.at ? { at: pick.at } : {}) });
          if (trace === 2) console.log(`   ${w.tick} pick ${pick && pick.ab} gap=${dpx(tgt, p).toFixed(0)} hp=${p.hp}`);
        } else if (trace === 2) console.log(`   ${w.tick} busy cast=${p.cast && p.cast.ability} gcd=${p.gcdUntil - w.tick} mv=${p.mx},${p.my} gap=${dpx(tgt, p).toFixed(0)} hp=${p.hp}`);
      }
      const ev = w.step();
      if (probe) probe(w, p, fight, ev);   // wfcavebot: a measuring hook (qa scratch scripts), never changes play
      if (trace === 3) for (const e of ev) {
        if (e.type === 'damage' && e.dst === pid && e.amount > 0) console.log(`    t${w.tick} hit ${e.amount} by ${(w.get(e.src) || {}).template || e.src} ${e.ability || 'swing'} hp=${p.hp} at=${tileOf(p)}`);
        if (e.type === 'cast_start' && e.src !== pid && /reeve|tally|bell|wick|captain|watch_hammer/.test(e.ability)) console.log(`    t${w.tick} BOSSCAST ${e.ability} ticks=${e.castTicks} dist=${dpx(w.get(e.src), p).toFixed(0)} me=${tileOf(p)} danger=${!!danger()}`);
        if (e.type === 'cast_start' && e.src === pid) console.log(`    t${w.tick} cast ${e.ability} tgt=${(w.get(e.target) || {}).template}`);
        if (e.type === 'boss' || e.type === 'evade') console.log(`    t${w.tick} ${e.type} ${e.kind || ''} ${(w.get(e.id) || {}).template}`);
      }
      if (trace === 2) for (const e of ev) if ((e.src === pid || e.id === pid) && /cast_stop|cast_fail|interrupt|damage|miss|immune|proj/.test(e.type)) console.log('    ev', JSON.stringify(e));
      for (const e of ev) {
        if (e.type === 'xp' && e.id === pid && e.source === 'kill') R.xpKills += e.amount;
        if (e.type === 'cast_fail' && e.src === pid && e.ability === SCRIBE_BLINK) scribeSt.noBlink = w.tick + 20;   // scribebarrow
        if (e.type === 'death' || e.type === 'die') void 0;
      }
      for (const m of Object.keys(bossStart)) { const ent = w.state.ents.find((e) => e.zone === zid && e.template === m); if (ent && ent.dead && R.bosses[m] == null) R.bosses[m] = +((w.tick - bossStart[m]) / 20).toFixed(1); }
      continue;
    }
    tgt = null; dodgeHome = null;
    if (Object.keys(bossStart).length) for (const m of Object.keys(bossStart)) { const ent = w.state.ents.find((e) => e.zone === zid && e.template === m); if (ent && !ent.dead && R.bosses[m] == null) delete bossStart[m]; }
    const lastBoss = w.state.ents.find((e) => e.zone === zid && e.template === last);
    if (lastBoss && lastBoss.dead) { R.cleared = true; break; }
    if (until && until(w, zid)) { R.cleared = true; break; }   // BACKLOG 219: a place with no last boss (a Long Descent floor) is clear when its foes are
    // careful play: eat and sit to full between pulls
    const hpF = p.hp / p.hpMax, resF = p.res.kind === 'mana' ? p.res.cur / p.res.max : 1;
    if ((hpF < 0.95 || resF < 0.9) && p.inCombat) { stop(); w.step(); continue; }   // wait for the fight to end, then rest
    if ((hpF < 0.95 || resF < 0.9) && !p.inCombat) {
      stop();
      if (!p.sitting) {
        if (hpF < 0.8 && w.tick - eating > 400) { send({ t: 'use_item', item: 'honey_roll' }); eating = w.tick; }
        else send({ t: 'sit' });
      }
      w.step();
      continue;
    }
    // wordstormwt20 (BACKLOG 146, row 88 rewritecomeback): a foe the Scribe Rewrote is not hostile, so it is not in the
    // fight list, and once its packmates died she walked on to the next pack. The charmed foe follows her and goes for the
    // nearest foe of its old side (src/sim/ai.js charmed), so it pulled that pack, then turned on her at 80% when the 12 s
    // charm ended: three foes on her (Wordstorm Watchtower @20: 3 deaths on seeds 7, 19, 51). She rests, then waits for
    // the charm to end before the next pull, as a player would
    if (cls === 'scribe' && w.state.ents.some((e) => e.kind === 'mob' && e.zone === zid && !e.dead && e.charmedBy === pid)) { stop(); w.step(); continue; }
    // the pre-pull: pets, toggles, stealth (out of combat), then walk to the next living pack in the authored order
    const g = groups.find((gr) => foesIn().some((m) => m.spawn.group === gr));
    if (!g) { w.step(); continue; }
    const mates = foesIn().filter((m) => m.spawn.group === g);
    const near = mates.slice().sort((a, b2) => dpx(a, p) - dpx(b2, p))[0];
    if (pullAt == null || pullGroup !== g) { pullAt = w.tick; pullGroup = g; }
    // skirmbarrow: the Wayfinder waits for the gallery patrol too, at the Watchtower only (at the Barrow the Long Hall patrol of
    // wethers ping-pongs beside the first packs, and waiting there let it walk into her: done/skirmbarrow.md, Follow-up)
    if ((cls === 'scribe' || (cls === 'wayfinder' && place === 'watchtower')) && scribeWaitsForPatrol(foesIn(), g, near, p, w.tick - pullAt)) { stop(); w.step(); continue; }   // duelistwt19
    const basic ={ scribe: 'scribe_inkbolt', mender: 'mender_kindle', wayfinder: 'wayfinder_quick_shot' }[cls];
    if (RANGED[cls] && w.tick - pullAt > 80 && dpx(near, p) < 110 && hasLos(Z, p, near) && !p.cast && w.tick >= p.gcdUntil) {
      stop(); send({ t: 'target', id: near.id }); send({ t: 'cast', ability: basic, target: near.id }); w.step(); continue;   // a pull that will not go: the plain bolt
    }
    if (dpx(near, p) < (RANGED[cls] ? 100 : 24) && hasLos(Z, p, near)) {
      stop();
      botPrepare(w, pid, p, cls);
      send({ t: 'target', id: near.id });
      if (RANGED[cls]) {
        if (cls === 'mender' && b.melee) send({ t: 'attack', id: near.id });   // mendermeleeswing: the pull starts her swing too (battlemenderkindle AT)
        const pick = cls === 'mender' ? MENDER_BOT(w, p, near, mates, b) : BOTS2[cls](w, p, near, view(mates), b);
        if (pick && !p.cast && w.tick >= p.gcdUntil) send({ t: 'cast', ability: pick.ab, ...(pick.target ? { target: pick.target.id } : {}), ...(pick.at ? { at: pick.at } : {}) });
      } else send({ t: 'attack', id: near.id });
      w.step();
      continue;
    }
    moveTo(...tileOf(near));
    if (trace && w.tick % 400 === 1) console.log(`  walk to ${g} ${near.template}@${tileOf(near)} mode=${near.ai.mode} path=${path && path.length} mv=${p.mx},${p.my}`);
    w.step();
  }
  R.minutes = +(w.tick / MIN).toFixed(1);
  for (const m of C0.dungeons[place].bosses) { const e = w.state.ents.find((x) => x.zone === zid && x.template === m); if (e) R.bossHp[m] = e.hpMax; }
  return R;
}

// gatebuilds (BACKLOG 98): each named build's own death limit per run at each gate cell. How they were chosen: every one of
// the 15 builds played seeds 1 to 60 at all 8 cells on this tree (gatebuilds worktree off dodgetie 3fd800a, 7,200 runs,
// D:\LQOnline\gatebuilds\runs\base\); the limit is the worst run seen there, capped at the suite's 2 (a limit is never set
// above 2 to fit a build). Unlisted builds at a listed cell never died in those 60 seeds: limit 0. A build whose worst run
// was over 2 (Scribe Wordstorm, BACKLOG 88; then also the Scribe Duelist at Tarn Hollow) keeps 2 and fails on those seeds: a bug,
// listed in done/gatebuilds.md, not a looser limit. A cell not in the table (--place elsewhere) keeps the old 2.
// duelistpull (backlog 125): the Duelist's Tarn Hollow limit is 1 since duelistPullStep (seeds 1 to 60: 53 deaths, worst run
// 2 -> 14, worst run 1; wider, seeds 61 to 180: worst run 2, on seed 129 only).
export const GATE_LIMITS = {
  'barrow@11': { ellipsis_duelist: 1, wordstorm: 1, grapple_skirmisher: 1 },
  'watchtower@19': { night_letter: 2, fan_dancer: 1, venom_knife: 1, tidehammer: 1, ellipsis_duelist: 1, wordstorm: 2, forge_reaver: 1, stormcaller: 1, grapple_skirmisher: 2 },
  'watchtower@20': { night_letter: 1, fan_dancer: 1, venom_knife: 1, ellipsis_duelist: 1, wordstorm: 2 },
  'rootcellar@5': { stormcaller: 1, grapple_skirmisher: 1 },
  'smugglers_cut@8': { grapple_skirmisher: 1 },
  'tarn_hollow@15': { ellipsis_duelist: 1, wordstorm: 2, falconer: 1, stormcaller: 1, grapple_skirmisher: 2 },
  'barrow_deep@28': { ellipsis_duelist: 1, wordstorm: 2, falconer: 1 },
  'barrow_deep@30': { ellipsis_duelist: 1, wordstorm: 1 },
};
/** The most deaths one run of `build` (an id) may take at `place` @ `level` and still pass the gate. */
export function gateLimit(place, level, cls, build, { strict = false } = {}) {
  const cell = GATE_LIMITS[`${place}@${level}`];
  if (!cell) { if (strict) throw new Error(`no gate limits for ${place}@${level}`); return 2; }
  const b = typeof build === 'string' ? build : build && build.id;
  if (strict && !(NAMED_ALL[cls] || []).some((x) => x.id === b)) throw new Error(`${b} is not a ${cls} build`);
  return Math.min(2, cell[b] || 0);
}

// gateresets (BACKLOG 122): a run also fails the gate if a boss reset on the hero more than RESET_LIMIT times while the hero
// was alive (R.resets; R.deathResets stays out, a death is already counted). One flat limit for every build and cell, chosen
// from gatebuilds' 7,200 base runs (done/battlemenderresets.md): 0 resets in 7,122, at most 2 everywhere outside the Battle
// Mender's Deep Halls drift (fixed by deephallsdodgetie) and one run of the Mender Tidehammer at the Watchtower @19 (seed 30, 3).
export const RESET_LIMIT = 2;
/** Why one run fails the gate, '' when it passes: not cleared, deaths over its build's limit, or boss resets while alive over RESET_LIMIT. */
export function gateFailure(r, { depth = 0 } = {}) {
  const lim = depth > 0 ? 2 : gateLimit(r.place, r.level, r.cls, r.build);   // a depth run keeps the old 2
  const why = [];
  if (!r.cleared) why.push('not cleared');
  if (r.deaths > lim) why.push(`deaths ${r.deaths} (limit ${lim})`);
  if ((r.resets || 0) > RESET_LIMIT) why.push(`resets ${r.resets} (limit ${RESET_LIMIT})`);
  return why.join(', ');
}
/** The GATE_FAILED_BUILDS entries for `rows`: one per failing build and cell, `cls/build@placeLevel`, with the reset count of
 *  each run that failed on resets (`resets 3 seed 30`; the seed when the row has one). */
export function gateFailedBuilds(rows, opts = {}) {
  const byKey = new Map();
  for (const r of rows) {
    if (!gateFailure(r, opts)) continue;
    const k = `${r.cls}/${r.build}@${r.place}${r.level}`;
    if (!byKey.has(k)) byKey.set(k, []);
    if ((r.resets || 0) > RESET_LIMIT) byKey.get(k).push(`resets ${r.resets}${r.seed != null ? ` seed ${r.seed}` : ''}`);
  }
  return [...byKey].map(([k, rs]) => (rs.length ? `${k} (${rs.join('; ')})` : k));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const arg = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
  const classes = arg('--cls', 'warden,mender,scribe,wayfinder,inkblade').split(',');
  const cells = args.includes('--place')
    ? [[arg('--place'), Number(arg('--level', 11))]]
    : [['barrow', 11], ['watchtower', 19], ['watchtower', 20], ['rootcellar', 5], ['smugglers_cut', 8], ['tarn_hollow', 15], ['barrow_deep', 28], ['barrow_deep', 30]];
  const seeds = Number(arg('--seeds', 1));
  const allBuilds = arg('--builds', 'all') !== 'first';   // gatebuilds: every named build by default (--builds first = the old gate)
  const rows = [];
  const t0 = Date.now();
  for (const [place, level] of cells) for (const cls of classes) for (const b of allBuilds ? NAMED_ALL[cls] : [NAMED_ALL[cls][0]]) for (let s = 1; s <= seeds; s++) {
    const r = clearRun(place, cls, level, { build: b, seed: s, trace: args.includes('--trace2') ? 2 : args.includes('--trace'), depth: Number(arg('--depth', 0)), species: arg('--species', null) });   // wave 10 dtiers: --depth; species slice 1: --species <id>
    r.seed = s;   // gateresets: GATE_FAILED_BUILDS names the seed of a run over the reset limit
    rows.push(r);
    console.log(`| ${place} | ${level} | ${cls} | ${r.build} | ${r.cleared ? 'yes' : 'NO'} | ${r.minutes} | ${r.deaths} | ${r.low}% | ${r.xpKills} | ${Object.entries(r.bosses).map(([k, v]) => `${k} ${v}s`).join(', ')} |`);
  }
  const hp = rows[0] ? rows[0].bossHp : {};
  console.log(`boss hp: ${JSON.stringify(Object.fromEntries(rows.filter((r, i, a) => a.findIndex((x) => x.place === r.place && x.level === r.level) === i).map((r) => [`${r.place}@${r.level}`, r.bossHp])))}`);
  void hp;
  // gatebuilds: each run is held to its own build's limit at that cell (gateLimit), never above the suite's 2;
  // gateresets: and to at most RESET_LIMIT boss resets while alive (gateFailure)
  const gopts = { depth: Number(arg('--depth', 0)) };
  const okRow = (r) => !gateFailure(r, gopts);
  const ok = rows.filter(okRow).length;
  const failed = gateFailedBuilds(rows, gopts);
  console.log(`${rows.length} runs in ${Date.now() - t0} ms`);
  // gatebuilds: the Scribe Wordstorm on its own line (BACKLOG 88 rewritecomeback), per cell: deaths, worst run, runs over its limit
  const ws = rows.filter((r) => r.cls === 'scribe' && r.build === 'wordstorm');
  if (ws.length) {
    const byCell = {};
    for (const r of ws) (byCell[`${r.place}@${r.level}`] ||= []).push(r);
    console.log(`WORDSTORM (BACKLOG 88): ${Object.entries(byCell).map(([k, rs]) => `${k} deaths=${rs.reduce((a, r) => a + r.deaths, 0)}/${rs.length} max=${Math.max(...rs.map((r) => r.deaths))} over=${rs.filter((r) => !okRow(r)).length}`).join('; ')}`);
  }
  if (failed.length) console.log(`GATE_FAILED_BUILDS: ${failed.join(', ')}`);
  console.log(`DUNGEON_BOT_DONE: runs=${rows.length} cleared=${rows.filter((r) => r.cleared).length} max_deaths=${Math.max(0, ...rows.map((r) => r.deaths))} gate=${ok === rows.length ? 'pass' : 'FAIL'}`);
  process.exitCode = ok === rows.length ? 0 : 1;
}
