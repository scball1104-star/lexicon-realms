// Kindred Light and the Ink Hounds stay (lane stayall, 2026-12-17 night; after staypets, the Sand Kestrel). `object.stays`
// with a send-away rule `object.dismiss` (src/sim/combat.js sendAway): 'out' for the spirit, 'full' for the hounds. Both have
// health: it follows the owner's health and rests back to full out of combat (keepPet). A pet that falls is gone; the skill
// calls a new one on its own cooldown. Saves keep one entry per pet (The Fair Copy's second hound as `@hound2`).
import { createWorld } from '../../src/sim/index.js';
import { buildContent } from '../../src/data/maps/index.js';
import { B2_ABILITIES } from '../../src/data/builds2.js';
import { SCRIBE_ABILITIES } from '../../src/data/builds2_scribe.js';
import { abilityNumbers, setAbilityContent } from '../../src/ui/gamedata.js';
import { botPrepare } from '../sim/builds2.mjs';
import { assert, eq, fixtureContent, stepN, castNow, ofType } from '../sim/_fixtures.mjs';

const CONTENT = buildContent();
const KL = 'mender_kindred_light', LW = 'scribe_living_words', HOUND = 'scribe_ink_hound';
const dash = (s) => /[—–]/.test(s || '');

/** A Builds 2 hero in the fixture arena (real gear when it wears something, as qa/tests/margin_legends.test.mjs). */
function H(cls, { wear = [], known = [], mobs = [], level = 30, target = true } = {}) {
  const content = { ...fixtureContent({ builds2: true, items: CONTENT.items }), classGear: CONTENT.classGear, armorTypes: CONTENT.armorTypes };
  const world = createWorld({ seed: 5, content });
  const pid = world.addPlayer({ name: 'Tester', cls, zone: 'arena', x: 10, y: 15, level, gearMode: 'design' });
  const p = world.get(pid), C = world.internals;
  for (const k of known) C.prog.learn(p, k);
  p.build.firstKill = true;
  if (wear.length) {
    p.gearMode = null; p.equip = {};
    for (const id of wear) { const d = CONTENT.items[id]; p.equip[d.slot] = { item: id, inst: { ilvl: d.level, rarity: d.rarity, affixes: [] } }; }
  }
  C.data.forget(p.id); C.stats.recalc(p);
  p.hp = p.hpMax; p.res.cur = p.res.max;
  const foes = mobs.map(([tpl, mx, my]) => world.get(world.spawnMob({ mob: tpl, zone: 'arena', x: mx, y: my ?? 15, wander: 0 })));
  if (foes[0] && target) world.enqueue(pid, { t: 'target', id: foes[0].id });
  world.step();
  return { w: world, pid, p, C, foes, m: foes[0] || null };
}
const free = (w, p) => { for (let i = 0; i < 400 && (w.tick < p.gcdUntil || p.cast); i++) w.step(); };
const castDone = (w, pid, ab) => { const p = w.get(pid); free(w, p); const ev = castNow(w, pid, ab); for (let i = 0; i < 200 && p.cast; i++) ev.push(...w.step()); return ev; };
const mine = (w, pid, id) => w.state.ents.filter((o) => o.kind === 'object' && o.obj && o.owner === pid && o.obj.def.id === id);
// the foe hits back: keep the hero and her pets whole while a test only counts time or bites
const topUp = (h) => () => { h.p.hp = h.p.hpMax; for (const o of h.w.state.ents) if ((o.kind === 'object' && o.owner === h.pid) || h.foes.includes(o)) o.hp = o.hpMax; };
const fight = (h) => { h.m.threat[h.p.id] = 50; h.C.ai.engage(h.m, h.p); };
const ooc = (h) => { for (const m of h.foes) { m.dead = true; m.threat = {}; } h.w.enqueue(h.pid, { t: 'target', id: null }); for (let i = 0; i < 400 && h.p.inCombat; i++) h.w.step(); };

