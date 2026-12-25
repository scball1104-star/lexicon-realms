// Quest Board (BACKLOG 236, behind ?questboard=1): the board in each town, sim side. Flag off is
// qa/world/questboard_flag_off.test.mjs; the window is qa/tests/questboard_ui.test.mjs.
//
//   1. every board stands on a free tile reachable on foot, each town's quests are on exactly one board, no em dashes
//   2. the board lists exactly the quests it lets you take (every quest of the game tried through the board), chain
//      steps not reached stay hidden, a quest 3 over is listed "above", 4 over is not; the npc still says "soon"
//   3. Take all takes every listed quest in one command, stops honestly at the 30 log (full, left), one summary event
//   4. a hand-in at the board pays once (board twice and the npc in the same tick); another town's hand-in is refused
//   5. save round trip (the save fields main.js keeps), serialize/restore, and a 30-quest hero in a flag-off game
//   6. co-op: a guest takes from their own board; the frames carry the board and the guest's own lists only
//   7. markers (! and ?) and the same seed giving the same world
import { assert, eq } from '../tests/_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createWorld, restoreWorld } from '../../src/sim/world.js';
import { spotFree } from '../../src/sim/collision.js';
import { applyQuestboard, npcHubs } from '../../src/data/questboard_content.js';
import { QB_WORDS, QB_HUBS } from '../../src/data/questboard.js';
import { framesFor, publicFilter } from '../../src/net/frames.js';

const SUB = 16, TS = 16 * SUB;
const base = buildContent();
const C = applyQuestboard(base);
const QBD = C.questBoard;
const hubOf = (id) => QBD.hubs.find((h) => h.id === id);
const world = (seed = 236, content = C) => createWorld({ seed, content, day: 7 });
const boardEnt = (w, hub) => w.state.ents.find((e) => e.qboard && e.qboard.hub === hub);
const stand = (w, pid, ent, dy = 1) => { const p = w.get(pid); p.zone = ent.zone; p.x = ent.x; p.y = ent.y + dy * TS; return p; };
const evs = (list, type, pid) => list.filter((e) => e.type === type && (e.id === pid || e.src === pid));
const MOST = ['wm_name_twice', 'wm_yard_slimes', 'wm_cobbs_hens', 'wm_pells_crate'];

/** A hero at `hub`'s board with `spec` (level, questsDone...), the world stepped once. */
function atBoard(hub, spec = {}, w = world()) {
  const pid = w.addPlayer({ name: 'Tess', cls: 'warden', ...spec });
  w.step();
  const b = boardEnt(w, hub);
  stand(w, pid, b);
  return { w, pid, b, p: w.get(pid) };
}

