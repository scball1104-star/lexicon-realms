// Quest Board (BACKLOG 236, behind ?questboard=1): one board per town that posts every quest of the town the hero can
// take, a Take all, and hand-ins. Pure and deterministic like src/sim/quests.js: no DOM, no clock, no Math.random.
// Made only when content.questBoard exists (src/data/questboard_content.js, loaded by src/main.js with the flag); without
// it src/sim/world.js never calls anything here and no field, entity or event is added.
//
//   const QB = content.questBoard.create({ content, quests, emit, get, ents, distPx, reach, openReach, tileToSub })
//   QB.spawnObjects(add, nextId)     one object entity per hub (`qboard: { hub }`), after everything else
//   QB.interact(e, board)            an `interact` event (opens the window) then a `quest_dialog` with the board's lists
//   QB.handles(cmd)                  quest_accept / quest_turnin aimed at a board (cmd.npc is the board), or qboard_take
//   QB.command(e, cmd)               does it; refusals are cmd_reject events like the quest givers'
//   QB.listFor(p, hub)               { offers, above, turnins, progress } (above: the offers past today's level gate)
//   QB.markers(e, out)               '?' (a hand-in waits) or '!' (something to take) over each board in e's zone
//   QB.publicOf(e)                   the snapshot's `qboard` field of a board
//
// The rules are the quest module's own: a quest whose story step is not reached, or of another class, or not on
// today's bounty boards, is not listed (status 'locked'). The one change: a quest that is 'soon' (under its level gate)
// is listed and takeable when its level is at most the hero's + rules.above ("for level N", with a warning in the
// window). Hand-ins pay through QS.turnIn, the same as at the npc, so a quest pays once wherever it is handed in.
export function createQuestBoard({ content, quests, emit, get, ents, distPx, reach, openReach = reach, tileToSub }) {
  const QB = content.questBoard;
  const R = QB.rules, W = QB.words;
  const Q = content.quests || {};
  const HUB = new Map(QB.hubs.map((h) => [h.id, h]));
  const TURN = new Map(QB.hubs.map((h) => [h.id, new Set(h.turn)]));
  const OFFER = new Map(QB.hubs.map((h) => [h.id, new Set(h.offer)]));
  const QS = () => quests;
  const logCount = (p) => { let n = 0; for (const k in p.quests || {}) if (p.quests[k]) n++; return n; };
  const isBoard = (id) => { const b = id != null ? get(id) : null; return !!(b && b.kind === 'object' && b.qboard); };
  let boardIds = null;   // the board entities (found once; a restored world finds them again)
  const boards = () => {
    if (!boardIds || boardIds.some((id) => !isBoard(id))) boardIds = [...ents()].filter((e) => e.kind === 'object' && e.qboard).map((e) => e.id);
    return boardIds;
  };

  function listFor(p, hubId) {
    const h = HUB.get(hubId);
    const out = { offers: [], above: [], turnins: [], progress: [] };
    if (!h || !p) return out;
    for (const id of h.offer) {
      const st = QS().status(p, id);
      if (st === 'available') out.offers.push(id);
      else if (st === 'soon' && Q[id].level <= p.level + R.above) { out.offers.push(id); out.above.push(id); }
    }
    for (const id of h.turn) {
      const st = QS().status(p, id);
      if (st === 'ready') out.turnins.push(id);
      else if (st === 'active') out.progress.push(id);
    }
    return out;
  }

  function spawnObjects(add, nextId) {
    for (const h of QB.hubs) {
      if (!content.zones[h.zone]) continue;
      const [x, y] = tileToSub(h.x, h.y);
      add({ id: nextId(), kind: 'object', zone: h.zone, x, y, dir: 'down', moving: false, name: W.name, level: 1, faction: 'neutral',
        sprite: 'quest_board', template: `qboard_${h.id}`, hp: 1, hpMax: 1, res: null, target: null, cast: null, auras: [], cd: {}, gcdUntil: 0, dead: false,
        stats: { str: 0, agi: 0, int: 0, spi: 0, sta: 0, armor: 0 }, qboard: { hub: h.id } });
    }
  }

  const inReach = (e, b, r = reach) => !!b && b.zone === e.zone && distPx(e, b) <= r;
  const boardView = (b) => ({ hub: b.qboard.hub, town: (HUB.get(b.qboard.hub) || {}).town || '' });

  function dialog(e, b) {
    const L = listFor(e, b.qboard.hub);
    const rewards = {};
    for (const id of [...L.offers, ...L.turnins, ...L.progress]) rewards[id] = QS().rewardsFor(e, id);
    emit({ type: 'quest_dialog', id: e.id, npc: 'quest_board', ent: b.id, board: boardView(b), offers: L.offers, turnins: L.turnins, progress: L.progress, soon: [],
      above: L.above, rewards, log: { n: logCount(e), max: R.log } });
  }

  function interact(e, b) {
    if (!inReach(e, b, openReach)) { emit({ type: 'interact_fail', src: e.id, id: b.id, reason: 'range' }); return false; }
    emit({ type: 'interact', src: e.id, id: b.id, npc: 'quest_board', board: boardView(b) });
    dialog(e, b);
    return true;
  }

  const handles = (cmd) => !!cmd && (cmd.t === 'qboard_take' || ((cmd.t === 'quest_accept' || cmd.t === 'quest_turnin') && isBoard(cmd.npc)));

  function command(e, cmd) {
    const b = get(cmd.t === 'qboard_take' ? cmd.board ?? cmd.npc : cmd.npc);
    const reject = (reason) => { emit({ type: 'cmd_reject', id: e.id, cmd: cmd.t, reason, quest: cmd.quest ?? null }); return false; };
    if (!b || !b.qboard) return reject('not_posted');
    if (!inReach(e, b)) return reject('range');
    const hub = b.qboard.hub;
    if (cmd.t === 'quest_accept') {
      if (!OFFER.get(hub).has(cmd.quest)) return reject('not_posted');
      return QS().accept(e, cmd.quest, { above: R.above });
    }
    if (cmd.t === 'quest_turnin') {
      if (!TURN.get(hub).has(cmd.quest)) return reject('not_posted');
      return QS().turnIn(e, cmd.quest, cmd.choice | 0);
    }
    // qboard_take: every offer on the board (cmd.quests: only those), in board order, while the log has room
    const L = listFor(e, hub);
    const want = Array.isArray(cmd.quests) ? L.offers.filter((id) => cmd.quests.includes(id)) : L.offers;
    const took = [];
    let full = false;
    for (const id of want) {
      if (logCount(e) >= R.log) { full = true; break; }
      if (QS().accept(e, id, { above: R.above, bulk: took.length ? 2 : 1 })) took.push(id);
    }
    emit({ type: 'qboard', id: e.id, kind: 'took', board: b.id, took, left: want.length - took.length, full, log: { n: logCount(e), max: R.log } });
    return took.length > 0;
  }

  function markers(e, out) {
    for (const id of boards()) {
      const b = get(id);
      if (!b || b.zone !== e.zone) continue;
      const L = listFor(e, b.qboard.hub);
      const mk = L.turnins.length ? '?' : L.offers.length ? '!' : null;
      if (mk) out[id] = mk;
    }
  }

  const publicOf = (e) => (e.kind === 'object' && e.qboard ? { qboard: boardView(e) } : {});

  return { rules: R, words: W, spawnObjects, interact, handles, command, listFor, markers, publicOf, isBoard };
}
