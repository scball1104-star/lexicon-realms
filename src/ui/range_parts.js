// The training range's pieces (BACKLOG 167): small DOM builders, number formats, the page that shows a hit's chain, the
// before and after rows, the DPS line and the summons. They only format what the engine (src/range/range_host.js)
// reports: no damage is worked out here. Also the area and buff words (BACKLOG 198). The drawn stage is range_stage.js.

/** h('div', { class, onclick, ... }, kids): an element. */
export function h(tag, a, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(a || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v);
  }
  put(e, ...kids);
  return e;
}
export const put = (e, ...kids) => e.replaceChildren(...kids.flat(9).filter((c) => c != null && c !== false).map((c) => (c.nodeType ? c : document.createTextNode(String(c)))));
export const btn = (label, on, cls = '', a = {}) => h('button', { class: `b ${cls}`, type: 'button', onclick: on, ...a }, label);

export const whole = (x) => Math.round(x).toLocaleString('en-US');
/** A number as a reader wants it: whole from 1,000 up, one decimal under it, two under 10. */
export function num(x) {
  const a = Math.abs(x), d = a >= 1000 ? 0 : a >= 10 ? 1 : 2, v = Math.round(x * 10 ** d) / 10 ** d;
  return v.toLocaleString('en-US', { maximumFractionDigits: d });
}
export const pct = (x, d = 1) => `${Math.round(x * 100 * 10 ** d) / 10 ** d}%`;
const signed = (x) => (x < 0 ? `-${num(-x)}` : `+${num(x)}`);
const factor = (x) => `x${Math.round(x * 1000) / 1000}`;
export const clock = (s) => (s >= 60 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : `${Math.ceil(s)} s`);
const span = (s) => (s >= 60 && s % 60 === 0 ? `${s / 60} ${s === 60 ? 'minute' : 'minutes'}` : `${s} seconds`);
const same = (a, b) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a));

/** "+10%", "no change", "new". Pure. */
export function deltaText(a, b, change = null) {
  if (same(a, b)) return 'no change';
  const c = change != null ? change : a ? b / a - 1 : null;
  if (c == null) return 'new';
  return Math.abs(c) < 0.0005 ? `under ${c > 0 ? '+' : '-'}0.1%` : `${c >= 0 ? '+' : ''}${pct(c)}`;
}
/** "50 to 55 (+10%)", coloured by whether the change is good. */
export function fromTo(a, b, { show = num, better = 1, change = null } = {}) {
  const cls = same(a, b) ? 'same' : (b > a) === (better > 0) ? 'good' : 'bad';
  return h('span', { class: 'ft' }, h('span', { class: 'was' }, show(a)), ' to ', h('b', { class: cls }, show(b)), ' ', h('span', { class: `dl ${cls}` }, `(${deltaText(a, b, change)})`));
}

