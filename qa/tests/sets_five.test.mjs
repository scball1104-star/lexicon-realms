// Sets lane (cap 40 stage 2; PLAN_cap50 6.5, BUILDS_2 6.5): the Watchtower class sets gain hands and feet (ilvl 38) and a
// 5-piece bonus, dropping in the Sealed Stacks (the Shelver the hands, the Blotter the feet, the Underreader the head,
// legs or chest again at 40) and now and then from the Pruner; a set piece dropped above its own item level carries
// stats for that level; the two cross-class sets (Wanderer's Road, Lanternbearer's). And the band: the 5-piece line is
// not a damage line, so it leaves the builds2 time to kill where the 3-piece set had it.
import { assert, eq } from './_helpers.mjs';
import { fixtureContent } from '../sim/_fixtures.mjs';
import { runBuild, NAMED_ALL, setHeroHook, bandOk } from '../sim/builds2.mjs';
import { createWorld, createRng } from '../../src/sim/index.js';
import { buildContent } from '../../src/data/maps/index.js';
import { createDloot } from '../../src/sim/dloot.js';
import { rollKill, resolveItem } from '../../src/sim/loot.js';
import { SETS, SET_LATE_SLOTS } from '../../src/data/items.js';
import { CROSS_SETS, WANDERER_BAND } from '../../src/data/sets_cross.js';
import { setItems, setSets, setWornSets } from '../../src/ui/gamedata.js';
import { itemTooltip } from '../../src/ui/menus.js';

const CONTENT = buildContent();
const CLASSES = ['warden', 'mender', 'scribe', 'wayfinder', 'inkblade'];
const BY_CLS = Object.fromEntries(Object.values(SETS).map((s) => [s.cls, s]));
const FIVE = ['head', 'legs', 'chest', 'hands', 'feet'];
const dash = (s) => /[\u2014\u2013]/.test(s || '');

const tests = [];
const T = (name, fn) => tests.push({ name, fn });

/** A hero of `cls` at `level` wearing `wear` (slot list) of its Watchtower set at ilvl `ilvl` (or each piece's own). */
function H(cls, { wear = [], ilvl = null, level = 40, also = [], friend = null } = {}) {
  const content = { ...fixtureContent({ builds2: true, items: CONTENT.items }), classGear: CONTENT.classGear, armorTypes: CONTENT.armorTypes,
    sets: CONTENT.sets, affixes: CONTENT.affixes || {} };
  const world = createWorld({ seed: 4, content });
  const pid = world.addPlayer({ name: 'Tester', cls, zone: 'arena', x: 10, y: 15, level, gearMode: 'design' });
  const p = world.get(pid), C = world.internals;
  p.gearMode = null;
  p.equip = {};
  const set = BY_CLS[cls];
  for (const slot of wear) {
    const id = set.pieces[slot][0];
    p.equip[slot] = { item: id, inst: { ilvl: ilvl || CONTENT.items[id].level, rarity: 'set', affixes: [] } };
  }
  for (const id of also) p.equip[CONTENT.items[id].slot] = { item: id, inst: { ilvl: CONTENT.items[id].level, rarity: 'set', affixes: [] } };
  C.data.forget(p.id);
  C.stats.recalc(p);
  p.hp = p.hpMax;
  let f = null;
  if (friend != null) { f = world.get(world.addPlayer({ name: 'Friend', cls: 'warden', zone: 'arena', x: 10 + friend, y: 15, level, gearMode: 'design' })); }
  const m = world.get(world.spawnMob({ mob: 'dummy_30', zone: 'arena', x: 12, y: 15, wander: 0 }));
  world.step();
  return { world, pid, p, C, m, set, f };
}

