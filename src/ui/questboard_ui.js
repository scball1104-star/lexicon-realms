// Quest Board (BACKLOG 236, behind ?questboard=1): the board window. Loaded by src/ui/ui.js with a dynamic import the
// first time a snapshot's HUD block carries `questMax` (only the board's world sends it), so a game without the flag
// never fetches it. src/ui/dialog.js calls drawMain for the board's list page and questNote on a quest's page; the
// quest page itself (text, objectives, rewards, Accept, Complete) is the npc window's own, its commands aimed at the board.
//
//   const B = createBoardUI({ g, toast, say })
//   B.title(d)                                              the window title ("Quest Board, Willowmere")
//   B.drawMain(ctx, env, m, st, regions, act, frameBits)    Take all, the warning, the log count, the scrolled list, Leave
//   B.questNote(ctx, env, m, d, q, x, y, w) -> y            "Posted by Hob." and, for a quest above the level gate, the warning
//   B.onTook(ev)                                            the one toast and chat line for a Take all
//   B.failText(reason, d)                                   the words for a board refusal (log full, not posted here)
// Every word is from src/data/questboard.js QB_WORDS (DRAFTS for Scott).
import { QB_WORDS as W } from '../data/questboard.js';
import { questInfo, npcInfo } from './gamedata.js';

export const fill = (s, v = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => (v[k] != null ? String(v[k]) : ''));

/** The board list's rows (pure): hand-ins first, then what is posted (by level), then what is in your log from here. */
export function boardRows(d) {
  const rows = [];
  if (d.turnins.length) { rows.push({ head: W.readyHead }); for (const id of d.turnins) rows.push({ id, kind: 'ready' }); }
  if (d.offers.length) { rows.push({ head: W.offerHead }); for (const id of d.offers) rows.push({ id, kind: 'offer', above: (d.above || []).includes(id) }); }
  if (d.progress.length) { rows.push({ head: W.progressHead }); for (const id of d.progress) rows.push({ id, kind: 'progress' }); }
  return rows;
}

/** What Take all would do (pure): how many it takes, how many are above the hero's level, whether the log stops it. */
export function takePlan(d) {
  const log = d.log || { n: 0, max: 0 };
  const room = Math.max(0, log.max - log.n);
  const n = d.offers.length;
  return { n, take: Math.min(n, room), room, above: (d.above || []).length, full: room < n };
}

