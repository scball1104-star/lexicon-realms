// The training range's engine room (BACKLOG 167): owns one sandbox (src/sim/range.js), runs its time, and answers the
// screen's questions in plain JSON. It runs in a Web Worker (range_worker.js) or, where a browser has none, on the page
// in small slices (range_client.js). Every number the screen shows comes from here, and here it comes from range.js.
//
//   const H = createRangeHost({ content, post, now, later, cancel });  H.handle(message);  H.stop()
//
// In:  { t: 'set', n, spec, targets, bar }      spec: { cls, level, gear, ranks, passives }; a fresh fight with that build
//      { t: 'play', auto, speed, paused }       any of them
//      { t: 'press', id }  { t: 'reset' }       use a skill; start the fight over
//      { t: 'hit', n, id }                      the whole chain of one hit (ids come in `state`), and the use of the skill behind it
//      { t: 'fair', n, spec, targets, bar, base }                      the average-dice fight, and `base`'s when given
//      { t: 'compare', n, spec, change, targets, bar, base, after }    what one talent does to every skill, then both fights
// Out: { t: 'ready' }  { t: 'state', ... } about ten a second  { t: 'progress', n, done, of }
//      { t: 'reply', n, ok, ... }  { t: 'fail', id, reason }           a press that the game refused
// A new fair or compare drops the one still running (it gets { ok: false, reason: 'dropped' }).
import { createRange, compareTalentSteps, averageFightSteps, recompute } from '../sim/range.js';
import { TICK_HZ } from '../sim/constants.js';

const BEAT = 50;                    // ms between turns of the clock
const SHOW = 100;                   // ms between `state` messages
const SLICE = 9;                    // ms of compare work between turns (one step can run longer)
const QUIET = 3 * TICK_HZ;          // the clock stops this long after the last thing happened, until the next press
const HOLD = 3 * TICK_HZ;           // a press made too early waits this long for its turn
export const FAIR_SECONDS = 60;
export const SPEEDS = [1, 5, 20];
const TREND_POINTS = 240;

/**
 * Auto-play: which skill of the bar to press next (range.js fight() takes it as a function). Summons, then toggles and
 * what raises damage, then damage over time, then long cooldowns, then the rest from left to right; a skill that spends Ink Marks
 * waits for three; one that only reaches foes round the hero is skipped when they stand farther off. Simple, not best play.
 */
export function chooser(R, bar, distance = 0) {
  const D = R.world.internals.data, rank = new Map(), marks = new Set(), skip = new Set();
  for (const id of bar) {
    const a = D.ability(R.hero, id) || {}, fx = a.effects || [], s = JSON.stringify(fx), reach = a.area && a.area.radius;
    if ((a.requires || {}).combo || /"scaleCombo":true/.test(s)) marks.add(id);
    if (a.target === 'none' && reach && reach < distance) skip.add(id);
    rank.set(id, fx.some((f) => f.type === 'summon' && f.object && (f.object.pet || f.object.copy)) ? 0 : a.toggle || (/"stat":"(damageDone|damageTaken|crit|autoSpeed)"/.test(s) && !/"type":"damage"/.test(s)) ? 1 : fx.some((f) => f.type === 'aura' && f.aura && (f.aura.tick || []).some((x) => x.type === 'damage')) && !a.castTime ? 2 : a.cooldown ? 3 : marks.has(id) ? 4 : 5);
  }
  const order = bar.filter((id) => !skip.has(id)).sort((a, b) => rank.get(a) - rank.get(b));
  return () => order.find((id) => R.canUse(id) && (!marks.has(id) || ((R.hero.combo && R.hero.combo.n) || 0) >= 3)) || null;
}

