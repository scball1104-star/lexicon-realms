// The questing bot: plays one character through the real content from level 1, using only the public command API
// (world.enqueue). It READS the world the way the screen shows it (the player entity, the mobs and npcs around it,
// the quest tracker / npc markers the HUD shows, the bag and equip views of the snapshot HUD block) and never writes
// state. Watchers (invariants) run beside it and record anything that looks wrong.
//
//   const bot = createBot({ world, content, cls, seed, name, log })
//   bot.tick(events)          call once per world.step() with that step's events (before the next step)
//   bot.report()              the run log (plain JSON)
import { createNav, tileOfSub, T } from './nav.mjs';
import { createRng } from '../../../src/sim/rng.js';
import { losBetween } from '../../../src/sim/los.js';
import { boxTiles } from '../../../src/sim/collision.js';
import { bagCapacity } from '../../../src/sim/loot.js';
import { BOTS2, MENDER_BOT, botView } from '../../sim/builds2.mjs';
import { rootAt } from '../../../src/data/realm_cycles.js';
/** the feet box overlaps a wall or water cell (ledges are fine: you stand on them while hopping down) */
function boxHitsSolid(Z, x, y) {
  const [a0, b0, a1, b1] = boxTiles(x, y);
  for (let ty = b0; ty <= b1; ty++) for (let tx = a0; tx <= a1; tx++) { const c = tx < 0 || ty < 0 || tx >= Z.w || ty >= Z.h ? '#' : Z.collision[ty][tx]; if (c === '#' || c === '~') return true; }
  return false;
}

const SUB = 16, TILE = 256;
const MIN = 1200;                       // ticks per sim minute
const ARMOR_CAN = { plate: ['plate', 'mail', 'leather', 'cloth'], mail: ['mail', 'leather', 'cloth'], leather: ['leather', 'cloth'], cloth: ['cloth'] };
export const TALENT_BRANCH = { warden: 'oathblade', mender: 'kindling', scribe: 'quill', wayfinder: 'fletch', inkblade: 'edge' };
const RANGE = { warden: 28, inkblade: 28, mender: 110, scribe: 120, wayfinder: 120 };
const VENDORS_POTION = ['pell', 'penny', 'tamsin'];
const dpx = (a, b) => Math.hypot((a.x - b.x) / SUB, (a.y - b.y) / SUB);
// a party's copy of a dungeon or cave is the zone '<place>#<key>' (src/data/maps/copies.js): goals name the place
const zb = (z) => (typeof z === 'string' ? z.split('#')[0] : z);
const feetPx = (e) => [e.x / SUB, e.y / SUB];

/**
 * botstuck pursuit clock, one fight() call (pursuitreset 2026-12-08, backlog 62). Returns { pursuit, flag }: flag is true when
 * fight() has walked up to the same foe for 45 s, out of combat, with no damage on it. The clock restarts when the foe
 * changes, takes damage, I am in combat, or fight() was not called on it for over 2 s. That last rule is the fix: a foe is
 * killed, respawns later with the SAME entity id and full hp, and the old record (since = the kill) made the first fight()
 * of the next walk-up flag it at once (greycourier: lh_courier:366, :339, lh_grub:373 in bots150). A real walk-up calls
 * fight() every tick, so a foe that cannot be reached is still flagged after 45 s.
 */
export function pursuitStep(pursuit, t, inCombat, tick) {
  if (!pursuit || pursuit.id !== t.id || t.hp < pursuit.hp || inCombat || tick - pursuit.last > 2 * 20) return { pursuit: { id: t.id, since: tick, hp: t.hp, last: tick }, flag: false };
  if (tick - pursuit.since > 45 * 20) return { pursuit: null, flag: true };
  pursuit.last = tick;
  return { pursuit, flag: false };
}

/**
 * The committed hunt target (huntpingpong 2026-12-13, backlog 130, covers 107 stickytarget). grind() and hunt() keep the foe
 * fight() is already walking up to (the pursuit record, fed within the last 2 s) before pickMob re-ranks, while it is alive,
 * hostile, in my zone, one of the goal's templates, not set aside, not tagged by someone else, not evading home, and closer
 * than HUNT_KEEP_PX. A fight starts under 400 px (hunt) or 300 px (grind) and is dropped only past 440: a hysteresis band.
 * Before, the choice was re-made every tick, and two first steps that cross the line in opposite directions flipped the bot
 * between "fight it" and "walk to the camp spot" for 45 s, then logged unhittable_mob on a foe that was never out of reach:
 * kt_watch_lamp:681 at 390 to 397 px (ktrespawn bug 4) and fm_eraser:820, where pickMob's nearest-6 window let a foe past
 * the fight radius win for a tick (fmbugs 106). A real player keeps walking at the foe they picked.
 */
export const HUNT_KEEP_PX = 440;
export function keptHuntTarget(pursuit, m, tick, o) {
  if (!pursuit || !m || pursuit.id !== m.id || tick - pursuit.last > 2 * 20) return false;
  if (m.dead || m.kind !== 'mob' || m.faction !== 'hostile' || m.zone !== o.zone || !o.templates.includes(m.template)) return false;
  if ((o.blacklistUntil || 0) > tick || (m.tagger && m.tagger !== o.me) || (m.ai && m.ai.mode === 'reset')) return false;
  return o.distPx < HUNT_KEEP_PX;
}

/**
 * The longest a dead mob may stay down by design, in seconds (rarerespawn 2026-12-09, backlog 80). A rare's respawn is a
 * random time in its content.rares window (src/data/rares.js RARE_RUNTIME and the band/realm copies, rolled in
 * src/sim/worldlife.js rareRoll), so the bound is the TOP of that window. bots150 night 2 flagged 28 rares at
 * 1800 s + grace because the rare mob def's `respawn` is the window's low end. Every other mob keeps the old rule.
 */
export function respawnBoundSec(C, e) {
  const rw = C.rares && C.rares[e.template] && C.rares[e.template].respawn;
  if (Array.isArray(rw) && rw.length === 2) return rw[1];
  const t = (C.mobs && C.mobs[e.template]) || {};
  return e.spawn.respawn ?? t.respawn ?? (t.elite ? 360 : t.kind === 'weak' ? 60 : 90);
}

/**
 * The death record's killer (rarerespawn 2026-12-09, backlog 80): the death event's killer entity, else the source of the
 * last damage I took (lastDmg.src, a template) if it landed in the last 5 s before `tick`. bots150 had deaths with killer
 * null while lastDmg.src named the foe (every one at ago 0).
 */
export function deathKiller(killerEnt, lastDmg, tick) {
  if (killerEnt) return { killer: killerEnt.template, killerLevel: killerEnt.level };
  if (lastDmg && lastDmg.src && tick - lastDmg.tick <= 5 * 20) return { killer: lastDmg.src, killerLevel: lastDmg.level ?? null };
  return { killer: null, killerLevel: null };
}

/**
 * The "push on into the join" step of walkTo (midjoin 2026-12-13, backlog 131): the route ended on its last cell and the
 * join did not fire. A join on a map edge pushes off that edge, as before. A mid-map join (world [156,14..16] to the
 * Terrace and 18 others) used to get (0,0) here, and the bot stood one cell short for 4.8 sim minutes until the goal gave
 * up (ktrespawn bug 3, Warden s3 at world [156,17]). Now it pushes toward the nearest cell of the join rect (feet tile,
 * the sim's own floor((y - 1) / 256)), and when the feet are already inside it, in the join's own `dir`.
 */
const JOIN_DIRV = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
export function joinPush(j, Z, sx, sy) {
  const ex = j.x === 0 ? -1 : j.x >= Z.w - 1 ? 1 : 0, ey = j.y === 0 ? -1 : j.y >= Z.h - 1 ? 1 : 0;
  if (ex || ey) return [ex, ey];
  const nx = Math.min(Math.max(sx, j.x), j.x + j.w - 1), ny = Math.min(Math.max(sy, j.y), j.y + j.h - 1);
  const dx = Math.sign(nx - sx), dy = Math.sign(ny - sy);
  if (dx || dy) return [dx, dy];
  return JOIN_DIRV[j.dir] || [0, 0];
}

