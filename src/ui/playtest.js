// Scott's playtest card (plan_to_v1 Phase 0 item 6, playtest lane 2026-11-28). After 20+ minutes of real play in this
// page session (own hero in the world, the tab in front, not idle; the title, a watcher's view and a hidden tab never
// count) the game offers a one-tap card: Fun, Clarity, Looks and Speed from 1 to 5, and one free line. Cards are kept
// ONLY on this device, in their own localStorage key (never in the hero save). "Copy my notes" puts every card on the
// clipboard as plain text. Nothing here makes a network call. Player-facing text: plain words, no em dashes.
//
// The card never interrupts combat: it waits until the hero has been out of combat for CALM_MS, with no window or
// dialog open, and if a fight starts while it is open it steps aside and comes back when the fight is over. "Not now"
// (or Escape) closes it, and it is not offered again in the same session. Options, "Playtest notes", reaches it any time.
//
//   const pt = createPlaytest({ storage, hero: () => ({ level, cls, zone }), metrics: () => ({ touch, big }) })
//   pt.frame(nowMs, { playing, inCombat, busy })   once a frame in the world (ui.js draw)
//   pt.openCard({ from })   pt.openNotes()   pt.close()   pt.isOpen   pt.clock   pt.cards()
//
// The layout is computed here in CSS px (cardLayout, notesLayout) and placed with absolute positions, so the unit
// tests check exactly what the page draws (qa/tests/playtest.test.mjs).

export const PLAYTEST_KEY = 'lexicon_realms.playtestNotes';
export const OFFER_MIN = 20;              // minutes of real play before the card is offered
export const IDLE_MS = 3 * 60 * 1000;     // no key, click or touch for this long: the clock stops (away from the keys)
export const MAX_STEP_MS = 1000;          // one frame never adds more than this (a sleeping laptop, a stalled tab)
export const CALM_MS = 5000;              // out of combat this long before the card shows
export const MAX_CARDS = 200;             // the oldest cards drop off past this
export const LINE_MAX = 200;              // the free line's length

export const QUESTIONS = [
  { id: 'fun', label: 'Fun', hint: 'Is it fun to play?' },
  { id: 'clarity', label: 'Clarity', hint: 'Is it clear what to do and where to go?' },
  { id: 'looks', label: 'Looks', hint: 'Does it look good?' },
  { id: 'speed', label: 'Speed', hint: 'Does it run smoothly, without stutters or waits?' },
];

/** The exact words on the card and the notes panel (drafts for Scott, docs: D:\LQOnline\roadmap\done\playtest.md). */
export const WORDS = {
  cardTitle: 'How is the game going?',
  cardSub: (min) => `You have played ${min} ${min === 1 ? 'minute' : 'minutes'}. Tap 1 (poor) to 5 (great). Kept on this device only.`,
  linePlaceholder: 'One line, anything you noticed (optional)',
  save: 'Save',
  later: 'Not now',
  needOne: 'Tap at least one number, or write a line.',
  saved: 'Saved on this device. Options, Playtest notes copies them.',
  notesTitle: 'Playtest notes',
  notesSub: (n) => (n ? `${n} ${n === 1 ? 'note' : 'notes'} saved on this device. Nothing is sent anywhere. Copy my notes puts them on your clipboard to paste into a message.`
    : 'No notes yet. Rate now adds one. Nothing is sent anywhere.'),
  empty: 'No notes yet.',
  rate: 'Rate now',
  copy: 'Copy my notes',
  close: 'Close',
  copied: (n) => `Copied ${n} ${n === 1 ? 'note' : 'notes'}. Paste them into a message.`,
  copyFail: 'Copy did not work here. Press and hold the text, choose Select All, then Copy.',
  storeFail: 'This device would not save the note (storage is full or blocked).',
};

// ---------------------------------------------------------------- the play clock

