// Moving the World Map (backlog 176; a player, 2026-12-17: "u can pull the map up but can't move it to where u want").
// Drag with the mouse or a finger to pan, the wheel or a pinch to zoom around the pointer, + and - buttons, Find me.
//
// The view is one small record, st.mapCenter { zone, x, y (tiles), me, ppt }: `me` follows the hero, `ppt` (HUD px a
// tile) is set once the player zooms. ui.js sets st.mapCenter = null to open the map, which brings back the normal
// opening view, so nothing here outlives a reopen. menus.js calls mapViewNow() each frame and pushes one 'map_pan'
// region over the map; the input side below finds the map through that region, so it works at any window offset and on
// the phone's scaled second screen (second_ui.js) without knowing about either.
//
//   mapViewNow(st, o) -> worldView       the view to draw (menus.js)
//   mapPan / mapZoomAt / mapZoomStep     change the view (pure on st)
//   drawMapControls(ctx, env, st, regions, o)   the - + and Find me buttons and the one-line hint
//   createMapMove({ st, toHud, topRegion, size })   mouse, wheel and touch; ui.js forwards its events
import { worldView } from './minimap.js';

/** Zoom stops in HUD px a tile. Map pieces are baked at these (minimap.js), so each stop is sharp. */
export const ZOOMS = [0.5, 0.75, 1, 1.5, 2, 3, 4.5, 6];
export const MOUSE_SLOP = 3, TOUCH_SLOP = 10;       // HUD px before a press is a drag (TOUCH_SLOP = touch.js TAP_SLOP)
const NEAR = 3;                                     // the opening zoom of a big zone (minimap.js worldView)
const MAP_KINDS = new Set(['map_pan', 'map_flight', 'map_door']);

/** The zoom stops of a zone in a map area, smallest (the whole zone) first. */
export function zoomStops(zone, area) {
  const fit = Math.min(area.w / zone.w, area.h / zone.h);
  const out = [fit, ...ZOOMS.filter((z) => z > fit * 1.15)];
  if (out[out.length - 1] < fit * 2) out.push(fit * 1.5, fit * 2);      // a small cave already fills the window
  return out.sort((a, b) => a - b);
}

/** The centre (tiles) held so the view never leaves the zone; an axis the zone does not fill is centred. */
export function clampCenter(zone, area, ppt, x, y) {
  const hw = area.w / ppt / 2, hh = area.h / ppt / 2;
  const ax = (c, half, size) => (half * 2 >= size ? size / 2 : Math.max(half, Math.min(size - half, c)));
  return { x: ax(x, hw, zone.w), y: ax(y, hh, zone.h) };
}

/** This frame's view. o: { zone, cur, area, meM (the minimap model when you are in this zone), goalHere, opensWhole }. */
export function mapViewNow(st, { zone, cur, area, meM, goalHere, opensWhole = false }) {
  // centred on you (and following you), or on the selected quest's goal after "Show on map" (st.mapCenter 'goal')
  if (!st.mapCenter || st.mapCenter === 'goal' || st.mapCenter.zone !== cur) {
    const onGoal = goalHere && (st.mapCenter === 'goal' || !meM);
    st.mapCenter = onGoal ? { zone: cur, x: goalHere.x, y: goalHere.y, me: false } : meM ? { zone: cur, x: meM.x / 16, y: meM.y / 16, me: true } : { zone: cur, x: zone.w / 2, y: zone.h / 2, me: false };
  }
  const view = () => worldView(zone, area, !!st.mapWhole || (opensWhole && !st.mapCenter.ppt), st.mapCenter);
  let v = view();
  if (!v.whole && meM && st.mapCenter.me) {
    // you walked toward the edge with the map open: centre on you again
    const hx = (meM.x / 16) * v.ppt - v.sx, hy = (meM.y / 16) * v.ppt - v.sy;
    if (hx < area.w * 0.12 || hx > area.w * 0.88 || hy < area.h * 0.12 || hy > area.h * 0.88) {
      st.mapCenter = { ...st.mapCenter, x: meM.x / 16, y: meM.y / 16 };
      v = view();
    }
  }
  st.mapView = { whole: v.whole, canZoom: v.canZoom, ppt: v.ppt, sx: v.sx, sy: v.sy };   // drivers and tests
  st.mapGeo = { zone, cur, area: { w: area.w, h: area.h }, v };                          // the input side
  return v;
}

