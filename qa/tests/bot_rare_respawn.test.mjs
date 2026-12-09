// rarerespawn (2026-12-09, backlog 80, bots150 bug 14): two harness-noise fixes in qa/bot/lib/bot.mjs.
// (a) `mob_never_respawned` checked a rare against 1800 s + 180 s grace (the rare mob def's `respawn`, the LOW end of its
//     window), but src/sim/worldlife.js rolls a rare's respawn anywhere in content.rares[id].respawn (30 to 60 min): 28
//     false flags in bots150 night 2 (old_mossback, smudgemother, tanglefoot, sir_splotch, all at deadForSec 1985).
//     respawnBoundSec now reads the top of the window from the game data; every other foe keeps the old rule.
// (b) a death whose killer entity is gone was recorded with killer null although lastDmg.src named the foe (weir_rat,
//     drowned_drover, lf_* in bots150, every one at ago 0). deathKiller falls back to lastDmg.src.
import { assert, eq } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createWorld } from '../../src/sim/index.js';
import { respawnBoundSec, deathKiller } from '../bot/lib/bot.mjs';

const S = 20;   // ticks per sim second
const GRACE = 180;   // the check's grace, seconds (bot.mjs: exp + 180 * 20)
// the rule the check used before this fix, for every mob (kept here only to prove normal foes did not move)
const oldBound = (C, e) => { const t = C.mobs[e.template] || {}; return e.spawn.respawn ?? t.respawn ?? (t.elite ? 360 : t.kind === 'weak' ? 60 : 90); };

export const tests = [
  { name: 'bot respawn check: every rare the sim can roll stays inside respawnBoundSec (no false mob_never_respawned)', fn() {
    const C = buildContent();
    const w = createWorld({ seed: 4, content: C });
    const rares = w.state.ents.filter((e) => e.kind === 'mob' && C.rares && C.rares[e.template]);
    assert(rares.length >= 8, `the world has its rares (${rares.length})`);
    for (const m of rares) {
      const bound = respawnBoundSec(C, m);
      eq(bound, C.rares[m.template].respawn[1], `${m.template}: the bound is the top of the game's own window`);
      assert(bound > oldBound(C, m), `${m.template}: the bound (${bound}) is above the old low-end bound (${oldBound(C, m)})`);
      // the bots150 case: dead 1985 s (flagged before) is inside the window now
      assert(1985 <= bound + GRACE, `${m.template}: 1985 s dead is not flagged`);
      // the sim's own roll (a copy, so the world's mob is not moved), over many kill counts
      for (let n = 0; n < 40; n++) {
        const c = JSON.parse(JSON.stringify(m));
        c.rareKills = n;
        const t0 = w.tick;
        w.internals.life.onMobDeath(c);
        const wait = c.respawnAt - t0;
        assert(wait <= bound * S, `${m.template} kill ${n + 1}: the sim's respawn ${wait / S} s is inside the bound ${bound} s`);
      }
    }
    // and the old rule really did flag some of these rolls (the bug this fixes)
    const m = rares.find((e) => e.template === 'rare_old_mossback');
    let over = 0;
    for (let n = 0; n < 40; n++) { const c = JSON.parse(JSON.stringify(m)); c.rareKills = n; w.internals.life.onMobDeath(c); if (c.respawnAt - w.tick > (oldBound(C, m) + GRACE) * S) over++; }
    assert(over > 0, 'the old 1800 s + 180 s bound is below some real rolls');
  } },
  { name: 'bot respawn check: normal foes keep the old bound (spawn respawn, mob respawn, elite/weak defaults)', fn() {
    const C = buildContent();
    const w = createWorld({ seed: 4, content: C });
    let n = 0;
    for (const e of w.state.ents) {
      if (e.kind !== 'mob' || !e.spawn || (C.rares && C.rares[e.template])) continue;
      eq(respawnBoundSec(C, e), oldBound(C, e), `${e.template}#${e.id}`);
      n++;
    }
    assert(n > 100, `checked the world's normal foes (${n})`);
    // the defaults, on fake templates
    const F = { mobs: { a: { elite: true }, b: { kind: 'weak' }, c: {}, d: { respawn: 45 } }, rares: {} };
    eq(respawnBoundSec(F, { template: 'a', spawn: {} }), 360, 'elite default');
    eq(respawnBoundSec(F, { template: 'b', spawn: {} }), 60, 'weak default');
    eq(respawnBoundSec(F, { template: 'c', spawn: {} }), 90, 'plain default');
    eq(respawnBoundSec(F, { template: 'd', spawn: { respawn: null } }), 45, 'the mob def respawn');
    eq(respawnBoundSec(F, { template: 'd', spawn: { respawn: 120 } }), 120, 'the spawn respawn wins');
    eq(respawnBoundSec({ mobs: F.mobs }, { template: 'c', spawn: {} }), 90, 'content without rares');
  } },
  { name: 'bot death record: killer falls back to lastDmg.src when the killer entity is gone', fn() {
    const tick = 5000;
    const lastDmg = { ability: 'auto', src: 'weir_rat', level: 31, periodic: false, tick };
    // the entity is there: it wins
    const a = deathKiller({ template: 'drowned_drover', level: 33 }, lastDmg, tick);
    eq(a.killer, 'drowned_drover', 'the killer entity'); eq(a.killerLevel, 33, 'its level');
    // gone (w.get(ev.killer) null, or no ev.killer): the last damage names it (bots150: weir_rat, ago 0)
    const b = deathKiller(null, lastDmg, tick);
    eq(b.killer, 'weir_rat', 'lastDmg.src'); eq(b.killerLevel, 31, 'lastDmg level');
    // an older lastDmg without a level (the record shape before this fix)
    eq(deathKiller(null, { src: 'lf_scraper', tick }, tick + 20).killerLevel, null, 'no level: null');
    eq(deathKiller(null, { src: 'lf_scraper', tick }, tick + 20).killer, 'lf_scraper', 'still named');
    // a stale hit (over 5 s before the death) is not blamed, and nothing at all stays null
    eq(deathKiller(null, lastDmg, tick + 6 * S).killer, null, 'a 6 s old hit is not the killer');
    eq(deathKiller(null, { src: null, tick }, tick).killer, null, 'lastDmg with no src');
    eq(deathKiller(null, null, tick).killer, null, 'no lastDmg');
  } },
];