/** Real play time for this page session. tick() returns true on the one frame the card should be offered. */
export function createPlayClock({ offerMin = OFFER_MIN, idleMs = IDLE_MS, maxStepMs = MAX_STEP_MS, calmMs = CALM_MS } = {}) {
  let playedMs = 0, lastT = null, lastInput = null, calmSince = null, offered = false;
  return {
    get playedMs() { return playedMs; },
    get minutes() { return Math.floor(playedMs / 60000); },
    get offered() { return offered; },
    /** A key, click or touch (the idle check). */
    input(nowMs) { lastInput = nowMs; },
    /** Drivers and tests: add play time directly. */
    addPlayed(ms) { playedMs += Math.max(0, ms); },
    /** The card was shown or dismissed: never offered again this session. */
    markOffered() { offered = true; },
    /** One frame. playing: this client's own hero is in the world (not the title, not a watcher). busy: a window,
     *  dialog or panel is open. */
    tick(nowMs, { playing = false, inCombat = false, busy = false } = {}) {
      const dt = lastT == null ? 0 : Math.min(maxStepMs, Math.max(0, nowMs - lastT));
      lastT = nowMs;
      if (lastInput == null) lastInput = nowMs;              // the session's first frame counts as activity
      if (playing && nowMs - lastInput <= idleMs) playedMs += dt;
      if (!playing || inCombat) calmSince = null;
      else if (calmSince == null) calmSince = nowMs;
      return !offered && playing && !inCombat && !busy && playedMs >= offerMin * 60000 && calmSince != null && nowMs - calmSince >= calmMs;
    },
  };
}

// ---------------------------------------------------------------- storage (its own key, never the hero save)

const rating = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 1 && n <= 5 ? n : null; };
const oneLine = (s) => String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, LINE_MAX);

/** A card as stored: ratings 1 to 5 or null, one line of text, the play facts. */
export function cleanCard(c = {}) {
  const out = { at: Number(c.at) || 0, min: Math.max(0, Math.floor(Number(c.min) || 0)), level: Math.max(0, Math.floor(Number(c.level) || 0)),
    cls: oneLine(c.cls).slice(0, 40), zone: oneLine(c.zone).slice(0, 60) };
  for (const q of QUESTIONS) out[q.id] = rating(c[q.id]);
  out.line = oneLine(c.line);
  return out;
}
export const hasAnswer = (c) => QUESTIONS.some((q) => c[q.id] != null) || !!oneLine(c.line);

export function loadCards(storage) {
  try {
    const raw = storage && storage.getItem(PLAYTEST_KEY);
    if (!raw) return [];
    const j = JSON.parse(raw);
    const list = Array.isArray(j) ? j : j && Array.isArray(j.cards) ? j.cards : [];
    return list.filter((c) => c && typeof c === 'object').map(cleanCard);
  } catch { return []; }
}

/** Adds a card; returns { ok, cards }. ok false: nothing to save, or the device refused the write. */
export function addCard(storage, card) {
  const c = cleanCard(card);
  const cards = loadCards(storage);
  if (!hasAnswer(c)) return { ok: false, cards, why: 'empty' };
  cards.push(c);
  while (cards.length > MAX_CARDS) cards.shift();
  try { storage.setItem(PLAYTEST_KEY, JSON.stringify({ v: 1, cards })); } catch { return { ok: false, cards: loadCards(storage), why: 'storage' }; }
  return { ok: true, cards };
}

// ---------------------------------------------------------------- the copied text

