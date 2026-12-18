# Ascending: Callings (BACKLOG 172)

Owner: game design. Written 2026-12-17, lane classdesign. Status: **design only**. Tags: **Fact**, **Inference**.

## The ask

A player asked for a later step where a hero ascends into a sub-class with its own tree, and for two classes in one hero.

## What the game has today (Fact)

- Five classes, each with six tracks, three named builds, three signatures (10, 20, 35), keystone slots at 10, 25 and 40,
  skill picks to 45, level cap 50, then Renown (docs/design/BUILDS_2.md, src/data/builds2*.js).
- Past 40 a hero gets little that is new: five points per five levels on the same tracks (src/data/builds2_cap45.js,
  builds2_cap50.js) and the level 45 pick.

## Smallest version that delivers the feel

**A Calling at level 40.** After the third keystone slot opens, the class trainer offers a short trial (one quest, one
fight). Finish it and choose one of **three Callings** for your class. A Calling is a seventh, small tree with its own
points:

- **Six nodes**: four small ones (3 ranks each) and two big ones (1 rank, one of them the capstone at 50).
- **Its own points**: one per level from 41 to 50 (10 points; the tree costs 4 x 3 + 2 = 14, so you still choose).
- **One skill change** per Calling, carried by a skill link or a conversion (SKILL_LINKS.md), so a Calling bends the
  skills you already know instead of adding buttons.
- **Two classes in one hero, the small way:** each class has one Calling that borrows from another class, for example a
  Warden Calling with a Mender-style heal on blocks, or a Scribe Calling with an Inkblade-style mark. That gives the feel
  of a second class without a 25-pair balance matrix. True dual classing is **not** recommended (Inference: every pair
  would need its own bots, and the six tracks already give each class its range).
- Change your Calling at the trainer for the normal respec price; the Calling's points refund.

## How it fits Builds 2

| part | fit |
|---|---|
| tracks | the six tracks are unchanged; the Calling is a seventh tree with its own pool, so 40 to 50 points still go where they go now |
| named builds | each named build suggests one Calling (3 builds, 3 Callings: one each, but any build may take any) |
| signatures | unchanged; a Calling's link may reach a signature when the tags fit |
| keystones | the Calling's capstone is not a keystone and does not use a slot |
| 25 to 45 passive picks | unchanged; same node shape and engine (src/sim/data.js reads Calling nodes like track nodes) |

Data shape: Builds 2 nodes with `track: 'calling_<id>'` and `kind: 'calling'`; `RULES.calling = { level: 40, pointsFrom: 41 }`.
Save: `build.calling` (an id, or null) and the Calling's ranks in `build.ranks` (an optional field; no SAVE_VERSION change).

## What it costs to build

| piece | size |
|---|---|
| engine: the pool, the gate at 40, choosing and changing, save round trip, tests | M |
| one Calling for one class end to end, with its trial and the range showing it (the proof) | M |
| the other fourteen Callings: 6 nodes each, 84 nodes | L |
| talents window: a seventh tab | S |
| bots: every named build with its suggested Calling, 41 to 50 | M |
| trials: 15 short quests (or one shared trial with five class versions) | M |

## Risks

- **Power at 41 to 50.** Ten more points is real power. Guard: a full Calling moves a build at most 10% at 50; the gate's
  9 to 14 s band and 25% spread must hold at every level from 41.
- **Saves.** Old heroes past 40 get the trial at their trainer; nothing is taken away.
- **Choice weight.** A Calling that is clearly best makes the other two dead. The bots run each Calling with each named
  build and flag one that wins both damage and safety (BUILDS_2 section 7, "fork balance").
- **Scope.** 15 Callings is a lot. Ship one class's three first, then one class a night.

## How the training range shows it

The range starts at the cap with every point (Fact: src/sim/range.js), so it shows the Calling tab with all 10 points and
lets a player try each Calling against the dummies and compare before and after, before doing the trial.

## Order

After skill links are live (Callings use links for their skill changes). Night 1: the engine and the Warden's three
Callings, sim only, with tests and the range. Night 2: the trial and the window. Then one class a night, bots each time.
