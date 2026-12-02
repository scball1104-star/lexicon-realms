// The List-Writer's Scriptorium's three fights (cap 50 stage 4, lane s4dun, 2026-12-01; D:/LQOnline/stage4/
// BRIEF_cap50_far_margin.md section 2; numbers and words in src/data/scriptorium.js SC, read as content.s4Bosses). Pure:
// no clock, no Math.random, the world's own ticks; target picks go round the heroes by id (no rng draw).
//
//   const S4 = createScriptsS4(X)   X = { state, content, emit, get, combat(), summon(m, spec, b), remove(e), recalc(e) }
//   S4.tick(m, b)     from src/sim/dungeons.js bossTick, after the live boss frame (src/sim/boss_mech.js)
//   S4.reset(m)       from bossReset: walls, lines, copies' records and the heroes' fight auras go
//   S4.onDeath(m)     a boss died (dungeons.js onKill): the Hand leaves the page with the names of the heroes in the room
//   S4.marks()        every live mark for the snapshot (snap.bossMarks, px; the boss_marks3d.js kinds red, safe, mark, tether)
//   S4.call(m)        the boss frame's call line while one of these mechanics is up (dungeons.js bossView), or null
//   chainReward(C, ev, get)   world.js's event observer: the chain's last turn-in teaches the Vellum Grey
//
// The Rubricator (kind 'rubricator'): every `every` s he rules `walls` red lines beside one hero (a line warning `warn` s,
//   a hit on whoever stands in it), each then a wall of red ink for `wall` s (`soloWall` alone). A hero with `box.walls`
//   walls within `box.radius` tiles is boxed in: rooted `box.root` s (not again for `box.again` s). At `grid.at` he rules
//   the floor into a grid: `grid.warn` s of blue squares round him, then for `grid.last` s every hero off a square takes
//   `grid.swings` a second.
// The Fair Copy (kind 'fair_copy'): every `every` s an ink copy of one hero (its add, `hp` of that hero's health, `soloHp`
//   alone) walks to the copy desk at `speed` tiles a second (`soloSpeed` alone), striking its hero every `strikeEvery` s.
//   A rooted, stunned or dead copy does not walk. One that reaches the desk is gone, and the boss mends `mend`.
// The Hand at the Desk (kind 'hand'): it does not move. Listing: every `every` s (`faster.every` under `faster.below`) a line
//   of ink runs from the desk to one hero over `travel` s; a friend standing on the line (within `blot` tiles of it) blots
//   it; a lone hero blots their own by standing on an ink-well (`wells`, within `wellR`). If it arrives, the hero is pulled
//   to the desk (`pullTo`) and held `hold` s (rooted; no damage). Margin: from `margin.from`, every `margin.every` s the
//   blank floor grows in (the safe ring's radius steps down `margin.rings`, never under `margin.min` tiles round the dais).
//   On blank floor a hero gains a stack of Faded each second (-`fade` damage and healing done a stack, up to `max`); off
//   it a stack goes every `decay` s.
// A lone hero pays in time: walls last less and never box, the grid and a missed line hit lighter, the copy is weaker
// and slower, the Listing only moves you.
const HZ = 20;
const T = (s) => Math.round(s * HZ);
const SUB = 16, TILE = 256;

