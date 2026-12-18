// The ink rule (cap 50, stage 4, the Far Margin; D:/LQOnline/stage4/BRIEF_cap50_far_margin.md section 1.3, decision 3,
// Scott's 24 h default). Deterministic: every rule reads state.tick and the zone's own data, never a clock or Math.random.
// What a hero has inked lives on the hero (e.margin, a list of mark ids), so a save brings it back and a friend's ink
// stays theirs.
//
//   const MI = createMarginInk(X)  X = { state, content, emit, get, add, tileToSub, quests(), bagAdd, grantXp }
//   MI.tick()                      once a step, after the entities: the ink casts, the "once a fight" reset
//   MI.rise(m, src)                scripts.js cheatDeath: a plain foe in drafted ground rises at 30% (elites 15%) once
//                                  a fight; true when it rose (it does not die)
//   MI.sense(m, p, r)              ai.js aggroRadius: -1 when an `inkCalm` foe (the Half-Drawn) stands on ground the hero
//                                  (or the hero's party) has inked; otherwise r
//   MI.interact(p, t)              world.js interact: a hero inks a survey mark (a 3 s cast, broken by damage)
//   MI.drafted(m)                  is this foe on drafted ground for the heroes fighting it (tests, the rule)
//   MI.areaAt(zid, tx, ty)         the mark area a tile is in (or null: the hub, the roads between)
//   MI.publicOf(p)                 the snapshot field `margin` (the hero's inked marks), so the 3D view and the minimap
//                                  draw that hero's own map
//   MI.saveOf(p) / MI.restore(p, spec)   the additive save field `margin` (missing = none inked; SAVE_VERSION unchanged)
//
// The rule (zone.marks [{ id, x, y, area, kite? }], content.inkRules, content.inkQuests):
//   - Every mark names one area of its zone (zone.areas). That area is drafted ground for a hero until the hero inks its
//     mark; then it is inked for that hero for good.
//   - A plain foe that drops to 0 on drafted ground rises once a fight at `rise` of its health (an elite at `riseElite`);
//     rares and bosses never rise. The ground counts as inked if ANY hero fighting the foe, or anyone in that hero's
//     party, has inked it (friends who arrive late are not punished). A foe with `unInk` (the Blank Surveyor) makes the
//     ground within that many tiles of his fight drafted for everyone while he fights.
//   - Ink a mark: use it, `cast` seconds, broken by damage or by walking out of reach. The first inking pays `inkXpKills`
//     kills' XP at the area's top level, and a mark with `kite` teaches that flight point. Using a mark you already inked
//     does nothing, unless a quest needs that mark's survey note (content.inkQuests [{ mark, item }]): then the cast runs
//     again and the note goes in your bag.
// Events: cast_start / cast_stop { ability: 'margin_ink' }, margin { id, zone, mark, area, what: 'inked' }, unwritten
// { id, zone, x, y }, heal { ability: 'fm_unwritten' } (the risen foe's health), quest_hook lines, flight_point.
import { TILE } from './constants.js';
import { entsOfKind } from './entcache.js';

const HZ = 20;
export const INK = 'margin_ink';
export const INK_DEFAULTS = Object.freeze({ cast: 3, rise: 0.3, riseElite: 0.15, inkXpKills: 3, fade: 2 });
const REACH_PX = 64;              // px (16 a tile): the use range, and how far a hero may drift before the cast breaks

const cellOf = (e) => [Math.floor(e.x / TILE), Math.floor((e.y - 1) / TILE)];