// ---------------------------------------------------------------- why a hit was that big
const PARTS = {
  base: ['Base', 'the skill itself'], flat: ['Added', 'flat amounts on top'], increased: ['Increased', 'these add together, then multiply once'], multiplied: ['Multiplied', 'each one multiplies on its own'],
  crit: ['Critical hit', ''], target: ['The foe', 'what it stops or lets through'], rounding: ['Rounding', 'the game deals whole numbers'], unattributed: ['Unattributed', 'the range could not name where this came from'],
};
function partText(l, p) {
  const name = p.name || 'Unnamed';
  if (p.add == null) return `${name} ${factor(p.mul)}`;
  return l.kind === 'target' && l.op === 'add' ? `${name} ${signed(p.add)}` : `${name} ${signed(p.add * 100)}%`;
}
/** The chain as rows of plain words: [{ head: [title, hint] }, { name, sub, op, run, lost }]. Pure (tests read it). */
export function chainRows(rows) {
  const out = [];
  let last = null;
  rows.forEach((l, i) => {
    if (l.kind !== last) { last = l.kind; out.push({ head: PARTS[l.kind] || [l.kind, ''] }); }
    const who = l.source ? l.source.name : null, plain = !who || who === l.name;
    const sub = [plain || l.name === 'Damage done' ? null : l.name, l.stacks ? `${l.stacks} stacks` : null, l.factor != null ? `${factor(l.factor)} on ${l.appliesTo === 'weapon' ? 'the weapon part' : 'the part above'}` : null, ...(l.parts || []).map((p) => partText(l, p))].filter(Boolean);
    out.push({ name: plain ? l.name : who, sub: sub.join(', '), op: l.op === 'mul' ? factor(l.value) : i === 0 ? num(l.value) : signed(l.value), run: num(l.run), lost: l.kind === 'unattributed' });
  });
  return out;
}
export function mathPage(hit, foeName) {
  let n = 0;
  const body = chainRows(hit.rows).map((r) => (r.head ? h('div', { class: 'msec' }, h('b', {}, `${++n}. ${r.head[0]}`), r.head[1] ? h('span', {}, r.head[1]) : null)
    : h('div', { class: `mrow${r.lost ? ' lost' : ''}` }, h('span', {}, r.name, r.sub ? h('small', {}, r.sub) : null), h('span', { class: 'op' }, r.op), h('span', { class: 'run' }, `= ${r.run}`))));
  const crit = hit.critSources.filter((c) => Math.abs(c.add) > 1e-9);
  const critLine = hit.incoming ? null : hit.critChance > 0 && crit.length
    ? h('p', {}, h('b', {}, `Crit chance ${pct(hit.critChance)}: `), `${crit.map((c) => `${c.name || 'Unnamed'} ${signed(c.add * 100)}%`).join(', ')}.`)
    : hit.crit ? null : h('p', {}, 'This damage cannot crit.');
  return [h('p', {}, hit.incoming ? 'On you' : `On ${foeName}`, hit.periodic ? ', damage over time' : '', hit.summon ? ', from what you put out' : '', hit.crit ? ', a critical hit' : '', hit.glancing ? ', a glancing blow' : '', '. The fight waits while this is open.'),
    h('div', { class: 'math' }, body, h('div', { class: 'mtot' }, h('span', {}, 'The real hit'), h('b', {}, `${whole(hit.dealt)} damage`))),
    hit.absorbed ? h('p', {}, `A shield soaked ${whole(hit.absorbed)} of it.`) : null,
    critLine,
    areaPage(hit, hit.incoming ? 'you' : foeName),
    hit.actsAlone ? h('p', {}, h('b', {}, 'Your own damage talents do not reach this summon. '), 'It strikes for itself with your level and power. Only bonuses made for the summon count.') : null,
    hit.unattributed ? h('p', {}, h('b', {}, 'Part of this hit is unattributed. '), 'The total is still the real one. The range just cannot say which rule made that step.') : null,
    h('p', { class: 'fine' }, 'Steps are in the order the game takes them. They are rounded to read. The game keeps every decimal until the end.')];
}

