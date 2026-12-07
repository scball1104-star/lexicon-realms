"""threedist: one named scene at three camera distances (far, mid, foot level), branch and base side by side.

    python qa/lookdev/threedist.py --scene willowmere_square --branch-port 9014 --base-port 9016
    python qa/lookdev/threedist.py --scene moor_day --yaw 90 --branch-port 9014 --branch-root D:/lr_x \
        --base-port 9016 --base-root D:/LQOnline/capture2_base

Servers, scenes and boot are strip.py's (same seeded, paused look-dev boot; --branch-root / --base-root start
tools/dev/serve.py for that tree when nothing answers on the port, and stop it at the end; --base-port 0 = branch only).
The scene boots with the horizon camera (?cam=horizon, src/render3d/horizon_cam.js: yaw 0 looks north from the
hero's south side; dist 3.2 to 22 m; pitch 3 to 68 degrees down to the hero). For each distance the pose is written to
view.cam (as lookdev's HPOSE does), the world is redrawn until it says ready, then 40 more frames, then a still:

    far    dist 22 m,  pitch 40   (today's far view)
    mid    dist 10 m,  pitch 18
    foot   dist 3.2 m, pitch 3    (the lowest the camera goes: at the hero's feet, looking along the ground)

--poses '{"far":{"dist":22,"pitch":40},...}' overrides any of them. The pose read back from view.cam goes in
threedist.json (horizonPose clamps; phones and Low quality hold the pitch at 10 or more).
Writes qa/out/lookdev/threedist/<tag>/{branch,base}_<n>_<dist>.png, threedist.json and sheet.png
(rows = distances, columns = branch | base). Last line: THREEDIST: ok=<cells> fail=<cells> errors=<n> sheet=<path>
"""
import argparse, json, os, sys, threading, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from lookdev import FIX, GPU, DESK  # noqa: E402
from strip import ROOT, SCENES, PHASE_LABEL, tree_sides, stop_trees, merge_query, boot, settle, sheet, git_head  # noqa: E402

