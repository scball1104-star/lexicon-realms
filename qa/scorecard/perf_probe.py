"""Realms Scorecard perf probe: 6 fixed views, per GPU profile, written as one JSON (qa/scorecard/run.mjs calls this).

    python qa/scorecard/perf_probe.py --out qa/out/scorecard/perf.json [--gpus rtx,intel] [--views title,town] [--secs 5] [--site <dir>]

--site: measure a built site (node tools/build/build_site.mjs --out <dir>), what GitHub Pages serves, instead of the
repo's plain files; the load numbers then count the shipped files. qa/scorecard/run.mjs builds and passes one by default.

What it does:
  1. Starts tools/dev/serve.py on a free 127.0.0.1 port (never 8790: stale servers there have answered with old code).
  2. Writes a one-off nonce file under qa/out/scorecard/ and fetches it through that port. If the body does not match,
     the server is not serving THIS tree and the probe stops (exit 2) instead of measuring someone else's code.
  3. For each GPU profile, launches headless Chromium with that profile's flags and loads each view in a fresh context:
       title    desktop 1920x1080, the title screen with the 3D world behind it
       town     desktop 1920x1080, Willowmere (skiptitle)
       field    desktop 1920x1080, the open valley
       dungeon  desktop 1920x1080, inside the Wethers' Barrow
       combat   desktop 1920x1080, a Warden fighting slimes in the valley (keys pressed while measuring)
       phone    844x390 at dpr 2, touch, the valley
       field_med, combat_med   field and combat with Quality pinned at Medium (?aq=medium, renderer3d.js): the same frame
                every build, so these compare builds; the Auto views above read fps at whatever step Auto settled on, and a
                cheaper frame can then read LOWER (done/intelfps.md, BACKLOG 113). A pinned view that does not report
                setting medium fails instead of measuring Auto.
     Before measuring, each view waits for the game's automatic Quality to stop stepping (settle_quality; --no-settle
     skips it) and records the step it measured at (aqTier, aqStart, aqEnd, aqSettleSec, aqSettled), plus aqSetting
     (auto or the pinned setting), aqLevel (0 = High) and aqSteps (Auto's last steps: from, to, mean and p95 ms).
     Each view records: rAF fps and p95 frame ms over --secs (its own frame logger), the game's own fps() and the
     renderer's uncapped probe, request count and transferred MB (CDP Network events, cold cache), console errors, and the
     WebGL renderer string (so every number says which GPU drew it).
  4. A view that fails is retried once (socket exhaustion, ERR_NO_BUFFER_SPACE, flakes on this shared PC); the retry
     and the first error are recorded in the view's entry.

GPU profiles (Windows, measured 2026-11-28 on Scott's PC):
  rtx     --use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist --force_high_performance_gpu   -> NVIDIA GeForce RTX 2060
  intel   --use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist --force_low_power_gpu          -> Intel UHD Graphics 630
  swift   no flags                                                                              -> SwiftShader (software)
Prints PERF_PROBE_DONE: views=<n> ok=<n> retries=<n> (machine-read sentinel).
"""
import argparse, json, os, re, secrets, socket, subprocess, sys, time, urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUTDIR = os.path.join(ROOT, 'qa', 'out', 'scorecard')
DRV = open(os.path.join(ROOT, 'qa', 'integrate', 'drv.js'), encoding='utf-8').read()
BASE_GPU = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-gpu-rasterization']
PROFILES = {
    'rtx': BASE_GPU + ['--force_high_performance_gpu'],
    'intel': BASE_GPU + ['--force_low_power_gpu'],
    'swift': [],
}
DESK = {'width': 1920, 'height': 1080}
# the valley's local tile (14, 48) on the one world (src/data/maps/layout.js REGION_AT valley = (200, 102))
FIELD = 'zone=world&x=214&y=150'
VIEWS = {
    'title': {'q': 'r=3d&dev=1', 'vp': DESK},
    'town': {'q': 'r=3d&dev=1&skiptitle=1&cls=warden&name=Probe&tod=0.5', 'vp': DESK},
    'field': {'q': f'r=3d&dev=1&{FIELD}&cls=warden&name=Probe&tod=0.5', 'vp': DESK},
    'dungeon': {'q': 'r=3d&dev=1&zone=world&x=28&y=110&cls=warden&name=Probe&tod=0.5', 'vp': DESK, 'dungeon': True},
    'combat': {'q': f'r=3d&dev=1&{FIELD}&cls=warden&name=Probe&tod=0.5', 'vp': DESK, 'combat': True},
    'phone': {'q': f'r=3d&dev=1&{FIELD}&cls=wayfinder&name=Probe&tod=0.5', 'vp': {'width': 844, 'height': 390}, 'phone': True},
    # pinned at Medium (qa/scorecard/score.mjs PINNED holds the same names)
    'field_med': {'q': f'r=3d&dev=1&{FIELD}&cls=warden&name=Probe&tod=0.5&aq=medium', 'vp': DESK, 'aq': 'medium'},
    'combat_med': {'q': f'r=3d&dev=1&{FIELD}&cls=warden&name=Probe&tod=0.5&aq=medium', 'vp': DESK, 'combat': True, 'aq': 'medium'},
}
RENDERER_JS = """() => { const c = document.createElement('canvas'); const g = c.getContext('webgl2') || c.getContext('webgl');
  if (!g) return 'no webgl'; const e = g.getExtension('WEBGL_debug_renderer_info');
  return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER); }"""