T('sets five: each Watchtower set is five pieces now, hands and feet ilvl 38 from the Sealed Stacks, a 2 / 3 / 5 bonus, the 5 a proc on its track skill, no dashes', () => {
  for (const cls of CLASSES) {
    const s = BY_CLS[cls];
    assert(s && s.tier === 'watchtower' && CONTENT.sets[s.id] === s, `${cls}: a Watchtower set in content`);
    eq(Object.keys(s.pieces).sort().join(), FIVE.slice().sort().join(), `${s.id}: five slots`);
    eq(Object.keys(s.bonus).join(), '2,3,5', `${s.id}: 2 / 3 / 5`);
    const five = s.bonus[5];
    assert(five.procs && five.procs.length === 1 && five.procs[0].direct && five.procs[0].ability, `${s.id}: the 5 is one direct proc on a skill`);
    assert(CONTENT.abilities[five.procs[0].ability] && CONTENT.abilities[five.procs[0].ability].cls === cls, `${s.id}: on a ${cls} skill`);
    assert(!dash(five.text) && !dash(s.name), `${s.id}: no dashes`);
    for (const slot of FIVE) {
      const [id, name] = s.pieces[slot];
      const it = CONTENT.items[id];
      assert(it && it.rarity === 'set' && it.set === s.id && (it.classes || []).includes(cls) && it.armorType === s.armor, `${id}: a ${cls} set piece`);
      assert(!dash(name), `${id}: no dashes`);
      if (SET_LATE_SLOTS[slot]) { eq(it.level, 38, `${id} ilvl`); eq(it.dungeon, 'sealed_stacks', `${id} place`); }
      else { assert(it.level === 19 || it.level === 20, `${id}: still the Watchtower's ilvl`); eq(it.dungeon, 'watchtower', `${id} place`); }
    }
  }
});

T('sets five: worn pieces count to five (hands and feet included); the 5-piece proc is live at 5 and not at 4', () => {
  for (const cls of CLASSES) {
    const four = H(cls, { wear: ['head', 'legs', 'chest', 'hands'] });
    eq(four.p.sets[four.set.id], 4, `${cls}: 4 worn`);
    assert(!four.C.data.talentInfo(four.p).procs.some((x) => x.src === `${four.set.id}_5`), `${cls}: no 5-piece proc at 4`);
    const five = H(cls, { wear: FIVE });
    eq(five.p.sets[five.set.id], 5, `${cls}: 5 worn`);
    assert(five.C.data.talentInfo(five.p).procs.some((x) => x.src === `${five.set.id}_5`), `${cls}: the 5-piece proc at 5`);
    assert(five.C.data.talentInfo(five.p).mods.some((x) => x.src === `${five.set.id}_3`), `${cls}: the 3-piece still there`);
  }
});

T('sets five: the five 5-piece lines do what they say (Resolve back, Kindle heals, mana back, Aimed Shot sooner, a second Ink Mark), and a cleave hit does not proc', () => {
  // Watch-Captain's Plate: a critical Strike gives back 10 Resolve
  {
    const { p, C, m } = H('warden', { wear: FIVE });
    p.res.cur = 0;
    C.combat.procs(p, 'crit', { ability: 'warden_strike', target: m });
    eq(p.res.cur, 10, 'Resolve back');
    C.combat.procs(p, 'crit', { ability: 'warden_strike', target: m, cleave: true });
    eq(p.res.cur, 10, 'a cleave hit gives nothing');
    C.combat.procs(p, 'crit', { ability: 'warden_shield_bash', target: m });
    eq(p.res.cur, 10, 'Shield Bash gives nothing');
    const four = H('warden', { wear: ['head', 'legs', 'chest', 'hands'] });
    four.p.res.cur = 0;
    four.C.combat.procs(four.p, 'crit', { ability: 'warden_strike', target: four.m });
    eq(four.p.res.cur, 0, '4 pieces: nothing');
  }
  // Lamp-Keeper's Vestments: a Kindle hit heals the most hurt friend (here, you) for 25% of the damage
  {
    const { p, C, m } = H('mender', { wear: FIVE });
    p.hp = Math.floor(p.hpMax / 2);
    const hp0 = p.hp;
    C.combat.procs(p, 'hit', { ability: 'mender_kindle', target: m, damage: 200 });
    assert(p.hp - hp0 >= 40 && p.hp - hp0 <= 80, `Kindle heals about 50 (${p.hp - hp0})`);
  }
  // Night Clerk's Garb: a critical Inkbolt gives back half its mana cost
  {
    const { p, C, m } = H('scribe', { wear: FIVE });
    p.res.cur = 0;
    const cost = C.combat.costOf(p, C.data.ability(p, 'scribe_inkbolt'), null).amount;
    C.combat.procs(p, 'crit', { ability: 'scribe_inkbolt', target: m });
    assert(Math.abs(p.res.cur - cost / 2) <= 1, `half of ${cost} back (${p.res.cur})`);
  }
  // Ridgewatch Mail: a critical Quick Shot takes 2 s (40 ticks) off Aimed Shot's cooldown
  {
    const { world, p, C, m } = H('wayfinder', { wear: FIVE });
    p.cd.wayfinder_aimed_shot = world.tick + 160;
    C.combat.procs(p, 'crit', { ability: 'wayfinder_quick_shot', target: m });
    eq(p.cd.wayfinder_aimed_shot, world.tick + 120, '2 s sooner');
  }
  // Lampblack Leathers: a critical Nick adds a second Ink Mark (the proc's own; Nick adds its usual one after)
  {
    const { p, C, m } = H('inkblade', { wear: FIVE });
    p.combo = null;
    C.combat.procs(p, 'crit', { ability: 'inkblade_nick', target: m });
    assert(p.combo && p.combo.target === m.id && p.combo.n === 1, `one extra mark (${JSON.stringify(p.combo)})`);
  }
});

