// Grand tome ornaments (hudgrand): smooth vector art from the approved prototype (D:\LQOnline\hudproto, our own
// work), as SVG strings rasterized once per device size into canvases. Text is never inside an SVG (an SVG image cannot
// use the page's web fonts): letters are drawn by the painter with the canvas.
//
//   art.get(name, px, [variant]) -> a canvas px x px (or w x h for wide pieces), or null until it has loaded
//   art.version                  goes up each time a piece arrives (the painter's chrome caches key on it)

const DEFS = '<defs>'
  + '<linearGradient id="gGold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff1b8"/><stop offset=".4" stop-color="#e2b85a"/><stop offset=".55" stop-color="#8d6420"/><stop offset=".75" stop-color="#c99a3e"/><stop offset="1" stop-color="#f5d987"/></linearGradient>'
  + '<linearGradient id="gGoldH" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff1b8"/><stop offset=".35" stop-color="#d9ad4e"/><stop offset=".6" stop-color="#7a5418"/><stop offset="1" stop-color="#f0cf7a"/></linearGradient>'
  + '<radialGradient id="vig" cx=".5" cy=".5" r=".72"><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".7"/></radialGradient>'
  + '<filter id="gsh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="2" stdDeviation="1.6" flood-color="#000" flood-opacity=".85"/></filter>'
  + '</defs>';
const svg = (vb, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${DEFS}${body}</svg>`;

function corner() {
  return svg('0 0 200 200', '<g fill="none" stroke="url(#gGoldH)" stroke-linecap="round">'
    + '<path d="M8 196 V46 Q8 8 46 8 H196" stroke-width="4"/><path d="M18 186 V54 Q18 18 54 18 H186" stroke-width="1.4"/>'
    + '<path d="M46 8 C52 30 34 42 46 58 C58 74 84 62 78 44 C74 32 60 36 64 46" stroke-width="2.6"/>'
    + '<path d="M8 46 C30 52 42 34 58 46 C74 58 62 84 44 78 C32 74 36 60 46 64" stroke-width="2.6"/>'
    + '<path d="M64 46 C80 50 96 40 112 30 C122 24 132 26 140 18" stroke-width="1.8"/><path d="M46 64 C50 80 40 96 30 112 C24 122 26 132 18 140" stroke-width="1.8"/></g>'
    + '<g fill="url(#gGold)" stroke="#3a2406" stroke-width=".8"><path d="M112 30 c6 -10 16 -10 20 -4 c-8 2 -14 6 -20 4z"/><path d="M30 112 c-10 6 -10 16 -4 20 c2 -8 6 -14 4 -20z"/>'
    + '<path d="M88 38 c2 -8 10 -10 14 -6 c-6 2 -10 4 -14 6z"/><path d="M38 88 c-8 2 -10 10 -6 14 c2 -6 4 -10 6 -14z"/></g>'
    + '<circle cx="18" cy="18" r="11" fill="url(#gGold)" stroke="#3a2406"/><circle cx="18" cy="18" r="6" fill="#a8141c" stroke="#3a0606"/><circle cx="16" cy="16" r="2" fill="#fff" opacity=".7"/>'
    + '<circle cx="140" cy="18" r="4" fill="#1f3d8a" stroke="url(#gGold)" stroke-width="2"/><circle cx="18" cy="140" r="4" fill="#1f3d8a" stroke="url(#gGold)" stroke-width="2"/>');
}
function orbRim() {
  let studs = '';
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4 - Math.PI / 2, x = 98 + Math.cos(a) * 88, y = 98 + Math.sin(a) * 88;
    studs += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${i % 2 ? 4 : 6}" fill="url(#gGold)" stroke="#3a2406" stroke-width="1"/>`;
  }
  return svg('0 0 196 196', '<circle cx="98" cy="98" r="86" fill="none" stroke="#2a1406" stroke-width="16"/>'
    + '<circle cx="98" cy="98" r="86" fill="none" stroke="url(#gGoldH)" stroke-width="12"/><circle cx="98" cy="98" r="79" fill="none" stroke="#3a2406" stroke-width="1.5"/>'
    + '<circle cx="98" cy="98" r="92" fill="none" stroke="#3a2406" stroke-width="1.5"/>'
    + '<g fill="none" stroke="url(#gGold)" stroke-width="2.4" stroke-linecap="round"><path d="M60 182 C70 172 84 176 98 186 C112 176 126 172 136 182"/><path d="M74 190 C84 184 92 188 98 194 C104 188 112 184 122 190"/></g>'
    + studs + '<path d="M98 2 l7 10 l-7 8 l-7 -8 z" fill="#a8141c" stroke="url(#gGold)" stroke-width="2"/>');
}
function mmRim() {
  let lf = '';
  for (let i = 0; i < 4; i++) lf += `<g transform="rotate(${i * 90 + 45} 118 118)"><path d="M118 6 c6 6 6 12 0 16 c-6 -4 -6 -10 0 -16z" fill="url(#gGold)" stroke="#3a2406"/></g>`;
  return svg('0 0 236 236', '<circle cx="118" cy="118" r="104" fill="none" stroke="#2a1406" stroke-width="18"/>'
    + '<circle cx="118" cy="118" r="104" fill="none" stroke="url(#gGoldH)" stroke-width="13"/><circle cx="118" cy="118" r="97" fill="none" stroke="#3a2406" stroke-width="1.5"/>'
    + '<circle cx="118" cy="118" r="111" fill="none" stroke="#3a2406" stroke-width="1.5"/>' + lf
    + '<g transform="translate(118 10)"><path d="M0 -8 L6 4 L0 12 L-6 4 Z" fill="#a8141c" stroke="url(#gGold)" stroke-width="2"/></g>');
}
const TINT = { blue: ['#2c4fa8', '#0f1f52'], green: ['#2f7a3a', '#0e2e14'], red: ['#8a1c1c', '#3a0606'], violet: ['#5a2ca8', '#1e0f52'], teal: ['#1f6e7a', '#0a2a30'],
  amber: ['#a8742c', '#3a2406'], grey: ['#5a5a66', '#1e1e26'] };