export function createRangeHost({ content, post, now = () => Date.now(), later = (f, ms) => setTimeout(f, ms), cancel = (id) => clearTimeout(id) }) {
  let R = null, spec = null, next = null, bar = [], auto = false, speed = 1, paused = false;
  let timer = null, shownAt = 0, dirty = true, stopped = false;
  let owed = 0, queued = null, last = 0, waiting = true, serial = 0, ids = new WeakMap(), byId = new Map(), newest = 0;
  let job = null, jobTimer = null;
  const fairs = new Map();          // an average fight is the same every time: kept by its build, target and bar

  const make = (s, targets) => createRange({ content, cls: s.cls, level: s.level, gear: s.gear, ranks: s.ranks, passives: s.passives, ...(s.calling ? { calling: s.calling } : {}), seed: 1, targets });   // calling: Epithets (?calling=1)

  // ---------------------------------------------------------------- the fight
  function clean() { owed = 0; queued = null; last = 0; waiting = true; ids = new WeakMap(); byId = new Map(); newest = serial; dirty = true; }
  function set(m) {
    let made;
    try { made = make(m.spec, m.targets); } catch (e) {
      const why = /refused \((\w+)\)/.exec(String(e && e.message));
      if (!why) throw e;
      return { ok: false, reason: why[1] };
    }
    R = made; spec = m.spec; bar = (m.bar || []).slice(); next = chooser(R, bar, (m.targets || {}).distance);
    clean();
    const ab = R.world.internals.data;
    return { ok: true, points: R.points(), level: R.level, hpMax: R.hero.hpMax, summonSkill: summonSkills(),
      skills: R.skills().map((id) => { const a = ab.ability(R.hero, id) || {}; return { id, cooldown: a.cooldown || 0, castTime: a.castTime || 0 }; }) };
  }
  /** object id -> the skill that puts it out (icons), and how long it lasts. */
  function summonSkills() {
    const out = {}, D = R.world.internals.data;
    for (const id of R.skills()) {
      const walk = (o) => { if (!o || typeof o !== 'object') return; if (o.type === 'summon' && o.object) out[o.object.id] = { skill: id, name: o.object.name || null, duration: o.object.duration ?? null, max: o.object.max || 1, pet: !!(o.object.pet || o.object.copy) }; for (const v of Object.values(o)) walk(v); };
      walk(D.ability(R.hero, id));
    }
    return out;
  }
  const busy = () => {
    const h = R.hero, t = R.world.tick, W = R.world.state;
    return !!(h.cast || h.forced || h.autoOn || queued || W.proj.length || Object.values(h.cd).some((x) => (typeof x === 'number' ? x : 0) > t)
      || W.ents.some((e) => (e.kind === 'object' && e.owner === h.id) || (e.auras || []).some((a) => a.src === h.id && a.nextTick != null)));
  };
  function turn() {
    const h = R.hero;
    if (h.dead) { waiting = true; return; }
    if (auto) { waiting = false; R.run(1 / TICK_HZ, R.auto(next)); return; }
    if (queued && !h.cast && !h.forced && R.world.tick + 1 >= h.gcdUntil) {
      const q = queued; queued = null;
      const r = R.cast(q.id);       // (one tick)
      if (!r.ok) post({ t: 'fail', id: q.id, reason: r.reason });
    } else { if (queued && R.world.tick > queued.until) queued = null; R.step(); }
    if (busy()) last = R.world.tick; else if (R.world.tick - last > QUIET) waiting = true;
  }
  function beat() {
    timer = null;
    if (stopped) return;
    if (R && !paused && (auto || !waiting) && !R.hero.dead) {
      owed = Math.min(owed + speed * TICK_HZ * BEAT / 1000, 40);
      const t0 = now();
      // a slow device gets less game time rather than a stall
      while (owed >= 1 && !R.hero.dead && (auto || !waiting)) { owed -= 1; turn(); dirty = true; if (now() - t0 > BEAT * 0.8) { owed = 0; break; } }
    }
    if (R && dirty && now() - shownAt >= SHOW - 5) { shownAt = now(); dirty = false; post(state()); }
    timer = later(beat, BEAT);
  }

  // ---------------------------------------------------------------- what the screen shows
  const left = (until) => (until == null ? null : Math.max(0, (until - R.world.tick) / TICK_HZ));
  const targetNo = (id) => R.targets.indexOf(id);
  function hitRow(h) {
    return { id: ids.get(h), name: h.name, skill: h.skill, summon: h.summon, dealt: h.dealt, crit: h.crit, periodic: h.periodic, foe: targetNo(h.dst), incoming: h.dst === R.hero.id, result: h.result, tick: h.tick };
  }
  function number() {               // every hit gets an id once; the newest 400 can be opened
    const fresh = [...R.hits().reverse(), ...R.hits({ incoming: true }).reverse()].filter((h) => !ids.has(h)).sort((a, b) => a.tick - b.tick);
    for (const h of fresh) { ids.set(h, ++serial); byId.set(serial, h); }
    while (byId.size > 400) byId.delete(byId.keys().next().value);
  }
  const auraRow = (a) => ({ name: a.def.name, stacks: a.stacks || 1, left: left(a.until) });
  const shownAuras = (e) => (e.auras || []).filter((a) => a.def && a.def.name).map(auraRow);
  function trendOf(m) {
    const step = Math.max(1, Math.ceil(m.trend.length / TREND_POINTS)), out = [];
    let sum = 0;
    m.trend.forEach((p, i) => { sum += p.damage; if (i % step === step - 1 || i === m.trend.length - 1) out.push({ t: Math.min(p.t, m.seconds), dps: p.dps, whole: sum / Math.min(p.t, Math.max(m.seconds, 0.05)) }); });
    return out;
  }
  function state() {
    number();
    const h = R.hero, m = R.meter(), list = R.hits({ limit: 60 }), D = R.world.internals.data, lastOf = {};
    for (const x of R.hits()) if (!lastOf[x.skill]) lastOf[x.skill] = ids.get(x);
    const pops = list.filter((x) => ids.get(x) > newest).slice(0, 14).reverse().map(hitRow);
    newest = serial;
    const cds = {};
    for (const id of bar) { const total = (D.ability(h, id) || {}).cooldown || 0, l = typeof h.cd[id] === 'number' ? left(h.cd[id]) : 0; if (l > 0) cds[id] = { left: l, total }; }
    const foe = R.world.get(R.targets[0]);
    return { t: 'state', auto, speed, waiting: waiting && !auto, started: m.seconds > 0,
      seconds: m.seconds, total: m.total, dps: m.dps, crits: m.crits, hits: m.hits, refills: m.refills,
      skills: m.skills.filter((s) => s.hits).map((s) => ({ id: s.id, name: s.name, total: s.total, dps: s.dps, share: s.share, hits: s.hits, crits: s.crits, last: lastOf[s.id] ?? null,
        area: s.area, casts: s.casts, uses: s.uses, foesPerUse: s.foesPerUse, mostFoes: s.mostFoes, onMain: s.onMain, onOthers: s.onOthers })),
      buffs: m.buffs, rings: m.rings.slice(-8), place: R.layout(),
      summons: m.summons.map((s) => ({ id: s.id, name: s.name, kind: s.kind, total: s.total, hits: s.hits, out: s.out, mostOut: s.mostOut, uptime: s.uptime, duration: s.duration, remaining: s.remaining, hurt: s.damageTaken })),
      trend: trendOf(m), taken: m.taken, last: list.slice(0, 8).map(hitRow), lastTaken: R.hits({ incoming: true, limit: 4 }).map(hitRow), pops,
      hero: { hp: h.hp, hpMax: h.hpMax, dead: !!h.dead, res: h.res ? { kind: h.res.kind, cur: h.res.cur, max: h.res.max } : null, marks: h.combo ? h.combo.n || 0 : 0, auras: shownAuras(h),
        cast: h.cast ? { id: h.cast.ability, left: left(h.cast.endTick), total: (h.cast.endTick - h.cast.startTick) / TICK_HZ } : null },
      queued: queued ? queued.id : null, cds, foes: m.targets.map((x) => ({ hp: x.hp, hpMax: x.hpMax })), foeAuras: foe ? shownAuras(foe) : [] };
  }
  /** One hit, step by step: each line with the running number after it. */
  function chain(id) {
    const h = byId.get(id);
    if (!h) return { ok: false, reason: 'gone' };
    const rows = [];
    h.lines.forEach((l, i) => rows.push({ op: l.op, kind: l.kind, name: l.name, source: l.source ? { type: l.source.type, name: l.source.name } : null, value: l.value,
      ...(l.factor != null ? { factor: l.factor, appliesTo: l.appliesTo } : {}), ...(l.stacks ? { stacks: l.stacks } : {}),
      ...(l.parts ? { parts: l.parts.map((p) => ({ name: p.source ? p.source.name : null, add: p.add ?? null, mul: p.mul ?? null })) } : {}), run: recompute(h.lines.slice(0, i + 1)) }));
    const own = !!h.summon && h.src !== R.hero.id && !(h.dst === R.hero.id);
    const u = h.use != null ? R.use(h.use) : null, S = R.meter().skills.find((x) => x.id === h.skill);
    const use = u ? { cast: u.cast, total: u.total, main: u.main, foes: u.foes.length, ring: u.ring ? { shape: u.ring.shape, inShape: u.ring.inShape } : null, onMain: !!h.onMain, extra: !!h.extra,
      area: R.areaOf(h.skill), foesPerUse: S ? S.foesPerUse : 0, mostFoes: S ? S.mostFoes : 0, skillMain: S ? S.onMain : 0, skillOthers: S ? S.onOthers : 0 } : null;
    return { ok: true, hit: { ...hitRow(h), school: h.school, health: h.health, absorbed: h.absorbed, glancing: h.glancing, critChance: h.critChance,
      critSources: (h.critSources || []).map((c) => ({ name: c.source ? c.source.name : null, add: c.add })), unattributed: h.unattributed, actsAlone: own, use, rows } };
  }

  // ---------------------------------------------------------------- the slow questions, a slice at a time
  const fairKey = (s, targets, b) => JSON.stringify([s.cls, s.level, s.gear, Object.entries(s.ranks || {}).sort(), [...(s.passives || [])].sort(), targets, b, ...(s.calling ? [s.calling] : [])]);   // calling: Epithets
  function* fairOf(s, targets, b) {
    const k = fairKey(s, targets, b);
    if (!fairs.has(k)) {
      if (fairs.size > 80) fairs.delete(fairs.keys().next().value);
      const r = yield* averageFightSteps({ content, cls: s.cls, level: s.level, gear: s.gear, ranks: s.ranks, passives: s.passives, ...(s.calling ? { calling: s.calling } : {}), seed: 1, targets, force: true }, FAIR_SECONDS, (X) => chooser(X, b, (targets || {}).distance));
      fairs.set(k, r);
    }
    return fairs.get(k);
  }
  function* fairPair(m, at, of) {
    const pass = function* (g, from) { let r = g.next(); while (!r.done) { yield { done: from + r.value.done, of }; r = g.next(); } return r.value; };
    const before = m.base ? yield* pass(fairOf(m.base.spec, m.targets, m.base.bar), at) : null;
    const after = yield* pass(fairOf(m.after || m.spec, m.targets, m.bar), at + (m.base ? FAIR_SECONDS : 0));
    return { before, after, seconds: FAIR_SECONDS };
  }
  function* fairJob(m) { return { fair: yield* fairPair(m, 0, FAIR_SECONDS * (m.base ? 2 : 1)) }; }
  function* compareJob(m) {
    // `spec` is the build before the change; the two fights use the builds the screen names
    const g = compareTalentSteps({ content, cls: m.spec.cls, level: m.spec.level, gear: m.spec.gear, ranks: m.spec.ranks, passives: m.spec.passives, ...(m.spec.calling ? { calling: m.spec.calling } : {}), seed: 1 }, m.change);
    let r = g.next(), of = 0;
    while (!r.done) { of = r.value.of * 2; yield { done: r.value.done, of: of + FAIR_SECONDS * 2 }; r = g.next(); }
    const fair = yield* fairPair(m, of, of + FAIR_SECONDS * 2);
    const { name, text, legal, changed, summary, notes, skills } = r.value;
    return { compare: { name, text, legal, changed, summary, notes, skills: skills.filter((s) => s.changed), tried: skills.length }, fair };
  }
  function begin(m, steps) {
    if (job) post({ t: 'reply', n: job.n, ok: false, reason: 'dropped' });
    job = { n: m.n, steps, told: 0 };
    if (jobTimer == null) jobTimer = later(work, 0);
  }
  function work() {
    jobTimer = null;
    if (stopped || !job) return;
    const j = job, t0 = now();
    try {
      let r;
      do r = j.steps.next(); while (!r.done && now() - t0 < SLICE);
      if (r.done) { job = null; post({ t: 'reply', n: j.n, ok: true, ...r.value }); return; }
      if (now() - j.told > 60) { j.told = now(); post({ t: 'progress', n: j.n, done: r.value.done, of: r.value.of }); }
    } catch (e) { job = null; post({ t: 'reply', n: j.n, ok: false, reason: 'error', error: String(e && e.message || e) }); return; }
    jobTimer = later(work, 0);
  }

  function handle(m) {
    if (stopped) return;
    try {
      if (m.t === 'set') post({ t: 'reply', n: m.n, ...set(m) });
      else if (m.t === 'fair') begin(m, fairJob(m));
      else if (m.t === 'compare') begin(m, compareJob(m));
      else if (m.t === 'hit') post({ t: 'reply', n: m.n, ...(R ? chain(m.id) : { ok: false, reason: 'gone' }) });
      else if (m.t === 'play') {
        if (m.auto != null) { auto = !!m.auto; if (!auto && R) { last = R.world.tick; waiting = !busy(); } }
        if (SPEEDS.includes(m.speed)) speed = m.speed;
        if (m.paused != null) paused = !!m.paused;
        dirty = true;
      } else if (m.t === 'press' && R && !R.hero.dead) { queued = { id: m.id, until: R.world.tick + HOLD }; last = R.world.tick; waiting = false; dirty = true; }
      else if (m.t === 'reset' && R) { R.reset(); clean(); }
    } catch (e) {
      if (m.n != null) post({ t: 'reply', n: m.n, ok: false, reason: 'error', error: String(e && e.message || e) }); else throw e;
    }
    if (timer == null && !stopped) timer = later(beat, BEAT);
  }
  /** Every timer off and the sandbox let go. */
  function stop() {
    stopped = true;
    if (timer != null) cancel(timer); if (jobTimer != null) cancel(jobTimer);
    timer = jobTimer = null; job = null; R = null; spec = null; byId = new Map(); fairs.clear();
  }
  return { handle, stop, get range() { return R; }, get spec() { return spec; }, get idle() { return timer == null && jobTimer == null; } };
}
