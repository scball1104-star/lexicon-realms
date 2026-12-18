// The training range's drawn stage (BACKLOG 167, 198): the hero, the target dummies where the engine stands them, what is
// out, the damage numbers, and a ring for the area of each skill that lands (circle, cone or line, at its real size). A
// picture of the engine's `state` messages, nothing more. It uses art the game already loaded; tap a number for its math.
import { h, whole } from './range_parts.js';

const OFF = [-34, 6, 36, -12, 24, -40, 14];
const RING_LIFE = 1.4;              // seconds a ring stays on screen (real time, at any speed)
const ZMAX = 2.2;

/** Where the scene's px go on the canvas: fits the hero and every target, never bigger than ZMAX. Pure (tests read it). */
export function fitScene(place, w, H) {
  const xs = [0, ...place.foes.map((f) => f.x)], ys = [0, ...place.foes.map((f) => f.y)];
  const x0 = Math.min(...xs) - 22, x1 = Math.max(...xs) + 22, y0 = Math.min(...ys) - 54, y1 = Math.max(...ys) + 10;
  const z = Math.max(0.6, Math.min(ZMAX, (w - 16) / (x1 - x0), (H - 8) / (y1 - y0)));
  return { z, ox: (w - (x1 - x0) * z) / 2 - x0 * z, oy: (H - (y1 - y0) * z) / 2 - y0 * z };
}

