# Skill links (BACKLOG 199)

Owner: game design. Written 2026-12-17, lane classdesign. Status: **first piece built, range only** (Scott's standing go,
2026-12-17: "Just make the updates, don't wait for me"). Tags: **Fact** (read in the repo), **Inference** (judgment).

## The ask

A player asked for upgrades that change how other skills behave, so builds combine. His test: if he takes a conversion
upgrade, does it work with a frost skill? Today the honest answer is "read the code" (Fact: no tooltip names which skills
a talent touches).

## What the game has today (Fact)

- Talents change **named** skills: `modAbility` patches (about 80 of them in src/data/builds2*.js), applied by
  src/sim/data.js. A talent that says "Strike leaves slag" changes Strike and nothing else.
- Two **conversions** already exist, applied at the moment of damage: Pure Light (Mender, script `all_light`) and Storm
  Arrows (Wayfinder fork, mod `stormShots`).
- Nothing changes skills **by kind** (every fire hit, every damage over time). So a conversion never feeds anything.

## What it adds

- A **link**: a rule on a kind of skill, not a named one. "Every skill of yours that hits with fire leaves coals."
- A **conversion**: changes what named skills are. "Strike hits with fire." A conversion is a normal `modAbility`.
- **Tags**, read from each skill's data after talents and gear changed it: hit, dot, heal, area, cast, move, summon,
  control, and school:<name>. Pure Light and Storm Arrows count. So conversion plus link combine, and the game can say so.
- **Two passes**, so links combine without loops: links that add an effect go first, then the tags are read again and
  links that scale numbers go second. A link never sets a value (it adds, multiplies or adds an effect).
- **Tooltip line**, computed for the hero: "Works with: Strike, Sweeping Blow." or "Works with none of your skills yet.
  With Forge Temper: Strike, Sweeping Blow, Anvil Drop, Gatewheel."

## How it fits Builds 2

| part | fit |
|---|---|
| tracks | unchanged tonight. Later, a weakness track's tier 4 may carry a link (Inference: the place where a build bends) |
| named builds | each gets one suggested link, chosen to suit it (Forge Reaver: Forge Temper; Wordstorm: Blotting) |
| signatures | links reach signatures when the tags fit (Quickened Verse speeds Kindred Light's cast). No signature is named in a link |
| keystones | none carries a link in version 1; keystone slots are untouched |
| 25 to 45 passive picks | a link uses the same shape (`passive: { links }`), so it joins the picks' engine with no new code |
| gear | legendary powers and set bonuses can carry `links` already (the engine reads them); none does yet |

**How links are earned (next piece):** a **Link slot** at level 20 and a second at 40. Pick from your class's list at a
lantern; swapping is free out of combat, like the skill bar. Stored as `build.links` (an optional list: old saves load
with none, no SAVE_VERSION change).

## Smallest version that delivers the feel

Twelve passives, two or three per class, each one either a conversion or a link that visibly changes a skill. Built
tonight: Warden (Forge Temper, Banked Coals, Long Burn), Mender (Quickened Verse, Echoing Bell, Searing Word), Scribe
(Blotting, Heavy Hand, Long Ink), Wayfinder (Thornbite, Wide Spread), Inkblade (Open Wounds, Short Shadow). Each class has
one combination worth finding: Forge Temper makes Banked Coals reach Strike; Storm Arrows makes Thornbite reach every
shot; Blotting makes Exclamation a control skill, so Heavy Hand reaches it.

## Cost

| piece | size |
|---|---|
| engine, tags, two passes, tooltip helper, twelve passives, tests (built 2026-12-17) | S |
| Link slot, `build.links`, the lantern command, save round trip | S |
| talents window row and the range's "Works with" line | S |
| bots: each named build with its suggested link; one number at a time to the 9 to 14 s band | M |
| Storm Quiver and other buff conversions (links read when a toggle changes, not only the build) | S |

## Risks

- **Balance.** A link touches many skills at once (Thornbite on Quick Shot, which has no cooldown). Guard: a link is
  measured as a pair with its conversion; a suggested link may move a build at most 10% at any gated level; the 9 to 14 s
  band and the 25% spread hold with links on. Until then no hero in the game can hold one (Fact: no pick, signature or
  trainer offers them; a test checks).
- **Stacking.** Links multiply with talents (Heavy Hand on a Full Stop that is already +40%). The soft caps in BUILDS_2
  section 7 still apply; the bots check the largest number at 50 stays under 10,000.
- **Saves.** `build.links` is optional; an unknown link id is dropped on load. No hero loses anything.
- **Determinism.** Links are part of the cached skill, keyed by the build (Fact: src/sim/data.js talentKey). No world
  state, no state hash change.
- **Buff conversions.** Storm Quiver (a toggle) does not count yet; the tooltip must not claim it does.

## How the training range shows it

- Every link is listed with the class's passives ("Turn on"); the text says "Range only for now" (Fact: the range lists
  every passive of the class).
- Every hit's breakdown names the link in its own line (built tonight: src/sim/range.js names a link's patch by its
  passive; a test checks nothing is unattributed).
- Compare shows before and after per skill (Fact: compareTalent takes any passive).
- Next: the "Works with" line under each link (the helper `linkTooltip` is in src/sim/links.js).

## Build order (next nights)

1. Night 2: Link slot rules, `build.links`, the lantern command and save round trip; the range's "Works with" line
   (after the rangearea lane merges, to avoid a clash in the range screen).
2. Night 3: bots with suggested links, one number at a time; then turn the slot on in the game, with a What's New line.
3. Night 4: buff conversions (Storm Quiver), two legendary powers with links.