// ---------------------------------------------------------------- area and buffs (BACKLOG 198)
const T16 = (x) => num(x / 16);
const tileWord = (x) => `${T16(x)} ${x === 16 ? 'tile' : 'tiles'}`;
const AT = { self: 'round you', target: 'round the target', ground: 'where you aim', holder: 'round the foe it lands on', other: 'from the target' };
/** One shape a skill reaches, in words: "Cone, 2 tiles, 120 degrees, up to 4 foes". Pure. */
export function shapeText(a) {
  const most = a.max ? `, up to ${a.max} ${a.max === 1 ? 'foe' : 'foes'}` : '';
  switch (a.shape) {
    case 'circle': return `Circle, ${tileWord(a.radius)} ${AT[a.at] || AT.self}${most}`;
    case 'cone': return `Cone, ${tileWord(a.radius)} long, ${a.angle} degrees wide${most}`;
    case 'line': return `Line, ${tileWord(a.length)} long, ${tileWord(a.width)} wide${most}`;
    case 'near': return a.at === 'other' ? `Jumps to 1 foe within ${tileWord(a.radius)} of the target` : `Burst, ${tileWord(a.radius)} ${AT[a.at] || AT.self}${most}`;
    case 'bounce': return `Bounces to ${a.count} foes, each within ${tileWord(a.radius)} of the last`;
    case 'zone': return `Zone, ${tileWord(a.radius)} across from its middle${a.lasts ? `, lasts ${num(a.lasts)} s` : ''}`;
    case 'jump': return `Jumps to ${a.count} more ${a.count === 1 ? 'foe' : 'foes'} within ${tileWord(a.radius)} for ${pct(a.pct, 0)}`;
    default: return a.shape;
  }
}
/** A skill's whole reach in words; "One target" when nothing spreads. Pure. */
export const areaText = (list) => (list && list.length ? list.map(shapeText).join('. ') : 'One target');
/** The per-skill area rows: [{ id, name, area, perUse, most, main, others, otherShare }]. Pure (tests read it). */
export function areaRows(skills) {
  return skills.filter((k) => k.hits).map((k) => ({ id: k.id, name: k.name, area: areaText(k.area), spreads: !!(k.area && k.area.length),
    perUse: k.foesPerUse, most: k.mostFoes, uses: k.uses, casts: k.casts, main: k.onMain, others: k.onOthers, otherShare: k.total ? k.onOthers / k.total : 0 }));
}
/** Uptime in words: "on you 100%", "on foes 48%". Pure. */
export function upText(b) {
  const out = [];
  if (b.upOnYou > 0) out.push(`on you ${pct(b.upOnYou, 0)}`);
  if (b.upOnFoes > 0) out.push(`on foes ${pct(b.upOnFoes, 0)}`);
  return out.length ? `Up ${out.join(', ')} of the fight` : 'Not up yet';
}
/** What a buff did, in words. Pure. */
export function buffDid(b) {
  const out = [];
  if (b.added > 0.5) out.push(`added ${whole(b.added)} damage (${pct(b.share, 1)} of all)`);
  if (b.saved > 0.5) out.push(`kept ${whole(b.saved)} damage off you`);
  if (b.crit > 0) out.push(`crit chance ${signed(b.crit * 100)}%`);
  if (b.mostStacks > 1) out.push(`${Math.round(b.stacks * 10) / 10} stacks on average, ${b.mostStacks} at most`);
  return out.length ? out.join(', ') : 'No damage it added or saved was seen in this fight';
}
export function buffRows(buffs) {
  if (!buffs || !buffs.length) return [h('p', { class: 'dim' }, 'No buff or aura of yours yet. Blessings, Storm Quiver, stacking buffs and your summons\' auras show here once they are up.')];
  return buffs.map((b) => h('div', { class: 'sum buff' }, h('b', {}, b.name), h('span', {}, b.kind === 'debuff' ? 'on foes' : ''),
    h('span', { class: 'tb' }, h('span', { style: `width:${Math.round(100 * Math.max(b.upOnYou, b.upOnFoes))}%` })),
    h('span', { class: 'sd' }, `${upText(b)}. ${buffDid(b).replace(/^./, (x) => x.toUpperCase())}.`)));
}
/** The area part of a hit's page: this use of the skill, and the skill over the fight. */
export function areaPage(hit, foeName) {
  const u = hit.use;
  if (!u || hit.incoming) return null;
  const spread = u.area && u.area.length;
  const rows = [h('p', {}, h('b', {}, 'Reach: '), `${areaText(u.area)}.`)];
  if (hit.use.extra) rows.push(h('p', {}, 'This hit is an extra one: it jumped or was copied from a hit on another foe.'));
  rows.push(h('p', {}, h('b', {}, u.cast ? 'This cast: ' : 'This strike: '), `reached ${u.foes} ${u.foes === 1 ? 'foe' : 'foes'} for ${whole(u.total)} damage so far, ${whole(u.main)} of it on ${foeName === 'you' ? 'its target' : 'the one it aimed at'}${u.ring && u.ring.inShape > u.foes ? `. ${u.ring.inShape} stood in its shape` : ''}.`));
  if (spread || u.foesPerUse > 1) rows.push(h('p', {}, h('b', {}, 'Over the fight: '), `${num(u.foesPerUse)} foes a use on average, ${u.mostFoes} at most. ${whole(u.skillMain)} on the main target, ${whole(u.skillOthers)} on the others.`));
  return h('div', { class: 'areabox' }, h('div', { class: 'msec' }, h('b', {}, 'Area'), h('span', {}, 'measured in this fight')), rows);
}

// ---------------------------------------------------------------- before and after
const tiles = (x) => `${num(x / 16)} tiles`, secs = (x) => `${num(x)} s`;
const WHAT = { hit: ['hit'], total: ['all its damage'], critChance: ['crit chance', pct], healing: ['healing'], shield: ['shield'], cost: ['cost', num, -1], castTime: ['cast time', secs, -1], cooldown: ['cooldown', secs, -1],
  charges: ['charges'], range: ['reach', tiles], radius: ['area', tiles], duration: ['lasts', secs], copies: ['most out at once'] };
