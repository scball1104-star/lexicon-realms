# Lexicon Realms: road to 1.0

The repo copy of the plan Scott approved on Sat Nov 28, 2026 (revision 2, "All recommendations approved"). The full
plan, with the measurements and reasoning behind it, is `reports/lexicon_quest_online/plan_to_v1.md` in Scott's PKA
folder on G:. This file is the working map; if the two disagree on a rule, the G: plan wins and this file is fixed.

Every session reads this file and `docs/roadmap/STATE.json` first, and claims its lane before starting work:

```
node tools/roadmap/claim.mjs status
node tools/roadmap/claim.mjs claim <lane> --session <id> --worktree <path> --branch <name>
```

A second claim of a held lane exits 3 and names the holder: stop and report, do not start. `docs/roadmap/STATE.md` has
the state file's schema.

## Project rules (approved Nov 28)

| # | Rule |
|---|---|
| 1 | Brief plus 3 stills only for new places and big new looks: zones, dungeons, raid wings, mounts. Smaller visual work ships; the digest shows before and after pictures, and one word ("revert") undoes it. |
| 2 | Standing push go: anything that passes every check and the independent verify goes live. Scott can say "revert" at any time. A failed live check reverts on its own. |
| 3 | An unanswered question takes the recommended answer after 24 hours, except anything involving money or that cannot be undone. |
| 4 | No canon or lore locks for Realms. The only line kept: never edit Lexicon Quest itself or its repo. |
| 5 | A small free-tier backend joins the game (cloud saves, a relay so every friend connects, a lobby). Scott creates the account; agents never sign up for anything. |
| 6 | The 2D renderer is frozen (no new features) and retires once automatic quality lands. |
| 7 | Buy the two art packs: animations ($9.99) and outfits ($20). Scott makes the purchase; agents never enter payment details. |
| 8 | No cap on how many agents run at once; the 85% weekly usage ceiling stays. |

Kept from before: a different agent verifies before anything goes live; no Blizzard names or art; restricted-license
models stay out of the public repo; commits only with the noreply identity
`scball1104-star <340376815+scball1104-star@users.noreply.github.com>`; folder deletes are Scott's; no em dashes; light
death.

## 1.0 targets

Each target has a gate a script checks. `qa/scorecard/run.mjs` measures the ones marked (S); the rest are still to add.

| Area | 1.0 target | At the plan (11/28) |
|---|---|---|
| Levels and content | Cap 50, four stages, 3 raid wings, Renown at 50 | Cap 35, wing 2 of 3 |
| Desktop speed, good GPU (RTX 2060) (S) | 60 fps, worst frames under 20 ms, at 1080p | Unproven on a quiet PC |
| Desktop speed, laptop GPU (Intel class) (S) | 40+ fps at 1080p by dropping quality on its own | 15 fps at 1600x900 on the title square |
| Phone (844x390) (S) | 50+ fps | 57 fps on the title square |
| First load (S) | Under 8 MB before you can play | 17 MB and 814 files (live site, gzip) |
| Online | 4 friends connect on any home network; 2-hour session with no desync | Public brokers plus STUN, no TURN; no soak |
| Saves | A hero can never be lost; move it phone to PC | One browser only |
| Stability (S: boot errors only) | 0 errors in a 60-minute bot session, every class | 0 errors on boot |
| Balance (S: builds2 gate) | Plain foe 9 to 14 s; slowest build within 25% of fastest; 1 to 50 within 15% of target minutes per class | Gate passes to 35 |
| Looks | Every look-dev scorecard row at 3 of 3 | Most rows at 2 |
| Fun, measured | Scott plus 2 friends rate two sessions 4 of 5 or better on fun, clarity, looks, speed | Not measured |

## Phases

**Phase 0: the machine that runs the rest (1 to 2 days).** Roadmap and STATE.json in the repo; the lane lock
(`tools/roadmap/claim.mjs`); the Realms Scorecard (`qa/scorecard/run.mjs`); quiet measurement at 2 to 5 AM Eastern on
the RTX; the fast gate split (`node qa/run.mjs --smoke` for every merge, the full suite before every push); Scott's
playtest card (4 ratings plus a free line, stored on the device, sent only when he presses copy).