/** inkedretry: nothing left to do at a survey mark: this hero inked it and no quest still needs its note (margin_ink.js interact) */
export const markSpent = (p, mark, needsNote) => !!mark && (p.margin || []).includes(mark) && !needsNote;
export function createBot({ world: w, content, cls, seed = 1, name = 'Bot', spec = null, opts = {} }) {
  const C = content;
  const nav = createNav(C);
  const rng = createRng(seed * 7919 + 13);
  // bot2 2026-12-02 (rcbots punch 3, 5 to 8): the bot buys and rides mounts, leaves an area after 2 deaths there, carries
  // and drinks potions, backs off when it is dry or held in a fight it cannot touch, and treats a shut root knot as a wall.
  // opts.legacy (or QA_BOT_LEGACY=1) turns all five off, so a "before" run can share the tree and the PC.
  const NEW = !(opts.legacy ?? (typeof process !== 'undefined' && process.env && process.env.QA_BOT_LEGACY === '1'));
  // A band start (qa/rc/bandrun.mjs: a hero made at level L, newHero false, no bag) is a player who got there: it already owns
  // the mounts its level allows (a 30 rides the Stag it bought at 20) and carries 10 potions (5 ethers too for a mana class).
  if (NEW && spec && spec.newHero === false && (spec.level || 1) > 1 && !opts.noBandKit) {
    const L = spec.level, M = C.mounts;
    const extra = {};
    if (!spec.mounts && M) extra.mounts = M.shop.filter((k) => M.kinds[k].level <= L && M.kinds[k].price > 0);
    if (!spec.bag) {
      const mana = ((C.classes[cls] || {}).resource || {}).kind === 'mana';
      extra.bag = [{ item: L >= 8 ? 'hi_potion' : 'potion', qty: 10 }, ...(mana ? [{ item: L >= 8 ? 'hi_ether' : 'ether', qty: 5 }] : [])];
    }
    spec = { ...spec, ...extra };
  }
  const id = spec ? w.addPlayer(spec) : w.addPlayer({ name, cls, look: seed % 3 });
  const me = () => w.get(id);
  // routes only over joins the hero may take: a start realm's ride out (join.needs) opens once its quest is done
  const doneQ = () => (me() && me().questsDone) || [];
  const navRoute = (a, b) => nav.zoneRoute(a, b, doneQ());
  const now = () => w.tick;
  const simMin = () => +(now() / MIN).toFixed(2);
  const clsDef = C.classes[cls];
  const cg = (C.classGear || {})[cls] || { weapons: clsDef.weapons, armor: clsDef.armor };
  const stopAt = opts.stopLevel || 10;
  // Builds 2 (on for every class since 2026-11-19): the hero spends its points on its leaning's path (the talents
  // screen's "Spend suggested"), takes the leaning's skill picks and signatures, and fights with the played-well class bot
  // of qa/sim/builds2.mjs (the same one the build gate and the dungeon bot use). Before cap 30 the questbot sent the old
  // learn_talent and trainer commands, which a Builds 2 hero refuses: it fought to the end with its two level 1 skills.
  const B2 = (C.builds2 && C.builds2.classes && C.builds2.classes[cls]) || null;
  const leaning = B2 ? (B2.builds.find((b) => b.id === (opts.build || B2.defaultBuild)) || B2.builds[0]) : null;
  if (leaning) leaning.cls = cls;

  // ---------------------------------------------------------------- run log
  const R = {
    cls, seed, name, startTick: now(),
    levels: [{ level: 1, min: 0 }], deaths: [], gold: [], trainer: [], quests: {}, stuck: [], errors: [], violations: [],
    counters: { castFail: {}, reject: {}, invFail: {}, trainFail: {}, talentFail: {}, b2Fail: {}, interactFail: {}, xpBy: {}, xpByLevel: {}, kills: {}, navStuck: 0, potions: 0, sold: 0, soldGold: 0, bought: {}, equips: 0, sits: 0, restSec: 0, zoneMin: {},
      // bot2: mounts bought and summoned, mount fails by reason, back-offs, areas left after 2 deaths, routes re-planned round a shut knot
      mountBuy: {}, mountUp: 0, mountFail: {}, backoff: 0, backoffWhy: {}, areaLeft: 0, knotReplan: 0, restock: 0, dangerFallback: 0 },
    goldBy: { loot: 0, quest: 0, sell: 0, spentTrain: 0, spentBuy: 0 },
    talents: [], goalsLog: [], done: false, reason: null, endMin: null,
    // fix pass 1: every kill timed FROM THE PULL (the foe's first threat on the bot, or the bot's first hit, whichever
    // came first) and from the first hit, with the bot's level, so pacing is read the way a player feels it
    kills: [],
  };
  const pullAt = new Map(), hitAt = new Map();
  const viol = (kind, detail) => {
    const key = kind + ':' + (detail.key || '');
    if (!R._vkeys) R._vkeys = new Set();
    if (R._vkeys.has(key)) return;
    R._vkeys.add(key);
    R.violations.push({ min: simMin(), ...detail, kind });
  };
  const inc = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };

  // ---------------------------------------------------------------- reading the screen
  let hudCache = null, hudTick = -1;
  function hud() {
    if (hudTick !== now()) { const s = w.snapshot(); hudCache = s.hud[id]; hudTick = now(); }
    return hudCache;
  }
  const ents = () => w.state.ents;
  const npcEnt = (tpl) => ents().find((e) => e.kind === 'npc' && e.template === tpl && !e.escort);
  const isHostileMob = (m) => m.kind === 'mob' && !m.dead && m.faction === 'hostile';
  const hasAura = (u, auraId, src) => (u.auras || []).some((a) => a.id === auraId && (src == null || a.src === src));
  const cdReady = (abId) => ((me().cd || {})[abId] || 0) <= now();
  const knows = (abId) => (me().known || []).includes(abId);
  const resCur = () => (me().res ? me().res.cur : 0);
  const resFrac = () => (me().res && me().res.max ? me().res.cur / me().res.max : 1);
  const hpFrac = () => me().hp / me().hpMax;
  const usesMana = () => me().res && me().res.kind === 'mana';
  const abCost = (abId) => {
    const ab = C.abilities[abId]; if (!ab || !ab.cost) return 0;
    const c = Array.isArray(ab.cost) ? ab.cost[0] : ab.cost;
    const a = c.amount;
    if (typeof a === 'number') return a;
    if (a && a.base != null) return a.base + (a.perLevel || 0) * me().level;
    if (a && a.pctBase) return a.pctBase * (me().res ? me().res.max : 100);
    return 0;
  };

  // ---------------------------------------------------------------- held keys (move / stop), like a player
  let held = [0, 0];
  function hold(dx, dy) {
    if (held[0] === dx && held[1] === dy) return;
    held = [dx, dy];
    w.enqueue(id, dx || dy ? { t: 'move', dx, dy } : { t: 'stop' });
  }
  const cmd = (c) => { w.enqueue(id, c); };

  // ---------------------------------------------------------------- walking
  let route = null;      // { key, zone, path, i, lastPos, still }
  // a player walks around foes that would eat them: cells near live aggressive mobs at or above my level cost more
  const dangerCache = {};
  function danger(zoneId) {
    const c = dangerCache[zoneId];
    if (c && now() - c.t < 100) return c.g;
    const Z = C.zones[zoneId], L = me().level;
    const darkZ = NEW && Array.isArray(Z.lamps) && Z.lamps.length > 0;
    const g = new Float32Array(Z.w * Z.h);
    for (const m of ents()) {
      if (!isHostileMob(m) || m.zone !== zoneId) continue;
      const t = C.mobs[m.template] || {};
      if (t.behavior === 'passive' || t.aggroRadius === 0 || m.level < L - 1) continue;
      const [mx, my] = tileOfSub(m);
      // a rare, an elite or a foe 3+ levels up is a wall to walk round (worldlife rares stand on roads: a level 1 died 10 times to
      // Old Mossback on the North Road); its notice radius grows 0.5 tile a level (src/sim/ai.js aggroRadius), plus 2 tiles of margin
      const gap = m.level - L, big = t.rare || t.elite || gap >= 3;
      const r0 = big ? Math.min(12, Math.ceil(Math.max(2, Math.min(8, 5 + gap / 2))) + 2) : m.level >= L + 2 ? 7 : 5;
      // bot2: in a lamp zone's dark every foe sees 1.5x as far (src/sim/lamps.js `dark`): a player gives a camp a wider
      // berth there (a Scribe 42 in Lampfall: 22 deaths in 60 sim minutes before, 16 after, same XP; a Mender 2 vs 1)
      const r = darkZ ? Math.ceil(r0 * 1.5) : r0;
      const pen = big ? 400 : m.level >= L + 2 ? 30 : 6;
      for (let y = Math.max(0, my - r); y <= Math.min(Z.h - 1, my + r); y++) for (let x = Math.max(0, mx - r); x <= Math.min(Z.w - 1, mx + r); x++) {
        if (Math.hypot(x - mx, y - my) <= r) g[y * Z.w + x] += pen;
      }
    }
    dangerCache[zoneId] = { t: now(), g };
    return g;
  }
  // bot2 (rcbots punch 7): a root knot (Keepers' Terrace zone.rootGates, src/sim/realm_mech.js) blocks its cells while it is
  // shut. A player reads the chime; the bot reads the same clock (src/data/realm_cycles.js rootAt) and treats a knot that is
  // shut now, or shuts within `ahead` seconds, as a wall. Before, 18 runs logged nav_stuck_repeat at the west steps knot.
  function knotCells(zoneId, ahead = 8) {
    const Z = C.zones[zoneId];
    if (!NEW || !Z || !Z.rootGates || !Z.rootGates.length) return null;
    const out = [];
    for (const g of Z.rootGates) { const a = rootAt(g, now()); if (a.closed || a.left <= ahead) for (const c of g.cells) out.push(c); }
    return out;
  }
  function costGrid(zoneId, noDanger = false) {
    const d = opts.noDanger || noDanger ? null : danger(zoneId);
    const ks = knotCells(zoneId);
    if (!ks || !ks.length) return d;
    const Z = C.zones[zoneId];
    const g = d ? Float32Array.from(d) : new Float32Array(Z.w * Z.h);
    for (const [x, y] of ks) g[y * Z.w + x] = Infinity;
    return g;
  }
  // bot2 (rcbots punch 3): mounts. Riding is an aura with the 'mounted' flag (src/sim/mounts.js); Z (the 'mount' command)
  // summons the last one ridden, a 1.5 s cast, out of a fight, on open land only.
  const MT = C.mounts || null;
  const isMounted = (p) => (p.auras || []).some((a) => a.def && a.def.flags && a.def.flags.includes((MT && MT.flag) || 'mounted'));
  const ownedMounts = (p) => (MT ? MT.order.filter((k) => (p.known || []).includes(MT.kinds[k].ability)) : []);
  const rideableZone = (Z) => !!Z && (Z.mounts != null ? !!Z.mounts : (Z.kind || 'field') === 'field');
  let rideTry = -1e9;
  /** Get on the mount for a walk of 30+ tiles (or one that leaves the zone), the way a player presses Z before a long road. */
  function tryRide(left, crossZone) {
    const p = me();
    if (!NEW || !MT || fightT || p.cast || p.dead || p.flight || p.inCombat || isMounted(p) || !ownedMounts(p).length) return false;
    if (left < 30 && !(crossZone && left >= 12)) return false;
    if (now() - rideTry < 10 * 20 || !rideableZone(C.zones[p.zone]) || threatsOnMe().length) return false;
    rideTry = now();
    hold(0, 0);
    cmd({ t: 'mount' });
    R.counters.mountUp++;
    return true;
  }
  function walkTo(key, zone, goalFn, hint) {
    const p = me();
    const [sx, sy] = tileOfSub(p);
    if (zb(p.zone) === zb(zone) && goalFn(sx, sy)) { hold(0, 0); route = null; return 'arrived'; }
    const fullKey = key + '|' + p.zone;
    if (!route || route.key !== fullKey || route.replan) {
      let path = null;
      if (zb(p.zone) === zb(zone)) {
        path = nav.path(p.zone, sx, sy, goalFn, hint, 200000, costGrid(p.zone));
        // larchstuck 2026-12-07 (backlog 59): when the goal itself sits inside an elite's danger ring (hunting that elite: Sable
        // at Larchhill [432,340], +400 a cell within 7 tiles of her at my level 26) the walk-round costs blow the A* node
        // budget and the search gives up. walkTo then returned 'fail' every tick and the bot stood still at [617,546] for 8 sim
        // minutes. A player who means to fight it walks straight there: plan again on the bare ground (shut knots still walls).
        if (!path && !opts.noDanger) { path = nav.path(p.zone, sx, sy, goalFn, hint, 200000, costGrid(p.zone, true)); if (path) R.counters.dangerFallback++; }
      } else {
        const zr = navRoute(p.zone, zone);
        if (!zr) {
          // no road, but a ride (the ore cart, the ferry) whose master stands here: a hunt, a node or an explore back in the
          // start realm took the bot nowhere (audit 2026-11-23: the Mender pushed at the North Landing for hours)
          const rd = rideOut(zone);
          if (rd) { takeRide(rd); return 'walking'; }
          viol('no_zone_route', { key: `${p.zone}->${zone}`, from: p.zone, to: zone }); return 'fail';
        }
        const j = nav.joinTo(p.zone, zr[1], sx, sy, doneQ());
        path = nav.path(p.zone, sx, sy, (x, y) => x >= j.x && x < j.x + j.w && y >= j.y && y < j.y + j.h, [j.x, j.y], 200000, costGrid(p.zone));
      }
      if (!path) { route = { key: fullKey, path: null, fails: (route && route.key === fullKey ? route.fails || 0 : 0) + 1 }; return 'fail'; }
      route = { key: fullKey, path, i: path.length > 1 ? 1 : 0, lastPos: null, still: 0, nudge: 0, stuckN: route && route.key === fullKey ? route.stuckN || 0 : 0, cross: zb(p.zone) !== zb(zone) };
    }
    if (!route.path) return 'fail';
    // bot2: a knot ahead on the path has shut (or is about to): plan again round it
    if (NEW && now() % 20 === 0) {
      const ks = knotCells(p.zone);
      if (ks && ks.length) {
        const cells = new Set(ks.map(([x, y]) => x + ',' + y));
        if (route.path.slice(route.i, route.i + 40).some(([x, y]) => cells.has(x + ',' + y))) { route.replan = true; R.counters.knotReplan++; return 'walking'; }
      }
    }
    if (NEW && tryRide(route.path.length - route.i, route.cross)) return 'walking';
    // stuck check
    if (route.nudge > 0) { route.nudge--; return 'walking'; }
    if (route.lastPos && Math.abs(p.x - route.lastPos[0]) < 4 && Math.abs(p.y - route.lastPos[1]) < 4 && (held[0] || held[1])) route.still++; else route.still = 0;
    // bot2: a mounted hero moves 5+ px a tick, more than the 2.5 px window round a cell's centre, and see-sawed across it
    // for ever (seen: a Grey Charger rider frozen at millrace 92,54). The window grows with the last step's length.
    if (NEW && route.lastPos) { const st = Math.hypot(p.x - route.lastPos[0], p.y - route.lastPos[1]) / SUB; if (st > 0.5) route.step = st; }
    route.lastPos = [p.x, p.y];
    const tol = NEW ? Math.max(2.5, ((route.step || 0) * 0.6)) : 2.5;
    if (route.still > 30) {
      R.counters.navStuck++;
      route.stuckN++;
      if (route.stuckN > 6) viol('nav_stuck_repeat', { key: `${p.zone}:${sx},${sy}`, zone: p.zone, tile: [sx, sy], goal: key });
      const d = [[1, 0], [-1, 0], [0, 1], [0, -1]][rng.int(0, 3)];
      hold(d[0], d[1]); route.nudge = 6; route.replan = true; route.still = 0;
      return 'walking';
    }
    const path = route.path;
    while (route.i < path.length) {
      const [wx, wy] = path[route.i];
      const cx = wx * T + 8, cy = wy * T + 12;
      const [x, y] = feetPx(p);
      if (Math.abs(x - cx) <= tol && Math.abs(y - cy) <= tol) route.i++; else break;
    }
    if (route.i >= path.length) {
      // on the last cell (or a join cell that did not fire): push on in the join's direction
      const [x, y] = feetPx(p);
      if (zb(p.zone) !== zb(zone)) {
        const zr = navRoute(p.zone, zone);
        const j = nav.joinTo(p.zone, zr[1], sx, sy, doneQ());
        const Z = C.zones[p.zone];
        const [dx, dy] = NEW ? joinPush(j, Z, sx, sy) : [j.x === 0 ? -1 : j.x >= Z.w - 1 ? 1 : 0, j.y === 0 ? -1 : j.y >= Z.h - 1 ? 1 : 0];
        hold(dx, dy);
        return 'walking';
      }
      route = null; hold(0, 0); void x; void y;
      return 'arrived';
    }
    const [wx, wy] = path[route.i];
    const cx = wx * T + 8, cy = wy * T + 12;
    const [x, y] = feetPx(p);
    const dz = tol - 0.5;
    const dx = x < cx - dz ? 1 : x > cx + dz ? -1 : 0;
    const dy = y < cy - dz ? 1 : y > cy + dz ? -1 : 0;
    hold(dx, dy);
    return 'walking';
  }
  const nearEnt = (e, r) => (x, y) => Math.hypot(x * T + 8 - e.x / SUB, y * T + 12 - e.y / SUB) <= r;
  function walkToEnt(key, e, r) {
    const [ex, ey] = tileOfSub(e);
    return walkTo(key + '@' + ex + ',' + ey, e.zone, nearEnt(e, r), [ex, ey]);
  }

  // ---------------------------------------------------------------- static knowledge (what a player learns from the quest text and the map)
  const npcHome = {};
  for (const z of Object.values(C.zones)) for (const n of z.npcs || []) npcHome[n.npc] = { zone: z.id, x: n.x, y: n.y };
  // bot2: npcs placed by content.spawns (Wynn the Stable Master, Dace, Brannoch) have a home too
  if (NEW) for (const s of C.spawns || []) if (s.npc && !npcHome[s.npc] && C.zones[s.zone]) npcHome[s.npc] = { zone: s.zone, x: s.x, y: s.y };
  const trainerNpc = clsDef.trainer;
  // where a foe lives: every zone's spawns plus the content's own list (the bounty boards' named foes are only there).
  // `region`: since the one world a quest's area is a region of 'world' (o.region after src/data/maps/index.js
  // worldQuest); a kill there only counts in that region (src/sim/quests.js regionOfMob). Before cap 30 the bot hunted the
  // first camp of the template anywhere: it killed 2,800 grey downs blots for a valley bounty that never counted
  function mobSpots(tpl, zonePref, region = null) {
    const out = [];
    for (const z of Object.values(C.zones)) for (const s of z.spawns || []) if (s.mob === tpl && !s.night) out.push({ zone: z.id, x: s.x, y: s.y, level: s.level, region: s.region || null });
    for (const s of C.spawns || []) if (s.mob === tpl && !s.night && !out.some((o) => o.x === s.x && o.y === s.y && o.zone === s.zone)) out.push({ zone: s.zone, x: s.x, y: s.y, level: s.level, region: s.region || null });
    const reg = region ? out.filter((s) => s.region === region) : [];
    if (reg.length) return reg;
    const pref = out.filter((s) => s.zone === zonePref || s.region === zonePref);
    return pref.length ? pref : out;
  }
  function mobRegion(m) {
    const z = C.zones[m.zone];
    if (!z || !z.regions) return null;
    const at = m.spawn || m;
    const tx = Math.floor(at.x / TILE), ty = Math.floor((at.y - 1) / TILE);
    for (const r of z.regions) if (tx >= r.x && ty >= r.y && tx < r.x + r.w && ty < r.y + r.h) return r.id;
    return null;
  }
  function dropSources(item) {
    const out = [];
    for (const [mid, m] of Object.entries(C.mobs)) for (const t of (m.loot && m.loot.table) || []) if (t.item === item) out.push({ mob: mid, minLevel: t.minLevel || 0, chance: t.chance });
    return out;
  }
  // rcbots 2026-12-02: a lamp quest's token (Keep It Lit's Lamplighter's Tally, content.lampQuests) comes from relighting the
  // quest's lamps (src/sim/lamps.js: interact with the lamp's object, a 2 s cast), not from a node or a drop. Before, the bot
  // read it as "no source" and never finished Keep It Lit, which locks 8 of Lampfall's 10 quests behind it.
  const lampIdsFor = (item) => { const q = (C.lampQuests || []).find((x) => x.item === item); return q ? q.lamps || null : null; };
  // fmbugs 2026-12-11 (backlog 105): a Far Margin survey note (fm_note_pans_w for First Ink, content.inkQuests) comes from
  // inking the quest's survey mark (src/sim/margin_ink.js: interact with the mark's object, a 3 s cast), not from a node or
  // a drop. Before, the bot read it as "no source" in 7 of 7 xppace runs and never finished First Ink, which gates #5 and #6.
  const inkMarkFor = (item) => { const q = (C.inkQuests || []).find((x) => x.item === item); return q ? q.mark : null; };
  function nodeSources(item) {
    const out = [];
    for (const z of Object.values(C.zones)) for (const n of z.nodes || []) if (n.item === item) out.push({ zone: z.id, ...n });
    const lamps = lampIdsFor(item);
    if (lamps) for (const z of Object.values(C.zones)) for (const l of z.lamps || []) if (lamps.includes(l.id)) out.push({ zone: z.id, x: l.x, y: l.y, item, lamp: l.id });
    const mark = inkMarkFor(item);
    if (mark) for (const z of Object.values(C.zones)) for (const m of z.marks || []) if (m.id === mark) out.push({ zone: z.id, x: m.x, y: m.y, item, mark });
    return out;
  }
  function areaRect(zone, area) { const z = C.zones[zone]; return z && (z.areas || []).find((a) => a.id === area); }

  // ---------------------------------------------------------------- items
  function wearable(it) {
    if (!it || (it.kind !== 'weapon' && it.kind !== 'armor') || !it.slot) return false;
    if (it.classes && !it.classes.includes(cls)) return false;
    if (it.kind === 'weapon' && !cg.weapons.includes(it.weaponType)) return false;
    if (it.kind === 'armor' && it.armorType && !(ARMOR_CAN[clsDef.armor] || []).includes(it.armorType)) return false;
    return true;
  }
  function score(it) {
    if (!it) return 0;
    const st = it.stats || {};
    const main = clsDef.mainStat;
    let s = (it.armor || 0) * 0.5;
    if (it.damage && it.speed) s += ((it.damage[0] + it.damage[1]) / 2 / it.speed) * 6;
    for (const [k, v] of Object.entries(st)) {
      if (k === main || k === 'main') s += v * 2;
      else if (k === 'sta') s += v * 1.5;
      else if (k === 'sp' && (cls === 'mender' || cls === 'scribe')) s += v * 1.5;
      else if (k === 'int' && (cls === 'mender' || cls === 'scribe')) s += v * 1.2;
      else if (k === 'spi' && (cls === 'mender' || cls === 'scribe')) s += v * 0.8;
      else if (k === 'crit') s += v * 100 * 1.0;
      else s += (typeof v === 'number' ? v : 0) * 0.3;
    }
    for (const a of (it.inst && it.inst.affixes) || []) s += 0.5;
    return s;
  }
  function slotOf(it) { return it.slot === 'two' ? 'main' : it.slot; }
  /** the best wearable bag item that beats what is worn, as { bagIndex, item } */
  function bestUpgrade() {
    const h = hud();
    if (!h || !h.bag) return null;
    let best = null;
    h.bag.items.forEach((it, k) => {
      if (!it || it.twoHands || !wearable(it) || (it.reqLevel || 1) > me().level) return;
      if (it.kind === 'armor' && me().inCombat) return;
      let slot = slotOf(it);
      if (slot === 'off') { const m = h.equip && h.equip.main; if (m && m.slot === 'two') return; }
      // a dagger for a two-dagger class goes in the weaker hand (the sim's equip `slot` field, fix pass 1)
      if (it.weaponType === 'dagger' && clsDef.auto && clsDef.auto.offHand && h.equip) { if (score(h.equip.off) < score(h.equip.main)) slot = 'off'; }
      const cur = h.equip ? h.equip[slot] : null;
      let curS = score(cur);
      // a two-hand weapon replaces main + off
      if (it.slot === 'two' && h.equip && h.equip.off) curS += score(h.equip.off);
      const gain = score(it) - curS;
      if (gain > 0.4 && (!best || gain > best.gain)) best = { k, it, gain, slot };
    });
    return best;
  }
  function rewardChoice(qid) {
    const q = C.quests[qid];
    const ch = (q.rewards && q.rewards.choice) || [];
    if (ch.length <= 1) return 0;
    let bi = 0, bs = -1;
    ch.forEach((itemId, i) => {
      const d = C.items[itemId];
      if (!d) return;
      let ok = true;
      if (d.classes && !d.classes.includes(cls)) ok = false;
      if (d.kind === 'weapon') { const wt = Array.isArray(d.weaponType) ? d.weaponType : [d.weaponType]; if (!wt.some((t) => cg.weapons.includes(t))) ok = false; }
      if (d.kind === 'armor' && d.armorType && d.armorType !== 'class') { const at = Array.isArray(d.armorType) ? d.armorType : [d.armorType]; if (!at.some((t) => (ARMOR_CAN[clsDef.armor] || []).includes(t))) ok = false; }
      let s = ok ? 10 : 0;
      if (ok && d.kind === 'weapon') s += 5;
      if (ok && d.slot === 'trinket') s -= 1;
      if (ok && d.kind === 'armor') { const armTy = Array.isArray(d.armorType) ? d.armorType : [d.armorType]; if (armTy.includes(clsDef.armor) || d.armorType === 'class') s += 2; }
      if (s > bs) { bs = s; bi = i; }
    });
    return bi;
  }
  // the bag size the screen shows (the HUD's bag.size, src/sim/hud.js). Before, the bot summed its bags' slots and missed
  // the satchel's growth (+2 at levels 5, 10, 15, 20): it reported "bag over capacity by 1" when the bag was not full
  function bagCap() { const h = hud(); if (h && h.bag && h.bag.size) return h.bag.size; let n = 0; for (const b of me().bags || ['starter_satchel']) n += (C.items[b] && C.items[b].bagSlots) || 0; return n || 12; }
  const bagFree = () => bagCap() - (me().bag || []).length;
  const countItem = (item) => (me().bag || []).reduce((s, b) => s + (b.item === item ? b.qty : 0), 0);
  function sellable() {
    // junk, and gear that is not an upgrade (bestUpgrade() already ran)
    const h = hud();
    const out = [];
    (h.bag.items || []).forEach((it, k) => {
      if (!it) return;
      // junk, and profession materials (quests20: a Wayfinder's bag filled with 167 thornback flanks it never sold, and it
      // could not hand in a quest for want of one free slot)
      if ((it.kind === 'junk' || it.kind === 'material') && it.value > 0) out.push(k);
      else if ((it.kind === 'weapon' || it.kind === 'armor') && it.value > 0) {
        if (!wearable(it)) out.push(k);
        else { const cur = h.equip ? h.equip[slotOf(it)] : null; if ((it.reqLevel || 1) <= me().level && score(it) <= score(cur) + 0.4) out.push(k); }
      }
    });
    return out;
  }

  // ---------------------------------------------------------------- talents
  const branch = TALENT_BRANCH[cls];
  function spendB2() {
    const p = me(), h = hud();
    const b = h && h.builds2;
    if (!b) return false;
    if (leaning && p.build && p.build.leaning !== leaning.id) { cmd({ t: 'b2_leaning', build: leaning.id }); return true; }
    for (const pk of b.picks || []) {
      let want = null;
      if (pk.signature) want = ((leaning && leaning.signatures) || []).find((x) => pk.options.includes(x)) || pk.options[0];
      else want = (leaning && leaning.picks && pk.options.includes(leaning.picks[pk.level])) ? leaning.picks[pk.level] : pk.options[0];
      cmd({ t: 'b2_pick', level: pk.level, ability: want });
      R.talents.push({ min: simMin(), level: p.level, pick: pk.level, ability: want });
      return true;
    }
    if (b.points && b.points.free > 0 && b.suggested) { cmd({ t: 'b2_suggest' }); R.talents.push({ min: simMin(), level: p.level, talent: b.suggested }); return true; }
    return false;
  }
  function spendTalents() {
    const p = me();
    if (p.b2) return spendB2();
    const total = p.level >= 5 ? p.level - 4 : 0;
    let spent = 0, inBranch = 0;
    const tal = C.talents[cls].talents;
    for (const [tid, r] of Object.entries(p.talents || {})) { spent += r; if (tal[tid] && tal[tid].branch === branch) inBranch += r; }
    if (spent >= total) return false;
    const nodes = Object.values(tal).filter((t) => t.branch === branch).sort((a, b) => a.tier - b.tier || (a.play === b.play ? 0 : a.play ? 1 : -1));
    for (const t of nodes) {
      const r = (p.talents || {})[t.id] || 0;
      if (r >= t.maxRanks) continue;
      if (inBranch < (t.tier - 1) * 2) continue;
      if (t.requires && ((p.talents || {})[t.requires.talent] || 0) < (t.requires.ranks || 1)) continue;
      cmd({ t: 'learn_talent', talent: t.id });
      R.talents.push({ min: simMin(), level: p.level, talent: t.id });
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- trainers
  const trainCost = (lvl) => (C.progression.trainCost[String(lvl)] ?? 0);
  function trainable() {
    const p = me();
    if (p.b2) return [];          // Builds 2: skills come from picks and signatures, the trainer only sells the other side back
    return clsDef.abilities.filter((a) => a.level <= p.level && !p.known.includes(a.id));
  }
  function trainerRow(abId, lvl) {
    let r = R.trainer.find((t) => t.ability === abId);
    if (!r) { r = { ability: abId, level: lvl, cost: trainCost(lvl), reachedMin: null, goldAtReach: null, trainedMin: null, goldAtTrain: null }; R.trainer.push(r); }
    return r;
  }

  // ---------------------------------------------------------------- combat
  let fightT = null;           // { id, since, lastHit, dealt }
  let pursuit = null;          // botstuck: { id, since, hp, last } for the foe fight() walks up to, kept while out of combat (pursuitStep)
  const losMiss = new Map();   // botstuck: foe id -> true once its fight walk 'arrived' on a tile my feet could not see it from
  const blacklist = new Map(); // mob id -> until tick
  function threatsOnMe() {
    const p = me();
    const out = [];
    const esc = escortEnt();
    for (const m of ents()) {
      if (!isHostileMob(m) || m.zone !== p.zone) continue;
      // a foe set aside (unhittable, or left behind by a back-off) still counts while it is the one hurting me (bot2)
      if ((blacklist.get(m.id) || 0) > now() && !(NEW && m.id === lastHurtBy && now() - lastHurtTick < 3 * 20)) continue;
      const th = m.threat || {};
      if (th[p.id] > 0 || m.target === p.id || (esc && (th[esc.id] > 0 || m.target === esc.id))) out.push(m);
    }
    return out.sort((a, b) => dpx(a, p) - dpx(b, p));
  }
  function escortEnt() { return ents().find((e) => e.escort && e.escort.owner === id && !e.dead) || null; }

  function castIf(abId, cond = true, target, extra = {}) {
    if (!cond || !knows(abId) || !cdReady(abId)) return false;
    const ab = C.abilities[abId];
    if (ab.gcd !== false && now() < me().gcdUntil) return false;
    if (me().cast) return false;
    if (abCost(abId) > resCur() + 1e-9 && ab.cost) return false;
    if (ab.range && target) { const d = dpx(me(), target); if (d > ab.range.max - 2) return false; }
    if (ab.castTime > 0 || ab.channel) hold(0, 0);
    cmd({ t: 'cast', ability: abId, target: target ? target.id : null, ...extra });
    lastCastTick = now();
    return true;
  }
  let lastCastTick = -1;

  function rotationB2(t) {
    const p = me();
    const esc = escortEnt();
    if (cls === 'warden' && esc && t.target === esc.id && castIf('warden_taunt', true, t)) return true;
    const foes = threatsOnMe().filter((m) => m.zone === p.zone);
    if (!foes.includes(t)) foes.unshift(t);
    let pick = null;
    try { pick = cls === 'mender' ? MENDER_BOT(w, p, t, foes, leaning) : BOTS2[cls](w, p, t, botView(w, p, foes), leaning); } catch (err) { R.errors.push({ min: simMin(), error: 'b2 bot: ' + (err.stack || err) }); return false; }
    if (NEW && pick && pick.at && cls !== 'mender') pick = groundPick(pick, p, t, foes);
    if (!pick || p.cast || now() < p.gcdUntil) return !!pick;
    const ab = C.abilities[pick.ab] || (C.builds2 && C.builds2.abilities[pick.ab]) || {};
    if (ab.castTime > 0 || ab.channel) hold(0, 0);
    cmd({ t: 'cast', ability: pick.ab, ...(pick.target ? { target: pick.target.id } : {}), ...(pick.at ? { at: pick.at } : {}) });
    lastCastTick = now();
    return true;
  }
  // bot2: the builds2 arena bot aims a ground cast at a fixed point (Ellipsis: 7 tiles west). In the open world that point
  // is often behind a wall: the cast fails 'los', the arena bot asks for it again every tick, and nothing else is cast
  // (13,049 Ellipsis los fails and 177 deaths in one Scribe 40 to 45 run). A player blinks where the ground is open, away
  // from the foes; a ground point that cannot be fixed is dropped and the rotation asked again without that ability.
  function groundPick(pick, p, t, foes) {
    const Z = C.zones[p.zone];
    const okAt = (ax, ay) => losBetween(Z, p.x, p.y, ax * SUB, ay * SUB) && !boxHitsSolid(Z, ax * SUB, ay * SUB);
    if (okAt(pick.at.x, pick.at.y)) return pick;
    if (pick.ab === 'scribe_ellipsis') {
      let best = null, bs = -1;
      for (const r of [112, 80]) {
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2, ax = p.x / SUB + Math.cos(a) * r, ay = p.y / SUB + Math.sin(a) * r;
          if (!okAt(ax, ay)) continue;
          const s = Math.min(...foes.map((m) => Math.hypot(m.x / SUB - ax, m.y / SUB - ay)), 999);
          if (s > bs) { bs = s; best = { x: ax, y: ay }; }
        }
        if (best) break;
      }
      if (best) { inc(R.counters.groundFix || (R.counters.groundFix = {}), 'moved'); return { ...pick, at: best }; }
    }
    inc(R.counters.groundFix || (R.counters.groundFix = {}), 'dropped');
    const v = botView(w, p, foes);
    const v2 = { ...v, can: (id, m) => id !== pick.ab && v.can(id, m), ready: (id) => id !== pick.ab && v.ready(id) };
    let again = null;
    try { again = BOTS2[cls](w, p, t, v2, leaning); } catch { again = null; }
    return again && again.at && !okAt(again.at.x, again.at.y) ? null : again;
  }
  function rotation(t) {
    const p = me();
    if (p.b2 && leaning && rotationB2(t)) return;
    const near = ents().filter((m) => isHostileMob(m) && m.zone === p.zone && dpx(m, p) < 40).length;
    switch (cls) {
      case 'warden': {
        const esc = escortEnt();
        if (esc && t.target === esc.id) castIf('warden_taunt', true, t);
        if (hpFrac() < 0.35) castIf('warden_oath_of_iron', true);
        if (hpFrac() < 0.45 && castIf('warden_second_wind', resCur() >= 30)) return;
        if (castIf('warden_shield_bash', true, t)) return;
        if (castIf('warden_sweeping_blow', near >= 2 && resCur() >= 25)) return;
        castIf('warden_strike', resCur() >= 20, t);
        return;
      }
      case 'mender': {
        if (hpFrac() < 0.75 && !hasAura(p, 'mender_spoken_for') && castIf('mender_warding_word', true, p)) return;
        if (hpFrac() < 0.8 && !hasAura(p, 'mender_steady_name', p.id) && castIf('mender_steady_name', true, p)) return;
        if (hpFrac() < 0.45 && castIf('mender_mend', true, p)) return;
        // combat role pass: Chorus (6) heals her and burns every foe near her when two or more are on her
        const around = ents().filter((m) => isHostileMob(m) && m.zone === p.zone && dpx(m, p) < 96 && (m.threat || {})[p.id] > 0).length;
        if (around >= 2 && castIf('mender_chorus', true)) return;
        if (!hasAura(t, 'mender_brand', p.id) && castIf('mender_brand', true, t)) return;
        castIf('mender_kindle', true, t);
        return;
      }
      case 'scribe': {
        if (near >= 1 && hpFrac() < 0.6 && castIf('scribe_full_stop', true)) return;
        if (castIf('scribe_scrawl', true, t)) return;
        if (!hasAura(t, 'scribe_underline', p.id) && castIf('scribe_underline', true, t)) return;
        if (castIf('scribe_scatter_letters', near >= 2, t, { at: { x: t.x / SUB, y: t.y / SUB } })) return;
        castIf('scribe_inkbolt', true, t);
        return;
      }
      case 'wayfinder': {
        if (dpx(t, p) < 70 && castIf('wayfinder_briar_trap', true)) return;
        if (hpFrac() < 0.4) castIf('wayfinder_light_foot', true);
        // combat role pass: the briar holds whatever ran into it; leap out of its reach and shoot
        else if (dpx(t, p) < 36 && hasAura(t, 'wayfinder_briar_root')) castIf('wayfinder_light_foot', true);
        if (castIf('wayfinder_pinning_shot', !hasAura(t, 'wayfinder_pinning_shot'), t)) return;
        if (castIf('wayfinder_aimed_shot', true, t)) return;
        castIf('wayfinder_quick_shot', resCur() >= 50 || t.hp < t.hpMax * 0.25, t);
        return;
      }
      case 'inkblade': {
        const combo = p.combo && p.combo.target === t.id ? p.combo.n : 0;
        if (hpFrac() < 0.45 && castIf('inkblade_ink_in_the_eyes', true, t)) return;
        // combat role pass: Inkstep (6) cuts every foe round the target, marks it and makes them hit softer: use it on cooldown
        if ((t.cast || combo < 3) && castIf('inkblade_inkstep', true, t)) return;      // it also interrupts a caster
        if (combo >= 3 && knows('inkblade_bleed_line') && !hasAura(t, 'inkblade_bleed_line', p.id) && castIf('inkblade_bleed_line', true, t)) return;
        if (combo >= 3 || (combo >= 1 && t.hp < t.hpMax * 0.2)) { if (castIf('inkblade_spill', true, t)) return; }
        castIf('inkblade_nick', combo < 3, t);
        return;
      }
    }
  }

  /** fight a mob: approach to range with sight, auto-attack, rotation. Returns 'done' when it is dead or given up. */
  function fight(t) {
    const p = me();
    if (!fightT || fightT.id !== t.id) fightT = { id: t.id, since: now(), lastProgress: now(), hp: t.hp };
    if (t.hp < fightT.hp) { fightT.hp = t.hp; fightT.lastProgress = now(); }
    if (t.dead) return 'done';
    // botstuck 2026-12-06: fightT is cleared every tick I am out of combat, so the 20 s guard below never fired for a foe I
    // walk up to and never reach a fight with. `pursuit` lives across those ticks: 45 s on one foe, out of combat, with no
    // damage on it, and it is left for 90 s, the way a player gives up on a foe they cannot get a shot at.
    if (NEW) {
      const ps = pursuitStep(pursuit, t, p.inCombat, now());
      pursuit = ps.pursuit;
      if (ps.flag) {
        blacklist.set(t.id, now() + 90 * 20);
        viol('unhittable_mob', { key: t.template + ':' + t.id, template: t.template, zone: t.zone, tile: tileOfSub(t), level: t.level, note: '45 s walking up to it out of combat, no damage' });
        return 'done';
      }
    }
    if (now() - fightT.lastProgress > (t.threat && t.threat[p.id] > 0 ? 25 : 20) * 20) {
      blacklist.set(t.id, now() + 90 * 20);
      viol('unhittable_mob', { key: t.template + ':' + t.id, template: t.template, zone: t.zone, tile: tileOfSub(t), level: t.level, note: '30 s without damaging it' });
      return 'done';
    }
    if (p.target !== t.id) cmd({ t: 'target', id: t.id });
    const d = dpx(p, t);
    const want = RANGE[cls];
    const Z = C.zones[p.zone];
    const sight = losBetween(Z, p.x, p.y, t.x, t.y);
    if (p.cast) { return 'fighting'; }
    if (d > want || !sight) {
      const r = Math.max(16, want - 8);
      const [ex, ey] = tileOfSub(t);
      // botstuck 2026-12-06: the goal tests sight from the tile's centre, but my feet can stand anywhere in the tile. Beside a
      // pillar the centre sees the foe and the feet do not: the walk says 'arrived', the fight says 'no sight', and the bot
      // stood still (a Scribe 40 for 270 sim minutes at Keepers' Terrace [124,7], a stationary Watch-Lamp at [127,12] behind
      // the 2-tile pillar at [124..125,10]). After one such miss on a foe, only a tile seen from all four corners counts.
      const strict = NEW && losMiss.get(t.id) === true;
      const seen = (x, y) => losBetween(Z, (x * T + 8) * SUB, (y * T + 12) * SUB, t.x, t.y)
        && (!strict || [[2, 4], [14, 4], [2, 15], [14, 15]].every(([ox, oy]) => losBetween(Z, (x * T + ox) * SUB, (y * T + oy) * SUB, t.x, t.y)));
      const goalFn = (x, y) => Math.hypot(x * T + 8 - t.x / SUB, y * T + 12 - t.y / SUB) <= r && seen(x, y);
      const wr = walkTo('fight' + t.id + '@' + ex + ',' + ey + (strict ? 's' : ''), t.zone, goalFn, [ex, ey]);
      if (NEW && wr === 'arrived' && !sight && !strict) { losMiss.set(t.id, true); if (losMiss.size > 200) losMiss.delete(losMiss.keys().next().value); }
      if (wr === 'fail') { blacklist.set(t.id, now() + 60 * 20); viol('mob_unreachable', { key: t.template + '@' + t.zone + ':' + tileOfSub(t).join(','), template: t.template, zone: t.zone, tile: tileOfSub(t), level: t.level }); return 'done'; }
      // the tile I stand on counts as "in reach" (its centre is), but my feet are not: a caster that holds its ground and
      // casts (Mirror Shade, Ink Wraith, Fire-Thrower) stood 30 px from a melee bot that had stopped at 28 px reach, and the
      // bot read it as unhittable (audit 2026-11-23). Close the last steps straight at it, as a player would.
      if (wr === 'arrived' && sight) {
        const ddx = t.x - p.x, ddy = t.y - p.y;
        hold(Math.abs(ddx) > 2 * SUB ? Math.sign(ddx) : 0, Math.abs(ddy) > 2 * SUB ? Math.sign(ddy) : 0);
      }
      if (cls !== 'warden' && cls !== 'inkblade' && d <= want + 20 && sight) {/* in range soon */}
      return 'fighting';
    }
    hold(0, 0);
    if (!p.autoOn && (cls === 'warden' || cls === 'inkblade' || cls === 'wayfinder' || d <= 40)) cmd({ t: 'attack', id: t.id });
    rotation(t);
    return 'fighting';
  }

  // ---------------------------------------------------------------- goals (the quest brain)
  const QS = w.quests;
  // the order the sim offers quests in (src/sim/quests.js ORDER): the chain, then every bounty (only today's are open), then
  // the side quests. Before cap 30 the bot read the chain alone and never took a bounty, which BUILDS_2 5.6 counts on for
  // about a quarter of the XP to 20. Dungeon and cave quests (a `place`) are left to the dungeon bot unless opts.dungeons.
  const BOUNTY_IDS = Object.keys(C.quests).filter((q) => C.quests[q].bounty);
  const ORDER = [...C.questOrder, ...BOUNTY_IDS, ...(C.sideQuests || []).filter((q) => C.quests[q] && !C.questOrder.includes(q) && !BOUNTY_IDS.includes(q))]
    // an elite quest (The Long Watch: the tower's top floor) is group content: a solo questing bot leaves it, as it leaves
    // a dungeon's quests (fix20: before, the bot walked into the tower over and over at 17 to 19 and died on its stair)
    .filter((q) => opts.dungeons || (!C.quests[q].place && !C.quests[q].elite));
  const goalBan = new Map();        // goal key -> until tick
  let goal = null;                  // { key, kind, ... }
  let doing = null;                 // a committed short action: { kind, until, ... }
  let lastProgress = 0, stuckSince = null;
  // fangsbounty (BACKLOG 72): a drop goal that never moves is given up, not looped. bots150 Scribe author_of_beasts 1 to 20
  // seed 4 hunted the Drovers' Ford thornbacks for Fangs for Garrick for 290 sim minutes (1,876 kills, no fang: the fang
  // had maxLevel 6 and the Ford wolves are 8 to 10). Now DROP_GIVEUP_KILLS source kills, or DROP_GIVEUP_MIN sim minutes of
  // hunting counted from the first source kill, with the objective's count unchanged, logs drop_goal_stalled and puts the
  // goal aside for the rest of the run. The clock and the kill count restart whenever the count goes up.
  // opts.dropGiveUp === false turns it off (a "before" run).
  const DROP_GIVEUP = opts.dropGiveUp !== false;
  const DROP_GIVEUP_KILLS = opts.dropGiveUpKills ?? 200, DROP_GIVEUP_MIN = opts.dropGiveUpMin ?? 30;
  const dropWatch = new Map();      // drop goal key -> { count, kills, ticks, last }
  function dropStalled(g) {
    if (!DROP_GIVEUP || !g.key.startsWith('drop:')) return false;
    const [, q, i] = g.key.split(':');
    const pq = me().quests[q];
    const count = pq ? pq.counts[+i] || 0 : 0;
    let wv = dropWatch.get(g.key);
    if (!wv || count > wv.count) { wv = { count, kills: 0, ticks: 0, last: null }; dropWatch.set(g.key, wv); }
    // hunting time from the first source kill (the walk there is not a stall). hunt() is not called while the bot fights or
    // rests, so a gap of up to a minute since the last call counts; a longer one (a sell trip, another goal) does not
    if (wv.kills > 0 && wv.last != null && now() - wv.last <= MIN) wv.ticks += now() - wv.last;
    wv.last = now();
    if (wv.kills < DROP_GIVEUP_KILLS && wv.ticks < DROP_GIVEUP_MIN * MIN) return false;
    viol('drop_goal_stalled', { key: g.key, quest: q, item: (C.quests[q].objectives[+i] || {}).item || null, mobs: g.mobs, kills: wv.kills, minutes: +(wv.ticks / MIN).toFixed(1), count });
    inc(R.counters.dropGiveUp || (R.counters.dropGiveUp = {}), q);
    goalBan.set(g.key, Infinity);
    goal = null; route = null;
    return true;
  }

  // ---------------------------------------------------------------- bot2 helpers: potions, mounts to buy, deadly ground
  const HEAL = ['hi_potion', 'potion'], MANA = ['hi_ether', 'ether'];
  const potReady = () => ((me().cd || {})['item:potion'] || 0) <= now();
  const bestHave = (list) => list.find((it) => countItem(it) > 0 && ((C.items[it] || {}).reqLevel || 1) <= me().level) || null;
  const healCount = () => HEAL.reduce((s, it) => s + countItem(it), 0);
  const manaCount = () => MANA.reduce((s, it) => s + countItem(it), 0);
  const stockOf = (nid) => (((C.npcs[nid] || {}).vendor || {}).items || []).map((s) => s.item);
  /** A potion seller in the zone I stand in, within 150 tiles (a restock is a short detour, never a trip across the world). */
  function potionVendorNear() {
    const p = me();
    const [sx, sy] = tileOfSub(p);
    let best = null, bd = 151;
    for (const nid of Object.keys(C.npcs)) {
      const h = npcHome[nid];
      if (!h || zb(h.zone) !== zb(p.zone) || !stockOf(nid).some((it) => HEAL.includes(it))) continue;
      const d = Math.hypot(h.x - sx, h.y - sy);
      if (d < bd) { bd = d; best = nid; }
    }
    return best;
  }
  /** The fastest stable mount my level and gold allow that beats what I own, and who sells it (this zone first). */
  function mountWanted() {
    if (!NEW || !MT) return null;
    const p = me();
    const own = ownedMounts(p);
    const best = Math.max(0, ...own.map((k) => MT.kinds[k].speed || 0));
    const k = MT.shop.filter((m) => MT.kinds[m].level <= p.level && !own.includes(m) && (MT.kinds[m].speed || 0) > best && MT.kinds[m].price > 0 && MT.kinds[m].price <= (p.gold || 0) - 40)
      .sort((a, b) => MT.kinds[b].speed - MT.kinds[a].speed)[0];
    if (!k) return null;
    const item = MT.kinds[k].item;
    const sellers = Object.keys(C.npcs).filter((nid) => stockOf(nid).includes(item) && npcHome[nid] && reachable(npcHome[nid].zone))
      .sort((a, b) => (zb(npcHome[a].zone) === zb(me().zone) ? 0 : 1) - (zb(npcHome[b].zone) === zb(me().zone) ? 0 : 1)
        || ((navRoute(p.zone, npcHome[a].zone) || [1, 1, 1, 1]).length - (navRoute(p.zone, npcHome[b].zone) || [1, 1, 1, 1]).length));
    return sellers.length ? { kind: k, item, npc: sellers[0] } : null;
  }
  // bot2 (rcbots punch 5): ground where I died twice in the last 20 minutes (within 20 tiles) is left alone for now, the
  // way a player stops going back to the camp that keeps killing them. Before, the Scribe died 200 times in Lampfall,
  // 123 of them within a minute of waking at a lantern beside the same camps.
  const HOT_R = 20, HOT_MIN = 20;
  function hotAt(zone, x, y) {
    if (!NEW) return false;
    const t = simMin() - HOT_MIN;
    let n = 0;
    for (let i = R.deaths.length - 1; i >= 0; i--) {
      const d = R.deaths[i];
      if (d.min < t) break;
      if (zb(d.zone) === zb(zone) && Math.hypot(d.tile[0] - x, d.tile[1] - y) <= HOT_R && ++n >= 2) return true;
    }
    return false;
  }
  const mobHot = (m) => NEW && R.deaths.length > 1 && hotAt(m.zone, ...tileOfSub(m));

  function status(qid) { return QS.status(me(), qid); }
  function activeQuests() { return ORDER.filter((q) => (me().quests || {})[q]); }

  function chooseGoal() {
    const p = me();
    const banned = (k) => (goalBan.get(k) || 0) > now();
    const cand = [];
    // 1) trainer
    const tr = trainable().filter((a) => trainCost(a.level) <= (p.gold || 0));
    // the class's trainer in the zone I stand in first (a start realm's first teacher: wave 3), else the town master
    const here = Object.keys(npcHome).find((n) => npcHome[n].zone === me().zone && C.npcs[n] && C.npcs[n].trainer && C.npcs[n].trainer.cls === cls);
    if (tr.length) cand.push({ key: 'train', kind: 'npc', npc: here || trainerNpc, act: 'train', pri: 1 });
    // 2) a full bag -> nearest vendor
    if (bagFree() <= 1 || (sellable().length >= 6 && bagFree() <= 3)) cand.push({ key: 'sell', kind: 'vendor', pri: 2 });
    if (NEW) {
      // 2a) bot2: restock potions at a seller close by when down to 2; buy the fastest mount the gold allows
      if (healCount() < 3 && (p.gold || 0) >= 60 + (p.level >= 8 ? 90 : 20)) { const v = potionVendorNear(); if (v) cand.push({ key: 'restock', kind: 'vendor', vendor: v, pri: 2.2 }); }
      const mw = mountWanted();
      if (mw) cand.push({ key: 'mount:' + mw.kind, kind: 'npc', npc: mw.npc, act: 'buy_mount', item: mw.item, pri: 2.3 });
    }
    // 2b) bind the nearest lantern in this zone when my lantern is in another zone (a player learns this after one long walk back)
    if (!opts.noBind && p.lantern && p.lantern.zone !== p.zone) {
      const [sx, sy] = tileOfSub(p);
      const ls = (C.zones[p.zone].lanterns || []).map((l) => ({ l, d: Math.hypot(l.x - sx, l.y - sy) })).filter((o) => o.d <= 30).sort((a, b) => a.d - b.d);
      if (ls.length) cand.push({ key: 'bind:' + p.zone + ':' + ls[0].l.id, kind: 'bind', lantern: ls[0].l, pri: 2.5 });
    }
    // 3) turn-ins
    for (const q of activeQuests()) if (p.quests[q].state === 'ready') cand.push({ key: 'turnin:' + q, kind: 'npc', npc: C.quests[q].turnIn, act: 'turnin', quest: q, pri: 3 });
    // 4) talk / deliver objectives
    for (const q of activeQuests()) {
      const qd = C.quests[q];
      qd.objectives.forEach((o, i) => {
        if (p.quests[q].counts[i] >= 1) return;
        if (o.kind === 'talk') cand.push({ key: `talk:${q}`, kind: 'npc', npc: o.npc, act: 'talk', quest: q, pri: 4 });
        if (o.kind === 'deliver') cand.push({ key: `deliver:${q}`, kind: 'npc', npc: o.to, act: 'talk', quest: q, pri: 4 });
      });
    }
    // 5) new quests the bot can take (the givers' ! marks)
    for (const q of ORDER) {
      if (status(q) !== 'available') continue;
      const qd = C.quests[q];
      if (qd.level > p.level + 2) continue;
      // rcbots 2026-12-01: a player leaves a board's grey bounty (5+ levels under: quarter XP or less, and its drops never
      // roll). A level 30 to 40 bot walked from Lampfall or the Millrace back to the valley boards for level 5 to 15 bounties.
      if (qd.bounty && qd.level < p.level - 4) continue;
      { const h = npcHome[qd.giver]; if (h && !reachable(h.zone)) continue; }   // a giver the hero cannot walk to yet (a one-way start realm)
      // a giver only a ride away waits while the realm I stand in still has my unfinished quests (a new hero does the
      // realm's chain first: before, the Mender took the ferry at level 1 for Hob's quest and left the Valewyn chain)
      { const h = npcHome[qd.giver]; if (h && zb(h.zone) !== zb(p.zone) && !navRoute(p.zone, h.zone) && activeQuests().some((aq) => zb(C.quests[aq].zone) === zb(p.zone) && p.quests[aq].state !== 'ready')) continue; }
      cand.push({ key: 'accept:' + q, kind: 'npc', npc: qd.giver, act: 'accept', quest: q, pri: 5 });
    }
    // 6) work active objectives, lowest quest level first
    const act = activeQuests().filter((q) => p.quests[q].state !== 'ready' && C.quests[q].level <= p.level + (C.quests[q].objectives.some((o) => o.kind === 'kill' || o.kind === 'escort' || (o.kind === 'collect' && !nodeSources(o.item).length)) ? 0 : 1)).sort((a, b) => C.quests[a].level - C.quests[b].level);
    for (const q of act) {
      const qd = C.quests[q];
      qd.objectives.forEach((o, i) => {
        const need = o.kind === 'kill' || o.kind === 'collect' ? o.count || 1 : 1;
        if (p.quests[q].counts[i] >= need) return;
        if (o.kind === 'kill') cand.push({ key: `kill:${q}:${i}`, kind: 'hunt', mobs: [o.mob], zone: o.zone || qd.zone, region: o.region || null, quest: q, pri: 6 });
        if (o.kind === 'collect') {
          const nodes = nodeSources(o.item);
          if (nodes.length) cand.push({ key: `node:${q}:${i}`, kind: 'node', item: o.item, quest: q, pri: 6 });
          else {
            const ds = dropSources(o.item);
            // a grey foe rolls no loot table (PROGRESSION 2.1): when every camp of every dropper is 5+ levels under me the item
            // can never drop, so the goal is dropped (quests20: a level 15 Wayfinder hunted grey ford wolves for a valley
            // bounty's fangs for 160 minutes, ahead of every moor quest)
            const allGrey = ds.length && ds.every((d) => mobSpots(d.mob, qd.zone).every((sp) => sp.level <= p.level - 5));
            if (allGrey) viol('drop_all_grey', { key: q + ':' + o.item, quest: q, item: o.item });
            else if (ds.length) cand.push({ key: `drop:${q}:${i}`, kind: 'hunt', mobs: ds.map((d) => d.mob), minLevel: Math.max(...ds.map((d) => d.minLevel)), zone: qd.zone, quest: q, pri: 6 });
            else viol('collect_no_source', { key: q + ':' + o.item, quest: q, item: o.item });
          }
        }
        if (o.kind === 'explore') cand.push({ key: `explore:${q}:${o.area}`, kind: 'area', zone: o.zone, area: o.area, quest: q, pri: 6 });
        if (o.kind === 'escort') cand.push({ key: `escort:${q}`, kind: 'escort', quest: q, obj: o, pri: 6 });
      });
    }
    // 7) grind
    cand.push({ key: 'grind', kind: 'grind', pri: 9 });
    const ok = cand.filter((c) => !banned(c.key) || c.kind === 'grind');
    ok.sort((a, b) => a.pri - b.pri || distTo(a) - distTo(b));
    return ok[0];
  }
  function distTo(g) {
    const p = me();
    if (g.kind === 'npc') { const h = npcHome[g.npc]; if (!h) return 9999; return h.zone === p.zone ? Math.hypot(h.x - tileOfSub(p)[0], h.y - tileOfSub(p)[1]) : 500; }
    return 0;
  }

  function vendorFor(kind) {
    // nearest vendor (this zone first, else the hub), for selling; potion vendors for buying
    const p = me();
    const list = Object.entries(C.npcs).filter(([nid, n]) => n.vendor && n.vendor.items && n.vendor.items.length && npcHome[nid] && (kind !== 'potion' || VENDORS_POTION.includes(nid)));
    const here = list.filter(([nid]) => npcHome[nid].zone === p.zone);
    const pick = (here.length ? here : list.filter(([nid]) => navRoute(p.zone, npcHome[nid].zone)))
      .sort((a, b) => (navRoute(p.zone, npcHome[a[0]].zone) || []).length - (navRoute(p.zone, npcHome[b[0]].zone) || []).length
        || Math.hypot(npcHome[a[0]].x - tileOfSub(p)[0], npcHome[a[0]].y - tileOfSub(p)[1]) - Math.hypot(npcHome[b[0]].x - tileOfSub(p)[0], npcHome[b[0]].y - tileOfSub(p)[1]))[0];
    return pick ? pick[0] : null;
  }

  /** go to an npc; once in reach run `onReach(npcEnt)` (returns true when the errand is finished) */
  // a start realm reached by a ride (the Emberpeak ore cart, the Valewyn ferry) has no road out: take the ride whose
  // master stands in this zone and whose far end reaches the zone I want (audit 2026-11-23: before, the Warden and the
  // Mender stood in their realms at level 8 for five hours, the last hand-in up in Willowmere)
  function rideOut(zone) {
    const here = me().zone;
    if (zb(here) === zb(zone) || navRoute(here, zone)) return null;
    return Object.values((C.travel && C.travel.rides) || {}).find((rd) => npcHome[rd.npc] && npcHome[rd.npc].zone === here
      && (zb(rd.zone) === zb(zone) || navRoute(rd.zone, zone))) || null;
  }
  function takeRide(rd) {
    const n = npcEnt(rd.npc);
    if (!n || me().flight) { hold(0, 0); return; }
    const r = walkToEnt('ride:' + rd.npc, n, 30);
    if (n.zone === me().zone && (r === 'arrived' || dpx(me(), n) <= 36)) { hold(0, 0); if (now() % 20 === 0) { cmd({ t: 'ride', npc: n.id }); R.counters.rides = (R.counters.rides || 0) + 1; } }
  }
  const reachable = (zone) => zb(zone) === zb(me().zone) || !!navRoute(me().zone, zone) || !!rideOut(zone);
  function goNpc(g, tpl, onReach) {
    const n = npcEnt(tpl);
    if (!n) { viol('npc_missing', { key: tpl, npc: tpl }); goalBan.set(g.key, now() + 600 * 20); return; }
    if (me().flight) { hold(0, 0); return; }
    { const rd = n.zone !== me().zone ? rideOut(n.zone) : null; if (rd && rd.npc !== tpl) return goNpc(g, rd.npc, (rn) => { cmd({ t: 'ride', npc: rn.id }); R.counters.rides = (R.counters.rides || 0) + 1; }); }
    const r = walkToEnt('npc:' + tpl, n, 30);
    if (r === 'fail') { const f = (route && route.fails) || 0; if (f > 3) { viol('npc_unreachable', { key: tpl, npc: tpl, from: me().zone, tile: tileOfSub(me()) }); goalBan.set(g.key, now() + 300 * 20); } return; }
    if (n.zone === me().zone && (r === 'arrived' || dpx(me(), n) <= 36)) { hold(0, 0); onReach(n); }
  }

  let errand = null;   // multi-tick npc business: { key, step, n }
  function runGoal(g) {
    const p = me();
    switch (g.kind) {
      case 'npc':
        goNpc(g, g.npc, (n) => {
          if (!errand || errand.key !== g.key) errand = { key: g.key, step: 0, at: now() };
          if (errand.step === 0) { cmd({ t: 'interact', id: n.id }); errand.step = 1; return; }
          if (errand.step === 1) {
            if (g.act === 'accept') cmd({ t: 'quest_accept', quest: g.quest });
            if (g.act === 'turnin') cmd({ t: 'quest_turnin', quest: g.quest, choice: rewardChoice(g.quest) });
            if (g.act === 'train') { const tr = trainable().filter((a) => trainCost(a.level) <= (p.gold || 0)); if (tr[0]) cmd({ t: 'train', ability: tr[0].id, npc: n.id }); }
            if (g.act === 'buy_mount') cmd({ t: 'buy', npc: n.id, item: g.item });
            errand.step = 2; return;
          }
          // step 2: the result shows next tick; ban this exact goal a moment so a refused one does not loop
          goalBan.set(g.key, now() + 10 * 20);
          errand = null; goal = null;
        });
        return;
      case 'vendor': {
        const v = g.vendor || vendorFor('sell');
        if (!v) { goalBan.set(g.key, now() + 300 * 20); return; }
        goNpc(g, v, (n) => {
          if (!errand || errand.key !== g.key) { errand = { key: g.key, step: 0 }; cmd({ t: 'interact', id: n.id }); return; }
          // one sale per tick, read the bag fresh every time (indexes shift after each sale)
          const s = sellable();
          if (s.length) { const k = s[0]; const it = hud().bag.items[k]; cmd({ t: 'sell', npc: n.id, bag: k, item: it.item }); return; }
          shopping(n);
          if (g.key === 'restock') R.counters.restock++;
          errand = null; goal = null; goalBan.set(g.key, now() + (g.key === 'restock' ? 300 : 30) * 20);
        });
        return;
      }
      case 'hunt': return hunt(g);
      case 'node': return gather(g);
      case 'area': {
        const a = areaRect(g.zone, g.area);
        if (!a) { viol('explore_area_missing', { key: g.zone + ':' + g.area, quest: g.quest, area: g.area }); goalBan.set(g.key, now() + 3600 * 20); return; }
        const cx = a.x + (a.w >> 1), cy = a.y + (a.h >> 1);
        const r = walkTo('area:' + g.area, g.zone, (x, y) => x >= a.x && y >= a.y && x < a.x + a.w && y < a.y + a.h, [cx, cy]);
        if (r === 'fail' && (route && route.fails) > 3) { viol('area_unreachable', { key: g.area, quest: g.quest, zone: g.zone, area: g.area }); goalBan.set(g.key, now() + 600 * 20); }
        return;
      }
      case 'escort': return escort(g);
      case 'bind': {
        const l = g.lantern;
        const r = walkTo('bind:' + l.id, p.zone, (x, y) => x === l.x && y === l.y, [l.x, l.y]);
        if (r === 'fail') goalBan.set(g.key, now() + 600 * 20);
        if (r === 'arrived') { hold(0, 0); g.wait = (g.wait || 0) + 1; if (g.wait > 15) { if (!(me().lantern && me().lantern.id === l.id)) viol('lantern_did_not_bind', { key: l.id, zone: p.zone, lantern: l.id }); goalBan.set(g.key, now() + 600 * 20); goal = null; } }
        return;
      }
      case 'grind': return grind(g);
    }
  }

  function shopping(n) {
    const p = me();
    const tpl = n.template;
    const reserve = Math.min(...trainableSoon().map((a) => trainCost(a.level)), 999) === 999 ? 0 : trainableSoonCost();
    if (NEW) {
      // bot2 (punch 5): any seller of potions; keep 10 heals (Hi-Potions from level 8 where sold) and 5 ethers for a mana class
      const stock = stockOf(tpl);
      let spare = (p.gold || 0) - reserve - 10;
      const heal = p.level >= 8 && stock.includes('hi_potion') ? 'hi_potion' : stock.includes('potion') ? 'potion' : null;
      if (heal && bagFree() >= 1) {
        const each = C.items[heal].price || 1, q = Math.min(10 - healCount(), Math.floor(spare / each));
        if (q > 0) { cmd({ t: 'buy', npc: n.id, item: heal, qty: q }); inc(R.counters.bought, heal, q); spare -= q * each; }
      }
      const eth = p.level >= 8 && stock.includes('hi_ether') ? 'hi_ether' : stock.includes('ether') ? 'ether' : null;
      if (usesMana() && eth && bagFree() >= 2) {
        const each = C.items[eth].price || 1, q = Math.min(5 - manaCount(), Math.floor(spare / each));
        if (q > 0) { cmd({ t: 'buy', npc: n.id, item: eth, qty: q }); inc(R.counters.bought, eth, q); }
      }
    } else if (VENDORS_POTION.includes(tpl)) {
      const pots = countItem('potion');
      const spare = (p.gold || 0) - reserve - 10;
      if (pots < 4 && spare >= 8 && bagFree() >= 1) { const q = Math.min(4 - pots, Math.floor(spare / 4)); if (q > 0) { cmd({ t: 'buy', npc: n.id, item: 'potion', qty: q }); inc(R.counters.bought, 'potion', q); } }
      if (usesMana() && countItem('ether') < 2 && spare >= 30 && bagFree() >= 2) { cmd({ t: 'buy', npc: n.id, item: 'ether', qty: 2 }); inc(R.counters.bought, 'ether', 2); }
    }
    if (tpl === 'pell' && (p.bags || ['starter_satchel']).length < 2 && (p.gold || 0) - reserve >= 60 && bagFree() >= 1) { cmd({ t: 'buy', npc: n.id, item: 'travel_satchel', qty: 1 }); inc(R.counters.bought, 'travel_satchel'); }
  }
  function trainableSoon() { const p = me(); return clsDef.abilities.filter((a) => !p.known.includes(a.id) && a.level <= p.level + 2); }
  function trainableSoonCost() { return trainableSoon().reduce((s, a) => s + trainCost(a.level), 0); }

  // toughGap: a `tough` foe (the Gorse Boar) only this many levels over me at most (grinding: none over; fix20)
  function pickMob(templates, zone, minLevel = 0, maxGap = 3, region = null, toughGap = null, allowHot = false) {
    const p = me();
    if (zb(p.zone) !== zb(zone)) return null;
    zone = p.zone;
    const foes = zoneFoes(zone);
    const cands = [];
    for (const m of foes) {
      if (!templates.includes(m.template)) continue;
      if ((blacklist.get(m.id) || 0) > now()) continue;
      if (m.level < minLevel || m.level > p.level + maxGap) continue;
      if (toughGap != null && m.level > p.level + toughGap && ((m.mob && m.mob.traits) || []).includes('tough')) continue;
      if (m.tagger && m.tagger !== p.id) continue;
      if (m.ai && m.ai.mode === 'reset') continue;
      if (region && mobRegion(m) !== region) continue;
      if (!allowHot && mobHot(m)) continue;          // bot2: not on ground that killed me twice in 20 minutes
      cands.push([dpx(m, p), m]);
    }
    if (!cands.length) return null;
    cands.sort((a, b) => a[0] - b[0]);
    // pull one at a time (fix20): of the nearest few, a foe with awake friends round it (its camp, its family's social
    // call, a patrol walking by) costs as much as walking 12 tiles further for each friend, one above my level 24
    let best = null, bd = 1e9;
    for (const [d0, m] of cands.slice(0, 6)) { const d = d0 + 16 * 12 * addsNear(m, foes); if (d < bd) { bd = d; best = m; } }
    return best;
  }
  /** The live hostile foes in a zone (one pass over the world a tick). */
  let zfCache = null;
  function zoneFoes(zone) {
    if (zfCache && zfCache.t === now() && zfCache.zone === zone) return zfCache.list;
    const list = ents().filter((m) => isHostileMob(m) && m.zone === zone);
    zfCache = { t: now(), zone, list };
    return list;
  }
  /** Awake hostile foes that a pull of `m` would likely bring (within 5 tiles of it, 7 for a patrol), weighted by level. */
  function addsNear(m, foes) {
    const L = me().level;
    let n = 0;
    for (const o of foes) {
      if (o === m || !isHostileMob(o) || o.zone !== m.zone || (o.ai && (o.ai.mode === 'reset' || o.ai.mode === 'combat'))) continue;
      if ((C.mobs[o.template] || {}).behavior === 'passive' || o.level < L - 4) continue;
      const r = o.spawn && o.spawn.patrol ? 7 : 5;
      if (dpx(o, m) <= r * 16) n += o.level > L ? 2 : 1;
    }
    return n;
  }
  /** the foe fight() is walking up to, when grind()/hunt() should keep it rather than re-rank (keptHuntTarget) */
  function committedFoe(templates) {
    if (!NEW || !pursuit) return null;
    const p = me();
    const m = ents().find((e) => e.id === pursuit.id);
    if (!m || !keptHuntTarget(pursuit, m, now(), { zone: p.zone, templates, blacklistUntil: blacklist.get(m.id), me: p.id, distPx: dpx(m, p) })) return null;
    return m;
  }
  function hunt(g) {
    if (dropStalled(g)) { hold(0, 0); return; }
    const p = me();
    let zone = g.zone;
    let spots = [];
    for (const tpl of g.mobs) spots.push(...mobSpots(tpl, zone, g.region).filter((s) => s.level >= (g.minLevel || 0)));
    if (!spots.length) { viol('kill_target_has_no_spawn', { key: g.mobs.join(','), quest: g.quest, mobs: g.mobs }); goalBan.set(g.key, now() + 3600 * 20); return; }
    // bot2 (punch 5): leave ground where I died twice in 20 minutes; a quest whose every camp is there waits 10 minutes
    let allowHot = false;
    if (NEW && R.deaths.length > 1) {
      const cool = spots.filter((s) => !hotAt(s.zone, s.x, s.y));
      if (cool.length) spots = cool;
      else if (!g.quest) allowHot = true;
      else if (g.quest) { goalBan.set(g.key, now() + 10 * MIN); goal = null; route = null; return; }
    }
    if (!spots.some((s) => s.zone === zone)) zone = spots[0].zone;
    spots = spots.filter((s) => s.zone === zone);
    // a camp next to a living rare or elite well above me is not a place to grind (a level 1 died 500 times grinding the
    // Gate Road South slimes beside Gutterlick); keep it only when nothing else is left
    const big = ents().filter((m) => isHostileMob(m) && m.zone === zone && (C.mobs[m.template] || {}).behavior !== 'passive'
      && ((C.mobs[m.template] || {}).rare || (C.mobs[m.template] || {}).elite) && m.level >= p.level + 2);
    const safe = spots.filter((s) => !big.some((m) => { const [mx, my] = tileOfSub(m); return Math.hypot(mx - s.x, my - s.y) <= 14; }));
    if (safe.length) spots = safe;
    if (p.zone === zone) {
      const k = committedFoe(g.mobs);
      if (k) { fight(k); return; }
      const m = pickMob(g.mobs, zone, g.minLevel || 0, g.maxGap ?? 2, g.region && spots.some((s) => s.region === g.region) ? g.region : null, g.toughGap ?? null, allowHot || !!g.allowHot);
      if (m && dpx(m, p) < 400) { fight(m); return; }
    }
    // walk to the spawn spot nearest my level (rotate between spots so a camp that is dead does not hold us)
    if (!g.spotIdx || (g.spotUntil || 0) < now()) {
      const sorted = [...spots].sort((a, b) => (a.level > p.level + 1) - (b.level > p.level + 1) || Math.abs(a.level - p.level) - Math.abs(b.level - p.level));
      g.spotIdx = sorted[rng.int(0, Math.min(sorted.length, 4) - 1)];
      g.spotUntil = now() + 40 * 20;
    }
    const s = g.spotIdx;
    const r = walkTo('spot:' + s.x + ',' + s.y, s.zone, (x, y) => Math.abs(x - s.x) + Math.abs(y - s.y) <= 2, [s.x, s.y]);
    if (r === 'arrived') g.spotUntil = Math.min(g.spotUntil, now() + 3 * 20);
  }
  function gather(g) {
    const p = me();
    if (p.questChannel || p.lampCast || p.inkCast) { hold(0, 0); return; }
    const srcs = nodeSources(g.item);
    const zone = srcs[0].zone;
    const lamps = lampIdsFor(g.item);
    const mark = inkMarkFor(g.item);
    // inkedretry (2026-12-14, backlog 150): the cast took, the mark is inked and the note is in the bag, but the goal is only
    // chosen again every 2 s: the bot stood there and used the mark 2 more times ("inked"), 13 to 20 fails in a 45 to 50 run.
    // The HUD shows both facts, so move on at once. A mark inked earlier whose note a quest still needs is used again.
    if (NEW && markSpent(p, mark, QS.needsItem(p, g.item))) { goal = null; route = null; hold(0, 0); return; }
    const cands = ents().filter((e) => e.kind === 'object' && e.node && (e.node.item === g.item || (lamps && lamps.includes(e.node.lamp)) || (mark && e.node.mark === mark)) && e.zone === zone && !e.dead && (e.node.lamp || e.node.mark ? true : now() >= (e.node.readyAt || 0))
      && !(e.node.perPlayer && (p.nodesUsed || []).includes(e.template)) && (blacklist.get(e.id) || 0) <= now());
    if (!cands.length) {
      // all picked: wait at the first node spot (they respawn)
      const s = srcs[0];
      walkTo('nodewait:' + g.item, zone, (x, y) => Math.abs(x - s.x) + Math.abs(y - s.y) <= 3, [s.x, s.y]);
      return;
    }
    if (p.zone === zone) cands.sort((a, b) => dpx(a, p) - dpx(b, p));
    const n = cands[0];
    if (p.zone === zone && dpx(p, n) <= 30) {
      hold(0, 0);
      // the 20 s clock counts time spent standing at this node: a fight or a walk away in between starts it again (before,
      // a bot pulled off a node by a foe came back to it after the fight and called it "never gives" at once: audit 2026-11-23)
      if (!g.tried || g.tried.id !== n.id || now() - g.tried.last > 40) g.tried = { id: n.id, at: now(), last: now() };
      g.tried.last = now();
      if (now() - g.tried.at > 20 * 20) { blacklist.set(n.id, now() + 60 * 20); viol('node_never_gives', { key: n.template, node: n.template, item: g.item, fails: g.tried.fails || null }); return; }
      if ((now() - g.tried.at) % 10 === 0) cmd({ t: 'interact', id: n.id });
      return;
    }
    const wr = walkToEnt('node' + n.id, n, 24);
    // the tile counts as next to it, the feet do not (the same 30 px gap as a fight): step straight at it
    if (wr === 'arrived' && p.zone === n.zone) { const ddx = n.x - p.x, ddy = n.y - p.y; hold(Math.abs(ddx) > 2 * SUB ? Math.sign(ddx) : 0, Math.abs(ddy) > 2 * SUB ? Math.sign(ddy) : 0); }
  }
  function escort(g) {
    const p = me();
    const e = escortEnt();
    const o = g.obj;
    if (!e) {
      // the escort npc is gone (restored save): abandon and re-take the quest, as a player would once they notice
      const s = p.quests[g.quest];
      if (!s || s.state !== 'active') return;
      g.missing = (g.missing || 0) + 1;
      if (g.missing > 100 && !g.retook) { cmd({ t: 'quest_abandon', quest: g.quest }); g.retook = true; viol('escort_missing', { key: g.quest, quest: g.quest, note: 'escort quest active but no escort npc in the world for 5 s' }); }
      return;
    }
    g.missing = 0;
    if (!e.escort.following || dpx(p, e) > 120) { walkToEnt('escort' + e.id, e, 24); return; }
    // wait for her when she lags
    if (dpx(p, e) > 56) { hold(0, 0); return; }
    walkTo('escortto:' + g.quest, o.to.zone, (x, y) => x === o.to.x && y === o.to.y, [o.to.x, o.to.y]);
  }
  function grind(g) {
    const p = me();
    // the level band: since the one world (2026-11-21) the areas are regions of zone 'world' (layout.js), so the pool is
    // every open-world spawn near my level, wherever it stands; hunt() walks to the camp whose level is closest
    const pool = new Set();
    let zonePick = null;
    // the zone I stand in first (a start realm reached by a ride has no road out: wave 3), then the rest
    const order = [C.zones[p.zone], ...Object.values(C.zones).filter((z) => z.id !== p.zone)].filter(Boolean);
    // bot2 (punch 5): skip camps on ground that killed me twice in 20 minutes (when that leaves nothing, grind as before)
    let hotOk = false;
    // a foe that killed me twice in the last 20 minutes while grinding is left out of the pool for now (a player stops
    // pulling the camp that keeps killing them): before, a level 16 to 19 bot died 200 times to the tower sentinels'
    // packs by the Watchtower's foot, a corpse run from Odo's hut lantern each time
    const killedMe = (t) => R.deaths.filter((d) => d.killer === t && d.goal === 'grind' && d.min >= simMin() - 20).length >= 2;
    let tpls = [];
    for (const avoid of NEW ? [true, false] : [false]) {
      hotOk = !avoid;
      pool.clear(); zonePick = null;
      for (const z of order) {
        if (z.kind === 'dungeon' || z.kind === 'cave' || z.instanced) continue;
        for (const s of z.spawns || []) if (!s.night && s.level >= p.level - 2 && s.level <= p.level + 1 && !(avoid && hotAt(z.id, s.x, s.y))) { pool.add(s.mob); zonePick = zonePick || z.id; }
      }
      // worldstuck 2026-12-09 (backlog 79): stop at the first pass that leaves a foe to fight, not the first that finds a
      // camp. On the moor at 17 to 18 the cool-ground pass found only the gorse boars, which had just killed me twice;
      // the pool broke there, tpls came out empty and the bot stood on Odo's hut wake tile for 3.5 to 9 sim minutes.
      tpls = [...pool].filter((t) => !(C.mobs[t] && (C.mobs[t].elite || C.mobs[t].boss)) && !killedMe(t));
      if (tpls.length) break;
    }
    if (!tpls.length) return;
    const zg = C.zones[zonePick] ? zonePick : p.zone;
    if (p.zone === zg) {
      const k = committedFoe(tpls);
      if (k) { fight(k); return; }
      const m = pickMob(tpls, zg, p.level - 2, 1, null, 0, hotOk);
      if (m && dpx(m, p) < 300) { fight(m); return; }
    }
    // one hunt state for the whole grind (fix20: a fresh object every tick re-rolled the camp to walk to every tick, so the
    // bot dithered between camps and re-planned its path each tick)
    const hg = g.hunt || (g.hunt = { key: 'grind' });
    Object.assign(hg, { mobs: tpls, zone: zg, minLevel: p.level - 2, maxGap: 1, toughGap: 0, allowHot: hotOk });
    hunt(hg);
  }

  // ---------------------------------------------------------------- watchers
  const deadSince = new Map();
  // bot2: the last tick I hurt a foe, the last tick a foe hurt me (and which), and the back-off state (punch 6)
  let lastHitTick = -1e9, lastHurtTick = -1e9, lastHurtBy = null, backoff = null, backoffEnd = -1e9, lastDmg = null;
  let gearCount = null, lastHp = null;
  function watch(events) {
    const p = me();
    if (!p) { R.errors.push({ min: simMin(), error: 'player entity vanished' }); return; }
    // invariants on me
    if (!Number.isFinite(p.gold) || p.gold < 0) viol('negative_gold', { key: 'g', gold: p.gold });
    if (!Number.isInteger(p.gold)) viol('fractional_gold', { key: 'g', gold: p.gold });
    if (p.hp > p.hpMax) viol('hp_over_max', { key: 'me:' + (now() / 200 | 0), hp: p.hp, hpMax: p.hpMax });
    if (p.hp < 0 || !Number.isFinite(p.hp)) viol('bad_hp', { key: 'me', hp: p.hp });
    if (p.xp < 0 || (p.level < C.progression.maxLevel && p.xp >= C.progression.xpToNext[p.level])) viol('xp_out_of_range', { key: 'x' + p.level, xp: p.xp, level: p.level });
    { const cap = bagCapacity(p, C); if ((p.bag || []).length > cap) viol('bag_over_capacity', { key: 'b', n: p.bag.length, cap }); }
    for (const s of p.bag || []) { const d = C.items[s.item]; if (!d) viol('unknown_item', { key: s.item, item: s.item }); else if (s.qty > (s.inst ? 1 : d.stack || 1) || s.qty < 1) viol('bad_stack', { key: s.item, item: s.item, qty: s.qty }); }
    if (p.res && (p.res.cur > p.res.max + 1e-6 || p.res.cur < -1e-6)) viol('resource_out_of_range', { key: p.res.kind, cur: p.res.cur, max: p.res.max });
    // gear conservation: instanced or equippable items held (bag + worn) change only through loot / reward / buy / buyback / sell
    const gc = (p.bag || []).filter((s) => { const d = C.items[s.item]; return d && (d.kind === 'weapon' || d.kind === 'armor'); }).length + Object.keys(p.equip || {}).filter((k) => p.equip[k]).length;
    if (gearCount != null) {
      let exp = gearCount;
      for (const ev of events) {
        if (ev.id !== id) continue;
        const isGear = (it) => { const d = C.items[it]; return d && (d.kind === 'weapon' || d.kind === 'armor'); };
        if (ev.type === 'loot') for (const it of ev.items || []) if (isGear(it.item)) exp += it.qty;
        if (ev.type === 'quest' && ev.kind === 'turnin') for (const it of ev.items || []) if (isGear(it.item)) exp += it.qty;
        if (ev.type === 'inventory' && (ev.kind === 'buy' || ev.kind === 'buyback') && isGear(ev.item)) exp += ev.qty || 1;
        if (ev.type === 'inventory' && ev.kind === 'sell' && isGear(ev.item)) exp -= ev.qty || 1;
      }
      if (exp !== gc) viol('gear_count_changed', { key: 't' + now(), expected: exp, got: gc, events: events.filter((e) => e.id === id && /inventory|loot|quest/.test(e.type)).map((e) => e.type + ':' + (e.kind || '')) });
    }
    gearCount = gc;
    // world invariants every 5 s
    if (now() % 100 === 0) {
      for (const e of ents()) {
        if ((e.kind !== 'mob' && e.kind !== 'player') || e.dead) continue;
        const Z = C.zones[e.zone];
        if (!Z) { if (e.zone !== '_gone') viol('entity_in_unknown_zone', { key: e.id, id: e.id, zone: e.zone }); continue; }
        // a riding or flying player follows a route over water or terrain by design; ride routes are checked
        // statically in qa/world/ride_routes.test.mjs (backlog 81, wallclip finding 2)
        if (!(e.kind === 'player' && e.flight) && boxHitsSolid(Z, e.x, e.y)) {
          const fly = C.mobs[e.template] && C.mobs[e.template].flying;
          viol('entity_inside_wall', { key: (e.template || 'player') + '@' + e.zone + ':' + tileOfSub(e).join(','), entKind: e.kind, template: e.template, zone: e.zone, tile: tileOfSub(e), flying: !!fly });
        }
        if (e.hp > e.hpMax) viol('hp_over_max', { key: (e.template || 'p') + e.id, id: e.id, template: e.template, hp: e.hp, hpMax: e.hpMax });
        if (e.kind === 'mob' && e.spawn && !e.spawn.temporary) {
          const dx = (e.x - e.spawn.x) / TILE, dy = (e.y - e.spawn.y) / TILE;
          if (Math.hypot(dx, dy) > 60) viol('mob_far_from_spawn', { key: e.template + e.id, template: e.template, zone: e.zone, tiles: Math.round(Math.hypot(dx, dy)), mode: e.ai && e.ai.mode });
        }
      }
      // mobs that never respawn
      for (const e of ents()) {
        if (e.kind !== 'mob') continue;
        if (!e.dead) { deadSince.delete(e.id); continue; }
        if (e.nightHidden || e.realmParked || (e.spawn && (e.spawn.temporary || e.spawn.night))) continue;   // realmParked: the tide's drowned, the Gate's waves (src/sim/realm_mech.js)
        if (!deadSince.has(e.id)) deadSince.set(e.id, now());
        const exp = respawnBoundSec(C, e) * 20;   // a rare: the top of its 30 to 60 min window (respawnBoundSec)
        if (now() - deadSince.get(e.id) > exp + 180 * 20) viol('mob_never_respawned', { key: e.template + e.id, template: e.template, id: e.id, zone: e.zone, deadForSec: Math.round((now() - deadSince.get(e.id)) / 20), expectedSec: exp / 20 });
      }
    }
    // events
    for (const ev of events) {
      const mine = ev.id === id || ev.src === id;
      if (ev.type === 'cast_fail' && ev.src === id) inc(R.counters.castFail, ev.ability + ':' + ev.reason);
      if (ev.type === 'cmd_reject' && ev.id === id) inc(R.counters.reject, ev.cmd + ':' + ev.reason);
      if (ev.type === 'inventory_fail' && ev.id === id) inc(R.counters.invFail, ev.cmd + ':' + ev.reason);
      if (ev.type === 'train_fail' && ev.id === id) inc(R.counters.trainFail, ev.reason);
      if (ev.type === 'talent_fail' && ev.id === id) inc(R.counters.talentFail, ev.reason);
      if (ev.type === 'interact_fail' && ev.src === id) { inc(R.counters.interactFail, ev.reason); if (goal && goal.tried && goal.tried.id === ev.id) inc(goal.tried.fails || (goal.tried.fails = {}), ev.reason); }
      if (ev.type === 'damage' && ev.amount > 0) { if (ev.src === id && ev.dst !== id) lastHitTick = now(); if (ev.dst === id && ev.src !== id) { lastHurtTick = now(); lastHurtBy = ev.src; } if (ev.dst === id) { const s0 = w.get(ev.src); lastDmg = { ability: ev.ability || null, src: s0 ? s0.template || s0.kind : null, level: s0 ? s0.level ?? null : null, periodic: !!ev.periodic, tick: now() }; } }
      if (ev.type === 'mount_fail' && ev.id === id) inc(R.counters.mountFail, ev.reason || '?');
      if (ev.type === 'inventory' && ev.id === id && ev.kind === 'buy' && C.items[ev.item] && C.items[ev.item].kind === 'mount') R.counters.mountBuy[ev.item] = { level: me().level, min: simMin(), cost: ev.cost };
      if (ev.type === 'threat' && ev.top === id && !pullAt.has(ev.mob)) pullAt.set(ev.mob, ev.tick);
      if (ev.type === 'threat' && ev.top === null) { pullAt.delete(ev.mob); hitAt.delete(ev.mob); }
      if (ev.type === 'damage' && ev.src === id && ev.dst !== id && ev.amount > 0) { if (!pullAt.has(ev.dst)) pullAt.set(ev.dst, ev.tick); if (!hitAt.has(ev.dst)) hitAt.set(ev.dst, ev.tick); }
      if (ev.type === 'death' && ev.kind === 'mob') {
        if (ev.tagger === id && pullAt.has(ev.id)) {
          const m = w.get(ev.id);
          R.kills.push({ min: simMin(), level: me().level, mob: ev.template, mobLevel: m ? m.level : null, fromPull: +((ev.tick - pullAt.get(ev.id)) / 20).toFixed(2),
            fromHit: hitAt.has(ev.id) ? +((ev.tick - hitAt.get(ev.id)) / 20).toFixed(2) : null, hpLeft: +(me().hp / me().hpMax).toFixed(2) });
        }
        pullAt.delete(ev.id); hitAt.delete(ev.id);
      }
      if (!mine) {
        if (ev.type === 'death' && ev.tagger === id) {
          inc(R.counters.kills, ev.template);
          // fangsbounty: a kill of the active drop goal's source foe counts toward its give-up (dropStalled)
          if (goal && goal.key.startsWith('drop:') && (goal.mobs || []).includes(ev.template)) { const wv = dropWatch.get(goal.key); if (wv) wv.kills++; }
        }
        continue;
      }
      if (ev.type === 'level') {
        R.levels.push({ level: ev.level, min: simMin() });
        for (const a of clsDef.abilities) if (a.level === ev.level && a.level > 1) { const r = trainerRow(a.id, a.level); r.reachedMin = simMin(); r.goldAtReach = me().gold; }
      }
      if (ev.type === 'train') { const r = trainerRow(ev.ability, (clsDef.abilities.find((a) => a.id === ev.ability) || {}).level); r.trainedMin = simMin(); r.goldAtTrain = ev.gold + ev.cost; R.goldBy.spentTrain += ev.cost; }
      if (ev.type === 'death' && ev.id === id) {
        const killer = ev.killer ? w.get(ev.killer) : null;
        const kr = deathKiller(killer, lastDmg, now());   // falls back to lastDmg.src when the killer entity is gone (bots150: 14 null)
        // `foes`: every foe that had me on its threat list when I fell (template@level), to tell a pull chain from a bad 1v1
        const foes = lastFoes.map((m) => m.template + '@' + m.level);
        R.deaths.push({ min: simMin(), level: p.level, zone: p.zone, tile: tileOfSub(p), killer: kr.killer, killerLevel: kr.killerLevel, goal: goal ? goal.key : null, lantern: p.lantern ? `${p.lantern.zone}:${p.lantern.id}` : null, foes, ...(NEW && lastDmg ? { lastDmg: { ...lastDmg, ago: +((now() - lastDmg.tick) / 20).toFixed(1) } } : {}) });
        // bot2: the second death on one patch of ground in 20 minutes: from now the bot leaves it (hotAt)
        if (NEW && hotAt(p.zone, ...tileOfSub(p)) && R.deaths.filter((d) => d.min >= simMin() - HOT_MIN && zb(d.zone) === zb(p.zone) && Math.hypot(d.tile[0] - tileOfSub(p)[0], d.tile[1] - tileOfSub(p)[1]) <= HOT_R).length === 2) R.counters.areaLeft++;
        if (NEW && backoff) { backoff = null; backoffEnd = now(); }
        // a death loop (a level 9 died 30 times to Corvina Ninecoats walking to the Ridge Path talk): three deaths on one goal
        // in 15 sim minutes put that goal aside for 20 minutes, the way a player would go and do something else first
        const gk = goal ? goal.key : null;
        if (gk && R.deaths.filter((d) => d.goal === gk && d.min >= simMin() - 15).length >= 3) { goalBan.set(gk, now() + 20 * MIN); viol('death_loop', { key: gk, goal: gk, killer: kr.killer }); goal = null; route = null; }
      }
      if (ev.type === 'respawn') { const d = R.deaths[R.deaths.length - 1]; if (d) { d.wokeAt = `${ev.zone}:${ev.x},${ev.y}`; d.wokeMin = simMin(); } }
      if (ev.type === 'quest') {
        const q = R.quests[ev.quest] || (R.quests[ev.quest] = { accept: null, ready: null, done: null, fails: 0 });
        if (ev.kind === 'accept') q.accept = simMin();
        if (ev.kind === 'complete') q.ready = simMin();
        if (ev.kind === 'turnin') q.done = simMin();
        if (ev.kind === 'fail') q.fails++;
        if (ev.kind !== 'abandon') lastProgress = now();
      }
      if (ev.type === 'gold') { if (ev.source === 'loot') R.goldBy.loot += ev.amount; if (ev.source === 'quest') R.goldBy.quest += ev.amount; if (ev.source === 'sell') { R.goldBy.sell += ev.amount; R.counters.sold++; } if (ev.source === 'buy') R.goldBy.spentBuy -= ev.amount; }
      if (ev.type === 'xp') { if (ev.amount > 0) lastProgress = now(); const q = ev.source === 'quest' && ev.quest && C.quests[ev.quest] && C.quests[ev.quest].bounty ? 'bounty' : ev.source || 'other'; inc(R.counters.xpBy, q, ev.amount || 0); const lv = String(me().level); const xl = R.counters.xpByLevel[lv] || (R.counters.xpByLevel[lv] = {}); inc(xl, q, ev.amount || 0); }
      if (ev.type === 'b2_fail' && ev.id === id) inc(R.counters.b2Fail, (ev.reason || '?') + ':' + (ev.node || ev.ability || ''));
      if (ev.type === 'inventory' && ev.kind === 'use') R.counters.potions++;
      if (ev.type === 'inventory' && ev.kind === 'equip') R.counters.equips++;
      if (ev.type === 'sit') R.counters.sits++;
    }
    if (now() % MIN === 0) { R.gold.push([simMin(), p.gold]); inc(R.counters.zoneMin, p.zone); }
    void lastHp;
  }

  // ---------------------------------------------------------------- the per-tick brain
  let resting = false, think = 0, lastFoes = [];
  // terracebot (backlog 99): rest out of combat under 85% health, not 65%. Terrace deaths follow fights already lost when
  // friends join a pull (75 of 92 with 2+ foes on the bot); starting each pull healthier: 21 same-seed band-start pairs
  // 36 to 39, Keepers' Terrace 5.84 -> 3.59 deaths/h, 36 to 39 in 1.04x the minutes (D:/LQOnline/roadmap/done/terracebot.md)
  const REST_AT = 0.85;
  function tick(events) {
    const p = me();
    if (R.done) return;
    try { watch(events); } catch (err) { R.errors.push({ min: simMin(), error: 'watch: ' + (err.stack || err) }); }
    if (!p) { R.done = true; R.reason = 'no_player'; return; }
    if (p.level >= stopAt) { R.done = true; R.reason = 'level'; R.endMin = simMin(); hold(0, 0); return; }
    if (p.dead) { held = [0, 0]; route = null; resting = false; fightT = null; return; }
    // progress / stuck
    if (now() - lastProgress > 5 * MIN) {
      if (!stuckSince) {
        stuckSince = now();
        R.stuck.push({ min: simMin(), zone: p.zone, tile: tileOfSub(p), level: p.level, goal: goal ? goal.key : null, quests: activeQuests().map((q) => `${q}:${p.quests[q].counts.join('/')}`) });
        if (goal) goalBan.set(goal.key, now() + 10 * MIN);
        goal = null; route = null;
      }
    } else stuckSince = null;
    if (stuckSince && now() - stuckSince > 1 && now() - lastProgress > 5 * MIN) { lastProgress = now() - 2 * MIN; stuckSince = null; }

    // talents any time
    if ((think++ % 20) === 0) spendTalents();

    // in combat: fight whatever holds me (or my escort)
    const threats = threatsOnMe();
    lastFoes = threats;
    if (NEW && backoffTick(threats)) return;
    if (threats.length) {
      resting = false;
      if (NEW) {
        // bot2 (punch 5): drink the best heal at 40% health; an ether when dry and not in danger (one potion or ether a minute)
        const heal = hpFrac() < 0.4 && potReady() ? bestHave(HEAL) : null;
        if (heal) cmd({ t: 'use_item', item: heal });
        else if (usesMana() && resFrac() < 0.15 && hpFrac() >= 0.4 && potReady()) { const e = bestHave(MANA); if (e) cmd({ t: 'use_item', item: e }); }
      } else {
        if (hpFrac() < 0.3 && countItem('potion') > 0 && ((p.cd || {})['item:potion'] || 0) <= now()) { cmd({ t: 'use_item', item: 'potion' }); }
        if (usesMana() && resFrac() < 0.15 && countItem('ether') > 0 && ((p.cd || {})['item:potion'] || 0) <= now()) { cmd({ t: 'use_item', item: 'ether' }); }
      }
      const cur = fightT && threats.find((m) => m.id === fightT.id);
      fight(cur || threats[0]);
      return;
    }
    if (fightT) { fightT = null; if (p.autoOn) cmd({ t: 'attack', stop: true }); }
    if (p.cast) return;
    // rest
    if (!resting && (hpFrac() < REST_AT || (usesMana() && resFrac() < 0.35))) { resting = true; hold(0, 0); if (!p.inCombat) cmd({ t: 'sit' }); return; }
    if (resting) {
      R.counters.restSec += 0.05;
      if (hpFrac() >= 0.97 && (!usesMana() || resFrac() >= 0.92)) resting = false;
      else { hold(0, 0); if (!p.sitting && !p.inCombat && now() % 20 === 0) cmd({ t: 'sit' }); return; }
    }
    // gear: equip upgrades as soon as they show up
    if (now() % 20 === 0) {
      const up = bestUpgrade();
      if (up) { cmd({ t: 'equip', bag: up.k, item: up.it.item, ...(up.it.weaponType === 'dagger' ? { slot: up.slot } : {}) }); return; }
      const h = hud();
      if (h && (h.pendingLoot || []).length && bagFree() > 0) { cmd({ t: 'loot_take' }); return; }
      const bagItem = (p.bag || []).findIndex((s) => C.items[s.item] && C.items[s.item].kind === 'bag');
      if (bagItem >= 0) { cmd({ t: 'equip', bag: bagItem, item: p.bag[bagItem].item }); return; }
    }
    // goals
    if (!goal || now() % 40 === 0) {
      const g = chooseGoal();
      if (!goal || g.key !== goal.key) { goal = g; errand = null; R.goalsLog.push([simMin(), g.key]); if (R.goalsLog.length > 400) R.goalsLog.shift(); }
    }
    try { runGoal(goal); } catch (err) { R.errors.push({ min: simMin(), error: 'goal ' + (goal && goal.key) + ': ' + (err.stack || err) }); goalBan.set(goal.key, now() + 600 * 20); goal = null; }
  }

  // bot2 (rcbots punch 6): back off. In a fight where nothing has hurt anyone for 20 s (a foe I cannot reach or see holds me
  // in combat), or dry (mana or focus near empty) and not being hit, walk to the nearest ground 15+ tiles from every foe
  // that holds me, let them leash, and sit. Before, the Scribe stood 130 sim minutes beside a lantern (4,958 Inkbolt
  // "resource" fails) and the Mender 150 minutes by a shut knot, in combat, never sitting. A foe that hurts me ends it.
  function lowRes() {
    const p = me();
    if (!p.res || !p.res.max) return false;
    return p.res.kind === 'mana' ? resFrac() < 0.08 : p.res.kind === 'focus' ? resFrac() < 0.1 : false;
  }
  function holders() { const p = me(); return ents().filter((m) => m.kind === 'mob' && !m.dead && m.zone === p.zone && m.threat && m.threat[p.id] != null); }
  function backoffTick(threats) {
    const p = me();
    if (backoff) {
      const hurt = lastHurtTick > backoff.since + 20;
      if (hurt) for (const mid of backoff.from) blacklist.delete(mid);
      let end = hurt || now() - backoff.since > 45 * 20 || (!p.inCombat && !threats.length);
      if (!end) {
        const r = walkTo(backoff.key, p.zone, backoff.goal, null);
        if (r === 'arrived' || r === 'fail') end = true;
        else return true;
      }
      backoff = null; backoffEnd = now(); hold(0, 0); route = null;
      if (!hurt) resting = true;
      return false;
    }
    if (!p.inCombat || escortEnt() || now() - backoffEnd < 30 * 20) return false;
    const since = Math.max(lastHitTick, lastHurtTick, p.combatSince || 0);
    let why = null;
    if (now() - since > 20 * 20) why = 'stall';
    else if (lowRes() && now() - Math.max(lastHurtTick, p.combatSince || 0) > 8 * 20 && now() - lastHitTick > 3 * 20) why = 'dry';
    if (!why) return false;
    const hs = holders();
    if (!hs.length) return false;
    const at = hs.map((m) => tileOfSub(m));
    for (const m of hs) blacklist.set(m.id, now() + 40 * 20);
    backoff = { since: now(), from: hs.map((m) => m.id), key: 'backoff:' + now(), goal: (x, y) => at.every(([mx, my]) => Math.hypot(x - mx, y - my) >= 15) };
    fightT = null; if (p.autoOn) cmd({ t: 'attack', stop: true });
    R.counters.backoff++; inc(R.counters.backoffWhy, why);
    return true;
  }

  function report() {
    const p = me();
    const out = { ...R };
    delete out._vkeys;
    out.final = p ? { level: p.level, xp: p.xp, gold: p.gold, zone: p.zone, tile: tileOfSub(p), known: p.known, talents: p.talents, equip: p.equip, bags: p.bags, bagN: (p.bag || []).length, bag: (p.bag || []).map((b) => `${b.item}x${b.qty}`), questsDone: (p.questsDone || []).length, active: activeQuests() } : null;
    out.endMin = out.endMin ?? simMin();
    out.levelMin = {};
    for (const l of R.levels) out.levelMin[l.level] = l.min;
    return out;
  }

  return { id, tick, report, get done() { return R.done; }, me, R, walkTo, walkToEnt, hold, nav, get dbg() { return { route: route && { key: route.key, i: route.i, n: route.path && route.path.length, still: route.still, nudge: route.nudge, fails: route.fails }, held, goal: goal && goal.key, backoff: backoff && backoff.key }; } };
}
