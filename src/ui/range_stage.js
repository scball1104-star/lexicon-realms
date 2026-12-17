// The training range's drawn stage (BACKLOG 167): the hero, the target dummies, what is out, and the damage numbers. A
// picture of the engine's `state` messages, nothing more. It uses art the game already loaded; tap a number for its math.
import { h, whole } from './range_parts.js';

const OFF = [-34, 6, 36, -12, 24, -40, 14];
const PACK = [[0, 0], [-28, 14], [26, 12], [-15, -18], [18, -16]];

export function createStage({ g, charArt, onPick, iconOf }) {
  const c = h('canvas', { class: 'stage', role: 'img', 'aria-label': 'Your hero and the target. The last hits are also listed below.' });
  const k = c.getContext('2d');
  let pops = [], swing = 0, S = null, V = null;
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
  const spot = (i, x, y) => { const p = PACK[i] || PACK[0]; return [x + p[0], y + p[1]]; };
  function ground(w, H, z) {
    const s = 16 * z;
    k.fillStyle = '#39503a'; k.fillRect(0, 0, w, H);
    for (let j = 0; j < H / s + 1; j++) for (let i = 0; i < w / s + 1; i++) {
      const r = ((i * 73856093 ^ j * 19349663) >>> 0) % 9;
      if (r < 3) { k.fillStyle = ['#3f5940', '#354a37', '#445f43'][r]; k.fillRect(Math.round(i * s), Math.round(j * s), Math.ceil(s), Math.ceil(s)); }
      if (r === 5) { k.fillStyle = '#5f7f55'; k.fillRect(i * s + 5 * z, j * s + 8 * z, z, 3 * z); k.fillRect(i * s + 8 * z, j * s + 7 * z, z, 4 * z); }
    }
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
    },
    clear(view) { pops = []; swing = 0; S = null; if (view) V = view; },
    draw(dt, held) {
      const w = c.clientWidth, H = c.clientHeight;
      if (!w || !V) return;
      const d = Math.min(2, window.devicePixelRatio || 1), now = performance.now() / 1000, z = H > 170 ? 2.2 : 1.8;
      if (c.width !== Math.round(w * d) || c.height !== Math.round(H * d)) { c.width = Math.round(w * d); c.height = Math.round(H * d); }
      k.setTransform(d, 0, 0, d, 0, 0); k.imageSmoothingEnabled = false;
      ground(w, H, z);
      swing = Math.max(0, swing - dt);
      k.save(); k.scale(z, z);
      const n = V.target === 'pack' ? 5 : 1, boss = V.target === 'boss', big = boss ? 1.25 : 1, fy = H / z * 0.8, fx = w / z * 0.64;
      const hx = V.spot === 'far' ? Math.max(18, fx - 110) : fx - (boss ? 42 : n > 1 ? 54 : 32);
      oval(fx, fy, 52, 16, 'rgba(211,191,146,.22)');
      for (const [i, x, y] of Array.from({ length: n }, (_, j) => [j, ...spot(j, fx, fy)]).sort((a, b) => a[2] - b[2])) {
        shadow(x, y, 10 * big); dummy(x, y, big);
        const f = S && S.foes[i], share = f ? f.hp / f.hpMax : 1, bw = boss ? 40 : 24, ty = y - (boss ? 50 : 48) * big;
        k.fillStyle = '#07060d'; k.fillRect(x - bw / 2 - 1, ty, bw + 2, 5);
        k.fillStyle = share < 0.35 ? '#e07a62' : '#8cc283'; k.fillRect(x - bw / 2, ty + 1, bw * share, 3);
      }
      const hero = S && S.hero, cast = hero && hero.cast;
      shadow(hx, fy, 9);
      if (hero && hero.dead) k.globalAlpha = 0.45;
      charArt.draw(k, V.cls, V.look || 0, cast ? 'cast' : swing > 0 ? 'attack' : 'idle', 'right', swing > 0 && !cast ? 0.25 - swing : still ? 0 : now, hx, fy);
      k.globalAlpha = 1;
      if (cast) { k.fillStyle = '#07060d'; k.fillRect(hx - 16, fy + 3, 32, 5); k.fillStyle = '#ffb347'; k.fillRect(hx - 15, fy + 4, 30 * Math.max(0, Math.min(1, 1 - cast.left / Math.max(0.05, cast.total))), 3); }
      let o = 0;
      for (const m of S ? S.summons : []) for (let i = 0; i < Math.min(3, m.out); i++, o++) {
        const a = now * 1.4 + o * 2, px = (hx + fx) / 2 - 6 - o * 22 + (still ? 0 : Math.sin(a) * 3), py = fy - 24 + (still ? 0 : Math.cos(a) * 3);
        oval(px, py, 16, 16, 'rgba(255,244,200,.22)');
        g.iconIn(k, iconOf(m.id), px - 12, py - 12, 24, 24);
      }
      k.restore();
      if (!held) for (const f of pops) f.age += dt;
      pops = pops.filter((f) => f.age < 2);
      k.textAlign = 'center'; k.lineJoin = 'round';
      for (const f of pops) {
        const p = f.hit, [x, y] = spot(n > 1 ? Math.max(0, p.foe) : 0, fx, fy), t = whole(p.dealt) + (p.crit ? '!' : '');
        f.x = x * z + f.off; f.y = Math.max(20 + f.row * 16, (y - 34 * big) * z - (still ? 0 : f.age * 22) - f.row * 17);
        k.globalAlpha = Math.min(1, (2 - f.age) * 2);
        k.font = `${p.crit ? '700 24px' : p.periodic ? '600 15px' : '700 18px'} RealmRange,Georgia,serif`;
        k.lineWidth = 4; k.strokeStyle = '#07060d'; k.strokeText(t, f.x, f.y);
        k.fillStyle = p.crit ? '#ffb347' : p.summon ? '#8cc283' : p.periodic ? '#c9a6f0' : '#fff4c8'; k.fillText(t, f.x, f.y);
      }
      k.globalAlpha = 1;
    },
  };
}
