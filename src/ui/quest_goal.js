// Quest goal lines (questfix, 2026-12-17: two players could not work out what "Stranded" wanted). Pure: no canvas, no clock.
//
//   goalText(o, label, sources)     what to DO, starting with a verb: "Mudsnappers cleared" -> "Defeat Mudsnappers"
//   dropSources(item)               the names of the foes that drop a quest item, read from the mob tables
//   tideWant(o, zone)               'high' | 'low' when an objective can only be done at that tide, else null
//   tideNote(want, zone, tick)      "High tide now: 1:12 left" / "High tide in 0:45"
//   neededNodes(snap, me, quests)   the quest nodes this hero still needs that can be used right now (map marks, name labels)
import { MOBS } from '../data/mobs.js';
import { tideAt } from '../data/realm_cycles.js';

/** The words a goal line may start with (qa/tests/questgoal.test.mjs holds every quest to it). */
export const GOAL_VERBS = ['Ask', 'Bandage', 'Bring', 'Carry', 'Check', 'Climb', 'Collect', 'Copy', 'Cross', 'Defeat', 'Deliver', 'Drive', 'Find', 'Follow', 'Get', 'Give', 'Go',
  'Ink the', 'Let', 'Listen', 'Look', 'Mark', 'Meet', 'Open', 'Over', 'Pace', 'Reach', 'Read', 'Relight', 'Ring', 'See', 'Slay', 'Speak', 'Spy', 'Stand', 'Step', 'Take', 'Through', 'Touch', 'Walk'];
const STARTS = new RegExp(`^(${GOAL_VERBS.join('|')})\\b`);
// what the older goal lines end their count with ("cleared", "put to rest"): dropped once the line has a verb in front
const DONE = new RegExp(`\\s+(?:${['put to rest', 'laid to rest', 'put down', 'laid down', 'put out', 'driven off', 'driven out', 'taken back', 'torn down', 'brought down', 'rubbed out', 'run off',
  'dried out', 'stilled', 'squashed', 'cleared', 'slain', 'found', 'saved', 'recovered', 'gathered', 'taken', 'held', 'rung', 'closed', 'swatted', 'crushed', 'stopped', 'defeated', 'broken', 'silenced', 'cut'].join('|')})(?=$|[ ,(])`, 'i');

export function goalText(o, label = (o && o.label) || '', sources = []) {
  if (!o || !label || STARTS.test(label)) return label;
  if (o.kind === 'kill') {
    const m = /^(.*) slain$/i.exec(label);
    return m ? `Slay ${m[1]}` : `Defeat ${label.replace(DONE, '')}`;
  }
  if (o.kind === 'collect') {
    const what = `Collect ${label.replace(DONE, '')}`;
    return sources.length && sources.length <= 2 && !/ from | \(/.test(label) ? `${what} (from ${sources.join(' or ')})` : what;
  }
  return label;
}

/** The goal as an offer lists it, before anything is counted: "Defeat Mudsnappers (8)". */
export const offerGoal = (o) => `${goalText(o, o.label, o.item ? dropSources(o.item) : [])}${o.count > 1 ? ` (${o.count})` : ''}`;

const srcMemo = new Map();
export function dropSources(item) {
  if (!srcMemo.has(item)) srcMemo.set(item, Object.values(MOBS).filter((m) => ((m.loot && m.loot.table) || []).some((t) => t.item === item)).map((m) => m.name));
  return srcMemo.get(item);
}

export function tideWant(o, zone) {
  if (!o || !zone || !zone.tide) return null;
  if (o.kind === 'kill') return (MOBS[o.mob] || {}).realmGate === 'tide' ? 'high' : null;
  if (o.kind !== 'collect') return null;
  const n = (zone.nodes || []).find((x) => x.item === o.item && x.tide);
  return n ? n.tide : null;
}

export function tideNote(want, zone, tick) {
  const t = want && tideAt(zone, tick || 0);
  if (!t) return '';
  const s = Math.max(0, Math.ceil(t.left)), clock = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const name = want === 'high' ? 'High tide' : 'Low tide';
  return (want === 'high') === t.high ? `${name} now: ${clock} left` : `${name} in ${clock}`;
}

export function neededNodes(snap, me, quests) {
  const want = new Set();
  for (const q of quests || []) if (!q.done) for (const o of q.objectives || []) if (o.item && o.cur < o.need) want.add(o.item);
  if (!want.size || !me) return [];
  return snap.entities.filter((e) => e.kind === 'object' && !e.dead && e.zone === me.zone && e.node && want.has(e.node.item)).map((e) => ({ id: e.id, name: e.name, x: e.x, y: e.y, template: e.template }));
}
