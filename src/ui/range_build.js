// The training range's build sheet (BACKLOG 167): what is picked on the left side, and what one tap on it means. Pure:
// no DOM, no sim, no damage. The engine (src/range/) has the last word on the talent rules; this file words a refusal.
//
// A build: { who: 'std' | 'me', cls, level, gear, ranks: { node: n }, passives: [ids], bar: [ids], named: a build's id or null }
import { b2Class, nodeWhy, whyText, trackSpend } from './talents2.js';
import { createData } from '../sim/data.js';      // skill link slots: the "Works with" line (read-only probe)
import { linkTooltip } from '../sim/links.js';

export const BAR_MAX = 8;
// the pack and the boss's four stand about a tile apart, so a circle or a cone reaches some and not others (src/sim/range.js CLUSTER)
export const TARGETS = { one: { name: 'One dummy', kind: 'single' }, pack: { name: 'Pack of 5', kind: 'pack', count: 5, layout: 'cluster' }, boss: { name: 'Boss', kind: 'boss' },
  bosspack: { name: 'Boss and 4', kind: 'boss', adds: 4, layout: 'cluster' } };
export const FOES = { plain: { name: 'Plain', traits: [] }, armored: { name: 'Armored', traits: ['armored'] }, fast: { name: 'Fast', traits: ['fast'] }, caster: { name: 'Caster', traits: ['caster'] } };
export const SPOTS = { close: { name: 'Close', px: 24 }, far: { name: 'Far, 7 tiles', px: 112 } };
const RANGED = ['mender', 'scribe', 'wayfinder'];

export const isPassive = (a) => !!(a && a.passive && typeof a.passive === 'object');
const tables = new WeakMap();
/** Every skill and passive pick by id (the talents' own ones too), as the sim reads them. */
export function skillTable(content) {
  let t = tables.get(content);
  if (!t) tables.set(content, (t = { ...content.abilities, ...((content.builds2 || {}).abilities || {}) }));
  return t;
}
export const classSkills = (content, cls) => Object.values(skillTable(content)).filter((a) => a.cls === cls);
/** Does this skill hurt a foe (so it belongs on a first bar)? A look at the data, not a sum. */
export const hurts = (a) => /"type":"damage"|"stat":"damageTaken","mul":1\.|"stat":"damageDone","mul":[12]\.|"copy"/.test(JSON.stringify([a.effects, a.land, a.area]));

/** Worth a "No damage" tag: nothing in its data or its words is about dealing damage. */
export const harmless = (a) => !hurts(a) && !/damage|\bdeals?\b|as ink/i.test(a.text || '');

/** The engine's target options for what is picked. */
export function targetSpec(o) {
  const t = TARGETS[o.target] || TARGETS.one;
  return { kind: t.kind, ...(t.count ? { count: t.count } : {}), ...(t.adds ? { adds: t.adds } : {}), ...(t.layout ? { layout: t.layout } : {}), distance: (SPOTS[o.spot] || SPOTS.close).px, traits: (FOES[o.foe] || FOES.plain).traits.slice(), hitBack: !!o.hitBack };
}
export const firstSpot = (cls) => (RANGED.includes(cls) ? 'far' : 'close');
/** What the engine needs of a build. */
export const engineSpec = (b) => ({ cls: b.cls, level: b.level, gear: b.gear, ranks: b.ranks, passives: b.passives });

function fillBar(content, cls, want) {
  const all = classSkills(content, cls).filter((a) => !isPassive(a)), by = new Map(all.map((a) => [a.id, a]));
  const first = want.filter((id) => by.has(id) && hurts(by.get(id))), rest = all.filter((a) => hurts(a)).sort((a, b) => a.learnLevel - b.learnLevel).map((a) => a.id);
  return [...new Set([...first, ...rest])].slice(0, BAR_MAX);
}
/** A named build at a level: its talent path as far as the points go, its picks, and eight skills that hurt. */
export function namedBuild(content, cls, id, hero) {
  const cd = content.builds2.classes[cls], b = cd.builds.find((x) => x.id === id) || cd.builds.find((x) => x.id === cd.defaultBuild) || cd.builds[0];
  const ranks = {};
  for (const n of b.path.slice(0, hero.level)) ranks[n] = (ranks[n] || 0) + 1;
  const picks = Object.entries(b.picks || {}).filter(([lv]) => hero.level >= Number(lv)).map(([, x]) => x);
  const sigs = [...new Set([b.signature, ...(b.signatures || [])])].filter(Boolean);
  return { ...hero, cls, ranks, passives: picks.filter((x) => isPassive(skillTable(content)[x])), named: b.id,
    bar: fillBar(content, cls, [...(content.classes[cls].startBar || []), sigs[0], ...picks, ...sigs.slice(1)]) };
}
/** The standard hero: the highest level, the standard kit for it. */
export const standardHero = (content) => ({ who: 'std', name: null, level: content.progression.maxLevel, gear: 'standard' });
/** The player's own hero from a save (or the live hero's save fields): a copy, never the save itself. Null if unusable. */
export function ownHero(content, save) {
  if (!save || !content.builds2.classes[save.cls] || !(save.level >= 1)) return null;
  const gear = {};
  for (const [slot, v] of Object.entries(save.equip || {})) { const id = v && (typeof v === 'string' ? v : v.item); if (id && content.items[id]) gear[slot] = JSON.parse(JSON.stringify(v)); }
  return { who: 'me', name: String(save.name || 'Your hero'), look: save.look || 0, cls: save.cls, level: Math.min(content.progression.maxLevel, save.level | 0), gear };
}
/** The player's own hero as it is today: talents, passive picks and bar from the save. */
export function ownBuild(content, save, hero) {
  const cd = content.builds2.classes[hero.cls], known = save.known || [];
  const ranks = {};
  for (const [id, n] of Object.entries((save.build && save.build.ranks) || {})) if (cd.nodes[id] && n > 0) ranks[id] = n;
  const passives = [];
  for (const p of (content.builds2.skillPicks || {})[hero.cls] || []) { const id = p.options.find((x) => known.includes(x) && isPassive(skillTable(content)[x])); if (id) passives.push(id); }
  const mine = (save.bar || []).filter((id) => skillTable(content)[id] && skillTable(content)[id].cls === hero.cls && !isPassive(skillTable(content)[id]));
  const bar = [...new Set(mine)].slice(0, BAR_MAX);
  return { who: 'me', name: hero.name, look: hero.look, cls: hero.cls, level: hero.level, gear: hero.gear, ranks, passives, bar: bar.length ? bar : fillBar(content, hero.cls, []), named: null };
}