export function createMarginInk(X) {
  const { state, content, emit, get } = X;
  const R = { ...INK_DEFAULTS, ...(content.inkRules || {}) };
  const zones = Object.values(content.zones || {}).filter((z) => z && Array.isArray(z.marks) && z.marks.length);
  const NOOP = { tick() {}, rise: () => false, sense: (m, p, r) => r, interact: () => false, drafted: () => false, areaAt: () => null,
    publicOf: () => ({}), saveOf: () => ({}), restore() {}, rules: R };
  if (!zones.length) return NOOP;

  // per zone: the mark areas' rects, mark by id, mark by area
  const Z = new Map();
  const markById = new Map();
  for (const z of zones) {
    const rects = [];
    const byArea = new Map();
    for (const m of z.marks) {
      const a = (z.areas || []).find((x) => x.id === m.area);
      if (!a) continue;
      rects.push(a);
      byArea.set(a.id, m);
      markById.set(m.id, { zone: z.id, mark: m, area: a });
    }
    // the smallest rect wins where two overlap (a sub-area inside a bigger one)
    rects.sort((a, b) => a.w * a.h - b.w * b.h);
    Z.set(z.id, { z, rects, byArea });
  }
  const now = () => state.tick;
  const mobDef = (m) => (content.mobs || {})[m.template] || {};
  const owned = (p) => (Array.isArray(p.margin) ? p.margin : []);

  function areaAt(zid, tx, ty) {
    const zz = Z.get(zid);
    if (!zz) return null;
    for (const a of zz.rects) if (tx >= a.x && ty >= a.y && tx < a.x + a.w && ty < a.y + a.h) return a.id;
    return null;
  }
  const markOfArea = (zid, area) => { const zz = Z.get(zid); return zz ? zz.byArea.get(area) || null : null; };
  /** Has this hero inked this area? */
  const heroInked = (p, zid, area) => { const m = markOfArea(zid, area); return !!m && owned(p).includes(m.id); };
  /** The heroes a foe's ground counts for: everyone on its threat list, its tagger, and their parties. */
  function heroesOf(m, extra = null) {
    const ids = new Set(Object.keys(m.threat || {}).map(Number));
    if (m.tagger != null) ids.add(m.tagger);
    if (extra && extra.kind === 'player') ids.add(extra.id);
    const out = [];
    const parties = new Set();
    for (const id of ids) { const p = get(id); if (p && p.kind === 'player') { out.push(p); if (p.party != null) parties.add(p.party); } }
    if (parties.size) for (const p of entsOfKind(state.ents, 'player')) if (p.party != null && parties.has(p.party) && !out.includes(p)) out.push(p);
    return out;
  }
  /** Is a living foe with `unInk` fighting near this one (the Blank Surveyor rubs the ground back to pencil)? */
  function unInked(m) {
    for (const o of entsOfKind(state.ents, 'mob')) {
      if (o.dead || o.zone !== m.zone) continue;
      const r = mobDef(o).unInk;
      if (!r || !o.ai || o.ai.mode !== 'combat') continue;
      if (Math.hypot(o.x - m.x, o.y - m.y) / TILE <= r) return true;
    }
    return false;
  }
  /** Drafted ground for the heroes fighting this foe? (false off the marks' areas: the hub, the roads' ends) */
  function drafted(m, src = null) {
    const [tx, ty] = cellOf(m);
    const area = areaAt(m.zone, tx, ty);
    if (!area) return false;
    if (unInked(m)) return true;
    return !heroesOf(m, src).some((p) => heroInked(p, m.zone, area));
  }

  // ---------------------------------------------------------------- the rise (scripts.js cheatDeath)
  function rise(m, src) {
    if (!m || m.kind !== 'mob' || !Z.has(m.zone) || m.inkRose) return false;
    const d = mobDef(m);
    if (d.boss || d.rare || d.unInk) return false;                  // rares, bosses and the Surveyor himself stay down
    const elite = !!(d.elite || (m.mob && m.mob.elite));
    if (!drafted(m, src)) return false;
    m.inkRose = true;
    const amt = Math.max(1, Math.round(m.hpMax * (elite ? R.riseElite : R.rise)));
    m.hp = amt;
    emit({ type: 'heal', src: m.id, dst: m.id, amount: amt, ability: 'fm_unwritten' });
    emit({ type: 'unwritten', id: m.id, zone: m.zone, x: m.x / 16, y: m.y / 16 });
    return true;
  }

  // ---------------------------------------------------------------- the Half-Drawn (ai.js aggroRadius)
  function sense(m, p, r) {
    if (!Z.has(m.zone) || p.zone !== m.zone || !mobDef(m).inkCalm) return r;
    const [tx, ty] = cellOf(m);
    const area = areaAt(m.zone, tx, ty);
    if (!area) return r;
    const party = p.party != null ? entsOfKind(state.ents, 'player').filter((q) => q.party === p.party) : [p];
    return party.some((q) => heroInked(q, m.zone, area)) ? -1 : r;
  }

  // ---------------------------------------------------------------- inking a mark
  const notesFor = (p, markId) => {
    const QS = X.quests ? X.quests() : null;
    if (!QS) return [];
    return (content.inkQuests || []).filter((q) => q.mark === markId && QS.needsItem(p, q.item));
  };
  function interact(p, t) {
    const id = t && t.node && t.node.mark;
    const ref = id && markById.get(id);
    if (!ref || p.zone !== ref.zone || p.dead) return false;
    if (Math.hypot(p.x - t.x, p.y - t.y) / 16 > REACH_PX) { emit({ type: 'interact_fail', src: p.id, id: t.id, reason: 'range' }); return false; }
    if (owned(p).includes(id) && !notesFor(p, id).length) {
      emit({ type: 'interact_fail', src: p.id, id: t.id, reason: 'inked' });
      emit({ type: 'quest_hook', id: p.id, lines: ['The mark is inked. This ground is drawn for good.'] });
      return false;
    }
    if (p.inkCast) return false;
    p.inkCast = { mark: id, obj: t.id, until: now() + Math.round(R.cast * HZ), hp: p.hp, ox: t.x, oy: t.y };
    emit({ type: 'cast_start', src: p.id, ability: INK, target: t.id, castTicks: Math.round(R.cast * HZ), node: id });
    return true;
  }
  function tickCast(p) {
    const c = p.inkCast;
    const ref = markById.get(c.mark);
    if (p.dead || p.hp < c.hp || !ref || p.zone !== ref.zone || Math.hypot(p.x - c.ox, p.y - c.oy) / 16 > REACH_PX) {
      p.inkCast = null;
      emit({ type: 'cast_stop', src: p.id, ability: INK, target: c.obj, reason: 'interrupt' });
      return;
    }
    c.hp = Math.max(c.hp, p.hp);                                     // a heal does not break it; only a drop does
    if (now() < c.until) return;
    p.inkCast = null;
    emit({ type: 'cast_stop', src: p.id, ability: INK, target: c.obj, reason: 'done' });
    const { mark, area, zone } = ref;
    if (!owned(p).includes(mark.id)) {
      p.margin = [...owned(p), mark.id];
      emit({ type: 'margin', id: p.id, zone, mark: mark.id, area: area.id, what: 'inked' });
      emit({ type: 'quest_hook', id: p.id, lines: [`The ink takes. ${area.name} is drawn for good.`] });
      const kx = content.progression && content.progression.killXp;
      const L = (area.levels && area.levels[1]) || p.level;
      if (kx && X.grantXp && R.inkXpKills > 0) X.grantXp(p, Math.round(R.inkXpKills * (kx.base + kx.perLevel * L)), 'explore', { mark: mark.id });
      const pts = content.travel && content.travel.flight && content.travel.flight.points;
      if (mark.kite && pts && pts[mark.kite]) {
        p.flights = p.flights || [];
        if (!p.flights.includes(mark.kite)) { p.flights.push(mark.kite); emit({ type: 'flight_point', id: p.id, point: mark.kite, name: pts[mark.kite].name }); }
      }
    }
    // a quest that needs this mark's survey note
    const QS = X.quests ? X.quests() : null;
    for (const q of notesFor(p, mark.id)) {
      if (X.bagAdd(p, q.item, 1, null, content) > 0) { emit({ type: 'loot', id: p.id, from: c.obj, gold: 0, items: [{ item: q.item, qty: 1 }] }); if (QS) QS.onBag(p); }
    }
    // partyuse (BACKLOG 187): a party member in the zone whose quest needs this mark's note gets one too (inking stays his own)
    if (QS && QS.partners) for (const m of QS.partners(p)) for (const q of notesFor(m, mark.id)) QS.shareItem(m, p, q.item, c.obj);
  }

  // ---------------------------------------------------------------- the marks' objects (what a hero uses)
  const PARKED = 1e9;               // never woken by the quest system's node clock (they are never dead)
  function spawnObjects() {
    const have = new Set();
    // a restored world (a saved or handed-off state, a replay) already holds them: adopt those, never add a second set
    for (const o of entsOfKind(state.ents, 'object')) if (o.node && o.node.mark && markById.has(o.node.mark)) have.add(o.node.mark);
    for (const { z } of Z.values()) for (const m of z.marks) {
      if (have.has(m.id) || !markById.has(m.id) || !X.add) continue;
      // the use spot is the walkable cell south of the pillar (the pillar's own cell is solid)
      const free = (cx, cy) => z.collision[cy] && z.collision[cy][cx] === '.';
      const [ox, oy] = [[0, 1], [-1, 0], [1, 0], [0, -1]].map(([dx, dy]) => [m.x + dx, m.y + dy]).find(([cx, cy]) => free(cx, cy)) || [m.x, m.y + 1];
      const [x, y] = X.tileToSub(ox, oy);
      X.add({
        id: state.nextId++, kind: 'object', zone: z.id, x, y, dir: 'down', moving: false, name: 'Survey Mark', level: 1, faction: 'neutral',
        sprite: 'fm_mark', template: m.id, hp: 1, hpMax: 1, res: null, target: null, cast: null, auras: [], cd: {}, gcdUntil: 0,
        dead: false, node: { item: null, respawn: 0, channel: R.cast, perPlayer: false, readyAt: PARKED, mark: m.id },
      });
    }
  }

  // ---------------------------------------------------------------- the tick
  let spawned = false;
  function tick() {
    if (!spawned) { spawned = true; spawnObjects(); }
    const heroes = entsOfKind(state.ents, 'player');
    for (const p of heroes) if (p.inkCast) tickCast(p);
    if (now() % 5 !== 0) return;
    // once a fight: a foe that rose may rise again only after it died (and respawned) or left the fight whole
    for (const m of entsOfKind(state.ents, 'mob')) {
      if (!m.inkRose) continue;
      if (m.dead || ((!m.ai || m.ai.mode !== 'combat') && m.hp >= m.hpMax)) m.inkRose = false;
    }
  }

  // ---------------------------------------------------------------- the snapshot, the save
  const publicOf = (p) => (owned(p).length ? { margin: [...owned(p)] } : {});
  const saveOf = (p) => (owned(p).length ? { margin: [...owned(p)] } : {});
  function restore(p, spec) {
    const L = spec && spec.margin;
    if (!Array.isArray(L)) return;
    p.margin = [...new Set(L.filter((id) => typeof id === 'string' && markById.has(id)))];
  }
  return { tick, rise, sense, interact, drafted, areaAt, publicOf, saveOf, restore, heroInked, rules: R };
}