/** The illuminated initial's ground (no letter: the painter letters it): square (rounded) or round. */
function initialBg(tint = 'blue', round = false) {
  const [a, b] = TINT[tint] || TINT.blue;
  const clip = round ? '<clipPath id="pc"><circle cx="50" cy="50" r="46"/></clipPath>' : '<clipPath id="pc"><rect x="4" y="4" width="92" height="92" rx="6"/></clipPath>';
  return svg('0 0 100 100', `<defs>${clip}<radialGradient id="pg" cx=".4" cy=".35" r=".8"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></radialGradient></defs>`
    + '<g clip-path="url(#pc)"><rect width="100" height="100" fill="url(#pg)"/>'
    + '<g fill="none" stroke="#e9c873" stroke-opacity=".55" stroke-width="1.6"><path d="M8 88 C20 70 10 56 26 46 C38 38 30 22 46 14"/><path d="M92 12 C80 30 90 44 74 54 C62 62 70 78 54 86"/></g>'
    + '<g fill="#e9c873" fill-opacity=".6"><circle cx="26" cy="46" r="3"/><circle cx="74" cy="54" r="3"/><path d="M46 14 c4 -4 8 -2 8 2 c-4 2 -6 2 -8 -2z"/><path d="M54 86 c-4 4 -8 2 -8 -2 c4 -2 6 -2 8 2z"/></g>'
    + '<rect width="100" height="100" fill="url(#vig)"/></g>'
    + (round ? '<circle cx="50" cy="50" r="46" fill="none" stroke="url(#gGoldH)" stroke-width="5"/>'
      : '<rect x="4" y="4" width="92" height="92" rx="6" fill="none" stroke="url(#gGoldH)" stroke-width="5"/><rect x="9" y="9" width="82" height="82" rx="3" fill="none" stroke="#2a1406" stroke-width="1"/>'));
}
const EYE = { cyan: ['#7affff', '#18a8c0', '#062030', '#9ff'], amber: ['#fff07a', '#e0a018', '#3a2006', '#ffe9a0'], red: ['#ffb08a', '#e0301c', '#3a0806', '#ffb0a0'],
  green: ['#c8ff8a', '#40b02c', '#0a2a06', '#cfffb0'], violet: ['#f0c0ff', '#9a40e0', '#200a40', '#e0b0ff'] };
