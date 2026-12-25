// mistcue (2026-12-24): what a player is told about a boss waiting in the mist for its packs (Tarn Hollow's Hollowfang,
// src/sim/dungeons.js `waits`). The sim marks him in the snapshot (`mist: { left }`, src/sim/world.js publicEntity);
// this module turns that and the hero's own events into words. Pure: no DOM, no clock (node tests run it).
//
//   const cue = createMistCue()
//   cue.snap(snap, me)          -> [{ kind: 'lift', id, name, short }]   call once per snapshot: a mist that just lifted
//   cue.event(ev, me, snap)     -> null | { kind: 'first', id, name, short, left }   the first blocked blow or spell
//   cue.isMist(id, snap)        -> true while that foe is in the mist
//   mistLines.first(o) / .lift(o) / .failLine / .immuneLine(yours, name) / .tip(left, short)   the words (DRAFTS for Scott)
//
// "First" is once per boss per copy (a new copy is a new entity id, so a fresh run is told again).

// what waits with each boss, in plain words (the place data names only pack groups); a boss not listed: 'guards'
const KIN = { hollowfang: 'wolves' };
const kinOf = (template) => KIN[template] || 'guards';
/** "Hollowfang, Alpha of the Mist" -> "Hollowfang" */
export const shortName = (name) => String(name || 'It').split(',')[0].trim();

// DRAFT words for Scott (listed in D:/LQOnline/roadmap/done/mistcue.md)
export const mistLines = {
  /** the toast and chat line on the first blocked blow or spell */
  first: ({ short, template }) => `The mist shields ${short}. Slay his ${kinOf(template)} first.`,
  /** the banner when the mist lifts (title, sub) and its chat line */
  liftTitle: 'The mist lifts',
  liftSub: ({ short }) => `${short} can be fought now.`,
  liftLine: ({ name }) => `The mist lifts from ${name}. He can be fought now.`,
  /** a spell refused at a misted foe (cast_fail reason 'mist'), in place of "You need a target for that." */
  failLine: 'Your target is in the mist. Its pack must fall first.',
  /** an auto-attack or spell that lands on him while misted (damage result 'immune'), in place of "fails against" */
  immuneLine: (yours, name) => `${yours} is lost in the mist around ${name}.`,
  /** the mist mark's tooltip on the target frame */
  tipTitle: 'In the Mist',
  tip: ({ short, template, left }) => `No blow or spell can reach ${short} while his ${kinOf(template)} live${left != null ? ` (${left} left)` : ''}. Slay them and the mist lifts.`,
  /** the word over the target frame's health bar */
  barWord: 'In the Mist',
};

const byId = (snap, id) => (snap && snap.entities ? snap.entities.find((e) => e.id === id) : null) || null;
const isMistE = (e) => !!(e && e.mist && !e.dead);

export function createMistCue() {
  const told = new Set();          // boss ids the hero was told about (first blocked blow or spell)
  const seen = new Map();          // boss id -> { name, template, zone } while it stands in the mist in the hero's zone

  function snap(s, me) {
    const out = [];
    const meE = byId(s, me);
    if (!meE) { seen.clear(); return out; }
    for (const e of s.entities) if (e.kind === 'mob' && e.zone === meE.zone && isMistE(e)) seen.set(e.id, { name: e.name, template: e.template, zone: e.zone });
    for (const [id, o] of [...seen]) {
      if (o.zone !== meE.zone) { seen.delete(id); continue; }       // the hero left the place: nothing to announce
      const e = byId(s, id);
      if (!e || e.dead) { seen.delete(id); continue; }               // gone with the copy, or killed
      if (!e.mist) { seen.delete(id); out.push({ kind: 'lift', id, name: o.name, short: shortName(o.name), template: o.template }); }
    }
    return out;
  }

  function event(ev, me, s) {
    if (!ev || me == null) return null;
    let id = null;
    if (ev.type === 'damage' && ev.src === me && ev.result === 'immune') id = ev.dst;
    else if (ev.type === 'cast_fail' && ev.src === me && ev.reason === 'mist') { const meE = byId(s, me); id = meE ? meE.target : null; }
    else return null;
    const e = byId(s, id);
    if (!isMistE(e) || told.has(id)) return null;
    told.add(id);
    return { kind: 'first', id, name: e.name, short: shortName(e.name), template: e.template, left: e.mist.left };
  }

  return { snap, event, isMist: (id, s) => isMistE(byId(s, id)), get told() { return told; } };
}
