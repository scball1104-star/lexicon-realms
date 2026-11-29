// Word doors on the maps, and the hint at a shut slab (wdoorux lane, Scott 2026-11-29: "The minimap says I can go up
// here but it's not letting me"). Pure: no DOM, no sim state.
//
// The maps draw from zone data, where a word door's cells are open floor (the sim shuts them while the door is shut:
// src/sim/worddoor.js shutCells, src/sim/collision.js opts.shut). So every map view overlays a closed door mark on a
// shut door's passage, from the snapshot's slab (`wdoor.open`) and the zone's cells (zone.dungeon.wordDoors): a slab bar
// across the passage at the slab's end, with a gilt lock dot. Open, nothing is drawn and the baked floor shows. A door
// with no cells (a boss's name-stone) blocks nothing and gets no mark. The baked map images are never rebaked for it.
//
//   wordDoorMarks(entities, zoneId, zone)       [{ id, x0, y0, x1, y1 (inclusive tiles), bar: { x, y, w, h } (tiles),
//                                                  shut }] for the doors of `zone` whose slab is in the snapshot
//   drawDoorMarks(ctx, marks, ox, oy, ppt, u, style)   draw the shut ones: tile (tx, ty) at (ox + tx * ppt, oy + ty * ppt);
//                                                  u = px per HUD px; style 'flat' (Classic maps) or 'vellum' (map art)
//   doorAhead(me, marks, reach)                 the shut mark the hero stands within `reach` tiles of, facing it, or null
//   createDoorHint({ every })                   once per door per copy, again only after `every` ms: check() -> line | null

/** Tile of a snapshot position (pixels, feet at the bottom of the tile). */
const tileOf = (p) => [Math.floor(p.x / 16), Math.floor((p.y - 1) / 16)];

export function wordDoorMarks(entities, zoneId, zone) {
  const list = zone && zone.dungeon && zone.dungeon.wordDoors;
  if (!list || !list.length || !entities) return [];
  let slabs = null;
  for (const e of entities) if (e && e.wdoor && e.zone === zoneId) { slabs = slabs || new Map(); slabs.set(e.wdoor.door, e.wdoor); }
  if (!slabs) return [];                 // the copy has not laid its doors yet: the sim blocks nothing either
  const out = [];
  for (const d of list) {
    if (!d.cells || !d.cells.length) continue;
    const w = slabs.get(d.id);
    if (!w) continue;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of d.cells) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const f = d.face || { x: x0, y: y1 + 1 };
    // the passage runs along its longer side (a square one: toward the slab's face); the bar lies across it, at the slab
    const vert = (y1 - y0) > (x1 - x0) || ((y1 - y0) === (x1 - x0) && (f.y > y1 || f.y < y0));
    const bar = vert
      ? { x: x0, y: f.y < y0 ? y0 : y1, w: x1 - x0 + 1, h: 1 }
      : { x: f.x < x0 ? x0 : x1, y: y0, w: 1, h: y1 - y0 + 1 };
    out.push({ id: d.id, x0, y0, x1, y1, vert, bar, shut: !w.open });
  }
  return out;
}

const FLAT = { rim: '#14101e', stone: '#8a8478', hi: '#b4ad9f', dot: '#f9d77a' };
const VELLUM = { rim: '#342418', stone: '#7d7468', hi: '#a89e8c', dot: '#f9d77a', dotRim: '#1a1208' };

export function drawDoorMarks(ctx, marks, ox, oy, ppt, u = 1, style = 'flat') {
  if (!marks || !marks.length) return 0;
  let n = 0;
  for (const m of marks) {
    if (!m.shut) continue;
    n++;
    const b = m.bar;
    // the bar reaches a little into the walls on both sides, so it reads as a slab set across the way
    const ext = Math.max(1, Math.round(ppt * 0.4));
    let x = ox + b.x * ppt, y = oy + b.y * ppt, w = b.w * ppt, h = b.h * ppt;
    if (m.vert) { x -= ext; w += ext * 2; } else { y -= ext; h += ext * 2; }
    if (style === 'vellum') {
      const r = Math.max(1, u * 0.6);
      ctx.fillStyle = VELLUM.rim; ctx.fillRect(x - r, y - r, w + r * 2, h + r * 2);
      ctx.fillStyle = VELLUM.stone; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = VELLUM.hi;
      if (m.vert) ctx.fillRect(x, y, w, Math.max(1, h * 0.22)); else ctx.fillRect(x, y, Math.max(1, w * 0.22), h);
      const cx = x + w / 2, cy = y + h / 2, rr = Math.max(1.5, Math.min(w, h) * 0.3);
      ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.fillStyle = VELLUM.dot; ctx.fill();
      ctx.lineWidth = Math.max(1, u * 0.45); ctx.strokeStyle = VELLUM.dotRim; ctx.stroke();
    } else {
      x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
      ctx.fillStyle = FLAT.rim; ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
      ctx.fillStyle = FLAT.stone; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = FLAT.hi;
      if (m.vert) ctx.fillRect(x, y, w, 1); else ctx.fillRect(x, y, 1, h);
      const s = Math.max(1, Math.round(Math.min(w, h) / 3));
      ctx.fillStyle = FLAT.dot; ctx.fillRect(Math.round(x + w / 2 - s / 2), Math.round(y + h / 2 - s / 2), s, s);
    }
  }
  return n;
}

/** The shut door the hero faces from `reach` tiles or nearer (lined up with the passage), or null. */
export function doorAhead(me, marks, reach = 2) {
  if (!me || !marks || !marks.length) return null;
  const [tx, ty] = tileOf(me);
  for (const m of marks) {
    if (!m.shut) continue;
    const inX = tx >= m.x0 && tx <= m.x1, inY = ty >= m.y0 && ty <= m.y1;
    let d = -1;
    if (me.dir === 'up' && inX && ty > m.y1) d = ty - m.y1;
    else if (me.dir === 'down' && inX && ty < m.y0) d = m.y0 - ty;
    else if (me.dir === 'left' && inY && tx > m.x1) d = tx - m.x1;
    else if (me.dir === 'right' && inY && tx < m.x0) d = m.x0 - tx;
    if (d >= 1 && d <= reach) return m;
  }
  return null;
}

/** The hint line (DRAFT, wdoorux lane: Scott's to reword). `key` is the Interact key's label on a PC. */
export function doorHintLine(touch, key = 'F') {
  return touch ? 'A sealed slab with empty letter cuts. Tap it, or tap Talk, to read it.'                  // DRAFT
    : `A sealed slab with empty letter cuts. Right-click it, or press ${key}, to read it.`;        // DRAFT
}

/** Throttle: one line per door per copy, then again only after `every` ms (the copy's zone id names the copy). */
export function createDoorHint({ every = 60000 } = {}) {
  const said = new Map();
  return {
    /** me: the hero's snapshot entity; marks: wordDoorMarks for its zone; now in ms. Returns the door's mark when the
     *  line should be said now (and records it), else null. */
    check(me, marks, now) {
      const m = doorAhead(me, marks, 2);
      if (!m) return null;
      const k = `${me.zone}|${m.id}`;
      const last = said.get(k);
      if (last != null && now - last < every) return null;
      said.set(k, now);
      return m;
    },
    reset() { said.clear(); },
  };
}
