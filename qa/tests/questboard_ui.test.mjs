// Quest Board (BACKLOG 236, behind ?questboard=1): the board window (src/ui/questboard_ui.js inside src/ui/dialog.js), on
// desktop and phone layouts, with a fake gfx (text 5 px a letter). The sim side is qa/world/questboard.test.mjs.
import fs from 'node:fs';
import { assert, eq } from './_helpers.mjs';
import { drawDialog, dialogFromInteract, dialogRectFor } from '../../src/ui/dialog.js';
import { createBoardUI, boardRows, takePlan, fill } from '../../src/ui/questboard_ui.js';
import { QB_WORDS } from '../../src/data/questboard.js';
import { buildContent } from '../../src/data/maps/index.js';
import { setQuests } from '../../src/ui/gamedata.js';

const C = buildContent();
setQuests(C.quests, C.npcs);   // what main.js gives the UI at start
const texts = [];
const fakeG = new Proxy({ lh: 11, big: false, textW: (s) => String(s).length * 5, mid: (n) => n,
  wrap: (s, w) => { const out = []; let ln = ''; for (const word of String(s).split(' ')) { const t = ln ? `${ln} ${word}` : word; if (t.length * 5 > w && ln) { out.push(ln); ln = word; } else ln = t; } if (ln) out.push(ln); return out; },
  clip: (s) => s, ls: (n) => n, text: (ctx, s, x, y, c) => { texts.push({ s: String(s), x, y, c }); } }, { get: (o, k) => (k in o ? o[k] : () => 0) });
const ctx = new Proxy({}, { get: () => () => 0, set: () => true });
const LAYOUTS = {
  desktop: { touch: false, minHit: 0, W: 640, H: 360 },
  phone: { touch: true, minHit: 24, W: 568, H: 320 },
  phoneSmall: { touch: true, minHit: 24, W: 480, H: 300 },
};
const willow = Object.values(C.quests).filter((q) => ['hob', 'oren', 'pip', 'mira', 'garrick', 'pell', 'bram', 'holt', 'mael', 'nella'].includes(q.giver)).map((q) => q.id);

function rig(layout, { offers = willow.slice(0, 12), above = willow.slice(10, 12), turnins = [], progress = [], log = { n: 4, max: 30 }, level = 6 } = {}) {
  const ui = createBoardUI({ g: fakeG });
  const sent = [];
  let refreshed = 0, closed = 0;
  const st = { dialog: null, open: new Set() };
  const act = { board: ui, send: (c) => sent.push(c), refreshDialog: () => { refreshed++; }, closeDialog: () => { closed++; st.dialog = null; }, close: () => {} };
  st.dialog = dialogFromInteract({ type: 'interact', src: 1, id: 900, npc: 'quest_board', board: { hub: 'willowmere', town: 'Willowmere' } });
  Object.assign(st.dialog, { offers, above, turnins, progress, soon: [], rewards: {}, log });
  const env = { g: fakeG, L: LAYOUTS[layout] };
  const m = { player: { level, cls: 'warden' }, bag: { size: 16, items: [] }, equip: {}, gold: 0 };
  const draw = () => { const regions = []; texts.length = 0; drawDialog(ctx, env, m, st, regions, act); return regions; };
  return { st, act, sent, draw, ui, env, get refreshed() { return refreshed; }, get closed() { return closed; } };
}
const inside = (a, r) => a.x >= r.x - 0.5 && a.y >= r.y - 0.5 && a.x + a.w <= r.x + r.w + 0.5 && a.y + a.h <= r.y + r.h + 0.5;

