// The Grand tome HUD (hudgrand, 2026-12-18; Scott picked prototype option 1 "Grand tome", D:\LQOnline\hudproto).
//
// Two halves, one source of truth (tome/layout.js):
//   frame(m, L, st, opts) -> regions    in HUD px, called from hud.js inside ui.draw (the pixel HUD layer draws nothing
//                                       for these pieces in this style). It also keeps the frame's scene for the painter.
//   paintUnder(ctx, rl)                 the frames, orbs, book, minimap rim, tracker and chat at DEVICE resolution on
//                                       the game canvas, inside renderer.drawHud before the pixel layer is laid over it
//                                       (so menu windows stay on top); rl = the renderer layout { base, ox, oy }.
//   paintOver(ctx, rl)                  after the pixel layer: the phone's menu tray and buttons, and the tooltip.
//   tooltip(tip, x, y)                  queue a tooltip (HUD px) for paintOver.
//
// Static chrome (panels, edges, names, the book) is drawn once per size and content into canvases at device size;
// per frame only what moves is drawn: bars, orb liquid, cooldown sweeps, numbers, glows.
import { PAL, font, makeCanvas, rr, gilt, giltDiag, parchment, leather, giltEdge, shadowed, inkText, fit, wrapText, loadFonts, fontsVersion, grain } from './theme.js';
import { createTomeArt } from './art.js';
import { cleanZoom, canStep, tomeZoomBoxes, zoomRegion } from '../minizoom.js';   // minizoom (row 230): zoom the round map in and out
import { debuffList, debuffIcon, debuffText } from '../debuffs.js';
import { mistLines, shortName } from '../mist_cue.js';   // mistcue: the mist mark on a boss waiting for its packs
import { rezButton, fallenText } from '../group_ui.js';
import { abilityInfo, resourceWord, itemInfo } from '../gamedata.js';
import { awaySpot, sendAwayTip } from '../send_away.js';   // wardencall2: the send-away button

const TAU = Math.PI * 2;
/** Text with a soft dark edge, drawn per frame: two offset dark passes instead of a canvas shadow (shadowBlur costs a
 *  blur pass on a GPU canvas every call; the frame-time check found it). The look is the prototype's text-shadow. */
function shadowText(ctx, s, x, y, { fill = '#f3ead6', align = 'left', base = 'alphabetic', color = 'rgba(0,0,0,0.85)', dy = 1 } = {}) {
  ctx.textAlign = align; ctx.textBaseline = base;
  ctx.fillStyle = color === 'rgba(0,0,0,0.9)' ? 'rgba(0,0,0,0.85)' : color;
  ctx.globalAlpha *= 0.55; ctx.fillText(s, x - 0.6, y + dy); ctx.fillText(s, x + 0.6, y + dy); ctx.globalAlpha /= 0.55;
  ctx.fillText(s, x, y + dy * 0.5);
  ctx.fillStyle = fill; ctx.fillText(s, x, y);
}
const fmtInt = (n) => { const r = Math.round(n || 0); return String(Math.abs(r)).replace(/\B(?=(\d{3})+(?!\d))/g, ',').replace(/^/, r < 0 ? '-' : ''); };
const clock = (s) => (s >= 3600 ? `${Math.ceil(s / 3600)}h` : s >= 60 ? `${Math.ceil(s / 60)}m` : s >= 10 ? String(Math.ceil(s)) : s >= 1 ? String(Math.ceil(s)) : s.toFixed(1));
const CLASS_TINT = { warden: 'blue', mender: 'green', scribe: 'red', wayfinder: 'teal', inkblade: 'violet' };
const SCHOOL_BG = { fire: 'fire', poison: 'poison', nature: 'poison', shadow: 'shadow', arcane: 'shadow', ink: 'ink', frost: 'ink', physical: 'physical', holy: 'gold' };
const CH_COLOR = { system: PAL.chat.system, combat: PAL.chat.combat, damage_in: PAL.chat.red, damage_out: '#f4efe4', heal: PAL.chat.heal, party: PAL.chat.party, say: PAL.chat.say,
  loot: PAL.chat.loot, xp: PAL.chat.xp, error: PAL.chat.red };
const COMBAT_CH = new Set(['combat', 'damage_in', 'damage_out', 'heal', 'xp', 'loot']);
const PARTY_CH = new Set(['party', 'say']);
const TABS = [['all', 'General'], ['party', 'Party'], ['combat', 'Combat']];
const MICRO_TIP = { character: 'Character', talents: 'Talents', bags: 'Bags', quests: 'Quest log', map: 'World map', menu: 'Settings', help: 'Help' };
const DASH_CD_TICKS = 100;   // peydoor: the sim's dash cooldown (world.js DASH.cd), for the sweep (peydoor2: 5 s)
const TITLE_INK = { gold: PAL.inkTitle, red: '#8a1010', green: '#1d6a1d', blue: '#1f3d9a', violet: '#6a2aa0', white: PAL.inkTitle, cream: PAL.inkTitle, gray: PAL.inkSub, orange: '#a04a00' };

