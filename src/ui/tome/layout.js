// Grand tome HUD geometry (hudgrand, 2026-12-18). Pure: no canvas, so Node tests check it.
//
// The approved prototype (D:\LQOnline\hudproto\index.html option 1) is laid out in css px. Here every box is placed in
// "design px" (prototype px), then turned into HUD px for the hit regions and for every module that reads the layout
// (the classic fields: player, target, party(i), bar, cast, xp, chat, minimap, zoneLabel, tracker, cluster, menuBar...).
//
//   k = HUD px per design px = s / cssPerHud, where s is the prototype's scale: on a PC it follows the window
//   (clamp(0.7, 1.25, min(cssW / 1920, cssH / 1040))), on a phone it is 1 (the phone layout is drawn at css size).
//
// The painter (paint.js) draws the same design boxes at device resolution: device px per design px = k * base.
// tomeLayout returns the classic shape plus `tome`: { k, s, DW, DH, phone, portrait, d } where d holds the design boxes.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const TOME_MENU = ['character', 'talents', 'bags', 'quests', 'map', 'menu'];
export const TOME_PHONE_MENU = ['character', 'bags', 'quests', 'talents', 'map', 'help', 'menu'];

/** The prototype's PC scale for a window of cssW x cssH. */
export function pcScale(cssW, cssH) { return clamp(Math.min(cssW / 1920, cssH / 1040), 0.7, 1.25); }

/** Bar slot boxes on the open book (design px), from the book's corner. */
function bookSlots(bx, by) {
  const out = [], pageW = 394, sz = 72, gap = (pageW - 4 * sz) / 5;
  for (let i = 0; i < 8; i++) {
    const page = i < 4 ? bx + 6 : bx + 400, j = i % 4;
    out.push({ x: page + gap + j * (sz + gap), y: by + 27, w: sz, h: sz });
  }
  return out;
}

export function tomeLayout({ touch = false, W = 640, H = 360, cssPerHud = 1, minHit = 15, chatLines = 9, scale = 1 } = {}) {
  const cph = Math.max(0.1, cssPerHud || 1);
  const cssW = W * cph, cssH = H * cph;
  const s = (touch ? 1 : pcScale(cssW, cssH)) * scale;   // scale: Whole HUD size (hud_move.js), laid out again so the pieces make room
  const k = s / cph;
  const DW = W / k, DH = H / k;
  const d = touch ? phoneBoxes(DW, DH, scale > 1) : pcBoxes(DW, DH, chatLines);
  const R = (r) => (r ? { x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k } : null);
  const bar = d.slots.map((r, i) => ({ slot: i + 1, ...R(r) }));
  const party = (i) => R(d.party(i));
  const L = {
    touch, W, H, minHit: touch ? Math.max(minHit, 24) : minHit, style: 'tome',
    player: R(d.player), party, target: R(d.target),
    buffs: { x: d.buffs.x * k, y: d.buffs.y * k },
    targetCast: R(d.tcast), threat: { x: d.threat.x * k, y: d.threat.y * k },
    zoneLabel: R(d.ribbon), minimap: R(d.mmBox),
    tracker: { x: d.quest.x * k, y: d.quest.y * k, w: d.quest.w * k, maxLines: d.questLines, header: R({ x: d.quest.x, y: d.quest.y, w: d.quest.w, h: 30 }) },
    bar: touch ? [] : bar,
    cast: { x: d.cast.x * k, y: d.cast.y * k, w: d.cast.w * k },
    xp: { y: d.xp.y * k },
    chat: { x: d.chat.x * k, w: d.chat.w * k, lines: d.chatLines, bottom: d.chatLog ? (d.chatLog.y + d.chatLog.h) * k : (d.chat.y + d.chat.h) * k, passive: !!touch },
    menuBar: null, cluster: null, mapBtns: undefined, mountBtn: undefined, menuTray: undefined,
    groupStack: false,
    promptY: d.promptY * k,   // hudgrand: where a centred prompt's bottom may sit (rift_ui.js)
  };
  if (touch) {
    L.cluster = d.cluster.map((b) => ({ id: b.id, slot: b.slot || null, ...R(b) }));
    L.menuTray = { id: 'tray', ...R(d.tray) };
    L.menuBar = d.menu.map((b) => ({ id: b.id, ...R(b) }));
    L.mapBtns = d.mapBtns.map((b) => ({ id: b.id, ...R(b) }));
    L.mountBtn = { id: 'mount', ...R(d.mount) };
    L.dashBtn = { id: 'dash', ...R(d.dash) };     // peydoor
    L.chatBtn = R(d.chatBtn);
  } else {
    L.menuBar = null;
    L.micro = d.micro.map((b) => ({ id: b.id, ...R(b) }));
  }
  L.leaveBtn = { id: 'leave', ...R(d.leave) };   // peydoor: the Leave dungeon plate
  L.tome = { k, s, DW, DH, phone: !!touch, portrait: !!d.portrait, d };
  return L;
}

