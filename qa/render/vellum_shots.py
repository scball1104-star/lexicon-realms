"""The Vellum Grey (cap 50, stage 4, 2026-12-01; D:/LQOnline/stage4/BRIEF_cap50_far_margin.md section 4): the built stills,
the ridden boot checks and the ridden draw calls. Playwright, GPU on, against a server you start on your own port:

    python tools/dev/serve.py --port 8973
    python qa/render/vellum_shots.py --base http://127.0.0.1:8973 --out <dir> [--only boot,calls,stills,phone] [--rtx]

(--rtx: Chromium on the high performance GPU, as qa/scorecard/perf_probe.py does; the default is the Intel iGPU.)

The Far Margin (Unmarked) is lane s4zone's and not in this tree, so the Vellum Grey is ridden in Willowmere in clear
daylight (tod 0.42, the brief's still light), by Wynn's yard. The hero is a Warden lifted to level 50 by the driver (a
test-level override: setLevel clamps at the live cap), is given the Vellum Grey through the real reward hook
(world.internals.mounts.grant, source renown_standing) and presses the real Z key (the 1.5 s summon).
  boot    desktop 1600x900 and phone 844x390 (dpr 2, touch, Low quality), ridden: 0 console errors
  calls   draw calls per frame and uncapped fps in one fixed view (?aq=high pinned): on foot, on the Millrace Courser,
          on the Vellum Grey, on the Lampfall Elk, on foot again
  stills  vellum_profile.png, vellum_threequarter.png, vellum_closeup.png (plume, capital, inkwell), vellum_front.png,
          vellum_rear.png, vellum_gallop*.png (moving: the caparison over the legs), desktop High (?aq=high)
  phone   vellum_phone.png  844x390, dpr 2, Low quality, touch HUD
Foes are made passive and cleared, the hero kept topped up, the log emptied per shot.
Prints VELLUM_SHOTS: ok=<bool> errors=<n> calls=<foot>/<courser>/<vellum>/<elk>.
"""
import json, os, statistics, sys, time
from playwright.sync_api import sync_playwright

GPU = ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-gpu-rasterization']
TP = """([tx, ty]) => { const R = window.__realms; const e = R.world.get(R.playerId); e.x = tx * 256 + 128; e.y = (ty + 1) * 256 - 16; e.mx = 0; e.my = 0; e.target = null; return e.zone; }"""
CAM = '''([yaw, pitch, dist]) => { window.__realms.view.cam = yaw == null ? null : { mode: 'horizon', yaw, pitch, dist, minPitch: 3 }; }'''
CLEAR = '''() => { const R = window.__realms, w = R.world, p = w.get(R.playerId); let n = 0;
  for (const m of w.state.ents) if (m.kind === 'mob' && m.zone === p.zone && !m.dead) { w.internals.combat.kill(m, p); n++; } return n; }'''
CALM = '''() => { const R = window.__realms, ms = R.world.content.mobs; for (const k in ms) { ms[k].aggroRadius = 0; ms[k].behavior = 'passive'; } }'''
# the test-level override: the live cap is 45 (setLevel clamps), the Vellum Grey is the cap 50 mount
LV50 = '''() => { const R = window.__realms, e = R.world.get(R.playerId); e.level = 50; return e.level; }'''
# townsfolk step out of the still (a driver move, like the hero's)
SHOO = '''([x0, y0, x1, y1]) => { const w = window.__realms.world; for (const n of w.state.ents) if (n.kind === 'npc' && n.template !== 'wynn' && n.zone === 'world' && n.x > x0 * 256 && n.x < x1 * 256 && n.y > y0 * 256 && n.y < y1 * 256) { n.x = (x1 + 6) * 256; n.y = (y1 + 6) * 256; n.mx = 0; n.my = 0; if (n.home) { n.home.x = n.x; n.home.y = n.y; } } }'''
errors, notes, metrics = [], [], {}
OUT = 'qa/out/vellum'
BASE = 'http://127.0.0.1:8973/index.html'
SPOT = [160, 120]          # the road north of Willowmere: open ground, nothing between the camera and the horse
TOD = 0.42