export function createTomeHud({ g, mapBook = null, mapPass = null }) {
  const art = createTomeArt();
  loadFonts();
  // every piece the HUD shows, asked for at once (one cache rebuild when they land)
  art.preload([['corner'], ['orbRim'], ['mmRim'], ...['cyan', 'amber', 'red', 'violet'].map((k) => ['foeEye', k]),
    ...['blue', 'green', 'red', 'violet', 'teal'].flatMap((t) => [['initialBg', t, false], ['initialBg', t, true]]),
    ...['character', 'talents', 'bags', 'quests', 'map', 'menu', 'help', 'chat', 'tray', 'attack', 'interact', 'next_target', 'mount', 'dash', 'leave'].flatMap((n) => [['micro', n, '#f3d68a'], ['micro', n, '#fff6d0']])]);
  let scene = null, tipQ = null, overQ = null;
  // ---- text measuring (design px) with the same fonts the painter uses
  // (a stand-in canvas, as some Node tests install, that cannot measure falls back to an estimate)
  const mctx = (() => {
    try { const c = makeCanvas(2, 2), g2 = c && c.getContext ? c.getContext('2d') : null; const t = g2 && g2.measureText ? g2.measureText('x') : null; return t && typeof t.width === 'number' ? g2 : null; } catch { return null; }
  })();
  function tw(s, f) {
    if (mctx) { mctx.font = f; return mctx.measureText(String(s)).width; }
    const px = parseFloat(String(f).replace(/^[^\d]*/, '')) || 12;
    return String(s).length * px * 0.5;
  }
  function wrapW(s, f, w) {
    if (mctx) { mctx.font = f; return wrapText(mctx, s, w); }
    const px = parseFloat(String(f).replace(/^[^\d]*/, '')) || 12, per = Math.max(4, Math.floor(w / (px * 0.5)));
    const out = []; let line = '';
    for (const word of String(s || '').split(/\s+/).filter(Boolean)) { const t = line ? `${line} ${word}` : word; if (line && t.length > per) { out.push(line); line = word; } else line = t; }
    out.push(line); return out;
  }
  function cut(s, f, w) { if (mctx) { mctx.font = f; return fit(mctx, s, w); } const px = parseFloat(String(f).replace(/^[^\d]*/, '')) || 12; const n = Math.floor(w / (px * 0.5)); return String(s).length > n ? String(s).slice(0, Math.max(0, n - 3)) + '...' : String(s); }

  // ---------------------------------------------------------------- frame: regions (HUD px) and the scene
  function frame(m, L, st, opts = {}) {
    const regions = [];
    const T = L.tome, d = T.d, k = T.k;
    const H = (r) => ({ x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k });
    // hudmove: a piece the player moved or resized (src/ui/hud_move.js): its boxes land at p * s + d
    const at = (id) => { const X = L.xf && L.xf[id]; return X ? (r) => ({ x: r.x * k * X.s + X.dx, y: r.y * k * X.s + X.dy, w: r.w * k * X.s, h: r.h * k * X.s }) : H; };
    const Hy = at('party'), Hb = at('bar'), Ho = at(T.phone ? 'orbs' : 'bar'), Ha = at('acts'), Hc = at('chat');
    const act = opts.act || null;
    const now = st.now || 0;
    const sc = { m, L, st, now, d, k, phone: T.phone, keyLabels: opts.keyLabels || [], fade: opts.fade || [], at, drop: !!(st.barPick || st.itemDrag), pressed: st.pressed || null };
    // ---- the phone's passive chat (under everything else)
    if (T.phone) sc.chat = chatLayout(d, opts.log || [], st, true, opts, Hc);
    // ---- party
    sc.party = (m.party || []).slice(0, 3).map((u, i) => {
      const r = d.party(i);
      regions.push({ rect: Hy(r), kind: 'party', id: u.id, ...(act ? { on: () => act.send({ t: 'target', id: u.id }) } : {}) });
      const debs = u.dead ? [] : debuffList(u.auras).slice(0, 3);
      const sz = T.phone ? 20 : 24;
      debs.forEach((a, j) => regions.push({ rect: Hy({ x: r.x + r.w + 6 + j * (sz + 4), y: r.y + (r.h - sz) / 2, w: sz, h: sz }), kind: 'aura', id: a.id, tip: debTip(a) }));
      return { u, r, debs, sz };
    });
    // a fallen friend you can wake: the Rez button on their frame (group_ui.js partyExtras on the classic HUD)
    sc.rez = [];
    const grp = m.group;
    sc.party.forEach(({ u, r }) => {
      const rez = rezButton(grp, u, act);
      if (!rez) return;
      const b = T.phone ? { x: r.x + r.w - 46, y: r.y + (r.h - 30) / 2, w: 44, h: 30 } : { x: r.x + r.w - 62, y: r.y + r.h / 2 - 2, w: 52, h: 22 };
      sc.rez.push({ ...b, ok: rez.ok });
      regions.push({ rect: Hy(T.phone ? { ...b, y: b.y - 7, h: 44 } : b), kind: 'button', label: `grp:rez:${u.id}`, on: rez.on, tip: rez.tip });
    });
    // ---- you
    regions.push({ rect: at('player')(d.player), kind: 'player' });
    sc.buffs = auraRow(m.myAuras || [], d.buffs, regions, at('buffs'));
    // ---- the target
    if (m.target) {
      const Ht = at('target'); regions.push({ rect: Ht(d.target), kind: 'target' });
      // mistcue: a boss in the mist for its packs leads the row with the mist mark (its tooltip says what to do)
      const mist = m.target.mist ? { a: { id: 'mist', name: mistLines.tipTitle }, mist: true, tip: mistTip(m.target) } : null;
      const debs = [...(mist ? [mist] : []), ...debuffList(m.target.auras).map((a) => ({ a }))].slice(0, d.tdeb.max);
      const n = debs.length, S = d.tdeb.size, gp = d.tdeb.gap, x0 = d.tdeb.cx - (n * S + (n - 1) * gp) / 2;
      sc.tdebs = debs.map((o, i) => { const r = { x: x0 + i * (S + gp), y: d.tdeb.y, w: S, h: S }; regions.push({ rect: Ht({ ...r, h: S + 14 }), kind: 'aura', id: o.a.id, tip: o.tip || debTip(o.a) }); return { ...o, r }; });
    }
    // ---- the minimap
    regions.push({ rect: L.minimap, kind: 'minimap' });
    if (mapPass && mapPass.enabled && m.minimap && mapBook && mapBook.zone(m.minimap.zone)) { mapPass.mini(L.minimap, m.minimap, { round: true }); sc.mapPassOn = true; }
    // minizoom: + and - studs on the map's left edge, inside its box (they go with the piece; a phone's are 44 css px).
    // After the map's region, so a press on one zooms instead of opening the world map
    if (m.minimap) {
      const Xm = L.xf && L.xf.minimap, Hm = at('minimap');
      sc.zoom = cleanZoom(m.minimap.zoom); sc.zoomBoxes = tomeZoomBoxes(d, T.phone, Xm ? Xm.s : 1);
      regions.push(zoomRegion('in', Hm(sc.zoomBoxes.plus), sc.zoom, act, T.phone), zoomRegion('out', Hm(sc.zoomBoxes.minus), sc.zoom, act, T.phone));
    }
    // ---- the quest page
    sc.quest = questLayout(m, d, st, regions, at('quest'), T.phone);
    // ---- the bar (PC: the book; phone: the skill panel), the orbs, the buttons
    const bySlot = new Map((m.bar || []).map((s) => [s.slot, s]));
    sc.slots = d.slots.map((r, i) => {
      const s = bySlot.get(i + 1) || null;
      const filled = !!(s && (s.ability || s.item));
      const anim = slotAnim(st, i + 1, s, now, m);
      if (T.phone) {
        const holdCard = !!(s && (s.item || (s.ability && !(m.player && m.player.inCombat))));
        regions.push({ rect: Hb(r), kind: 'slot', slot: i + 1, tip: undefined, ability: s ? s.ability : null, item: (s && s.item) || null, ...(holdCard ? { tapOnly: true } : {}) });
      } else if (filled || sc.drop) regions.push({ rect: Hb(r), kind: 'slot', slot: i + 1, ability: s ? s.ability || null : null, item: (s && s.item) || null });
      return { r, s, anim };
    });
    regions.push({ rect: Ho(d.orbL), kind: 'orb', tip: orbTip(m.player, 'hp') });
    regions.push({ rect: Ho(d.orbR), kind: 'orb', tip: orbTip(m.player, 'res') });
    if (T.phone) {
      for (const b of d.acts) regions.push({ rect: Ha(b), kind: b.id, slot: null });
      const p = m.player;
      if (p && p.mounts && p.mounts.length) { sc.mountOn = true; regions.push({ rect: Ha(d.mount), kind: 'mount', tip: { title: p.mount ? 'Get off' : 'Ride', body: 'Summon your mount, or get off.' } }); }
      // peydoor: Dash (every class; the sim says no while rooted, riding or sitting), with its cooldown sweep
      sc.dash = dashState(m);
      regions.push({ rect: at('dash')(d.dash), kind: 'dash', tip: { title: 'Dash', body: 'A short step back, or the way you are moving. Every 5 s.' } });
      if (opts.chatToggle) regions.push({ rect: at('chatbtn')(d.chatBtn), kind: 'button', id: 'chat-toggle', label: 'chat_toggle', on: () => opts.chatToggle(), tip: { title: 'Chat', body: 'Tap to show or hide chat.' } });
    } else {
      sc.chat = chatLayout(d, opts.log || [], st, false, opts, Hc);
      if (sc.chat.box && !sc.chat.faded) regions.push({ rect: Hc(sc.chat.box), kind: 'chat' });
      TABS.forEach(([id, label], i) => { const r = sc.chat.tabs[i]; if (r) regions.push({ rect: Hc(r), kind: 'button', label: `chat_tab:${id}`, on: () => { st.chatTab = id; st.chatScroll = 0; }, tip: { title: label, body: id === 'all' ? 'Every line.' : id === 'party' ? 'Your party and what is said near you.' : 'Hits, heals, loot and experience.' } }); });
      sc.loot = lootLayout(m, d, st, now, regions, at('menu'), opts);
      for (const b of d.micro) regions.push({ rect: at('menu')(b), kind: 'menu_button', id: b.id, tip: { title: MICRO_TIP[b.id] || b.id, sub: opts.menuKeys && opts.menuKeys[b.id] ? `Key: ${opts.menuKeys[b.id]}` : undefined } });
    }
    // ---- wardencall2: the send-away button (src/ui/send_away.js), only while a summon that stays is out. PC: on the top right
    // corner of its skill's page slot (after the slot, so it is on top); phone: beside Dash, away from the horseshoe
    const pets = (m.player && m.player.stayPets) || [];
    sc.away = null;
    if (pets.length) {
      const b = T.phone ? d.away || awaySpot({ beside: d.dash, gap: 4 }) : awaySpot({ slots: d.slots, abilities: d.slots.map((r, i) => { const s = bySlot.get(i + 1); return (s && s.ability) || null; }), ability: pets[0].ability, size: 30 });
      const busy = !!(m.player && m.player.inCombat);
      sc.away = { b, pets, busy };
      regions.push({ rect: (T.phone ? at('away') : Hb)(b), kind: 'send_away', label: 'send_away', tip: sendAwayTip(pets, busy),
        ...(act && act.send ? { on: () => { st.pressed = 'send_away'; act.send({ t: 'send_away' }); } } : {}) });
    }
    // ---- peydoor: Leave dungeon (only in a dungeon or cave). In a fight the 3 s channel fills the plate; a press cancels it
    sc.leave = leaveState(m);
    if (sc.leave) {
      const lb = d.leave;
      const tip = sc.leave.going ? { title: 'Cancel', body: 'Stay in this place.' } : { title: sc.leave.label, body: 'Go back outside, to the door you came in by. In a fight it takes 3 s, and moving or being hurt stops it.', sub: opts.leaveKey ? `Key: ${opts.leaveKey}` : undefined };
      regions.push({ rect: at('leave')(lb), kind: 'button', id: 'leave', label: sc.leave.going ? 'leave_cancel' : 'leave_zone', tip,
        ...(act && act.leaveZone ? { on: () => act.leaveZone(!!sc.leave.going) } : {}) });
    }
    // ---- your cast and the XP bar
    sc.cast = m.castBar || null;
    if (!T.phone) regions.push({ rect: at('xp')({ x: d.xp.x, y: d.xp.y - 4, w: d.xp.w, h: d.xp.h + 8 }), kind: 'xp' });
    else regions.push({ rect: at('xp')({ x: 0, y: d.xp.y - 6, w: d.xp.w, h: 10 }), kind: 'xp' });
    sc.joy = T.phone ? st.joystick || null : null;
    scene = sc;
    return regions;
  }

  /** peydoor: the hero's dash cooldown ({ frac } with frac the part still to run, 0 = ready). */
  function dashState(m) {
    const p = m.player, until = (p && p.dashAt) || 0, left = until - (m.tick || 0);
    return { frac: left > 0 ? Math.min(1, left / DASH_CD_TICKS) : 0, left: Math.max(0, left / 20) };
  }
  /** peydoor: the Leave plate's state, or null outside a dungeon or cave. */
  function leaveState(m) {
    const z = m.zone, p = m.player;
    if (!p || p.dead || !z || (z.kind !== 'dungeon' && z.kind !== 'cave')) return null;
    const label = z.kind === 'cave' ? 'Leave cave' : 'Leave dungeon';
    const L = p.leaving;
    if (!L) return { label, going: false };
    const t = m.tick || 0;
    return { label, going: true, frac: Math.max(0, Math.min(1, (t - L.start) / Math.max(1, L.end - L.start))), left: Math.max(0, (L.end - t) / 20) };
  }
  function mistTip(t) {
    return { title: mistLines.tipTitle, titleColor: 'blue', body: mistLines.tip({ short: shortName(t.name), template: t.template, left: t.mist ? t.mist.left : null }) };
  }
  function debTip(a) {
    return { title: a.name || 'Debuff', titleColor: 'red', sub: `Debuff${a.mine ? ', yours' : ''}${a.stacks > 1 ? `, ${a.stacks} stacks` : ''}`, body: `${debuffText(a)}${a.left != null ? ` ${Math.ceil(a.left)} sec left.` : ''}` };
  }
  function orbTip(p, kind) {
    if (!p) return null;
    if (kind === 'hp') return { title: 'Health', sub: `${fmtInt(p.hp)} of ${fmtInt(p.hpMax)}`, body: p.dead ? 'You have fallen.' : 'Red ink: when it runs dry, you fall.' };
    if (!p.res) return { title: 'No resource' };
    const word = resourceWord(p.res.kind) || 'Resource';
    return { title: word, sub: `${fmtInt(p.res.cur)} of ${fmtInt(p.res.max)}`, body: `Your skills spend ${word.toLowerCase()}.` };
  }
  function auraRow(auras, B, regions, H) {
    const list = auras.filter((a) => !(a.flags || []).includes('hidden'));
    const buffs = list.filter((a) => a.kind !== 'debuff').slice(0, B.max), debs = list.filter((a) => a.kind === 'debuff').slice(0, Math.max(0, B.max - 2));
    const out = [];
    let x = B.x;
    const put = (a, bad) => {
      const r = { x, y: B.y, w: B.size, h: B.size };
      const ic = a.icon || a.id, src = a.src && a.ab ? a.ab : null;
      const icon = bad ? debuffIcon(g, a) : [ic, src, `icon_${ic}`].find((n) => n && g.frame(n)) || (g.frame(`st8_${ic}`) ? `st8_${ic}` : 'icon_protect');
      out.push({ a, r, bad, icon });
      regions.push({ rect: H({ ...r, h: B.size + 14 }), kind: 'aura', id: a.id,
        tip: { title: a.name || a.id, titleColor: bad ? 'red' : 'gold', sub: bad ? 'Debuff' : 'Buff', body: bad ? `${debuffText(a)}${a.left != null ? ` ${Math.ceil(a.left)} sec left.` : ''}` : a.left != null ? `${Math.ceil(a.left)} sec left.` : 'Lasts until it is used or cancelled.' } });
      x += B.size + B.gap;
    };
    for (const a of buffs) put(a, false);
    if (buffs.length && debs.length) x += B.gap;
    for (const a of debs) put(a, true);
    return out;
  }
  function slotAnim(st, n, s, now, m) {
    const A = st.tomeSlots || (st.tomeSlots = {});
    const a = A[n] || (A[n] = { cd: 0, glow: -9, ready: -9, ab: null });
    const cd = s ? s.cdLeft || 0 : 0;
    if (s && a.ab === (s.ability || s.item)) {
      if (cd > a.cd + 0.4 && cd > 0.5) a.glow = now;                    // it was just used
      if (a.cd > 0.3 && cd <= 0.05) a.ready = now;                      // ready again
    }
    if (st.pressed === `slot${n}` && now - a.glow > 0.7) a.glow = now;
    a.cd = cd; a.ab = s ? s.ability || s.item : null;
    const casting = !!(m.castBar && s && s.ability && m.castBar.ability === s.ability);
    return { glow: now - a.glow, ready: now - a.ready, casting };
  }

  // ---- the quest page: rows in design px (heading, the lead quest with its drop cap and goals, then one line each)
  function questLayout(m, d, st, regions, H, phone) {
    const Q = d.quest, list = m.tracked || [];
    if (!list.length) return null;
    const W = Q.w, pad = phone ? 10 : 18;
    const fT = font(phone ? 12.5 : 19, { serif: true }), fO = font(phone ? 10.5 : 14), fH = font(phone ? 9 : 11), fCap = font(phone ? 18 : 30, { serif: true });
    const lhO = phone ? 14 : 18.2;
    const collapsed = phone && st.trackerCollapsed;
    const sel = list.find((q) => q.id === m.selectedQuest) || list[0];
    const rows = [];
    let y = Q.y + (phone ? 7 : 14);
    if (!phone) { rows.push({ kind: 'head', y: y + 9, left: 'QUESTS', right: `${list.length} OF ${(m.quests || []).filter((q) => q.state !== 'available').length || list.length}` }); y += 16; }
    const capW = tw((sel.name || ' ')[0], fCap) + 4;
    const allT = wrapW((sel.name || '').slice(1), fT, W - 2 * pad - capW), titleLines = allT.slice(0, 2);
    if (allT.length > 2) titleLines[1] = cut(`${titleLines[1]} ${allT[2]}`, fT, W - 2 * pad - capW);
    const titleH = Math.max(titleLines.length * (phone ? 15 : 22), phone ? 18 : 28);
    rows.push({ kind: 'title', y, cap: (sel.name || '?')[0], capW, lines: titleLines, id: sel.id, h: titleH, done: !!sel.done });
    regions.push({ rect: H({ x: Q.x, y: Q.y, w: W, h: (y - Q.y) + titleH }), kind: phone ? 'tracker_head' : 'tracker_quest', id: phone ? undefined : sel.id });
    y += titleH + (phone ? 1 : 3);
    let lines = 0;
    if (!collapsed) {
      const objs = sel.objectives || [];
      const goals = sel.done ? [{ text: sel.turnInName ? `Return to ${sel.turnInName}` : 'Ready to turn in', right: '', done: false, ready: true }]
        : objs.map((o) => ({ text: o.text || '', right: o.need > 1 || objs.length > 1 ? `${o.cur}/${o.need}` : '', done: o.cur >= o.need }));
      if (!sel.done && sel.note) goals.push({ text: sel.note, right: '', note: true });
      for (const o of goals) {
        if (lines >= d.questLines) break;
        const rw = o.right ? tw(o.right, fO) + 10 : 0;
        const ls = phone && !T_port(d) ? [cut(o.text, fO, W - 2 * pad - 16 - rw)] : wrapW(o.text, fO, W - 2 * pad - 16 - rw).slice(0, 2);
        rows.push({ kind: 'obj', y, lines: ls, right: o.right, done: o.done, ready: o.ready, note: o.note, id: sel.id, h: ls.length * lhO + (phone ? 1 : 4) });
        regions.push({ rect: H({ x: Q.x, y, w: W, h: ls.length * lhO + 2 }), kind: 'tracker_quest', id: sel.id });
        y += ls.length * lhO + (phone ? 1 : 4); lines += ls.length;
      }
      const rest = list.filter((q) => q !== sel).slice(0, phone ? 2 : 3);
      if (rest.length) { y += phone ? 3 : 6; rows.push({ kind: 'rule', y }); y += phone ? 4 : 8; }
      for (const q of rest) {
        if (lines >= d.questLines + 2) break;
        const objs = q.objectives || [];
        const right = q.done ? 'Ready to turn in' : objs.length === 1 && objs[0].need > 1 ? `${objs[0].cur}/${objs[0].need}` : '';
        const rw = right ? tw(right, fO) + 10 : 0;
        rows.push({ kind: 'other', y, text: cut(q.name, fO, W - 2 * pad - rw), right, id: q.id, h: lhO + 2, done: !!q.done });
        regions.push({ rect: H({ x: Q.x, y: y - 2, w: W, h: lhO + 2 }), kind: 'tracker_quest', id: q.id });
        y += lhO + 2; lines++;
      }
    }
    const h = y - Q.y + (phone ? 6 : 12);
    const box = { x: Q.x, y: Q.y, w: W, h };
    return { box, rows, pad, fT, fO, fH, fCap, lhO, key: JSON.stringify(rows) + W + h };
  }
  const T_port = (d) => !!d.portrait;

  // ---- chat: wrapped lines newest at the bottom, the tab filter, scroll
  function chatLayout(d, log, st, phone, opts, at) {
    const C = d.chat;
    const tab = st.chatTab || 'all';
    const want = phone ? log : log.filter((l) => (tab === 'all' ? true : tab === 'combat' ? COMBAT_CH.has(l.ch) : PARTY_CH.has(l.ch) || !!l.talk));
    const n = d.chatLines;
    const maxOff = Math.max(0, want.length - n);
    st.chatScroll = Math.max(0, Math.min(maxOff, st.chatScroll || 0));
    const view = want.slice(Math.max(0, want.length - n - st.chatScroll), want.length - st.chatScroll);
    const f = font(phone ? 11 : 13.5);
    const lines = [];
    for (const l of view) wrapW(l.text, f, d.chatLog.w - 8).forEach((t, i) => lines.push({ t, ch: l.ch, cont: i > 0 }));
    const shown = lines.slice(-n);
    const Ch = at(C), fadeHit = (opts.fade || []).some((u) => u && u.x < Ch.x + Ch.w && Ch.x < u.x + u.w && u.y < Ch.y + Ch.h && Ch.y < u.y + u.h);
    st.chatFade = (st.chatFade || 0) + ((fadeHit ? 1 : 0) - (st.chatFade || 0)) * 0.2;
    const hidden = opts.chatShown === false;
    const tabs = phone ? [] : TABS.map(([, label], i) => ({ x: d.chatTabs.x + TABS.slice(0, i).reduce((s, [, l]) => s + tw(l, font(13, { serif: true })) + 24 + 2, 0), y: d.chatTabs.y, w: tw(label, font(13, { serif: true })) + 24, h: d.chatTabs.h }));
    return { box: hidden ? null : d.chatBody, lines: hidden ? [] : shown, f, lh: phone ? 15 : 13.5 * 1.32, tab, tabs: hidden ? [] : tabs, faded: fadeHit, hidden, scroll: st.chatScroll, phone,
      empty: !shown.length, alpha: 1 - 0.75 * Math.min(1, st.chatFade || 0) };
  }
  let lastK = 1;

  // ---- new loot: the newest two items that came into the bags (until the bags are opened, or 5 minutes)
  function lootLayout(m, d, st, now, regions, H, opts) {
    const S = st.tomeLoot || (st.tomeLoot = { seen: null, items: [] });
    const counts = new Map();
    for (const it of (m.bag && m.bag.items) || []) { if (!it) continue; const i = itemInfo(it) || {}; const id = i.id || it.item || it.id; if (!id) continue; counts.set(id, (counts.get(id) || 0) + (it.qty || it.count || 1)); }
    if (S.seen) for (const [id, n] of counts) if (n > (S.seen.get(id) || 0)) { S.items = [{ id, it: ((m.bag.items || []).find((x) => x && ((itemInfo(x) || {}).id || x.item || x.id) === id)), t: now }, ...S.items.filter((o) => o.id !== id)].slice(0, 2); }
    S.seen = counts;
    if (st.open && st.open.has && st.open.has('bags')) S.items = [];
    S.items = S.items.filter((o) => now - o.t < 300 && counts.has(o.id));
    const out = S.items.map((o, i) => {
      const r = d.lootItems[1 - (S.items.length - 1 - i)] || d.lootItems[i];
      const info = itemInfo(o.it || o.id) || {};
      regions.push({ rect: H(r), kind: 'menu_button', id: 'bags', tip: opts.itemTip ? opts.itemTip(o.it || o.id) : { title: info.name || o.id } });
      return { r, info };
    });
    return out;
  }

  // ---------------------------------------------------------------- painting
  const caches = new Map();
  let sizeKey = '';   // hudmove: a resized piece keeps its own cached art, so two pieces that share a drawing do not redraw it in turns
  function chrome(key, w, h, pad, u, fn, ver = '') {
    key = sizeKey + key;
    const full = `${key}|${u.toFixed(4)}|${art.version}|${fontsVersion()}|${ver}`;
    let e = caches.get(key);
    if (e && e.full === full) return e;
    const c = makeCanvas((w + 2 * pad) * u, (h + 2 * pad) * u);
    if (!c) return null;
    const cg = c.getContext('2d');
    cg.setTransform(u, 0, 0, u, pad * u, pad * u);
    fn(cg);
    e = { full, c, pad };
    caches.set(key, e);
    if (caches.size > 240) { const first = caches.keys().next().value; caches.delete(first); }
    return e;
  }
  /** Static art drawn once into a cache in local coords (0, 0 at x, y), then blitted: the shadows cost nothing per frame. */
  function stamp(ctx, P, key, x, y, w, h, pad, fn) { blit(ctx, P, chrome(key, w, h, pad, P.u, fn), x, y); }
  function blit(ctx, P, e, x, y) {
    if (!e) return;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(e.c, Math.round(P.ox + (x - e.pad) * P.u), Math.round(P.oy + (y - e.pad) * P.u));
    ctx.restore();
  }
  function artAt(ctx, P, name, x, y, w, h, ...args) {
    const c = art.get(name, w * P.u, h * P.u, ...args);
    if (!c) return false;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(c, Math.round(P.ox + x * P.u), Math.round(P.oy + y * P.u));
    ctx.restore();
    return true;
  }
  /** A pixel icon into a box (design px): nearest neighbour at a whole multiple when that fills most of it. */
  function icon(ctx, P, name, x, y, s, alpha = 1) {
    const src = name && g.iconSrc ? g.iconSrc(name, false) : null;
    if (!src) return false;
    const f = src.f, dev = s * P.u, n = Math.floor(dev / f[2]);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha *= alpha;
    if (n >= 1 && n * f[2] >= dev * 0.72) {
      ctx.imageSmoothingEnabled = false;
      const sz = n * f[2], dx = Math.round(P.ox + x * P.u + (dev - sz) / 2), dy = Math.round(P.oy + y * P.u + (dev - sz) / 2);
      ctx.drawImage(src.img, f[0], f[1], f[2], f[3], dx, dy, sz, sz);
    } else {
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(src.img, f[0], f[1], f[2], f[3], Math.round(P.ox + x * P.u), Math.round(P.oy + y * P.u), Math.round(dev), Math.round(dev));
    }
    ctx.restore();
    return true;
  }

  function paintUnder(ctx, rl) {
    const sc = scene;
    scene = null;
    if (!sc || !ctx || !rl) { overQ = null; return; }
    const d = sc.d, u = sc.k * rl.base;
    lastK = sc.k;
    const P = { u, ox: rl.ox, oy: rl.oy, now: sc.now };
    overQ = { sc, P };
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    ctx.save();
    ctx.setTransform(u, 0, 0, u, rl.ox, rl.oy);
    ctx.imageSmoothingEnabled = true;
    try {
      const T = (name, fn) => { if (skipSet && skipSet.has(name)) return; if (!prof) { fn(); return; } const a = performance.now(); fn(); prof[name] = (prof[name] || 0) * 0.9 + (performance.now() - a) * 0.1; };
      const on = (id, fn) => pieceAt(ctx, P, sc, rl, id, fn);   // hudmove: fn(P) with the piece's own scale and place
      T('corners', () => corners(ctx, P, sc));
      if (sc.phone && sc.chat) T('chat', () => on('chat', (P) => chatPanel(ctx, P, sc)));
      T('party', () => on('party', (P) => { sc.party.forEach((p) => partyFrame(ctx, P, sc, p)); for (const b of sc.rez) pill(ctx, P, b, 'Rez', b.ok); }));
      T('player', () => on('player', (P) => playerFrame(ctx, P, sc)));
      T('buffs', () => on('buffs', (P) => auras(ctx, P, sc.buffs, sc.phone ? 9.5 : 12)));
      if (sc.m.target) T('target', () => on('target', (P) => targetBanner(ctx, P, sc)));
      T('minimap', () => on('minimap', (P) => minimap(ctx, P, sc)));
      if (sc.quest) T('quest', () => on('quest', (P) => questPage(ctx, P, sc)));
      T('bar', () => on('bar', (P) => { if (sc.phone) skillPanel(ctx, P, sc); else book(ctx, P, sc); }));
      T('orbs', () => on(sc.phone ? 'orbs' : 'bar', (P) => { orb(ctx, P, sc, d.orbL, 'hp'); orb(ctx, P, sc, d.orbR, 'res'); }));
      if (!sc.phone) T('chat', () => { on('chat', (P) => { chatPanel(ctx, P, sc); chatToggle(ctx, P, sc); }); on('menu', (P) => lootAndMenu(ctx, P, sc)); });
      else T('buttons', () => { on('acts', (P) => phoneButtons(ctx, P, sc)); on('chatbtn', (P) => microBtn(ctx, P, d.chatBtn, 'chat', !!(sc.chat && !sc.chat.hidden))); });
      if (sc.phone) T('buttons', () => on('dash', (P) => dashButton(ctx, P, sc)));        // peydoor
      if (sc.away) T('buttons', () => on(sc.phone ? 'away' : 'bar', (P) => awayButton(ctx, P, sc)));   // wardencall2
      if (sc.leave) T('buttons', () => on('leave', (P) => leavePlate(ctx, P, sc)));     // peydoor
      if (sc.cast) T('cast', () => on('cast', (P) => castBar(ctx, P, sc)));
      T('xp', () => on('xp', (P) => xpBar(ctx, P, sc)));
      if (sc.joy) joystick(ctx, P, sc);
    } finally {
      ctx.restore();
      if (t0) { const dt = performance.now() - t0; cost.last = dt; cost.n++; cost.sum += dt; if (cost.n > 30) cost.max = Math.max(cost.max, dt); }
    }
  }
  function pieceAt(ctx, P, sc, rl, id, fn) {
    const X = sc.L.xf && sc.L.xf[id];
    if (!X) { fn(P); return; }
    const u = P.u * X.s, P2 = { ...P, u, ox: P.ox + X.dx * rl.base, oy: P.oy + X.dy * rl.base };
    ctx.save(); ctx.setTransform(u, 0, 0, u, P2.ox, P2.oy);
    sizeKey = X.s === 1 ? '' : `${X.s.toFixed(3)}~`;
    try { fn(P2); } finally { sizeKey = ''; ctx.restore(); }
  }
  const cost = { last: 0, n: 0, sum: 0, max: 0 };
  let prof = null, skipSet = null;   // skipSet: QA only, sections left out (the frame-time hunt)   // section timings (ms, smoothed) while profiling: tome.profile(true)

  function corners(ctx, P, sc) {
    const s = sc.d.corner, W = sc.L.tome.DW, Hh = sc.L.tome.DH;
    const list = sc.phone ? [[0, 0, 1, 1], [W - s, 0, -1, 1]] : [[0, 0, 1, 1], [W - s, 0, -1, 1], [0, Hh - s, 1, -1], [W - s, Hh - s, -1, -1]];
    const c = art.get('corner', s * P.u, s * P.u);
    if (!c) return;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = sc.phone ? 0.8 : 0.95;
    for (const [x, y, fx, fy] of list) {
      const dx = Math.round(P.ox + x * P.u), dy = Math.round(P.oy + y * P.u), w = c.width, h = c.height;
      ctx.save(); ctx.translate(dx + (fx < 0 ? w : 0), dy + (fy < 0 ? h : 0)); ctx.scale(fx, fy); ctx.drawImage(c, 0, 0); ctx.restore();
    }
    ctx.restore();
  }

  // ---- unit frames
  function portrait(ctx, P, name, cls, x, y, s, round = false, tint = null) {
    const letter = (String(name || '?').trim()[0] || '?').toUpperCase();
    const t = tint || CLASS_TINT[cls] || 'blue';
    const e = chrome(`por|${letter}|${t}|${round}|${s}`, s, s, 6, P.u, (c) => {
      const bg = art.get('initialBg', s * P.u, s * P.u, t, round);
      if (bg) { c.save(); c.setTransform(1, 0, 0, 1, 6 * P.u, 6 * P.u); c.drawImage(bg, 0, 0); c.restore(); }
      else { c.fillStyle = '#1f2a5a'; rr(c, s * 0.04, s * 0.04, s * 0.92, s * 0.92, s * 0.06); c.fill(); }
      c.font = font(s * (letter === 'W' || letter === 'M' ? 0.54 : 0.62), { serif: true });
      c.textAlign = 'center'; c.textBaseline = 'alphabetic';
      c.save(); c.shadowColor = 'rgba(0,0,0,0.85)'; c.shadowBlur = 3 * P.u; c.shadowOffsetY = 2 * P.u * s / 100;
      c.fillStyle = gilt(c, 0, s * 0.25, 0, s * 0.75); c.fillText(letter, s / 2, s * 0.71); c.restore();
      c.lineWidth = Math.max(0.6, s * 0.012); c.strokeStyle = '#2a1406'; c.strokeText(letter, s / 2, s * 0.71);
    });
    if (e) blit(ctx, P, e, x, y);
  }
  function bar(ctx, x, y, w, h, frac, cols, { track = 'rgba(60,30,10,0.35)', edge = 'rgba(60,30,10,0.7)', r = h / 2, lag = null } = {}) {
    ctx.save();
    rr(ctx, x, y, w, h, r); ctx.fillStyle = track; ctx.fill();
    ctx.clip();
    if (lag != null && lag > frac) { ctx.fillStyle = 'rgba(255,240,200,0.6)'; ctx.fillRect(x, y, w * Math.min(1, lag), h); }
    if (frac > 0) {
      const gr = ctx.createLinearGradient(0, y, 0, y + h);
      gr.addColorStop(0, cols[0]); gr.addColorStop(0.55, cols[1]); gr.addColorStop(1, cols[2]);
      ctx.fillStyle = gr; ctx.fillRect(x, y, w * Math.max(0, Math.min(1, frac)), h);
    }
    const gl = ctx.createLinearGradient(0, y, 0, y + h);
    gl.addColorStop(0, 'rgba(255,255,255,0.28)'); gl.addColorStop(0.45, 'rgba(255,255,255,0)'); gl.addColorStop(1, 'rgba(0,0,0,0.18)');
    ctx.fillStyle = gl; ctx.fillRect(x, y, w, h);
    ctx.restore();
    ctx.save(); rr(ctx, x + 0.5, y + 0.5, w - 1, h - 1, Math.max(0, r - 0.5)); ctx.lineWidth = 1; ctx.strokeStyle = edge; ctx.stroke(); ctx.restore();
  }
  const resCols = (p) => PAL.res[(p && p.res && p.res.kind) || 'default'] || PAL.res.default;

  function playerFrame(ctx, P, sc) {
    const p = sc.m.player, d = sc.d, B = d.pbody, phone = sc.phone;
    if (!p) return;
    const sub = `${p.clsName || p.cls || ''}`;
    const e = chrome(`pf|${p.name}|${p.level}|${sub}|${phone}|${B.w}`, B.w, B.h, 16, P.u, (c) => {
      shadowed(c, (cc) => { rr(cc, 0, 0, B.w, B.h, [0, 10, 10, 0]); cc.fillStyle = '#d9c393'; cc.fill(); }, { blur: 18, dy: 6, scale: P.u });
      parchment(c, 0, 0, B.w, B.h, [0, 10, 10, 0]);
      giltEdge(c, 0, 0, B.w, B.h, [0, 10, 10, 0]);
      const px = phone ? 22 : 30;
      c.font = font(phone ? 14 : 21, { serif: true }); c.fillStyle = PAL.inkTitle; c.textBaseline = 'alphabetic'; c.textAlign = 'left';
      c.fillText(fit(c, p.name, B.w - px - 14), px, phone ? 19 : 30);
      const lv = String(p.level), lf = font(phone ? 10.5 : 13, { serif: true });
      c.font = lf; const lw = Math.max(phone ? 18 : 24, c.measureText(lv).width + 10), ly = phone ? 25 : 37, lh = phone ? 15 : 18;
      rr(c, px, ly, lw, lh, 3); c.fillStyle = PAL.inkTitle; c.fill();
      c.fillStyle = '#f6dc8a'; c.textAlign = 'center'; c.fillText(lv, px + lw / 2, ly + lh - (phone ? 4 : 4.5));
      c.font = font(phone ? 10.5 : 13.5); c.fillStyle = PAL.inkSub; c.textAlign = 'left'; c.fillText(fit(c, sub, B.w - px - lw - 20), px + lw + 6, ly + lh - (phone ? 4 : 4.5));
    });
    blit(ctx, P, e, B.x, B.y);
    if (!phone) {
      const px = B.x + 30, w = B.w - 30 - 16;
      bar(ctx, px, B.y + 60, w, 10, p.hpMax ? p.hp / p.hpMax : 0, PAL.hp);
      if (p.res) bar(ctx, px, B.y + 73, w, 6, p.res.max ? p.res.cur / p.res.max : 0, resCols(p));
    }
    const R = d.por;
    portrait(ctx, P, p.name, p.cls, R.x, R.y, R.w, false);
    if (p.inCombat && !p.dead) swords(ctx, R.x + R.w - (phone ? 10 : 18), R.y + R.h - (phone ? 10 : 18), phone ? 8 : 13);
    if (p.dead) {
      ctx.save(); rr(ctx, B.x + 4, B.y + 4, B.w - 8, B.h - 8, [0, 8, 8, 0]); ctx.fillStyle = 'rgba(30,8,6,0.72)'; ctx.fill();
      ctx.font = font(phone ? 11 : 15, { serif: true, italic: true });
      const t = sc.m.group && sc.m.group.death ? 'Dead' : p.respawnIn != null ? `Dead. You wake at the lantern in ${Math.ceil(p.respawnIn)}.` : 'Dead. You wake at the lantern.';
      shadowText(ctx, fit(ctx, t, B.w - 24), B.x + B.w / 2 + 8, B.y + B.h / 2 + 5, { fill: '#ff9a7a', align: 'center', scale: P.u });
      ctx.restore();
    }
  }
  function swords(ctx, cx, cy, r) {
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fillStyle = '#2a0c06'; ctx.fill(); ctx.lineWidth = r * 0.16; ctx.strokeStyle = PAL.gilt; ctx.stroke();
    ctx.lineCap = 'round'; ctx.strokeStyle = '#f3ead6'; ctx.lineWidth = r * 0.18;
    const a = r * 0.55;
    ctx.beginPath(); ctx.moveTo(cx - a, cy - a); ctx.lineTo(cx + a, cy + a); ctx.moveTo(cx + a, cy - a); ctx.lineTo(cx - a, cy + a); ctx.stroke();
    ctx.restore();
  }
  function partyFrame(ctx, P, sc, { u, r, debs, sz }) {
    const phone = sc.phone, pp = sc.d.partyPor;
    const bx = r.x + pp - (phone ? 6 : 10), bw = r.w - pp + (phone ? 6 : 10), bh = phone ? 30 : 46, by = r.y + (r.h - bh) / 2;
    const p = ((sc.m.group && sc.m.group.party) || []).find((x) => x.id === u.id) || null;
    ctx.save();
    if (p && p.far && !u.dead) ctx.globalAlpha = 0.6;
    const e = chrome(`pt|${u.name}|${u.clsName}|${phone}|${bw}`, bw, bh, 10, P.u, (c) => {
      shadowed(c, (cc) => { rr(cc, 0, 0, bw, bh, [0, 8, 8, 0]); cc.fillStyle = '#cfb685'; cc.fill(); }, { blur: 10, dy: 4, scale: P.u });
      parchment(c, 0, 0, bw, bh, [0, 8, 8, 0], { top: '#ecdcb4', mid: '#dcc79a', bottom: '#cfb685', burn: 10 });
      giltEdge(c, 0, 0, bw, bh, [0, 8, 8, 0], { thin: true, light: PAL.gilt });
      const px = phone ? 14 : 18;
      c.font = font(phone ? 11 : 14, { serif: true }); c.fillStyle = PAL.ink; c.textBaseline = 'alphabetic';
      const clsW = phone ? 0 : (c.font = font(11), c.measureText(u.clsName || '').width + 8);
      c.font = font(phone ? 11 : 14, { serif: true });
      c.fillText(fit(c, u.name, bw - px - 10 - clsW), px, phone ? 12 : 17);
      if (!phone && u.clsName) { c.font = font(11); c.fillStyle = PAL.inkSub; c.textAlign = 'right'; c.fillText(u.clsName, bw - 10, 16); }
    });
    blit(ctx, P, e, bx, by);
    const px = bx + (phone ? 14 : 18), w = bw - (phone ? 14 : 18) - (phone ? 6 : 10);
    // a fallen friend has no bars: the words that say so (and why Rez is grey) take their place
    if (!u.dead) bar(ctx, px, by + (phone ? 16 : 23), w, phone ? 5 : 8, u.hpFrac || 0, PAL.hp, { edge: 'rgba(60,30,10,0.6)' });
    if (u.res && !u.dead) bar(ctx, px, by + (phone ? 23 : 34), w, phone ? 3 : 5, u.res.frac || 0, PAL.res[u.res.kind] || PAL.res.default, { edge: 'rgba(60,30,10,0.5)' });
    portrait(ctx, P, u.name, u.cls, r.x, r.y + (r.h - pp) / 2, pp, false);
    if (u.dead) { ctx.font = font(phone ? 10 : 14, { serif: true, italic: true }); shadowText(ctx, fallenText(p, rezButton(sc.m.group, u, DRAW)), px, by + (phone ? 24 : 36), { fill: p && p.rezBy ? '#1d6a1d' : '#a01010', blur: 0, dy: 0 }); }
    ctx.restore();
    debs.forEach((a, j) => auraIcon(ctx, P, { a, r: { x: r.x + r.w + 6 + j * (sz + 4), y: r.y + (r.h - sz) / 2, w: sz, h: sz }, bad: true, icon: debuffIcon(g, a) }, 0));
  }

  // ---- auras (round gilt-ringed icons, time under)
  function auras(ctx, P, list, timePx) { for (const o of list) auraIcon(ctx, P, o, timePx); }
  function auraIcon(ctx, P, { a, r, bad, icon: ic }, timePx) {
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2, R = r.w / 2;
    ctx.save();
    stamp(ctx, P, `ring|${bad}|${r.w}`, r.x, r.y, r.w, r.h, 10, (c) => {
      shadowed(c, (cc) => { cc.beginPath(); cc.arc(R, R, R + 3, 0, TAU); cc.fillStyle = '#4a3110'; cc.fill(); }, { blur: 6, dy: 3, scale: P.u });
      c.beginPath(); c.arc(R, R, R + 2.5, 0, TAU); c.fillStyle = bad ? '#b8301c' : PAL.gilt; c.fill();
      c.beginPath(); c.arc(R, R, R, 0, TAU); c.fillStyle = '#1a0e08'; c.fill();
    });
    ctx.restore();
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R - 0.5, 0, TAU); ctx.clip();
    const bg = ctx.createRadialGradient(cx, cy - R * 0.2, 0, cx, cy, R * 1.1);
    const sb = bad ? PAL.schoolBg.fire : PAL.schoolBg.gold;
    bg.addColorStop(0, sb[1]); bg.addColorStop(0.7, sb[2]); bg.addColorStop(1, sb[3]);
    ctx.fillStyle = bg; ctx.fillRect(r.x, r.y, r.w, r.h);
    icon(ctx, P, ic, r.x + r.w * 0.12, r.y + r.h * 0.12, r.w * 0.76);
    if (a.dur && a.left != null) { const f = Math.max(0, Math.min(1, a.left / a.dur)); ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, -Math.PI / 2 + f * TAU, -Math.PI / 2 + TAU); ctx.closePath(); ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fill(); }
    const sh = ctx.createLinearGradient(0, r.y, 0, r.y + r.h * 0.5); sh.addColorStop(0, 'rgba(255,255,255,0.3)'); sh.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sh; ctx.fillRect(r.x, r.y, r.w, r.h * 0.5);
    ctx.restore();
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.lineWidth = 1; ctx.strokeStyle = '#2a1606'; ctx.stroke();
    if (a.stacks > 1) { ctx.font = font(r.w * 0.38, { bold: true }); inkText(ctx, String(a.stacks), r.x + r.w - 1, r.y + r.h - 1, { fill: '#fff', width: 3, align: 'right' }); }
    if (timePx && a.left != null) { ctx.font = font(timePx); shadowText(ctx, clock(a.left), cx, r.y + r.h + timePx + 2, { fill: a.left <= 5 ? '#ff9a7a' : '#fff3cf', align: 'center', scale: P.u, blur: 3 }); }
    ctx.restore();
  }

  // ---- the target banner
  function targetBanner(ctx, P, sc) {
    const t = sc.m.target, d = sc.d, B = d.tbody, phone = sc.phone;
    const hostile = t.faction === 'hostile', boss = t.bossFight || null;
    const tag = boss ? `BOSS${boss.of ? `    PHASE ${boss.phase} OF ${boss.of}` : ''}` : t.elite ? `ELITE    LEVEL ${t.level}` : t.rare ? `RARE    LEVEL ${t.level}` : t.kind === 'player' ? `LEVEL ${t.level}` : `LEVEL ${t.level}`;
    const name = boss && boss.unspoken ? `${t.name}, Unspoken` : t.name;
    const e = chrome(`tb|${name}|${tag}|${phone}|${B.w}|${hostile}`, B.w, B.h, 22, P.u, (c) => {
      shadowed(c, (cc) => { cc.fillStyle = '#dcc697'; cc.fillRect(0, 0, B.w, B.h); }, { blur: 18, dy: 6, scale: P.u });
      parchment(c, 0, 0, B.w, B.h, 0, { top: '#f3e6c4', mid: '#dcc697', bottom: '#c9ae7a' });
      giltEdge(c, 0, 0, B.w, B.h, 0);
      // the scroll rod
      const rw = phone ? 14 : 22, rx = phone ? -10 : -16;
      const rod = c.createLinearGradient(rx, 0, rx + rw, 0);
      rod.addColorStop(0, '#5a3416'); rod.addColorStop(0.35, '#b9894a'); rod.addColorStop(0.5, '#f2d48c'); rod.addColorStop(0.75, '#8a5a26'); rod.addColorStop(1, '#3a200c');
      shadowed(c, (cc) => { rr(cc, rx, -6, rw, B.h + 12, rw / 2); cc.fillStyle = rod; cc.fill(); }, { blur: 8, dy: 4, scale: P.u });
      const cx = (phone ? 18 : 34) + (B.w - (phone ? 18 : 34) - (phone ? 24 : 40)) / 2;
      c.textAlign = 'center'; c.textBaseline = 'alphabetic';
      c.font = font(phone ? 8 : 11); c.fillStyle = PAL.inkGold;
      spaced(c, tag, cx, phone ? (boss ? 10 : 12) : (boss ? 16 : 20), phone ? 1 : 1.6);
      c.font = font(phone ? 12.5 : 20, { serif: true }); c.fillStyle = hostile ? PAL.inkRed : t.kind === 'player' ? '#1d4a1d' : '#1f3d6a';
      if (t.rare && !t.elite && !boss) c.fillStyle = '#3a3a4a';
      c.fillText(fit(c, name, B.w - (phone ? 46 : 80)), cx, phone ? (boss ? 22 : 26) : (boss ? 37 : 43));
    });
    blit(ctx, P, e, B.x, B.y);
    // health
    // a boss: the bar steps up a little so the phase's name and its clocks fit under it, inside the banner
    const bx = B.x + (phone ? 18 : 34), bw = B.w - (phone ? 18 : 34) - (phone ? 24 : 40), by = B.y + (phone ? (boss ? 26 : 31) : (boss ? 43 : 51)), bh = phone ? (boss ? 9 : 10) : (boss ? 15 : 16);
    // mistcue: in the mist for its packs, the health shows as a pale veil (no blow reaches it), worded on the bar
    bar(ctx, bx, by, bw, bh, t.hpFrac || 0, t.mist ? MIST_BAR : hostile ? PAL.hp : ['#9be08a', '#3a9a2a', '#14400c'], { track: 'rgba(60,30,10,0.4)', edge: 'rgba(60,30,10,0.8)' });
    ctx.save(); rr(ctx, bx - 0.5, by - 0.5, bw + 1, bh + 1, bh / 2 + 0.5); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(233,200,115,0.8)'; ctx.stroke(); ctx.restore();
    if (boss && boss.gates) { ctx.save(); ctx.fillStyle = PAL.giltLight; for (const gt of boss.gates) ctx.fillRect(bx + bw * gt - 1, by - 2, 2, bh + 4); ctx.restore(); }
    ctx.font = font(phone ? 9 : 12);
    const pct = t.hpMax ? Math.round((t.hp / t.hpMax) * 1000) / 10 : t.hpPct;
    const txt = t.dead ? 'Dead' : t.mist ? mistLines.barWord : t.hpMax ? `${fmtInt(t.hp)} (${pct}%)` : `${t.hpPct}%`;
    shadowText(ctx, txt, bx + bw / 2, by + bh / 2 + (phone ? 3.3 : 4.3), { fill: t.mist ? '#eef6ff' : '#fff', align: 'center', scale: P.u, blur: 2 });
    if (boss) {
      const clk = [boss.frenzyIn != null ? (boss.frenzyIn > 0 ? `Frenzy ${mmss(boss.frenzyIn)}` : 'Frenzy!') : null, boss.hardIn != null && boss.hardIn < 600 ? (boss.hardIn > 0 ? `Last Count ${mmss(boss.hardIn)}` : 'Last Count!') : null].filter(Boolean).join('   ');
      ctx.font = font(phone ? 8 : 11, { italic: true }); ctx.fillStyle = PAL.inkBrown; ctx.textAlign = 'left';
      if (boss.phaseName) ctx.fillText(fit(ctx, boss.phaseName, bw * 0.5), bx, by + bh + (phone ? 9 : 13));
      if (clk) { ctx.fillStyle = boss.hardIn != null && boss.hardIn < 30 ? '#a01010' : PAL.inkBrown; ctx.textAlign = 'right'; ctx.fillText(fit(ctx, clk, bw * 0.5), bx + bw, by + bh + (phone ? 9 : 13)); }
    }
    // the medallion
    const M = d.tmed;
    stamp(ctx, P, `medsh|${M.w}`, M.x, M.y, M.w, M.h, 20, (c) => shadowed(c, (cc) => { cc.beginPath(); cc.arc(M.w / 2, M.h / 2, M.w * 0.46, 0, TAU); cc.fillStyle = '#0a0c14'; cc.fill(); }, { blur: 12, dy: 5, scale: P.u }));
    if (hostile) artAt(ctx, P, 'foeEye', M.x, M.y, M.w, M.h, boss ? 'red' : t.elite ? 'amber' : t.rare ? 'violet' : 'cyan');
    else portrait(ctx, P, t.name, t.cls, M.x, M.y, M.w, true, t.kind === 'player' ? null : 'green');
    // its debuffs
    for (const o of sc.tdebs || []) if (o.mist) mistMark(ctx, P, o.r); else auraIcon(ctx, P, { a: o.a, r: o.r, bad: true, icon: debuffIcon(g, o.a) }, phone ? 9.5 : 12);
    // its cast
    const c = sc.m.targetCast;
    if (c) {
      const R = d.tcast, can = c.interruptible !== false, frac = c.kind === 'channel' ? 1 - (c.frac || 0) : c.frac || 0;
      ctx.save();
      shadowed(ctx, (cc) => { rr(cc, R.x, R.y, R.w, R.h, R.h / 2); cc.fillStyle = 'rgba(20,10,30,0.8)'; cc.fill(); }, { blur: 8, dy: 2, scale: P.u });
      bar(ctx, R.x, R.y, R.w, R.h, frac, can ? PAL.cast : ['#bbb', '#777', '#333'], { track: 'rgba(20,10,30,0.7)', edge: can ? PAL.giltMid : '#777' });
      ctx.font = font(phone ? 9 : 12);
      shadowText(ctx, fit(ctx, c.name || '', R.w * 0.6), R.x + 8, R.y + R.h / 2 + (phone ? 3.2 : 4.2), { fill: '#fff', scale: P.u });
      shadowText(ctx, can ? 'Interrupt' : 'Cannot interrupt', R.x + R.w - 8, R.y + R.h / 2 + (phone ? 3.2 : 4.2), { fill: can ? '#ffd86a' : '#bbb', align: 'right', scale: P.u });
      ctx.restore();
    }
  }
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  // mistcue: the mist mark, a pale ringed disc with three drifting bands of mist, and the veiled health bar's colours
  const MIST_BAR = ['#eef4fa', '#a9b8c8', '#56657a'];
  function mistMark(ctx, P, r) {
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2, R = r.w / 2;
    ctx.save();
    shadowed(ctx, (cc) => { cc.beginPath(); cc.arc(cx, cy, R + 3, 0, TAU); cc.fillStyle = '#2a3442'; cc.fill(); }, { blur: 6, dy: 3, scale: P.u });
    ctx.beginPath(); ctx.arc(cx, cy, R + 2.5, 0, TAU); ctx.fillStyle = '#cfe0f0'; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.clip();
    const bg = ctx.createRadialGradient(cx, cy - R * 0.3, 0, cx, cy, R * 1.1);
    bg.addColorStop(0, '#5a6e88'); bg.addColorStop(0.7, '#2c3a4e'); bg.addColorStop(1, '#161e2a');
    ctx.fillStyle = bg; ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.lineCap = 'round'; ctx.strokeStyle = '#f2f8ff'; ctx.lineWidth = Math.max(1.5, r.w * 0.09);
    [[-0.32, 0.55, 0], [0, 0.7, 0.18], [0.32, 0.5, -0.12]].forEach(([dy, w, dx], i) => {
      const y = cy + dy * R, x0 = cx + (dx - w) * R, x1 = cx + (dx + w) * R, a = R * 0.12;
      ctx.globalAlpha = 0.95 - i * 0.15;
      ctx.beginPath(); ctx.moveTo(x0, y);
      ctx.bezierCurveTo(x0 + (x1 - x0) * 0.33, y - a, x0 + (x1 - x0) * 0.66, y + a, x1, y); ctx.stroke();
    });
    ctx.restore();
  }
  function spaced(c, s, cx, y, sp) {
    const w = [...s].reduce((a, ch) => a + c.measureText(ch).width + sp, -sp);
    let x = cx - w / 2;
    const al = c.textAlign; c.textAlign = 'left';
    for (const ch of s) { c.fillText(ch, x, y); x += c.measureText(ch).width + sp; }
    c.textAlign = al;
  }

  // ---- the minimap: the map (map pass, round) under a brass rim, the red ribbon with the place's name
  function minimap(ctx, P, sc) {
    const M = sc.d.mm;
    if (!sc.mapPassOn) {
      const mm = sc.m.minimap, img = mm && mapBook ? mapBook.image(mm.zone, 3) : null;
      ctx.save(); ctx.beginPath(); ctx.arc(M.cx, M.cy, M.r, 0, TAU); ctx.fillStyle = '#cdbf94'; ctx.fill(); ctx.clip();
      if (img) {
        // minizoom: the part in view is (diameter / zoom) of the 3 px a tile image, scaled to the circle
        const ppt = 3, view = M.r * 2, src = view / cleanZoom(mm.zoom);
        const sx = (mm.x / 16) * ppt - src / 2, sy = (mm.y / 16) * ppt - src / 2;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, sx, sy, src, src, M.cx - M.r, M.cy - M.r, view, view);
        ctx.fillStyle = '#fff'; ctx.strokeStyle = '#1a1a1a'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(M.cx, M.cy - 8); ctx.lineTo(M.cx + 6, M.cy + 7); ctx.lineTo(M.cx, M.cy + 4); ctx.lineTo(M.cx - 6, M.cy + 7); ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      ctx.restore();
    }
    // inner shade
    ctx.save(); ctx.beginPath(); ctx.arc(M.cx, M.cy, M.r, 0, TAU); ctx.clip();
    const sh = ctx.createRadialGradient(M.cx, M.cy, M.r * 0.75, M.cx, M.cy, M.r);
    sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.5)');
    ctx.fillStyle = sh; ctx.fillRect(M.cx - M.r, M.cy - M.r, 2 * M.r, 2 * M.r); ctx.restore();
    if (!artAt(ctx, P, 'mmRim', M.x, M.y, M.w, M.h)) { ctx.save(); ctx.beginPath(); ctx.arc(M.cx, M.cy, M.r + 6, 0, TAU); ctx.lineWidth = 12; ctx.strokeStyle = giltDiag(ctx, M.x, M.y, M.w, M.h); ctx.stroke(); ctx.restore(); }
    ctx.save(); ctx.font = font(sc.phone ? 7 : 12, { serif: true }); ctx.fillStyle = '#2a1406'; ctx.textAlign = 'center'; ctx.fillText('N', M.cx, M.y + M.h * 0.144); ctx.restore();
    if (sc.zoomBoxes) { zoomStud(ctx, P, sc.zoomBoxes.plusVis, 1, canStep(sc.zoom, 1)); zoomStud(ctx, P, sc.zoomBoxes.minusVis, -1, canStep(sc.zoom, -1)); }
    // the ribbon
    const Rb = sc.d.ribbon, zn = (sc.m.zone && sc.m.zone.name) || '';
    const e = chrome(`rib|${zn}|${Rb.w}`, Rb.w, Rb.h, 8, P.u, (c) => {
      const pth = () => { c.beginPath(); c.moveTo(0, 0); c.lineTo(Rb.w, 0); c.lineTo(Rb.w * 0.92, Rb.h / 2); c.lineTo(Rb.w, Rb.h); c.lineTo(0, Rb.h); c.lineTo(Rb.w * 0.08, Rb.h / 2); c.closePath(); };
      shadowed(c, (cc) => { pth(); cc.fillStyle = PAL.ribbonDark; cc.fill(); }, { blur: 6, dy: 3, scale: P.u });
      pth(); const gr = c.createLinearGradient(0, 0, 0, Rb.h); gr.addColorStop(0, PAL.ribbon); gr.addColorStop(1, PAL.ribbonDark); c.fillStyle = gr; c.fill();
      c.save(); pth(); c.clip(); c.strokeStyle = 'rgba(233,200,115,0.7)'; c.lineWidth = 1; c.beginPath(); c.moveTo(0, 3.5); c.lineTo(Rb.w, 3.5); c.moveTo(0, Rb.h - 3.5); c.lineTo(Rb.w, Rb.h - 3.5); c.stroke(); c.restore();
      c.font = font(Rb.h * 0.45, { serif: true }); c.textAlign = 'center'; c.textBaseline = 'alphabetic';
      c.save(); c.shadowColor = '#000'; c.shadowBlur = 2 * P.u; c.shadowOffsetY = 1 * P.u; c.fillStyle = PAL.ribbonText;
      c.fillText(fit(c, zn, Rb.w * 0.78), Rb.w / 2, Rb.h / 2 + Rb.h * 0.16); c.restore();
    });
    blit(ctx, P, e, Rb.x, Rb.y);
    if (sc.d.zsub && sc.m.minimap) {
      ctx.font = font(12.5);
      shadowText(ctx, `${Math.floor(sc.m.minimap.x / 16)}, ${Math.floor(sc.m.minimap.y / 16)}`, sc.d.zsub.x, sc.d.zsub.y + 12, { fill: '#e9dcbc', align: 'center', scale: P.u, blur: 4 });
    }
  }

  /** minizoom: a small leather stud with a gilt ring and a gilt + or - (dimmed at the last stop); cached per look and size. */
  function zoomStud(ctx, P, b, n, can) {
    const R = b.w / 2;
    stamp(ctx, P, `mz|${n}|${can}|${b.w}`, b.x, b.y, b.w, b.h, 6, (c) => {
      c.globalAlpha = can ? 1 : 0.55;
      shadowed(c, (cc) => { cc.beginPath(); cc.arc(R, R, R, 0, TAU); cc.fillStyle = '#2a0c06'; cc.fill(); }, { blur: 4, dy: 2, color: 'rgba(0,0,0,0.6)', scale: P.u });
      const gr = c.createRadialGradient(R * 0.8, R * 0.7, 0, R, R, R);
      gr.addColorStop(0, '#7a3418'); gr.addColorStop(1, '#2a0c06');
      c.beginPath(); c.arc(R, R, R, 0, TAU); c.fillStyle = gr; c.fill();
      c.lineWidth = Math.max(1, R * 0.16); c.strokeStyle = giltDiag(c, 0, 0, b.w, b.h); c.beginPath(); c.arc(R, R, R - c.lineWidth / 2, 0, TAU); c.stroke();
      const a = R * 0.5, t = Math.max(1.4, R * 0.2);
      c.fillStyle = can ? '#f3d68a' : '#b49a6a';
      c.fillRect(R - a, R - t / 2, 2 * a, t);
      if (n > 0) c.fillRect(R - t / 2, R - a, t, 2 * a);
    });
  }

  // ---- the quest page
  function questPage(ctx, P, sc) {
    const q = sc.quest, B = q.box, phone = sc.phone;
    const Bh = sc.at('quest')(B), faded = sc.fade.some((u0) => u0 && u0.x < Bh.x + Bh.w && Bh.x < u0.x + u0.w && u0.y < Bh.y + Bh.h && Bh.y < u0.y + u0.h);
    const e = chrome(`qp|${phone}`, B.w, B.h, 18, P.u, (c) => {
      shadowed(c, (cc) => { rr(cc, 0, 0, B.w, B.h, 4); cc.fillStyle = 'rgba(220,198,151,0.94)'; cc.fill(); }, { blur: 18, dy: 6, scale: P.u });
      parchment(c, 0, 0, B.w, B.h, 4, { top: 'rgba(243,230,196,0.96)', mid: 'rgba(230,212,170,0.95)', bottom: 'rgba(220,198,151,0.95)', burn: 24 });
      giltEdge(c, 0, 0, B.w, B.h, 4);
      for (const r of q.rows) qRow(c, r, q, 0, -B.y, phone);
    }, q.key);
    ctx.save(); if (faded) ctx.globalAlpha = 0.3; blit(ctx, P, e, B.x, B.y); ctx.restore();
  }
  function qRow(c, r, q, x0, dy, phone) {
    const pad = q.pad, W = q.box.w, y = r.y + dy;
    c.textBaseline = 'alphabetic'; c.textAlign = 'left';
    if (r.kind === 'head') {
      c.font = q.fH; c.fillStyle = PAL.inkGold; spacedL(c, r.left, pad, y, 2); c.textAlign = 'right'; spacedR(c, r.right, W - pad, y, 1.5);
    } else if (r.kind === 'title') {
      c.font = q.fCap; c.save(); c.fillStyle = PAL.edgeGilt; c.fillText(r.cap, pad + 1, y + (phone ? 15 : 25) + 1); c.fillStyle = PAL.initialBlue; c.fillText(r.cap, pad, y + (phone ? 15 : 25)); c.restore();
      c.font = q.fT; c.fillStyle = r.done ? '#1d6a1d' : PAL.inkRed;
      r.lines.forEach((ln, i) => c.fillText(ln, pad + r.capW, y + (phone ? 13 : 19) + i * (phone ? 15 : 22)));
    } else if (r.kind === 'obj') {
      c.font = q.fO;
      const bx = pad + 5, by = y + (phone ? 6 : 8);
      c.save(); c.translate(bx, by); c.rotate(Math.PI / 4); const s = phone ? 6 : 8;
      c.fillStyle = r.done ? PAL.inkRed : r.ready ? '#1d6a1d' : 'rgba(255,255,255,0.35)'; c.fillRect(-s / 2, -s / 2, s, s); c.strokeStyle = PAL.edgeDark; c.lineWidth = 1; c.strokeRect(-s / 2, -s / 2, s, s); c.restore();
      c.fillStyle = r.note ? '#1f3d9a' : r.ready ? '#1d6a1d' : PAL.ink;
      c.globalAlpha = r.done ? 0.6 : 1;
      r.lines.forEach((ln, i) => { c.fillText(ln, pad + 16, y + (phone ? 10 : 13) + i * q.lhO); if (r.done) { const w = c.measureText(ln).width; c.fillRect(pad + 16, y + (phone ? 6.5 : 8.5) + i * q.lhO, w, 1); } });
      if (r.right) { c.textAlign = 'right'; c.fillText(r.right, W - pad, y + (phone ? 10 : 13)); }
      c.globalAlpha = 1;
    } else if (r.kind === 'rule') {
      c.fillStyle = 'rgba(107,74,26,0.4)'; c.fillRect(pad, y, W - 2 * pad, 1);
    } else if (r.kind === 'other') {
      c.font = q.fO; c.fillStyle = PAL.inkBrown; c.fillText(r.text, pad, y + (phone ? 10 : 13));
      if (r.right) { c.textAlign = 'right'; c.fillStyle = r.done ? '#1d6a1d' : PAL.inkBrown; c.fillText(r.right, W - pad, y + (phone ? 10 : 13)); }
    }
  }
  function spacedL(c, s, x, y, sp) { c.textAlign = 'left'; for (const ch of s) { c.fillText(ch, x, y); x += c.measureText(ch).width + sp; } }
  function spacedR(c, s, x, y, sp) { const w = [...s].reduce((a, ch) => a + c.measureText(ch).width + sp, -sp); spacedL(c, s, x - w, y, sp); }

  // ---- the book (PC) and the skill panel (phone)
  function book(ctx, P, sc) {
    const B = sc.d.book;
    const e = chrome(`book|${B.w}`, B.w, B.h, 30, P.u, (c) => {
      shadowed(c, (cc) => { rr(cc, -10, 6, B.w + 20, B.h + 4, 10); cc.fillStyle = '#3a120a'; cc.fill(); }, { blur: 24, dy: 10, color: 'rgba(0,0,0,0.65)', scale: P.u });
      leather(c, -10, 6, B.w + 20, B.h + 4, 10);
      giltEdge(c, -10, 6, B.w + 20, B.h + 4, 10, { dark: '#2a0c06', light: '#c9a24e' });
      const page = (x, left) => {
        c.save();
        // the page stack under the page
        for (const [dy2, col] of [[6, '#e9dcbc'], [4, '#b9a074'], [2, '#e9dcbc']]) { c.fillStyle = col; c.fillRect(x, dy2, 394, B.h - 8); }
        c.beginPath();
        if (left) { c.moveTo(x, B.h * 0.04); c.quadraticCurveTo(x + 197, -B.h * 0.02, x + 394, B.h * 0.08); c.lineTo(x + 394, B.h - 8); c.lineTo(x, B.h - 8); }
        else { c.moveTo(x, B.h * 0.08); c.quadraticCurveTo(x + 197, -B.h * 0.02, x + 394, B.h * 0.04); c.lineTo(x + 394, B.h - 8); c.lineTo(x, B.h - 8); }
        c.closePath();
        const gr = c.createLinearGradient(0, 0, 0, B.h); gr.addColorStop(0, '#f6eacb'); gr.addColorStop(0.7, '#e1cda0'); gr.addColorStop(1, '#cdb27e');
        c.fillStyle = gr; c.fill(); c.clip();
        const p = c.createPattern && makeGrainPattern(c); if (p) { c.fillStyle = p; c.fillRect(x, 0, 394, B.h); }
        const gx = left ? x + 394 : x, gs = c.createLinearGradient(gx, 0, left ? gx - 40 : gx + 40, 0);
        gs.addColorStop(0, 'rgba(80,50,15,0.55)'); gs.addColorStop(1, 'rgba(80,50,15,0)'); c.fillStyle = gs; c.fillRect(x, 0, 394, B.h);
        c.restore();
        c.save(); c.strokeStyle = '#8a6a30'; c.lineWidth = 1; c.strokeRect(x + 0.5, B.h * 0.06, 393, B.h - 8 - B.h * 0.06); c.restore();
      };
      page(6, true); page(400, false);
      const sp = c.createLinearGradient(B.w / 2 - 7, 0, B.w / 2 + 7, 0);
      sp.addColorStop(0, 'rgba(80,50,15,0.6)'); sp.addColorStop(0.5, 'rgba(40,20,5,0.85)'); sp.addColorStop(1, 'rgba(80,50,15,0.6)');
      c.fillStyle = sp; c.fillRect(B.w / 2 - 7, 4, 14, B.h - 10);
      // the slots' gilt frames
      for (const r of sc.d.slots) slotFrame(c, r.x - B.x, r.y - B.y, r.w, P.u, 9);
    });
    blit(ctx, P, e, B.x, B.y);
    sc.slots.forEach((o, i) => slot(ctx, P, sc, o, i, 4));
  }
  function makeGrainPattern(c) { const gn = grain('vellum'); return gn ? c.createPattern(gn, 'repeat') : null; }
  function slotFrame(c, x, y, s, u, r) {
    shadowed(c, (cc) => { rr(cc, x, y, s, s, r); cc.fillStyle = '#8d6420'; cc.fill(); }, { blur: 6, dy: 3, color: 'rgba(60,30,5,0.55)', scale: u });
    rr(c, x, y, s, s, r); c.fillStyle = gilt(c, 0, y, 0, y + s); c.fill();
    c.lineWidth = 1; c.strokeStyle = '#5a3c10'; rr(c, x + 0.5, y + 0.5, s - 1, s - 1, r); c.stroke();
    const ins = s > 60 ? 4 : 3;
    rr(c, x + ins, y + ins, s - 2 * ins, s - 2 * ins, 6); c.fillStyle = '#140c08'; c.fill();
  }
  function skillPanel(ctx, P, sc) {
    const S = sc.d.skills;
    const e = chrome(`skp|${S.w}|${S.h}`, S.w, S.h, 18, P.u, (c) => {
      shadowed(c, (cc) => { rr(cc, 0, 0, S.w, S.h, 10); cc.fillStyle = '#d2bb8b'; cc.fill(); }, { blur: 16, dy: 6, scale: P.u });
      parchment(c, 0, 0, S.w, S.h, 10, { top: '#f1e3bf', mid: '#e0cb9e', bottom: '#d2bb8b', burn: 14 });
      giltEdge(c, 0, 0, S.w, S.h, 10);
      for (const r of sc.d.slots) slotFrame(c, r.x - S.x, r.y - S.y, r.w, P.u, 8);
    });
    blit(ctx, P, e, S.x, S.y);
    sc.slots.forEach((o, i) => slot(ctx, P, sc, o, i, 3));
  }
  function slot(ctx, P, sc, { r, s, anim }, i, ins) {
    const x = r.x + ins, y = r.y + ins, w = r.w - 2 * ins, cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    const empty = !s || (!s.ability && !s.item);
    const a = s && s.ability ? abilityInfo(s.ability) || {} : {};
    const sch = a.school || null, gc = PAL.school[sch] || PAL.school.default;
    // cast glow (behind)
    if (!empty && (anim.glow < 0.65 || anim.casting)) {
      const k2 = anim.casting ? 0.6 + 0.25 * Math.sin(sc.now * 8) : 1 - anim.glow / 0.65;
      const gr = ctx.createRadialGradient(cx, cy, 0, cx, cy, r.w * (0.8 + (anim.casting ? 0 : 0.3 * (anim.glow / 0.65))));
      gr.addColorStop(0, `rgba(255,240,190,${0.9 * k2})`); gr.addColorStop(0.42, `rgba(${gc},${0.7 * k2})`); gr.addColorStop(1, `rgba(${gc},0)`);
      ctx.fillStyle = gr; ctx.fillRect(cx - r.w * 1.2, cy - r.w * 1.2, r.w * 2.4, r.w * 2.4);
    }
    ctx.save(); rr(ctx, x, y, w, w, 6); ctx.clip();
    if (!empty) {
      const bg = SCHOOL_BG[sch] || (s.item ? 'gold' : 'physical'), cols = PAL.schoolBg[bg];
      const gr = ctx.createRadialGradient(cx, y + w * 0.42, 0, cx, y + w * 0.42, w * 0.75);
      gr.addColorStop(0, cols[0]); gr.addColorStop(0.35, cols[1]); gr.addColorStop(0.8, cols[2]); gr.addColorStop(1, cols[3]);
      ctx.fillStyle = gr; ctx.fillRect(x, y, w, w);
      const press = anim.glow < 0.25 ? 0.9 + 0.1 * (anim.glow / 0.25) : 1;
      const isz = w * 0.86 * press;
      icon(ctx, P, s.icon, cx - isz / 2, cy - isz / 2, isz);
      if (!s.inRange) { ctx.fillStyle = 'rgba(224,60,40,0.42)'; ctx.fillRect(x, y, w, w); }
      if (!s.usable) { ctx.fillStyle = 'rgba(12,8,20,0.6)'; ctx.fillRect(x, y, w, w); }
      if (s.item && !s.count) { ctx.fillStyle = 'rgba(120,120,130,0.55)'; ctx.fillRect(x, y, w, w); }
      const onCd = s.cdLeft > 0.05 && s.cdLeft >= (s.gcdLeft || 0);
      if (onCd) sweep(ctx, cx, cy, w, s.cdTotal ? s.cdLeft / s.cdTotal : 1, 0.74, true);
      else if (s.gcdLeft > 0.02) sweep(ctx, cx, cy, w, s.gcdLeft / (s.gcdTotal || 1), 0.42, false);
      // the vignette and shine
      const vg = ctx.createRadialGradient(cx, cy, w * 0.36, cx, cy, w * 0.75); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.55)');
      ctx.fillStyle = vg; ctx.fillRect(x, y, w, w);
      const sh = ctx.createLinearGradient(0, y, 0, y + w * 0.47); sh.addColorStop(0, 'rgba(255,255,255,0.28)'); sh.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sh; ctx.fillRect(x, y, w, w * 0.47);
      if (anim.ready < 0.5) { const k3 = 1 - anim.ready / 0.5; ctx.strokeStyle = `rgba(255,240,200,${0.9 * k3})`; ctx.lineWidth = 6 * k3 + 1; rr(ctx, x, y, w, w, 6); ctx.stroke(); }
      if (onCd) {
        ctx.font = font(w * (sc.phone ? 0.36 : 0.34), { serif: true, bold: true });
        inkText(ctx, clock(s.cdLeft), cx, cy + w * 0.12, { fill: '#fff6dc', width: 3, align: 'center' });
      }
      if (s.chargesMax > 1) {
        const n = s.chargesMax, pw = w * 0.12, gp = w * 0.05, px0 = cx - (n * pw + (n - 1) * gp) / 2, py = y + w - pw * 0.9;
        for (let kk = 0; kk < n; kk++) { ctx.beginPath(); ctx.arc(px0 + kk * (pw + gp) + pw / 2, py, pw / 2, 0, TAU); ctx.fillStyle = kk < (s.charges || 0) ? '#ffd23a' : '#4a4560'; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = '#1a0e08'; ctx.stroke(); }
      }
      if (s.item) { ctx.font = font(w * 0.26, { bold: true }); inkText(ctx, String(s.count || 0), x + w - 3, y + w - 4, { fill: s.count ? '#fff' : '#ff7a6a', width: 3, align: 'right' }); }
    } else {
      ctx.fillStyle = 'rgba(40,24,12,0.85)'; ctx.fillRect(x, y, w, w);
    }
    ctx.restore();
    ctx.save(); rr(ctx, x, y, w, w, 6); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.stroke(); ctx.restore();
    if (!empty && (anim.glow < 0.65)) { const k4 = 1 - anim.glow / 0.65, sp = 1 + 0.45 * (anim.glow / 0.65); ctx.save(); ctx.strokeStyle = `rgba(${gc},${k4})`; ctx.lineWidth = 2; ctx.shadowColor = `rgba(${gc},${0.8 * k4})`; ctx.shadowBlur = 18 * P.u; rr(ctx, cx - (w / 2) * sp, cy - (w / 2) * sp, w * sp, w * sp, 6 * sp); ctx.stroke(); ctx.restore(); }
    if (sc.pressed === `slot${i + 1}` && sc.phone) { ctx.save(); ctx.strokeStyle = '#fff7d6'; ctx.lineWidth = 2; rr(ctx, r.x - 1, r.y - 1, r.w + 2, r.h + 2, 9); ctx.stroke(); ctx.restore(); }
    if (sc.drop) { ctx.save(); ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 2.5; ctx.shadowColor = 'rgba(255,211,77,0.9)'; ctx.shadowBlur = 10 * P.u; rr(ctx, r.x - 2, r.y - 2, r.w + 4, r.h + 4, 10); ctx.stroke(); ctx.restore(); }
    // the key badge
    const kl = sc.phone ? String(i + 1) : sc.keyLabels[i] || String(i + 1);
    const kr = sc.phone ? 8 : 10, kx = r.x + r.w - kr + (sc.phone ? 3 : 0) - 2, ky = r.y + kr - (sc.phone ? 3 : 4);
    const kf = font(sc.phone ? 10 : 12, { bold: true }), kw = Math.max(2 * kr, tw(kl, kf) + 8);
    stamp(ctx, P, `kb|${kl}|${kr}`, kx + kr - kw, ky - kr, kw, 2 * kr, 6, (c) => {
      c.save(); c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 3 * P.u; c.shadowOffsetY = 1 * P.u;
      const kg = c.createRadialGradient(kw - kr * 1.2, kr * 0.7, 0, kw - kr, kr, kr * 1.2);
      kg.addColorStop(0, '#fff1b8'); kg.addColorStop(0.55, '#d9b45a'); kg.addColorStop(1, '#8d6420');
      c.fillStyle = kg; rr(c, 0, 0, kw, 2 * kr, kr); c.fill(); c.restore();
      c.font = kf; c.fillStyle = '#2a1406'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(kl, kw / 2, kr + 0.5);
    });
  }
  function sweep(ctx, cx, cy, w, frac, alpha, line) {
    const f = Math.max(0, Math.min(1, frac)), R = w;
    const a0 = -Math.PI / 2 + (1 - f) * TAU, a1 = -Math.PI / 2 + TAU;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, a0, a1); ctx.closePath();
    ctx.fillStyle = `rgba(10,6,14,${alpha})`; ctx.fill();
    if (line && f > 0.01 && f < 0.99) {
      ctx.save(); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a0) * w * 0.12, cy + Math.sin(a0) * w * 0.12); ctx.lineTo(cx + Math.cos(a0) * R, cy + Math.sin(a0) * R);
      ctx.strokeStyle = 'rgba(255,226,150,0.3)'; ctx.lineWidth = 6; ctx.stroke(); ctx.strokeStyle = 'rgba(255,236,170,0.95)'; ctx.lineWidth = 2; ctx.stroke(); ctx.restore();
    }
  }

  // ---- the ink-well orbs
  function orb(ctx, P, sc, R, kind) {
    const p = sc.m.player;
    if (!p) return;
    const phone = sc.phone, ins = R.w * (22 / 196), cx = R.x + R.w / 2, cy = R.y + R.h / 2, r = R.w / 2 - ins;
    const frac = kind === 'hp' ? (p.hpMax ? p.hp / p.hpMax : 0) : p.res && p.res.max ? p.res.cur / p.res.max : 0;
    const cols = kind === 'hp' ? PAL.hpOrb : PAL.resOrb[(p.res && p.res.kind) || 'default'] || PAL.resOrb.default;
    // smooth the level (the liquid eases toward the value)
    const A = sc.st.tomeOrbs || (sc.st.tomeOrbs = {});
    const prev = A[kind] == null ? frac : A[kind];
    const lv = prev + (frac - prev) * 0.18;
    A[kind] = Math.abs(lv - frac) < 0.001 ? frac : lv;
    ctx.save();
    stamp(ctx, P, `orbsh|${R.w}`, R.x, R.y, R.w, R.h, 24, (c) => shadowed(c, (cc) => { cc.beginPath(); cc.arc(R.w / 2, R.h / 2, r + ins * 0.6, 0, TAU); cc.fillStyle = '#050304'; cc.fill(); }, { blur: 14, dy: 6, color: 'rgba(0,0,0,0.65)', scale: P.u }));
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.clip();
    const bg = ctx.createRadialGradient(cx, cy - r * 0.2, 0, cx, cy, r); bg.addColorStop(0, '#1a1012'); bg.addColorStop(1, '#050304');
    ctx.fillStyle = bg; ctx.fillRect(cx - r, cy - r, 2 * r, 2 * r);
    const top = cy + r - 2 * r * A[kind];
    if (A[kind] > 0.001) {
      const lg = ctx.createRadialGradient(cx - r * 0.2, cy + r * 0.2, 0, cx, cy + r * 0.2, r * 1.15);
      lg.addColorStop(0, cols[0]); lg.addColorStop(0.45, cols[1]); lg.addColorStop(1, cols[2]);
      const t = sc.now, amp = r * (phone ? 0.06 : 0.05);
      const wave = (ph, speed, a2, col) => {
        ctx.beginPath(); ctx.moveTo(cx - r, cy + r + 2);
        for (let xx = -r; xx <= r; xx += r / 12) ctx.lineTo(cx + xx, top + Math.sin((xx / r) * Math.PI * 1.5 + t * speed + ph) * a2);
        ctx.lineTo(cx + r, cy + r + 2); ctx.closePath(); ctx.fillStyle = col; ctx.fill();
      };
      ctx.globalAlpha = 0.55; wave(1.7, -1.4, amp * 0.8, cols[4]);
      ctx.globalAlpha = 1; wave(0, 2, amp, lg);
      // a slow swirl in the ink (plain alpha: a blend mode costs a GPU canvas a slow path)
      ctx.save(); ctx.globalAlpha = 0.18;
      const sw = ctx.createLinearGradient(cx + Math.cos(t * 0.45) * r, cy + Math.sin(t * 0.45) * r, cx - Math.cos(t * 0.45) * r, cy - Math.sin(t * 0.45) * r);
      sw.addColorStop(0, 'rgba(255,255,255,0.35)'); sw.addColorStop(0.5, 'rgba(0,0,0,0)'); sw.addColorStop(1, 'rgba(0,0,0,0.3)');
      ctx.fillStyle = sw; ctx.fillRect(cx - r, top - amp, 2 * r, cy + r - top + amp); ctx.restore();
    }
    // the glass
    const gl = ctx.createRadialGradient(cx - r * 0.24, cy - r * 0.56, 0, cx - r * 0.24, cy - r * 0.56, r * 0.6);
    gl.addColorStop(0, 'rgba(255,255,255,0.5)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gl; ctx.save(); ctx.translate(cx - r * 0.24, cy - r * 0.56); ctx.scale(1, 0.65); ctx.translate(-(cx - r * 0.24), -(cy - r * 0.56)); ctx.fillRect(cx - r, cy - r * 1.5, 2 * r, 2 * r); ctx.restore();
    const ed = ctx.createRadialGradient(cx, cy, r * 0.58, cx, cy, r); ed.addColorStop(0, 'rgba(0,0,0,0)'); ed.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = ed; ctx.fillRect(cx - r, cy - r, 2 * r, 2 * r);
    ctx.restore();
    if (!artAt(ctx, P, 'orbRim', R.x, R.y, R.w, R.h)) { ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r + ins * 0.4, 0, TAU); ctx.lineWidth = ins * 0.6; ctx.strokeStyle = giltDiag(ctx, R.x, R.y, R.w, R.h); ctx.stroke(); ctx.restore(); }
    const big = kind === 'hp' ? fmtInt(p.hp) : p.res ? fmtInt(p.res.cur) : '';
    const word = kind === 'hp' ? 'HEALTH' : p.res ? String(resourceWord(p.res.kind) || '').toUpperCase() : '';
    ctx.font = font(phone ? 13 : 26, { serif: true });
    inkText(ctx, big, cx, cy + (phone ? 2 : 4), { fill: '#fff', width: phone ? 3 : 4, align: 'center' });
    const wf = font(phone ? 8 : 12), sp = phone ? 0.8 : 1.2, ww = Math.ceil([...word].reduce((a2, ch) => a2 + tw(ch, wf) + sp, -sp)) + 8, wh = phone ? 12 : 18;
    stamp(ctx, P, `ow|${word}|${phone}`, cx - ww / 2, cy + (phone ? 13 : 24) - wh + 4, ww, wh, 4, (c) => {
      c.font = wf; c.save(); c.shadowColor = 'rgba(0,0,0,0.95)'; c.shadowBlur = 3 * P.u; c.shadowOffsetY = 1 * P.u; c.fillStyle = PAL.creamText;
      let wx = 4; for (const ch of word) { c.fillText(ch, wx, wh - 4); wx += c.measureText(ch).width + sp; } c.restore();
    });
  }

  // ---- chat
  function chatPanel(ctx, P, sc) {
    const c = sc.chat, d = sc.d;
    if (!c || c.hidden) return;
    if (c.phone && c.empty) return;
    const B = d.chatBody;
    ctx.save();
    ctx.globalAlpha = c.alpha;
    if (!c.phone) {
      c.tabs.forEach((r, i) => {
        const on = TABS[i][0] === c.tab;
        ctx.save(); rr(ctx, r.x, r.y + 1, r.w, r.h - 1, [6, 6, 0, 0]);
        const gr = ctx.createLinearGradient(0, r.y, 0, r.y + r.h); gr.addColorStop(0, on ? '#8a3c1c' : '#5a2a16'); gr.addColorStop(1, on ? '#5a2410' : '#3a180c');
        ctx.fillStyle = gr; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = PAL.giltMid; ctx.stroke(); ctx.restore();
        ctx.font = font(13, { serif: true }); ctx.fillStyle = on ? '#fff1c0' : PAL.creamGold; ctx.textAlign = 'center'; ctx.fillText(TABS[i][1], r.x + r.w / 2, r.y + r.h - 7);
      });
    }
    const e = chrome(`chatbody|${B.w}|${B.h}|${c.phone}`, B.w, B.h, 12, P.u, (cg) => {
      shadowed(cg, (cc) => { rr(cc, 0, 0, B.w, B.h, 8); cc.fillStyle = 'rgba(20,10,5,0.6)'; cc.fill(); }, { blur: 18, dy: 6, color: 'rgba(0,0,0,0.45)', scale: P.u });
      cg.clearRect(-12, -12, B.w + 24, B.h + 24);
      rr(cg, 0, 0, B.w, B.h, 8);
      const gr = cg.createLinearGradient(0, 0, 0, B.h); gr.addColorStop(0, c.phone ? 'rgba(30,16,8,0.55)' : 'rgba(30,16,8,0.72)'); gr.addColorStop(1, c.phone ? 'rgba(20,10,5,0.62)' : 'rgba(20,10,5,0.82)');
      cg.fillStyle = gr; cg.fill();
      rr(cg, 0.5, 0.5, B.w - 1, B.h - 1, 8); cg.lineWidth = 1; cg.strokeStyle = '#2a1406'; cg.stroke();
      rr(cg, 1.5, 1.5, B.w - 3, B.h - 3, 7); cg.strokeStyle = 'rgba(201,162,78,0.7)'; cg.stroke();
    });
    blit(ctx, P, e, B.x, B.y);
    // the lines: one cached layer, redrawn only when a line comes in or the view scrolls
    const Lg = d.chatLog;
    const ver = c.lines.map((l) => `${l.ch}|${l.cont ? 1 : 0}|${l.t}`).join('\n');
    const tl = chrome(`chattext|${c.phone}`, Lg.w, Lg.h, 4, P.u, (cg) => {
      cg.font = c.f;
      const y0 = Lg.h - c.lines.length * c.lh;
      c.lines.forEach((l, i) => { cg.save(); cg.shadowColor = 'rgba(0,0,0,0.9)'; cg.shadowBlur = 2 * P.u; cg.shadowOffsetY = 1 * P.u; cg.fillStyle = CH_COLOR[l.ch] || '#f3ead6'; cg.textAlign = 'left'; cg.fillText(l.t, l.cont ? 8 : 0, y0 + (i + 1) * c.lh - c.lh * 0.27); cg.restore(); });
    }, ver);
    blit(ctx, P, tl, Lg.x, Lg.y);
    if (c.scroll > 0) { ctx.font = font(11); shadowText(ctx, `+${c.scroll}`, Lg.x + Lg.w, Lg.y + 10, { fill: '#c6bca8', align: 'right', scale: P.u }); }
    ctx.restore();
  }
  /** The chat toggle (chat_ui.js owns the region; lettered here): plain over the panel, a dark pill while chat is hidden. */
  function chatToggle(ctx, P, sc) {
    const tg = sc.chatToggleLabel;
    if (!tg) return;
    const k = sc.k, x = tg.x / k, y = tg.y / k, w = tg.w / k, h = tg.h / k;
    ctx.save(); ctx.font = font(12);
    const hidden = !sc.chat || sc.chat.hidden;
    if (hidden) {
      const tw2 = ctx.measureText(tg.label).width + 24;
      rr(ctx, x + w - tw2, y, tw2, h, h / 2); ctx.fillStyle = 'rgba(14,9,5,0.78)'; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(233,200,115,0.6)'; ctx.stroke();
      shadowText(ctx, tg.label, x + w - 12, y + h / 2 + 4, { fill: tg.n ? '#ffd86a' : '#f3dc9a', align: 'right', scale: P.u });
    } else shadowText(ctx, tg.label, x + w - 4, y + h / 2 + 4, { fill: PAL.creamGold, align: 'right', scale: P.u });
    ctx.restore();
  }

  // ---- new loot and the menu buttons (PC)
  function lootAndMenu(ctx, P, sc) {
    const d = sc.d;
    if (sc.loot && sc.loot.length) {
      const B = d.loot;
      ctx.save();
      rr(ctx, B.x, B.y, B.w, B.h, 8); ctx.fillStyle = 'rgba(20,10,5,0.6)'; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(201,162,78,0.6)'; ctx.stroke();
      ctx.font = font(11); ctx.fillStyle = PAL.creamGold; spacedL(ctx, 'NEW LOOT', B.x + 12, B.y + B.h / 2 + 4, 1.8);
      for (const o of sc.loot) {
        const r = o.r, col = PAL.rarity[o.info.rarity] || PAL.rarity.common;
        stamp(ctx, P, `lootglow|${col}|${r.w}`, r.x, r.y, r.w, r.h, 14, (c) => { c.shadowColor = col; c.shadowBlur = 10 * P.u; rr(c, 0, 0, r.w, r.h, 6); c.fillStyle = '#140c08'; c.fill(); });
        ctx.save(); rr(ctx, r.x, r.y, r.w, r.h, 6); ctx.clip();
        const gr = ctx.createRadialGradient(r.x + r.w / 2, r.y + r.h * 0.42, 0, r.x + r.w / 2, r.y + r.h / 2, r.w * 0.75); const cols = PAL.schoolBg.shadow;
        gr.addColorStop(0, o.info.rarity === 'epic' ? cols[1] : '#8a6a3a'); gr.addColorStop(1, '#140c08'); ctx.fillStyle = gr; ctx.fillRect(r.x, r.y, r.w, r.h);
        icon(ctx, P, o.info.icon || 'icon_book', r.x + 5, r.y + 5, r.w - 10);
        ctx.restore();
        ctx.save(); rr(ctx, r.x - 1, r.y - 1, r.w + 2, r.h + 2, 7); ctx.lineWidth = 2; ctx.strokeStyle = col; ctx.stroke(); ctx.restore();
      }
      ctx.restore();
    }
    const open = sc.st.open || new Set();
    for (const b of d.micro) microBtn(ctx, P, b, b.id, open.has && open.has(b.id));
  }
  function microBtn(ctx, P, b, name, on, pressed = false) {
    const R = b.w / 2, lit = on || pressed;
    stamp(ctx, P, `mb|${name}|${lit}|${!!on}|${b.w}`, b.x, b.y, b.w, b.h, 10, (c) => {
      shadowed(c, (cc) => { cc.beginPath(); cc.arc(R, R, R, 0, TAU); cc.fillStyle = '#2a0c06'; cc.fill(); }, { blur: 6, dy: 3, color: 'rgba(0,0,0,0.6)', scale: P.u });
      const gr = c.createRadialGradient(R * 0.8, R * 0.7, 0, R, R, R);
      gr.addColorStop(0, lit ? '#a04a1c' : '#6a2a16'); gr.addColorStop(1, '#2a0c06');
      c.beginPath(); c.arc(R, R, R, 0, TAU); c.fillStyle = gr; c.fill();
      c.lineWidth = 2; c.strokeStyle = on ? '#fff1b8' : PAL.gilt; c.beginPath(); c.arc(R, R, R - 1, 0, TAU); c.stroke();
      c.lineWidth = 1; c.strokeStyle = '#2a0c06'; c.beginPath(); c.arc(R, R, R - 2.5, 0, TAU); c.stroke();
      const ic = art.get('micro', b.w * 0.5 * P.u, b.w * 0.5 * P.u, name, on ? '#fff6d0' : '#f3d68a');
      if (ic) { c.save(); c.setTransform(1, 0, 0, 1, (10 + b.w * 0.25) * P.u, (10 + b.w * 0.25) * P.u); c.drawImage(ic, 0, 0); c.restore(); }
    });
  }
  const DRAW = { send() {} };   // the painter only asks rezButton for its words
  function pill(ctx, P, b, label, ok = true) {
    ctx.save();
    shadowed(ctx, (c) => { rr(c, b.x, b.y, b.w, b.h, b.h / 2); c.fillStyle = ok ? '#123a0c' : '#2c2c30'; c.fill(); }, { blur: 5, dy: 2, scale: P.u });
    rr(ctx, b.x, b.y, b.w, b.h, b.h / 2);
    const gr = ctx.createLinearGradient(0, b.y, 0, b.y + b.h); gr.addColorStop(0, ok ? '#4aa82c' : '#77757c'); gr.addColorStop(1, ok ? '#123a0c' : '#3a393f');
    ctx.fillStyle = gr; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = ok ? PAL.gilt : '#9a98a0'; ctx.stroke();
    ctx.font = font(b.h * 0.55, { serif: true }); shadowText(ctx, label, b.x + b.w / 2, b.y + b.h * 0.68, { fill: ok ? '#fff6d0' : '#c9c7cf', align: 'center', scale: P.u });
    ctx.restore();
  }
  function phoneButtons(ctx, P, sc) {
    const d = sc.d, pr = sc.pressed;
    for (const b of d.acts) microBtn(ctx, P, b, b.id, false, pr === b.id);
    if (sc.mountOn) microBtn(ctx, P, d.mount, 'mount', !!(sc.m.player && sc.m.player.mount), pr === 'mount');
  }

  // peydoor: the Dash thumb button (the horseshoe's look) and its cooldown sweep
  function dashButton(ctx, P, sc) {
    const b = sc.d.dash, ds = sc.dash || { frac: 0 };
    microBtn(ctx, P, b, 'dash', false, sc.pressed === 'dash');
    if (ds.frac > 0) {
      ctx.save(); ctx.beginPath(); ctx.arc(b.x + b.w / 2, b.y + b.h / 2, b.w / 2 - 2, 0, TAU); ctx.clip();
      sweep(ctx, b.x + b.w / 2, b.y + b.h / 2, b.w / 2, ds.frac, 0.62, true);
      ctx.restore();
    }
  }
  // wardencall2: the send-away button: the Leave plate's door on a round gilt button (microBtn), the summon's own icon in a
  // small medallion on its upper left, so it reads "send this one away". Dimmed in a fight, where the sim refuses it
  function awayButton(ctx, P, sc) {
    const { b, pets, busy } = sc.away;
    ctx.save();
    if (busy) ctx.globalAlpha *= 0.5;
    microBtn(ctx, P, b, 'leave', false, sc.pressed === 'send_away');
    const isz = b.w * 0.46, ix = b.x - isz * 0.18, iy = b.y - isz * 0.18;
    ctx.beginPath(); ctx.arc(ix + isz / 2, iy + isz / 2, isz / 2 + 1.5, 0, TAU); ctx.fillStyle = '#2a0c06'; ctx.fill();
    ctx.lineWidth = 1.2; ctx.strokeStyle = PAL.gilt; ctx.stroke();
    ctx.save(); ctx.beginPath(); ctx.arc(ix + isz / 2, iy + isz / 2, isz / 2, 0, TAU); ctx.clip();
    if (pets[0] && pets[0].icon) icon(ctx, P, pets[0].icon, ix, iy, isz);
    ctx.restore();
    ctx.restore();
  }
  // peydoor: the Leave dungeon plate (a door and the words), the channel filling it in a fight with Cancel on it
  function leavePlate(ctx, P, sc) {
    const b = sc.d.leave, lv = sc.leave, small = b.w < 80, r = Math.min(b.h / 2, 10);
    ctx.save();
    shadowed(ctx, (c) => { rr(c, b.x, b.y, b.w, b.h, r); c.fillStyle = '#2a0c06'; c.fill(); }, { blur: 6, dy: 3, color: 'rgba(0,0,0,0.6)', scale: P.u });
    rr(ctx, b.x, b.y, b.w, b.h, r);
    const gr = ctx.createLinearGradient(0, b.y, 0, b.y + b.h); gr.addColorStop(0, sc.pressed === 'leave' ? '#a04a1c' : '#6a2a16'); gr.addColorStop(1, '#2a0c06');
    ctx.fillStyle = gr; ctx.fill();
    if (lv.going) {   // the channel: a gold fill from the left
      ctx.save(); rr(ctx, b.x, b.y, b.w, b.h, r); ctx.clip();
      const fg = ctx.createLinearGradient(0, b.y, 0, b.y + b.h); fg.addColorStop(0, 'rgba(249,215,122,0.55)'); fg.addColorStop(1, 'rgba(160,110,30,0.55)');
      ctx.fillStyle = fg; ctx.fillRect(b.x, b.y, b.w * lv.frac, b.h); ctx.restore();
    }
    ctx.lineWidth = 1.5; ctx.strokeStyle = PAL.gilt; rr(ctx, b.x + 0.75, b.y + 0.75, b.w - 1.5, b.h - 1.5, r); ctx.stroke();
    const isz = small ? b.h * 0.46 : b.h * 0.62;
    const ix = small ? b.x + (b.w - isz) / 2 : b.x + 6, iy = small ? b.y + 3 : b.y + (b.h - isz) / 2;
    const ic = art.get('micro', isz * P.u, isz * P.u, 'leave', '#f3d68a');
    if (ic) { ctx.save(); ctx.translate(ix, iy); ctx.scale(1 / P.u, 1 / P.u); ctx.drawImage(ic, 0, 0); ctx.restore(); }
    const words = lv.going ? (small ? 'Cancel' : `Cancel  ${lv.left.toFixed(1)}s`) : small ? 'Leave' : lv.label;
    if (small) { ctx.font = font(9.5, { serif: true }); shadowText(ctx, words, b.x + b.w / 2, b.y + b.h - 6, { fill: '#fff1c8', align: 'center', scale: P.u }); }
    else {
      ctx.font = font(b.h * 0.42, { serif: true });
      const room = b.w - isz - 16;   // a narrow plate (the phone's) says "Cancel 3s", then "Cancel", before it would cut a word
      const say = [words, ...(lv.going ? [`Cancel ${Math.ceil(lv.left)}s`, 'Cancel'] : [])].find((t) => ctx.measureText(t).width <= room) || words;
      shadowText(ctx, fit(ctx, say, room), b.x + isz + 11, b.y + b.h / 2 + b.h * 0.15, { fill: '#fff1c8', scale: P.u });
    }
    ctx.restore();
  }

  // knock3 (BACKLOG 234): same push detection as the Classic HUD (src/ui/hud.js castBar). A push is a grown total with `left`
  // grown by no more than that (a new cast jumps `left` by its whole length); the seconds read red for the next 0.5 s of the cast.
  let castSeen = null;
  function castBar(ctx, P, sc) {
    const c = sc.cast, R = sc.d.cast;
    const prev = castSeen, left = c.left || 0;
    const same = !!prev && c.ability === prev.ability;
    const grew = same && c.total != null && prev.total != null ? c.total - prev.total : 0;
    const push = grew >= 0.04 && grew <= 1.05 && left - prev.left <= grew + 0.05;
    const flashTo = push ? left - 0.5 : same && left <= prev.left + 0.05 ? prev.flashTo : Infinity;
    castSeen = { ability: c.ability, total: c.total, left, flashTo };
    ctx.save();
    shadowed(ctx, (cc) => { rr(cc, R.x - 3, R.y - 3, R.w + 6, R.h + 6, (R.h + 6) / 2); cc.fillStyle = '#2a1406'; cc.fill(); }, { blur: 10, dy: 3, scale: P.u });
    bar(ctx, R.x, R.y, R.w, R.h, c.channel ? 1 - c.frac : c.frac, PAL.cast, { track: 'rgba(20,10,30,0.85)', edge: PAL.giltMid });
    ctx.lineWidth = 1.5; ctx.strokeStyle = PAL.gilt; rr(ctx, R.x - 2, R.y - 2, R.w + 4, R.h + 4, (R.h + 4) / 2); ctx.stroke();
    ctx.font = font(sc.phone ? 10 : 12.5);
    shadowText(ctx, fit(ctx, c.name || '', R.w - 60), R.x + 10, R.y + R.h / 2 + 4, { fill: '#fff', scale: P.u });
    shadowText(ctx, `${left.toFixed(1)}s`, R.x + R.w - 10, R.y + R.h / 2 + 4, { fill: !c.channel && left > flashTo ? PAL.chat.red : '#e9dcbc', align: 'right', scale: P.u });
    ctx.restore();
  }
  function xpBar(ctx, P, sc) {
    const p = sc.m.player, X = sc.d.xp;
    if (!p) return;
    const rnBar = p.renown && !p.renown.waiting ? p.renown : null;
    const rest = p.rest || null, banked = rest && p.xpToLevel && !rnBar ? rest.banked || 0 : 0;
    const frac = p.xpToLevel ? p.xp / p.xpToLevel : 1;
    ctx.save();
    if (sc.phone) {
      ctx.fillStyle = 'rgba(20,10,5,0.75)'; ctx.fillRect(X.x, X.y, X.w, X.h);
      if (banked > 0) { ctx.fillStyle = PAL.rest; ctx.fillRect(X.x, X.y, X.w * Math.min(1, (p.xp + banked) / p.xpToLevel), X.h); }
      const gr = ctx.createLinearGradient(0, X.y, 0, X.y + X.h); gr.addColorStop(0, PAL.xp[0]); gr.addColorStop(1, PAL.xp[2]);
      ctx.fillStyle = gr; ctx.fillRect(X.x, X.y, X.w * Math.min(1, frac), X.h);
      ctx.restore(); return;
    }
    stamp(ctx, P, `xpf|${X.w}`, X.x, X.y, X.w, X.h, 12, (c) => {
      shadowed(c, (cc) => { rr(cc, -2, -2, X.w + 4, X.h + 4, 6); cc.fillStyle = '#2a1406'; cc.fill(); }, { blur: 6, dy: 2, scale: P.u });
      rr(c, -1, -1, X.w + 2, X.h + 2, 5.5); c.fillStyle = PAL.giltMid; c.fill();
    });
    ctx.save(); rr(ctx, X.x, X.y, X.w, X.h, 4.5); ctx.clip();
    ctx.fillStyle = 'rgba(20,10,5,0.92)'; ctx.fillRect(X.x, X.y, X.w, X.h);
    if (banked > 0) { ctx.fillStyle = PAL.rest; ctx.fillRect(X.x, X.y, X.w * Math.min(1, (p.xp + banked) / p.xpToLevel), X.h); }
    const gr = ctx.createLinearGradient(0, X.y, 0, X.y + X.h); gr.addColorStop(0, rnBar ? '#ffe9a0' : PAL.xp[0]); gr.addColorStop(0.55, rnBar ? '#d9a82a' : PAL.xp[1]); gr.addColorStop(1, rnBar ? '#6a4a08' : PAL.xp[2]);
    ctx.fillStyle = gr; ctx.fillRect(X.x, X.y, X.w * Math.min(1, frac), X.h);
    ctx.fillStyle = 'rgba(233,200,115,0.45)'; for (let i2 = 1; i2 < 10; i2++) ctx.fillRect(X.x + (X.w * i2) / 10 - 0.5, X.y, 1, X.h);
    const gl = ctx.createLinearGradient(0, X.y, 0, X.y + X.h); gl.addColorStop(0, 'rgba(255,255,255,0.28)'); gl.addColorStop(0.5, 'rgba(255,255,255,0)'); ctx.fillStyle = gl; ctx.fillRect(X.x, X.y, X.w, X.h);
    ctx.restore();
    ctx.restore();
  }
  function joystick(ctx, P, sc) {
    const j = sc.joy, k = sc.k, x = j.x / k, y = j.y / k, R = 56;
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, R, 0, TAU);
    const gr = ctx.createRadialGradient(x, y, 0, x, y, R); gr.addColorStop(0, 'rgba(40,20,8,0.35)'); gr.addColorStop(1, 'rgba(40,20,8,0.55)');
    ctx.fillStyle = gr; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(233,200,115,0.8)'; ctx.stroke();
    const kx = x + j.dx * R * 0.7, ky = y + j.dy * R * 0.7;
    shadowed(ctx, (c) => { c.beginPath(); c.arc(kx, ky, 23, 0, TAU); const g2 = c.createRadialGradient(kx - 5, ky - 7, 0, kx, ky, 23); g2.addColorStop(0, '#fff1b8'); g2.addColorStop(0.55, '#d9b45a'); g2.addColorStop(1, '#8d6420'); c.fillStyle = g2; c.fill(); }, { blur: 6, dy: 3, scale: P.u });
    ctx.restore();
  }

  // ---------------------------------------------------------------- over the pixel layer: the phone menu, the tooltip
  function paintOver(ctx, rl) {
    const q = overQ; overQ = null;
    const t = tipQ; tipQ = null;
    if (!ctx || !rl) return;
    if (q && q.sc.phone && q.sc.menu) {
      const P = { ...q.P, u: q.sc.k * rl.base, ox: rl.ox, oy: rl.oy };
      ctx.save(); ctx.setTransform(P.u, 0, 0, P.u, rl.ox, rl.oy);
      const m = q.sc.menu;
      pieceAt(ctx, P, q.sc, rl, 'menu', (P) => {
        microBtn(ctx, P, q.sc.d.tray, 'tray', !!m.trayOpen);
        if (m.trayOpen) for (const b of q.sc.d.menu) microBtn(ctx, P, b, b.id, m.openMenu === b.id);
      });
      ctx.restore();
    }
    if (t) drawTip(ctx, rl, t);
  }
  /** Phone: the tray and its buttons (regions; painted over the pixel layer, so over open windows). */
  function menuRegions(L, st, regions) {
    const T = L.tome; if (!T || !T.phone) return;
    const k = T.k, X = (L.xf && L.xf.menu) || { s: 1, dx: 0, dy: 0 }, H = (r) => ({ x: r.x * k * X.s + X.dx, y: r.y * k * X.s + X.dy, w: r.w * k * X.s, h: r.h * k * X.s });
    regions.push({ rect: H(T.d.tray), kind: 'menu_tray', id: 'tray', label: 'menu_tray' });
    if (st.trayOpen) for (const b of T.d.menu) regions.push({ rect: H(b), kind: 'menu_button', id: b.id });
    if (scene) scene.menu = { trayOpen: !!st.trayOpen, openMenu: st.openMenu };
  }

  function tooltip(tip, x, y, L) { tipQ = { tip, x, y, k: L && L.tome ? L.tome.k : lastK, W: L ? L.W : 640, H: L ? L.H : 360, phone: !!(L && L.touch) }; }
  function drawTip(ctx, rl, q) {
    const { tip } = q, k = q.k * (q.phone ? 0.8 : 1), u = k * rl.base;   // a phone's card at 0.8 (its css px are big)
    const W = 300, pad = 15;
    const fT = font(18, { serif: true }), fK = font(13, { italic: true }), fB = font(14), fS = font(13);
    const rows = [];
    const add = (text, f, col, gap = 0, lh = 19) => { for (const ln of wrapW(text, f, W - 2 * pad)) { rows.push({ t: ln, f, col, gap, lh }); gap = 0; } };
    const titleW = tw(tip.title || '', fT) + (tip.right ? tw(tip.right, fS) + 14 : 0);
    const w = Math.max(tip.body || (tip.lines || []).length ? 290 : 230, Math.min(W + 30, titleW + 2 * pad));
    const inner = w - 2 * pad;
    const addW = (text, f, col, gap = 0, lh = 19) => { for (const ln of wrapW(text, f, inner)) { rows.push({ t: ln, f, col, gap, lh }); gap = 0; } };
    void add;
    // the sub line's parts ("Gives 15 Resolve  Instant  6 sec cooldown") go two to a row, left and right, like the prototype
    if (tip.sub) {
      const parts = String(tip.sub).split(/\s{2,}/).filter(Boolean);
      if (parts.length > 1 && parts.every((p2) => tw(p2, fK) < inner / 2 - 6)) {
        for (let i = 0; i < parts.length; i += 2) rows.push({ t: parts[i], r: parts[i + 1] || '', f: fK, col: PAL.inkGold, gap: i ? 0 : 2, lh: 17 });
      } else addW(tip.sub, fK, PAL.inkGold, 2, 17);
    }
    for (const ln of tip.lines || []) addW(ln, fS, '#5a3a18', 3, 17);
    if (tip.body) addW(tip.body, fB, PAL.ink, 7, 19);
    for (const s of tip.setLines || []) addW(s.text, fS, colInk(s.color, '#1d6a1d'), 4, 17);
    if (tip.foot) addW(tip.foot, fS, colInk(tip.footColor, '#1d6a1d'), 7, 17);
    for (const s of tip.delta || []) addW(s.text, fS, colInk(s.color, '#1d6a1d'), 4, 17);
    const h = pad + 22 + rows.reduce((s, r) => s + r.gap + r.lh, 0) + pad - 4;
    // place near the pointer (design px), kept on the layer
    const DW = q.W / k, DH = q.H / k;
    let x = q.x / k + 16, y = q.y / k - 10;
    if (x + w > DW - 4) x = q.x / k - 16 - w;
    if (x < 4) x = 4;
    if (y + h > DH - 4) y = q.y / k - h - 18;   // no room under the pointer (the bar): above it
    if (y < 4) y = 4;
    ctx.save();
    ctx.setTransform(u, 0, 0, u, rl.ox, rl.oy);
    shadowed(ctx, (c) => { rr(c, x, y, w, h, 4); c.fillStyle = '#e0cca0'; c.fill(); }, { blur: 26, dy: 10, color: 'rgba(0,0,0,0.65)', scale: u });
    parchment(ctx, x, y, w, h, 4, { top: '#f6ebcf', mid: '#ead9b2', bottom: '#e0cca0', burn: 24 });
    giltEdge(ctx, x, y, w, h, 4);
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    ctx.font = fT; ctx.fillStyle = colInk(tip.titleColor, PAL.inkTitle);
    ctx.fillText(fit(ctx, tip.title || '', inner - (tip.right ? tw(tip.right, fS) + 14 : 0)), x + pad, y + pad + 15);
    if (tip.right) { ctx.font = fS; ctx.fillStyle = '#5a3a18'; ctx.textAlign = 'right'; ctx.fillText(tip.right, x + w - pad, y + pad + 14); ctx.textAlign = 'left'; }
    let yy = y + pad + 22;
    for (const r of rows) {
      yy += r.gap; ctx.font = r.f; ctx.fillStyle = r.col; ctx.fillText(r.t, x + pad, yy + r.lh - 5);
      if (r.r) { ctx.textAlign = 'right'; ctx.fillText(r.r, x + w - pad, yy + r.lh - 5); ctx.textAlign = 'left'; }
      yy += r.lh;
    }
    ctx.restore();
  }
  function colInk(c, dflt) {
    if (!c) return dflt;
    if (TITLE_INK[c]) return TITLE_INK[c];
    for (const [k2, v] of Object.entries(PAL.rarity)) if (v.toLowerCase() === String(c).toLowerCase()) return PAL.rarityInk[k2];
    if (/^#/.test(c)) return darken(c);
    return dflt;
  }
  function darken(hex) {
    const h = hex.replace('#', ''); if (h.length !== 6) return hex;
    const v = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    const l = (0.3 * v[0] + 0.59 * v[1] + 0.11 * v[2]) / 255;
    if (l < 0.45) return hex;
    const k2 = 0.45 / l; return `rgb(${v.map((x) => Math.round(x * k2)).join(',')})`;
  }

  return {
    frame, paintUnder, paintOver, tooltip, menuRegions,
    /** chat_ui.js hands its toggle's label here (the region stays chat_ui's). */
    chatToggle(r, label, n) { if (scene) scene.chatToggleLabel = { ...r, label, n }; },
    get pending() { return !!scene; },
    profile(on) { prof = on ? prof || {} : null; return prof; },
    skip(names) { skipSet = names && names.length ? new Set(names) : null; },
    /** Frame cost of the under pass (ms): drivers and the perf check. */
    get cost() { return { lastMs: cost.last, avgMs: cost.n ? cost.sum / cost.n : 0, maxMs: cost.max, frames: cost.n, caches: caches.size }; },
  };
}