/** The PC boxes (design px). */
function pcBoxes(DW, DH, chatLines) {
  const d = { portrait: false };
  // ---- top left: the player frame (portrait 112, the vellum body behind it), buffs, party
  d.player = { x: 22, y: 18, w: 430, h: 112 };
  d.portrait = false;
  d.por = { x: 22, y: 18, w: 112, h: 112 };
  d.pbody = { x: 22 + 94, y: 18 + 14, w: 336, h: 84 };
  d.buffs = { x: 22 + 112, y: 18 + 122, size: 34, gap: 8, max: 10 };
  d.party = (i) => ({ x: 22, y: 18 + 186 + i * 66, w: 290, h: 56 });
  d.partyPor = 56;
  // ---- top centre: the target banner (a scroll rod at its left, the foe's medallion at its right)
  const tx = (DW - 600) / 2, ty = 16;
  d.target = { x: tx - 16, y: ty, w: 616, h: 104 };
  d.tbody = { x: tx, y: ty + 11, w: 516, h: 82 };
  d.tmed = { x: tx + 496, y: ty, w: 104, h: 104 };
  d.tdeb = { cx: tx + 213, y: ty + 112, size: 38, gap: 12, max: 6 };
  d.tcast = { x: tx + 60, y: ty + 172, w: 480, h: 16 };
  d.threat = { x: tx + 608, y: ty + 40 };
  // ---- top right: the round minimap, its ribbon, the quest page
  const mmx = DW - 22 - 236, my = 18;
  d.mm = { x: mmx, y: my, w: 236, h: 236, cx: mmx + 118, cy: my + 118, r: 96 };
  d.mmBox = { x: mmx + 22, y: my + 22, w: 192, h: 192 };
  d.ribbon = { x: DW - 22 - 250, y: my + 212, w: 250, h: 36 };
  d.zsub = { x: DW - 22 - 125, y: my + 252 };
  d.quest = { x: DW - 22 - 360, y: my + 284, w: 360 };
  // ---- bottom centre: two orbs flank the open book; the XP bar under it
  const aw = 196 * 2 - 44 + 800, ax = (DW - aw) / 2;
  d.act = { x: ax, y: DH - 14 - 196, w: aw, h: 210 };
  d.orbL = { x: ax, y: DH - 14 - 196, w: 196, h: 196 };
  d.orbR = { x: ax + aw - 196, y: DH - 14 - 196, w: 196, h: 196 };
  const bx = ax + 174, by = DH - 35 - 128;
  d.book = { x: bx, y: by, w: 800, h: 128 };
  d.slots = bookSlots(bx, by);
  d.xp = { x: bx + 50, y: DH - 31, w: 700, h: 9 };
  d.cast = { x: DW / 2 - 180, y: by - 46, w: 360, h: 18 };
  // ---- bottom left: chat (lifted over the bar when they would meet); bottom right: new loot and the menu buttons
  const lineH = 13.5 * 1.32;
  d.chatLines = chatLines;
  const logH = Math.round(chatLines * lineH);
  const chatH = 24 + 8 + logH + 6 + 24 + 8;
  const lift = 18 + 460 > ax - 6 ? 210 + 10 : 18;
  d.chat = { x: 18, y: DH - lift - chatH, w: 460, h: chatH };
  d.chatTabs = { x: 18 + 10, y: d.chat.y, h: 24 };
  d.chatBody = { x: 18, y: d.chat.y + 24, w: 460, h: chatH - 24 };
  d.chatLog = { x: 28, y: d.chat.y + 24 + 8, w: 440, h: logH };
  d.chatInput = { x: 28, y: d.chatLog.y + logH + 6, w: 440, h: 24 };
  d.chatToggle = { x: 18 + 460 - 112, y: d.chat.y, w: 108, h: 22 };
  const mw = TOME_MENU.length * 38 + (TOME_MENU.length - 1) * 6;
  const brW = Math.max(mw, 214);
  const liftR = DW - 18 - brW < ax + aw + 6 ? 210 + 10 : 18;
  d.micro = TOME_MENU.map((id, i) => ({ id, x: DW - 18 - mw + i * 44, y: DH - liftR - 38, w: 38, h: 38 }));
  d.loot = { x: DW - 18 - 214, y: DH - liftR - 38 - 10 - 62, w: 214, h: 62 };
  d.lootItems = [0, 1].map((i) => ({ x: d.loot.x + 214 - 10 - 46 - (1 - i) * 56, y: d.loot.y + 8, w: 46, h: 46 }));
  d.questLines = Math.max(4, Math.floor((Math.min(d.loot.y, d.act.y) - 12 - d.quest.y - 60) / 19));
  // peydoor: the Leave dungeon plate, left of the place's ribbon, clear of the book and glyph buttons over it (shown only
  // in a dungeon or cave)
  d.leave = { x: d.ribbon.x - 24 - 180, y: d.ribbon.y + 4, w: 180, h: 32 };
  d.promptY = d.cast.y - 12;
  d.corner = 190;
  return d;
}