export function whenText(ms) {
  if (!ms) return 'an unknown day';
  const d = new Date(ms);
  return `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}, ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
}

/** Every card as plain text, oldest first: date, minutes played, level, class, zone, the four ratings, the line. */
export function notesText(cards) {
  const list = (cards || []).map(cleanCard);
  if (!list.length) return 'Lexicon Realms playtest notes: none yet.';
  const out = [`Lexicon Realms playtest notes (${list.length})`, ''];
  list.forEach((c, i) => {
    const hero = [c.level ? `level ${c.level}` : '', c.cls].filter(Boolean).join(' ');
    out.push(`${i + 1}. ${whenText(c.at)}, ${c.min} min played${hero ? `, ${hero}` : ''}${c.zone ? `, ${c.zone}` : ''}`);
    out.push(`   ${QUESTIONS.map((q) => `${q.label} ${c[q.id] == null ? '-' : c[q.id]}`).join(', ')}`);
    if (c.line) out.push(`   "${c.line}"`);
  });
  return out.join('\n');
}

// ---------------------------------------------------------------- layout (CSS px; tested)

const MARGIN = 8, PAD = 12, GAP = 6;
const fontPx = (big) => (big ? 18 : 15);
const lineH = (big) => Math.round(fontPx(big) * 1.35);
const hitH = (touch, big) => (touch ? (big ? 46 : 44) : (big ? 34 : 30));
/** Lines a paragraph needs at this width (a generous average glyph width, so the estimate errs tall). */
export function linesFor(text, width, big) { return Math.max(1, Math.ceil((String(text).length * fontPx(big) * 0.6) / Math.max(40, width))); }

/** The rating card: the box and every control's rect, in CSS px. cols 1 (stacked rows) or 2 (two rows of two) when
 *  the window is short (a phone held sideways). scroll true only when even that does not fit (never at the tested sizes). */
export function cardLayout(vw, vh, { big = false, touch = false, min = 20 } = {}) {
  const hit = hitH(touch, big), lh = lineH(big);
  const availW = vw - 2 * MARGIN, availH = vh - 2 * MARGIN;
  const tries = [];
  for (const cols of [1, 2]) {
    const w = Math.max(200, Math.min(availW, cols === 1 ? (big ? 500 : 440) : (big ? 680 : 620)));
    const inner = w - 2 * PAD;
    const subLines = linesFor(WORDS.cardSub(min), inner, big);
    const ratingRows = Math.ceil(QUESTIONS.length / cols);
    const h = PAD + lh + 4 + subLines * lh + GAP + ratingRows * (hit + GAP) + hit + GAP + hit + GAP + lh + PAD;
    tries.push({ cols, w, h, inner, subLines, ratingRows, fits: h <= availH && w <= availW });
  }
  const pick = tries.find((t) => t.fits) || tries.slice().sort((a, b) => a.h - b.h)[0];
  const { cols, inner, subLines } = pick;
  const w = pick.w, h = Math.min(pick.h, availH);
  const box = { x: Math.floor((vw - w) / 2), y: Math.max(MARGIN, Math.floor((vh - h) / 2)), w, h };
  const X = box.x + PAD;
  let y = box.y + PAD;
  const title = { x: X, y, w: inner, h: lh + 4 }; y += lh + 4;
  const sub = { x: X, y, w: inner, h: subLines * lh }; y += subLines * lh + GAP;
  const colGap = 12, colW = Math.floor((inner - (cols - 1) * colGap) / cols);
  const labelW = cols === 1 ? (big ? 92 : 76) : (big ? 74 : 64);
  const bgap = cols === 1 ? 6 : 4;
  const bw = Math.floor((colW - labelW - 4 * bgap) / 5);
  const rows = QUESTIONS.map((q, i) => {
    const c = i % cols, r = Math.floor(i / cols);
    const cx = X + c * (colW + colGap), ry = y + r * (hit + GAP);
    return { id: q.id, label: { x: cx, y: ry, w: labelW - 4, h: hit }, btns: [0, 1, 2, 3, 4].map((k) => ({ x: cx + labelW + k * (bw + bgap), y: ry, w: bw, h: hit })) };
  });
  y += pick.ratingRows * (hit + GAP);
  const input = { x: X, y, w: inner, h: hit }; y += hit + GAP;
  const bwBtn = Math.min(160, Math.floor((inner - GAP) / 2));
  const save = { x: X, y, w: bwBtn, h: hit };
  const later = { x: X + bwBtn + GAP, y, w: bwBtn, h: hit }; y += hit + GAP;
  const status = { x: X, y, w: inner, h: lh };
  return { box, title, sub, rows, input, save, later, status, cols, scroll: !pick.fits, font: fontPx(big), lh, hit };
}

/** The Options panel: the notes as text, Rate now, Copy my notes, Close. */
export function notesLayout(vw, vh, { big = false, touch = false, count = 0 } = {}) {
  const hit = hitH(touch, big), lh = lineH(big);
  const availW = vw - 2 * MARGIN, availH = vh - 2 * MARGIN;
  const w = Math.max(200, Math.min(availW, big ? 560 : 500));
  const inner = w - 2 * PAD;
  const subLines = linesFor(WORDS.notesSub(count || 2), inner, big);
  const fixed = PAD + lh + 4 + subLines * lh + GAP + GAP + hit + GAP + lh + PAD;
  const textH = Math.max(lh * 2, Math.min(touch ? 120 : 180, availH - fixed));
  const h = Math.min(availH, fixed + textH);
  const box = { x: Math.floor((vw - w) / 2), y: Math.max(MARGIN, Math.floor((vh - h) / 2)), w, h };
  const X = box.x + PAD;
  let y = box.y + PAD;
  const title = { x: X, y, w: inner, h: lh + 4 }; y += lh + 4;
  const sub = { x: X, y, w: inner, h: subLines * lh }; y += subLines * lh + GAP;
  const text = { x: X, y, w: inner, h: textH }; y += textH + GAP;
  const bw = Math.floor((inner - 2 * GAP) / 3);
  const rate = { x: X, y, w: bw, h: hit }, copy = { x: X + bw + GAP, y, w: bw, h: hit }, close = { x: X + 2 * (bw + GAP), y, w: bw, h: hit };
  y += hit + GAP;
  const status = { x: X, y, w: inner, h: lh };
  return { box, title, sub, text, rate, copy, close, status, scroll: fixed + lh * 2 > availH, font: fontPx(big), lh, hit };
}

// ---------------------------------------------------------------- the panels (DOM, over the canvas)

const CSS = `
#lr-playtest { position: fixed; inset: 0; z-index: 31; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: #f6f4ee; }
#lr-playtest * { box-sizing: border-box; }
#lr-playtest .pt-scrim { position: absolute; inset: 0; background: rgba(8, 6, 14, 0.45); }
#lr-playtest .pt-box { position: absolute; background: #1b1528; border: 2px solid #c9a24a; border-radius: 6px; box-shadow: 0 6px 24px rgba(0,0,0,0.6); }
#lr-playtest .pt-box.pt-scroll { overflow: auto; -webkit-overflow-scrolling: touch; }
#lr-playtest .pt-at { position: absolute; margin: 0; }
#lr-playtest .pt-title { color: #ffd75a; font-weight: 700; white-space: nowrap; overflow: hidden; }
#lr-playtest .pt-sub { color: #e8e2d4; overflow: hidden; }
#lr-playtest .pt-label { display: flex; align-items: center; color: #fff7d6; font-weight: 600; white-space: nowrap; overflow: hidden; }
#lr-playtest button { font-family: inherit; font-weight: 600; color: #f6f4ee; background: #2a2338; border: 1px solid #6a5a8e; border-radius: 4px; padding: 0 6px; cursor: pointer; }
#lr-playtest button.pt-num.on { background: #8a5a1c; border-color: #ffd75a; color: #fff7d6; }
#lr-playtest button.pt-go { background: #2f5a35; border-color: #8fd39a; }
#lr-playtest button.pt-blue { background: #2b3f6e; border-color: #8fb3e8; }
#lr-playtest button:disabled { opacity: 0.5; cursor: default; }
#lr-playtest input, #lr-playtest textarea { font-family: inherit; color: #fff7d6; background: #120e1c; border: 1px solid #6a5a8e; border-radius: 4px; padding: 4px 8px; }
#lr-playtest textarea { resize: none; font-family: ui-monospace, Consolas, monospace; font-size: 12px; line-height: 1.35; white-space: pre; }
#lr-playtest .pt-status { color: #cfe3ff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#lr-playtest .pt-status.ok { color: #a8f0b0; }
#lr-playtest .pt-status.err { color: #ffb08a; }
`;

export function createPlaytest({ storage, hero = () => ({}), metrics = () => ({}), doc = typeof document !== 'undefined' ? document : null, win = typeof window !== 'undefined' ? window : null } = {}) {
  const clock = createPlayClock();
  let root = null, open = null, hidden = false;   // open: 'card' | 'notes' | null; hidden: the card stepped aside for a fight
  let card = null;                                  // the card being filled: { ratings, line, from, min }
  let place = null;                                 // re-places the open panel (a resize, a text size change)
  let lastKey = '', builds = 0;   // builds: layouts made (drivers)
  const now = () => (win && win.performance ? win.performance.now() : Date.now());
  if (win && win.addEventListener) for (const t of ['keydown', 'pointerdown', 'touchstart', 'wheel']) win.addEventListener(t, () => clock.input(now()), { capture: true, passive: true });

  function mount() {
    if (root || !doc) return;
    const style = doc.createElement('style'); style.textContent = CSS; doc.head.appendChild(style);
    root = doc.createElement('div'); root.id = 'lr-playtest'; root.setAttribute('data-overlay', 'playtest'); root.style.display = 'none';
    doc.body.appendChild(root);
    // keys and touches in the panel stay in the panel (src/input and main.js listen on window)
    for (const t of ['keydown', 'keyup', 'keypress']) root.addEventListener(t, (ev) => { ev.stopPropagation(); if (t === 'keydown' && ev.key === 'Escape') { if (open === 'card') later(); else close(); } });
    for (const t of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'touchmove', 'wheel', 'contextmenu', 'click']) root.addEventListener(t, (ev) => ev.stopPropagation(), { passive: true });
    if (win && win.addEventListener) win.addEventListener('resize', () => replace());
  }
  // a new window size or text size lays the open panel out again, but never while its text field has focus (a phone's
  // keyboard opening resizes the window, and a rebuild would close the keyboard mid-word)
  function replace() {
    if (!place) return;
    const a = doc && doc.activeElement;
    if (a && root && root.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) return;
    place();
  }
  const el = (tag, props = {}, kids = []) => {
    const e = doc.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e[k] = v;
    }
    for (const c of [].concat(kids)) if (c) e.appendChild(typeof c === 'string' ? doc.createTextNode(c) : c);
    return e;
  };
  // absolute placement inside the box (the layout's rects are window coordinates)
  const at = (e, r, box, fs) => {
    Object.assign(e.style, { left: `${r.x - box.x - 2}px`, top: `${r.y - box.y - 2}px`, width: `${r.w}px`, height: `${r.h}px` });
    if (fs) e.style.fontSize = `${fs}px`;
    e.classList.add('pt-at');
    return e;
  };
  const sizes = () => { const m = metrics() || {}; return { big: !!m.big, touch: !!m.touch, vw: (win && win.innerWidth) || 800, vh: (win && win.innerHeight) || 600 }; };

  function close() {
    if (root) { root.innerHTML = ''; root.style.display = 'none'; }
    open = null; hidden = false; place = null; card = null;
  }
  async function copy(text) {
    try { if (win && win.navigator && win.navigator.clipboard) { await win.navigator.clipboard.writeText(text); return true; } } catch { /* the old way below */ }
    try {
      const ta = el('textarea', { value: text }); ta.style.cssText = 'position:fixed;left:-9999px;top:0'; root.appendChild(ta);
      ta.select(); ta.setSelectionRange(0, text.length);
      const ok = doc.execCommand('copy'); ta.remove(); return !!ok;
    } catch { return false; }
  }

  // ---- the card
  function later() { clock.markOffered(); close(); }
  function openCard({ from = 'settings' } = {}) {
    if (!doc) return false;
    mount();
    close();
    clock.markOffered();                             // offered (or asked for): never offered again this session
    card = { ratings: {}, line: '', from, min: clock.minutes, status: '', kind: '', saved: false };   // kept across a re-layout
    open = 'card'; root.style.display = '';
    const build = () => {
      const { big, touch, vw, vh } = sizes();
      lastKey = `${vw}x${vh}|${big}|${touch}`; builds++;
      const L = cardLayout(vw, vh, { big, touch, min: card.min });
      const fs = L.font;
      root.innerHTML = '';
      root.appendChild(el('div', { class: 'pt-scrim' }));    // a stray tap outside never throws the ratings away
      const box = el('div', { class: `pt-box${L.scroll ? ' pt-scroll' : ''}`, id: 'pt-card' });
      Object.assign(box.style, { left: `${L.box.x}px`, top: `${L.box.y}px`, width: `${L.box.w}px`, height: `${L.box.h}px` });
      box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', WORDS.cardTitle);
      box.appendChild(at(el('h2', { class: 'pt-title', text: WORDS.cardTitle }), L.title, L.box, fs + 2));
      box.appendChild(at(el('p', { class: 'pt-sub', text: WORDS.cardSub(card.min) }), L.sub, L.box, fs));
      const status = at(el('div', { class: `pt-status${card.kind ? ` ${card.kind}` : ''}`, id: 'pt-status', text: card.status }), L.status, L.box, fs - 1);
      for (const row of L.rows) {
        const q = QUESTIONS.find((x) => x.id === row.id);
        box.appendChild(at(el('div', { class: 'pt-label', text: q.label, title: q.hint }), row.label, L.box, fs));
        row.btns.forEach((r, k) => {
          const v = k + 1;
          const b = el('button', { class: `pt-num${card.ratings[q.id] === v ? ' on' : ''}`, id: `pt-${q.id}-${v}`, text: String(v), title: `${q.label} ${v}: ${q.hint}`,
            onclick: () => { card.ratings[q.id] = card.ratings[q.id] === v ? null : v; for (let j = 1; j <= 5; j++) { const o = root.querySelector(`#pt-${q.id}-${j}`); if (o) o.classList.toggle('on', card.ratings[q.id] === j); } card.status = status.textContent = ''; } });
          b.setAttribute('aria-label', `${q.label} ${v}`);
          box.appendChild(at(b, r, L.box, fs));
        });
      }
      const input = at(el('input', { type: 'text', id: 'pt-line', maxLength: LINE_MAX, placeholder: WORDS.linePlaceholder, value: card.line, autocomplete: 'off',
        oninput: () => { card.line = input.value; card.status = status.textContent = ''; } }), L.input, L.box, Math.max(16, fs));   // 16 px: a phone does not zoom in on focus
      input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') save(status); });
      box.appendChild(input);
      box.appendChild(at(el('button', { class: 'pt-go', id: 'pt-save', text: WORDS.save, onclick: () => save(status) }), L.save, L.box, fs));
      box.appendChild(at(el('button', { id: 'pt-later', text: WORDS.later, onclick: later }), L.later, L.box, fs));
      box.appendChild(status);
      if (card.saved) for (const b of box.querySelectorAll('button, input')) b.disabled = true;
      root.appendChild(box);
    };
    place = build;
    build();
    return true;
  }
  function save(status) {
    if (!card || card.saved) return;
    const h = hero() || {};
    const res = addCard(storage, { at: Date.now(), min: clock.minutes, level: h.level, cls: h.cls, zone: h.zone, ...card.ratings, line: card.line });
    const say = (t, k) => { card.status = t; card.kind = k; status.textContent = t; status.className = `pt-status pt-at ${k}`; };
    if (!res.ok) { say(res.why === 'empty' ? WORDS.needOne : WORDS.storeFail, 'err'); return; }
    card.saved = true;
    say(WORDS.saved, 'ok');
    for (const b of root.querySelectorAll('button, input')) b.disabled = true;
    const mine = card;
    setTimeout(() => { if (card === mine) close(); }, 1600);
  }

  // ---- the Options panel
  function openNotes() {
    if (!doc) return false;
    mount();
    close();
    open = 'notes'; root.style.display = '';
    let statusText = '', statusKind = '';
    const build = () => {
      const { big, touch, vw, vh } = sizes();
      lastKey = `${vw}x${vh}|${big}|${touch}`;
      const cards = loadCards(storage);
      const L = notesLayout(vw, vh, { big, touch, count: cards.length });
      const fs = L.font;
      root.innerHTML = '';
      const scrim = el('div', { class: 'pt-scrim', onclick: close });
      root.appendChild(scrim);
      const box = el('div', { class: `pt-box${L.scroll ? ' pt-scroll' : ''}`, id: 'pt-notes' });
      Object.assign(box.style, { left: `${L.box.x}px`, top: `${L.box.y}px`, width: `${L.box.w}px`, height: `${L.box.h}px` });
      box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', WORDS.notesTitle);
      box.appendChild(at(el('h2', { class: 'pt-title', text: WORDS.notesTitle }), L.title, L.box, fs + 2));
      box.appendChild(at(el('p', { class: 'pt-sub', text: WORDS.notesSub(cards.length) }), L.sub, L.box, fs));
      const ta = at(el('textarea', { id: 'pt-text', readOnly: true, spellcheck: false, value: cards.length ? notesText(cards) : WORDS.empty }), L.text, L.box);
      box.appendChild(ta);
      const status = at(el('div', { class: `pt-status${statusKind ? ` ${statusKind}` : ''}`, id: 'pt-status', text: statusText }), L.status, L.box, fs - 1);
      const say = (t, k) => { statusText = t; statusKind = k; status.textContent = t; status.className = `pt-status pt-at${k ? ` ${k}` : ''}`; };
      box.appendChild(at(el('button', { class: 'pt-go', id: 'pt-rate', text: WORDS.rate, onclick: () => openCard({ from: 'settings' }) }), L.rate, L.box, fs));
      const bCopy = at(el('button', { class: 'pt-blue', id: 'pt-copy', text: WORDS.copy, disabled: !cards.length, onclick: async () => {
        const ok = await copy(notesText(loadCards(storage)));
        say(ok ? WORDS.copied(cards.length) : WORDS.copyFail, ok ? 'ok' : 'err');
        if (!ok) { ta.focus(); ta.select(); }
      } }), L.copy, L.box, fs);
      box.appendChild(bCopy);
      box.appendChild(at(el('button', { id: 'pt-close', text: WORDS.close, onclick: close }), L.close, L.box, fs));
      box.appendChild(status);
      root.appendChild(box);
    };
    place = build;
    build();
    return true;
  }

  /** Once a frame in the world. Offers the card when it is time; hides an open card in a fight and brings it back. */
  function frame(nowMs, { playing = false, inCombat = false, busy = false } = {}) {
    const offer = clock.tick(nowMs, { playing, inCombat, busy: busy || !!open });
    if (open === 'card' && root) {
      const away = inCombat || !playing;
      if (away !== hidden) { hidden = away; root.style.display = away ? 'none' : ''; }
    }
    if (open && place) { const { big, touch, vw, vh } = sizes(); if (`${vw}x${vh}|${big}|${touch}` !== lastKey) replace(); }
    if (offer) openCard({ from: 'auto' });
    return offer;
  }

  return { clock, frame, openCard, openNotes, close, cards: () => loadCards(storage), text: () => notesText(loadCards(storage)),
    get isOpen() { return open; }, get hidden() { return hidden; }, get builds() { return builds; } };
}
