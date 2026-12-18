// Skill links (BACKLOG 199, docs/design/SKILL_LINKS.md). Pure. A link is an upgrade that changes every skill that IS
// something (a fire hit, a damage over time, an area skill, a skill with a cast), instead of one named skill. Talents
// already change named skills (`modAbility`); a link reads what a skill has become after those changes, so a conversion
// (a talent or passive that turns a skill's hit to fire) makes the fire links work with that skill. That is how builds
// combine: "does this upgrade work with my frost skill" has a real answer, and the tooltip says it.
//
// Where a link lives: `links: [...]` on any effect block the talent engine already reads (a Builds 2 node rank, a
// passive's `passive`, a set bonus, a legendary power). src/sim/data.js collects them like `modAbility` and calls
// applyLinks() once per skill, after the talent patches. The result is cached with the skill (no state, no hash change).
//
// Link shape:
//   { id, name, match: { tags: [all of], any: [one of], not: [none of] },
//     each: 'ability' | 'hit' | 'tick' | 'dot' | 'heal' | 'add',
//     school?: 'fire',            // 'hit' / 'tick' / 'dot' / 'add': only effects of this school (after conversions)
//     path?: 'mult',              // the field to change, from the skill ('ability') or from each matched effect
//     add? | mul?,                // the change. A link never sets: it adds, multiplies or adds an effect
//     floor?: 0.5,                // 'add' on a number: never below this
//     push?: { effect } }         // each: 'add': the effect added to the skill (once), aimed like its first matched hit
// Two passes, so links combine without loops: first every 'add' link (new effects), then the skill's tags are read
// again and every other link scales what is there (so a burn one link adds is made longer by another). A link never sees
// its own pass's output, and the order inside a pass is the hero's own order of sources (deterministic).
//
// Tags a skill can have (skillTags): hit, dot, heal, area, cast, move, summon, control, and school:<s> for every school
// its hits and damage over time carry (a hit's own school, else the skill's). Static conversions count: Pure Light
// (script all_light) makes physical hits light; Storm Arrows (talent mod stormShots) makes the listed shots nature. A
// conversion that comes from a buff (Storm Quiver's toggle) does not count yet: links are read when the build changes,
// not every hit (SKILL_LINKS.md, next nights).

const MOVE_KINDS = ['charge', 'leap', 'blink', 'blink_to', 'blink_behind'];
const CONTROL_FLAGS = ['stun', 'root', 'slow', 'incap', 'silence', 'fear'];
const isDamage = (f) => f && f.type === 'damage';
const ticksOf = (f) => (f && f.type === 'aura' && f.aura && f.aura.kind === 'debuff' && Array.isArray(f.aura.tick) ? f.aura.tick : []);
const isDot = (f) => ticksOf(f).some(isDamage);

/** What converts a physical hit for this hero and skill: { school } or null. ctx: { scripts: Set, mods: [] , ability } */
function converted(school, ctx) {
  if (school !== 'physical' || !ctx) return school;
  if (ctx.scripts && ctx.scripts.has('all_light')) return 'light';
  const storm = (ctx.mods || []).some((m) => m.stat === 'stormShots' && (m.add || 0) > 0 && !m.when
    && (m.ability == null || (Array.isArray(m.ability) ? m.ability.includes(ctx.ability) : m.ability === ctx.ability)));
  return storm ? 'nature' : school;
}
/** The school an effect deals, as this hero's static conversions leave it. */
export function effectSchool(ab, f, ctx) { return converted(f.school || ab.school || 'physical', ctx); }

/** Every tag of a skill (an effective ability: talent patches already applied). */
export function skillTags(ab, ctx = null) {
  const t = new Set();
  if (!ab || (ab.passive && typeof ab.passive === 'object')) return t;
  const fx = ab.effects || [];
  if ((ab.castTime || 0) > 0) t.add('cast');
  if (ab.area || fx.some((f) => f && (f.to === 'enemies' || f.to === 'allies'))) t.add('area');
  for (const f of fx) {
    if (!f) continue;
    if (isDamage(f)) { t.add('hit'); t.add(`school:${effectSchool(ab, f, ctx)}`); }
    if (isDot(f)) { t.add('dot'); for (const k of ticksOf(f)) if (isDamage(k)) t.add(`school:${effectSchool(ab, k, ctx)}`); }
    if (f.type === 'heal') t.add('heal');
    if (f.type === 'summon') t.add('summon');
    if (f.type === 'move' && (MOVE_KINDS.includes(f.kind) || f.to === 'self')) t.add('move');
    if (f.type === 'aura' && f.aura && f.aura.kind === 'debuff' && ((f.aura.flags || []).some((x) => CONTROL_FLAGS.includes(x)) || (f.aura.mods || []).some((m) => m.stat === 'slow'))) t.add('control');
  }
  return t;
}

/** Does a link's `match` fit these tags? */
export function matches(link, tags) {
  const m = link.match || {};
  if ((m.tags || []).some((x) => !tags.has(x))) return false;
  if (m.any && m.any.length && !m.any.some((x) => tags.has(x))) return false;
  if ((m.not || []).some((x) => tags.has(x))) return false;
  return true;
}

