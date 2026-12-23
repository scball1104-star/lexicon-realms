// The Long Descent, the cards (BACKLOG 219, slice 1; D:/LQOnline/descent/BRIEF.md). Drawn with the g.* calls so the skin
// and Text size apply. Reads the HUD block's `descent` part (src/sim/descent.js hudOf) and the run flow's state
// (src/descent/flow.js, through hooks main.js passes with ui.setDescent). Hidden unless the flag is on (?descent=1).
//
//   const DU = createDescentUI({ g, send, toast })
//   DU.setHooks(h)                    h = { on(), door, state(), go(), carryOn(), stop(), walkOut(), card(), clearCard(), active() }
//   DU.draw(ctx, L, regions, hud, me, busy)   the door button and card; in a run the floor chip, the nearest chest's card,
//                                     the landing card; the end card. Returns true when a card wants the phone screen.
//   DU.onEvent(ev, me)                short toasts (a new floor, a find, the stair shut)
//   nearDoor(door, me, tiles)         pure (node tests)
//
// Phones: a chest is chosen by walking up to it. Only the nearest chest shows its card, in large text, with one button.
// SCOTT: EVERY WORD IN DESCENT_WORDS IS A DRAFT (descent lane, 2026-12-23).
import { RARITY_COLOR, RARITY_NAME } from './gamedata.js';

export const DESCENT_WORDS = {
  button: 'The Long Descent', title: 'The Long Descent',
  intro: 'One long cave, with new floors every time you go in. You start with nothing and see how deep you get.',
  start: (cls) => `You go down as a level 1 ${cls} with your starting gear and two skills.`,
  safe: 'Your hero waits here, safe and unchanged, until you come back up.',
  stopped: (n) => `Your descent waits at the floor ${n} landing.`,
  best: (n) => `Your best: floor ${n}.`,
  go: 'Go down', carryOn: 'Carry on', newRun: 'New run', close: 'Close',
  solo: 'For one hero for now. Friends come next.',
  combat: 'Not while you are fighting.',
  chip: (f) => `The Long Descent, floor ${f}`,
  walkOut: 'Walk out', walkSure: 'End the run?',
  chestHead: 'Three chests. Take one; the other two shut.',
  take: 'Take this one', taken: 'You took this one.',
  slot: (s) => SLOT_WORDS[s] || 'Gear',
  ilvl: (n) => `item level ${n}`,
  landing: 'The Landing',
  landingLine: 'You are safe here. Stop for now and carry on later, or walk out and end the run.',
  notYet: 'The way down from here opens in a later update.',
  stop: 'Stop for now',
  endTitle: (reason) => (reason === 'fell' ? 'You fell' : 'You walked out'),
  deepest: (n) => `Deepest floor: ${n}`,
  bestLine: (n, isNew) => (isNew ? `Your best: floor ${n}. A new best!` : `Your best: floor ${n}`),
  cls: (c) => `Class: ${c}`,
  back: 'Back to the door',
  floor: (f, lvl) => `Floor ${f}. You are level ${lvl}.`,
  found: (name) => `You took ${name}.`,
  shut: 'The way down is shut for now.',
  bossDown: 'The way down is open.',
  landed: 'The landing. Safe for now.',
};
const W = DESCENT_WORDS;
const SLOT_WORDS = { main: 'Main hand', off: 'Off hand', two: 'Two hands', head: 'Head', chest: 'Chest armor', legs: 'Legs', feet: 'Feet', hands: 'Hands',
  shoulders: 'Shoulders', waist: 'Waist', wrist: 'Wrists', back: 'Back', neck: 'Neck', finger: 'Ring', trinket: 'Trinket' };
const CLS = { warden: 'Warden', mender: 'Mender', scribe: 'Scribe', wayfinder: 'Wayfinder', inkblade: 'Inkblade' };

/** Is the hero (a snapshot entity, pixels) within `tiles` of the door spot (tiles)? */
export function nearDoor(door, me, tiles = 2) {
  if (!door || !me || me.zone !== door.zone) return false;
  const tx = Math.floor(me.x / 16), ty = Math.floor((me.y - 1) / 16);
  return Math.max(Math.abs(tx - door.x), Math.abs(ty - door.y)) <= tiles;
}

