// hudfix2 (backlog 26) QA probe. Not game code: nothing in src/ imports this. It puts the hero in a small party with a
// foe targeted (a real sim scene, the group_mock one), then draws the group play pieces with src/ui/group_ui.js at the
// spots the GAME'S OWN layout gives (window.__realms.ui.layout(), so touch or desktop as the page is): the foe's cast
// bar, the threat warning and your buff row. The cast name, threat and buffs are MOCK DATA. It reports every HUD box in
// HUD px plus the layer's place on screen, so a driver can check what leaves the window or sits on the minimap.
//
//   const p = await import('/qa/ui/hudfix2/probe.js'); await p.install(); ... window.__hudfix2
import { createGfx } from '../../../src/ui/gfx.js';
import { loadUiArt } from '../../../src/ui/uiassets.js';
import { BitmapFont } from '../../../src/core/font.js';
import { targetCast, threatTag, buffRow } from '../../../src/ui/group_ui.js';

function scene() {
  const R = window.__realms, w = R.world;
  const me = w.get(R.playerId);
  w.setLevel(me.id, 12);
  w.setParty(me.id, me.id);
  const tx = Math.floor(me.x / 256), ty = Math.floor((me.y - 1) / 256);
  const a = w.addPlayer({ name: 'Bramble', cls: 'warden', look: 2, party: me.id, zone: me.zone, x: tx - 2, y: ty - 1, level: 12 });
  const b = w.addPlayer({ name: 'Wren', cls: 'mender', look: 1, party: me.id, zone: me.zone, x: tx + 2, y: ty + 1, level: 11 });
  const mid = w.spawnMob({ mob: 'ink_wraith', zone: me.zone, x: tx, y: ty - 4, level: 12 });
  const m = w.get(mid);
  m.hp = Math.round(m.hpMax * 0.58);
  w.enqueue(me.id, { t: 'target', id: mid });
  R.step(1);
  return { me, fa: w.get(a), fb: w.get(b) };
}

const AURAS = [
  { id: 'wayfinder_hawk_eye', name: 'Hawk Eye', icon: 'icon_focus', kind: 'buff', left: 1500 },
  { id: 'mender_renew', name: 'Renew', icon: 'icon_regen', kind: 'buff', left: 9 },
  { id: 'warden_rally', name: 'Rallying Cry', icon: 'icon_oath', kind: 'buff', left: 24 },
  { id: 'mob_ink_soak', name: 'Ink Soaked', icon: 'icon_poison', kind: 'debuff', left: 4, stacks: 2 },
  { id: 'mob_chill', name: 'Chilled', icon: 'icon_chill', kind: 'debuff', left: 7 },
];

export async function install({ group = true } = {}) {
  const R = window.__realms;
  const font = await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => fetch('assets/ui/font.json').then((r) => r.json()).then((j) => resolve(new BitmapFont(j, img, { id: 'main' })), reject);
    img.onerror = reject;
    img.src = 'assets/ui/font.png';
  });
  const g = createGfx(await loadUiArt({ font }));
  const { me, fa } = group ? scene() : { me: null, fa: null };
  const orig = R.ui.draw;
  R.ui.draw = (ctx, ...rest) => {
    orig(ctx, ...rest);
    const L = R.ui.layout();
    const regions = [];
    const out = { W: L.W, H: L.H, touch: !!L.touch, boxes: {} };
    const put = (k, r) => { if (r) out.boxes[k] = { x: r.x, y: r.y, w: r.w, h: r.h }; };
    put('player', L.player); put('target', L.target); put('tray', L.menuTray); put('zoneLabel', L.zoneLabel); put('minimap', L.minimap);
    if (L.bar && L.bar.length) put('bar', { x: L.bar[0].x, y: L.bar[0].y, w: L.bar[L.bar.length - 1].x + L.bar[0].w - L.bar[0].x, h: L.bar[0].h });
    if (L.cast) put('cast', { ...L.cast, h: 18 });
    if (L.chat) put('chat', { x: L.chat.x, y: L.chat.bottom - L.chat.lines * 11, w: L.chat.w, h: L.chat.lines * 11 });
    if (L.tracker) put('tracker', { x: L.tracker.x, y: L.tracker.y, w: L.tracker.w, h: 16 });
    if (L.xp) put('xp', { x: 0, y: L.xp.y, w: L.W, h: 8 });
    if (group && me) {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      try {
        targetCast(g, ctx, L.targetCast, { name: 'Ink Tide', icon: 'icon_magic', frac: 0.55, left: 1.1, kind: 'cast', interruptible: true });
        put('targetCast', { ...L.targetCast, h: 18 });
        const tw = threatTag(g, ctx, L.threat.x, L.threat.y, { pct: 92, top: false, aggro: fa.id, list: [{ id: fa.id }, { id: me.id }] }, { tank: false });
        put('threat', { x: L.threat.x, y: L.threat.y, w: tw, h: 15 });
        const br = buffRow(g, ctx, L.buffs.x, L.buffs.y, AURAS, regions);
        put('buffs', br);
        for (let i = 0; i < 2; i++) put(`party${i}`, L.party(i));
      } finally { ctx.restore(); }
    }
    const lay = R.renderer.layout, c = document.getElementById('game'), cr = c.getBoundingClientRect();
    const sx = cr.width / c.width, sy = cr.height / c.height;
    out.css = {};
    for (const [k, r] of Object.entries(out.boxes)) {
      out.css[k] = { x: Math.round(cr.left + (lay.ox + r.x * lay.base) * sx), y: Math.round(cr.top + (lay.oy + r.y * lay.base) * sy),
        w: Math.round(r.w * lay.base * sx), h: Math.round(r.h * lay.base * sy) };
    }
    out.win = [innerWidth, innerHeight];
    out.layer = { ox: lay.ox, oy: lay.oy, base: lay.base, hudW: lay.hudW, hudH: lay.hudH };
    window.__hudfix2 = out;
  };
  return true;
}