FRAMES_START = """() => { window.__sc = { dts: [], last: 0, on: true }; const f = (t) => { const s = window.__sc; if (!s.on) return;
  if (s.last) s.dts.push(t - s.last); s.last = t; requestAnimationFrame(f); }; requestAnimationFrame(f); }"""
FRAMES_STOP = """() => { const s = window.__sc; s.on = false; const d = [...s.dts].sort((a, b) => a - b); if (!d.length) return null;
  const avg = d.reduce((a, b) => a + b, 0) / d.length;
  return { fps: Math.round(10000 / avg) / 10, p95ms: Math.round(d[Math.floor(d.length * 0.95)] * 10) / 10,
           maxms: Math.round(d[d.length - 1] * 10) / 10, frames: d.length }; }"""


def log(*a):
    print(*a, flush=True)


def free_port():
    s = socket.socket()
    s.bind(('127.0.0.1', 0))
    p = s.getsockname()[1]
    s.close()
    return p


SITE = ROOT      # what the server serves: the repo (the dev site) or --site, the built site (tools/build/build_site.mjs)


def start_server():
    port = free_port()
    proc = subprocess.Popen([sys.executable, os.path.join(ROOT, 'tools', 'dev', 'serve.py'), '--port', str(port), '--root', SITE],
                            cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    os.makedirs(OUTDIR, exist_ok=True)
    nonce = secrets.token_hex(12)
    name = f'.nonce_{nonce}.txt'
    ndir, nurl = (OUTDIR, 'qa/out/scorecard/') if SITE == ROOT else (SITE, '')
    path = os.path.join(ndir, name)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(nonce)
    url = f'http://127.0.0.1:{port}/{nurl}{name}'
    body, t0 = None, time.time()
    while time.time() - t0 < 20:
        try:
            body = urllib.request.urlopen(url, timeout=3).read().decode('utf-8')
            break
        except Exception:
            time.sleep(0.3)
    try:
        os.remove(path)
    except OSError:
        pass
    if body != nonce:
        proc.kill()
        raise SystemExit(f'server on port {port} did not serve this tree (nonce {"missing" if body is None else "mismatch"}); not measuring')
    log(f'server: tools/dev/serve.py on {port}, nonce check passed ({SITE})')
    return proc, port, {'port': port, 'nonceCheck': 'pass', 'root': SITE, 'site': 'dev' if SITE == ROOT else os.path.relpath(SITE, ROOT).replace(os.sep, '/')}


# checked 2026-11-28 with curl against the live site: .js, .bin and .glb come back gzip; .png does not
TEXT_EXT = {'.js', '.mjs', '.json', '.html', '.css', '.svg', '.txt', '.webmanifest', '.gltf', '.obj', '.xml', '.bin', '.glb'}
_gz_cache = {}


def gzip_estimate(urls):
    """MB the same files would cost from GitHub Pages, which gzips code, data and model files (js, json, gltf, bin, glb) and
    sends images and audio (png, jpg, mp3, wav) as they are. An ESTIMATE from the local files (level 6 gzip), not a measurement of the live site."""
    import gzip
    from urllib.parse import urlparse, unquote
    total = 0
    for u in set(urls):
        pu = urlparse(u)
        if pu.scheme not in ('http', 'https') or pu.hostname != '127.0.0.1':
            continue
        f = os.path.join(SITE, unquote(pu.path).lstrip('/').replace('/', os.sep))
        if not os.path.isfile(f):
            continue
        if f not in _gz_cache:
            data = open(f, 'rb').read()
            _gz_cache[f] = len(gzip.compress(data, 6)) if os.path.splitext(f)[1].lower() in TEXT_EXT else len(data)
        total += _gz_cache[f]
    return round(total / 1e6, 2)


def settle(page, timeout=90):
    t0 = time.time()
    while time.time() - t0 < timeout:
        pr = page.evaluate('window.__realms.renderer.progress')
        if pr.get('failed'):
            raise RuntimeError(f'3D load failed: {pr}')
        if page.evaluate('window.__realms.renderer.ready'):
            break
        time.sleep(0.25)
    else:
        raise RuntimeError(f'3D world not ready after {timeout}s')
    t1 = time.time()
    while time.time() - t1 < 60 and page.evaluate('(window.__realms.renderer.dev && window.__realms.renderer.dev.building) || 0'):
        time.sleep(0.3)
    time.sleep(1.5)       # bodies finish assembling, shaders warm
    return round(time.time() - t0, 1)


def enter_dungeon(page, timeout=40):
    """From the Barrow door on the Downs (as qa/integrate/r3d.py session I): level 12, clear the shades, walk in with W
    (accepting the dungeon card if it shows), then wait out the loading card."""
    page.evaluate(DRV)
    page.evaluate('window.__realms.dev.level(12)')
    page.evaluate("""() => { const R = window.__realms, W = R.world, e = W.get(R.playerId), C = W.internals;
      for (const m of W.state.ents) if (m.kind === 'mob' && !m.dead && m.zone === e.zone && Math.hypot(m.x - e.x, m.y - e.y) < 30 * 256) C.combat.kill(m, e); }""")
    t0 = time.time()
    while time.time() - t0 < timeout and not str(page.evaluate('(window.__realms.player() || {}).zone')).startswith('barrow'):
        xy = page.evaluate('(() => { try { return __drv.region({ label: "Go in together" }); } catch (e) { return null; } })()')
        if xy:
            page.keyboard.up('KeyW')
            page.mouse.click(xy[0], xy[1])
            time.sleep(0.5)
            continue
        page.keyboard.down('KeyW')
        time.sleep(0.1)
    page.keyboard.up('KeyW')
    zone = page.evaluate('(window.__realms.player() || {}).zone')
    if not str(zone).startswith('barrow'):
        raise RuntimeError(f'dungeon view: did not get into the Barrow (zone {zone})')
    t1 = time.time()
    while time.time() - t1 < 30 and page.evaluate('!!(window.__realms.renderer.loadingCard && window.__realms.renderer.loadingCard.active)'):
        time.sleep(0.1)
    settle(page)
    page.keyboard.press('KeyW')
    return zone


def combat_setup(page):
    """A slime next to the hero, targeted, auto-attack on; the hero kept alive. Returns the mob id or None."""
    page.evaluate(DRV)
    mobs = page.evaluate('__drv.mobs("ink_slime", 5)') or []
    if not mobs:
        return None
    m = mobs[0]
    page.evaluate("""(id) => { const R = window.__realms, W = R.world, e = W.get(R.playerId), m = W.get(id);
      if (e && m) { e.x = m.x + 200; e.y = m.y; } }""", m['id'])
    time.sleep(0.6)
    return m['id']


def combat_tick(page, mob):
    page.evaluate('() => window.__realms.dev && window.__realms.dev.hp(99999)')
    me = page.evaluate('__drv.me()')
    if mob is not None and me and (me.get('target') != mob or not me.get('autoOn')):
        a = page.evaluate(f'(() => {{ const R = window.__realms; const a = R.renderer.anchorOf ? R.renderer.anchorOf({mob}) : null; if (!a) return null; const p = R.renderer.entDev ? R.renderer.entDev({mob}) : null; const d = window.devicePixelRatio || 1; return p ? [p[0] / d, p[1] / d] : null; }})()')
        if a:
            page.mouse.click(a[0], a[1], button='right')
    page.keyboard.press('Digit1')


AQ_JS = '(() => { const d = window.__realms.renderer.dev; const a = d && d.autoQ; return a ? { level: a.level, tier: a.tier, setting: a.setting, steps: (a.steps || []).length, log: a.steps || [] } : null; })()'
SETTLE_QUIET, SETTLE_MAX = 8.0, 40.0
SETTLE = True        # --no-settle: measure at once, as before 2026-11-30


def settle_quality(page):
    """Wait for the game's automatic Quality (src/render3d/autoquality.js) to stop stepping before measuring: after a load
    or a zone change it steps down one level per 3 s window that misses 40 fps, so a 5 s window opened at once lands
    somewhere on that descent and reads whichever step it caught (dgnperf lane, 2026-11-30: the Intel dungeon read ~40 or
    ~30 fps between runs of the SAME build; both builds settle at the same step and fps). Done when the level and its step
    count hold for SETTLE_QUIET s, or after SETTLE_MAX s. Returns { aqStart, aqTier, aqSettleSec, aqSettled } (nulls on a
    build without automatic Quality)."""
    t0 = time.time()
    first = last = page.evaluate(AQ_JS)
    if not first:
        return {'aqStart': None, 'aqTier': None, 'aqSettleSec': 0, 'aqSettled': None}
    quiet_from = t0
    while time.time() - t0 < SETTLE_MAX and time.time() - quiet_from < SETTLE_QUIET:
        time.sleep(0.5)
        cur = page.evaluate(AQ_JS)
        if (cur['level'], cur['steps']) != (last['level'], last['steps']):
            quiet_from = time.time()
        last = cur
    return {'aqStart': first['tier'], 'aqTier': last['tier'], 'aqSettleSec': round(time.time() - t0, 1), 'aqSettled': time.time() - quiet_from >= SETTLE_QUIET}


def measure_view(browser, name, spec, base, secs):
    ctx_args = {'viewport': spec['vp']}
    if spec.get('phone'):
        ctx_args.update(device_scale_factor=2, is_mobile=True, has_touch=True)
    ctx = browser.new_context(**ctx_args)
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)[:300]))
    page.on('console', lambda m: errors.append(m.text[:300]) if m.type == 'error' else None)
    net = {'requests': 0, 'bytes': 0, 'failed': 0, 'urls': []}
    cdp = ctx.new_cdp_session(page)
    cdp.send('Network.enable')
    cdp.send('Network.setCacheDisabled', {'cacheDisabled': True})
    def on_req(e):
        net['requests'] += 1
        net['urls'].append(e.get('request', {}).get('url', ''))
    cdp.on('Network.requestWillBeSent', on_req)
    cdp.on('Network.loadingFinished', lambda e: net.__setitem__('bytes', net['bytes'] + (e.get('encodedDataLength') or 0)))
    cdp.on('Network.loadingFailed', lambda e: net.__setitem__('failed', net['failed'] + 1))
    try:
        t0 = time.time()
        page.goto(f'{base}?{spec["q"]}', timeout=45000)
        page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=60000)
        err = page.evaluate('window.__realms.error || null')
        if err:
            raise RuntimeError(f'boot error: {err}')
        is3d = page.evaluate('!!(window.__realms.renderer && window.__realms.renderer.is3d)')
        if not is3d:
            raise RuntimeError('the 3D renderer is not in use (fell back to 2D)')
        ready_s = settle(page)
        load_s = round(time.time() - t0, 1)
        net_at_ready = dict(net)
        gz = gzip_estimate(net['urls'][:])
        zone = enter_dungeon(page) if spec.get('dungeon') else None
        mob = combat_setup(page) if spec.get('combat') else None
        if spec.get('combat') and mob is None:
            raise RuntimeError('combat view: no ink_slime near the field spawn')
        aq = settle_quality(page) if SETTLE else {'aqStart': None, 'aqTier': None, 'aqSettleSec': 0, 'aqSettled': None}
        page.evaluate(FRAMES_START)
        t1 = time.time()
        while time.time() - t1 < secs:
            if spec.get('combat'):
                combat_tick(page, mob)
                time.sleep(0.25)
            else:
                time.sleep(0.25)
        fr = page.evaluate(FRAMES_STOP)
        aq_end = page.evaluate(AQ_JS)
        aq['aqEnd'] = aq_end['tier'] if aq_end else None
        aq['aqSetting'] = aq_end['setting'] if aq_end else None
        aq['aqLevel'] = aq_end['level'] if aq_end else None
        aq['aqSteps'] = [{k: s.get(k) for k in ('from', 'to', 'mean', 'p95')} for s in aq_end['log']] if aq_end else None
        if spec.get('aq') and (aq['aqSetting'] != spec['aq']):
            raise RuntimeError(f'pinned view: Quality setting is {aq["aqSetting"]!r}, not {spec["aq"]!r} (?aq= not honoured)')
        game_fps = page.evaluate('window.__realms.fps()')
        unc = page.evaluate('(() => { const m = window.__realms.renderer.measure(20); return { uncappedFps: m.uncappedFps, uncappedMs: m.uncappedMs, calls: m.calls, triangles: m.triangles, size: m.size, low: !!(m.quality && m.quality.low) }; })()')
        gpu = page.evaluate(RENDERER_JS)
        game_gpu = page.evaluate('(() => { const g = window.__realms.renderer.gpu; return g == null ? null : (typeof g === "string" ? g : JSON.stringify(g)); })()')
        combat = None
        zone = page.evaluate('(window.__realms.player() || {}).zone')
        if spec.get('combat'):
            combat = page.evaluate('(() => { const p = window.__realms.player(); return p ? { inCombat: !!p.inCombat, target: p.target, autoOn: !!p.autoOn } : null; })()')
        shot = os.path.join(OUTDIR, 'shots', f'{name}.png')
        os.makedirs(os.path.dirname(shot), exist_ok=True)
        try:
            page.screenshot(path=shot, timeout=15000)       # best effort: a software GPU can be too slow to capture
        except Exception:
            shot = None
        return {'ok': True, 'fps': fr['fps'] if fr else None, 'p95ms': fr['p95ms'] if fr else None, 'maxms': fr['maxms'] if fr else None,
                'frames': fr['frames'] if fr else 0, 'gameFps': game_fps, 'uncapped': unc, 'renderer': gpu, 'gameGpu': game_gpu,
                'readySec': ready_s, 'loadSec': load_s, 'requests': net_at_ready['requests'], 'transferMB': round(net_at_ready['bytes'] / 1e6, 2),
                'gzipEstMB': gz, 'requestsTotal': net['requests'], 'transferMBTotal': round(net['bytes'] / 1e6, 2), 'failedRequests': net['failed'],
                'consoleErrors': len(errors), 'errors': errors[:10], 'combat': combat, 'zone': zone, **aq, 'viewport': spec['vp'], 'shot': os.path.relpath(shot, ROOT).replace(os.sep, '/') if shot else None}
    finally:
        try:
            ctx.close()
        except Exception:
            pass


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    ap.add_argument('--gpus', default='rtx,intel')
    ap.add_argument('--views', default=','.join(VIEWS))
    ap.add_argument('--secs', type=float, default=5.0)
    ap.add_argument('--site', default=None, help='serve this folder (the built site) instead of the repo')
    ap.add_argument('--no-settle', action='store_true', help='measure at once, without waiting for the automatic Quality to settle')
    a = ap.parse_args()
    global SITE, SETTLE
    SETTLE = not a.no_settle
    if a.site:
        SITE = os.path.abspath(a.site)
        if not os.path.isfile(os.path.join(SITE, 'index.html')):
            raise SystemExit(f'--site {SITE}: no index.html (build it: node tools/build/build_site.mjs --out <dir>)')
    from playwright.sync_api import sync_playwright
    proc, port, server = start_server()
    base = f'http://127.0.0.1:{port}/index.html'
    result = {'server': server, 'secs': a.secs, 'profiles': {}}
    n = ok = retries = 0
    try:
        with sync_playwright() as pw:
            for prof in [g for g in a.gpus.split(',') if g]:
                flags = PROFILES[prof]
                b = pw.chromium.launch(args=flags, timeout=60000)
                p = b.new_page()
                p.goto('about:blank')
                renderer = p.evaluate(RENDERER_JS)
                p.close()
                log(f'profile {prof}: {renderer}')
                entry = {'flags': flags, 'renderer': renderer, 'views': {}}
                for v in [x for x in a.views.split(',') if x]:
                    n += 1
                    first_err = None
                    for attempt in (1, 2):
                        try:
                            r = measure_view(b, f'{prof}_{v}', VIEWS[v], base, a.secs)
                            r['attempts'] = attempt
                            if first_err:
                                r['retryReason'] = first_err
                            ok += 1
                            break
                        except Exception as e:
                            msg = str(e).split('\n')[0][:300]
                            if attempt == 1:
                                first_err = msg
                                retries += 1
                                log(f'  {prof}/{v}: attempt 1 failed ({msg}); retrying once')
                                time.sleep(3)
                                if not b.is_connected():
                                    b = pw.chromium.launch(args=flags, timeout=60000)
                            else:
                                r = {'ok': False, 'attempts': 2, 'error': msg, 'retryReason': first_err}
                    entry['views'][v] = r
                    log(f'  {prof}/{v}: ' + (f'{r["fps"]} fps p95 {r["p95ms"]} ms at {r.get("aqTier")}, {r["requests"]} req {r["transferMB"]} MB, errors {r["consoleErrors"]}, {r["renderer"]}' if r.get('ok') else f'FAILED {r["error"]}'))
                b.close()
                result['profiles'][prof] = entry
    finally:
        proc.kill()
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    with open(a.out, 'w', encoding='utf-8') as f:
        json.dump(result, f, indent=1)
    log(f'PERF_PROBE_DONE: views={n} ok={ok} retries={retries}')
    sys.exit(0 if ok == n else 1)


if __name__ == '__main__':
    main()