function getAt(root, path) {
  let o = root;
  for (const k of path.split('.')) { if (o == null || typeof o !== 'object') return undefined; o = o[k]; }
  return o;
}
/** One patch for `path` (from the ability root) that does the link's add or mul. null when it cannot apply. */
function opFor(link, root, path) {
  const cur = getAt(root, path);
  const isMult = /(^|\.)mult$/.test(path);
  if (cur == null && !isMult) return null;                   // the skill has no such number: the link leaves it
  if (cur != null && typeof cur !== 'number' && !(typeof cur === 'object' && 'mul' in link)) return null;
  if ('mul' in link) return cur == null ? { path, add: link.mul } : { path, mul: link.mul };      // a missing mult is 1
  if ('add' in link) {
    const have = cur == null ? 1 : cur;
    let add = link.add;
    if (link.floor != null && have + add < link.floor) add = link.floor - have;
    if (!add) return null;
    return cur == null ? { path, add: 1 + add } : { path, add };
  }
  return null;
}

/** The effects a link reaches inside a skill: [{ path, fx }] (paths from the ability root). */
function targetsOf(link, ab, ctx) {
  const out = [], fx = ab.effects || [];
  const schoolOk = (f) => !link.school || effectSchool(ab, f, ctx) === link.school;
  fx.forEach((f, i) => {
    if (!f) return;
    if (link.each === 'hit' && isDamage(f) && schoolOk(f)) out.push({ path: `effects.${i}`, fx: f });
    if (link.each === 'heal' && f.type === 'heal') out.push({ path: `effects.${i}`, fx: f });
    if (link.each === 'dot' && isDot(f) && (!link.school || ticksOf(f).some((k) => isDamage(k) && schoolOk(k)))) out.push({ path: `effects.${i}`, fx: f });
    if (link.each === 'tick') ticksOf(f).forEach((k, j) => { if (isDamage(k) && schoolOk(k)) out.push({ path: `effects.${i}.aura.tick.${j}`, fx: k }); });
  });
  return out;
}

/**
 * Apply every link that fits to `a` (a private copy of the skill: it is changed in place). `apply(a, patch)` is the
 * talent engine's applyPatch, passed in so both use one engine. Returns the patches made, in order, each
 * { id, path, add | mul | push, src, link }, so the training range can replay and name them.
 */
export function applyLinks(a, links, ctx, apply) {
  const made = [];
  if (!links || !links.length || !a || (a.passive && typeof a.passive === 'object')) return made;
  const put = (l, p) => { const q = { id: a.id, ...p, src: l.src || null, link: l.id }; apply(a, q); made.push(q); };
  // pass 1: links that add an effect
  let tags = skillTags(a, ctx);
  for (const l of links) {
    if (l.each !== 'add' || !matches(l, tags) || !l.push) continue;
    const hits = l.school || l.aim !== false ? targetsOf({ ...l, each: 'hit' }, a, ctx) : [];
    if (l.school && !hits.length) continue;
    const eff = JSON.parse(JSON.stringify(l.push));
    if (eff.to === undefined && hits.length && hits[0].fx.to) eff.to = hits[0].fx.to;
    if (!eff.key) eff.key = `link_${l.id}`;
    put(l, { path: 'effects', push: eff });
  }
  // pass 2: links that change numbers, reading the skill as pass 1 left it
  tags = skillTags(a, ctx);
  for (const l of links) {
    if (l.each === 'add' || !matches(l, tags)) continue;
    if (l.each === 'ability') { const p = opFor(l, a, l.path); if (p) put(l, p); continue; }
    for (const t of targetsOf(l, a, ctx)) { const p = opFor(l, a, `${t.path}.${l.path}`); if (p) put(l, p); }
  }
  return made;
}

/** Does this effect block hold links? (data.js and the training range use it to find link sources.) */
export const hasLinks = (fx) => !!(fx && Array.isArray(fx.links) && fx.links.length);

/**
 * The tooltip line for a link (or conversion) passive: which of the hero's skills it changes today, and, when it changes
 * none, what to pair it with (the passive's `pairs`: passive or talent ids). D: src/sim/data.js createData's result.
 *   "Works with: Strike, Sweeping Blow."
 *   "Works with none of your skills yet. With Forge Temper: Strike, Sweeping Blow, Anvil Drop, Gatewheel."
 */
export function linkTooltip(D, e, id) {
  const ab = D.abilities[id];
  if (!ab || !ab.passive) return '';
  const name = (x) => (D.abilities[x] || D.b2Index[x] || { name: x }).name;
  const list = (ids) => ids.map(name).join(', ');
  if (ab.linkKind === 'conversion') {
    const ch = Object.keys(D.talentInfo({ ...e, id: `${e.id}#conv`, known: [...(e.known || []), id] }).patches).filter((x) => (e.known || []).includes(x));
    D.forget(`${e.id}#conv`);
    return ch.length ? `Changes: ${list(ch)}.` : 'Changes none of your skills.';
  }
  const now = D.linkTargets(e, id);
  if (now.length) return `Works with: ${list(now)}.`;
  for (const p of ab.pairs || []) {
    const w = D.linkTargets(e, id, { with: [p] });
    if (w.length) return `Works with none of your skills yet. With ${name(p)}: ${list(w)}.`;
  }
  return 'Works with none of your skills yet.';
}
