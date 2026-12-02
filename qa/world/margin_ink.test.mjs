// The ink rule (cap 50, stage 4, the Far Margin; D:/LQOnline/stage4/BRIEF_cap50_far_margin.md section 1.3, decision 3),
// played in the sim: drafted ground makes plain foes rise once a fight at 30% (elites 15%, rares and bosses never), a
// mark inked is inked for that hero for good (a 3 s cast broken by damage), the party shares the relief, the Blank
// Surveyor rubs the ground round his fight back to pencil, the Half-Drawn leave you be on ground you inked, notes for
// quests, kite points, first-ink XP, and the additive save field `margin` (SAVE_VERSION unchanged). On a cap 50 copy of
// the content (qa/world/_cap50.mjs); nothing here needs the shipped cap to be 50.
import { assert, eq } from './_harness.mjs';
import { contentOnly50, run, at } from './_cap50.mjs';
import { createWorld } from '../../src/sim/index.js';
import { ZONES } from '../../src/data/maps/index.js';
import { INK_DEFAULTS } from '../../src/sim/margin_ink.js';
import { SAVE_VERSION } from '../../src/ui/save.js';
import { MARKS } from '../../tools/maps/zone_far_margin.mjs';

const mark = (id) => MARKS.find((m) => m.id === id);
function world(seed = 5, level = 48) {
  const w = createWorld({ seed, content: contentOnly50('far_margin') });
  const id = w.addPlayer({ name: 'Odette', cls: 'warden', zone: 'far_margin', x: 71, y: 92 });
  w.setLevel(id, level);
  run(w, 3);
  return { w, id, e: w.get(id), MI: w.internals.marginInk };
}
const objOf = (w, id) => w.state.ents.find((o) => o.kind === 'object' && o.node && o.node.mark === id);
/** Ink a mark with the real interact: stand on its use cell, use it, wait out the cast. */
function ink(w, id, markId, ticks = 70) {
  const e = w.get(id), o = objOf(w, markId);
  e.x = o.x; e.y = o.y;
  w.enqueue(id, { t: 'interact', id: o.id });
  return run(w, ticks);
}
/** A plain foe of a template in an area (alive), engaged with the hero. */
function foeIn(w, id, template, area) {
  const MI = w.internals.marginInk;
  const m = w.state.ents.find((x) => x.kind === 'mob' && !x.dead && x.template === template && MI.areaAt('far_margin', Math.floor(x.x / 256), Math.floor((x.y - 1) / 256)) === area);
  assert(m, `${template} in ${area}`);
  m.tagger = id; m.threat = { [id]: 1 };
  return m;
}
const hit = (w, src, m) => { m.hp = Math.min(m.hp, 5); w.internals.combat.dealDamage(src, m, 5000, { ability: 'test', school: 'physical', canCrit: false, noArmor: true }); };