export const tests = [
  { name: 'stayall data: Kindred Light and Living Words stay (no duration), each with its send-away rule; the text and tooltip say so', fn() {
    const kl = B2_ABILITIES[KL].effects[0].object, lw = SCRIBE_ABILITIES[LW].effects[0].object;
    eq(kl.stays, true); eq(kl.duration, undefined); eq(kl.dismiss, 'out'); eq(kl.max, 1); eq(kl.hpPct, 0.4);
    eq(lw.stays, true); eq(lw.duration, undefined); eq(lw.dismiss, 'full'); eq(lw.max, 2); eq(lw.hpPct, 0.35);
    for (const id of [KL, LW]) {
      const a = { ...B2_ABILITIES, ...SCRIBE_ABILITIES }[id];
      assert(/stays with you/.test(a.text) && /send (it|them) away/.test(a.text) && !/ for \d+ s/.test(a.text) && !dash(a.text), a.text);
    }
    setAbilityContent(CONTENT.abilities, CONTENT.mobAbilities);
    for (const id of [KL, LW]) {
      const lines = abilityNumbers(id, { level: 20 });
      eq(lines.filter((l) => /Stays until you send it away/.test(l)).length, 1, lines.join(' | '));
      assert(!/undefined|NaN|null|Infinity/.test(lines.join(' ')), 'no nonsense numbers');
    }
  } },

  { name: 'stayall Kindred Light: no end time, it outlives the old 60 s in a long fight, and a call in the fight is refused at no cost', fn() {
    const h = H('mender', { known: [KL], mobs: [['dummy_30', 12, 15]] });
    castDone(h.w, h.pid, KL);
    const sp = mine(h.w, h.pid, KL)[0];
    assert(sp, 'a spirit'); eq(sp.obj.until, null, 'no end time');
    fight(h); stepN(h.w, 20 * 130, topUp(h));
    eq(mine(h.w, h.pid, KL)[0], sp, 'the same spirit after 130 s');
    h.p.cd[KL] = 0;
    const mana = h.p.res.cur, ev = castNow(h.w, h.pid, KL);
    eq(ofType(ev, 'cast_fail', (e) => e.ability === KL && e.reason === 'combat').length, 1, 'refused');
    assert(!h.p.cast && h.p.res.cur >= mana, 'no cast, no mana');
  } },

  { name: 'stayall Kindred Light: out of combat with no foe targeted a call sends it away (free, no cooldown), not in its first 3 s; the next call brings a new one', fn() {
    const h = H('mender', { known: [KL] });
    castDone(h.w, h.pid, KL);
    const sp = mine(h.w, h.pid, KL)[0];
    free(h.w, h.p); h.p.cd[KL] = 0;
    castNow(h.w, h.pid, KL);
    eq(mine(h.w, h.pid, KL)[0], sp, 'a double press keeps it');
    stepN(h.w, 70);
    const mana = h.p.res.cur, ev = castNow(h.w, h.pid, KL);
    eq(mine(h.w, h.pid, KL).length, 0, 'sent away');
    eq(ofType(ev, 'despawn', (e) => e.id === sp.id && e.reason === 'dismissed').length, 1, 'as dismissed');
    assert(h.p.res.cur >= mana && !h.p.cast && !(h.p.cd[KL] > h.w.tick), 'free, instant, no cooldown');
    castDone(h.w, h.pid, KL);
    const sp2 = mine(h.w, h.pid, KL)[0];
    assert(sp2 && sp2.id !== sp.id, 'a new spirit');
    // with a foe targeted (out of combat) the call does nothing to it
    const g = H('mender', { known: [KL], mobs: [['dummy_30', 30, 15]] });
    castDone(g.w, g.pid, KL); stepN(g.w, 70); g.p.cd[KL] = 0;
    castNow(g.w, g.pid, KL);
    eq(mine(g.w, g.pid, KL).length, 1, 'a foe targeted: it stays');
  } },

  { name: 'stayall health: a hurt spirit rests back to full out of combat (not in the fight); its share follows her health; killed, it is gone and comes back on the cooldown', fn() {
    const h = H('mender', { known: [KL], mobs: [['dummy_30', 12, 15]] });
    castDone(h.w, h.pid, KL);
    const sp = mine(h.w, h.pid, KL)[0];
    fight(h); stepN(h.w, 20);
    sp.hp = Math.round(sp.hpMax / 2); const half = sp.hp;
    stepN(h.w, 40);
    assert(sp.hp <= half, `no rest in the fight (${sp.hp} vs ${half})`);
    ooc(h);
    assert(!h.p.inCombat, 'out of combat');
    stepN(h.w, 20 * 30);
    eq(sp.hp, sp.hpMax, 'full after a rest');
    const max0 = sp.hpMax;
    h.p.hpMax = h.p.hpMax * 2; stepN(h.w, 2);
    eq(sp.hpMax, Math.round(h.p.hpMax * 0.4), 'its share follows her health'); assert(sp.hpMax > max0);
    h.C.stats.recalc(h.p); stepN(h.w, 2);
    eq(sp.hpMax, max0, 'and back');
    // killed: gone; the call waits for the cooldown
    const k = H('mender', { known: [KL], mobs: [['dummy_30', 12, 15]] });
    castDone(k.w, k.pid, KL);
    const s2 = mine(k.w, k.pid, KL)[0];
    k.C.combat.dealDamage(k.m, s2, s2.hp + 10, { ability: 'test', school: 'physical', canCrit: false });
    stepN(k.w, 2);
    eq(mine(k.w, k.pid, KL).length, 0, 'killed: gone');
    const left = (k.p.cd[KL] || 0) - k.w.tick;
    const ev = castNow(k.w, k.pid, KL);
    if (left > 1) eq(ofType(ev, 'cast_fail', (e) => e.ability === KL && e.reason === 'cooldown').length, 1, 'on its cooldown');
    k.p.cd[KL] = 0; castDone(k.w, k.pid, KL);
    eq(mine(k.w, k.pid, KL).length, 1, 'called again after it');
  } },

  { name: 'stayall Ink Hounds: no end time; a call adds the missing hound; with both out a call in the fight writes a fresh one in place of the most hurt (the oldest on a tie); out of combat with none targeted it sends both away', fn() {
    const h = H('scribe', { known: [LW], mobs: [['dummy_30', 12, 15]], target: false });
    castDone(h.w, h.pid, LW);
    eq(mine(h.w, h.pid, HOUND).length, 1);
    stepN(h.w, 70); h.p.cd[LW] = 0; castDone(h.w, h.pid, LW);
    const two = mine(h.w, h.pid, HOUND);
    eq(two.length, 2, 'the second is written, not a send-away'); eq(two[0].obj.until, null, 'no end time');
    // in the fight: the oldest is replaced
    h.w.enqueue(h.pid, { t: 'target', id: h.m.id }); fight(h); stepN(h.w, 20 * 60, topUp(h));
    eq(mine(h.w, h.pid, HOUND).length, 2, 'both past the old 45 s');
    // the foe hits hard: hold the hounds' health where the test puts it while the 2.5 s call is cast
    const castHeld = (hold) => { free(h.w, h.p); h.p.cd[LW] = 0; castNow(h.w, h.pid, LW); for (let i = 0; i < 200 && h.p.cast; i++) { hold(); h.w.step(); } };
    castHeld(() => { for (const o of mine(h.w, h.pid, HOUND)) o.hp = o.hpMax; });
    const after = mine(h.w, h.pid, HOUND);
    eq(after.length, 2); assert(!after.includes(two[0]) && after.includes(two[1]), 'both whole: the oldest replaced');
    // with one hurt, the hurt one is replaced, oldest or not
    const keep = after[0], hurt = after[1];
    castHeld(() => { keep.hp = keep.hpMax; hurt.hp = Math.round(hurt.hpMax * 0.3); });
    const again = mine(h.w, h.pid, HOUND);
    assert(again.includes(keep) && !again.includes(hurt), 'the most hurt replaced');
    // out of combat, no foe targeted: both sent away, free
    ooc(h); stepN(h.w, 70); h.p.cd[LW] = 0;
    const mana = h.p.res.cur, ev = castNow(h.w, h.pid, LW);
    eq(mine(h.w, h.pid, HOUND).length, 0, 'both sent away');
    eq(ofType(ev, 'despawn', (e) => e.reason === 'dismissed').length, 2);
    assert(h.p.res.cur >= mana && !h.p.cast, 'free and instant');
  } },

  { name: 'stayall walls: a hound on foot with a wall between it and its Scribe is back at her side after 1 s (it cannot path round)', fn() {
    const h = H('scribe', { known: [LW] });
    castDone(h.w, h.pid, LW);
    const hd = mine(h.w, h.pid, HOUND)[0];
    // the arena pillar stands at x 20, y 8 to 12 (qa/sim/_fixtures.mjs): she west of it, the hound east
    h.p.x = 18 * 256 + 128; h.p.y = 10 * 256 + 128; hd.x = 22 * 256 + 128; hd.y = 10 * 256 + 128;
    stepN(h.w, 10);
    assert(hd.x > 20 * 256, 'still behind the pillar at 0.5 s');
    stepN(h.w, 20);
    assert(Math.hypot(hd.x - h.p.x, hd.y - h.p.y) / 16 < 24, `back at her side (${(Math.hypot(hd.x - h.p.x, hd.y - h.p.y) / 16).toFixed(0)} px)`);
  } },

  { name: 'stayall The Fair Copy: the second hound keeps its no-bite rule while it stays (its own summon, not the first), and two calls never send them away by accident', fn() {
    const h = H('scribe', { wear: ['the_fair_copy'], known: [LW], mobs: [['dummy_45', 12, 15]], level: 45, target: false });
    castDone(h.w, h.pid, LW); h.w.step();
    const pair = mine(h.w, h.pid, HOUND);
    eq(pair.length, 2, 'two from one call');
    const second = pair.find((o) => o.obj.key === 'hound2');
    assert(second, 'the second word is marked');
    h.p.cd[LW] = 0; castDone(h.w, h.pid, LW); h.w.step();
    eq(mine(h.w, h.pid, HOUND).length, 2, 'a double press keeps them');
    assert(mine(h.w, h.pid, HOUND).every((o) => pair.includes(o)), 'the same two');
    h.w.enqueue(h.pid, { t: 'target', id: h.m.id }); fight(h);
    const ev = stepN(h.w, 20 * 20, topUp(h));
    assert(!second.obj.def.pet.effects.some((f) => f.type === 'damage'), 'still no bite in its rule');
    eq(ofType(ev, 'damage', (e) => e.src === second.id).length, 0, 'it never bites');
    assert(ofType(ev, 'damage', (e) => e.src !== second.id && pair.some((o) => o.id === e.src)).length >= 3, 'the first bites');
    // the save keeps which is which
    const C = h.C;
    eq(JSON.stringify(C.combat.stayingPets(h.p)), JSON.stringify([LW, `${LW}@hound2`]));
  } },

  { name: 'stayall saves: one entry per pet, both hounds back after a load; an old one-entry save gives one; bad entries are ignored; the spirit comes back too', fn() {
    const W = () => createWorld({ seed: 5, content: { ...CONTENT, spawns: [], nightSpawns: [] } });
    const spec = (cls, known) => ({ name: 'Tess', cls, level: 20, gearMode: 'design', known, zone: 'world', x: 160, y: 120 });
    const w = W(), pid = w.addPlayer(spec('scribe', [LW]));
    stepN(w, 25); castDone(w, pid, LW); stepN(w, 70); w.get(pid).cd[LW] = 0; castDone(w, pid, LW);
    eq(mine(w, pid, HOUND).length, 2);
    const save = JSON.parse(JSON.stringify({ ...w.saveFields(pid), known: w.get(pid).known, bar: w.get(pid).bar }));
    eq(JSON.stringify(save.build.pets), JSON.stringify([LW, LW]));
    const load = (s, cls = 'scribe') => { const v = W(); const id = v.addPlayer({ ...spec(cls, s.known), ...s }); v.step(); return { v, id }; };
    const a = load(save);
    const back = mine(a.v, a.id, HOUND);
    eq(back.length, 2, 'both back'); assert(back.every((o) => o.hp === o.hpMax), 'at full health');
    const one = load({ ...save, build: { ...save.build, pets: [LW] } });
    eq(mine(one.v, one.id, HOUND).length, 1, 'one entry, one hound');
    for (const pets of ['x', [null, 'nope', `${LW}@nope`, LW, LW, LW, LW]]) {
      const b = load({ ...save, build: { ...save.build, pets } });
      eq(mine(b.v, b.id, HOUND).length, pets === 'x' ? 0 : 2, JSON.stringify(pets));
      eq(b.v.state.ents.filter((e) => e.kind === 'object' && e.owner === b.id).length, pets === 'x' ? 0 : 2, 'nothing else summoned');
    }
    const m = W(), mid = m.addPlayer(spec('mender', [KL]));
    stepN(m, 25); castDone(m, mid, KL);
    const ms = JSON.parse(JSON.stringify({ ...m.saveFields(mid), known: m.get(mid).known, bar: m.get(mid).bar }));
    eq(JSON.stringify(ms.build.pets), JSON.stringify([KL]));
    const ml = load(ms, 'mender');
    eq(mine(ml.v, ml.id, KL).length, 1, 'the spirit is back');
  } },

  { name: 'stayall bots: the pre-pull step (qa/sim/builds2.mjs prepare) fills the hounds over the pulls and never sends them away', fn() {
    const h = H('scribe', { known: [LW], level: 30, target: false });
    const counts = [], ev = [];
    for (let i = 0; i < 6; i++) { botPrepare(h.w, h.pid, h.p, 'scribe'); ev.push(...stepN(h.w, 80)); counts.push(mine(h.w, h.pid, HOUND).length); }
    // the skill's 6 s cooldown lets the step write one hound a pull at first (as before); it never sends one away
    assert(counts.every((n, i) => i === 0 || n >= counts[i - 1]) && counts[counts.length - 1] === 2, counts.join(','));
    eq(ofType(ev, 'despawn', (e) => e.reason === 'dismissed').length, 0, 'none sent away');
  } },
];
