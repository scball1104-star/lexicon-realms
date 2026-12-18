# Taming (BACKLOG 171)

Owner: game design. Written 2026-12-17, lane classdesign. Status: **design only**. Tags: **Fact**, **Inference**.

## The ask

A player asked for a taming system, "druid style": win a beast over and keep it as a companion.

## What the game has today (Fact)

- No taming. Mounts are bought from a stable (src/data/mounts.js) and are rides, not fighters.
- Pets exist as summons with a `pet` block (src/data/builds2*.js): Sand Kestrel (Wayfinder) now **stays** until sent away
  (`stays: true`, src/sim/combat.js keepPet); Kindred Light and Ink Hound are being made to stay (lane stayall).
- BUILDS_2 section 7: "pets count as half a hero" for foe scaling and take threat like one.
- Foes have families (src/data/mobs.js): beast is the most common (13), then spirit (12).

## Smallest version that delivers the feel

**The Wayfinder tames; the companion takes the Kestrel's place.** The Falconer is already the beast-partner build, and the
stay-pet engine is already built for the Kestrel. So:

- **Tame**: a skill the Wayfinder gets with Sand Kestrel. Use it on a beast-family foe at or below your level, under 25%
  health, not elite, rare or boss. A 3 s channel (broken by a hit); success turns the foe into your companion.
- **The companion uses the Kestrel's numbers** (damage, health share, cast break) whatever the beast. The beast changes
  two things only: its **look** (its own model or sprite, no new art) and **one family trait**, for example a wolf's bite
  bleeds, a boar holds one foe's attention, a spider's bite slows, a bird keeps the Kestrel's cast break and Dive.
- **One companion out, three kept.** A tamed beast you are not using waits at any lantern (a list of three). Name it.
- No taming for other classes in version 1. Other classes get companions through their own signatures (Warden's called
  fighters, lane wardencall) or later through a Calling (ASCENDING.md).

## How it fits Builds 2

| part | fit |
|---|---|
| tracks | unchanged: no Wayfinder node names the Kestrel today (Fact), so every node works the same with a tamed companion |
| named builds | Falconer suggests Tame; Stormcaller and Grapple Skirmisher are unchanged |
| signatures | Sand Kestrel stays the signature; Tame rides on it, so the signature order and the gate do not move |
| keystones | unchanged |
| 25 to 45 passive picks | unchanged. A skill link can reach companions later ("summon" is already a link tag, SKILL_LINKS.md) |

## What it costs to build

| piece | size |
|---|---|
| Tame command, channel, the rules (family, level, health, not elite), events | S |
| companion = Kestrel pet with a beast's look and one trait; four traits | M |
| save: `companion: { mob, name, trait }` and a kept list of three (optional fields, old saves load with the Kestrel) | S |
| look: 3D uses the foe's own model at pet scale; 2D uses the foe's existing sprite (the 2D renderer is frozen: no new 2D art) | S |
| lantern list and naming in the UI | S |
| bots: Falconer to 50 with each trait, 9 to 14 s band, pack band | M |

## Risks

- **Balance.** Every beast must cost the same: the trait is the only difference, and each trait is held to the Kestrel's
  budget (the bots measure each). Taming must not be a way to get an elite's health or damage: the companion's numbers
  come from the hero, never from the foe.
- **Exploits.** Taming a quest foe could stall a quest (the tamed foe counts as killed for quest credit and loot, so
  nothing is lost). In co-op, only the hero who finishes the channel gets the beast; a party member's kill can't be
  taken mid-channel.
- **Saves and co-op.** The companion lives in the hero's save, like a mount. The server checks the mob id on load and
  falls back to the Kestrel if it is unknown.
- **Art.** A beast without a 3D model shows its 2D sprite in 2D and the Kestrel in 3D until a model exists.

## How the training range shows it

A "Companion" choice next to Sand Kestrel in the range: each beast family, so the player sees each trait's damage and
uptime in the meter's summon row (Fact: the range already has a per-summon row) before going out to tame one.

## Order

After skill links (SKILL_LINKS.md) and the first Calling (ASCENDING.md): Taming reuses the stay-pet work (lanes staypets
and stayall) and should start after both are live. Night 1: Tame rules and save, sim only, with tests. Night 2: look and
UI. Night 3: bots and traits tuned one number at a time.