DISTS = ['far', 'mid', 'foot']
POSES = {'far': {'dist': 22, 'pitch': 40}, 'mid': {'dist': 10, 'pitch': 18}, 'foot': {'dist': 3.2, 'pitch': 3}}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--scene', required=True, help='named scene: ' + ', '.join(sorted(SCENES)))
    ap.add_argument('--yaw', type=float, default=0, help='degrees: 0 looks north, 90 east')
    ap.add_argument('--poses', default='', help='JSON overrides per distance, e.g. {"mid":{"dist":8,"pitch":15}}')
    ap.add_argument('--query', default='', help='extra URL query (wins over the scene), e.g. tod=0.92 or cls=mender')
    ap.add_argument('--branch-port', type=int, required=True)
    ap.add_argument('--base-port', type=int, required=True, help='0: branch only')
    ap.add_argument('--branch-root', default='')
    ap.add_argument('--base-root', default='')
    ap.add_argument('--branch-label', default='')
    ap.add_argument('--base-label', default='')
    ap.add_argument('--tag', default='')
    ap.add_argument('--out', default=os.path.join(ROOT, 'qa', 'out', 'lookdev', 'threedist'))
    ap.add_argument('--clock', type=float, default=12.0)
    ap.add_argument('--timeout', type=int, default=240)
    a = ap.parse_args()
    if a.scene not in SCENES:
        raise SystemExit(f'unknown scene {a.scene}; named scenes: {", ".join(sorted(SCENES))}')
    poses = {k: dict(v, yaw=a.yaw) for k, v in POSES.items()}
    for k, v in (json.loads(a.poses) if a.poses else {}).items():
        poses[k].update(v)
    tag = a.tag or f'{a.scene}_yaw{int(a.yaw)}'
    out = os.path.join(a.out, tag)
    os.makedirs(out, exist_ok=True)
    procs = []
    killer = threading.Timer(a.timeout, lambda: (print('THREEDIST: ok=0 fail=timeout errors=0', flush=True), stop_trees(procs), os._exit(2)))
    killer.daemon = True
    killer.start()
    t0 = time.time()
    query = merge_query(FIX, SCENES[a.scene], a.query, 'cam=horizon')
    cells, recs, ok, fail, nerr, path = {}, [], 0, 0, 0, None
    from playwright.sync_api import sync_playwright
    try:
        sides = tree_sides(a, procs)
        with sync_playwright() as pw:
            b = pw.chromium.launch(headless=True, args=GPU, timeout=30000)
            for side, label, base in sides:
                ctx = b.new_context(**DESK)
                page = ctx.new_page()
                errs = []
                page.on('pageerror', lambda e: errs.append(f'pageerror {e}'[:300]))
                page.on('console', lambda m: errs.append(f'console {m.text}'[:300]) if m.type == 'error' else None)
                rec = {'side': side, 'label': label, 'url': f'{base}index.html?{query}', 'shots': {}}
                ts = time.time()
                try:
                    boot(page, base, query, a.clock, errs)
                    page.evaluate('window.__realms.step(20)')     # lookdev's 20 ticks after ready (same sim state every run)
                    for i, d in enumerate(DISTS, 1):
                        got = page.evaluate(f'(() => {{ const c = window.__realms.view.cam; if (!c) return null; Object.assign(c, {json.dumps(poses[d])}); return {{ yaw: c.yaw, pitch: c.pitch, dist: c.dist }}; }})()')
                        if got is None:
                            cells[(d, side)] = {'fail': f'{side}: no view.cam (this tree has no ?cam=horizon)'}
                            fail += 1
                            continue
                        settle(page, a.clock)
                        for _ in range(3):
                            page.evaluate(f'window.__realms.redraw({a.clock})')
                        p = os.path.join(out, f'{side}_{i}_{d}.png')
                        page.screenshot(path=p)
                        cells[(d, side)] = p
                        rec['shots'][d] = {'png': p, 'pose': got}
                        ok += 1
                    rec['player'] = page.evaluate('(() => { const p = window.__realms.player(); return p ? { zone: p.zone, x: p.x, y: p.y } : null; })()')
                except Exception as ex:  # noqa: BLE001
                    rec['fail'] = str(ex)[:300]
                    for d in DISTS:
                        if (d, side) not in cells:
                            cells[(d, side)] = {'fail': f'{side}: {ex}'[:300]}
                            fail += 1
                rec['seconds'] = round(time.time() - ts, 1)
                rec['errors'] = errs[:8]
                nerr += len(errs)
                recs.append(rec)
                print(f"  {side}: {'FAIL ' + rec['fail'] if rec.get('fail') else 'ok'} ({rec['seconds']} s, {len(errs)} page errors)", flush=True)
                ctx.close()
            b.close()
        heads = {s: git_head(r) for s, r in (('branch', a.branch_root), ('base', a.base_root)) if r}
        rows = [(d, f"{PHASE_LABEL[d]}\n{poses[d]['dist']} m\npitch {poses[d]['pitch']}") for d in DISTS]
        title = f'threedist {a.scene}, yaw {a.yaw}: seed 20261119, paused, clock {a.clock} s, horizon camera'
        path = sheet(os.path.join(out, 'sheet.png'), title, rows, [(s, l) for s, l, _ in sides], cells)
        with open(os.path.join(out, 'threedist.json'), 'w', encoding='utf-8') as f:
            json.dump({'scene': a.scene, 'query': query, 'poses': poses, 'heads': heads, 'runs': recs,
                       'seconds': round(time.time() - t0, 1)}, f, indent=1)
    finally:
        stop_trees(procs)
    killer.cancel()
    print(f'THREEDIST: ok={ok} fail={fail} errors={nerr} seconds={round(time.time() - t0, 1)} sheet={path}', flush=True)
    sys.exit(1 if fail else 0)


if __name__ == '__main__':
    main()