export function createScriptsS4(X) {
  const { state, content, emit, get } = X;
  const RULES = content.s4Bosses || {};
  const R = content.bossRules || { reachPx: 480 };
  const now = () => state.tick;
  const K = () => X.combat();
  const ruleOf = (m) => (m && RULES[m.template]) || null;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const tileXY = (tx, ty) => ({ x: tx * TILE, y: ty * TILE });
  const heroesOf = (m) => state.ents.filter((p) => p.kind === 'player' && !p.dead && p.zone === m.zone && dist(p, m) <= (R.reachPx || 480) * SUB).sort((a, b) => a.id - b.id);
  const hasAura = (e, id) => (e.auras || []).some((a) => a.id === id);
  function dropAura(e, id) { const a = (e.auras || []).find((x) => x.id === id); if (a) K().removeAura(e, a, 'expire'); }
  function swingsTo(m, h, swings, ability, school = 'shadow') {
    if (!h || h.dead || swings <= 0) return;
    const raw = K().rawAmount(m, h, { mobHit: swings }, {});
    K().dealDamage(m, h, raw, { ability, school, canCrit: false });
  }
  function healPct(m, pct, ability) {
    const amt = Math.round(m.hpMax * pct);
    m.hp = Math.min(m.hpMax, m.hp + amt);
    emit({ type: 'heal', src: m.id, dst: m.id, amount: amt, ability });
  }
  const free = (zone, x, y) => { const z = content.zones[zone]; return !!(z && (z.collision[Math.floor((y - 1) / TILE)] || '')[Math.floor(x / TILE)] === '.'); };
  /** A point on a segment and the distance across it (sub-units). */
  function segDist(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2));
    return { t, d: Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)) };
  }
  const stOf = (m) => (m.ai.s4 = m.ai.s4 || { next: null, cycle: 0, warns: [], walls: [], boxedAt: {}, grid: null, gridDone: false, copies: [], line: null, margin: null, faded: {} });

  // ------------------------------------------------------------------ the Rubricator
  function rubricator(m, b, st, rule, H, solo) {
    if (st.next == null) st.next = now() + T(rule.first);
    if (now() >= st.next && H.length) {
      st.next = now() + T(rule.every);
      const h = H[st.cycle++ % H.length];
      for (let k = 0; k < rule.walls; k++) {
        const side = (st.cycle + k) % 4;                    // north, east, south, west of the hero, round in turn
        const nx = [0, 1, 0, -1][side], ny = [-1, 0, 1, 0][side];
        const cx = h.x + nx * rule.offset * TILE, cy = h.y + ny * rule.offset * TILE;
        const tx = -ny, ty = nx, half = (rule.len * TILE) / 2;
        st.warns.push({ ax: cx - tx * half, ay: cy - ty * half, bx: cx + tx * half, by: cy + ty * half, t0: now(), t1: now() + T(rule.warn), solo });
      }
      emit({ type: 'boss_mech', id: m.id, kind: 'ruled', target: h.id, zone: m.zone });
    }
    // a warning lands: a hit on whoever stands in it, then a wall of red ink
    st.warns = st.warns.filter((w) => {
      if (now() < w.t1) return true;
      const a = { x: w.ax, y: w.ay }, c = { x: w.bx, y: w.by };
      for (const h of H) if (segDist(h, a, c).d <= (rule.width * TILE) / 2 + 4 * SUB) swingsTo(m, h, solo ? rule.soloSwings : rule.swings, 'sc_red_line', 'physical');
      st.walls.push({ ...w, t0: now(), until: now() + T(solo ? rule.soloWall : rule.wall) });
      return false;
    });
    st.walls = st.walls.filter((w) => now() < w.until);
    // boxed in: enough walls round one hero
    if (!solo) for (const h of H) {
      if ((st.boxedAt[h.id] || -1e9) + T(rule.box.again) > now()) continue;
      const near = st.walls.filter((w) => segDist(h, { x: w.ax, y: w.ay }, { x: w.bx, y: w.by }).d <= rule.box.radius * TILE);
      if (near.length < rule.box.walls) continue;
      st.boxedAt[h.id] = now();
      K().applyAura(m, h, { id: 'sc_boxed', name: 'Ruled In', icon: 'frenzy', kind: 'debuff', duration: rule.box.root, flags: ['root'], mods: [] }, {});
      emit({ type: 'boss_mech', id: m.id, kind: 'boxed', hero: h.id, zone: m.zone });
    }
    // the grid at half: blue squares round him, then only they are safe
    const G = rule.grid;
    if (!st.gridDone && m.hp / m.hpMax <= G.at) {
      st.gridDone = true;
      const sq = [], cx = Math.floor(m.x / TILE), cy = Math.floor((m.y - 1) / TILE);
      for (let dy = -G.reach; dy <= G.reach; dy += 3) for (let dx = -G.reach; dx <= G.reach; dx += 3) {
        if (((dx + dy) / 3) % 2 !== 0) continue;                      // a checkerboard of squares 3 tiles apart
        const x = (cx + dx) * TILE + TILE / 2, y = (cy + dy) * TILE + TILE - SUB;
        if (free(m.zone, x, y)) sq.push({ x, y });
      }
      st.grid = { squares: sq, safeAt: now() + T(G.warn), until: now() + T(G.warn + G.last), solo, nextHit: now() + T(G.warn) };
      emit({ type: 'boss_mech', id: m.id, kind: 'grid', n: sq.length, zone: m.zone });
    }
    if (st.grid) {
      const g = st.grid;
      if (now() >= g.until) st.grid = null;
      else if (now() >= g.nextHit) {
        g.nextHit = now() + T(1);
        const safe = (h) => g.squares.some((s) => dist(h, s) <= G.square * TILE * 0.75);
        for (const h of H) if (!safe(h)) swingsTo(m, h, g.solo ? G.soloSwings : G.swings, 'sc_off_the_grid');
      }
    }
  }

  // ------------------------------------------------------------------ the Fair Copy
  function fairCopy(m, b, st, rule, H, solo) {
    if (st.next == null) st.next = now() + T(rule.first);
    if (now() >= st.next && H.length) {
      st.next = now() + T(rule.every);
      const h = H[st.cycle++ % H.length];
      const before = (b.adds || []).length;
      X.summon(m, { mob: rule.add, level: m.level, count: 1, from: 'adds_from' }, b);
      const a = get((b.adds || [])[before]);
      if (a) {
        const want = Math.max(1, Math.round(h.hpMax * (solo ? rule.soloHp : rule.hp)));
        if (a.spawn) { const k = want / Math.max(1, a.hpMax); a.spawn.tune = { ...(a.spawn.tune || {}), hp: ((a.spawn.tune && a.spawn.tune.hp) || 1) * k }; if (X.recalc) X.recalc(a); }
        a.hpMax = want; a.hp = want;
        a.gscale = { n: Math.max(1, H.length), base: want, locked: true };   // already the hero's own share: the party foe scaling leaves it be
        a.name = `Ink Copy of ${h.name || 'a hero'}`;
        a.copyOf = h.id; a.copyCls = h.cls || null;
        a.threat = a.threat || {}; a.threat[h.id] = (a.threat[h.id] || 0) + 1;
        st.copies.push({ id: a.id, hero: h.id, speed: solo ? rule.soloSpeed : rule.speed, strikeAt: now() + T(rule.strikeEvery), solo });
        emit({ type: 'boss_mech', id: m.id, kind: 'copy', add: a.id, hero: h.id, zone: m.zone });
        emit({ type: 'yell', id: m.id, text: `The Fair Copy lifts a sheet off the desk. On it, in wet ink, stands ${h.name || 'one of you'}.` });
      }
    }
    const desk = tileXY(rule.desk[0] + 0.5, rule.desk[1] + 1);
    st.copies = st.copies.filter((c) => {
      const a = get(c.id);
      if (!a || a.dead || a.zone !== m.zone) return false;
      const h = get(c.hero);
      if (h && !h.dead && h.zone === m.zone && now() >= c.strikeAt) { c.strikeAt = now() + T(rule.strikeEvery); swingsTo(m, h, c.solo ? rule.soloStrikeSwings : rule.strikeSwings, 'sc_copied_skill'); }
      if (K().cannotMove(a)) return true;                                   // held: it does not walk
      const d = dist(a, desk);
      if (d <= rule.reachDesk * TILE) {
        healPct(m, rule.mend, 'sc_fair_copy_mends');
        emit({ type: 'boss_mech', id: m.id, kind: 'copy_arrived', add: a.id, zone: m.zone });
        emit({ type: 'yell', id: m.id, text: 'The copy lies down on the copy desk and is filed. The Fair Copy looks better for it.' });
        X.remove(a); emit({ type: 'despawn', id: a.id, template: a.template, zone: a.zone, kind: 'mob', reason: 'filed' });
        return false;
      }
      const step = (c.speed * TILE) / HZ;
      const nx = a.x + ((desk.x - a.x) / d) * step, ny = a.y + ((desk.y - a.y) / d) * step;
      if (free(a.zone, nx, ny)) { a.x = Math.round(nx); a.y = Math.round(ny); a.moving = true; a.dir = Math.abs(desk.x - a.x) > Math.abs(desk.y - a.y) ? (desk.x < a.x ? 'left' : 'right') : (desk.y < a.y ? 'up' : 'down'); }
      return true;
    });
  }

  // ------------------------------------------------------------------ the Hand at the Desk
  function hand(m, b, st, rule, H, solo) {
    const hp = m.hp / m.hpMax;
    if (st.next == null) st.next = now() + T(rule.first);
    // Listing
    if (!st.line && now() >= st.next && H.length) {
      st.next = now() + T(hp <= rule.faster.below ? rule.faster.every : rule.every);
      const h = H[st.cycle++ % H.length];
      st.line = { hero: h.id, t0: now(), t1: now() + T(rule.travel), solo };
      emit({ type: 'boss_mech', id: m.id, kind: 'listing', hero: h.id, zone: m.zone });
      emit({ type: 'yell', id: m.id, text: `The quill writes a name: ${h.name || 'yours'}. A line of ink runs off the desk toward them.` });
    }
    if (st.line) {
      const L = st.line, h = get(L.hero);
      if (!h || h.dead || h.zone !== m.zone) st.line = null;
      else {
        const k = (now() - L.t0) / Math.max(1, L.t1 - L.t0);
        const tip = { x: m.x + (h.x - m.x) * Math.min(1, k), y: m.y + (h.y - m.y) * Math.min(1, k) };
        const friend = !L.solo && H.find((o) => o !== h && segDist(o, m, tip).t > 0.05 && segDist(o, m, tip).d <= rule.blot * TILE);
        const well = rule.wells.some(([wx, wy]) => dist(h, tileXY(wx + 0.5, wy + 1)) <= rule.wellR * TILE);
        if (friend || well) {
          emit({ type: 'boss_mech', id: m.id, kind: 'blotted', hero: h.id, by: friend ? friend.id : h.id, zone: m.zone });
          st.line = null;
        } else if (now() >= L.t1) {
          const to = tileXY(rule.pullTo[0] + 0.5, rule.pullTo[1] + 1);
          if (free(m.zone, to.x, to.y - SUB)) { h.x = to.x; h.y = to.y - SUB; }
          if (h.cast && K().cancelCast) K().cancelCast(h, 'moved');
          K().applyAura(m, h, { id: 'sc_listed', name: 'Listed', icon: 'frenzy', kind: 'debuff', duration: rule.hold, flags: ['root'], mods: [] }, {});
          emit({ type: 'boss_mech', id: m.id, kind: 'listed', hero: h.id, zone: m.zone });
          st.line = null;
        }
      }
    }
    // Margin
    const M = rule.margin;
    if (hp <= M.from && !st.margin) { st.margin = { step: 0, r: M.rings[0], next: now() + T(M.every), tick: now() + T(1) }; emit({ type: 'boss_mech', id: m.id, kind: 'margin', r: M.rings[0], zone: m.zone }); }
    if (st.margin) {
      const g = st.margin;
      if (now() >= g.next) {
        g.next = now() + T(M.every);
        g.step = Math.min(M.rings.length - 1, g.step + 1);
        g.r = Math.max(M.min, M.rings[g.step]);
        emit({ type: 'boss_mech', id: m.id, kind: 'margin', r: g.r, zone: m.zone });
      }
      if (now() >= g.tick) {
        g.tick = now() + T(1);
        const c = tileXY(M.center[0], M.center[1]);
        for (const h of H) {
          const blank = dist(h, c) > g.r * TILE;
          const f = st.faded[h.id] || (st.faded[h.id] = { n: 0, off: 0 });
          if (blank) { f.off = 0; if (f.n < M.max) { f.n++; fade(m, h, f.n, M); } }
          else if (f.n > 0 && ++f.off >= M.decay) { f.off = 0; f.n--; fade(m, h, f.n, M); }
        }
      }
    }
  }
  function fade(m, h, n, M) {
    dropAura(h, 'sc_faded');
    if (n > 0) K().applyAura(m, h, { id: 'sc_faded', name: `Faded x${n}`, icon: 'frenzy', kind: 'debuff', duration: null,
      mods: [{ stat: 'damageDone', mul: 1 - M.fade * n }, { stat: 'healingDone', mul: 1 - M.fade * n }] }, {});
  }

  function tick(m, b) {
    const rule = ruleOf(m);
    if (!rule || m.dead || !b || !m.ai) return;
    const st = stOf(m);
    const H = heroesOf(m), solo = H.length <= 1;
    if (rule.kind === 'rubricator') rubricator(m, b, st, rule, H, solo);
    else if (rule.kind === 'fair_copy') fairCopy(m, b, st, rule, H, solo);
    else if (rule.kind === 'hand') hand(m, b, st, rule, H, solo);
  }

  function reset(m) {
    if (!ruleOf(m) || !m.ai || !m.ai.s4) return;
    for (const p of state.ents) if (p.kind === 'player' && p.zone === m.zone) for (const id of ['sc_boxed', 'sc_listed', 'sc_faded']) if (hasAura(p, id)) dropAura(p, id);
    m.ai.s4 = null;
  }

  function onDeath(m) {
    const rule = ruleOf(m);
    if (!rule || m.s4Done) return;
    m.s4Done = true;
    // the heroes' fight auras go with the fight
    for (const p of state.ents) if (p.kind === 'player' && p.zone === m.zone) for (const id of ['sc_boxed', 'sc_listed', 'sc_faded']) if (hasAura(p, id)) dropAura(p, id);
    if (rule.kind !== 'hand') return;
    // the page: the real names of the heroes in the room, in the order they came, and a line under them still wet
    const names = state.ents.filter((p) => p.kind === 'player' && p.zone === m.zone).sort((a, b) => a.id - b.id).map((p) => p.name || 'a hero');
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] || 'nobody';
    emit({ type: 'boss_mech', id: m.id, kind: 'page', names, zone: m.zone });
    emit({ type: 'yell', id: m.id, text: `On the desk lies a page. On it, in a careful hand: ${list}. Under the names, a line, still wet.` });
  }

  function marks() {
    const out = [];
    for (const m of state.ents) {
      const st = m.kind === 'mob' && !m.dead && m.ai && m.ai.s4;
      const rule = st && ruleOf(m);
      if (!rule) continue;
      const line = (w, k, extra = {}) => ({ zone: m.zone, boss: m.id, kind: 'red', shape: 'line', x: w.ax / SUB, y: w.ay / SUB, r: Math.hypot(w.bx - w.ax, w.by - w.ay) / SUB,
        w: (rule.width * TILE) / SUB, dir: Math.atan2(w.by - w.ay, w.bx - w.ax), k, ability: 'sc_red_line', ...extra });
      for (const w of st.warns || []) out.push(line(w, Math.max(0, Math.min(1, (now() - w.t0) / Math.max(1, w.t1 - w.t0)))));
      for (const w of st.walls || []) out.push(line(w, 1, { wall: true }));
      if (st.grid && now() < st.grid.until) for (const s of st.grid.squares) out.push({ zone: m.zone, boss: m.id, kind: 'safe', x: s.x / SUB, y: s.y / SUB, r: (rule.grid.square * TILE * 0.75) / SUB, k: 1 });
      if (rule.kind === 'fair_copy') {
        const d = tileXY(rule.desk[0] + 0.5, rule.desk[1] + 1);
        for (const c of st.copies || []) { const a = get(c.id); if (a && !a.dead) out.push({ zone: m.zone, boss: m.id, kind: 'tether', x: a.x / SUB, y: a.y / SUB, r: 8, k: 1, to: { x: d.x / SUB, y: d.y / SUB } }); }
      }
      if (rule.kind === 'hand') {
        if (st.line) {
          const h = get(st.line.hero);
          if (h) {
            const k = Math.min(1, (now() - st.line.t0) / Math.max(1, st.line.t1 - st.line.t0));
            out.push({ zone: m.zone, boss: m.id, kind: 'tether', x: m.x / SUB, y: m.y / SUB, r: 8, k, to: { x: (m.x + (h.x - m.x) * k) / SUB, y: (m.y + (h.y - m.y) * k) / SUB } });
            out.push({ zone: m.zone, boss: m.id, kind: 'mark', x: h.x / SUB, y: h.y / SUB, r: 20, k });
            if (st.line.solo) for (const [wx, wy] of rule.wells) out.push({ zone: m.zone, boss: m.id, kind: 'safe', x: (wx + 0.5) * 16, y: (wy + 1) * 16 - 1, r: rule.wellR * 16, k: 1 });
          }
        }
        if (st.margin) out.push({ zone: m.zone, boss: m.id, kind: 'safe', x: rule.margin.center[0] * 16, y: rule.margin.center[1] * 16, r: st.margin.r * 16, k: 1, margin: true });
      }
    }
    return out;
  }

  function call(m) {
    const st = m && m.ai && m.ai.s4, rule = st && ruleOf(m);
    if (!rule) return null;
    if (rule.kind === 'rubricator') {
      if (st.grid) return { kind: 'safe', title: rule.gridTitle, line: rule.gridLine };
      if ((st.warns || []).length) return { kind: 'red', title: rule.title, line: rule.line };
    }
    if (rule.kind === 'fair_copy' && (st.copies || []).length) return { kind: 'mark', title: rule.title, line: rule.line };
    if (rule.kind === 'hand') {
      if (st.line) { const h = get(st.line.hero); return { kind: 'mark', title: rule.title, line: `${rule.line}${h && h.name ? `. Listing: ${h.name}` : ''}` }; }
      if (st.margin) return { kind: 'safe', title: rule.marginTitle, line: rule.marginLine };
    }
    return null;
  }

  return { tick, reset, onDeath, marks, call };
}

/** world.js's event observer (C = the world's context): the chain's last turn-in ("A Page With Your Name") teaches the
 *  Vellum Grey through lane s4mount's reward hook, C.mounts.grant(e, kind, source). Returns what happened, for tests:
 *  null (not this event), 'granted', a refusal reason ('known', ...), or 'no_hook'. */
export function chainReward(C, ev, get) {
  const ch = C && C.content && C.content.s4Chain;
  if (!ch || !ev || ev.type !== 'quest' || ev.kind !== 'turnin' || ev.quest !== ch.quest) return null;
  const p = get(ev.id);
  if (!p) return null;
  // lane s4mount's hook (src/sim/mounts.js grant). TODO(s4mount): before that lane merges there is no grant, and the chain
  // only says the grey is waiting; once it is in, the grant below teaches the mount.
  if (!C.mounts || typeof C.mounts.grant !== 'function') return 'no_hook';
  const why = C.mounts.grant(p, ch.mount, ch.source);
  return why == null ? 'granted' : why;
}
