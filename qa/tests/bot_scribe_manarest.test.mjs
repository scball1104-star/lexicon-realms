// manarest (2026-12-28, backlog 251, Scott: "D3, yes"): the Author of Beasts bot keeps her mana, because with Living
// Manuscript half of every hit comes out of it. She dips the quill (Inkwell Pause) as soon as the 25% fits and it is safe,
// and while the pause cools she keeps the last fifth of her mana for hounds and a ward. Scribes without Living Manuscript
// keep the old rule. The rules are manaRest and manaThrift in qa/sim/builds2.mjs; bot-only, no rule of the game changes.
import { assert, eq } from './_helpers.mjs';
import { makeHero, botView, BOTS2, NAMED_ALL, manaRest, manaThrift } from '../sim/builds2.mjs';
import { addMob } from '../sim/_fixtures.mjs';

const SUB = 16, PAUSE = 'scribe_inkwell_pause';
const BUILD = Object.fromEntries(NAMED_ALL.scribe.map((b) => [b.id, b]));
const dpx = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / SUB;
const SPOTS = [[0, 0], [0, 2], [2, 0], [2, 2]];

/** A level 44 Scribe and a pulled pack: every foe is in combat with her (as bot_scribe_bracket.test.mjs sets it up). */
function pull(build, kinds, seed = 37) {
  const { world, pid, p } = makeHero(BUILD[build], 44, seed);
  for (let i = 0; i < 25; i++) world.step();
  const foes = kinds.map((k, i) => addMob(world, `${k}_44`, 46 + SPOTS[i][0], 14 + SPOTS[i][1], { pack: 2, group: 'test_pack' }));
  for (const m of foes) { world.internals.stats.recalc(m); m.hp = m.hpMax; m.threat[pid] = 1; m.ai.mode = 'combat'; m.ai.target = pid; m.target = pid; }
  return { world, pid, p, foes, v: () => botView(world, p, foes) };
}
const mana = (s, f) => { s.p.res.cur = Math.floor(s.p.res.max * f); };
/** One foe 2 tiles from her and on her (or on someone else), the rest far off and on someone else. */
function place(s, onHer) {
  for (const [i, m] of s.foes.entries()) { m.x = s.p.x + (i ? 160 : 32) * SUB; m.y = s.p.y; m.ai.target = -1; }
  if (onHer) s.foes[0].ai.target = s.pid;
}

/** The bot_scribe_bracket fight (qa/tests/bot_scribe_bracket.test.mjs fightOut), deaths only. */
function diesIn(build, kinds, seed) {
  const { world, pid, p, foes } = pull(build, kinds, seed);
  let tgt = foes[0];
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
    world.step();
  }
  return p.dead;
}

export const tests = [
  { name: 'manarest: the Author dips the quill as soon as 25% fits and nothing is on her, or under her own Vellum Ward', fn() {
    const s = pull('author_of_beasts', ['fast', 'caster', 'fast', 'caster']);
    place(s, false);
    mana(s, 0.7);
    assert(manaRest(s.world, s.p, s.v()), 'at 70% mana with nothing on her');
    // and the bot asks for it ahead of her damage (only the pause and Inkbolt on offer)
    const v = s.v(), only = { ...v, can: (id, m) => (id === PAUSE || id === 'scribe_inkbolt') && v.can(id, m) };
    eq((BOTS2.scribe(s.world, s.p, s.foes[0], only, BUILD.author_of_beasts) || {}).ab, PAUSE, 'the bot dips before it bolts');
    mana(s, 0.8);
    assert(!manaRest(s.world, s.p, s.v()), 'at 80% the 25% would spill');
    mana(s, 0.7);
    place(s, true);
    assert(!manaRest(s.world, s.p, s.v()), 'a free foe 2 tiles off and on her: a 3 s channel is not safe');
    s.world.internals.combat.applyAura(s.p, s.p, s.world.internals.data.ability(s.p, 'scribe_vellum_ward').effects[0].aura, { abId: 'scribe_vellum_ward' });
    assert(manaRest(s.world, s.p, s.v()), 'under her own Vellum Ward it is safe again');
    s.p.cd[PAUSE] = s.world.tick + 400;
    assert(!manaRest(s.world, s.p, s.v()), 'the pause is cooling');
  } },
  { name: 'manarest: a Scribe without Living Manuscript keeps the old rule (no early dip, no thrift)', fn() {
    const s = pull('ellipsis_duelist', ['fast', 'caster', 'fast', 'caster']);
    assert(s.p.known.includes(PAUSE), 'the Duelist knows Inkwell Pause (or the test proves nothing)');
    place(s, false);
    mana(s, 0.5);
    assert(!manaRest(s.world, s.p, s.v()), 'the Duelist dipped early');
    mana(s, 0.1);
    s.p.cd[PAUSE] = s.world.tick + 400;
    assert(!manaThrift(s.world, s.p, s.v()), 'the Duelist held her mana back');
  } },
  { name: 'manarest: while the pause cools, the Author keeps the last fifth of her mana for hounds and a ward', fn() {
    const s = pull('author_of_beasts', ['fast', 'caster', 'fast', 'caster']);
    place(s, true);
    s.p.cd[PAUSE] = s.world.tick + 400;
    const ask = (ids) => { const v = s.v(); return BOTS2.scribe(s.world, s.p, s.foes[0], { ...v, can: (id, m) => ids.includes(id) && v.can(id, m) }, BUILD.author_of_beasts); };
    s.foes[0].x = s.p.x + 64 * SUB;                                            // in Inkbolt's reach
    mana(s, 0.3);
    eq((ask(['scribe_inkbolt']) || {}).ab, 'scribe_inkbolt', 'at 30% she bolts (or the test proves nothing)');
    mana(s, 0.15);
    eq(ask(['scribe_inkbolt']), null, 'at 15% with the pause cooling she spent mana on damage');
    eq((ask(['scribe_inkbolt', 'scribe_living_words']) || {}).ab, 'scribe_living_words', 'a missing hound is still written');
    s.p.hp = Math.floor(s.p.hpMax * 0.6);
    eq((ask(['scribe_inkbolt', 'scribe_vellum_ward']) || {}).ab, 'scribe_vellum_ward', 'her ward still goes up');
    s.p.cd[PAUSE] = 0;
    s.p.hp = s.p.hpMax;
    place(s, false);
    eq((ask(['scribe_inkbolt', PAUSE]) || {}).ab, PAUSE, 'the pause is ready: she dips');
  } },
  { name: 'manarest: the Author lives through most four-foe pulls (bot_scribe_bracket\'s fight, seeds 1 to 10; it was 9 deaths of 10)', fn() {
    const dead = [];
    for (let seed = 1; seed <= 10; seed++) if (diesIn('author_of_beasts', ['fast', 'caster', 'fast', 'caster'], seed * 37)) dead.push(seed);
    assert(dead.length <= 3, `died in ${dead.length} of 10 four-foe pulls (seeds ${dead.join(', ')})`);
  } },
];