/** Move the map under the pointer by (dx, dy) HUD px. False when there is nothing to move (the whole zone shows). */
export function mapPan(st, dx, dy) {
  const G = st.mapGeo, c = st.mapCenter;
  if (!G || !c || c === 'goal' || c.zone !== G.cur || G.v.whole) return false;
  const ppt = G.v.ppt, at = clampCenter(G.zone, G.area, ppt, c.x, c.y);
  st.mapCenter = { ...c, ...clampCenter(G.zone, G.area, ppt, at.x - dx / ppt, at.y - dy / ppt), me: false };
  return true;
}

/** Zoom to ppt with the tile under (px, py), HUD px from the map area's corner, held where it is. */
export function mapZoomAt(st, ppt, px, py, keepMe = false) {
  const G = st.mapGeo, c = st.mapCenter;
  if (!G || !c || c === 'goal' || c.zone !== G.cur) return false;
  const stops = zoomStops(G.zone, G.area), v = G.v;
  const to = Math.max(stops[0], Math.min(stops[stops.length - 1], ppt));
  if (Math.abs(to - v.ppt) < 1e-6) return false;
  // the exact centre, not the drawn whole-px one, so many small pinch steps do not creep
  let from;
  if (v.whole) from = { x: (px + v.sx) / v.ppt, y: (py + v.sy) / v.ppt };
  else {
    const k = clampCenter(G.zone, G.area, v.ppt, c.x, c.y);
    from = { x: k.x + (px - G.area.w / 2) / v.ppt, y: k.y + (py - G.area.h / 2) / v.ppt };
  }
  const me = keepMe && c.me;
  const next = me ? { x: c.x, y: c.y } : clampCenter(G.zone, G.area, to, from.x + (G.area.w / 2 - px) / to, from.y + (G.area.h / 2 - py) / to);
  st.mapWhole = to <= stops[0] * 1.02;
  st.mapCenter = { zone: c.zone, ...next, me, ppt: to };
  G.v = worldView(G.zone, G.area, st.mapWhole, st.mapCenter);     // a second event before the next frame builds on this one
  return true;
}

/** One stop in (+1) or out (-1), around a point or the middle of the map. */
export function mapZoomStep(st, dir, px = null, py = null) {
  const G = st.mapGeo;
  if (!G) return false;
  const stops = zoomStops(G.zone, G.area), now = G.v.ppt;
  const to = dir > 0 ? stops.find((z) => z > now * 1.02) : [...stops].reverse().find((z) => z < now * 0.98);
  if (to == null) return false;
  return px == null ? mapZoomAt(st, to, G.area.w / 2, G.area.h / 2, true) : mapZoomAt(st, to, px, py);
}

/** Back to the hero, at the zoom you are on; from another zone's page, back to your own. */
export function mapFindMe(st, here, meM) {
  const G = st.mapGeo;
  if (!here) return;
  if (!G || !meM || G.cur !== here) { st.mapZone = here; st.mapWhole = false; st.mapCenter = null; return; }
  const ppt = !G.v.whole ? G.v.ppt : G.v.canZoom ? NEAR : undefined;
  st.mapWhole = false;
  st.mapCenter = { zone: here, x: meM.x / 16, y: meM.y / 16, me: true, ...(ppt ? { ppt } : {}) };
}