T('sets five: a set piece dropped above its own item level carries stats for that level (x ilvl / own), at its own level nothing changes', () => {
  const helm = CONTENT.items.watchcaptain_helm;
  const own = resolveItem(CONTENT, { item: helm.id, inst: { ilvl: helm.level, rarity: 'set', affixes: [] } }, 'warden');
  const bare = resolveItem(CONTENT, helm.id, 'warden');
  eq(JSON.stringify(own.stats), JSON.stringify(bare.stats), 'own level: the same stats');
  const at40 = resolveItem(CONTENT, { item: helm.id, inst: { ilvl: 40, rarity: 'set', affixes: [] } }, 'warden');
  eq(at40.stats.str, Math.round(bare.stats.str * 40 / helm.level), 'strength x 40/19');
  eq(at40.stats.sta, Math.round(bare.stats.sta * 40 / helm.level), 'stamina x 40/19');
  eq(at40.reqLevel, 38, 'worn from 38');
  assert(at40.armor > own.armor, 'more armor at 40');
  const boots = resolveItem(CONTENT, { item: 'ridgewatch_boots', inst: { ilvl: 39, rarity: 'set', affixes: [] } }, 'wayfinder');
  eq(boots.stats.speed, 2, 'speed stays');
  // a legendary rolled at a higher level (the Stacks' legendIlvl) keeps its stats: only set pieces grow
  const leg = CONTENT.items.unsleeping_eye;
  const legAt = resolveItem(CONTENT, { item: leg.id, inst: { ilvl: 40, rarity: 'legendary', affixes: [] } }, 'warden');
  eq(JSON.stringify(legAt.stats), JSON.stringify(resolveItem(CONTENT, leg.id, 'warden').stats), 'a legendary is unchanged');
});

