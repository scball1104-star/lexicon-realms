// scribebracket (2026-12-15, backlog 28): the Scribe bot (BOTS2.scribe in qa/sim/builds2.mjs, the one the questing bot
// plays) Brackets the third foe of a pull, as qa/sim/pack.mjs's Scribe does. Before, she never cast it. The hold goes on a
// fresh foe that is not her target, nothing she casts touches it while another foe is free, and the held one comes last.
import { assert, eq } from './_helpers.mjs';
import { makeHero, botView, BOTS2, NAMED_ALL } from '../sim/builds2.mjs';
import { addMob } from '../sim/_fixtures.mjs';

const SUB = 16, HOLD = 'scribe_bracket';
const BUILD = Object.fromEntries(NAMED_ALL.scribe.map((b) => [b.id, b]));
const dpx = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / SUB;
const SPOTS = [[0, 0], [0, 2], [2, 0], [2, 2]];

/** A level 44 Scribe and a pulled pack: every foe is in combat with her. */
function pull(build, kinds, seed = 1) {
  const { world, pid, p } = makeHero(BUILD[build], 44, seed);
  for (let i = 0; i < 25; i++) world.step();
  const foes = kinds.map((k, i) => addMob(world, `${k}_44`, 46 + SPOTS[i][0], 14 + SPOTS[i][1], { pack: 2, group: 'test_pack' }));
  for (const m of foes) { world.internals.stats.recalc(m); m.hp = m.hpMax; m.threat[pid] = 1; m.ai.mode = 'combat'; m.ai.target = pid; m.target = pid; }
  return { world, pid, p, foes, pick: (t = foes[0]) => BOTS2.scribe(world, p, t, botView(world, p, foes), BUILD[build]) };
}
const hold = (s, m) => s.world.internals.combat.applyAura(s.p, m, s.world.internals.data.ability(s.p, HOLD).effects[0].aura, { abId: HOLD });

/** Fight it out the way the questing bot does: one target until it dies, then the nearest. Counts holds and how they ended. */
function fightOut(build, kinds, seed) {
  const s = pull(build, kinds, seed), { world, pid, p, foes } = s;
  let tgt = foes[0], holds = 0;
  const bad = [];
  for (let i = 0; i < 2400 && !p.dead && foes.some((m) => !m.dead); i++) {
    const alive = foes.filter((m) => !m.dead && m.faction === 'hostile' && m.ai.mode !== 'reset');
    if (alive.length) {
      if (!alive.includes(tgt)) tgt = alive.slice().sort((a, b) => dpx(a, p) - dpx(b, p))[0];
      if (p.target !== tgt.id) world.enqueue(pid, { t: 'target', id: tgt.id });
      if (!p.cast && world.tick >= p.gcdUntil) {
        const k = BOTS2.scribe(world, p, tgt, botView(world, p, foes), BUILD[build]);
        if (k) world.enqueue(pid, { t: 'cast', ability: k.ab, ...(k.target ? { target: k.target.id } : {}), ...(k.at ? { at: k.at } : {}) });
      }
    }
    const ev = world.step();
    for (const e of ev) {
      if (e.aura !== HOLD) continue;
      if (e.type === 'aura_add') holds++;
      if (e.type === 'aura_remove' && e.reason === 'break' && foes.some((m) => !m.dead && m.id !== e.dst && m.faction === 'hostile')) {
        const hits = ev.filter((d) => d.type === 'damage' && d.dst === e.dst && d.src === pid && d.amount > 0).map((d) => d.ability);
        if (hits.length) bad.push(`t${i} ${hits.join('+')}`);
      }
    }
  }
  return { holds, bad, dead: p.dead };
}