**Phase 1: harden the base (about 1 week).** Lanes: speed (auto quality, town instancing and LOD, a Settings speed
readout); load (bundle, atlases, zone art on approach, title under 8 MB); saves (hero backup code and file, auto backup
before a save-format change, Home Screen warning); backend (Cloudflare Workers plus Durable Objects: cloud saves, TURN,
lobby; waits on Scott's account to go live); online (reconnect, host hand-off, desync detector); combat feel pass 2;
real animations (waits on Scott's pack purchase); 2D freeze; the title "New this week" card. Exit: laptop GPU 40+ fps,
first load under 8 MB, 4-client soak passes 2 hours, every old save loads.

**Phase 2: stage 2, cap 40.** Keepers' Terrace, the Sealed Stacks, the Millrace Courser (briefs and stills sent 11/27;
rule 3 default applies). Lanes: zone, dungeon, systems (cap 40, Renown resume, keystone slot 3, affix tier 10), mid-level
and cross-class sets.

**Phase 3: stage 3, cap 45.** Lampfall and the Lampfall Elk (brief plus 3 stills), the level 45 pick for all five
classes, PAST_40 talent paths, profession Keeper rank, affix tier 11, a mid-band cave.

**Phase 4: stage 4, cap 50.** The Far Margin, the scriptorium, Tollhall raid wing 3, scriptorium legendaries' looks, the
cap-50 mount; Renown re-anchors as the quieter track; titles; affix tier 12.

**Phase 5: release candidate (about 1 week).** Measure (full scorecard, 1 to 50 bot per class, 4-client soak, look-dev
re-score by a critic on a different model); tune with bots (XP pace, kill time, deaths per hour, gold, drops); two
playtest nights; polish punch list; freeze (two days of fixes only, all gates green twice), then 1.0.

**Phase 6: after 1.0.** Weekly: Scott's bug reports first, a scorecard run, one small treat. Bigger content only on a
new brief.

## How each piece gets checked

| Check | Who | When | Fails if |
|---|---|---|---|
| Smoke gate (`node qa/run.mjs --smoke`, about 1 minute) | the lane | every commit | any test fails |
| Full suite (`node qa/run.mjs`) + balance gate (`node qa/sim/builds2.mjs`) | a verifier agent, not the builder | before every merge to main | any fail, or the gate leaves 9 to 14 s |
| Scorecard (`node qa/scorecard/run.mjs --baseline <last live json>`) | the Director, night run | daily and before every push | any target drops versus the last live build |
| Cross-check of numbers that reach Scott | a second model (`cross_verify.py`) | every digest | a figure cannot be matched to a file or run |
| Live check | the Director | after every push | Pages run not success, or version.json not the pushed sha |
| Look | critic agent with the 18-view look-dev sheet, before and after | end of every stage | any row goes down |
| Fun | Scott and friends, playtest card | Phase 5, then monthly | average under 4 of 5 |

Known traps: Pages "No artifacts named github-pages" (re-run failed jobs); CRLF rewrites by agents (`src/data/items.js`
and `qa/tests/dloot.test.mjs` are CRLF; diff with and without line endings before commit); a stale server answering on
port 8790 (the scorecard serves on a free port and checks a one-off nonce file first); main moving under you (fetch
before every push); socket exhaustion flakes, ERR_NO_BUFFER_SPACE (retry once, record the retry, compare against the
old build).

## Running it without Scott steering

A "Realms Director" (a scheduled headless run every 4 hours, plus the nightly scorecard) grounds the date in Eastern
time, checks weekly usage (under 85%), reads STATE.json and the claims, finishes in-flight lanes, has a different agent
verify, pushes what passes (rule 2), confirms the live build (auto-revert on a failed live check), applies 24-hour
defaults that are not money or irreversible (rule 3), writes `REALMS_DIRECTOR_DONE: ...`, and sends one digest a day.
It never pushes past a failed gate or a skipped verify, spends money, signs up for anything, starts a zone, dungeon,
raid wing or mount without stills, edits Scott's PKA memory or prompts, deletes folders, touches Lexicon Quest, or
commits under any identity but the noreply one.
