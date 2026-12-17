// questfix (2026-12-17): every quest says what to do, and its map circle holds what it asks for. Data only.
import { assert, eq, content } from './_harness.mjs';
import { goalText, dropSources, tideWant, GOAL_VERBS, offerGoal } from '../../src/ui/quest_goal.js';
import { trackerRows } from '../../src/ui/layout.js';
import { eventLines } from '../../src/ui/eventlog.js';

const C = content();
const all = Object.values(C.quests).flatMap((q) => q.objectives.map((o, i) => ({ q, o, i, id: `${q.id}[${i}]` })));
const spawns = (mob) => Object.entries(C.zones).flatMap(([zone, Z]) => (Z.spawns || []).filter((s) => s.mob === mob).map((s) => ({ ...s, zone })));
const nodes = (item) => Object.entries(C.zones).flatMap(([zone, Z]) => (Z.nodes || []).filter((n) => n.item === item).map((n) => ({ ...n, zone })));
const within = (w, s, slack = 3) => w.zone === s.zone && Math.hypot(s.x + 0.5 - w.x / 16, s.y + 0.5 - w.y / 16) <= w.r / 16 + slack;

export const tests = [
  {
    name: 'quest goals: every goal line starts with a verb and has a place; a tide quest names its tide',
    fn() {
      const V = new RegExp(`^(${GOAL_VERBS.join('|')})\\b`), bad = [];
      for (const { o, id } of all) {
        const t = goalText(o, o.label, o.item ? dropSources(o.item) : []);
        if (!V.test(t)) bad.push(`${id}: ${t}`);
        if (/\u2014/.test(t)) bad.push(`${id}: dash`);
        if (!(o.where || []).length) bad.push(`${id}: no place`);
        for (const w of o.where || []) { const want = tideWant(o, C.zones[w.zone]); if (want && !t.includes(`${want} tide`)) bad.push(`${id}: does not say ${want} tide`); }
      }
      eq(bad.join('\n'), '', 'goal lines');
      eq(goalText({ kind: 'kill' }, 'Ink Slimes slain'), 'Slay Ink Slimes');
      eq(goalText({ kind: 'collect' }, 'Thornback hides', ['Thornback Wolf']), 'Collect Thornback hides (from Thornback Wolf)');
      eq(offerGoal(C.quests.vw_snappers_in_the_nets.objectives[0]), 'Defeat Mudsnappers (8)');
    },
  },
  {
    name: 'quest goals: each map circle has its foes or things in it, with enough of them; nodes have names; drops are at least 1 in 3',
    fn() {
      const bad = [];
      for (const { q, o, id } of all) {
        if (o.kind !== 'kill' && o.kind !== 'collect') continue;
        const n = o.item ? nodes(o.item) : [], drop = o.item ? Object.values(C.mobs).filter((m) => ((m.loot && m.loot.table) || []).some((t) => t.item === o.item)) : [];
        for (const x of n) if (!x.name || x.name === x.id) bad.push(`${id}: node ${x.id} has no name`);
        for (const m of drop) for (const t of m.loot.table) if (t.item === o.item && t.chance < 0.33) bad.push(`${id}: ${m.id} drops it at ${t.chance}`);
        const src = o.kind === 'kill' ? spawns(o.mob) : [...n, ...drop.flatMap((m) => spawns(m.id))];
        for (const w of o.where || []) {
          const same = src.filter((s) => s.zone === w.zone);
          if (!same.length || q.id === 'mr_wheel_still_turns') continue;                         // inside a dungeon (the circle is its door), a rare, or a place rule of its own
          if (!same.some((s) => within(w, s))) bad.push(`${id}: nothing in the circle at ${Math.round(w.x / 16)},${Math.round(w.y / 16)}`);
        }
        const same = src.filter((s) => (o.where || []).some((w) => w.zone === s.zone)), inside = same.filter((s) => o.where.some((w) => within(w, s)));
        if (same.length && q.id !== 'mr_wheel_still_turns' && inside.length * 2 < Math.min(o.count || 1, same.length)) bad.push(`${id}: ${inside.length} of ${same.length} in the circle for ${o.count}`);
      }
      eq(bad.join('\n'), '', 'circles');
    },
  },
  {
    name: 'quest tracker: a one-goal quest shows its goal on desktop and phone, and the tide line under it',
    fn() {
      const wrap = (s, w) => { const out = ['']; for (const k of s.split(' ')) { const l = out[out.length - 1]; if ((l + ' ' + k).length * 5 > w && l) out.push(k); else out[out.length - 1] = l ? `${l} ${k}` : k; } return out; };
      const q = { id: 'q', name: 'Stranded', areaName: 'The Drowned Quarter', note: 'High tide in 0:40', objectives: [{ text: 'Bandage stranded villagers at high tide', cur: 0, need: 5 }] };
      for (const compact of [false, true]) {
        const rows = trackerRows([q], compact ? 150 : 184, wrap, (s) => s.length * 5, { areas: true, compact });
        eq(rows.filter((r) => r.kind === 'obj').map((r) => r.text).join(' '), q.objectives[0].text, `compact ${compact}`);
        eq(rows.filter((r) => r.kind === 'note').length, 1);
        eq(rows.find((r) => r.kind === 'quest').right, '0/5');
      }
      const L = (ev) => eventLines(ev, { me: 1 }).map((x) => x.text).join();
      assert(/interrupted/.test(L({ type: 'cast_stop', src: 1, ability: 'quest_channel', reason: 'interrupt' })) && !/spell/.test(L({ type: 'cast_stop', src: 1, ability: 'quest_channel', reason: 'interrupt' })), 'a broken rescue is not "your spell"');
      assert(/quests needs/.test(L({ type: 'interact_fail', src: 1, reason: 'not_needed' })), 'why not');
    },
  },
];
