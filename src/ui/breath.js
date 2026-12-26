// Under the Water, slice 1 (D:/LQOnline/underwater/BRIEF.md): the breath bar, the breath ring over the hero, the Rise
// button, and the chat lines for swimming. Drawn with the g.* calls so the skin and Text size apply. Loaded only when a
// snapshot first carries the HUD block's `swim` part (src/sim/swim.js hudOf), which only happens with ?underwater=1:
// src/ui/ui.js imports this module dynamically, so the first load never fetches it.
//
//   const BU = createBreathUI({ g, send, say, toast })
//   BU.draw(ctx, L, regions, swim, anchor, now)   the bar in the player frame, the ring, the Rise button (greyed where you
//                                                 cannot rise); anchor: the hero's HUD point ({ x, y } | null)
//   BU.onEvent(ev, me)                            swim events as chat lines and short toasts
//   riseRect(L) / breathRect(L)                   where the Rise button and the bar go (pure; node tests)
import { WORDS } from '../data/underwater.js';

/** The Rise button: above the thumb buttons on a phone (clear of them and the horseshoe), above the bar's right end on a desktop. */
export function riseRect(L) {
  if (L.touch && L.cluster && L.cluster.length) {
    const top = Math.min(...L.cluster.map((b) => b.y));
    const p = L.cluster[0].w;
    const w = Math.round(p * 1.7), h = Math.max(L.minHit || 0, Math.round(p * 0.8));
    const right = Math.max(...L.cluster.map((b) => b.x + b.w));
    return { x: right - p - w - Math.round(p * 0.2), y: top - h - 6, w, h };
  }
  // desktop: just above the bar's last slot, right-aligned to it: clear of the slots, the cast bar (centre, 150 wide)
  // and the resource orb beside the bar
  const last = L.bar && L.bar.length ? L.bar[L.bar.length - 1] : { x: Math.round(L.W / 2), y: L.H - 42, w: 26, h: 26 };
  const w = 38, h = 18;
  return { x: last.x + last.w - w, y: last.y - h - 4, w, h };
}
/** The breath bar: along the bottom inside the player frame, under health (and the resource bar). */
export function breathRect(L) {
  const r = L.player;
  const inset = L.touch ? 33 : 42;
  return { x: r.x + inset, y: r.y + r.h - (L.touch ? 5 : 6), w: r.w - inset - 7, h: 3 };
}

export function createBreathUI({ g, send, say, toast }) {
  const W = WORDS;
  const secs = (half) => Math.ceil(half / 40);       // half-ticks of breath -> seconds (2 a tick, 20 ticks a second)

  function draw(ctx, L, regions, sw, anchor, now = 0) {
    if (!sw) return;
    const frac = sw.max > 0 ? Math.max(0, Math.min(1, sw.breath / sw.max)) : 1;
    const showBar = sw.under || frac < 1;
    const low = frac < 0.25;
    const col = sw.empty ? '#d8483a' : low ? (Math.floor(now * 4) % 2 ? '#e0a040' : '#f0d060') : '#6fd0f0';
    if (showBar && L.player) {
      const b = breathRect(L);
      g.rect(ctx, b.x - 1, b.y - 1, b.w + 2, b.h + 2, 'rgba(8,16,24,0.85)');
      g.rect(ctx, b.x, b.y, Math.round(b.w * frac), b.h, col);
    }
    // the ring over the hero: a circle that empties as the air does, the seconds left inside
    if (showBar && anchor) {
      const r = L.touch ? 11 : 9, cx = Math.round(anchor.x), cy = Math.round(anchor.y - (L.touch ? 62 : 52));
      ctx.save();
      ctx.lineWidth = L.touch ? 4 : 3;
      ctx.strokeStyle = 'rgba(8,16,24,0.7)';
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = col;
      ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); ctx.stroke();
      ctx.restore();
      g.text(ctx, String(secs(sw.breath)), cx, cy - Math.round(g.lh / 2), sw.empty ? 'red' : 'cream', { align: 'center' });
    }
    // Rise: always there under water; grey (and dead to a press) where you cannot rise
    if (sw.under) {
      const r = riseRect(L);
      const on = !!sw.canRise;
      g.window(ctx, r.x, r.y, r.w, r.h, 'thin', on ? 'blue' : 'violet', on ? 0.95 : 0.55);
      const label = sw.rising ? `${W.rise}...` : W.rise;
      g.text(ctx, label, r.x + r.w / 2, r.y + Math.round((r.h - g.lh) / 2) + 1, on || sw.rising ? 'cream' : 'dim', { align: 'center' });
      if (on) regions.push({ rect: r, kind: 'button', label: 'swim:rise', on: () => send({ t: 'swim_rise' }) });
      else regions.push({ rect: r, kind: 'button', label: 'swim:rise_off', on: () => { if (!sw.rising) toast(W.riseDeep); } });
    }
  }

  function onEvent(ev, me) {
    if (ev.id !== me) return;
    switch (ev.type) {
      case 'swim_learn': say('system', (W.kitLearn && W.kitLearn[ev.kit]) || W.learn); break;
      // slice 2: the Kelp Draught, its recipe, the Chorus's air
      case 'swim_draught': say('system', ev.swift ? W.draughtSwift : ev.under ? W.draught : W.draughtNext); break;
      case 'swim_recipe': say('system', W.recipe); break;
      case 'swim_air': say('system', ev.by === me ? W.chorusAirSelf : W.chorusAir(ev.byName || 'A friend')); break;
      case 'swim_dive': say('system', 'You take a deep breath and dive.'); break;
      case 'swim_rise': say('system', 'You come up for air.'); break;
      case 'swim_low': say('error', W.low); toast(W.low); break;
      case 'swim_empty': say('error', W.empty); toast(W.empty); break;
      case 'dismount': if (ev.reason === 'water') say('system', W.slideOffWater); else if (ev.reason === 'land') say('system', W.slideOffLand); break;
      case 'swim_wake': say('system', 'You wake on the bank, coughing up river water.'); break;
      case 'swim_page': say('loot', W.page(ev.title)); if (ev.text) say('system', ev.text); break;
      case 'swim_fail': {
        const t = ev.reason === 'cannot' ? W.cannot : ev.reason === 'level' ? W.level(ev.need) : ev.reason === 'far' ? W.far : ev.reason === 'deep' ? W.riseDeep
          : ev.reason === 'band' ? W.band : ev.reason === 'not_under' ? W.riseNot : ev.reason === 'water' ? W.noWaterMount
          : ev.reason === 'had' ? W.draughtHad : ev.reason === 'cannot_swim' ? W.draughtCannot : ev.reason === 'kelp_gone' ? W.kelpGone
          : ev.reason === 'kelp_far' ? W.kelpFar : ev.reason === 'bag_full' ? W.bagFull : null;
        if (t) { say('error', t); toast(t); }
        break;
      }
      default: break;
    }
  }

  return { draw, onEvent };
}
