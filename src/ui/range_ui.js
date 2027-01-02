// The training range's screen (BACKLOG 167, "the lab bench"): the build on the left, the fight and its numbers on the
// right; on a phone the same in two steps. An HTML panel over the canvas (data-overlay, as the backup and playtest
// panels), so the world under it keeps running and never sees its keys or taps. It opens before a hero is chosen or in play.
//
//   const ui = createRangeUI({ content, g, charArt, engine, save, cls, notice, onClose })   ui.close()
//   engine   src/range/range_client.js openEngine: every damage number on this screen is its answer, formatted
//   save     the player's hero as a save (read once, copied), or null: the "your hero" preset
//   stage3d  (opts) => the 3D fight picture (src/render3d/range3d.js), given only while the game draws in 3D; else null
//   inHands src/sim/hands.js heldEquip: the gear as these talents hold it (Greatblade: the sword in both hands)
//   This file never writes a save, sends no game command and holds no reference to the live hero.
import { h, put, btn, whole, num, pct, clock, fromTo, deltaText, changeRows, mathPage, createChart, summonRows, areaRows, buffRows } from './range_parts.js';
import { createStage } from './range_stage.js';
import { skillKind } from './gamedata.js';
import { RANGE_CSS } from './range_css.js';
import { BAR_MAX, TARGETS, FOES, SPOTS, isPassive, harmless, classSkills, skillTable, targetSpec, firstSpot, engineSpec, namedBuild, standardHero, ownHero, ownBuild, points, stepTalent, stepPassive, stepSkill, talentText, skillText, epithetsOf, epithetWhy, pickEpithet, stepEpithet } from './range_build.js';
import { PM } from './progression_lazy.js';   // Epithets (?calling=1): the range's Epithet list (words loaded with the flag)

const CLASSES = ['warden', 'mender', 'scribe', 'wayfinder', 'inkblade'];
const SPEEDS = [1, 5, 20];
const REFUSED = { gcd: 'Wait a moment between skills.', cooldown: 'That is not ready yet.', resource: null, range: 'The target is out of reach from here. Change where you stand.', requires: 'That skill needs something first. Its words on the Build side say what.',
  target: 'That skill needs a different target.', combo: 'Not enough Ink Marks on the target.', stunned: 'You are stunned.', silenced: 'You are silenced.', moving: 'You must stand still for that.', combat: 'Not while fighting. Press Reset first.', busy: 'Wait for your cast to finish.', locked: 'That school of magic is locked out for now.', dead: 'Your hero is down. Press Reset.' };
const RES = { mana: 'Mana', focus: 'Focus', resolve: 'Resolve' };
const FOCUSABLE = 'button:not([disabled]), [tabindex="0"]';
let pick3d = true;                  // range3d lane: "3D view" or "Flat view", kept while the page is open (3D first)