T('sets five: the Sealed Stacks drop the class set (the Shelver the hands at 39, the Blotter the feet at 39, the Underreader a missing head, legs or chest at 40); the Watchtower still drops its own at 19 and 20', () => {
  const DL = createDloot(CONTENT);
  const setPieces = (out, s) => out.items.filter((x) => CONTENT.items[x.item].set === s.id);
  for (const cls of CLASSES) {
    const s = BY_CLS[cls];
    const hero = { cls, level: 40, equip: {}, bag: [] };
    for (const [tpl, slot] of [['ss_shelver', 'hands'], ['ss_blotter', 'feet']]) {
      const got = setPieces(DL.bossDrop({ seed: 11, place: 'sealed_stacks', tpl, hero }), s);
      eq(got.length, 1, `${cls} ${tpl}: one set piece`);
      eq(got[0].item, s.pieces[slot][0], `${cls} ${tpl}: the ${slot}`);
      eq(got[0].inst.ilvl, 39, `${cls} ${tpl}: ilvl 39`);
      eq(got[0].inst.rarity, 'set');
    }
    const seen = new Set();
    for (let seed = 1; seed <= 30; seed++) {
      const got = setPieces(DL.bossDrop({ seed, place: 'sealed_stacks', tpl: 'ss_underreader', hero }), s);
      eq(got.length, 1, `${cls} Underreader: one set piece`);
      assert(['head', 'legs', 'chest'].includes(CONTENT.items[got[0].item].slot), `${cls}: head, legs or chest`);
      eq(got[0].inst.ilvl, 40, `${cls} Underreader: ilvl 40`);
      seen.add(got[0].item);
    }
    eq(seen.size, 3, `${cls}: all three come from the Underreader`);
    // wearing the head and legs at 40 already: the chest comes
    const worn = { cls, level: 40, bag: [], equip: { head: { item: s.pieces.head[0], inst: { ilvl: 40, rarity: 'set', affixes: [] } }, legs: { item: s.pieces.legs[0], inst: { ilvl: 40, rarity: 'set', affixes: [] } } } };
    for (let seed = 1; seed <= 10; seed++) {
      const got = setPieces(DL.bossDrop({ seed, place: 'sealed_stacks', tpl: 'ss_underreader', hero: worn }), s);
      eq(got[0].item, s.pieces.chest[0], `${cls}: the piece still missing (seed ${seed})`);
    }
    // the Watchtower's own drop, unchanged
    for (const [tpl, slot] of Object.entries(CONTENT.dungeons.watchtower.setSlot)) {
      const got = setPieces(DL.bossDrop({ seed: 5, place: 'watchtower', tpl, hero: { cls, level: 20, equip: {}, bag: [] } }), s);
      eq(got.length, 1, `${cls} ${tpl}`);
      eq(got[0].item, s.pieces[slot][0], `${cls} ${tpl}: the ${slot}`);
      eq(got[0].inst.ilvl, CONTENT.items[s.pieces[slot][0]].level, `${cls} ${tpl}: its own ilvl`);
    }
  }
});

T('sets five: the Pruner drops the hands or feet of the killer\'s set at ilvl 39 about 1 kill in 5 (one rolled line, a quality); other Terrace foes never do', () => {
  for (const cls of CLASSES) {
    const s = BY_CLS[cls];
    const want = new Set([s.pieces.hands[0], s.pieces.feet[0]]);
    const all = new Set(Object.values(CONTENT.sets).flatMap((x) => Object.values(x.pieces).map((p) => p[0])));
    const rng = createRng(17 + cls.length);
    let n = 0;
    const kinds = new Set();
    for (let i = 0; i < 1500; i++) {
      const out = rollKill({ content: CONTENT, rng, questNeeds: () => false }, { template: 'kt_pruner', level: 39, zone: 'keepers_terrace' }, { level: 40, cls });
      for (const it of out.items.filter((x) => all.has(x.item))) {
        assert(want.has(it.item), `${cls}: ${it.item} is its own set's hands or feet`);
        assert(it.inst && it.inst.ilvl === 39 && it.inst.rarity === 'set' && it.inst.affixes.length === 1 && it.inst.q >= 0 && it.inst.q <= 1, `${cls}: ${JSON.stringify(it.inst)}`);
        n++; kinds.add(it.item);
      }
    }
    assert(n >= 240 && n <= 360, `${cls}: about 1 in 5 (${n} in 1500)`);
    eq(kinds.size, 2, `${cls}: both slots`);
    let other = 0;
    for (let i = 0; i < 1500; i++) other += rollKill({ content: CONTENT, rng, questNeeds: () => false }, { template: 'kt_tender', level: 38, zone: 'keepers_terrace' }, { level: 40, cls }).items.filter((x) => all.has(x.item)).length;
    eq(other, 0, `${cls}: a Tender drops no set piece`);
  }
});