def log(*a):
    print(*a, flush=True)


def wait_ready(page, timeout=120):
    t0 = time.time()
    while time.time() - t0 < timeout:
        pr = page.evaluate('window.__realms.renderer.progress')
        if pr.get('failed'):
            raise RuntimeError(f'3D load failed: {pr}')
        if page.evaluate('window.__realms.renderer.ready') and not page.evaluate('window.__realms.renderer.dev.building || 0'):
            time.sleep(1.0)
            return round(time.time() - t0, 1)
        time.sleep(0.25)
    raise RuntimeError('3D not ready')


def topup(page):
    page.evaluate('() => { const d = window.__realms.dev; if (d) d.hp(99999); }')


def shot(page, name, note):
    page.evaluate('window.__realms.ui.clearLog()')
    time.sleep(0.15)
    path = os.path.join(OUT, name)
    page.screenshot(path=path)
    notes.append(f'{path}: {note}')
    log('  shot', path)


def boot(b, phone=False, tag='', extra=''):
    if phone:
        ctx = b.new_context(viewport={'width': 844, 'height': 390}, device_scale_factor=2, is_mobile=True, has_touch=True)
        q = '&q3d=low'
    else:
        ctx = b.new_context(viewport={'width': 1600, 'height': 900})
        q = ''
    page = ctx.new_page()
    mine = []
    page.on('pageerror', lambda e: mine.append('pageerror: ' + str(e)))
    page.on('console', lambda m: mine.append(m.text) if m.type == 'error' else None)
    page.goto(f'{BASE}?r=3d&dev=1&zone=world&x={SPOT[0]}&y={SPOT[1]}&cls=warden&name=Ash&tod={TOD}&weather=clear{q}{extra}', timeout=30000)
    page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=60000)
    err = page.evaluate('window.__realms.error || null')
    if err:
        raise RuntimeError(err)
    secs = wait_ready(page)
    page.evaluate('window.__realms.dev.level(45)')
    assert page.evaluate(LV50) == 50, 'level 50 override'
    page.evaluate(f'window.__realms.view.tod = {TOD}')
    page.evaluate(CALM)
    page.evaluate(CLEAR)
    topup(page)
    page._mine = mine
    page._tag = tag
    page._secs = secs
    return page


def done(page):
    if page._tag:
        metrics['boot_' + page._tag] = {'ready_s': page._secs, 'console_errors': list(page._mine)}
    errors.extend(page._mine)
    page.context.close()


def ride(page, kind='vellum_grey'):
    if kind == 'vellum_grey':   # the real reward hook (Renown Standing 3's call)
        why = page.evaluate("() => { const R = window.__realms; const e = R.world.get(R.playerId); const w = R.world.internals.mounts.grant(e, 'vellum_grey', 'renown_standing'); e.mountPick = 'vellum_grey'; return w; }")
        assert why in (None, 'known'), f'grant: {why}'
    else:
        page.evaluate(f"() => {{ const R = window.__realms; const e = R.world.get(R.playerId); R.world.internals.prog.learn(e, 'mount_{kind}'); e.mountPick = '{kind}'; }}")
    # a wandering rare can reach the hero between shots: clear the zone again and wait out of combat before the summon
    page.evaluate(CLEAR); topup(page)
    t0 = time.time()
    while page.evaluate('!!(window.__realms.player() || {}).inCombat') and time.time() - t0 < 12:
        time.sleep(0.25)
    time.sleep(0.3)
    page.keyboard.down('KeyZ'); time.sleep(0.1); page.keyboard.up('KeyZ')
    t0 = time.time()
    while time.time() - t0 < 10:
        if page.evaluate('(window.__realms.player() || {}).mount') == kind and (page.evaluate('window.__realms.renderer.dev.actor(window.__realms.playerId)') or {}).get('mount'):
            break
        time.sleep(0.1)
    m = page.evaluate('(window.__realms.player() || {}).mount')
    assert m == kind, f'riding the {kind}: {m} {page.evaluate("window.__realms.ui.log.slice(-3)")}'
    time.sleep(1.5)


