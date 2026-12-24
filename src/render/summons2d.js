// The heroes' summons in the 2D view (playtest 12/22): a sandy falcon, an ink hound, a light spirit. They were the
// owner's ink silhouette. Small procedural pixel sprites, cached; whole pixels, like the rest of objects.js.
//
//   summonItem(e, x, y, now, owner) -> one y-sorted draw item for a summon_* sprite, or null
const ART = {
  // o outline, b back, p pale, d dark, g gold, e eye, w glow, v violet
  hound: ['..........oo...', '.o.......obbo..', 'ob......obbebo.', 'obo....obbbbbbo', '.obooooobbbboo.', '..obbbbbbbbo...', '..obbbbbbbbo...', '..oboooobobo...', '..ob.ob.ob.ob..', '..oo.oo.oo.oo..'],
  light: ['...ooo...', '..owwwo..', '..wpwpw..', '..owwwo..', '.owwwwwo.', 'owowwwowo', '..owwwo..', '..owwwo..', '...owo...', '....o....'],
  up: ['.do.......od.', '.dbo.....obd.', '..dbo...obd..', '...dbboobbd..', '....dbbbd....', '.....bpb.....', '.....pgp.....'],
  mid: ['.............', '.............', 'ddo...o...odd', '.dbbbbbbbbbd.', '...obbpbbo...', '.....pgp.....', '......d......'],
  down: ['.............', '......b......', '....obbbo....', '...dbbpbbd...', '..dbo.g.obd..', '.dbo.....obd.', '.do.......od.'],
};
const INK = {
  bird: { o: '#3a2616', b: '#c08a48', p: '#ecdcb8', d: '#4a3220', g: '#f0b428' },
  hound: { o: '#0c0620', b: '#3a2878', e: '#e0c8ff' },
  light: { o: '#ffb84a', w: '#fff1b8', p: '#5a3a10' },
};
const cache = new Map();
function art(name, pal, flip) {
  const key = name + flip;
  if (cache.has(key)) return cache.get(key);
  const rows = ART[name], w = Math.max(...rows.map((r) => r.length)), c = document.createElement('canvas');
  c.width = w; c.height = rows.length;
  const g = c.getContext('2d');
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (INK[pal][ch]) { g.fillStyle = INK[pal][ch]; g.fillRect(flip ? w - 1 - x : x, y, 1, 1); } }));
  cache.set(key, c);
  return c;
}
export function summonItem(e, x, y, now) {
  const kind = /^summon_(kestrel|hound|light)$/.exec(e.sprite || '');
  if (!kind) return null;
  const ix = Math.round(x), iy = Math.round(y), flip = e.dir === 'left';
  return { sortY: iy, draw(g, cam) {
    const sx = ix - cam.x, sy = iy - cam.y;
    g.fillStyle = 'rgba(10,8,20,0.35)'; g.fillRect(sx - 3, sy - 1, 7, 2);
    if (kind[1] === 'kestrel') {
      const f = ['up', 'mid', 'down', 'mid'][Math.floor(now * (e.moving ? 11 : 7) + e.id) % 4];
      g.drawImage(art(f, 'bird', false), sx - 6, sy - 26 + Math.round(Math.sin(now * 2 + e.id)));
    } else if (kind[1] === 'hound') g.drawImage(art('hound', 'hound', flip), sx - 7, sy - 10 - (e.moving && Math.floor(now * 8) % 2 ? 1 : 0));
    else {
      g.globalAlpha = 0.25; g.fillStyle = '#ffd070'; g.beginPath(); g.arc(sx, sy - 13, 9, 0, 7); g.fill(); g.globalAlpha = 1;
      g.drawImage(art('light', 'light', false), sx - 4, sy - 18 + Math.round(Math.sin(now * 2.2 + e.id)));
    }
  } };
}