/** The - + and Find me buttons (bottom right of the map) and, until the first drag, a short hint (top left). */
export function drawMapControls(ctx, env, st, regions, { area, v, zone, cur, here, meM }) {
  const { g, L } = env;
  const hit = Math.max(g.ls(16), L.minHit || 0), bh = Math.min(hit, g.ls(18));
  const stops = zoomStops(zone, area);
  let x = area.x + area.w - 3;
  const by = area.y + area.h - 3;
  const button = (label, w, name, lit, on) => {        // no tooltips: they would cover the map and the next button
    x -= w;
    g.window(ctx, x, by - bh, w, bh, 'thin', 'slate', 0.95);
    g.text(ctx, label, x + Math.floor(w / 2), by - bh + Math.floor((bh - g.lh) / 2), lit ? 'cream' : 'dim', { align: 'center' });
    regions.push({ rect: { x, y: by - hit, w, h: hit }, kind: 'button', label: name, mapBtn: true, on });
    x -= 3;
  };
  const bw = Math.max(g.ls(18), L.minHit || 0);
  button('+', bw, 'map_in', v.ppt < stops[stops.length - 1] * 0.98, () => mapZoomStep(st, 1));
  button('-', bw, 'map_out', !v.whole, () => mapZoomStep(st, -1));
  if (here && !(v.whole && !v.canZoom && cur === here)) {
    button('Find me', Math.max(g.textW('Find me') + 14, L.minHit || 0), 'map_me', true, () => mapFindMe(st, here, meM));
  }
  const nudge = st.mapNudge != null && (st.now || 0) - st.mapNudge < 3;
  const line = v.whole ? (nudge || (!st.mapMoved && v.canZoom) ? 'Zoom in, then drag to move the map' : '') : st.mapMoved ? '' : 'Drag to move the map';
  if (line) {
    const t = g.clip(line, area.w - 100), w = g.textW(t) + 8;
    g.scrim(ctx, area.x + 3, area.y + 3, w, g.ls(12), 190);
    g.text(ctx, t, area.x + 7, area.y + 3, 'cream');
  }
}

/**
 * The input side. st: ui.js state (st.regions are the last frame's, in layer HUD px); toHud(clientX, clientY);
 * topRegion(x, y); size() -> { W, H } of the layer. Every drag is checked against the map still being there, so a map
 * closed mid-drag, a lost pointer or a cancelled touch just ends it.
 */