def unride(page):
    if page.evaluate('(window.__realms.player() || {}).mount'):
        page.keyboard.down('KeyZ'); time.sleep(0.1); page.keyboard.up('KeyZ')
        time.sleep(1.2)


def face(page, key, secs=0.25, want='left'):
    """Turn the rider: a short press of a move key, then stand facing `want` (the idle still)."""
    page.keyboard.down(key); time.sleep(secs); page.keyboard.up(key)
    time.sleep(0.6)
    # stand facing `want` whatever the press did (a teleport or a wall can leave another yaw): the 3D view turns a still
    # actor to its snapshot dir when the dir changes
    page.evaluate("() => { const R = window.__realms, e = R.world.get(R.playerId); e.dir = 'up'; }")
    time.sleep(0.3)
    page.evaluate(f"() => {{ const R = window.__realms, e = R.world.get(R.playerId); e.dir = '{want}'; }}")
    time.sleep(1.4)


def calls(page, n=5):
    """Draw calls per frame (renderer dev.info, the frame's count across the post passes: median of 24 frames 80 ms
    apart) and uncapped fps (renderer.measure: 30 frames back to back, median of n runs)."""
    cs = []
    for _ in range(24):
        cs.append(page.evaluate('(window.__realms.renderer.dev.info || {}).calls'))
        time.sleep(0.08)
    rows = []
    for _ in range(n):
        rows.append(page.evaluate('window.__realms.renderer.measure(30)'))
        time.sleep(0.25)
    return {'calls': statistics.median(cs), 'calls_min': min(cs), 'calls_max': max(cs),
            'fps': statistics.median(r['uncappedFps'] for r in rows), 'size': rows[0]['size']}


def run(pw, only):
    b = pw.chromium.launch(args=GPU + (['--force_high_performance_gpu'] if '--rtx' in sys.argv else []))
    try:
        if 'boot' in only:
            for phone, tag in ((False, 'desktop'), (True, 'phone')):
                page = boot(b, phone=phone, tag=tag)
                ride(page)
                face(page, 'KeyA', 0.8)
                lit = page.evaluate('''() => { const a = window.__realms.renderer.dev.actor(window.__realms.playerId) || {}; return { mount: a.mount || null }; }''')
                metrics['ride_' + tag] = lit
                done(page)
            log('  boot', json.dumps({k: v for k, v in metrics.items() if k.startswith('boot') or k.startswith('ride')}))
        if 'calls' in only:
            page = boot(b, tag='', extra='&aq=high')
            page.evaluate(CAM, [0, 14, 9])
            page.evaluate(SHOO, [SPOT[0] - 12, SPOT[1] - 10, SPOT[0] + 12, SPOT[1] + 10])
            time.sleep(2.0)
            metrics['gpu'] = page.evaluate('window.__realms.renderer.gpu')
            res = {'foot': calls(page)}
            for kind in KINDS:
                ride(page, kind)
                page.evaluate(TP, SPOT)
                time.sleep(1.5)
                res[kind] = calls(page)
                unride(page)
                page.evaluate(TP, SPOT)
                time.sleep(1.0)
            res['foot_after'] = calls(page)
            metrics['calls'] = res
            log('  calls', json.dumps(res))
            done(page)
        if 'stills' in only:
            page = boot(b, extra='&aq=high')
            page.evaluate(SHOO, [SPOT[0] - 12, SPOT[1] - 10, SPOT[0] + 12, SPOT[1] + 10])
            ride(page)
            for name, cam, note in STILLS:
                page.evaluate(TP, SPOT)
                face(page, 'KeyA')
                page.evaluate(CAM, cam)
                time.sleep(2.0)
                page.evaluate(CLEAR); topup(page)
                shot(page, name, note)
            # moving: a gallop west along the lane, the camera beside (the caparison over the swinging legs)
            page.evaluate(TP, [SPOT[0] + 6, SPOT[1]])
            page.evaluate(CAM, G_CAM)
            page.keyboard.down('KeyA'); time.sleep(1.3)
            shot(page, 'vellum_gallop.png', 'the Vellum Grey at the gallop, side on (the caparison over the legs)')
            time.sleep(0.23)
            shot(page, 'vellum_gallop2.png', 'the gallop, a quarter stride on')
            page.keyboard.up('KeyA')
            done(page)
        if 'phone' in only:
            page = boot(b, phone=True)
            page.evaluate(SHOO, [SPOT[0] - 12, SPOT[1] - 10, SPOT[0] + 12, SPOT[1] + 10])
            ride(page)
            page.evaluate(TP, SPOT)
            face(page, 'KeyA')
            page.evaluate(CAM, PH_CAM)
            time.sleep(2.0)
            page.evaluate(CLEAR); topup(page)
            shot(page, 'vellum_phone.png', 'phone 844x390 dpr 2, Low quality, touch HUD, the Vellum Grey ridden')
            metrics['calls_phone_vellum'] = calls(page, 3)
            done(page)
    finally:
        b.close()


