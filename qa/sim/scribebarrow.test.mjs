// scribebarrow (backlog 63): the dungeon bot plays the Scribe like a player. Bracket holds a second foe on her (not an
// elite, not a foe she kills in one cast, not while her Ink Hounds are out, never broken by her own Exclamation), and the
// Duelist's Ellipsis blinks away from the foes onto open floor short of any pack not yet pulled (BOTS2.scribe blinked
// 7 tiles due west, blind, and pulled the next pack). Before: the Duelist died 29 times over 15 Barrow seeds at 11, three
// times on seeds 5, 6 and 11 (the suite allows 2); after: 2 (done/scribebarrow.md).
import { clearRun } from './dungeon_bot.mjs';
import { NAMED_ALL } from './builds2.mjs';

const DUELIST = NAMED_ALL.scribe.find((b) => b.id === 'ellipsis_duelist');
const AUTHOR = NAMED_ALL.scribe.find((b) => b.id === 'author_of_beasts');

export const tests = [
  {
    name: 'scribebarrow: the Duelist clears the Barrow at 11 on the seeds that died 3 times (5, 6, 11), 2 deaths at most in all',
    fn() {
      let total = 0;
      for (const seed of [5, 6, 11]) {
        const r = clearRun('barrow', 'scribe', 11, { build: DUELIST, seed });
        if (!r.cleared) throw new Error(`seed ${seed}: not cleared`);
        total += r.deaths;
      }
      if (total > 2) throw new Error(`${total} deaths on seeds 5, 6, 11 (before the fix: 9)`);
    },
  },
  {
    name: 'scribebarrow: the Duelist Brackets a Barrow Wether and it lands; no blink ends inside an unpulled pack\'s reach',
    fn() {
      let holds = 0, blinks = 0;
      const probe = (w, p, fight, ev) => {
        for (const e of ev) {
          if (e.type === 'aura_add' && JSON.stringify(e).includes('scribe_bracket')) holds++;
          if (e.type === 'leap' && e.id === p.id && e.kind === 'blink') {
            blinks++;
            const idle = w.state.ents.filter((m) => m.kind === 'mob' && m.zone === p.zone && !m.dead && m.faction === 'hostile' && !fight.includes(m) && m.ai && m.ai.mode === 'idle');
            const C = w.content.mobs;
            for (const m of idle) {
              const d = Math.hypot(m.x - p.x, m.y - p.y) / 16;
              if (d < (C[m.template].aggroRadius || 80)) throw new Error(`blink at t${w.tick} landed ${d.toFixed(0)} px from an idle ${m.template}`);
            }
          }
        }
      };
      const r = clearRun('barrow', 'scribe', 11, { build: DUELIST, seed: 1, probe });
      if (!r.cleared) throw new Error('not cleared');
      if (!holds) throw new Error('no Bracket ever landed');
      if (!blinks) throw new Error('no Ellipsis cast in a whole clear (the test would prove nothing)');
    },
  },
  {
    // duelistwt19 (backlog 84): after the change above she reached the Watchtower's wraith pair as the gallery patrol (two
    // Tower Sentinels) walked by and pulled all four; seeds 2, 4 and 7 died twice each. She now waits for the patrol to pass.
    name: 'duelistwt19: the Duelist at the Watchtower at 19 never pulls the wraith pair with the gallery patrol (seeds 2, 4, 7)',
    fn() {
      let total = 0;
      for (const seed of [2, 4, 7]) {
        let four = -1;
        const probe = (w, p, fight) => {
          if (four < 0 && fight.some((m) => /wraith/.test(m.template)) && fight.some((m) => m.spawn && m.spawn.patrol) && fight.length >= 4) four = w.tick;
        };
        const r = clearRun('watchtower', 'scribe', 19, { build: DUELIST, seed, probe });
        if (!r.cleared) throw new Error(`seed ${seed}: not cleared`);
        if (four >= 0) throw new Error(`seed ${seed}: wraiths and the gallery patrol pulled together at t${four}`);
        total += r.deaths;
      }
      if (total > 2) throw new Error(`${total} deaths on seeds 2, 4, 7 (before the fix: 6)`);
    },
  },
  {
    name: 'scribebarrow: the Author of Beasts never Brackets while an Ink Hound is out',
    fn() {
      const probe = (w, p, fight, ev) => {
        for (const e of ev) if (e.type === 'cast_start' && e.src === p.id && e.ability === 'scribe_bracket') {
          const pet = w.state.ents.some((o) => o.kind === 'object' && o.owner === p.id && o.obj && o.obj.def && o.obj.def.pet && !o.dead);
          if (pet) throw new Error(`Bracket at t${w.tick} with a hound out`);
        }
      };
      const r = clearRun('barrow', 'scribe', 11, { build: AUTHOR, seed: 5, probe });
      if (!r.cleared || r.deaths > 0) throw new Error(`cleared ${r.cleared}, deaths ${r.deaths} (before the fix: 0)`);
    },
  },
  {
    // duelistlongwatch (backlog 89): at the Watchtower at 20 the Duelist held and charmed the Sentinel of the Long Watch's
    // adds for over 10 s without hurting it, and its leash clock (src/sim/ai.js) reset it (seed 38 at t7064). A boss whose
    // clock is 6 s old now gets her Underline, whose ticks keep it fresh.
    name: 'duelistlongwatch: the Duelist at the Watchtower at 20 never lets the Sentinel of the Long Watch reset (seed 38)',
    fn() {
      let late = 0;
      const probe = (w, p, fight) => {
        for (const m of fight) if (m.template === 'sentinel_long_watch' && m.ai.mode === 'combat' && !p.dead) {
          const age = w.tick - Math.max(m.ai.reachTick || 0, (m.lastHurt && m.lastHurt.tick) || 0);
          if (age > late) late = age;
        }
      };
      const r = clearRun('watchtower', 'scribe', 20, { build: DUELIST, seed: 38, probe });
      if (!r.cleared || r.deaths > 0) throw new Error(`cleared ${r.cleared}, deaths ${r.deaths} (before the fix: cleared, 0)`);
      if (r.resets) throw new Error(`the boss reset ${r.resets} time(s) (before the fix: 1)`);
      if (late >= 200) throw new Error(`the boss went ${late} ticks unhurt and unreached (its clock resets it at 200)`);
    },
  },
];
