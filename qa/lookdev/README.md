# qa/lookdev

The look-dev harness (`lookdev.py`, full guide in `docs/LOOKDEV.md`) and the verifier capture tools built on it.
Output goes to `qa/out/lookdev/` (ignored by git).

## Verifier capture tools (backlog 39, lane capture2)

Both shoot two served game trees, branch and base, into ONE contact sheet per run (`sheet.png`, branch left, base
right), with the look-dev boot (paused, seed 20261119, day 1, pinned 3D clock). Each side is a port: already serving
(`python tools/dev/serve.py --port N --root <tree>`), or pass `--branch-root` / `--base-root` and the script serves that
tree on that port itself and stops it at the end. A base tree: `git archive HEAD` of main, extracted anywhere.
`--base-port 0` shoots the branch only. Each run is about a minute on a quiet PC (hard stop: `--timeout`, 240 s).

```
python qa/lookdev/strip.py --ability warden_strike --cls warden --branch-port 9014 --branch-root . --base-port 9016 --base-root D:/LQOnline/capture2_base
python qa/lookdev/threedist.py --scene willowmere_square --branch-port 9014 --branch-root . --base-port 9016 --base-root D:/LQOnline/capture2_base
```

- `strip.py` (fxstrip): one ability by id and class, 5 stills (wind-up, hold, impact, payload, aftermath) on a sturdy
  foe 2 tiles east, on a fixed 1/60 s clock. `--scene` (default `valley_field`), `--dx/--dy`, `--mob`, `--level`,
  `--query zoom=2`. Out: `qa/out/lookdev/strip/<ability>_<scene>/` (sheet.png, strip.json with the event and phase
  clocks). Last line `FXSTRIP: ok= fail= errors= sheet=`.
- `threedist.py`: a named scene at far (22 m), mid (10 m) and foot level (3.2 m, pitch 3) through the horizon camera.
  `--yaw`, `--poses '{"mid":{"dist":8,"pitch":15}}'`, `--query tod=0.92`. Out: `qa/out/lookdev/threedist/<scene>_yaw<n>/`
  (sheet.png, threedist.json with the pose read back). Last line `THREEDIST: ok= fail= errors= sheet=`.
- Named scenes (both tools): every look-dev view that boots into the world (`willowmere_day`, `moor_day`, `town_*`,
  `horizon_*`, ...) plus `willowmere_square`, `valley_field`, `moor_field`. `--help` lists them.
