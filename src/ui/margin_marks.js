// The Far Margin's drafted ground on the minimap (cap 50, stage 4, 2026-12-01; D:/LQOnline/stage4/BRIEF_cap50_far_margin.md
// section 1.3: "drafted ground ... shows blank on your minimap"). Pure: no DOM, no sim state.
//
// A mark area the hero has not inked (src/sim/margin_ink.js; the hero's snapshot field `margin`) is drawn over as blank
// paper with a faint ruled survey grid. Only its walkable cells are papered: walls, trees, rock and the sea keep their
// baked look, so the map never shows a blocked cell as open (the word door lesson, src/ui/wdoor_marks.js). Inked ground
// shows the baked map. The baked map images are never rebaked for it.
//
//   marginRuns(zone, inked)                         [[y, x0, x1], ...] the drafted walkable cells as row runs (inclusive
//                                                   tiles), [] for a zone without marks or with every mark inked
//   drawMarginMarks(ctx, runs, ox, oy, ppt, u, style)  paper over them: tile (tx, ty) at (ox + tx * ppt, oy + ty * ppt);
//                                                   u = px per HUD px; style 'flat' (Classic maps) or 'vellum' (map art)

const cache = new WeakMap();      // zone -> Map(area id -> runs)
function areaRuns(zone, a) {
  let per = cache.get(zone);
  if (!per) { per = new Map(); cache.set(zone, per); }
  if (per.has(a.id)) return per.get(a.id);
  const out = [];
  const C = zone.collision || [];
  for (let y = a.y; y < Math.min(zone.h, a.y + a.h); y++) {
    const row = C[y] || '';
    let x0 = -1;
    for (let x = a.x; x <= Math.min(zone.w, a.x + a.w); x++) {
      const open = x < Math.min(zone.w, a.x + a.w) && row[x] === '.';
      if (open && x0 < 0) x0 = x;
      else if (!open && x0 >= 0) { out.push([y, x0, x - 1]); x0 = -1; }
    }
  }
  per.set(a.id, out);
  return out;
}

export function marginRuns(zone, inked = []) {
  if (!zone || !Array.isArray(zone.marks) || !zone.marks.length) return [];
  const have = new Set(inked || []);
  const out = [];
  for (const m of zone.marks) {
    if (have.has(m.id)) continue;
    const a = (zone.areas || []).find((x) => x.id === m.area);
    if (a) for (const r of areaRuns(zone, a)) out.push(r);
  }
  return out;
}

const FLAT = { paper: 'rgba(216,208,186,0.92)', grid: 'rgba(60,80,140,0.35)' };
const VELLUM = { paper: 'rgba(226,218,196,0.9)', grid: 'rgba(60,80,140,0.3)' };

export function drawMarginMarks(ctx, runs, ox, oy, ppt, u = 1, style = 'flat') {
  if (!runs || !runs.length) return 0;
  const P = style === 'vellum' ? VELLUM : FLAT;
  ctx.fillStyle = P.paper;
  for (const [y, x0, x1] of runs) ctx.fillRect(ox + x0 * ppt, oy + y * ppt, (x1 - x0 + 1) * ppt, ppt);
  // the ruled grid: every fourth tile, across each run's row and down its columns
  ctx.fillStyle = P.grid;
  const lw = Math.max(1, Math.round(u * 0.5));
  for (const [y, x0, x1] of runs) {
    if (y % 4 === 0) ctx.fillRect(ox + x0 * ppt, oy + y * ppt, (x1 - x0 + 1) * ppt, lw);
    for (let x = Math.ceil(x0 / 4) * 4; x <= x1; x += 4) ctx.fillRect(ox + x * ppt, oy + y * ppt, lw, ppt);
  }
  return runs.length;
}