T('sets five: tooltips count to five, and the 5 is grey until worn', () => {
  setItems(CONTENT.items);
  setSets(CONTENT.sets);
  setWornSets({ set_lampblack: 5 });
  const five = itemTooltip({ item: 'lampblack_gloves', inst: { ilvl: 39, rarity: 'set', affixes: [] } });
  eq(five.setLines[0].text, 'Lampblack Leathers (5 of 5)');
  eq(five.setLines.find((l) => l.text.startsWith('(5)')).color, 'green');
  setWornSets({ set_lampblack: 4 });
  const four = itemTooltip({ item: 'lampblack_boots', inst: { ilvl: 39, rarity: 'set', affixes: [] } });
  eq(four.setLines.find((l) => l.text.startsWith('(5)')).color, 'gray');
  setWornSets({});
});

T('sets five: the band, every named build at 40 with the whole set worn over its design gear wins, never dies, stays in the solo band, and the 5-piece line moves its time by 6% or less', () => {
  const hook = (n) => (d) => { const p = d.p; p.sets = { [BY_CLS[p.cls].id]: n }; d.C.data.forget(p.id); d.C.stats.recalc(p); p.hp = p.hpMax; p.res.cur = p.res.kind === 'resolve' ? 0 : p.res.max; };
  const lines = [];
  try {
    for (const cls of CLASSES) for (const L of [40]) for (const b of NAMED_ALL[cls]) {
      setHeroHook(hook(3), { sets: CONTENT.sets });
      const three = runBuild(b, L, 5);
      setHeroHook(hook(5), { sets: CONTENT.sets });
      const five = runBuild(b, L, 5);
      lines.push(`${b.id} ${L}: ${three.ttk.toFixed(1)} -> ${five.ttk.toFixed(1)}`);
      assert(bandOk(five), `${b.id} at ${L} with 5 pieces: ${JSON.stringify(five)}`);
      assert(Math.abs(five.ttk / three.ttk - 1) <= 0.06, `${b.id} at ${L}: the 5-piece line moved the time ${three.ttk.toFixed(2)} -> ${five.ttk.toFixed(2)}`);
    }
  } finally { setHeroHook(null); }
  assert(lines.length === CLASSES.reduce((n, c) => n + NAMED_ALL[c].length, 0) && lines.length >= 16, 'every named build (sixteen since the Iron Marshal, wardencall)');
});

T('cross sets: Wanderer\'s Road (3 pieces, any class, ilvl 22) and Lanternbearer\'s (2 pieces, ilvl 28), bonuses as BUILDS_2 6.5, no dashes', () => {
  eq(Object.keys(CROSS_SETS).sort().join(), 'set_lanternbearer,set_wanderers_road');
  for (const s of Object.values(CROSS_SETS)) {
    assert(CONTENT.sets[s.id] === s && s.cls === null && s.tier === 'cross' && s.for, `${s.id}: cross-class in content`);
    assert(!dash(s.name) && Object.values(s.bonus).every((b) => !dash(b.text)), `${s.id}: no dashes`);
    for (const [id, name] of Object.values(s.pieces)) {
      const it = CONTENT.items[id];
      assert(it && it.rarity === 'set' && it.set === s.id && it.classes === null && !dash(name), `${id}: any class`);
      for (const cls of CLASSES) assert(resolveItem(CONTENT, id, cls), `${id}: ${cls}`);
    }
  }
  eq(Object.keys(CROSS_SETS.set_wanderers_road.pieces).length, 3);
  eq(Object.keys(CROSS_SETS.set_lanternbearer.pieces).length, 2);
  eq(Object.keys(CROSS_SETS.set_wanderers_road.bonus).join(), '2,3');
  eq(Object.keys(CROSS_SETS.set_lanternbearer.bonus).join(), '2');
});

