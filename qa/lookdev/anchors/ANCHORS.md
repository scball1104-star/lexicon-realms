# Look anchors: what a 1, a 2 and a 3 look like

Three of our own captures, pinned so a look score means the same thing on every night and from every critic.
Score a new capture by putting it next to these three, not against memory.

Scale (same as the 12/01 re-score, `D:\LQOnline\rc\look\rescore.md`): **1** token or rough; **2** works, but a
player would notice the gap against the bar; **3** at the bar ("at least Diablo 2 quality graphics", WoW-level
overall, original art). A 3 means you would put the capture next to a shipped classic and not flinch.

All three are desktop captures at 1600x900 from the `qa/lookdev/lookdev.py` harness, stored as JPEG (quality 82) so
they stay small. They live only here under qa/, which `tools/build/build_site.mjs` does not ship, so they are not in
the site's first load.

## The three anchors

| Score | Image | Source capture | Why it scores this |
|---|---|---|---|
| 1 | ![score 1](score1_town_rootbound_2026-11-23.jpg) `score1_town_rootbound_2026-11-23.jpg` | 11/23 sheet, `D:\lr_lookdev\out\today\01_town_rootbound.png` (view 01, `zone=rootbound&x=288&y=70&cls=scribe&tod=0.45&zoom=1`) | Nearly the whole frame is one dark cobble texture at one scale, with four lamp posts, two carts and a glass bubble on the hero: a test level, not a place. |
| 2 | ![score 2](score2_terrace_cloister_2026-12-01.jpg) `score2_terrace_cloister_2026-12-01.jpg` | 12/01 sheet, `D:\LQOnline\rc\look\new\terrace_cloister_desk.png` (Keepers' Terrace, Lower Cloister, Warden, level 1, midday, RTX 2060) | Real place: varied cobble, benches, shrubs, columns, townsfolk; but the ivy is flat green hexagon pads, the benches and wall caps are plain white boxes, and the plaza centre is thin, so a player sees the gap. |
| 3 | ![score 3](score3_willowmere_day_2026-12-01.jpg) `score3_willowmere_day_2026-12-01.jpg` | 12/01 sheet, `D:\LQOnline\rc\look\desk\06_willowmere_day.png` (view 06, `skiptitle=1&cls=warden&tod=0.45&zoom=1`, RTX 2060) | Mossy tile roofs, stone walls with lit windows, a dressed well and stalls, pines, mixed cobble, dirt and grass verges, people in the street: it reads as a lived-in town at a glance. |

Same view, two dates: the 12/01 capture of view 01 (`D:\LQOnline\rc\look\desk\01_town_rootbound.png`) added stalls
and a lighter cobble and was scored 2 on 12/01, but about 60% of its frame is still bare cobble. Under the fail list
below that is now an automatic fail, which is why it is not the 2 anchor.

## Automatic fails

Any one of these caps the capture at 1, whatever else is good in it. Name which line it trips.

1. **A large flat uniform area.** Any 400x400 px window of a 1600x900 frame (a quarter of the screen height) that
   is one material at one scale with no prop, path, tone change or edge in it. Sky above a horizon does not count.
2. **UI covering the play path.** HUD, windows, touch buttons or toasts sitting over the hero, the ground just ahead
   of the hero, or the target. On phone, the world area must keep at least 60% of the screen height.
3. **Fog, dark or bloom standing in for geometry.** A region you cannot read because it is black, fogged or
   blown out, where the scene should have walls, floor or props (example: the 12/01 Lampfall phone capture, where
   the plaza is a stair-stepped black void; the raid Drove Gate interior where the room shape is not legible).
   Night and mood are fine when the shapes still read.
4. **No motion evidence for animation work.** A change to animation, effects, camera feel or anything that moves
   cannot be scored from one still. Without a frame strip or a short clip, it scores 1 for look until one is shown.

## How a verifier uses this

1. Capture the view the lane changed with `qa/lookdev/lookdev.py` (same seed, time of day and 1600x900 desktop
   profile as the anchors; phone uses the phone profile and is judged against the same words).
2. Check the four automatic fails first. If one trips, the score is 1; write which one and where in the frame.
3. Otherwise put the capture beside the three anchors and pick the nearest. Ties go down: "between 2 and 3" is 2.
4. Write one line that points at something visible in the capture (a material, a prop, a region), the way the
   anchor lines above do. "Looks better" is not a reason.
5. Report before and after scores for the same view. A lane that claims a look gain without a before capture is
   "could not verify".

Do not swap an anchor as a side effect of a lane just because the game got better; propose it as its own backlog
item so old and new scores stay comparable.

Who scored what: the 2 and 3 are the 12/01 critic's scores (rescore.md, Section 2 and row 06). The 11/23 sheet had
no per-view scores, so the 1 is this lane's score, given against the same scale.