export function createStage({ g, charArt, onPick, iconOf }) {
  const c = h('canvas', { class: 'stage', role: 'img', 'aria-label': 'Your hero and the targets, with a ring for each area skill that lands. The last hits are also listed below.' });
  const k = c.getContext('2d');
  let pops = [], swing = 0, S = null, V = null, rings = [], seen = new Set(), fit = null;
  const still = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  c.addEventListener('click', (e) => {
    const r = c.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let best = null, bd = 34;
    for (const f of pops) if (f.x != null) { const d = Math.hypot((f.x - x) * 0.7, f.y - 8 - y); if (d < bd) { bd = d; best = f; } }
    if (best) onPick(best.hit.id);
  });
  const oval = (x, y, rx, ry, col) => { k.fillStyle = col; k.beginPath(); k.ellipse(x, y, rx, ry, 0, 0, 7); k.fill(); };
  const shadow = (x, y, r) => oval(x, y, r, r * 0.35, 'rgba(7,6,13,.35)');
  function dummy(x, y, z) {
    const R = (col, X, Y, w, hh) => { k.fillStyle = col; k.fillRect(Math.round(x + X * z), Math.round(y + Y * z), Math.ceil(w * z), Math.ceil(hh * z)); };
    R('#07060d', -3, -12, 6, 12); R('#7a5634', -2, -12, 4, 11); R('#07060d', -13, -27, 26, 6); R('#8a6a40', -12, -26, 24, 4);
    R('#07060d', -8, -31, 16, 20); R('#d3bf92', -7, -30, 14, 18); R('#eadbb6', -7, -30, 5, 18);
    R('#9a2f22', -4, -25, 8, 8); R('#eadbb6', -2, -23, 4, 4); R('#9a2f22', -1, -22, 2, 2);
    R('#07060d', -6, -42, 12, 12); R('#d3bf92', -5, -41, 10, 10); R('#eadbb6', -5, -41, 4, 10); R('#5e3f1c', -5, -34, 10, 2);
    if (z > 1) { R('#e8b84a', -6, -46, 2, 5); R('#e8b84a', -1, -48, 2, 7); R('#e8b84a', 4, -46, 2, 5); R('#e8b84a', -6, -43, 12, 2); }
  }
  function ground(w, H) {
    const s = 32;
    k.fillStyle = '#39503a'; k.fillRect(0, 0, w, H);
    for (let j = 0; j < H / s + 1; j++) for (let i = 0; i < w / s + 1; i++) {
      const r = ((i * 73856093 ^ j * 19349663) >>> 0) % 9;
      if (r < 3) { k.fillStyle = ['#3f5940', '#354a37', '#445f43'][r]; k.fillRect(i * s, j * s, s, s); }
      if (r === 5) { k.fillStyle = '#5f7f55'; k.fillRect(i * s + 10, j * s + 16, 2, 6); k.fillRect(i * s + 16, j * s + 14, 2, 8); }
    }
  }
  /** One area as it landed: its shape at its size, fading; the count of foes it hit beside it. Scene px, already scaled. */
  function ring(r, a, top = false) {
    const life = Math.max(0, 1 - a / RING_LIFE), hit = r.hit > 0;
    k.save();
    k.globalAlpha = (0.25 + 0.75 * life) * (top ? 0.9 : 1);
    k.strokeStyle = hit ? '#ffb347' : '#f3ead2'; k.fillStyle = hit ? 'rgba(255,179,71,.16)' : 'rgba(243,234,210,.08)'; k.lineWidth = 2 / fit.z;
    k.setLineDash(hit ? [] : [4 / fit.z, 3 / fit.z]);
    const ang = Math.atan2(r.dy, r.dx);
    k.beginPath();
    if (r.shape === 'cone') { const half = (r.angle / 2) * Math.PI / 180; k.moveTo(r.x, r.y); k.arc(r.x, r.y, r.radius, ang - half, ang + half); k.closePath(); }
    else if (r.shape === 'line') { k.translate(r.x, r.y); k.rotate(ang); k.rect(0, -r.width / 2, r.length, r.width); }
    else k.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
    if (top) k.stroke(); else k.fill();
    k.restore();
  }
  return {
    el: c,
    /** state: the engine's last `state`; view: { cls, look, target, spot }. */
    set(state, view) {
      if (view) V = view;
      S = state;
      for (const p of state ? state.pops : []) {
        if (p.incoming) continue;
        pops.push({ hit: p, age: 0, off: OFF[p.id % 7], row: p.id % 3 });
        if (!p.periodic && !p.summon) swing = 0.25;
      }
      if (pops.length > 16) pops = pops.slice(-16);
      for (const r of state ? state.rings || [] : []) {
        const old = rings.find((x) => x.r.n === r.n);
        if (old) old.r = r;                              // its count of foes hit grows as hits land
        else if (!seen.has(r.n)) { seen.add(r.n); rings.push({ r, age: 0 }); }
      }
      if (rings.length > 8) rings = rings.slice(-8);
    },
    clear(view) { pops = []; swing = 0; S = null; rings = []; seen = new Set(); if (view) V = view; },
    /** Drivers and tests: the rings on screen now. */
    get rings() { return rings.map((x) => ({ ...x.r, age: x.age })); },
    draw(dt, held) {
      const w = c.clientWidth, H = c.clientHeight;
      if (!w || !V) return;
      const d = Math.min(2, window.devicePixelRatio || 1), now = performance.now() / 1000;
      if (c.width !== Math.round(w * d) || c.height !== Math.round(H * d)) { c.width = Math.round(w * d); c.height = Math.round(H * d); }
      k.setTransform(d, 0, 0, d, 0, 0); k.imageSmoothingEnabled = false;
      ground(w, H);
      swing = Math.max(0, swing - dt);
      const place = (S && S.place) || { hero: { x: 0, y: 0 }, foes: [{ x: V.spot === 'far' ? 112 : 24, y: 0, boss: V.target === 'boss' }] };
      fit = fitScene(place, w, H);
      const z = fit.z, X = (x) => fit.ox + x * z, Y = (y) => fit.oy + y * z;
      k.save(); k.translate(fit.ox, fit.oy); k.scale(z, z);
      // zones she put out, then the rings of the last areas
      for (const o of place.objects || []) if (o.radius && !o.pet) { k.strokeStyle = 'rgba(201,166,240,.7)'; k.lineWidth = 1.5 / z; k.setLineDash([3 / z, 3 / z]); k.beginPath(); k.arc(o.x, o.y, o.radius, 0, 7); k.stroke(); k.setLineDash([]); }
      if (!held) for (const x of rings) x.age += dt;
      rings = rings.filter((x) => x.age < RING_LIFE);
      for (const x of rings) ring(x.r, x.age);
      const foes = place.foes.map((f, i) => ({ ...f, i })).sort((a, b) => a.y - b.y), packed = foes.length > 1 ? 0.8 : 1;     // a packed group drawn a size smaller, so each one shows
      for (const f of foes) {
        const big = (f.boss ? 1.25 : 1) * packed;
        shadow(f.x, f.y, 10 * big); dummy(f.x, f.y, big);
        const hp = S && S.foes[f.i], share = hp ? hp.hp / hp.hpMax : 1, bw = (f.boss ? 40 : 24) * packed, ty = f.y - (f.boss ? 50 : 48) * big;
        k.fillStyle = '#07060d'; k.fillRect(f.x - bw / 2 - 1, ty, bw + 2, 5);
        k.fillStyle = share < 0.35 ? '#e07a62' : '#8cc283'; k.fillRect(f.x - bw / 2, ty + 1, bw * share, 3);
      }
      const hero = S && S.hero, cast = hero && hero.cast, hx = place.hero.x, hy = place.hero.y;
      shadow(hx, hy, 9);
      if (hero && hero.dead) k.globalAlpha = 0.45;
      charArt.draw(k, V.cls, V.look || 0, cast ? 'cast' : swing > 0 ? 'attack' : 'idle', 'right', swing > 0 && !cast ? 0.25 - swing : still ? 0 : now, hx, hy);
      k.globalAlpha = 1;
      for (const x of rings) ring(x.r, x.age, true);       // the outline again over the sprites, so a cone under a pack still reads
      if (cast) { k.fillStyle = '#07060d'; k.fillRect(hx - 16, hy + 3, 32, 5); k.fillStyle = '#ffb347'; k.fillRect(hx - 15, hy + 4, 30 * Math.max(0, Math.min(1, 1 - cast.left / Math.max(0.05, cast.total))), 3); }
      let o = 0;
      const f0 = place.foes[0];
      for (const m of S ? S.summons : []) for (let i = 0; i < Math.min(3, m.out); i++, o++) {
        const a = now * 1.4 + o * 2, px = (hx + f0.x) / 2 - 6 - o * 22 + (still ? 0 : Math.sin(a) * 3), py = Math.min(hy, f0.y) - 24 + (still ? 0 : Math.cos(a) * 3);
        oval(px, py, 16, 16, 'rgba(255,244,200,.22)');
        g.iconIn(k, iconOf(m.id), px - 12, py - 12, 24, 24);
      }
      k.restore();
      // how many each ring hit, in screen px so it reads at any size
      k.font = '700 14px RealmRange,Georgia,serif'; k.textAlign = 'center'; k.lineJoin = 'round';
      for (const x of rings) {
        if (!x.r.hurts) continue;                         // a Blessing or a shout: its ring shows its reach, no count
        const r = x.r, at = r.shape === 'circle' ? [r.x, r.y + r.radius] : [r.x + r.dx * (r.radius || r.length) * 0.6, r.y + r.dy * (r.radius || r.length) * 0.6 + 12];
        const t = `${r.hit} hit`, tx = Math.max(24, Math.min(w - 24, X(at[0]))), ty = Math.max(14, Math.min(H - 4, Y(at[1]) + 4));
        k.globalAlpha = Math.max(0.3, 1 - x.age / RING_LIFE);
        k.lineWidth = 4; k.strokeStyle = '#07060d'; k.strokeText(t, tx, ty); k.fillStyle = r.hit ? '#ffb347' : '#f3ead2'; k.fillText(t, tx, ty);
      }
      k.globalAlpha = 1;
      if (!held) for (const f of pops) f.age += dt;
      pops = pops.filter((f) => f.age < 2);
      for (const f of pops) {
        const p = f.hit, at = place.foes[Math.max(0, p.foe)] || f0, big = (at.boss ? 1.25 : 1) * (place.foes.length > 1 ? 0.8 : 1), t = whole(p.dealt) + (p.crit ? '!' : '');
        f.x = X(at.x) + f.off * Math.min(1, z / 2); f.y = Math.max(20 + f.row * 16, Y(at.y - 34 * big) - (still ? 0 : f.age * 22) - f.row * 17);
        k.globalAlpha = Math.min(1, (2 - f.age) * 2);
        k.font = `${p.crit ? '700 24px' : p.periodic ? '600 15px' : '700 18px'} RealmRange,Georgia,serif`;
        k.lineWidth = 4; k.strokeStyle = '#07060d'; k.strokeText(t, f.x, f.y);
        k.fillStyle = p.crit ? '#ffb347' : p.summon ? '#8cc283' : p.periodic ? '#c9a6f0' : '#fff4c8'; k.fillText(t, f.x, f.y);
      }
      k.globalAlpha = 1;
    },
  };
}
