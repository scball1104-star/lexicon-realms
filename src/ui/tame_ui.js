// Taming, slice 1 (BACKLOG 171, ?tame=1): the two small cards and the friend line. Drawn with the g.* calls so the skin and
// Text size apply. Created only with the flag (main.js passes the data module to createUI as hooks.taming); without it the
// UI never makes one, so the flag off is today's HUD.
//
//   const TU = createTameUI({ g, send, toast, say, words, skill })
//   TU.draw(ctx, L, regions, me, busy)  the ask card ("Send Fern home and bond with this one?"), the name card (a grid of names
//                                     from the list, never typed), the friend line under the player frame (press: rename)
//   TU.onEvent(ev, me)                the refusals, the ask, a new friend (the name card opens), a calm that broke
//   TU.covers()                       a card is up (the phone's HUD under it takes no presses)
//   TU.reset()                        both cards closed (ui.js: logout, and a hero attached to a host's world)
// SCOTT: EVERY WORD IN TAME_STRINGS (src/data/taming.js) IS A DRAFT (taming lane, 2026-12-28).

export function createTameUI({ g, send, toast, say, words, names, skill }) {
  const W = words;
  const S = { ask: null, name: null };   // ask: { old }; name: { pick }
  const bh = (L) => Math.max(g.ls(15), L.touch ? L.minHit || 0 : 0);
  const btn = (ctx, regions, x, y, w, h, label, scheme, on, color = 'cream') => {
    g.window(ctx, x, y, w, h, 'thin', scheme, 0.95);
    g.text(ctx, g.clip(label, w - 6), x + w / 2, y + Math.round((h - g.lh) / 2) + 1, color, { align: 'center' });
    regions.push({ rect: { x, y, w, h }, kind: 'button', label: `tame:${label}`, on });
  };
  function shell(ctx, L, regions, Wd, H, scheme) {
    const touch = !!L.touch;
    const x = Math.round((L.W - Wd) / 2), y = Math.max(2, Math.round((L.H - H) / 2) - (touch ? 0 : 20));
    if (touch) regions.push({ rect: { x: 0, y: 0, w: L.W, h: L.H }, kind: 'window', id: 'tame_block', on: () => {} });   // a phone card is modal
    regions.push({ rect: { x, y, w: Wd, h: H }, kind: 'window', id: 'tame', on: () => {} });
    g.window(ctx, x, y, Wd, H, 'std', scheme, 0.96);
    return { x, y };
  }
  function askCard(ctx, L, regions) {
    const h = bh(L), Wd = L.touch ? Math.min(L.W - 16, 340) : g.big ? 320 : 260, inner = Wd - 16;
    // the words are drawn large on a desktop, so they are wrapped large too (seen 1/1: a narrow wrap ran past the card)
    const large = !L.touch, lh = large ? Math.max(16, g.lh) : g.lh;
    const lines = g.wrap(W.ask(S.ask.old), inner, large);
    const H = 8 + lines.length * (lh + 1) + 10 + h + 8;
    const { x, y } = shell(ctx, L, regions, Wd, H, 'forest');
    let cy = y + 8;
    for (const s of lines) { g.text(ctx, s, x + 8, cy, 'cream', { large }); cy += lh + 1; }
    cy += 10;
    const bw = Math.floor((Wd - 24) / 2);
    btn(ctx, regions, x + 8, cy, bw, h, W.yes, 'ember', () => { S.ask = null; send({ t: 'cast', ability: skill, bondOk: true }); });
    btn(ctx, regions, x + 16 + bw, cy, bw, h, W.no, 'slate', () => { S.ask = null; });
  }
  function nameCard(ctx, L, regions, me) {
    const touch = !!L.touch, h = bh(L);
    const cols = touch ? 3 : 4, Wd = touch ? Math.min(L.W - 16, 360) : g.big ? 380 : 320, inner = Wd - 16;
    const hint = g.wrap(W.nameHint, inner);
    const rows = Math.ceil(names.length / cols), gap = 4, cw = Math.floor((inner - (cols - 1) * gap) / cols);
    const H = 8 + g.lh + 6 + hint.length * g.lh + 8 + rows * (h + gap) + 6 + h + 8;
    const { x, y } = shell(ctx, L, regions, Wd, H, 'forest');
    let cy = y + 8;
    g.text(ctx, W.nameTitle, x + 8, cy, 'gold', { large: true }); cy += g.lh + 6;
    for (const s of hint) { g.text(ctx, s, x + 8, cy, 'gray'); cy += g.lh; }
    cy += 8;
    const cur = me && me.companion ? me.companion.name : null;
    names.forEach((n, i) => {
      const cx = x + 8 + (i % cols) * (cw + gap), ry = cy + Math.floor(i / cols) * (h + gap);
      btn(ctx, regions, cx, ry, cw, h, n, n === cur ? 'ember' : 'slate', () => { if (n !== cur) send({ t: 'companion_name', name: n }); }, n === cur ? 'gold' : 'cream');
    });
    cy += rows * (h + gap) + 6;
    btn(ctx, regions, x + Math.round((Wd - 120) / 2), cy, 120, h, W.done, 'forest', () => { S.name = null; });
  }
  function friendLine(ctx, L, regions, me) {
    const c = me.companion, kind = c.kind === 'wolf' ? 'Wolf' : c.kind;
    const t = W.sheet(c.name, kind);
    const pf = L.player || { x: 4, y: 4, w: 150, h: 34 };
    const w = g.textW(t, false) + 10, hh = Math.max(g.lh + 4, L.touch ? Math.min(24, L.minHit || 0) : 0);
    const x = pf.x, y = pf.y + pf.h + 2 + (L.touch ? 3 : 0) * (g.lh + 3);
    g.scrim(ctx, x, y, w, hh, 150);
    g.text(ctx, t, x + 5, y + Math.round((hh - g.lh) / 2) + 1, 'green', { small: !L.touch });
    regions.push({ rect: { x, y, w, h: hh }, kind: 'button', label: 'tame:friend', on: () => { S.name = {}; },
      tip: { title: c.name, sub: kind, body: W.nameHint } });
  }
  /** Returns true when a card is up. */
  function draw(ctx, L, regions, me, busy) {
    if (!me || me.dead) { S.ask = null; return false; }
    if (S.ask) { askCard(ctx, L, regions); return true; }
    if (S.name && me.companion) { nameCard(ctx, L, regions, me); return true; }
    S.name = null;
    if (me.companion && !busy) friendLine(ctx, L, regions, me);
    return false;
  }
  function onEvent(ev, me, meE) {
    if (ev.type === 'cast_fail' && ev.src === me && ev.ability === skill && ev.reason === 'bond_ask') S.ask = { old: (meE && meE.companion && meE.companion.name) || 'your friend' };
    else if (ev.type === 'tame' && ev.id === me) { toast(W.bonded(ev.name), 4); say('system', W.bonded(ev.name)); S.name = {}; }
    else if (ev.type === 'tame_fail' && ev.id === me) { toast(W.calmBroke, 3); say('error', W.calmBroke); }
  }
  const reset = () => { S.ask = null; S.name = null; };
  return { draw, onEvent, S, reset, covers: () => !!(S.ask || S.name) };
}
