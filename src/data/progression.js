// Progression numbers (docs/design/PROGRESSION.md). Plain data: the sim reads these through content.progression.
// Every number here is copied from PROGRESSION.md / CLASSES.md section 0; formulas are written as coefficients so the
// sim (src/sim/progression.js, src/sim/stats.js) evaluates them. Change a number here, never in the sim.

import { STANDING, RECALL } from './renown.js';   // cap 50: Standing and Lantern Recall (the sim reads them here)
import { TITLES } from './titles.js';             // cap 50: titles (the sim reads them here)

export const PROGRESSION = {
  // Cap 30 (BUILDS_2 phase 10, the 20 to 30 band; Scott 2026-11-22 "Go with all of it"). Levels 1 to 14 keep the old
  // numbers exactly; 15 to 29 extend the same rule (BUILDS_2 5.2: 4 x kill XP x target minutes 20 + (L - 14)).
  // Cap 35 (cap 35 stage 1, the Millrace; Scott approved the brief 2026-11-27): 30 to 34 extend the same rule with target
  // minutes 36 + 0.8 x (L - 30) (BRIEF_cap35_millrace.md section 5). Levels 1 to 29 are unchanged.
  // Cap 40 (stage 2, Keepers' Terrace and the Sealed Stacks; Scott approved the brief 2026-11-28): 35 to 39 on the same
  // rule (BRIEF_cap40_terrace_stacks.md section 5), so 40 comes at 478,250. Levels 1 to 34 are unchanged.
  // Cap 45 (stage 3, Lampfall and the Lampblack Mine; Scott's 24 h default on the brief applied 2026-11-29): 40 to 44 on
  // the approved curve (BRIEF_cap45_lampfall.md section 4), so 45 comes at 649,830. Levels 1 to 39 are unchanged.
  // Cap 50 (stage 4, the Far Margin; Scott's 24 h default on the brief applied 2026-12-01): 45 to 49 appended on the same
  // curve (BRIEF_cap50_far_margin.md section 6.1), so 50 comes at 856,300. Levels 1 to 44 are unchanged; tune with an
  // xpRate row, never by rewriting the table.
  maxLevel: 50,
  // XP to go from level L to L + 1 (index = level). PROGRESSION 1.
  xpToNext: [0, 480, 780, 1020, 1440, 1760, 2110, 2500, 2910, 3360, 3840, 4350, 4900, 5470, 6080, 6720, 7390, 8100, 8830, 9600,
    10400, 11230, 12100, 12990, 13920, 14880, 15870, 16900, 17950, 19040,
    20160, 21200, 22260, 23350, 24460,
    25600, 26760, 27960, 29170, 30410,
    31680, 32970, 34290, 35640, 37000,
    38400, 39820, 41270, 42740, 44240],
  // Cumulative XP at the start of each level (index = level). 41,000 at 15, 81,640 at 20, 142,280 at 25, 226,920 at 30,
  // 338,350 at 35, 478,250 at 40, 649,830 at 45, 856,300 at 50.
  xpAtLevel: [0, 0, 480, 1260, 2280, 3720, 5480, 7590, 10090, 13000, 16360, 20200, 24550, 29450, 34920, 41000, 47720, 55110, 63210, 72040, 81640,
    92040, 103270, 115370, 128360, 142280, 157160, 173030, 189930, 207880, 226920,
    247080, 268280, 290540, 313890, 338350,
    363950, 390710, 418670, 447840, 478250,
    509930, 542900, 577190, 612830, 649830,
    688230, 728050, 769320, 812060, 856300],
  // XP rate (Scott 2026-11-23, "Trim the XP"): a hero of level up to N earns this share of every XP grant (kills, quests,
  // dungeons, gathering, exploring). After the fix pass and the 25 Moor quests the questbot reached 20 in 171 to 219
  // minutes against the 300 target. 0.65 overshot (357 to 411 minutes, gold at 20 doubled from the extra grind); 0.75
  // aims at 300. [upToLevel, mult], first match wins; above every row, 1.
  // Scott 2026-11-24, "Make the first 3 levels still earn at 100% XP": levels 1 to 3 earn full XP.
  // Phase 5 balance loop (lane tune1, 2026-12-02; docs/design/BALANCE.md "XP pace by band"): once Lampfall's chain is
  // played, the questbot went 40 to 45 in 97 to 134 minutes against 228 (four classes, three seeds). 0.6 overshot (Warden
  // and Mender over 280); 0.7 gave 0.93x to 1.22x. [34, 1] keeps 20 to 34 at full XP; 45 and up stayed at full XP until row [49, 0.65] below.
  // Lane xprate3539 (BACKLOG 118, 2026-12-13): 35 to 39 at 0.85. Questbot 35 to 40 on main, seeds 3 and 4, target 208:
  // Warden and Wayfinder went from 0.58x to 0.64x to 0.86x to 0.98x; Mender and Inkblade from 0.54x to 0.58x to 0.76x to 0.80x.
  // Lane xprate4549 (BACKLOG 119, 2026-12-14): 45 to 49 at 0.65. Questbot 45 to 50 on main ee8fdc5, target 248: Warden and
  // Wayfinder went from 0.33x to 0.37x to 0.96x to 1.04x on seeds 3 and 4; Mender 0.40x to 1.12x (seed 3). 0.4 overshot (over 1.8x).
  // Lane namexp (BACKLOG 191, 2026-12-18), the second change that goes with killXp.mul 1.3: kill XP x1.3 alone made the
  // questbot 16 to 28 % faster from 30 up (Warden and Wayfinder, seed 3). These rows give it back, quests a little lower:
  // 10 to 19 at 0.65 (4 to 9 stay 0.75), 30 to 34 at 0.9, 35 to 39 at 0.7, 40 to 44 at 0.6, 45 to 49 at 0.55. Same seeds, base 9c98974 vs this: 35 to 50 back
  // inside 0.85x to 1.15x (0.87x to 1.06x); 10 to 20 0.82x to 0.89x (base 0.75x to 0.97x); 30 to 35 back to its old pace (0.52x to 0.55x, it was 0.48x to 0.50x before).
  // Runs and table: D:/LQOnline/roadmap/done/namexp.md.
  // Lane peyfix (player note 2026-12-21, "this is my 4th character leveling still seems a little slow maybe a buff to mobs and
  // a slight buff to quests"): 1 to 19 about a tenth higher ([3, 1.1], [9, 0.83], [19, 0.72]; they were 1, 0.75, 0.65), which
  // is the slight quest buff, and killXp.byLevel below adds the rest of the kill buff. 20 and up are unchanged.
  // Questbot minutes before and after: D:/LQOnline/roadmap/done/peyfix.md.
  xpRate: [[3, 1.1], [9, 0.83], [19, 0.72], [29, 1], [34, 0.9], [39, 0.7], [44, 0.6], [49, 0.55]],
  // At the cap, overflow XP fills Renown (below). Gold already banked from the old 1-per-50 rule stays in the bags;
  // leftover xpGoldAcc was never saved and is not converted. capGoldPerXp is kept so old notes and tools still read.
  capGoldPerXp: 50,
  // Renown after the cap (BUILDS_2 5.6; cap 35 since stage 1, cap 40 since stage 2, cap 45 since stage 3, rank size unchanged): each level is a choice of +1% to one
  // main stat (cap +10% total), a one-time Lantern Glow (the existing lantern icon, no new art), or a gold chest. See src/data/renown.js.
  // Cap 50 (stage 4, BRIEF_cap50_far_margin.md section 6.2): the quieter track. `byCap` re-anchors the rank by the cap in
  // force ([upToCap, xpToNext, goldChest], first match wins): 19,200 and 200 gold below 50, 44,240 (the last level's cost)
  // and 600 gold at 50. No new power: the +10% stat cap stays. Ranks earned at cap 50 also count as Standing (renown.js).
  renown: { xpToNext: 19200, goldChest: 200, statCap: 10, stats: ['sta', 'str', 'agi', 'int', 'spi'], byCap: [[49, 19200, 200], [50, 44240, 600]],
    standing: STANDING, recall: RECALL, titles: TITLES },
  // The zone re-spread (BUILDS_2 5.5 option 1 on today's zones, PROGRESSION.md 1.1): the zone generators author foe and
  // area levels on the old 1 to 15 scale; index = authoring level, value = the shipped level. The valley (1 to 6) is
  // unchanged; the Downs (5 to 9) stretch to 5 to 11, the High Moor (10 to 14) to 13 to 19. tools/maps/build_world.mjs
  // applies it to every spawn, area and zone level; quests.js and mobs.js carry the shipped numbers.
  zoneRespread: [0, 1, 2, 3, 4, 5, 6, 8, 10, 11, 13, 14, 16, 17, 19, 20],

  // Kill XP (2.1): (base + perLevel * mobLevel) * gap multiplier * kind multiplier * mul.
  // mul (namexp, BACKLOG 191, player note 2026-12-17 "normal mobs might need a lil more xp"): every foe's kill XP and
  // nothing else (quest, bounty, explore, dungeon, gather and ink XP keep base and perLevel). Measured before the change,
  // kills were 15% (20 to 30) to 53% (45 to 50) of a band's XP: D:/LQOnline/roadmap/done/namexp.md.
  // byLevel (lane peyfix, player note 2026-12-21): a second kill multiplier by the HERO's level, [upToLevel, mult], first match
  // wins, 1 above every row. With the xpRate rows above, a kill pays 1.32x to 1.33x what it did for heroes 1 to 19 and the
  // same as before from 20 up (those rates were tuned over many bot runs, so the global mul stays 1.3).
  killXp: { base: 20, perLevel: 4, mul: 1.3, byLevel: [[19, 1.2]] },
  // mob level minus your level -> multiplier. Below -4 = grey, no XP.
  killGap: { '4': 1.4, '3': 1.3, '2': 1.2, '1': 1.1, '0': 1.0, '-1': 0.9, '-2': 0.75, '-3': 0.55, '-4': 0.35 },
  killKind: { normal: 1, weak: 0.6, elite: 2.5, caster: 1, armored: 1 },
  // Quest XP (2.2) for the quest agent: your level minus quest level -> multiplier.
  questGap: { '2': 1.0, '3': 0.75, '4': 0.5, '5': 0.25 },

  // Builds 2 (docs/design/BUILDS_2.md, src/data/builds2.js, src/sim/builds2.js): six tracks, points from level 1, skill
  // picks. ON for the Mender since Scott approved the talents screen stills (2026-11-19, "Ok. Approved."; qa/out/builds2/),
  // and for the other four classes since their tracks landed (2026-11-19, phase 2). `classes`: the classes it covers; a
  // class not listed would keep today's talents below (none now; the old trees stay as dead data in talents.js).
  builds2: { enabled: true, classes: ['mender', 'warden', 'scribe', 'wayfinder', 'inkblade'] },

  // Talents (TALENTS 0, PROGRESSION 8).
  talents: { firstLevel: 5, pointsPerLevel: 1, tierStep: 2 },     // tier n opens at (n - 1) * tierStep points in its branch
  // Trainer cost of a new ability by its learn level (6.3). Level-1 abilities are known at creation.
  trainCost: { '1': 0, '3': 5, '6': 15, '10': 40, '14': 90, '20': 150, '25': 250 },
  // Respec (6.4): 10 + 5 * level gold; the first respec is free.
  respec: { base: 10, perLevel: 5, firstFree: true },

  // Mob stat curve (3): hp = round(100 + 40 L + 0.6 L^2); swing mean 2 + 2.2 L (+-15 %); gold [floor(L / 3), L].
  // lowLevelHp (fix pass 1, critique 7): foes of level 1 to 4 have 22% less health, tapering back to the curve by 7, so a
  // new hero's kills from the pull land near 10 to 14 s (30% landed at 9 s for three classes in the questbot). [upToLevel, mult], first match wins.
  // linearFrom (BUILDS_2 5.3, cap 20): past level 15 health grows in a straight line at the curve's own slope there,
  // hp(L) = hp(15) + 58 x (L - 15) (835 at 15, 1,125 at 20), so foes never outrun the heroes' linear growth.
  mobCurve: { hp: [100, 40, 0.6], hit: [2, 2.2], hitSpread: 0.15, attackSpeed: 2.0, lowLevelHp: [[4, 0.78], [5, 0.85], [6, 0.92]], linearFrom: [15, 58] },
  mobKinds: {
    normal: { hp: 1, damage: 1 },
    weak: { hp: 0.6, damage: 0.7 },
    caster: { hp: 0.85, damage: 0.7, bolt: { castTime: 2.0, range: 112, mult: 1.6 } },
    // class identity pass: the old flat 30% physical cut is now the `armored` trait's plating (mobTraits below)
    armored: { hp: 1.1, damage: 1, physReduce: 0, speedMult: 0.7, slowFloor: 0.3 },
    elite: { hp: 2.5, damage: 1.3 },
  },
  // Packs (combat role pass, 2026-11-19): a camp tagged as a pack in src/data/packs.js pulls as one fight, and each member
  // is lighter so the whole pack is about 1.6 to 2 normal foes ("elite-lite"). Keyed by pack size. hp and damage multiply
  // the member's curve values; xp multiplies its kill XP.
  packs: {
    2: { hp: 0.85, damage: 0.75, xp: 0.85 },
    3: { hp: 0.66, damage: 0.5, xp: 0.65 },
  },
  // Foe traits (class identity pass, Scott 2026-11-19: "Each class should have its own unique strength(s) and weakness(es)").
  // A mob template lists `traits`; kind 'armored' and kind 'caster' carry their trait too. Each trait is a rule the sim reads
  // (src/sim/stats.js recalcMob, src/sim/combat.js dealDamage and mobAttack, src/sim/ai.js speedOf):
  //   armored  plating: every weapon hit (physical, not over time) loses base + perLevel x level flat. Many small hits
  //            (daggers) lose the most, one big hit the least; spells, bleeds and traps over time ignore it.
  //   caster   stands off and casts a bolt (kind 'caster', mobKinds above). Spells ignore armor and block, so a caster
  //            duels a hero whose defense is distance or a shield.
  //   fast     moves speedMult x as fast; roots and slows on it last snareMult as long (the Wayfinder's Quarry holds it fully).
  //   heavy    swings `swing` x slower for `damage` x as much (the same damage per second); its blows cannot be blocked
  //            and each one knocks `drain` of that resource out of the hero it hits (Resolve: the Warden).
  //   tough    hp and damage multipliers (a lone hard foe); xp multiplies kill XP.
  mobTraits: {
    armored: { plating: { base: 1, perLevel: 0.6 } },
    caster: {},
    fast: { speedMult: 1.4, snareMult: 0.5 },
    heavy: { swing: 1.8, damage: 1.8, unblockable: true, drain: { resolve: 15 } },
    tough: { hp: 1.6, damage: 1.15, xp: 1.5 },
  },
  // Mob AI (3.2). Distances in px.
  mobAi: {
    speed: 72, armoredSpeed: 50, fleeSpeed: 80,
    aggroRadius: 80, aggroPerLevel: 8, aggroMin: 32, aggroMax: 128,
    stealthNotice: 24, stealthPerLevel: 8,
    social: 48, socialByLevel: [[2, 0], [4, 28]],          // [upToMobLevel, px]: a level 1-2 foe never calls friends (bug 14)
    leashDist: 640, leashTime: 10,
    flee: { pct: 0.2, time: 4, dist: 128 },
    respawn: { normal: 90, weak: 60, elite: 360 },
    respawnBlock: 192,                     // a camp never respawns within 12 tiles of a player in combat
    meleeReach: 40, standOff: 24,          // mobs walk to standOff, swing within meleeReach
  },

  // Combat constants (7, CLASSES 0).
  combat: {
    gcd: 1.0, critBase: 0.05, critMult: 1.5,
    pushback: 0.25, pushbackMax: 2, interruptLock: 3,
    combatEnd: 5,
    levelGapStep: 0.05, levelGapMax: 4,
    armor: { perLevel: 40, flat: 100, cap: 0.6 },
    block: { reduce: 0.5 },
    threatHeal: 0.5,
    threatSwitchMelee: 1.1, threatSwitchRanged: 1.3,
    dr: { window: 15, steps: [1, 0.5, 0.25, 0] },
    rootBreakPct: 0.2,
    eliteStunMult: 0.5,
  },

  // Rest and death (5).
  // standHpPct: health back per second standing out of combat after standDelay s. byLevel (critique 7, fix pass 1): a new
  // hero gets most of a bar back in the walk to the next foe, so levels 1 to 4 rarely need a sit; it tapers to the old 1%
  // by level 9. [upToLevel, pct], first match wins.
  rest: { sitDelay: 1, sitPct: 0.06, standDelay: 5, standHpPct: 0.01, standHpByLevel: [[4, 0.05], [6, 0.03], [8, 0.02]] },
  // lanternTouch px: you bind a lantern by walking within about 3 tiles of it (was 16 px, PLAYTEST_BOT bug 12)
  // wakeGrace s (respawnsafe, BACKLOG 23): after you wake at a lantern, foes do not notice you on their own for this long;
  // your first hit (or a heal in a fight) ends it. Bots died again and again riding back into the pack that killed them.
  death: { respawnDelay: 3, lanternTouch: 48, wakeGrace: 10 },

  // Design gear (4, PROGRESSION 9.1 assumption): weapon ilvl = level, gear adds floor(0.7 L) to the main stat and sta,
  // full-kit armor at ilvl L.
  gear: {
    weaponDps: [2.2, 0.85],                // dps(ilvl) = (2.2 + 0.85 ilvl) * type mult
    weaponSpread: 0.2,
    statPerLevel: 0.7,
    kitArmor: { plate: [32, 18], mail: [30, 16], leather: [20, 11], cloth: [10, 5] },
    shieldArmor: [8, 4],
  },
};

// Weapon types (CLASSES 0.4). speed s, type_mult.
export const WEAPON_TYPES = {
  sword: { speed: 2.4, mult: 1.0, hands: 1 },
  shield: { speed: 0, mult: 0, hands: 1, off: true },
  bow: { speed: 2.6, mult: 1.0, hands: 2 },
  dagger: { speed: 1.6, mult: 0.85, hands: 1 },
  rod: { speed: 3.0, mult: 0.75, hands: 1 },
  quill: { speed: 3.0, mult: 0.75, hands: 1 },
  bell: { speed: 0, mult: 0, hands: 1, off: true },
  book: { speed: 0, mult: 0, hands: 1, off: true },
};