export const tests = [
  { name: 'questboard ui: the rows and the Take all plan (pure)', fn() {
    const d = { offers: ['a', 'b', 'c'], above: ['c'], turnins: ['r'], progress: ['p'], log: { n: 28, max: 30 } };
    const rows = boardRows(d);
    eq(rows.map((r) => r.head || `${r.kind}:${r.id}${r.above ? '+' : ''}`).join(','), `${QB_WORDS.readyHead},ready:r,${QB_WORDS.offerHead},offer:a,offer:b,offer:c+,${QB_WORDS.progressHead},progress:p`, 'hand-ins, posted, in your log');
    eq(JSON.stringify(takePlan(d)), JSON.stringify({ n: 3, take: 2, room: 2, above: 1, full: true }), 'two fit');
    eq(fill(QB_WORDS.takeAll, { n: 7 }), 'Take all (7)', 'fill');
    const words = JSON.stringify(QB_WORDS) + fs.readFileSync(new URL('../../src/ui/questboard_ui.js', import.meta.url), 'utf8');
    assert(!/[\u2013\u2014]/.test(words), 'no em or en dashes');
  } },
  { name: 'questboard ui: desktop and phone, the list fits the window, Take all sends one command and refreshes', fn() {
    for (const lay of Object.keys(LAYOUTS)) {
      const R = rig(lay);
      const regions = R.draw();
      const rect = dialogRectFor(LAYOUTS[lay]);
      assert(texts.some((t) => t.s === 'Quest Board, Willowmere'), `${lay}: titled`);
      const take = regions.find((r) => r.label === 'Take all (12)');
      assert(take, `${lay}: Take all (12)`);
      assert(texts.some((t) => t.s.startsWith('2 of these are above') && t.c === 'orange'), `${lay}: the above-level warning`);
      assert(texts.some((t) => t.s === 'Quest log 4/30'), `${lay}: the log count`);
      const rows = regions.filter((r) => String(r.label || '').startsWith('qboard:'));
      assert(rows.length >= 4, `${lay}: rows shown (${rows.length})`);
      for (const r of [...rows, take, regions.find((x) => x.label === QB_WORDS.close)]) assert(inside(r.rect, rect), `${lay}: ${r.label} inside the window`);
      if (LAYOUTS[lay].touch) for (const r of [...rows, take]) assert(r.rect.h >= 23, `${lay}: ${r.label} is a finger target`);
      // the rows never overlap
      for (let i = 1; i < rows.length; i++) assert(rows[i].rect.y >= rows[i - 1].rect.y + rows[i - 1].rect.h, `${lay}: rows apart`);
      // the above quests say "for level N" in orange
      const a = C.quests[willow[11]];
      if (rows.some((r) => r.label === `qboard:${a.id}`)) assert(texts.some((t) => t.s === `for level ${a.level}` && t.c === 'orange'), `${lay}: for level ${a.level}`);
      // scroll to the end: every row reachable
      const sc = regions.find((r) => r.kind === 'scroll');
      // the counter counts quests (not headings) and sits right of the middle, clear of a phone's menu button (bottom left)
      const ctr = texts.find((t) => /^\d+-\d+ \/ \d+$/.test(t.s));
      if (sc) { assert(ctr, `${lay}: a list counter`); eq(ctr.s, `1-${rows.length} / 12`, `${lay}: counter counts quests`); assert(ctr.x > rect.x + rect.w / 2, `${lay}: counter right of the middle`); }
      if (rows.length < 14) {
        assert(sc, `${lay}: a long list scrolls`);
        const seen = new Set(rows.map((r) => r.label));
        for (let k = 0; k < 20; k++) { sc.scroll(1); for (const r of R.draw().filter((x) => String(x.label || '').startsWith('qboard:'))) seen.add(r.label); }
        eq(seen.size, 12, `${lay}: all 12 rows reachable by scrolling`);
        R.draw();
      }
      take.on();
      eq(R.sent.length, 1, `${lay}: one command`); eq(R.sent[0].t, 'qboard_take', 'qboard_take'); eq(R.sent[0].board, 900, 'aimed at the board'); eq(R.refreshed, 1, 'then the list refreshes');
    }
  } },
  { name: 'questboard ui: a nearly full log says so and Take all takes only the room; a full log greys it out', fn() {
    const R = rig('desktop', { log: { n: 27, max: 30 } });
    const regions = R.draw();
    assert(regions.find((r) => r.label === 'Take 3 (log room)'), 'Take 3 (log room)');
    assert(texts.some((t) => t.s === 'Your log has room for 3 more.'), 'the room line');
    const F = rig('phone', { log: { n: 30, max: 30 } });
    const fr = F.draw();
    assert(!fr.some((r) => String(r.label || '').startsWith('Take')), 'no Take button when the log is full');
    assert(texts.some((t) => t.s.startsWith('Your quest log is full (30)') && t.c === 'red'), 'the full line in red');
    const E = rig('phone', { offers: [], above: [] });
    E.draw();
    assert(texts.some((t) => t.s.startsWith('Nothing posted')), 'an empty board says so');
  } },
  { name: 'questboard ui: a quest page from the board warns above the level, says who posted it, Accept aims at the board', fn() {
    for (const lay of ['desktop', 'phone']) {
      const qid = willow[11];
      const R = rig(lay, { offers: [qid], above: [qid], level: 3 });
      let regions = R.draw();
      regions.find((r) => r.label === `qboard:${qid}`).on();
      regions = R.draw();
      const q = C.quests[qid];
      assert(texts.some((t) => t.s.startsWith(`Posted for level ${q.level}.`) && t.c === 'orange'), `${lay}: the level warning`);
      assert(texts.some((t) => t.s.includes('Posted by')), `${lay}: posted by`);
      const acc = regions.find((r) => r.label === 'Accept');
      assert(acc, `${lay}: Accept`);
      acc.on();
      eq(JSON.stringify(R.sent[0]), JSON.stringify({ t: 'quest_accept', quest: qid, npc: 900 }), `${lay}: the accept names the board`);
      regions.find((r) => r.label === 'Back').on();
      eq(R.st.dialog.page, 'main', 'back to the board');
    }
    // a hand-in at the board: Complete names the board, the note says it can go to the npc as well
    const rid = willow[0];
    const H = rig('desktop', { offers: [], above: [], turnins: [rid] });
    H.draw().find((r) => r.label === `qboard:${rid}`).on();
    const reg = H.draw();
    assert(texts.some((t) => t.s.includes('You can hand this in here or to')), 'hand in here or to the npc');
    reg.find((r) => /^Complete/.test(r.label || '')).on();
    eq(H.sent[0].t, 'quest_turnin', 'turn-in'); eq(H.sent[0].npc, 900, 'at the board');
  } },
  { name: 'questboard ui: flag off the npc window is unchanged (no board key, the greeting page as before)', fn() {
    const d = dialogFromInteract({ type: 'interact', src: 1, id: 5, npc: 'hob' });
    assert(!('board' in d) && !('above' in d) && !('log' in d), 'no board fields on an npc dialog');
    eq(Object.keys(d).join(','), 'ent,npc,trainer,vendor,inn,flight,ride,offers,turnins,progress,soon,page,quest,choice,scroll,line', 'the same keys as before');
  } },
];
