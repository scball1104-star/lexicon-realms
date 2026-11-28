"""3D frame-rate bench (speed lane, 2026-11-28): the same scenes, the same GPU flags, any tree.

    python qa/perf/bench.py                         this tree, every scene, desktop 1600x900 and phone 844x390
    python qa/perf/bench.py --root D:/tmp/head      another tree (e.g. an untouched `git archive HEAD` copy)
    python qa/perf/bench.py --only title town       only the scenes named (title, town, field, dungeon)
    python qa/perf/bench.py --q high                force a Quality setting (auto, high, medium, low) on trees that have it
    python qa/perf/bench.py --vs D:/tmp/head --repeat 2   A/B: each case runs on the --vs tree (tag 'head') and this one
                                                    (tag --tag) back to back, repeated; a median summary at the end.
                                                    The PC is shared, so only interleaved runs compare fairly.

Starts its own static server on a free 127.0.0.1 port for --root (stops it at the end). Headless Chromium with
--use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist (on this PC that is the Intel UHD 630). Scenes, through the
window.__realms dev hooks as qa/integrate/*.py do:
  title     the welcome screen's 3D square (Willowmere at dusk, the horizon camera), no hero
  town      Lantern Square, Willowmere (world 166, 147), noon, a Warden
  field     the valley's open grass (world 214, 150), noon
  dungeon   inside the Wethers' Barrow: booted at its door on the Downs (world 28, 109), walked in with a real W key
Each scene: wait until the 3D world is ready and nothing builds in the background, then let the automatic quality settle
(--settle s; it steps at most once every few seconds), then collect rAF frame deltas for --secs s.
Prints one JSON line per case (fps, p95 ms, max ms, draw calls, triangles, quality tier, render scale, WebGL renderer)
and BENCH_DONE: cases=<n> errors=<n> (machine-read sentinel). Every wait is bounded; the run is killed after --timeout s.
"""
import argparse, functools, http.server, json, os, socketserver, sys, threading, time

HERE = os.path.dirname(os.path.abspath(__file__))
GPU = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']
SCENES = {
    'title': 'r=3d&dev=1',
    'town': 'r=3d&dev=1&zone=world&x=166&y=147&cls=warden&name=Ash&tod=0.5',
    'field': 'r=3d&dev=1&zone=world&x=214&y=150&cls=warden&name=Ash&tod=0.5',
    'dungeon': 'r=3d&dev=1&zone=world&x=28&y=109&cls=warden&name=Ash&tod=0.5',   # outside the Barrow's door: walked in with W
}
SIZES = {
    'desktop': dict(viewport={'width': 1600, 'height': 900}, device_scale_factor=1),
    'phone': dict(viewport={'width': 844, 'height': 390}, device_scale_factor=2, is_mobile=True, has_touch=True),
}
COLLECT = """async (secs) => {
  const d = []; let last = performance.now(); const end = last + secs * 1000;
  await new Promise((res) => { const f = (now) => { d.push(now - last); last = now; if (now < end) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
  d.shift(); const s = [...d].sort((a, b) => a - b); const avg = d.reduce((a, b) => a + b, 0) / d.length;
  return { frames: d.length, fps: +(1000 / avg).toFixed(1), p95_ms: +s[Math.floor(s.length * 0.95)].toFixed(1), max_ms: +s[s.length - 1].toFixed(1) };
}"""
INFO = """() => { const r = window.__realms.renderer, d = r.dev || {}; const i = d.info || {}; const a = d.autoQ || null; const pl = window.__realms.player && window.__realms.player();
  const g = document.getElementById('game3d');
  return { calls: i.calls, triangles: i.triangles, gpu: i.gpu, tier: a ? a.tier : (d.quality && d.quality.low ? 'low(fixed)' : 'high(fixed)'),
           setting: a ? a.setting : null, scale: a ? a.scale : null, steps: a ? a.steps : null, gl_px: g ? [g.width, g.height] : null, zone: pl ? pl.zone : null }; }"""


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json'}

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, *a):
        pass


def wait(page, js, timeout):
    t0 = time.time()
    while time.time() - t0 < timeout:
        try:
            if page.evaluate(js):
                return True
        except Exception:
            pass
        time.sleep(0.25)
    return False