T('cross sets: Wanderer\'s Road 2 is move speed +6%, 3 heals 2% on a kill; Lanternbearer\'s 2 lights you and a friend in 10 tiles (5% more healing taken), not one farther', () => {
  const W = CROSS_SETS.set_wanderers_road.pieces;
  const none = H('scribe', {});
  const two = H('scribe', { also: [W.hands[0], W.legs[0]] });
  const sp0 = none.C.stats.mod(none.p, 'speed', {}).mul, sp2 = two.C.stats.mod(two.p, 'speed', {}).mul;
  assert(Math.abs(sp2 / sp0 - 1.06) < 1e-9, `speed x${sp2 / sp0}`);
  const three = H('scribe', { also: [W.hands[0], W.legs[0], W.feet[0]] });
  three.p.hp = Math.floor(three.p.hpMax / 2);
  const hp0 = three.p.hp;
  three.C.combat.procs(three.p, 'kill', { target: three.m });
  const healed = three.p.hp - hp0;
  assert(Math.abs(healed - 0.02 * three.p.hpMax) <= 2, `2% back (${healed} of ${three.p.hpMax})`);
  two.p.hp = Math.floor(two.p.hpMax / 2);
  const h2 = two.p.hp;
  two.C.combat.procs(two.p, 'kill', { target: two.m });
  eq(two.p.hp, h2, '2 pieces: no kill heal');
  const L = CROSS_SETS.set_lanternbearer.pieces;
  const near = H('mender', { also: [L.head[0], L.trinket[0]], friend: 6 });
  near.C.combat.procs(near.p, 'cast', { ability: 'mender_mend', target: near.p });
  assert(near.p.auras.some((a) => a.id === 'set_lantern_light'), 'Lantern Light on you');
  assert(near.f.auras.some((a) => a.id === 'set_lantern_light'), 'and on a friend 6 tiles off');
  const ht = near.C.stats.mod(near.f, 'healingTaken', {}).mul;
  assert(Math.abs(ht - 1.05) < 1e-9 || ht > 1.0499, `friend heals x${ht}`);
  const far = H('mender', { also: [L.head[0], L.trinket[0]], friend: 14 });
  far.C.combat.procs(far.p, 'cast', { ability: 'mender_mend', target: far.p });
  assert(!far.f.auras.some((a) => a.id === 'set_lantern_light'), 'not on a friend 14 tiles off');
  const one = H('mender', { also: [L.head[0]], friend: 6 });
  one.C.combat.procs(one.p, 'cast', { ability: 'mender_mend', target: one.p });
  assert(!one.p.auras.some((a) => a.id === 'set_lantern_light'), '1 piece: nothing');
});

T('cross sets: Wanderer\'s Road drops from any foe of 20 to 30 (about 1 in 100), never above; Lanternbearer\'s from the Deep Halls\' two lesser bosses about 1 kill in 4, never from the Barrow-King', () => {
  assert(CONTENT.dropRules.named.includes(WANDERER_BAND), 'on the named drop rules');
  const W = new Set(WANDERER_BAND.items);
  const rng = createRng(29);
  const count = (L) => { let n = 0; for (let i = 0; i < 4000; i++) n += rollKill({ content: CONTENT, rng, questNeeds: () => false }, { template: 'kt_tender', level: L, zone: 'world' }, { level: L, cls: 'warden' }).items.filter((x) => W.has(x.item)).length; return n; };
  const at25 = count(25);
  assert(at25 >= 20 && at25 <= 65, `about 1% at 25 (${at25} in 4000)`);
  eq(count(33), 0, 'none at 33');
  const DL = createDloot(CONTENT);
  const L = new Set(Object.values(CROSS_SETS.set_lanternbearer.pieces).map((p) => p[0]));
  for (const tpl of ['deep_drove_herd', 'deep_cairn_counter', 'deep_barrow_king']) {
    let n = 0;
    for (let seed = 1; seed <= 400; seed++) n += DL.bossDrop({ seed, place: 'barrow_deep', tpl, hero: { cls: 'mender', level: 30, equip: {}, bag: [] } }).items.filter((x) => L.has(x.item)).length;
    if (tpl === 'deep_barrow_king') eq(n, 0, 'the Barrow-King: none');
    else assert(n >= 70 && n <= 130, `${tpl}: about 1 in 4 (${n} in 400)`);
  }
  // a piece the hero already has is not dropped again while the other is missing
  const has = { cls: 'mender', level: 30, equip: { head: { item: 'lanternbearer_hood', inst: { ilvl: 28, rarity: 'set', affixes: [] } } }, bag: [] };
  for (let seed = 1; seed <= 200; seed++) for (const x of DL.bossDrop({ seed, place: 'barrow_deep', tpl: 'deep_drove_herd', hero: has }).items) if (L.has(x.item)) eq(x.item, 'lanternbearer_lamp', 'the lamp, not a second hood');
});

export { tests };
