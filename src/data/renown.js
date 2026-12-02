// Renown after the level cap (docs/design/PROGRESSION.md, BUILDS_2 5.6). Overflow XP fills Renown levels; each level is
// a choice of +1% to one main stat (cap +10% total), a one-time Lantern Glow, or a gold chest. Plain data: the sim
// reads these through content.progression.renown (src/data/progression.js copies them).
//
// Cap 50 (stage 4, D:/LQOnline/stage4/BRIEF_cap50_far_margin.md section 6.2, Scott's 24 h default applied 2026-12-01):
// the quieter track. The rank re-anchors by the cap in force (BY_CAP: 44,240 XP and a 600 gold chest at 50) and gives no
// new power. Ranks earned at cap 50 also count as Standing (save field `renown.q`), which unlocks fixed rewards
// (STANDING below). Every name here is DRAFT.
export const RENOWN = Object.freeze({
  // About one late level (xpToNext[29] is 19,040). Flat so every Renown level costs the same.
  xpToNext: 19200,
  goldChest: 200,
  statCap: 10,
  stats: Object.freeze(['sta', 'str', 'agi', 'int', 'spi']),
  statName: Object.freeze({ sta: 'Stamina', str: 'Strength', agi: 'Agility', int: 'Intellect', spi: 'Spirit' }),
  // [upToCap, rank size, gold chest], first match wins (the same rows as progression.js renown.byCap)
  byCap: Object.freeze([Object.freeze([49, 19200, 200]), Object.freeze([50, 44240, 600])]),
});

// Standing: ranks earned while the cap is at least `fromCap`. Rewards are fixed (not choices) and come once each; a
// reward whose content is not in this build yet (the Vellum Grey before its lane lands) is granted when it appears.
//   title   a title from src/data/titles.js (account-wide, src/sim/titles.js)
//   mount   a mount kind from content.mounts (the Vellum Grey, lane s4mount)
//   recall  Lantern Recall (RECALL below)
//   bag     one more bag slot (src/sim/renown.js standingBagSlots)
//   glow    the Lantern Glow turns ink blue (and is given if the hero never took it)
export const STANDING = Object.freeze({
  fromCap: 50,
  rewards: Object.freeze([
    Object.freeze({ rank: 1, kind: 'title', title: 'of_the_margin', label: 'the title "of the Margin"' }),
    Object.freeze({ rank: 3, kind: 'mount', mount: 'vellum_grey', label: 'the Vellum Grey' }),
    Object.freeze({ rank: 5, kind: 'recall', label: 'Lantern Recall' }),
    Object.freeze({ rank: 8, kind: 'bag', slots: 1, label: 'one more bag slot' }),
    Object.freeze({ rank: 12, kind: 'glow', glow: 'ink', label: 'an ink-blue Lantern Glow' }),
    Object.freeze({ rank: 20, kind: 'title', title: 'named_twice', label: 'the title "Named Twice"' }),
  ]),
});

// Lantern Recall (Standing 5): once a day (the world's day, never the PC clock), a 10 s cast that takes you to your last
// lantern. Outdoors only, at both ends. Moving, a fight, a cast or death breaks it.
export const RECALL = Object.freeze({ castSec: 10, perDay: 1, name: 'Lantern Recall' });