def run_case(b, base, scene, size, a, errors, tag):
    ctx = b.new_context(**SIZES[size])
    if a.q:
        js = "try { const k = 'lexicon_realms.options'; const o = JSON.parse(localStorage.getItem(k) || '{\"v\":1}'); o.quality3d = '%s'; localStorage.setItem(k, JSON.stringify(o)); } catch (e) {}" % a.q
        ctx.add_init_script(js)
    page = ctx.new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)[:200]))
    out = {'scene': scene, 'size': size, 'tag': tag}
    try:
        page.goto(f'{base}/index.html?{SCENES[scene]}', timeout=30000)
        if not wait(page, 'window.__realms && (window.__realms.ready || window.__realms.error)', 60):
            raise RuntimeError('game not ready in 60 s')
        if not wait(page, 'window.__realms.renderer.is3d && window.__realms.renderer.ready', 120):
            raise RuntimeError(f'3D not ready in 120 s: {page.evaluate("window.__realms.renderer.progress")}')
        wait(page, '!(window.__realms.renderer.dev.building || 0)', 60)
        if scene == 'dungeon':
            page.keyboard.down('KeyW')
            ok = wait(page, "String((window.__realms.player() || {}).zone).startsWith('barrow')", 10)
            page.keyboard.up('KeyW')
            if not ok:
                raise RuntimeError('did not walk into the Barrow')
            if not wait(page, 'window.__realms.renderer.zoneLoad.ready', 90):
                raise RuntimeError('the Barrow was not drawn in 90 s')
            page.keyboard.press('KeyW')   # one more step in, off the door
        time.sleep(a.settle)
        wait(page, '!(window.__realms.renderer.dev.building || 0)', 30)
        out.update(page.evaluate(COLLECT, a.secs))
        out.update(page.evaluate(INFO))
        if a.shots:
            os.makedirs(a.shots, exist_ok=True)
            page.screenshot(path=os.path.join(a.shots, f'{tag}_{scene}_{size}.png'))
    except Exception as e:
        out['error'] = str(e)[:300]
    out['page_errors'] = errs[:3]
    if 'error' in out or errs:
        errors.append(out)
    print(json.dumps(out), flush=True)
    ctx.close()
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', default=os.path.abspath(os.path.join(HERE, '..', '..')))
    ap.add_argument('--tag', default='tree')
    ap.add_argument('--only', nargs='*', default=None)
    ap.add_argument('--sizes', nargs='*', default=['desktop', 'phone'])
    ap.add_argument('--q', default=None, help='force options.quality3d (auto/high/medium/low)')
    ap.add_argument('--settle', type=float, default=14.0)
    ap.add_argument('--secs', type=float, default=6.0)
    ap.add_argument('--shots', default=None, help='a folder for one screenshot per case')
    ap.add_argument('--vs', default=None, help='a second tree (tag head) run interleaved with --root, case by case')
    ap.add_argument('--repeat', type=int, default=1)
    ap.add_argument('--timeout', type=int, default=1500)
    a = ap.parse_args()
    threading.Timer(a.timeout, lambda: (print('BENCH_DONE: cases=0 errors=timeout', flush=True), os._exit(3))).start()
    trees = ([('head', a.vs)] if a.vs else []) + [(a.tag, a.root)]
    bases, srvs = {}, []
    for tag, root in trees:
        srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Handler, directory=root))
        srv.daemon_threads = True
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        bases[tag] = f'http://127.0.0.1:{srv.server_address[1]}'
        srvs.append(srv)
    from playwright.sync_api import sync_playwright
    errors, n, res = [], 0, []
    with sync_playwright() as pw:
        b = pw.chromium.launch(headless=True, args=GPU)
        for size in a.sizes:
            for scene in (a.only or list(SCENES)):
                for _ in range(a.repeat):
                    for tag, _root in trees:
                        res.append(run_case(b, bases[tag], scene, size, a, errors, tag))
                        n += 1
        b.close()
    for srv in srvs:
        srv.shutdown()
    if len(trees) > 1 or a.repeat > 1:
        med = lambda v: sorted(v)[len(v) // 2] if v else None
        print('summary (median of repeats): size scene | ' + ' | '.join(f'{t} fps p95 calls tier' for t, _ in trees), flush=True)
        for size in a.sizes:
            for scene in (a.only or list(SCENES)):
                cells = []
                for tag, _root in trees:
                    rs = [r for r in res if r['tag'] == tag and r['scene'] == scene and r['size'] == size and 'fps' in r]
                    cells.append(f"{med([r['fps'] for r in rs])} {med([r['p95_ms'] for r in rs])} {med([r.get('calls') or 0 for r in rs])} {rs[-1].get('tier') if rs else None}")
                print(f'  {size} {scene} | ' + ' | '.join(cells), flush=True)
    print(f'BENCH_DONE: cases={n} errors={len(errors)}', flush=True)
    os._exit(0)


if __name__ == '__main__':
    main()