function foeEye(kind = 'cyan') {
  const [c0, c1, c2, hi] = EYE[kind] || EYE.cyan;
  return svg('0 0 100 100', `<defs><clipPath id="fc"><circle cx="50" cy="50" r="46"/></clipPath><radialGradient id="fe" cx=".5" cy=".5" r=".6"><stop offset="0" stop-color="${c0}"/><stop offset=".25" stop-color="${c1}"/><stop offset=".7" stop-color="${c2}"/><stop offset="1" stop-color="#02080e"/></radialGradient></defs>`
    + '<g clip-path="url(#fc)"><rect width="100" height="100" fill="#0a0c14"/>'
    + '<path d="M0 64 C20 52 30 70 50 60 C70 50 80 70 100 58 V100 H0 Z" fill="#101a2a"/>'
    + '<g fill="#1a2a3c" stroke="#3a5a74" stroke-width="1"><path d="M10 40 L30 30 L26 44 Z"/><path d="M90 40 L70 30 L74 44 Z"/></g>'
    + '<path d="M18 50 C30 34 70 34 82 50 C70 66 30 66 18 50 Z" fill="url(#fe)" stroke="#0a0a10" stroke-width="2"/>'
    + `<ellipse cx="50" cy="50" rx="5" ry="13" fill="#02040a"/><ellipse cx="50" cy="50" rx="22" ry="9" fill="none" stroke="${hi}" stroke-opacity=".35"/>`
    + '<circle cx="44" cy="45" r="3" fill="#fff" opacity=".85"/><rect width="100" height="100" fill="url(#vig)"/></g>'
    + '<circle cx="50" cy="50" r="46" fill="none" stroke="url(#gGoldH)" stroke-width="5"/>');
}
const MICRO = {
  character: '<circle cx="12" cy="7" r="4.2"/><path d="M3.5 21c.8-5 4.2-7.5 8.5-7.5s7.7 2.5 8.5 7.5z"/>',
  quests: '<path d="M2 5c3.5-1.5 7-1 10 1 3-2 6.5-2.5 10-1v14c-3.5-1.5-7-1-10 1-3-2-6.5-2.5-10-1z"/>',
  bags: '<path d="M8 7V6a4 4 0 0 1 8 0v1h3l1 14H4L5 7zm2 0h4V6a2 2 0 0 0-4 0z"/>',
  map: '<path d="M2 5l6-2 8 3 6-2v15l-6 2-8-3-6 2zm7 0v13l6 2V7z"/>',
  menu: '<path d="M10 2h4l.6 2.6 2.2 1 2.3-1.4 2.8 2.8-1.4 2.3 1 2.2L24 12v0l-2.5.5-1 2.2 1.4 2.3-2.8 2.8-2.3-1.4-2.2 1L14 22h-4l-.6-2.6-2.2-1-2.3 1.4-2.8-2.8 1.4-2.3-1-2.2L0 12l2.5-.6 1-2.2L2.1 6.9l2.8-2.8 2.3 1.4 2.2-1zm2 6a4 4 0 1 0 0 8 4 4 0 0 0 0-8z"/>',
  talents: '<path d="M12 1.5l2.9 6.6 7.1.6-5.4 4.7 1.6 7-6.2-3.7-6.2 3.7 1.6-7L2 8.7l7.1-.6z"/>',
  help: '<path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1.2 15.6h-2.4v-2.4h2.4zm2.3-7.4c-.5.8-1.3 1.3-2 1.8-.4.3-.5.6-.5 1.2v.6h-2.3v-.8c0-1.1.4-1.8 1.2-2.4.7-.5 1.6-1 1.6-2 0-.8-.7-1.4-1.6-1.4-1 0-1.6.6-1.7 1.6H7.9c.1-2.3 1.8-3.7 4.1-3.7 2.3 0 3.9 1.3 3.9 3.2 0 .7-.1 1.3-.4 1.9z"/>',
  chat: '<path d="M3 4h18v12H9l-5 4v-4H3z"/>',
  tray: '<path d="M3 5h18v2.6H3zm0 5.7h18v2.6H3zm0 5.7h18V19H3z"/>',
  attack: '<g transform="rotate(45 12 12)"><path d="M12 1.5 L13.7 4.1 L13.3 15.4 L10.7 15.4 L10.3 4.1 Z"/><path d="M7.1 15 h9.8 a.8.8 0 0 1 0 2.3 h-9.8 a.8.8 0 0 1 0-2.3z"/><rect x="11" y="17.2" width="2" height="3.7" rx=".6"/><circle cx="12" cy="21.9" r="1.4"/></g>',
  interact: '<path d="M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm3 5.2a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm5 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm5 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z"/>',
  next_target: '<path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2.4a7.6 7.6 0 1 1 0 15.2 7.6 7.6 0 0 1 0-15.2zM11 6v3.4h2V6zm0 8.6V18h2v-3.4zM6 11v2h3.4v-2zm8.6 0v2H18v-2z"/>',
  mount: '<path d="M12 3a8 8 0 0 0-8 8v7.5a1.5 1.5 0 0 0 3 0V11a5 5 0 0 1 10 0v7.5a1.5 1.5 0 0 0 3 0V11a8 8 0 0 0-8-8zM6 9.6h1.6v1.6H6zm10.4 0H18v1.6h-1.6zM5.6 14h1.6v1.6H5.6zm11.2 0h1.6v1.6h-1.6z"/>',
  prof_book: '<path d="M5 3h12a2 2 0 0 1 2 2v15a1 1 0 0 1-1 1H6a3 3 0 0 1-3-3V5a2 2 0 0 1 2-2zm1 15.2a1 1 0 0 0 0 1.8h11v-1.8zM8 6v6l2-1.4L12 12V6z"/>',
  glyph_book: '<path d="M12 2l8 5v10l-8 5-8-5V7zm0 4.2L8.7 15h1.9l.7-2h1.4l.7 2h1.9zm0 3.6l.5 1.6h-1z"/>',
  prof_track: '<path d="M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3z"/>',
  // peydoor: Dash (a running chevron with speed lines) and Leave (an arched door with the arrow going out)
  dash: '<path d="M11 5l7 7-7 7-2.1-2.1 4.9-4.9-4.9-4.9z"/><path d="M2 7.5h6.5v2.2H2zm1.5 3.4h5.5v2.2H3.5zM2 14.3h6.5v2.2H2z"/><path d="M16 5l7 7-7 7-1.6-1.6 5.4-5.4-5.4-5.4z" opacity=".55"/>',
  leave: '<path d="M4 21V8a6 6 0 0 1 12 0v4h-2.4V8a3.6 3.6 0 0 0-7.2 0v10.6h7.2V17H16v4zm5.2-8.2a1.1 1.1 0 1 1 0 2.2 1.1 1.1 0 0 1 0-2.2z"/><path d="M15.5 9.5l5 4.5-5 4.5v-3.1H11v-2.8h4.5z"/>',
};
function micro(name, fill = '#f3d68a') {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g fill="${fill}">${MICRO[name] || MICRO.menu}</g></svg>`;
}
const BUILD = { corner, orbRim, mmRim, initialBg, foeEye, micro };

export function createTomeArt() {
  const src = new Map();       // key -> { img, ok }
  const out = new Map();       // key|w|h -> canvas
  let version = 0, pending = 0;
  const canImg = typeof Image !== 'undefined' && typeof document !== 'undefined';
  // the version goes up once a batch of pieces has arrived (not per piece): every chrome cache keyed on it rebuilds
  // once, not twenty times in the first seconds
  const settle = () => { pending--; if (pending <= 0) { pending = 0; version++; } };
  function image(key, text) {
    let e = src.get(key);
    if (e) return e;
    e = { img: null, ok: false };
    src.set(key, e);
    if (!canImg) return e;
    const im = new Image();
    pending++;
    im.onload = () => { e.ok = true; settle(); };
    im.onerror = () => { e.ok = false; settle(); };
    im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text);
    e.img = im;
    return e;
  }
  return {
    get version() { return version; },
    get pending() { return pending; },
    /** Ask for pieces ahead (so they arrive as one batch): [[name, ...args], ...]. */
    preload(list) { for (const [name, ...args] of list) image(`${name}|${args.join('|')}`, BUILD[name](...args)); },
    /** name: corner | orbRim | mmRim | initialBg | foeEye | micro; args go to the builder; w, h in device px. */
    get(name, w, h = w, ...args) {
      w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
      const key = `${name}|${args.join('|')}`;
      const ok = `${key}|${w}|${h}`;
      const have = out.get(ok);
      if (have) return have;
      const e = image(key, BUILD[name](...args));
      if (!e.ok) return null;
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const g = c.getContext('2d');
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      g.drawImage(e.img, 0, 0, w, h);
      if (out.size > 400) out.clear();
      out.set(ok, c);
      return c;
    },
  };
}
export const TOME_TINTS = Object.keys(TINT);