/** The panel itself: up at once with a short wait line, before the engine is ready. */
export function createRangeShell({ onClose }) {
  if (!document.getElementById('lr-range-css')) { const s = h('style', { id: 'lr-range-css' }, RANGE_CSS); document.head.append(s); }
  const back = document.activeElement;
  const root = h('div', { id: 'lr-range', 'data-overlay': 'range', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Training range', tabindex: '-1' });
  let closed = false, onKey = null;
  const close = () => {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', stray, true);
    root.remove();
    if (back && back.isConnected && back.focus) back.focus({ preventScroll: true });
    onClose();
  };
  // keys and touches in the panel stay in the panel (src/input and main.js listen on window)
  const key = (ev) => {
    ev.stopPropagation();
    if (onKey && onKey(ev)) { ev.preventDefault(); return; }
    if (ev.key === 'Escape') { ev.preventDefault(); close(); return; }
    if (ev.key === 'Tab') {
      const shades = root.querySelectorAll('.shade'), top = shades.length ? shades[shades.length - 1] : root;
      const list = [...top.querySelectorAll(FOCUSABLE)].filter((e) => e.offsetParent !== null);
      if (!list.length) { ev.preventDefault(); return; }
      const i = list.indexOf(document.activeElement);
      if (ev.shiftKey ? i <= 0 : i === list.length - 1 || i < 0) { ev.preventDefault(); list[ev.shiftKey ? list.length - 1 : 0].focus(); }
    }
  };
  // focus fell out of the panel (a focused button was redrawn away): the key is still the panel's
  const stray = (ev) => { if (!root.contains(ev.target)) { ev.stopImmediatePropagation(); root.focus({ preventScroll: true }); key(ev); } };
  root.addEventListener('keydown', key);
  for (const t of ['keyup', 'keypress', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'touchmove', 'wheel', 'contextmenu', 'click']) root.addEventListener(t, (ev) => ev.stopPropagation(), { passive: true });
  window.addEventListener('keydown', stray, true);
  document.body.append(root);
  put(root, h('div', { class: 'wait' }, h('h2', {}, 'Training range'), h('p', {}, 'Setting up the targets...'), btn('Close', close, 'close')));
  root.focus({ preventScroll: true });
  return { root, close, get closed() { return closed; }, keys(f) { onKey = f; },
    sorry(text) { put(root, h('div', { class: 'wait' }, h('h2', {}, 'Training range'), h('p', {}, text), btn('Close', close, 'close', { 'data-k': 'close' }))); root.querySelector('button').focus(); } };
}

export function createRangeUI({ shell, content, g, charArt, engine, save = null, cls = null, own = false, stage3d = null, inHands = null, linkWorks = null }) {
  const { root } = shell, A = skillTable(content), B2 = content.builds2.classes;
  const std = standardHero(content), me = ownHero(content, save);
  const o = { target: 'one', foe: 'plain', spot: 'close', hitBack: false };
  const play = { auto: false, speed: 1 };
  const V = { tab: 'build', list: 'talents', track: null };
  let b, S = null, info = null, ch = null, asked = 0, held = 0, raf = 0, sayT = 0, changes = 0;
  let good = null;                  // the last build the engine took

  // ---------------------------------------------------------------- icons from the game's own sheets
  const pics = new Map();
  function pic(name) {
    if (!pics.has(name)) {
      const c = document.createElement('canvas'), n = Math.max(16, ...g.iconSize(name)); c.width = c.height = n;
      const k = c.getContext('2d'); k.imageSmoothingEnabled = false;
      g.iconIn(k, name, 0, 0, n, n);
      pics.set(name, c.toDataURL());
    }
    return pics.get(name);
  }
  const icon = (name, size = 32) => h('img', { class: 'ic', src: pic(name), width: size, height: size, alt: '', draggable: 'false' });
  const iconName = (x, id) => [id, x && x.icon].find((n) => n && g.frame(n)) || 'icon_magic';     // a thing's own picture first, as the skill bar does
  const iconOf = (id) => { const s = info && info.summonSkill[id]; return id === 'auto' ? 'icon_sword' : s ? iconName(A[s.skill], s.skill) : iconName(A[id] || B2[b.cls].nodes[id], id); };
  function face(c) {
    const e = document.createElement('canvas'); e.width = e.height = 28; e.className = 'ic'; e.setAttribute('aria-hidden', 'true');
    charArt.portrait(e.getContext('2d'), c, b.who === 'me' && c === b.cls ? b.look || 0 : 0, 0, 0, 28, 28);
    return e;
  }

  // ---------------------------------------------------------------- small helpers
  const toast = h('div', { class: 'say', role: 'status' });
  const say = (t) => { if (!t) return; toast.textContent = t; toast.classList.add('on'); clearTimeout(sayT); sayT = setTimeout(() => toast.classList.remove('on'), 2800); };
  /** Redraw a part and keep the keyboard where it was (buttons carry data-k). */
  function keep(f) {
    const was = document.activeElement, k = was && root.contains(was) ? was.getAttribute('data-k') : null;
    f();
    if (was && was.isConnected) return;
    let next = k ? root.querySelector(`[data-k="${k}"]`) : null;
    if (next && next.disabled) next = next.parentElement.querySelector('button:not([disabled])') || null;
    (next || root).focus({ preventScroll: true });
  }
  const many = () => o.target === 'pack' || o.target === 'bosspack';
  const foeWord = (i) => ((o.target === 'boss' || o.target === 'bosspack') && i <= 0 ? 'the boss dummy' : many() ? `dummy ${i + 1}` : 'the dummy');
  const pickRow = (label, opts, cur, on, k) => h('div', { class: 'pick' }, h('span', { class: 'lab' }, label), h('div', { class: 'seg', role: 'group', 'aria-label': label },
    Object.entries(opts).map(([id, v]) => btn(v.name || v, () => on(id), id === cur ? 'on' : '', { 'aria-pressed': String(id === cur), 'data-k': `${k}:${id}` }))));

  // ---------------------------------------------------------------- dialogs (the fight waits while one is open)
  function dialog(title, body, { page = false } = {}) {
    const was = document.activeElement, wasK = was && was.getAttribute('data-k');
    const x = btn('X', () => close(), 'close', { 'aria-label': 'Close' });
    const box = h('div', { class: page ? 'page' : 'panel sheet' }, h('div', { class: 'phead' }, h('h3', {}, title), x), body);
    const shade = h('div', { class: 'shade', role: 'dialog', 'aria-modal': 'true', 'aria-label': title, onclick: (e) => { if (e.target === shade) close(); } }, box);
    function close() {
      if (!shade.isConnected) return;
      shade.remove(); held--;
      if (!held) engine.tell({ t: 'play', paused: document.hidden });
      const to = was && was.isConnected && !was.hidden ? was : wasK ? root.querySelector(`[data-k="${wasK}"]`) : null;
      (to || root).focus({ preventScroll: true });
    }
    shade.shut = close;
    held++; engine.tell({ t: 'play', paused: true });
    root.append(shade); x.focus({ preventScroll: true });
    return close;
  }
  async function openHit(id) {
    if (id == null) return;
    engine.tell({ t: 'play', paused: true });             // at once, so the hit is not pushed out of the list
    const r = await engine.ask({ t: 'hit', id });
    if (shell.closed) return;
    if (!r.ok) { if (!held) engine.tell({ t: 'play', paused: false }); say('That hit has scrolled out of the record. Try a newer one.'); return; }
    dialog(`${r.hit.name}: ${whole(r.hit.dealt)}`, mathPage(r.hit, foeWord(r.hit.foe)), { page: true });
  }

  // ---------------------------------------------------------------- the build changes
  function setEngine() {
    const mine = b;
    S = null; stage.clear(view());
    return engine.ask({ t: 'set', spec: engineSpec(b), targets: targetSpec(o), bar: b.bar }).then((r) => {
      if (shell.closed) return false;
      if (r.ok) { good = mine; if (mine === b) { info = r; live(); } return true; }
      if (mine === b) {                                    // refused: back to the last build it took
        const back = good || namedBuild(content, b.cls, null, { ...std });
        good = null; b = back; ch = null; fair = null; setEngine(); keep(drawBuild); askFair();
        say(r.reason === 'rules' ? 'A deeper talent needs that point. Take the deeper one out first.' : 'The range could not use that build.');
      }
      return false;
    });
  }
  // equip and app: what the 3D stage dresses the hero in (yours, or the class's starting kit as the creation screen shows it)
  const view = () => ({ cls: b.cls, look: b.who === 'me' ? b.look : 0, target: o.target, spot: o.spot,
    equip: ((eq) => (inHands ? inHands(content, b.cls, eq, b.ranks) : eq))(b.who === 'me' ? b.gear || {} : (content.classes[b.cls] && content.classes[b.cls].startGear) || {}), app: b.who === 'me' && save ? save.app || null : null });
  /** The question under "Before and after": the whole build's average fight, or what the last change did. */
  function askFair() {
    const n = ++asked, base = ch ? ch.b0 : null, after = ch ? ch.b1 : b;
    const q = { spec: engineSpec(after), targets: targetSpec(o), bar: after.bar, ...(base ? { base: { spec: engineSpec(base), bar: base.bar } } : {}) };
    const talent = ch && ch.change && !ch.compare;
    root.dataset.busy = '1'; progress = 0; keep(drawFair);
    const p = talent ? engine.ask({ ...q, t: 'compare', spec: engineSpec(base), after: engineSpec(after), change: ch.change }) : engine.ask({ ...q, t: 'fair' });
    const mine = ch;
    p.then((r) => {
      if (shell.closed || n !== asked) return;
      root.dataset.busy = '';
      if (!r.ok) { fair = { error: true }; keep(drawFair); return; }
      fair = r.fair;
      if (r.compare && mine) mine.compare = r.compare;
      progress = 1; changes++; keep(drawFair);
    });
  }
  let fair = null, progress = 0;
  function change(step) {                                  // step: { next, change?, label, plain?, why? }
    if (step.no) { say(step.no); return; }
    const b0 = b;
    ch = { b0, b1: step.next, label: step.why ? step.plain : step.label, name: step.name || '', change: step.change || null, why: step.why || '', compare: null };
    fair = null;
    if (!step.why) { b = step.next; setEngine(); } else say(`${step.why}. Shown as a preview only.`);
    keep(drawBuild); askFair();
  }
  function undo() { if (!ch) return; b = ch.b0; ch = null; fair = null; setEngine(); keep(drawBuild); askFair(); say('Put back.'); }
  /** A different build altogether (a class, a named build, whose numbers): no before and after unless `label`. */
  function swap(next, label = null) {
    const b0 = b, sameHero = b0 && b0.cls === next.cls && b0.level === next.level && b0.who === next.who;
    b = next; if (!b0 || b0.cls !== b.cls) { o.spot = firstSpot(b.cls); V.track = null; if (parts) keep(drawTargets); }
    ch = label && sameHero ? { b0, b1: b, label, name: label, change: null, why: '', compare: null } : null;
    fair = null; setEngine(); if (parts) { keep(drawBuild); askFair(); }
  }
  const heroFor = (c, who) => (who === 'me' && me && me.cls === c ? me : std);
  function pickClass(c) { if (c !== b.cls) swap(heroFor(c, b.who) === me ? ownBuild(content, save, me) : namedBuild(content, c, null, { ...std })); }
  function pickHero(who) {
    if (who === b.who) return;
    if (who === 'me') swap(ownBuild(content, save, me)); else swap(namedBuild(content, b.cls, null, { ...std }));
    say(who === 'me' ? 'Your hero as it is today. Nothing here changes the real one.' : `A level ${std.level} hero in the standard gear for that level.`);
  }

  // ---------------------------------------------------------------- left: the build
  const useLine = () => (b.who === 'me' ? [h('b', {}, b.name), `, level ${b.level}, in your own gear. A copy: nothing here changes your hero.`] : [h('b', {}, `Standard level ${b.level} hero`), ' in the standard gear for that level. Nothing here is saved.']);
  function nodeRow(n) {
    const r = b.ranks[n.id] || 0, on = (to) => change(stepTalent(b, n.id, to));
    return h('div', { class: `node${r ? ' have' : ''}` }, icon(iconOf(n.id), 36), h('div', { class: 'nt' }, h('b', {}, n.name), n.fork ? h('i', {}, 'Pick one of two') : n.keystone ? h('i', {}, 'Keystone') : null, h('p', {}, talentText(n, r || 1))),
      n.maxRanks === 1 ? btn(r ? 'Take off' : 'Add', () => on(r ? 0 : 1), r ? 'on' : '', { 'aria-label': `${r ? 'Take off' : 'Add'} ${n.name}`, 'data-k': `n:${n.id}` })
        : h('div', { class: 'step' }, btn('−', () => on(r - 1), '', { 'aria-label': `One less ${n.name}`, disabled: !r, 'data-k': `n-:${n.id}` }), h('span', {}, `${r}/${n.maxRanks}`), btn('+', () => on(r + 1), '', { 'aria-label': `One more ${n.name}`, disabled: r >= n.maxRanks, 'data-k': `n+:${n.id}` })));
  }
  // Epithets (?calling=1): one node of the chosen Epithet, stepped like a talent (a whole-build swap: the fair fight compares)
  function epNodeRow(n) {
    const r = ((b.calling && b.calling.ranks) || {})[n.id] || 0;
    const on = (to) => { const st = stepEpithet(content, b, n.id, to); if (st.why) say(st.why); else swap(st.next, st.label); };
    return h('div', { class: `node${r ? ' have' : ''}` }, icon(iconName(n, n.id), 36), h('div', { class: 'nt' }, h('b', {}, n.name), n.capstone ? h('i', {}, PM.CALLING_WORDS.capstone) : null, h('p', {}, talentText(n, r || 1))),
      n.maxRanks === 1 ? btn(r ? 'Take off' : 'Add', () => on(r ? 0 : 1), r ? 'on' : '', { 'aria-label': `${r ? 'Take off' : 'Add'} ${n.name}`, 'data-k': `en:${n.id}` })
        : h('div', { class: 'step' }, btn('−', () => on(r - 1), '', { 'aria-label': `One less ${n.name}`, disabled: !r, 'data-k': `en-:${n.id}` }), h('span', {}, `${r}/${n.maxRanks}`), btn('+', () => on(r + 1), '', { 'aria-label': `One more ${n.name}`, disabled: r >= n.maxRanks || !!epithetWhy(content, b, n.id), 'data-k': `en+:${n.id}` })));
  }
  function epithetList() {
    const eps = epithetsOf(content, b.cls), cur = b.calling ? b.calling.id : null, c = cur ? PM.callingById(cur) : null;
    const cap1 = (t) => t.charAt(0).toUpperCase() + t.slice(1);
    return [h('div', { class: 'pick' }, h('span', { class: 'lab' }, PM.CALLING_WORDS.tab), h('div', { class: 'seg' },
      btn(PM.CALLING_WORDS.rangeNone, () => { if (cur) swap(pickEpithet(content, b, null).next, pickEpithet(content, b, null).label); }, !cur ? 'on' : '', { 'aria-pressed': String(!cur), 'data-k': 'e:none' }),
      eps.map((x) => btn(cap1(x.name), () => { if (cur !== x.id) { const st = pickEpithet(content, b, x.id); swap(st.next, st.label); } }, cur === x.id ? 'on' : '', { 'aria-pressed': String(cur === x.id), title: (PM.callingById(x.id) || {}).line || '', 'data-k': `e:${x.id}` })))),
      c ? [h('p', { class: 'dim' }, c.line), h('div', { class: 'nodes' }, [...c.nodes].sort((x, y) => x.tier - y.tier).map(epNodeRow))]
        : [h('p', { class: 'dim' }, PM.CALLING_WORDS.rangeHint), ...eps.map((x) => h('p', { class: 'dim' }, h('b', {}, cap1(x.name)), `: ${(PM.callingById(x.id) || {}).line || ''}`))]];
  }
  function skillRow(a) {
    const pas = isPassive(a), on = pas ? b.passives.includes(a.id) : b.bar.includes(a.id);
    return h('div', { class: `node${on ? ' have' : ''}` }, icon(iconOf(a.id), 36), h('div', { class: 'nt' }, h('b', {}, a.name), ' ', h('span', { class: 'kind' }, `(${skillKind(a)})`), harmless(a) && !pas ? h('i', {}, 'No damage') : null, h('small', { class: 'lvl' }, `Learned at level ${a.learnLevel || 1}`), h('p', {}, skillText(a)), ...(() => { const w = linkWorks ? linkWorks(content, b, a.id) : '';   /* skill links: src/range/range_links.js, from range_open.js */ return w ? [h('p', { class: 'dim works', 'data-k': `w:${a.id}` }, w)] : []; })()),
      btn(on ? 'Take off' : pas ? 'Turn on' : 'Add', () => change(pas ? stepPassive(content, b, a.id) : stepSkill(content, b, a.id)), on ? 'on' : '', { 'aria-label': `${on ? 'Take off' : pas ? 'Turn on' : 'Add'} ${a.name}`, 'data-k': `s:${a.id}` }));
  }
  function drawBuild() {
    const cd = B2[b.cls], pt = points(b), top = parts.left.scrollTop;
    const eps = epithetsOf(content, b.cls);   // Epithets (?calling=1): [] without the flag
    if (!(V.track === 'epithet' && eps.length) && !cd.tracks.some((t) => t.id === V.track)) V.track = cd.tracks.reduce((x, t) => ((pt.byTrack[t.id] || 0) > (pt.byTrack[x.id] || 0) ? t : x)).id;   // where the points are
    put(parts.use, 'Numbers from: ', useLine());
    const keys = [10, 25, 40].filter((lv) => b.level >= lv).length;
    put(parts.left, h('div', { class: 'panel' },
      h('h3', {}, 'Build'),
      me ? pickRow('Whose numbers', { std: `Standard, level ${std.level}`, me: `${me.name}, level ${me.level}` }, b.who, pickHero, 'who') : null,
      h('p', { class: 'dim useline' }, useLine()),
      h('div', { class: 'classes', role: 'group', 'aria-label': 'Class' }, CLASSES.map((c) => btn([face(c), content.classes[c].name], () => pickClass(c), c === b.cls ? 'on' : '', { 'aria-pressed': String(c === b.cls), 'data-k': `c:${c}` }))),
      h('div', { class: 'pick' }, h('span', { class: 'lab' }, 'Start from a named build'), h('div', { class: 'seg' },
        cd.builds.map((x) => btn(x.name, () => swap(namedBuild(content, b.cls, x.id, heroOf(b)), `Switched to ${x.name}`), b.named === x.id ? 'on' : '', { 'aria-pressed': String(b.named === x.id), title: x.line, 'data-k': `b:${x.id}` })),
        btn('Clear talents', () => swap({ ...b, ranks: {}, passives: [], named: null }, 'All talents cleared'), '', { 'data-k': 'b:clear' }))),
      h('div', { class: 'seg tabs2' }, btn('Talents', () => { V.list = 'talents'; keep(drawBuild); }, V.list === 'talents' ? 'on' : '', { 'aria-pressed': String(V.list === 'talents'), 'data-k': 't:talents' }), btn(`Skills (${b.bar.length} of ${BAR_MAX})`, () => { V.list = 'skills'; keep(drawBuild); }, V.list === 'skills' ? 'on' : '', { 'aria-pressed': String(V.list === 'skills'), 'data-k': 't:skills' })),
      V.list === 'talents' ? [
        h('p', { class: 'dim' }, 'Everything is unlocked and free to move. Points used: ', h('b', {}, String(pt.spent)), ` of ${pt.total}. Keystones: `, h('b', {}, String(pt.keys)), ` of ${keys}.`),
        h('div', { class: 'tracks' }, cd.tracks.map((t) => btn([h('b', {}, t.name), h('small', {}, `${t.kind === 'strength' ? 'Strength' : 'Weakness'} ${pt.byTrack[t.id] || 0}`)], () => { V.track = t.id; keep(drawBuild); }, `${t.kind === 'weakness' ? 'weak ' : ''}${t.id === V.track ? 'on' : ''}`, { 'aria-pressed': String(t.id === V.track), 'data-k': `k:${t.id}` })),
          eps.length ? btn([h('b', {}, PM.CALLING_WORDS.tab), h('small', {}, b.calling ? `${(PM.callingById(b.calling.id) || { name: '' }).name} ${pt.ep || 0}` : PM.CALLING_WORDS.rangeNone)], () => { V.track = 'epithet'; keep(drawBuild); }, V.track === 'epithet' ? 'on' : '', { 'aria-pressed': String(V.track === 'epithet'), 'data-k': 'k:epithet' }) : null),
        V.track === 'epithet' && eps.length ? epithetList() : h('div', { class: 'nodes' }, Object.values(cd.nodes).filter((n) => n.track === V.track).sort((x, y) => x.tier - y.tier).map(nodeRow)),
      ] : [h('p', { class: 'dim' }, `Every skill and passive of the class, both sides of every pick. The bar holds ${BAR_MAX}. Auto-play uses summons and long cooldowns first, then the rest. It is a simple order, not the best play.`),
        h('div', { class: 'nodes' }, classSkills(content, b.cls).sort((x, y) => isPassive(x) - isPassive(y) || x.learnLevel - y.learnLevel).map(skillRow))]));
    parts.left.scrollTop = top;
    drawBar();
  }
  const heroOf = (x) => ({ who: x.who, name: x.name, look: x.look, level: x.level, gear: x.gear });

  // ---------------------------------------------------------------- before and after
  const bar100 = () => h('div', { class: 'prog', role: 'progressbar', 'aria-label': 'Working it out', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(progress * 100)) }, h('span', { style: `width:${Math.round(progress * 100)}%` }));
  function changeCard() {
    const c = ch.compare, rows = c ? changeRows(c.skills, ch.b1.bar) : [], moved = fair && fair.before && deltaText(fair.before.dps, fair.after.dps) !== 'no change';
    const line = (r) => h('div', {}, h('span', {}, icon(iconOf(r.id), 20), r.name, h('small', {}, r.what + (r.when ? `, ${r.when}` : ''))), r.usable ? null : fromTo(r.before, r.after, r));
    const notes = c ? c.notes.filter((t) => !(ch.why && /do not fit the talent rules/.test(t))) : [];
    return [
      ch.why ? h('p', { class: 'warn' }, `Not added: ${ch.why}. This is what it would do.`) : null,
      h('div', { class: 'bigft' }, h('span', { class: 'lab' }, `Damage per second, the same ${fair.seconds} second fight on average dice`), fromTo(fair.before.dps, fair.after.dps)),
      !ch.change ? null : rows.length ? h('div', { class: 'dr' }, rows.slice(0, 8).map(line), rows.length > 8 ? h('div', {}, h('span', { class: 'dim' }, `And ${rows.length - 8} more.`)) : null)
        : h('p', {}, h('b', {}, moved ? 'No single use of a skill changes, but the whole fight does.' : 'Nothing measurable changes.'), notes.length ? ' Why:' : ` The range tried ${c ? c.tried : 'every'} skills with and without it.`),
      notes.length ? h('ul', { class: 'notes' }, notes.map((t) => h('li', {}, t))) : null];
  }
  function drawFair() {
    const wait = root.dataset.busy === '1', f = !wait && fair && !fair.error ? fair : null;
    const head = ch ? `${ch.why ? 'Preview' : 'Before and after'}: ${ch.label}` : 'Before and after';
    put(parts.fair, h('div', { class: 'whead' }, h('h3', {}, head), ch ? btn(ch.why ? 'Clear' : 'Undo', ch.why ? () => { ch = null; keep(drawBuild); askFair(); } : undo, '', { 'data-k': 'undo' }) : null),
      h('div', { class: 'diff', 'aria-live': 'polite' }, fair && fair.error ? h('p', {}, 'The range could not work that one out. Try another change.') : !f ? [h('p', { class: 'dim' }, ch ? 'Trying every skill with and without it...' : 'Fighting the average fight...'), bar100()]
        : ch ? changeCard() : [h('div', { class: 'bigft' }, h('span', { class: 'lab' }, `Damage per second, a ${f.seconds} second fight on average dice`), h('b', {}, num(f.after.dps))), h('p', { class: 'dim' }, 'Change any talent or skill. The old and new numbers show up here. Average dice means middle rolls, crits counted by their chance, and the same buttons in the same order, so luck cannot fool you.')]));
    const r = f && ch && ch.compare ? changeRows(ch.compare.skills, ch.b1.bar).find((x) => !x.usable) : null;
    const top = !ch ? `A ${f ? f.seconds : 60} second fight` : ch.label;
    put(parts.strip, h('span', { class: 'sl' }, h('b', {}, (ch && ch.why ? 'Preview: ' : '') + top), wait || !f ? 'Working it out...' : !ch ? `${num(f.after.dps)} damage per second` : r ? `${r.name} ${r.what} ${r.show(r.before)} to ${r.show(r.after)} (${deltaText(r.before, r.after, r.change)})` : deltaText(f.before.dps, f.after.dps) === 'no change' ? 'Nothing measurable changes' : `${num(f.before.dps)} to ${num(f.after.dps)} a second (${deltaText(f.before.dps, f.after.dps)})`),
      ch && f ? btn('Details', () => dialog(head, changeCard()), '', { 'data-k': 'more' }) : null, ch ? btn(ch.why ? 'Clear' : 'Undo', ch.why ? () => { ch = null; keep(drawBuild); askFair(); } : undo, '', { 'data-k': 'undo2' }) : null);
  }

  // ---------------------------------------------------------------- right: the target and the fight
  function drawTargets() {
    const set = (k) => (id) => { if (o[k] === id) return; o[k] = id; setEngine(); keep(drawTargets); askFair(); };
    put(parts.targets, h('div', { class: 'picks' }, pickRow('Target', TARGETS, o.target, set('target'), 'ot'), pickRow('Foe type', FOES, o.foe, set('foe'), 'of'), pickRow('You stand', SPOTS, o.spot, set('spot'), 'os'),
      pickRow('Foes hit back', { no: 'No', yes: 'Yes' }, o.hitBack ? 'yes' : 'no', (id) => { const v = id === 'yes'; if (v === o.hitBack) return; o.hitBack = v; setEngine(); keep(drawTargets); askFair(); }, 'oh')));
  }
  function drawBar() {
    put(parts.bar, b.bar.map((id, i) => { const a = A[id]; return h('button', { class: 'b sk', type: 'button', onclick: () => press(id), title: skillText(a), 'data-k': `p:${id}` }, h('span', { class: 'icw' }, icon(iconOf(a.id), 36), h('span', { class: 'cd' }), h('span', { class: 'cdn' })), h('span', { class: 'nm' }, a.name), h('span', { class: 'kb', 'aria-hidden': 'true' }, String(i + 1))); }));
  }
  function press(id) { if (S && S.hero.dead) { say(REFUSED.dead); return; } engine.tell({ t: 'press', id }); }
  function setPlay(p) { Object.assign(play, p); engine.tell({ t: 'play', ...p }); keep(drawControls); }
  function drawControls() {
    put(parts.ctl, btn(play.auto ? 'Auto-play: on' : 'Auto-play: off', () => setPlay({ auto: !play.auto }), play.auto ? 'go' : '', { 'aria-pressed': String(play.auto), 'data-k': 'auto' }), btn('Reset', reset, '', { 'data-k': 'reset' }),
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Speed' }, SPEEDS.map((s) => btn(`${s}x`, () => setPlay({ speed: s }), play.speed === s ? 'on' : '', { 'aria-label': `Speed ${s} times`, 'aria-pressed': String(play.speed === s), 'data-k': `x:${s}` }))));
  }
  function reset() { engine.tell({ t: 'reset' }); stage.clear(); }

  // ---------------------------------------------------------------- live numbers, about ten times a second
  const rowsOf = (el, n, make) => { while (el.children.length < n) el.append(make(el.children.length)); for (let i = 0; i < el.children.length; i++) el.children[i].hidden = i >= n; el.classList.toggle('empty', !n); };
  const text = (e, t) => { if (e.textContent !== t) e.textContent = t; };
  let heldHits = 0;                  // the list holds still under a pointer, so a tap lands on the hit it aimed at
  function liveHits(el, list) {
    rowsOf(el, list.length, () => { const e = h('button', { class: 'hrow', type: 'button', onclick: () => openHit(e.hit) }, h('span', {}), h('span', { class: 'hv' }), h('span', { class: 'why' }, 'why?')); return e; });
    list.forEach((x, i) => { const e = el.children[i]; e.hit = x.id; text(e.children[0], x.name + (x.periodic ? ', over time' : '') + (many() && !x.incoming ? `, ${o.target === 'bosspack' && x.foe === 0 ? 'boss' : `dummy ${x.foe + 1}`}` : '') + (x.result === 'block' ? ', blocked' : '')); text(e.children[1], whole(x.dealt) + (x.crit ? ' crit' : '')); e.children[1].className = `hv${x.crit ? ' crit' : ''}`; });
  }
  let sumKey = '', areaKey = '', buffKey = '';
  /** Area per skill and the buffs: redrawn only when a number on them moves. */
  function liveArea(s) {
    const rows = s ? areaRows(s.skills).slice(0, 9) : [];
    const ak = JSON.stringify(rows.map((r) => [r.id, r.perUse, r.most, Math.round(r.main), Math.round(r.others), r.area]));
    if (ak !== areaKey) {
      areaKey = ak;
      put(parts.area, rows.length ? rows.map((r) => h('div', { class: 'arow' }, icon(iconOf(r.id), 24), h('span', {}, h('b', {}, r.name), h('small', {}, r.area)),
        h('span', { class: 'pv' }, r.perUse ? `${num(r.perUse)} a use${r.most > 1 ? `, most ${r.most}` : ''}` : ''),
        h('span', { class: 'split', role: 'img', 'aria-label': `${whole(r.main)} on the main target, ${whole(r.others)} on others` }, h('span', { style: `width:${Math.round(100 * (1 - r.otherShare))}%` }), h('span', { class: 'oth', style: `width:${Math.round(100 * r.otherShare)}%` })),
        h('span', { class: 'sd' }, `Main ${whole(r.main)}, others ${whole(r.others)}${r.others ? ` (${pct(r.otherShare, 0)})` : ''}`))) : h('p', { class: 'dim' }, 'Nothing yet. Press a skill.'));
    }
    const bk = s ? JSON.stringify(s.buffs.map((x) => [x.id, Math.round(x.upOnYou * 100), Math.round(x.upOnFoes * 100), Math.round(x.added), Math.round(x.saved), x.crit, x.mostStacks, Math.round(x.stacks * 10)])) : '';
    if (bk !== buffKey) { buffKey = bk; put(parts.buffs, buffRows(s ? s.buffs : [])); }
  }
  function live() {
    if (!S) { text(parts.dps, '0'); text(parts.total, 'No damage yet'); for (const e of [parts.per, parts.log]) rowsOf(e, 0); parts.taken.hidden = true; text(parts.status, 'Press a skill to start, or turn on Auto-play.'); sumKey = ''; areaKey = buffKey = 'x'; }
    const s = S;
    if (s) {
      text(parts.dps, whole(s.dps)); text(parts.total, `${whole(s.total)} damage in ${clock(Math.floor(s.seconds))}, ${s.crits} of ${s.hits} hits were crits${s.refills ? `. Target refilled ${s.refills} ${s.refills === 1 ? 'time' : 'times'}` : ''}`);
      rowsOf(parts.per, Math.min(9, s.skills.length), () => { const e = h('button', { class: 'prow', type: 'button', onclick: () => openHit(e.hit) }, h('span', {}), h('span', {}), h('span', { class: 'pv' }), h('span', { class: 'pb' }, h('span', {}))); return e; });
      s.skills.slice(0, 9).forEach((k, i) => { const e = parts.per.children[i]; e.hit = k.last; const ic = b.cls + iconOf(k.id); if (e.icn !== ic) { e.icn = ic; put(e.children[0], icon(iconOf(k.id), 24)); } text(e.children[1], k.name); text(e.children[2], `${whole(k.total)}  ${pct(k.share, 0)}  ${k.hits} ${k.hits === 1 ? 'hit' : 'hits'}`); e.children[3].firstChild.style.width = `${100 * k.total / Math.max(1, s.skills[0].total)}%`; });
      if (performance.now() > heldHits) { liveHits(parts.log, s.last); liveHits(parts.takenLog, s.lastTaken); }
      const t = s.taken; parts.taken.hidden = !o.hitBack;
      if (o.hitBack) text(parts.takenLine, `${whole(t.total)} taken in ${t.hits} ${t.hits === 1 ? 'hit' : 'hits'}, ${t.blocked} blocked, ${whole(t.absorbed)} soaked by shields, ${whole(t.healed)} healed${t.cheatDeaths ? `, saved from death ${t.cheatDeaths} ${t.cheatDeaths === 1 ? 'time' : 'times'}` : ''}. Health ${whole(s.hero.hp)} of ${whole(s.hero.hpMax)}.`);
      const H = s.hero, out = [];
      if (H.dead) out.push(`Your hero fell after ${clock(s.seconds)}. Press Reset to go again.`);
      else {
        if (H.res) out.push(`${RES[H.res.kind] || H.res.kind} ${whole(H.res.cur)} of ${whole(H.res.max)}`);
        if (H.cast) out.push(`Casting ${(A[H.cast.id] || {}).name || ''} ${H.cast.left.toFixed(1)} s`);
        if (b.cls === 'inkblade') out.push(`Ink Marks ${H.marks}`);
        const au = (x) => x.name + (x.stacks > 1 ? ` x${x.stacks}` : '') + (x.left == null || x.left > 900 ? '' : ` ${clock(x.left)}`);
        out.push(...H.auras.map(au), ...s.foeAuras.slice(0, 5).map((x) => `On foe: ${au(x)}`));
        if (!s.started) out.push('Press a skill to start, or turn on Auto-play'); else if (s.waiting) out.push('The clock waits for your next skill');
      }
      text(parts.status, out.join('  |  '));
      b.bar.forEach((id, i) => { const e = parts.bar.children[i]; if (!e) return; const cd = s.cds[id], cast = H.cast && H.cast.id === id; e.querySelector('.cd').style.height = cast ? `${100 * H.cast.left / Math.max(0.05, H.cast.total)}%` : cd ? `${Math.min(100, 100 * cd.left / Math.max(0.05, cd.total))}%` : '0'; text(e.querySelector('.cdn'), cast ? 'cast' : cd ? String(Math.ceil(cd.left)) : ''); e.classList.toggle('busy', !!cd); e.classList.toggle('hot', !!cast || s.queued === id); });
      chart.live(s);
    } else chart.live({ trend: [], seconds: 0 });
    liveArea(s);
    const barSums = info ? Object.values(info.summonSkill).filter((x) => x.pet && b.bar.includes(x.skill)).map((x) => ({ ...x, name: x.name || A[x.skill].name })) : [];
    const key = s && s.summons.length ? JSON.stringify(s.summons) : `none:${barSums.map((x) => x.skill)}`;
    if (key !== sumKey) { sumKey = key; put(parts.sums, summonRows(s, barSums)); }
  }

  // ---------------------------------------------------------------- the frame
  const chart = createChart(), flat = createStage({ g, charArt, onPick: openHit, iconOf });
  // range3d lane: in 3D the fight picture is the 3D stage, with a button for the flat one; any trouble keeps the flat one
  let deep = null;
  if (stage3d) { try { deep = stage3d({ g, onPick: openHit, iconOf }); } catch (e) { console.warn('Lexicon Realms 3D: range stage', e); deep = null; } }
  let use3d = !!deep && pick3d;
  const shown = () => (use3d ? deep : flat);
  const stageBox = h('div', { class: 'stagebox' }, shown().el), viewSeg = h('div', { class: 'vseg' });
  const stage = {
    set(m, v) { flat.set(m, v); if (deep) deep.set(m, v); },
    clear(v) { flat.clear(v); if (deep) deep.clear(v); },
    draw(dt, hold) { if (use3d && deep.lost) setView(false, true); shown().draw(dt, hold); },
    get rings() { return shown().rings; },
  };
  function drawView() {
    if (!deep) return;
    put(viewSeg, h('div', { class: 'seg', role: 'group', 'aria-label': 'Fight picture' }, btn('3D view', () => setView(true), use3d ? 'on' : '', { 'aria-pressed': String(use3d), 'data-k': 'v:3d' }),
      btn('Flat view', () => setView(false), use3d ? '' : 'on', { 'aria-pressed': String(!use3d), 'data-k': 'v:flat' })));
  }
  function setView(on, broke = false) {
    if (broke) { try { deep.dispose(); } catch { /* already gone */ } deep = null; use3d = false; put(stageBox, flat.el); put(viewSeg); say('The 3D view stopped on this device. Showing the flat view.'); return; }
    if (!deep || on === use3d) return;
    use3d = on; pick3d = on; put(stageBox, shown().el); keep(drawView);
  }
  const hold = { onpointerdown: () => { heldHits = performance.now() + 700; }, onpointerenter: (e) => { if (e.pointerType === 'mouse') heldHits = performance.now() + 4000; }, onpointermove: (e) => { if (e.pointerType === 'mouse') heldHits = performance.now() + 4000; }, onpointerleave: () => { heldHits = Math.min(heldHits, performance.now() + 300); } };
  let parts = null;
  function build() {
    const P = { use: h('div', { class: 'use' }), mtabs: h('div', { class: 'mtabs', role: 'group', 'aria-label': 'Step' }), left: h('div', { class: 'col1' }), fair: h('div', { class: 'panel' }), targets: h('div', {}), status: h('div', { class: 'status' }), bar: h('div', { class: 'bar', role: 'group', 'aria-label': 'Skill bar' }), ctl: h('div', { class: 'ctl' }),
      dps: h('b', {}, '0'), total: h('span', {}), per: h('div', { class: 'per' }), log: h('div', { class: 'log', ...hold }), sums: h('div', {}), strip: h('div', { class: 'strip' }), takenLine: h('p', { class: 'dim' }), takenLog: h('div', { class: 'log', ...hold }), area: h('div', { class: 'per' }), buffs: h('div', {}) };
    P.taken = h('div', { class: 'panel', hidden: true }, h('h3', {}, 'What you took'), P.takenLine, P.takenLog);
    P.right = h('div', { class: 'col2' }, P.fair, h('div', { class: 'panel' }, deep ? h('div', { class: 'whead' }, h('h3', {}, 'Fight'), viewSeg) : h('h3', {}, 'Fight'), P.targets, deep ? stageBox : flat.el, P.status, P.bar, P.ctl), P.taken,
      h('div', { class: 'two' }, h('div', { class: 'panel' }, h('div', { class: 'bignum' }, h('span', { class: 'lab' }, 'Damage per second'), P.dps, P.total), h('figure', { class: 'fig' }, h('figcaption', {}, h('span', { class: 'lg' }, 'Last 5 seconds'), h('span', { class: 'lg dash' }, 'Whole fight')), chart), h('h4', {}, 'By skill: tap one for its last hit'), P.per),
        h('div', { class: 'panel' }, h('h4', { style: 'margin-top:0' }, 'Last hits: tap one to see why'), P.log, h('h4', {}, 'Summons and how long they last'), P.sums)),
      h('div', { class: 'two' }, h('div', { class: 'panel' }, h('h4', { style: 'margin-top:0' }, 'Area: foes each skill reached'), h('p', { class: 'dim' }, 'Main is the foe it aimed at. Others is what spread past it. Pick Pack of 5 or Boss and 4 to see it.'), P.area),
        h('div', { class: 'panel' }, h('h4', { style: 'margin-top:0' }, 'Buffs and auras'), h('p', { class: 'dim' }, 'Added is what this fight would lose without that one alone.'), P.buffs)));
    P.B = h('div', { class: 'B' }, P.left, P.right);
    parts = P;
    put(root, h('div', { class: 'top' }, h('h2', {}, 'Training range'), P.use, P.mtabs, btn('X', shell.close, 'close', { 'aria-label': 'Close the training range', 'data-k': 'close' })), P.B, P.strip, toast);
  }
  function setTab(t) {
    V.tab = t; parts.B.dataset.tab = t; parts.strip.classList.toggle('off', t !== 'build');
    keep(() => put(parts.mtabs, btn('1. Build', () => setTab('build'), t === 'build' ? 'on' : '', { 'aria-pressed': String(t === 'build'), 'data-k': 'm:build' }), btn('2. Fight and results', () => setTab('fight'), t === 'fight' ? 'on' : '', { 'aria-pressed': String(t === 'fight'), 'data-k': 'm:fight' })));
    live();
  }
  shell.keys((ev) => {
    const shade = [...root.querySelectorAll('.shade')].pop();
    if (ev.key === 'Escape' && shade) { shade.shut(); return true; }
    if (shade || ev.ctrlKey || ev.metaKey || ev.altKey || ev.repeat) return false;
    const n = /^Digit([1-8])$/.exec(ev.code) || /^Numpad([1-8])$/.exec(ev.code);
    if (n && b.bar[n[1] - 1]) { press(b.bar[n[1] - 1]); return true; }
    return false;
  });
  const hide = () => engine.tell({ t: 'play', paused: document.hidden || held > 0 });
  document.addEventListener('visibilitychange', hide);

  build();
  const first = CLASSES.includes(cls) ? cls : me ? me.cls : 'warden';
  swap(own && me ? ownBuild(content, save, me) : namedBuild(content, first, null, { ...std }));
  drawTargets(); drawControls(); drawView(); setTab('build');
  root.focus({ preventScroll: true });
  let last = performance.now();
  const frame = (now) => { raf = requestAnimationFrame(frame); const dt = Math.min(0.1, (now - last) / 1000); last = now; if (!document.hidden) stage.draw(dt, held > 0); };
  raf = requestAnimationFrame(frame);

  return {
    onState(m) { S = m; stage.set(m, view()); live(); },
    onProgress(m) { progress = m.of ? m.done / m.of : 0; const e = parts.fair.querySelector('.prog'); if (e) { e.firstChild.style.width = `${Math.round(progress * 100)}%`; e.setAttribute('aria-valuenow', String(Math.round(progress * 100))); } },
    onFail(m) { say(m.reason === 'resource' ? `Not enough ${RES[(S && S.hero.res && S.hero.res.kind)] || 'power'} for ${A[m.id].name}.` : REFUSED[m.reason] || 'That skill cannot be used right now.'); },
    stop() { cancelAnimationFrame(raf); raf = 0; clearTimeout(sayT); document.removeEventListener('visibilitychange', hide); if (deep) { try { deep.dispose(); } catch { /* already gone */ } deep = null; } },
    /** Drivers: what is on the screen. */
    get state() { return { build: b, options: { ...o }, play: { ...play }, change: ch, fair, busy: root.dataset.busy === '1', S, info, changes, running: raf !== 0, held, rings: stage.rings, view3d: use3d, can3d: !!deep, stage3d: deep ? { ...deep.dev } : null }; },
  };
}