export function createDescentUI({ g, send, toast }) {
  const S = { open: false, sure: false, sureAt: 0 };
  let H = null;
  const bh = (L) => Math.max(g.ls(15), L.touch ? L.minHit || 0 : 0);
  const btn = (ctx, regions, x, y, w, h, label, scheme, on) => {
    g.window(ctx, x, y, w, h, 'thin', scheme, 0.95);
    g.text(ctx, g.clip(label, w - 6), x + w / 2, y + Math.round((h - g.lh) / 2) + 1, on ? 'cream' : 'dim', { align: 'center' });
    if (on) regions.push({ rect: { x, y, w, h }, kind: 'button', label: `descent:${label}`, on });
  };
  const lhOf = (large) => (large ? Math.max(16, g.lh) : g.lh);   // the large font's line is 16 HUD px (gfx.js)
  const lines = (ctx, list, x, y, color, inner, opts) => { const lh = lhOf(!!(opts && opts.large)); let cy = y; for (const s of list) for (const l of g.wrap(s, inner, !!(opts && opts.large))) { g.text(ctx, l, x, cy, color, opts); cy += lh; } return cy; };
  const countLines = (list, inner, large) => list.reduce((n, s) => n + g.wrap(s, inner, large).length, 0);

  function card(ctx, L, regions, { title, body, foot = [], buttons, scheme = 'ember', large = false }) {
    const touch = !!L.touch, h = bh(L);
    const Wd = touch ? Math.min(L.W - 16, 400) : g.big ? 340 : 290;
    const inner = Wd - 16;
    const H0 = 6 + lhOf(true) + 6 + countLines(body, inner, large) * lhOf(large) + (foot.length ? 6 + countLines(foot, inner) * g.lh : 0) + 10 + h + 8;
    const x = Math.round((L.W - Wd) / 2);
    const y = touch ? Math.max(2, Math.round((L.H - H0) / 2)) : Math.max(30, Math.round((L.H - H0) / 2) - 10);
    regions.push({ rect: { x, y, w: Wd, h: H0 }, kind: 'window', id: 'descent' });
    g.window(ctx, x, y, Wd, H0, 'std', scheme, 0.96);
    let cy = y + 6;
    g.text(ctx, title, x + 8, cy, 'gold', { large: true }); cy += lhOf(true) + 6;
    cy = lines(ctx, body, x + 8, cy, 'cream', inner, large ? { large: true } : undefined);
    if (foot.length) { cy += 6; cy = lines(ctx, foot, x + 8, cy, 'gray', inner); }
    cy += 10;
    const n = buttons.length, gap = 6, bw = Math.floor((Wd - 16 - gap * (n - 1)) / n);
    buttons.forEach((b, i) => btn(ctx, regions, x + 8 + i * (bw + gap), cy, bw, h, b.label, b.scheme || 'slate', b.on));
  }

  function doorButton(ctx, L, regions) {
    const h = bh(L), w = Math.max(130, g.textW(W.button) + 24);
    const x = Math.round((L.W - w) / 2), y = Math.round(L.H * (L.touch ? 0.24 : 0.6));   // desktop: under the hero, above the tips box; phone: above the hero, clear of the thumb buttons
    btn(ctx, regions, x, y, w, h, W.button, 'ember', () => { S.open = true; });
  }
  function doorCard(ctx, L, regions, me) {
    const st = (H.state && H.state()) || {};
    const cls = CLS[me.cls] || me.cls;
    const body = [W.intro, W.start(cls), W.safe];
    const foot = [];
    if (st.stopped) body.push(W.stopped(st.stopped.landing));
    if (st.best && st.best.floor) foot.push(W.best(st.best.floor));
    foot.push(W.solo);
    const ok = !me.inCombat && !me.dead;
    if (!ok) foot.push(W.combat);
    const close = { label: W.close, on: () => { S.open = false; } };
    const buttons = st.stopped
      ? [{ label: W.carryOn, scheme: 'ember', on: ok ? () => { S.open = false; H.carryOn(); } : null }, { label: W.newRun, on: ok ? () => { S.open = false; H.go(); } : null }, close]
      : [{ label: W.go, scheme: 'ember', on: ok ? () => { S.open = false; H.go(); } : null }, close];
    card(ctx, L, regions, { title: W.title, body, foot, buttons });
    return true;
  }

  function chip(ctx, L, regions, ds, me, nowS) {
    const t = W.chip(ds.floor);
    const pf = L.player || { x: 4, y: 4, w: 150, h: 34 };
    const x = L.touch ? pf.x : pf.x + pf.w + 6, y = L.touch ? pf.y + pf.h + 2 + 2 * (g.lh + 3) : pf.y + 2 + 2 * (g.lh + 3);
    g.scrim(ctx, x, y, g.textW(t, false) + 8, g.lh + 2, 150);
    g.text(ctx, t, x + 4, y + 1, 'gold', { small: true });
    if (ds.landing || me.dead) return;
    // Walk out: a second press within 4 s ends the run (no window in a fight)
    if (S.sure && nowS - S.sureAt > 4) S.sure = false;
    const h = bh(L), label = S.sure ? W.walkSure : W.walkOut, w = Math.max(70, g.textW(label) + 16);
    btn(ctx, regions, x, y + g.lh + 4, w, h, label, S.sure ? 'ember' : 'slate', () => { if (S.sure) { S.sure = false; H.walkOut(); } else { S.sure = true; S.sureAt = nowS; } });
  }
  function chestCard(ctx, L, regions, c) {
    const f = c.find;
    if (!f) return false;
    const rar = (f.inst && f.inst.rarity) || 'common';
    const touch = !!L.touch, h = bh(L);
    const Wd = touch ? Math.min(L.W - 16, 420) : g.big ? 320 : 280, inner = Wd - 16;
    const name = f.name || f.item;
    const nameLines = g.wrap(name, inner, true);
    const sub = `${RARITY_NAME[rar] || rar} ${W.slot(f.slot).toLowerCase()}, ${W.ilvl((f.inst && f.inst.ilvl) || 1)}`;
    const H0 = 6 + g.lh + 4 + nameLines.length * lhOf(true) + 4 + g.lh + 8 + h + 8;
    const x = Math.round((L.W - Wd) / 2);
    const y = Math.round(L.H * (touch ? 0.16 : 0.13));   // above the hero, below the target frame: the chests stay in view
    regions.push({ rect: { x, y, w: Wd, h: H0 }, kind: 'window', id: 'descent_chest' });
    g.window(ctx, x, y, Wd, H0, 'std', 'ember', 0.96);
    let cy = y + 6;
    g.text(ctx, c.choosing ? W.chestHead : W.taken, x + 8, cy, 'gray'); cy += g.lh + 4;
    for (const l of nameLines) { g.text(ctx, l, x + 8, cy, RARITY_COLOR[rar] || 'white', { large: true }); cy += lhOf(true); }
    cy += 4;
    g.text(ctx, sub, x + 8, cy, 'cream'); cy += g.lh + 8;
    if (c.choosing) btn(ctx, regions, x + Math.round((Wd - 160) / 2), cy, 160, h, W.take, 'ember', () => send({ t: 'interact', id: c.id }));
    return true;
  }
  function landingCard(ctx, L, regions) {
    card(ctx, L, regions, { title: W.landing, body: [W.landingLine], foot: [W.notYet], scheme: 'violet',
      buttons: [{ label: W.stop, scheme: 'ember', on: () => H.stop() }, { label: W.walkOut, on: () => H.walkOut() }] });
    return true;
  }
  function endCard(ctx, L, regions, c) {
    card(ctx, L, regions, { title: W.endTitle(c.reason), body: [W.deepest(c.deepest), W.bestLine(c.best, c.newBest), W.cls(CLS[c.cls] || c.cls)], large: true,
      buttons: [{ label: W.back, scheme: 'ember', on: () => H.clearCard() }] });
    return true;
  }

  /** Returns true when a card is up that wants the phone screen. */
  function draw(ctx, L, regions, hud, me, busy, nowS = 0) {
    if (!H || !H.on()) return false;
    const end = H.card && H.card();
    if (end) return endCard(ctx, L, regions, end) && !!L.touch;
    const ds = hud && hud.descent;
    if (ds && me) {
      S.open = false;
      chip(ctx, L, regions, ds, me, nowS);
      if (busy || me.dead) return false;
      if (ds.landing) return landingCard(ctx, L, regions) && !!L.touch;
      if (ds.chest && ds.chest.choosing) return chestCard(ctx, L, regions, ds.chest) && false;
      return false;
    }
    if (!me || !nearDoor(H.door, me, H.tiles || 2) || (H.active && H.active())) { S.open = false; return false; }
    if (busy) return false;
    if (S.open) return doorCard(ctx, L, regions, me) && !!L.touch;
    doorButton(ctx, L, regions);
    return false;
  }
  function onEvent(ev, me) {
    if (!H || !H.on() || me == null) return;
    if (ev.type === 'descent' && ev.id === me) {
      if (ev.kind === 'floor') toast(W.floor(ev.floor, ev.level));
      else if (ev.kind === 'landing' && !ev.resumed) toast(W.landed);
    } else if (ev.type === 'descent_fail' && ev.id === me && ev.reason === 'not_yet') toast(W.shut);
  }
  return { draw, onEvent, setHooks: (h) => { H = h; }, S, covers: () => S.open };
}