export const tests = [
  { name: 'scribe bot: three foes on her and she Brackets one that is not her target; two foes and she does not', fn() {
    for (const b of ['ellipsis_duelist', 'author_of_beasts']) {
      // her hounds come first in an empty hand, so put the two on the field: the rule is the next ask
      const ask = (s) => { for (let i = 0; i < 400; i++) { const k = s.pick(); if (k && k.ab !== 'scribe_living_words' && k.ab !== 'scribe_vellum_ward') return k; if (k && !s.p.cast && s.world.tick >= s.p.gcdUntil) s.world.enqueue(s.pid, { t: 'cast', ability: k.ab }); s.world.step(); for (const m of s.foes) m.hp = m.hpMax; s.p.hp = s.p.hpMax; } return null; };
      const three = pull(b, ['brute', 'brute', 'brute']), k3 = ask(three);
      eq(k3 && k3.ab, HOLD, `${b}: three foes`);
      assert(k3.target !== three.foes[0], `${b}: she holds her own target`);
      const two = pull(b, ['brute', 'brute']), k2 = ask(two);
      assert(k2 && k2.ab !== HOLD, `${b}: she Brackets with two foes`);
    }
  } },
  { name: 'scribe bot: never Brackets a hurt foe (it would heal), an Underlined one (it would break), an elite, one held just before, or any in a dungeon', fn() {
    const s = pull('ellipsis_duelist', ['brute', 'brute', 'brute']);
    const can = (m) => { const v = botView(s.world, s.p, s.foes); const k = BOTS2.scribe(s.world, s.p, s.foes[0], { ...v, can: (id, x) => id === HOLD && v.can(id, x) }, BUILD.ellipsis_duelist); return !!k && k.ab === HOLD && k.target === m; };
    const [, a, b] = s.foes;
    assert(can(a) || can(b), 'no hold on a fresh third foe');
    const cave = Object.create(s.world, { content: { value: { ...s.world.content, zones: { ...s.world.content.zones, [s.p.zone]: { ...s.world.content.zones[s.p.zone], dungeon: { id: 'x' } } } } } });
    const v0 = botView(s.world, s.p, s.foes);
    eq(BOTS2.scribe(cave, s.p, s.foes[0], { ...v0, can: (id) => id === HOLD }, BUILD.ellipsis_duelist), null, 'in a dungeon the hold is the dungeon bot\'s call');
    a.hp = Math.floor(a.hpMax * 0.8);
    assert(can(b), 'the fresh foe is the one to hold');
    b.hp = Math.floor(b.hpMax * 0.8);
    assert(!can(a) && !can(b), 'held a hurt foe');
    a.hp = a.hpMax; b.hp = b.hpMax;
    s.world.internals.combat.applyAura(s.p, a, s.world.internals.data.ability(s.p, 'scribe_underline').effects.find((e) => e.aura).aura, { abId: 'scribe_underline' });
    assert(!can(a) && can(b), 'held the Underlined foe');
    b.mob = { ...b.mob, elite: true };
    assert(!can(a) && !can(b), 'held an elite');
    b.mob = { ...b.mob, elite: false };
    b.dr = { incap: { n: 0, until: s.world.tick + 100 } };
    assert(!can(a) && !can(b), 'held a foe still shaking off the last hold');
  } },
  { name: 'scribe bot: no area touches the held foe, and no spell is aimed at it while another foe is free', fn() {
    for (const area of ['scribe_exclamation', 'scribe_full_stop', 'scribe_scatter_letters']) {
      const s = pull('ellipsis_duelist', ['brute', 'brute', 'brute']);
      for (const [i, m] of s.foes.entries()) { m.x = s.p.x + (24 + 4 * i) * SUB; m.y = s.p.y; }
      const ask = () => { const v = botView(s.world, s.p, s.foes); return BOTS2.scribe(s.world, s.p, s.foes[0], { ...v, knows: () => false, can: (id) => id === area }, BUILD.ellipsis_duelist); };
      eq((ask() || {}).ab, area, `${area} with no foe held (or the test proves nothing)`);
      hold(s, s.foes[2]);
      eq(ask(), null, `${area} beside her held foe`);
    }
    const s = pull('ellipsis_duelist', ['brute', 'brute', 'brute']);
    hold(s, s.foes[0]);
    for (const ab of ['scribe_underline', 'scribe_inkbolt', 'scribe_scrawl', 'scribe_rewrite']) {
      const v = botView(s.world, s.p, s.foes);
      const k = BOTS2.scribe(s.world, s.p, s.foes[0], { ...v, can: (id) => id === ab }, BUILD.ellipsis_duelist);
      assert(k && k.ab === ab && k.target !== s.foes[0], `${ab} aimed at the held foe`);
    }
    for (const m of s.foes.slice(1)) m.dead = true;
    const v = botView(s.world, s.p, s.foes);
    const last = BOTS2.scribe(s.world, s.p, s.foes[0], { ...v, can: (id) => id === 'scribe_inkbolt' }, BUILD.ellipsis_duelist);
    assert(last && last.target === s.foes[0], 'the held foe is never finished');
  } },
  { name: 'scribe bot: whole fights with packs of three and four: she holds, and none of her own spells breaks it early', fn() {
    for (const b of ['ellipsis_duelist', 'author_of_beasts']) for (const kinds of [['fast', 'fast', 'caster'], ['fast', 'caster', 'fast', 'caster']]) for (const seed of [1, 2, 3]) {
      const r = fightOut(b, kinds, seed * 37);
      const at = `${b} ${kinds.join('+')} seed ${seed}`;
      assert(r.holds > 0, `${at}: never Bracketed`);
      eq(r.bad.join(', '), '', `${at}: broke her own hold`);
      assert(!r.dead, `${at}: died`);
    }
  } },
];