export function createBoardUI({ g, toast = () => {}, say = () => {} } = {}) {
  void g;
  function title(d) { return fill(W.title, { town: (d.board && d.board.town) || '' }); }

  function drawMain(ctx, env, m, st, regions, act, { r, x0, y, w0, bottom, button }) {
    const d = st.dialog;
    const G = env.g;
    const rowH = Math.max(G.ls(14), env.L.minHit || 0);
    const town = (d.board && d.board.town) || '';
    // the intro, one or two lines
    for (const ln of G.wrap(fill(W.intro, { town }), w0).slice(0, 2)) { G.text(ctx, ln, x0, y, 'gray'); y += G.lh; }
    y += 3;
    const plan = takePlan(d);
    const log = d.log || { n: 0, max: 0 };
    // Take all and the log count
    const bh = Math.max(G.ls(16), env.L.minHit || 0);
    if (plan.n) {
      const label = plan.full ? fill(W.takeAllFull, { n: plan.take }) : fill(W.takeAll, { n: plan.n });
      const bw = Math.min(w0 - 70, Math.max(110, G.textW(label) + 20));
      if (plan.take) button(x0, y, bw, label, 'cream', () => { act.send({ t: 'qboard_take', board: d.ent }); act.refreshDialog(); }, 'forest');
      else { G.window(ctx, x0, y, bw, bh, 'thin', 'slate', 0.6); G.text(ctx, label, x0 + bw / 2, y + Math.floor(bh / 2) - G.mid(6), 'dim', { align: 'center' }); }
    }
    G.text(ctx, fill(W.logLine, { n: log.n, m: log.max }), x0 + w0, y + Math.floor(bh / 2) - G.mid(6), log.n >= log.max ? 'red' : 'gray', { align: 'right' });
    y += bh + 3;
    // the warning line: above your level, or the log stops the Take all
    const notes = [];
    if (plan.n && plan.take === 0) notes.push([fill(W.logFull, { m: log.max }), 'red']);
    else if (plan.full) notes.push([fill(W.room, { n: plan.room }), 'orange']);
    if (plan.above) notes.push([plan.above === 1 && W.aboveNoteOne ? W.aboveNoteOne : fill(W.aboveNote, { n: plan.above }), 'orange']);
    for (const [t, c] of notes) for (const ln of G.wrap(t, w0).slice(0, 2)) { G.text(ctx, ln, x0, y, c); y += G.lh; }
    if (notes.length) y += 2;
    // the list
    const rows = boardRows(d);
    const listBottom = bottom - 4;
    if (!rows.length) {
      for (const ln of G.wrap(W.empty, w0).slice(0, 4)) { G.text(ctx, ln, x0, y, 'gray'); y += G.lh; }
    } else {
      const headH = G.ls(12);
      const hOf = (row) => (row.head ? headH : rowH + 1);
      // scroll by rows: d.scroll is the first row shown
      let fit = 0, used = 0;
      d.scroll = Math.max(0, Math.min(rows.length - 1, d.scroll || 0));
      for (let i = d.scroll; i < rows.length && used + hOf(rows[i]) <= listBottom - y; i++) { used += hOf(rows[i]); fit++; }
      // keep the end reachable: the last page starts where the rest fits
      let last = rows.length, room = listBottom - y;
      while (last > 0 && room - hOf(rows[last - 1]) >= 0) { room -= hOf(rows[last - 1]); last--; }
      if (d.scroll > last) d.scroll = last;
      const top = y;
      const me = m.player || { level: 1 };
      for (const row of rows.slice(d.scroll, d.scroll + fit)) {
        if (row.head) { G.text(ctx, row.head, x0, y + headH - G.lh, 'gold'); y += headH; continue; }
        const q = questInfo(row.id) || { name: row.id, level: 0 };
        const lit = row.kind !== 'progress';
        G.rect(ctx, x0, y, w0, rowH - 1, lit ? 'rgba(150,110,30,0.30)' : 'rgba(20,16,30,0.35)');
        if (lit) G.rect(ctx, x0, y, 2, rowH - 1, row.kind === 'ready' ? '#f9d77a' : '#f0c040');
        G.iconIn(ctx, row.kind === 'offer' ? 'emote_exclaim_0' : 'emote_question_0', x0 + 1, y, 16, rowH - 1, row.kind === 'progress' ? 0.45 : 1);
        const right = row.above ? fill(W.forLevel, { n: q.level }) : `Lv ${q.level}`;
        const rcol = row.above ? 'orange' : q.level > me.level ? 'yellow' : 'dim';
        const rw = G.textW(right) + 6;
        const ty = y + Math.floor((rowH - G.lh) / 2);
        G.text(ctx, G.clip(q.name, w0 - 24 - rw), x0 + 20, ty, row.kind === 'progress' ? 'gray' : 'cream');
        G.text(ctx, right, x0 + w0 - 3, ty, rcol, { align: 'right' });
        regions.push({ rect: { x: x0, y, w: w0, h: rowH - 1 }, kind: 'button', label: `qboard:${row.id}`, on: () => { d.page = 'quest'; d.quest = row.id; d.textPage = 0; d.choice = 0; d.choicePicked = false; } });
        y += rowH + 1;
      }
      if (rows.length > fit) {
        regions.push({ rect: { x: x0, y: top, w: w0, h: listBottom - top }, kind: 'scroll', scroll: (k) => { d.scroll = Math.max(0, Math.min(last, (d.scroll || 0) + k)); } });
        // quests shown of all quests listed (headings not counted), beside Leave: on a phone the menu button sits bottom left
        const qn = (a, b) => rows.slice(a, b).filter((o) => !o.head).length;
        const from = qn(0, d.scroll) + 1, to = qn(0, d.scroll + fit), all = qn(0, rows.length);
        const more = to >= from ? `${from}-${to} / ${all}` : `${all}`;
        G.text(ctx, more, r.x + r.w - 10 - 70 - 8, bottom + Math.floor(bh / 2) - G.mid(6), 'dim', { align: 'right' });
      }
    }
    button(r.x + r.w - 10 - 70, bottom, 70, W.close, 'cream', () => act.closeDialog());
  }

  function questNote(ctx, env, m, d, q, x, y, w) {
    const G = env.g;
    const giver = npcInfo(q.giver), handIn = npcInfo(q.turnIn);
    const parts = [];
    if (giver) parts.push(fill(W.postedBy, { name: giver.name }));
    if ((d.turnins || []).includes(q.id) && handIn) parts.push(fill(W.handInHere, { name: handIn.name }));
    for (const ln of G.wrap(parts.join(' '), w).slice(0, 2)) { G.text(ctx, ln, x, y, 'gray'); y += G.lh; }
    if ((d.above || []).includes(q.id)) {
      const me = (m.player && m.player.level) || 1;
      for (const ln of G.wrap(fill(W.warn, { n: q.level, m: me }), w).slice(0, 2)) { G.text(ctx, ln, x, y, 'orange'); y += G.lh; }
    }
    return y + 2;
  }

  function onTook(ev) {
    const n = (ev.took || []).length;
    const t = ev.full ? fill(W.tookFull, { n, m: ev.left || 0 }) : n === 1 ? W.tookOne : fill(W.took, { n });
    if (!n && !ev.full) return;
    toast(t, 3); say('system', t);
  }

  function failText(reason, d) {
    if (reason === 'log_full') return fill(W.logFull, { m: (d && d.log && d.log.max) || '' });
    if (reason === 'not_posted') return W.notPosted;
    return null;
  }

  return { title, drawMain, questNote, onTook, failText };
}