/** The phone boxes (design px = css px): portrait and landscape. */
function phoneBoxes(DW, DH, grown = false) {
  const port = DH > DW;
  const d = { portrait: port };
  d.player = { x: 10, y: 8, w: 236, h: 58 };
  d.por = { x: 10, y: 8, w: 58, h: 58 };
  d.pbody = { x: 10 + 46, y: 8 + 5, w: 190, h: 48 };
  d.buffs = { x: 10, y: 71, size: 24, gap: 5, max: 8 };
  d.party = (i) => ({ x: 10, y: 117 + i * 39, w: 156, h: 34 });
  d.partyPor = 34;
  // minimap top right, its ribbon under it
  const mmx = DW - 10 - 110;
  d.mm = { x: mmx, y: 8, w: 110, h: 110, cx: mmx + 55, cy: 8 + 55, r: 44 };
  d.mmBox = { x: mmx + 11, y: 19, w: 88, h: 88 };
  d.ribbon = { x: DW - 10 - 118 - 5, y: 8 + 110 - 13, w: 128, h: 22 };
  d.zsub = null;
  // the target banner: centred at the top on a landscape phone, under the party frames upright
  // (on its side it sits between your frame and the map buttons; a narrow phone narrows both frames to fit)
  if (!port && DW < 760) { d.player.w = 206; d.pbody.w = 206 - 46; }
  if (port && grown) { d.player.w = Math.max(150, Math.min(236, DW - 10 - 128 - 6 - 10)); d.pbody.w = d.player.w - 46; }   // Whole HUD over 100%: your frame narrows beside the map
  const gapL = d.player.x + d.player.w + 8 + 10, gapR = mmx - 6 - 2 * 44 - 4 - 8;
  const tw = port ? Math.min(366, DW - 24) : Math.max(200, Math.min(300, gapR - gapL));
  const tx = port ? (DW - tw) / 2 + 7 : Math.max(gapL, Math.min((DW - tw) / 2 + 7, gapR - tw)), ty = port ? 117 + 3 * 39 + 4 : 8;   // upright: under three party frames
  d.target = { x: tx - 10, y: ty, w: tw + 10, h: 62 };
  d.tbody = { x: tx, y: ty + 6, w: tw - 62 + 14, h: 50 };
  d.tmed = { x: tx + tw - 62, y: ty, w: 62, h: 62 };
  d.tdeb = { cx: tx + (tw - 62 + 14) / 2 - 18, y: ty + 62 + 5, size: 26, gap: 8, max: 5 };
  d.tcast = { x: tx + 30, y: ty + 62 + 36, w: tw - 60, h: 11 };
  d.threat = { x: tx, y: ty + 62 + 50 };
  // the skill panel (2 rows of 4) bottom right, the ink orbs beside it (landscape) or over it (upright)
  const sz = port ? 52 : 56, gap = port ? 8 : 9, pad = port ? 9 : 10;
  const sw = 4 * sz + 3 * gap + 2 * pad, sh = 2 * sz + gap + 2 * pad;
  const sx = DW - (port ? 8 : 10) - sw, sy = DH - (port ? 14 : 12) - sh;
  d.skills = { x: sx, y: sy, w: sw, h: sh };
  d.slots = Array.from({ length: 8 }, (_, i) => ({ x: sx + pad + (i % 4) * (sz + gap), y: sy + pad + Math.floor(i / 4) * (sz + gap), w: sz, h: sz }));
  const ob = 82;
  if (port) { d.orbL = { x: sx + sw - 2 * ob - 4, y: sy - 6 - ob, w: ob, h: ob }; d.orbR = { x: sx + sw - ob, y: sy - 6 - ob, w: ob, h: ob }; }
  else { d.orbL = { x: sx - 8 - ob, y: sy + sh - 2 * ob - 2, w: ob, h: ob }; d.orbR = { x: sx - 8 - ob, y: sy + sh - ob, w: ob, h: ob }; }
  // Attack, Talk, Next target and the horseshoe: round gilt buttons, 46 css (touch size at least 44)
  const B = 46, bg = 4;
  let acts;
  if (port) {
    const ay = d.orbL.y - 6 - B;
    acts = [['attack', sx + sw - 3 * B - 2 * bg], ['interact', sx + sw - 2 * B - bg], ['next_target', sx + sw - B]].map(([id, x]) => ({ id, x, y: ay, w: B, h: B }));
    d.mount = { x: d.orbL.x - bg - B, y: d.orbL.y + (ob - B) / 2, w: B, h: B };
  } else {
    const cx = d.orbL.x - 8 - B;
    acts = [['next_target', DH - 12 - B], ['interact', DH - 12 - 2 * B - bg], ['attack', DH - 12 - 3 * B - 2 * bg]].map(([id, y]) => ({ id, x: cx, y, w: B, h: B }));
    d.mount = { x: cx, y: DH - 12 - 4 * B - 3 * bg, w: B, h: B };
  }
  d.acts = acts;
  // peydoor: Dash, a round thumb button beside the horseshoe (on the side away from the orbs), with its cooldown sweep
  d.dash = { x: d.mount.x - bg - B, y: d.mount.y, w: B, h: B };
  d.cluster = [...d.slots.map((r, i) => ({ id: `slot${i + 1}`, slot: i + 1, ...r })), ...acts.map((a) => ({ ...a, slot: null }))];
  // quest page: upright under the target banner, left column; landscape under the minimap ribbon
  d.quest = port ? { x: 10, y: d.tcast.y + d.tcast.h + 8, w: Math.min(236, acts[0].x - 18) } : { x: DW - 10 - 250, y: 133, w: 250 };
  const questBottom = port ? Math.min(DH * 0.62, d.orbL.y - 60) : sy - 8;
  d.questLines = Math.max(2, Math.floor((questBottom - d.quest.y - 20) / 15));
  // the chat button and the menu tray bottom left; the menu opens as rows of 4 above the tray
  const M = 44;
  d.chatBtn = port ? { x: 10, y: DH - 14 - 112 - 48 - 4, w: M, h: M } : { x: 10 + M + 8, y: DH - 14 - M, w: M, h: M };
  d.tray = port ? { x: 10, y: d.chatBtn.y - M - 8, w: M, h: M } : { x: 10, y: DH - 14 - M, w: M, h: M };
  const cols = 4;
  d.menu = TOME_PHONE_MENU.map((id, i) => ({ id, x: d.tray.x + (i % cols) * (M + 4), y: d.tray.y - (Math.floor(i / cols) + 1) * (M + 4), w: M, h: M }));
  // the profession book, the glyph stone and tracking (shown only once used): under the ribbon upright, left of the minimap on its side
  const sb = 44;
  const side = [[mmx - 6 - sb, 8], [mmx - 6 - sb, 8 + sb + 4], [mmx - 6 - 2 * sb - 4, 8]];
  d.mapBtns = ['prof_book', 'glyph_book', 'prof_track'].map((id, i) => (port
    ? { id, x: DW - 10 - (i + 1) * sb - i * 4, y: d.ribbon.y + d.ribbon.h + 4, w: sb, h: sb }
    : { id, x: side[i][0], y: side[i][1], w: sb, h: sb }));
  // peydoor: the Leave dungeon plate (only in a dungeon or cave). Upright: under the map buttons' row, right edge with
  // the ribbon; on its side: the free square left of the glyph stone (a door and the word, 44 css square)
  d.leave = port ? { x: DW - 10 - 128, y: d.ribbon.y + d.ribbon.h + 4 + sb + 4, w: 128, h: sb } : { x: mmx - 6 - 2 * sb - 4, y: 8 + sb + 4, w: sb, h: sb };
  // chat (shown from its button): a panel over the joystick corner
  d.chatLines = port ? 5 : 4;
  const logH = Math.round(d.chatLines * 15);
  const cw = port ? Math.min(260, d.acts[0].x - 18) : Math.min(300, Math.min(d.acts[0].x, d.dash.x) - 18);
  const cy = port ? d.tray.y - 8 - (24 + 8 + logH + 8) : DH - 14 - M - 8 - (24 + 8 + logH + 8);
  d.chat = { x: 10, y: cy, w: cw, h: 24 + 8 + logH + 8 };
  d.chatTabs = { x: 20, y: cy, h: 24 };
  d.chatBody = { x: 10, y: cy + 24, w: cw, h: 8 + logH + 8 };
  d.chatLog = { x: 20, y: cy + 24 + 8, w: cw - 20, h: logH };
  d.chatInput = null;
  d.chatToggle = null;
  // your cast bar: over the button row upright, over the bottom middle on its side
  // upright: over the button row (the chat is left of it); on its side: under the target banner, clear of the orbs
  d.cast = port ? { x: d.acts[0].x, y: d.acts[0].y - 24, w: d.acts[2].x + B - d.acts[0].x, h: 14 } : { x: (DW - 220) / 2, y: d.tcast.y + 40, w: 220, h: 14 };
  d.xp = { x: 0, y: DH - 4, w: DW, h: 4 };
  // a centred prompt (the Rift Stone button and the like) ends here: clear of the orbs, the buttons and the skills
  d.promptY = Math.min(port ? d.acts[0].y : d.mount.y, d.cast.y) - 8;
  d.micro = [];
  d.corner = 90;
  d.away = awayBox(d, DW, DH, port);
  return d;
}