/** What changed, the bar's skills first: [{ id, name, what, when, before, after, change, show, better, usable }]. Pure. */
export function changeRows(skills, bar = []) {
  const out = [], on = (s) => (bar.includes(s.id) || s.id === 'auto' ? 1 : 0);
  for (const s of [...skills].sort((a, b) => on(b) - on(a))) {
    for (const c of s.changes) {
      if (c.what === 'usable') { out.push({ id: s.id, name: s.name, what: c.after ? 'can be used now' : 'can no longer be used', when: c.when, usable: true }); continue; }
      const hit = c.what === 'total' && s.changes.find((x) => x.what === 'hit' && x.when === c.when);
      if (hit && Math.abs((hit.change ?? 9) - (c.change ?? 9)) < 5e-4) continue;      // the same news twice
      const [what, show = num, better = 1] = WHAT[c.what] || [c.what];
      out.push({ id: s.id, name: s.name, what, when: c.when, before: c.before, after: c.after, change: c.change, show, better });
    }
  }
  return out;
}

// ---------------------------------------------------------------- DPS over time
export function createChart() {
  const c = h('canvas', { class: 'chart', role: 'img', 'aria-label': 'Damage per second over time' });
  c.live = (S) => {
    const w = c.clientWidth, H = c.clientHeight;
    if (!w) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(H * dpr); }
    const g = c.getContext('2d'), P = S.trend, T = Math.max(20, S.seconds), top = Math.max(50, ...P.map((p) => Math.max(p.dps, p.whole))) * 1.15, L = 46, B = H - 20;
    const X = (t) => L + (w - L - 8) * t / T, Y = (v) => B - (B - 8) * v / top;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, H); g.font = '12px system-ui,sans-serif';
    g.strokeStyle = 'rgba(249,215,122,.14)'; g.fillStyle = '#b9b2cc'; g.lineWidth = 1; g.textAlign = 'right';
    for (let i = 0; i <= 2; i++) { const v = top * i / 2; g.beginPath(); g.moveTo(L, Y(v) + 0.5); g.lineTo(w - 8, Y(v) + 0.5); g.stroke(); g.fillText(whole(v), L - 6, Y(v) + 4); }
    g.textAlign = 'left'; g.fillText('0 s', L, H - 4); g.textAlign = 'right'; g.fillText(clock(T), w - 8, H - 4);
    if (P.length < 2) return;
    const line = (k) => { g.beginPath(); P.forEach((p, i) => (i ? g.lineTo(X(p.t), Y(p[k])) : g.moveTo(X(p.t), Y(p[k])))); g.stroke(); };
    g.strokeStyle = '#ffb347'; g.lineWidth = 2; line('dps');
    g.setLineDash([5, 4]); g.strokeStyle = '#f3ead2'; g.lineWidth = 1.5; line('whole'); g.setLineDash([]);
  };
  return c;
}

// ---------------------------------------------------------------- summons
export function summonRows(S, barSummons) {
  if (!S || !S.summons.length) {
    const say = barSummons.map((s) => `${s.name} ${s.duration == null ? 'stays until it is sent away' : `lasts ${span(s.duration)}`}${s.max > 1 ? ` (up to ${s.max})` : ''}`).join('. ');
    return [h('p', { class: 'dim' }, say ? `On your bar: ${say}. Press it to see the clock.` : 'No summon on your bar. Add one in Skills to see how long it lasts.')];
  }
  return S.summons.map((s) => h('div', { class: 'sum' }, h('b', {}, s.name + (s.out > 1 ? ` x${s.out}` : '')),
    h('span', {}, !s.uptime ? '' : !s.out ? 'gone' : s.remaining == null ? 'stays' : `${clock(s.remaining)} left${s.duration ? ` of ${clock(s.duration)}` : ''}`),
    h('span', { class: 'tb' }, h('span', { style: `width:${!s.out ? 0 : s.remaining == null || !s.duration ? 100 : Math.max(0, Math.min(100, 100 * s.remaining / s.duration))}%` })),
    h('span', { class: 'sd' }, `${s.uptime ? `Out ${pct(s.uptime, 0)} of the fight. ` : ''}${whole(s.total)} damage in ${s.hits} ${s.hits === 1 ? 'hit' : 'hits'}${s.hurt ? `. It took ${whole(s.hurt)}` : ''}.`)));
}