export const points = (b) => { const s = trackSpend(b2Class(b.cls), b.ranks); return { ...s, total: b.level, free: b.level - s.spent }; };
const forkOther = (cd, n) => (n.fork ? Object.values(cd.nodes).find((m) => m.id !== n.id && m.track === n.track && m.tier === n.tier && m.fork) || null : null);
/**
 * One tap on a talent: { next (the build after), change (for the engine's compare), name, label, why }. `why` is the
 * reason it cannot be added, in words ('' when it can); the compare still answers what it would do. A fork swaps sides.
 */
export function stepTalent(b, id, to) {
  const cd = b2Class(b.cls), n = cd.nodes[id], was = b.ranks[id] || 0, r = Math.max(0, Math.min(n.maxRanks, to)), ranks = { ...b.ranks };
  const other = r > 0 ? forkOther(cd, n) : null, swap = other && ranks[other.id] ? other : null;
  if (swap) delete ranks[swap.id];
  const t = cd.tracks.find((x) => x.id === n.track), have = trackSpend(cd, ranks).byTrack[n.track] || 0;
  const why = r > was ? nodeWhy(cd, { ranks }, b.level, b.level - trackSpend(cd, ranks).spent, id) : '';
  if (r) ranks[id] = r; else delete ranks[id];
  const label = swap ? `${n.name} in place of ${swap.name}` : n.maxRanks === 1 ? `${n.name} ${r ? 'added' : 'taken off'}` : `${n.name} ${was} to ${r}`;
  return { next: { ...b, ranks, named: null }, change: { node: id, ranks: r, ...(swap ? { remove: { [swap.id]: 1 } } : {}) }, name: n.name, label, plain: swap ? label : `${n.name} ${was} to ${r}`,
    why: why ? whyText(why, n, t, have) : '' };
}
/** One tap on a passive pick: on (the other side of its pick goes off) or off. */
export function stepPassive(content, b, id) {
  const on = !b.passives.includes(id), pick = ((content.builds2.skillPicks || {})[b.cls] || []).find((p) => p.options.includes(id));
  const other = on && pick ? b.passives.find((x) => x !== id && pick.options.includes(x)) : null, name = skillTable(content)[id].name;
  return { next: { ...b, named: null, passives: b.passives.filter((x) => x !== id && x !== other).concat(on ? [id] : []) }, change: { passive: id, on }, name,
    label: other ? `${name} in place of ${skillTable(content)[other].name}` : `${name} ${on ? 'on' : 'off'}`, why: '' };
}
/** One tap on a skill: onto the bar or off it. { next } or { no: the reason }. */
export function stepSkill(content, b, id) {
  const name = skillTable(content)[id].name;
  if (b.bar.includes(id)) return b.bar.length < 2 ? { no: 'Keep at least one skill on the bar.' } : { next: { ...b, bar: b.bar.filter((x) => x !== id) }, label: `${name} off the bar`, name };
  return b.bar.length >= BAR_MAX ? { no: `The bar holds ${BAR_MAX} skills. Take one off first.` } : { next: { ...b, bar: b.bar.concat(id) }, label: `${name} on the bar`, name };
}

/** A talent's words at a rank. */
export const talentText = (n, r) => String(n.text || '').replace(/\{r\*([\d.]+)\}/g, (_, k) => String(Math.round(Math.max(1, r) * Number(k) * 100) / 100));
/** A skill's words with no numbers the sheet would have to work out: the range measures those. */
export function skillText(a) {
  return String(a.text || '').replace(/^Passive\. /, '')
    .replace(/ for \{(heal|hot)\}/g, '').replace(/\{(dmg|dot|absorb)\} (light |fire |ink |shadow |nature )?damage/g, '$2damage').replace(/bleeds \{dot\} per mark/g, 'bleeds for each mark')
    .replace(/\{(dmg|dot)\}/g, 'damage').replace(/\{(heal|hot)\}/g, 'health').replace(/\{absorb\}/g, 'damage');
}

// ------------------------------------------------------------------------------------------------ skill link slots
const datas = new WeakMap();
/**
 * Skill link slots (?links=1: content.linkSlots): a link's "Works with" line for this range build (src/sim/links.js
 * linkTooltip on a throwaway hero with the build's skills and talents). '' with the flag off or for a skill that is not a
 * link, so the range reads as before.
 */
export function linkWorksLine(content, b, id) {
  const a = skillTable(content)[id];
  if (!content.linkSlots || !a || !a.linkKind) return '';
  let D = datas.get(content);
  if (!D) datas.set(content, (D = createData(content)));
  const e = { id: `range#${b.cls}`, kind: 'player', cls: b.cls, level: b.level, b2: true, talents: {}, build: { ranks: { ...(b.ranks || {}) } },
    known: [...new Set([...(b.bar || []), ...(b.passives || []).filter((x) => x !== id)])] };
  try { return linkTooltip(D, e, id); } finally { D.forget(e.id); }
}