export function createMapMove({ st, toHud, topRegion, size = () => ({ W: 640, H: 360 }) }) {
  let mouse = null;                 // { x, y, x0, y0, moved }, or { win, ... } while the title bar is held
  let wheelSum = 0, wheelAt = -9;
  const fingers = new Map();        // touch id -> { x, y, x0, y0, moved }

  const region = () => { for (let i = st.regions.length - 1; i >= 0; i--) if (st.regions[i].kind === 'map_pan') return st.regions[i]; return null; };
  /** Is the press on the map? A phone's buttons have hit areas that reach over it (mapBtn): a finger there can drag too. */
  const onMap = (r, p) => {
    if (!r) return false;
    if (MAP_KINDS.has(r.kind)) return true;
    const a = r.mapBtn && region();
    return !!a && p.x >= a.rect.x && p.y >= a.rect.y && p.x < a.rect.x + a.rect.w && p.y < a.rect.y + a.rect.h;
  };
  /** A layer point from the map area's corner in design px; k = layer px per design px. */
  const local = (p) => {
    const r = region(), G = st.mapGeo;
    if (!r || !G) return null;
    const k = r.rect.w / G.area.w || 1;
    return { x: (p.x - r.rect.x) / k, y: (p.y - r.rect.y) / k, k };
  };
  const pan = (dx, dy) => {
    const o = local({ x: 0, y: 0 });
    if (!o) return;
    if (mapPan(st, dx / o.k, dy / o.k)) st.mapMoved = true; else if (st.mapGeo.v.whole) st.mapNudge = st.now || 0;
    st.longTip = null;
  };

  return {
    get dragging() { return !!(mouse && mouse.moved) || [...fingers.values()].some((f) => f.moved); },
    /** A left press at layer point p on region r. The press itself goes on as before (it does nothing on the map). */
    down(p, r) {
      mouse = null;
      if (r && MAP_KINDS.has(r.kind)) mouse = { x: p.x, y: p.y, x0: p.x, y0: p.y, moved: false };
      else if (r && r.kind === 'window' && r.id === 'map' && r.win && st.winOff[r.win] && p.y < r.rect.y + 24) {
        mouse = { win: r.win, x0: p.x, y0: p.y, off: { ...st.winOff[r.win] }, rect: { ...r.rect }, moved: false };
      }
    },
    move(p, buttons) {
      if (!mouse) return;
      if (!(buttons & 1) || !region()) { mouse = null; return; }
      if (!mouse.moved) {
        if (Math.hypot(p.x - mouse.x0, p.y - mouse.y0) <= MOUSE_SLOP) return;
        mouse.moved = true;
      }
      if (mouse.win) {
        // the window by its title bar: the bar always stays on the screen
        const { W, H } = size(), b = mouse.rect;
        if (!st.winOff[mouse.win]) { mouse = null; return; }
        const nx = Math.max(90 - b.w, Math.min(W - 90, b.x + p.x - mouse.x0)), ny = Math.max(0, Math.min(H - 24, b.y + p.y - mouse.y0));
        st.winOff[mouse.win] = { x: mouse.off.x + Math.round(nx - b.x), y: mouse.off.y + Math.round(ny - b.y) };
        return;
      }
      pan(p.x - mouse.x, p.y - mouse.y);
      mouse.x = p.x; mouse.y = p.y;
    },
    up() { mouse = null; },
    cancel() { mouse = null; fingers.clear(); },
    /** The wheel over the map: one zoom stop a notch; a trackpad's many small steps add up to one. */
    wheel(p, r, ev) {
      if (!onMap(r, p)) return false;
      const o = local(p);
      if (!o) return false;
      const d = ev.deltaY * (ev.deltaMode === 1 ? 33 : ev.deltaMode === 2 ? 300 : 1) * (ev.ctrlKey ? 4 : 1), t = st.now || 0;
      if (t - wheelAt > 0.4 || d * wheelSum < 0) wheelSum = 0;
      wheelAt = t; wheelSum += d;
      if (Math.abs(wheelSum) >= 60) { mapZoomStep(st, wheelSum < 0 ? 1 : -1, o.x, o.y); wheelSum = 0; }
      return true;
    },
    /** Touch events, seen before touch.js and never stopped: a tap, a long press and the buttons stay touch.js's. */
    touch(ev) {
      const live = new Map([...ev.touches].map((t) => [t.identifier, t]));
      for (const id of [...fingers.keys()]) if (!live.has(id)) fingers.delete(id);
      if (!region()) { fingers.clear(); return; }
      if (ev.type === 'touchstart') {
        for (const t of ev.changedTouches) {
          const p = toHud(t.clientX, t.clientY);
          if (live.has(t.identifier) && onMap(topRegion(p.x, p.y), p)) fingers.set(t.identifier, { x: p.x, y: p.y, x0: p.x, y0: p.y, moved: false });
        }
        return;
      }
      if (ev.type !== 'touchmove' || !fingers.size) return;
      const two = fingers.size >= 2, F = [...fingers.values()].slice(0, 2);
      const was = F.map((f) => ({ x: f.x, y: f.y })), started = F[0].moved;
      for (const [id, f] of fingers) {
        const p = toHud(live.get(id).clientX, live.get(id).clientY);
        f.x = p.x; f.y = p.y;
        if (two || Math.hypot(p.x - f.x0, p.y - f.y0) > TOUCH_SLOP) f.moved = true;
      }
      if (!two) { if (started) pan(F[0].x - was[0].x, F[0].y - was[0].y); return; }   // the slop itself never jumps the map
      const mid = (q) => ({ x: (q[0].x + q[1].x) / 2, y: (q[0].y + q[1].y) / 2 }), gap = (q) => Math.hypot(q[0].x - q[1].x, q[0].y - q[1].y);
      const a = mid(was), b = mid(F), g0 = gap(was), g1 = gap(F), at = local(a);
      if (g0 > 8 && g1 > 8 && at && g1 !== g0 && mapZoomAt(st, st.mapGeo.v.ppt * (g1 / g0), at.x, at.y)) st.mapMoved = true;
      if (!st.mapGeo.v.whole && (a.x !== b.x || a.y !== b.y)) pan(b.x - a.x, b.y - a.y);
      st.longTip = null;
    },
  };
}