export const tests = [
  { name: 'questboard: one board per town on a free, reachable tile; every town quest on exactly one board; no em dashes', fn() {
    eq(QBD.hubs.length, QB_HUBS.length, 'every hub has its zone');
    for (const h of QBD.hubs) {
      const z = C.zones[h.zone];
      assert(spotFree(z, h.x, h.y), `${h.id}: board tile ${h.x},${h.y} is free`);
      // reachable on foot from a quest giver of the town (flood fill over walkable cells)
      const giver = C.spawns.find((s) => s.npc && h.offer.some((id) => C.quests[id].giver === s.npc) && s.zone === h.zone);
      assert(giver, `${h.id}: has a giver`);
      const seen = new Set([`${giver.x},${giver.y}`]), q = [[giver.x, giver.y]];
      let found = false;
      while (q.length && !found) {
        const [x, y] = q.pop();
        if (x === h.x && y === h.y) { found = true; break; }
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const k = `${x + dx},${y + dy}`;
          if (seen.has(k) || !spotFree(z, x + dx, y + dy)) continue;
          seen.add(k); q.push([x + dx, y + dy]);
        }
      }
      assert(found, `${h.id}: the board is reachable on foot from ${giver.npc}`);
      assert(h.offer.length >= 5, `${h.id}: posts ${h.offer.length} quests`);
    }
    const all = QBD.hubs.flatMap((h) => h.offer);
    eq(new Set(all).size, all.length, 'no quest on two boards');
    const hubs = npcHubs(C);
    const placed = Object.values(C.quests).filter((q) => hubs[q.giver]);
    eq(all.length, placed.length, 'every quest whose giver stands in a town area is on its board');
    eq(all.length, 261, 'all but one quest (the hurt Ferrick, inside the Weir Works) are on a board');
    const words = JSON.stringify(QB_WORDS) + JSON.stringify(QB_HUBS);
    assert(!/[\u2013\u2014]/.test(words), 'no em or en dashes in the board words');
  } },
  { name: 'questboard: the board lists exactly the quests it lets you take (every quest tried), chain and +4 hidden, +3 "above"', fn() {
    for (const [hub, spec] of [['willowmere', { level: 1 }], ['willowmere', { level: 6, questsDone: MOST }], ['thornfold', { level: 9, questsDone: [...MOST, 'wm_west_gate'] }], ['larchhill', { level: 21 }]]) {
      const { w, pid, b } = atBoard(hub, spec);
      const p = w.get(pid);
      // the board's own list, through the dialog event
      w.enqueue(pid, { t: 'interact', id: b.id });
      const dlg = evs(w.step(), 'quest_dialog', pid)[0];
      assert(dlg && dlg.board && dlg.board.hub === hub, `${hub}: a board dialog`);
      const listed = new Set(dlg.offers);
      // try every quest of the game through the board; keep the ones it takes, then hand the log back
      const took = new Set();
      for (const id of Object.keys(C.quests)) {
        w.enqueue(pid, { t: 'quest_accept', quest: id, npc: b.id });
        const ev = w.step();
        if (evs(ev, 'quest', pid).some((e) => e.kind === 'accept' && e.quest === id)) {
          took.add(id);
          w.enqueue(pid, { t: 'quest_abandon', quest: id }); w.step();
        }
      }
      eq([...took].sort().join(','), [...listed].sort().join(','), `${hub} L${spec.level}: taken == listed`);
      assert(listed.size > 0, `${hub} L${spec.level}: something to take`);
      for (const id of listed) {
        const q = C.quests[id], st = w.quests.status(p, id);
        assert(st === 'available' || st === 'soon', `${id} is ${st}`);
        assert(q.level <= p.level + 3 || st === 'available', `${id}: level ${q.level} is within 3 of ${p.level}`);
        eq(dlg.above.includes(id), st === 'soon', `${id}: above iff past the level gate`);
      }
      // nothing hidden that the rules allow; chain steps not reached are hidden
      for (const id of hubOf(hub).offer) {
        const q = C.quests[id], st = w.quests.status(p, id);
        const want = st === 'available' || (st === 'soon' && q.level <= p.level + 3);
        eq(listed.has(id), want, `${hub}: ${id} (${st}, level ${q.level}) listed?`);
        if (st === 'locked') assert(!listed.has(id), `${id}: a chain step not reached stays hidden`);
        if (st === 'soon' && q.level >= p.level + 4) assert(!listed.has(id), `${id}: 4 or more over stays hidden`);
      }
    }
    // a concrete pair: at level 21 in Larch Cross, a level 24 quest is "above", a level 25 one is not shown
    const { w, pid, b } = atBoard('larchhill', { level: 21 });
    w.enqueue(pid, { t: 'interact', id: b.id });
    const d = evs(w.step(), 'quest_dialog', pid)[0];
    assert(d.above.length > 0 && d.above.every((id) => C.quests[id].level === 24 || C.quests[id].level === 23), `above at 21: ${d.above.map((id) => C.quests[id].level)}`);
    assert(!d.offers.some((id) => C.quests[id].level >= 25), 'nothing of level 25 or more');
    // the npc keeps today's rule: the same "above" quest is refused at its giver ('soon')
    const qid = d.above[0];
    const giver = w.state.ents.find((e) => e.kind === 'npc' && e.template === C.quests[qid].giver);
    stand(w, pid, giver);
    w.enqueue(pid, { t: 'quest_accept', quest: qid, npc: giver.id });
    const rej = evs(w.step(), 'cmd_reject', pid)[0];
    eq(rej && rej.reason, 'soon', 'the giver still says soon');
  } },
  { name: 'questboard: Take all takes every listed quest in one press, and stops honestly at the 30-quest log', fn() {
    const { w, pid, b } = atBoard('willowmere', { level: 6, questsDone: MOST });
    w.enqueue(pid, { t: 'interact', id: b.id });
    const d = evs(w.step(), 'quest_dialog', pid)[0];
    assert(d.offers.length >= 4, `offers ${d.offers.length}`);
    eq(d.log.max, 30, 'the log holds 30 with the flag');
    w.enqueue(pid, { t: 'qboard_take', board: b.id });
    const ev = w.step();
    const acc = evs(ev, 'quest', pid).filter((e) => e.kind === 'accept');
    eq(acc.map((e) => e.quest).join(','), d.offers.join(','), 'every offer taken, in board order');
    eq(acc[0].bulk, 1, 'the first accept of a Take all is marked 1'); assert(acc.slice(1).every((e) => e.bulk === 2), 'the rest 2');
    const sum = evs(ev, 'qboard', pid);
    eq(sum.length, 1, 'one summary event'); eq(sum[0].took.length, d.offers.length, 'took all'); eq(sum[0].left, 0, 'none left'); eq(sum[0].full, false, 'not full');
    // the board is now empty for this hero (Take all again does nothing)
    w.enqueue(pid, { t: 'qboard_take', board: b.id });
    eq(evs(w.step(), 'qboard', pid)[0].took.length, 0, 'nothing left to take');
    // a nearly full log: 27 in the log and more than 3 offers -> takes 3, says full, leaves the rest
    const r = atBoard('willowmere', { level: 9, questsDone: MOST });
    const P = r.w.get(r.pid);
    r.w.enqueue(r.pid, { t: 'interact', id: r.b.id });
    const d2 = evs(r.w.step(), 'quest_dialog', r.pid)[0];
    const spare = Object.keys(C.quests).filter((id) => !d2.offers.includes(id) && !C.quests[id].bounty && !hubOf('willowmere').turn.includes(id)).slice(0, 27);
    for (const id of spare) P.quests[id] = { state: 'active', counts: C.quests[id].objectives.map(() => 0), at: 0 };
    assert(d2.offers.length > 3, `need more than 3 offers, have ${d2.offers.length}`);
    r.w.enqueue(r.pid, { t: 'qboard_take', board: r.b.id });
    const s2 = evs(r.w.step(), 'qboard', r.pid)[0];
    eq(s2.took.length, 3, 'took 3 (log room)'); eq(s2.full, true, 'says full'); eq(s2.left, d2.offers.length - 3, 'the rest left on the board');
    eq(Object.keys(P.quests).length, 30, 'the log is at 30');
    // one more single take is refused as log_full
    const next = d2.offers[3];
    r.w.enqueue(r.pid, { t: 'quest_accept', quest: next, npc: r.b.id });
    eq(evs(r.w.step(), 'cmd_reject', r.pid)[0].reason, 'log_full', 'log_full at 30');
    // out of reach: refused
    const far = atBoard('willowmere', { level: 6, questsDone: MOST });
    far.w.get(far.pid).x += 6 * TS;
    far.w.enqueue(far.pid, { t: 'qboard_take', board: far.b.id });
    eq(evs(far.w.step(), 'cmd_reject', far.pid)[0].reason, 'range', 'Take all out of reach is refused');
  } },
  { name: 'questboard: a hand-in at the board pays once (board twice and the npc in one tick); another town\'s is refused', fn() {
    const { w, pid, b } = atBoard('willowmere', { level: 6, questsDone: MOST });
    const p = w.get(pid);
    // a quest given and handed in inside Willowmere
    const id = hubOf('willowmere').offer.find((x) => hubOf('willowmere').turn.includes(x) && w.quests.status(p, x) === 'available' && !C.quests[x].bounty);
    assert(id, 'a Willowmere quest to do');
    w.enqueue(pid, { t: 'quest_accept', quest: id, npc: b.id }); w.step();
    eq(w.quests.status(p, id), 'active', 'taken at the board');
    // finish it by hand (the objectives are not what this test is about)
    const s = p.quests[id]; C.quests[id].objectives.forEach((o, i) => { s.counts[i] = o.count || 1; }); s.state = 'ready';
    for (const o of C.quests[id].objectives) if (o.kind === 'collect') { p.bag.push({ item: o.item, qty: o.count }); }
    const gold0 = p.gold, xp0 = p.xp, lvl0 = p.level;
    const npc = w.state.ents.find((e) => e.kind === 'npc' && e.template === C.quests[id].turnIn);
    // the npc stands near enough? put the npc beside the board for this tick so all three are in reach
    const nx = npc.x, ny = npc.y; npc.x = b.x + TS; npc.y = b.y;
    w.enqueue(pid, { t: 'quest_turnin', quest: id, npc: b.id });
    w.enqueue(pid, { t: 'quest_turnin', quest: id, npc: b.id });
    w.enqueue(pid, { t: 'quest_turnin', quest: id, npc: npc.id });
    const ev = w.step();
    npc.x = nx; npc.y = ny;
    eq(evs(ev, 'quest', pid).filter((e) => e.kind === 'turnin').length, 1, 'one turn-in');
    eq(evs(ev, 'cmd_reject', pid).filter((e) => e.reason === 'not_ready').length, 2, 'the other two refused');
    eq(p.questsDone.filter((x) => x === id).length, 1, 'done once');
    const r = C.quests[id].rewards;
    eq(p.gold - gold0, r.gold || 0, 'paid the posted gold once');
    assert(p.xp !== xp0 || p.level !== lvl0 || !r.xp, 'XP paid');
    // a quest handed in at another town's npc is refused at this board
    const other = Object.keys(C.quests).find((x) => !hubOf('willowmere').turn.includes(x) && hubOf('thornfold').turn.includes(x));
    p.quests[other] = { state: 'ready', counts: C.quests[other].objectives.map((o) => o.count || 1), at: 0 };
    w.enqueue(pid, { t: 'quest_turnin', quest: other, npc: b.id });
    eq(evs(w.step(), 'cmd_reject', pid)[0].reason, 'not_posted', 'another town\'s hand-in is refused here');
    eq(w.quests.status(p, other), 'ready', 'still ready for its own town');
  } },
  { name: 'questboard: save round trip, serialize/restore, and a 30-quest hero in a flag-off game', fn() {
    const { w, pid, b } = atBoard('willowmere', { level: 9, questsDone: MOST });
    w.enqueue(pid, { t: 'qboard_take', board: b.id }); w.step();
    const p = w.get(pid);
    const pub = w.snapshot().entities.find((e) => e.id === pid);
    // what src/main.js saveState keeps for quests (from the sim entity) and specFor gives back to addPlayer
    const save = JSON.parse(JSON.stringify({ level: p.level, xp: p.xp, gold: p.gold, quests: p.quests, questsDone: p.questsDone, ...w.saveFields(pid) }));
    eq(JSON.stringify(pub.quests), JSON.stringify(p.quests), 'the public hero carries the log');
    const w2 = world(99);
    const id2 = w2.addPlayer({ name: 'Tess', cls: 'warden', ...save });
    w2.step();
    eq(JSON.stringify(Object.keys(w2.get(id2).quests).sort()), JSON.stringify(Object.keys(p.quests).sort()), 'the log comes back');
    const b2 = boardEnt(w2, 'willowmere'); stand(w2, id2, b2);
    w2.enqueue(id2, { t: 'interact', id: b2.id });
    const d = evs(w2.step(), 'quest_dialog', id2)[0];
    eq(d.offers.length, 0, 'the board knows they were taken');
    // serialize / restore: the boards are in the state and work after
    const w3 = restoreWorld(w.serialize(), C);
    eq(w3.state.ents.filter((e) => e.qboard).length, QBD.hubs.length, 'boards restored');
    w3.enqueue(pid, { t: 'interact', id: b.id });
    assert(evs(w3.step(), 'quest_dialog', pid)[0].board, 'a restored board opens');
    // a hero with 30 quests (the flag-on log) in a flag-off game: the log is kept, more is refused until under 20
    const big = {};
    for (const id of Object.keys(C.quests).filter((x) => !C.quests[x].bounty && !MOST.includes(x)).slice(0, 30)) big[id] = { state: 'active', counts: C.quests[id].objectives.map(() => 0), at: 0 };
    const off = createWorld({ seed: 5, content: base, day: 7 });
    const o = off.addPlayer({ name: 'Oldsave', cls: 'warden', level: 9, quests: big, questsDone: MOST });
    off.step();
    eq(Object.keys(off.get(o).quests).length, 30, 'all 30 kept without the flag');
    const keep = Object.keys(C.quests).find((x) => off.quests.status(off.get(o), x) === 'available' && !C.quests[x].bounty);
    const g = off.state.ents.find((e) => e.kind === 'npc' && e.template === C.quests[keep].giver);
    stand(off, o, g);
    off.enqueue(o, { t: 'quest_accept', quest: keep, npc: g.id });
    eq(evs(off.step(), 'cmd_reject', o)[0].reason, 'log_full', 'a flag-off game says log full, nothing lost');
    assert(!off.state.ents.some((e) => e.qboard), 'no boards without the flag');
  } },
  { name: 'questboard: co-op, a guest takes from their own board; frames carry the board, the guest\'s marks and dialog only', fn() {
    const w = world(41);
    const host = w.addPlayer({ name: 'Host', cls: 'warden', level: 9, party: 1, questsDone: MOST });
    const guest = w.addPlayer({ name: 'Guest', cls: 'scribe', level: 3, party: 1 });
    w.step();
    const b = boardEnt(w, 'willowmere');
    stand(w, host, b); stand(w, guest, b, 2);
    const fh = framesFor(host), fg = framesFor(guest);
    fh.frame(w.snapshot(), []);
    const first = fg.frame(w.snapshot(), []);
    const sent = (first.u || []).find((e) => e.id === b.id);
    assert(sent && sent.qboard && sent.qboard.hub === 'willowmere', 'the guest\'s first frame carries the board');
    eq(first.h.npcMarkers[b.id], '!', 'and the guest\'s own ! over it');
    w.enqueue(guest, { t: 'interact', id: b.id });
    const ev = w.step();
    const dg = evs(ev, 'quest_dialog', guest)[0];
    assert(dg && dg.board, 'the guest gets a board dialog');
    assert(dg.offers.length > 0, 'the level 3 guest has quests to take');
    const hostQuests = JSON.stringify(w.get(host).quests);
    w.enqueue(guest, { t: 'qboard_take', board: b.id });
    const ev2 = w.step();
    const took = evs(ev2, 'qboard', guest)[0].took;
    eq(took.join(','), dg.offers.join(','), 'the guest took their own list');
    eq(JSON.stringify(w.get(host).quests), hostQuests, 'the host\'s log is untouched');
    // what the guest's screen gets: the board entity with its field, the guest's own markers, their dialog; not the host's
    const msg = fg.frame(w.snapshot(), ev2);
    const snapB = w.snapshot().entities.find((e) => e.id === b.id);
    eq(snapB.qboard.hub, 'willowmere', 'the board is public with its hub');
    eq(snapB.name, QB_WORDS.name, 'named');
    assert(msg.h && 'questMax' in msg.h, 'the guest HUD carries the longer log');
    w.enqueue(host, { t: 'interact', id: b.id });
    const ev3 = w.step();
    const toGuest = ev3.filter(publicFilter(guest, new Set(w.snapshot().entities.map((e) => e.id))));
    // as with an npc's quest_dialog today, the event may ride a friend's frame; it names the host, and a screen opens
    // only its own hero's dialog (src/ui/ui.js quest_dialog: ev.id !== me returns)
    assert(toGuest.filter((e) => e.type === 'quest_dialog').every((e) => e.id === host), 'a board list that reaches the guest names the host');
    assert(evs(ev3, 'quest_dialog', host)[0].offers.length > 0, 'the host has their own list');
  } },
  { name: 'questboard: ! over a board with something to take, ? with a hand-in, nothing when empty; same seed same world', fn() {
    const { w, pid, b } = atBoard('willowmere', { level: 1 });
    eq(w.snapshot().hud[pid].npcMarkers[b.id], '!', 'a fresh hero sees ! over the Willowmere board');
    w.enqueue(pid, { t: 'qboard_take', board: b.id }); w.step();
    eq(w.snapshot().hud[pid].npcMarkers[b.id], undefined, 'nothing after Take all');
    const p = w.get(pid);
    const id = Object.keys(p.quests).find((x) => hubOf('willowmere').turn.includes(x));
    if (id) { p.quests[id].state = 'ready'; eq(w.snapshot().hud[pid].npcMarkers[b.id], '?', 'a hand-in waiting: ?'); }
    const other = boardEnt(w, 'thornfold');
    eq(w.snapshot().hud[pid].npcMarkers[other.id], undefined, 'a level 1 hero has nothing at Thornfold');
    const run = () => { const ww = world(77); const a = ww.addPlayer({ name: 'A', cls: 'warden', level: 6, questsDone: MOST }); ww.step(); const bb = boardEnt(ww, 'willowmere'); stand(ww, a, bb); ww.enqueue(a, { t: 'qboard_take', board: bb.id }); for (let i = 0; i < 30; i++) ww.step(); return ww.hash(); };
    eq(run(), run(), 'same seed, same commands, same hash');
  } },
];