# camera [yaw, pitch, dist] round the hero (facing west, as the approved still 4's horse faces left)
STILLS = [
    ('vellum_profile.png', [0, 6, 6.5], 'the Vellum Grey ridden in profile, facing left as in the approved still 4, clear daylight'),
    ('vellum_threequarter.png', [40, 12, 6.5], 'three-quarter front: the plume, the caparison ruled like a page, the capital'),
    ('vellum_closeup.png', [20, 10, 3.6], "close: the plume over the ears, the red capital and gold V, the inkwell, the rider's leg over the cloth"),
    ('vellum_front.png', [90, 8, 6], 'from the front: both legs outside the cloth, the breast strap and inkwell, the plume'),
    ('vellum_rear.png', [-60, 14, 6.5], 'three-quarter rear: the ink-blue tail, the far side of the caparison'),
]
G_CAM = [0, 8, 7]
KINDS = ['millrace_courser', 'vellum_grey', 'lampfall_elk']     # ridden in the calls view (--cfg '{"KINDS": [...]}')
PH_CAM = [20, 14, 9]


def main():
    global OUT, BASE, STILLS, G_CAM, PH_CAM, KINDS
    if '--out' in sys.argv:
        OUT = sys.argv[sys.argv.index('--out') + 1]
    if '--base' in sys.argv:
        BASE = sys.argv[sys.argv.index('--base') + 1].rstrip('/') + '/index.html'
    only = sys.argv[sys.argv.index('--only') + 1].split(',') if '--only' in sys.argv else ['boot', 'calls', 'stills', 'phone']
    if '--cfg' in sys.argv:
        for k, v in json.loads(sys.argv[sys.argv.index('--cfg') + 1]).items():
            globals()[k] = v
    os.makedirs(OUT, exist_ok=True)
    ok = True
    try:
        with sync_playwright() as pw:
            run(pw, only)
    except Exception as e:  # noqa
        ok = False
        log('FAILED:', repr(e))
    for n in notes:
        log('  ' + n)
    log('metrics:', json.dumps(metrics))
    log('console errors:', errors[:15])
    c = metrics.get('calls', {})
    g = lambda k: (c.get(k) or {}).get('calls')
    log(f"VELLUM_SHOTS: ok={ok and not errors} errors={len(errors)} calls={g('foot')}/{g('millrace_courser')}/{g('vellum_grey')}/{g('lampfall_elk')}")
    sys.exit(0 if ok and not errors else 1)


if __name__ == '__main__':
    main()