/**
 * wardencall2: the send-away button's spot on a phone (shown only while a summon that stays is out; src/ui/send_away.js).
 * The first of these that is on screen and clear of every other box (the open chat and the menu rows too): left of Dash,
 * left of Attack, over the orbs, then (upright) left of the map buttons' row. 46 css, as the round buttons.
 */
function awayBox(d, DW, DH, port) {
  const B = 46, g = 4, row = d.mapBtns[d.mapBtns.length - 1];
  const tgt = { ...d.target, h: d.threat.y + 14 - d.target.y };
  const busy = [d.player, tgt, d.mm, d.ribbon, d.orbL, d.orbR, d.cast, d.skills, d.tray, d.chatBtn, d.mount, d.dash, d.leave, d.chat,
    { ...d.quest, h: d.questLines * 15 + 24 }, ...d.acts, ...d.mapBtns, ...d.menu, d.party(0), d.party(1), d.party(2)];
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const spots = [{ x: d.dash.x - g - B, y: d.dash.y }, { x: d.acts[0].x - g - B, y: d.acts[0].y }, { x: d.orbL.x, y: d.orbL.y - g - B }];
  if (port) spots.push({ x: row.x - g - B, y: row.y });
  for (const s of spots) {
    const r = { ...s, w: B, h: B };
    if (r.x >= 4 && r.y >= 4 && r.x + B <= DW - 4 && r.y + B <= DH - 4 && !busy.some((b) => hit(r, b))) return r;
  }
  return { x: d.dash.x - g - B, y: d.dash.y, w: B, h: B };   // none clear (no phone measured): beside Dash, as the first choice
}