export const tests = [
  {
    name: 'ink rule: a plain foe on drafted ground rises once at 30% (it does not die, no loot, no kill credit); the second drop is death; the rule`s numbers',
    fn() {
      eq(INK_DEFAULTS.rise, 0.3); eq(INK_DEFAULTS.riseElite, 0.15); eq(INK_DEFAULTS.cast, 3);
      const { w, id, e, MI } = world();
      const m = foeIn(w, id, 'fm_eraser', 'fm_reach_s');
      assert(MI.drafted(m), 'the Reach is drafted for a new hero');
      const ev = [];
      hit(w, e, m); ev.push(...run(w, 1));
      assert(!m.dead && m.inkRose, 'it rose');
      eq(m.hp, Math.round(m.hpMax * 0.3), '30% of its health');
      assert(!ev.some((x) => x.type === 'death' && x.id === m.id), 'no death event');
      hit(w, e, m); run(w, 1);
      assert(m.dead, 'down for good the second time');
    },
  },
  {
    name: 'ink rule: an elite rises at 15%; the Blank Surveyor himself, a boss or a rare never rises; a foe off the marks` ground (the hub) never rises',
    fn() {
      const { w, id, e } = world();
      const m = foeIn(w, id, 'fm_eraser', 'fm_reach_s');
      m.mob = { ...(m.mob || {}), elite: true };
      hit(w, e, m); run(w, 1);
      eq(m.hp, Math.round(m.hpMax * 0.15), 'an elite: 15%');
      const s = w.state.ents.find((x) => x.kind === 'mob' && x.template === 'fm_blank_surveyor');
      s.tagger = id; s.threat = { [id]: 1 };
      hit(w, e, s); run(w, 1);
      assert(s.dead, 'the Surveyor stays down');
      const C = w.internals.content;
      const g = foeIn(w, id, 'fm_salt_gull', 'fm_pans_w');
      const saved = C.mobs.fm_salt_gull.rare; C.mobs.fm_salt_gull.rare = true;
      try { hit(w, e, g); run(w, 1); assert(g.dead, 'a rare stays down'); } finally { if (saved === undefined) delete C.mobs.fm_salt_gull.rare; else C.mobs.fm_salt_gull.rare = saved; }
      // the hub has no mark: a foe brought there does not rise
      const h = foeIn(w, id, 'fm_eraser', 'fm_reach_m');
      at(h, 72, 80);
      hit(w, e, h); run(w, 1);
      assert(h.dead, 'Unmarked is never drafted');
    },
  },
  {
    name: 'ink rule: inking a mark is a 3 s use; it inks that area for that hero for good; foes there stay down for them; first ink pays XP; using it again does nothing',
    fn() {
      const { w, id, e, MI } = world();
      const ev = ink(w, id, 'fm_mark_reach_s', 59);
      assert(ev.some((x) => x.type === 'cast_start' && x.src === id && x.ability === 'margin_ink' && x.castTicks === 60), 'a 3 s cast');
      assert(!(e.margin || []).length, 'not yet at 59 ticks');
      const ev2 = run(w, 3);
      eq((e.margin || []).join(), 'fm_mark_reach_s', 'inked');
      assert(ev2.some((x) => x.type === 'margin' && x.id === id && x.area === 'fm_reach_s'), 'the margin event');
      const xp = ev2.find((x) => x.type === 'xp' && x.id === id);
      assert(xp && xp.amount > 0, `first ink pays XP (${JSON.stringify(xp)})`);
      const m = foeIn(w, id, 'fm_eraser', 'fm_reach_s');
      assert(!MI.drafted(m), 'inked ground');
      hit(w, e, m); run(w, 1);
      assert(m.dead, 'no rise on inked ground');
      // the other areas are still drafted
      assert(MI.drafted(foeIn(w, id, 'fm_eraser', 'fm_reach_m')), 'the next area is still pencil');
      // a second use: nothing, no XP
      const ev3 = ink(w, id, 'fm_mark_reach_s');
      assert(ev3.some((x) => x.type === 'interact_fail' && x.reason === 'inked') && !ev3.some((x) => x.type === 'xp'), 'already inked');
    },
  },
  {
    name: 'ink rule: the cast breaks on damage (and walking off); a heal does not break it',
    fn() {
      const { w, id, e } = world();
      const o = objOf(w, 'fm_mark_pans_w');
      e.x = o.x; e.y = o.y;
      w.enqueue(id, { t: 'interact', id: o.id }); run(w, 20);
      e.hp -= 50;
      const ev = run(w, 2);
      assert(ev.some((x) => x.type === 'cast_stop' && x.src === id && x.reason === 'interrupt'), 'a hit breaks it');
      run(w, 60);
      assert(!(e.margin || []).length, 'not inked');
      // walking off breaks it too
      w.enqueue(id, { t: 'interact', id: o.id }); run(w, 10);
      at(e, mark('fm_mark_pans_w').x + 8, mark('fm_mark_pans_w').y + 4);
      const ev2 = run(w, 2);
      assert(ev2.some((x) => x.type === 'cast_stop' && x.reason === 'interrupt'), 'walking off breaks it');
      // a heal mid-cast is fine
      e.x = o.x; e.y = o.y; e.hp = Math.max(1, e.hp - 100);
      w.enqueue(id, { t: 'interact', id: o.id }); run(w, 10);
      e.hp = Math.min(e.hpMax, e.hp + 60);
      run(w, 60);
      eq((e.margin || []).join(), 'fm_mark_pans_w', 'inked through a heal');
    },
  },
  {
    name: 'ink rule: the party shares the relief (anyone in your party inked it: no rise for the party there) but each hero`s own map needs their own ink',
    fn() {
      const { w, id, e, MI } = world();
      const id2 = w.addPlayer({ name: 'Pell', cls: 'mender', zone: 'far_margin', x: 72, y: 90 });
      w.setLevel(id2, 48); run(w, 2);
      const f = w.get(id2);
      ink(w, id, 'fm_mark_reach_m');
      eq((e.margin || []).join(), 'fm_mark_reach_m');
      const m = foeIn(w, id2, 'fm_eraser', 'fm_reach_m');
      m.tagger = id2; m.threat = { [id2]: 1 };
      assert(MI.drafted(m), 'not in a party: still drafted for the friend');
      e.party = 7; f.party = 7;
      assert(!MI.drafted(m), 'in a party: the friend`s fight counts the party`s ink');
      hit(w, f, m); run(w, 1);
      assert(m.dead, 'no rise for the party');
      assert(!(f.margin || []).length, 'the friend`s own map is still blank (their own ink needed)');
      // a late helper who has not inked: the foe's threat list holds someone who did, so no rise
      e.party = null; f.party = null;
      const n = foeIn(w, id2, 'fm_eraser', 'fm_reach_m');
      n.threat = { [id2]: 1, [id]: 1 };
      assert(!MI.drafted(n), 'anyone fighting it inked it: no rise');
    },
  },
  {
    name: 'ink rule: the Blank Surveyor un-inks the ground round his fight (plain foes near him rise even on inked ground); the Half-Drawn leave a hero alone on ground the hero inked',
    fn() {
      const { w, id, e, MI } = world(9, 49);
      const s = w.state.ents.find((x) => x.kind === 'mob' && x.template === 'fm_blank_surveyor');
      ink(w, id, 'fm_mark_head_e');
      const m = foeIn(w, id, 'fm_copyist', 'fm_headland_e');
      at(m, Math.floor(s.x / 256) + 3, Math.floor((s.y - 1) / 256));
      assert(!MI.drafted(m), 'inked, the Surveyor at rest');
      s.ai.mode = 'combat'; s.ai.target = id; s.threat = { [id]: 1 };
      assert(MI.drafted(m), 'he fights: the ground round him is pencil again');
      hit(w, e, m); run(w, 1);
      assert(!m.dead && m.inkRose, 'it rose');
      // the Half-Drawn: sense -1 on ground the hero inked, the normal radius on drafted ground
      const hd = w.state.ents.find((x) => x.kind === 'mob' && x.template === 'fm_half_drawn' && !x.dead);
      eq(MI.sense(hd, e, 80), 80, 'drafted: they notice you');
      ink(w, id, 'fm_mark_hamlet');
      eq(MI.sense(hd, e, 80), -1, 'inked: they leave you be');
      eq(MI.sense(foeIn(w, id, 'fm_eraser', 'fm_hamlet'), e, 80), 80, 'only the Half-Drawn are calm');
    },
  },
  {
    name: 'ink rule: a quest that needs a mark`s survey note gets it on inking, and again from a mark already inked; a kite mark teaches its flight point',
    fn() {
      const { w, id, e } = world(11, 47);
      e.questsDone = [...(e.questsDone || []), 'lf_the_next_ridge', 'fm_over_the_ridge', 'fm_first_ink'];
      ink(w, id, 'fm_mark_reach_s');                       // inked before the quest
      const C = w.internals.content;
      const odile = w.state.ents.find((x) => x.kind === 'npc' && x.template === 'fm_odile');
      e.x = odile.x + 8 * 16; e.y = odile.y;
      w.enqueue(id, { t: 'quest_accept', quest: 'fm_three_marks_west', npc: odile.id }); run(w, 2);
      assert(e.quests.fm_three_marks_west, 'accepted');
      ink(w, id, 'fm_mark_reach_s');                       // touch it again: the note
      eq(e.quests.fm_three_marks_west.counts[0], 1, 'the south note from a mark already inked');
      ink(w, id, 'fm_mark_reach_m'); ink(w, id, 'fm_mark_reach_n');
      eq(e.quests.fm_three_marks_west.state, 'ready', `three notes (${JSON.stringify(e.quests.fm_three_marks_west)})`);
      assert(C.items.fm_note_reach_s && C.items.fm_note_reach_s.kind === 'quest', 'notes are quest items');
      ink(w, id, 'fm_mark_pans_e');
      assert((e.flights || []).includes('fm_kite_pans'), 'the Salt Pans kite point is known');
    },
  },
  {
    name: 'ink rule: the save field `margin` round-trips (only known marks), is additive (missing = none), and SAVE_VERSION is unchanged',
    fn() {
      eq(SAVE_VERSION, 2, 'no SAVE_VERSION bump');
      const { w, id } = world();
      ink(w, id, 'fm_mark_shingle_s');
      const s = w.saveFields(id);
      eq((s.margin || []).join(), 'fm_mark_shingle_s', 'saved');
      const w2 = createWorld({ seed: 6, content: contentOnly50('far_margin') });
      const id2 = w2.addPlayer({ name: 'Back', cls: 'warden', zone: 'far_margin', x: 71, y: 92, margin: [...s.margin, 'fm_mark_nowhere', 7] });
      eq((w2.get(id2).margin || []).join(), 'fm_mark_shingle_s', 'restored, unknown ids dropped');
      const id3 = w2.addPlayer({ name: 'Old', cls: 'warden', zone: 'far_margin', x: 71, y: 92 });
      eq((w2.get(id3).margin || []).length, 0, 'an old save: nothing inked');
      assert(!('margin' in w2.saveFields(id3)), 'no field written when empty');
      run(w2, 2);
      const snap = w2.snapshot();
      eq((snap.entities.find((x) => x.id === id2).margin || []).join(), 'fm_mark_shingle_s', 'the snapshot carries it (the 3D view and the minimap draw the hero`s own map)');
      eq(ZONES.far_margin.marks.length, 10);
    },
  },
];
