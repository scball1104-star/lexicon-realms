"""The Lampfall Elk (cap 45, stage 3, 2026-11-29; D:/LQOnline/stage3/BRIEF_cap45_lampfall.md section 3): the built stills,
the ridden boot checks and the ridden draw calls. Playwright, GPU on, against a server you start on your own port:

    python tools/dev/serve.py --port 8907
    python qa/render/elk_shots.py --base http://127.0.0.1:8907 --out D:/LQOnline/s3elk [--only boot,calls,stills,phone] [--rtx]

(--rtx: Chromium on the high performance GPU, as qa/scorecard/perf_probe.py does; the default is the Intel iGPU.)

Lampfall is lane s3zone's and not in this tree, so the Elk is ridden in Willowmere at dusk (tod 0.8, the town lamps lit),
by Wynn's yard (she sells the Elk too). The hero is a Warden lifted to level 45 by the driver (a test-level override: the
cap 45 lane lands separately), learns the Elk (test-only learn) and presses the real Z key (the 1.5 s summon).
  boot    desktop 1600x900 and phone 844x390 (dpr 2, touch, Low quality), ridden: 0 console errors
  calls   draw calls per frame and uncapped fps in one fixed view (?aq=high pinned): on foot, on the Millrace Courser,
          on the Elk, on foot again
  stills  before_stag_profile.png (the live Moor Stag, same spot: the rider pose the mock reused), after_profile.png,
          after_threequarter.png, after_closeup.png (legs, blanket, lamp)
  phone   after_phone.png  844x390, dpr 2, Low quality, touch HUD
Foes are made passive and cleared, the hero kept topped up, the log emptied per shot.
Prints ELK_SHOTS: ok=<bool> errors=<n> calls=<foot>/<courser>/<elk>.
"""
import json, os, statistics, sys, time
from playwright.sync_api import sync_playwright

GPU = ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-gpu-rasterization']
TP = """([tx, ty]) => { const R = window.__realms; const e = R.world.get(R.playerId); e.x = tx * 256 + 128; e.y = (ty + 1) * 256 - 16; e.mx = 0; e.my = 0; e.target = null; return e.zone; }"""
CAM = '''([yaw, pitch, dist]) => { window.__realms.view.cam = yaw == null ? null : { mode: 'horizon', yaw, pitch, dist, minPitch: 3 }; }'''
CLEAR = '''() => { const R = window.__realms, w = R.world, p = w.get(R.playerId); let n = 0;
  for (const m of w.state.ents) if (m.kind === 'mob' && m.zone === p.zone && !m.dead) { w.internals.combat.kill(m, p); n++; } return n; }'''
CALM = '''() => { const R = window.__realms, ms = R.world.content.mobs; for (const k in ms) { ms[k].aggroRadius = 0; ms[k].behavior = 'passive'; } }'''
# the test-level override: the live cap is 40 (setLevel clamps), the Elk is a level 45 mount
LV45 = '''() => { const R = window.__realms, e = R.world.get(R.playerId); e.level = 45; return e.level; }'''
# townsfolk step out of the still (a driver move, like the hero's)
SHOO = '''([x0, y0, x1, y1]) => { const w = window.__realms.world; for (const n of w.state.ents) if (n.kind === 'npc' && n.template !== 'wynn' && n.zone === 'world' && n.x > x0 * 256 && n.x < x1 * 256 && n.y > y0 * 256 && n.y < y1 * 256) { n.x = (x1 + 6) * 256; n.y = (y1 + 6) * 256; n.mx = 0; n.my = 0; if (n.home) { n.home.x = n.x; n.home.y = n.y; } } }'''
errors, notes, metrics = [], [], {}
OUT = 'qa/out/elk'
BASE = 'http://127.0.0.1:8907/index.html'
SPOT = [176, 146]          # Willowmere, the lane south west of Wynn's yard (182, 142), lamp posts in reach
TOD = 0.8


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
    page.goto(f'{BASE}?r=3d&dev=1&zone=world&x={SPOT[0]}&y={SPOT[1]}&cls=warden&name=Ash&tod={TOD}{q}{extra}', timeout=30000)
    page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=60000)
    err = page.evaluate('window.__realms.error || null')
    if err:
        raise RuntimeError(err)
    secs = wait_ready(page)
    page.evaluate('window.__realms.dev.level(40)')
    assert page.evaluate(LV45) == 45, 'level 45 override'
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


def ride(page, kind='lampfall_elk'):
    page.evaluate(f"() => {{ const R = window.__realms; const e = R.world.get(R.playerId); R.world.internals.prog.learn(e, 'mount_{kind}'); e.mountPick = '{kind}'; }}")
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


def face(page, key, secs=0.25):
    """Turn the rider: a short press of a move key, then stand (the idle still)."""
    page.keyboard.down(key); time.sleep(secs); page.keyboard.up(key)
    time.sleep(0.6)
    # stand facing east whatever the press did (a teleport or a wall can leave another yaw): the 3D view turns a still
    # actor to its snapshot dir when the dir changes
    page.evaluate("() => { const R = window.__realms, e = R.world.get(R.playerId); e.dir = 'up'; }")
    time.sleep(0.3)
    page.evaluate("() => { const R = window.__realms, e = R.world.get(R.playerId); e.dir = 'right'; }")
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
                face(page, 'KeyD', 0.8)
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
            for kind in ('millrace_courser', 'lampfall_elk'):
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
            page = boot(b)
            page.evaluate(SHOO, [SPOT[0] - 12, SPOT[1] - 10, SPOT[0] + 12, SPOT[1] + 10])
            ride(page, 'moor_stag')
            page.evaluate(TP, SPOT)
            face(page, 'KeyD')
            page.evaluate(CAM, P_CAM)
            time.sleep(2.0)
            page.evaluate(CLEAR); topup(page)
            shot(page, 'before_stag_profile.png', 'BEFORE: the live Moor Stag ridden in the same spot and light (the mock Elk reused its rider pose and tack)')
            unride(page)
            ride(page, 'lampfall_elk')
            page.evaluate(TP, SPOT)
            face(page, 'KeyD')
            page.evaluate(CAM, P_CAM)
            time.sleep(2.0)
            page.evaluate(CLEAR); topup(page)
            shot(page, 'after_profile.png', 'AFTER: the Lampfall Elk ridden in profile, dusk in Willowmere, both antler lanterns lit')
            page.evaluate(CAM, T_CAM)
            time.sleep(1.5)
            shot(page, 'after_threequarter.png', 'AFTER: the Elk ridden, three-quarter front')
            page.evaluate(CAM, C_CAM)
            time.sleep(1.5)
            shot(page, 'after_closeup.png', 'AFTER: close on the rider\'s legs over the barrel, the blanket, its brass lamp and fringe')
            page.evaluate(CAM, F_CAM)
            time.sleep(1.5)
            shot(page, 'after_front.png', 'AFTER: from the front: both legs outside the barrel, the ruff, both lanterns')
            done(page)
        if 'phone' in only:
            page = boot(b, phone=True)
            page.evaluate(SHOO, [SPOT[0] - 12, SPOT[1] - 10, SPOT[0] + 12, SPOT[1] + 10])
            ride(page)
            page.evaluate(TP, SPOT)
            face(page, 'KeyD')
            page.evaluate(CAM, PH_CAM)
            time.sleep(2.0)
            page.evaluate(CLEAR); topup(page)
            shot(page, 'after_phone.png', 'AFTER: phone 844x390 dpr 2, Low quality, touch HUD, the Elk ridden')
            metrics['calls_phone_elk'] = calls(page, 3)
            done(page)
    finally:
        b.close()


P_CAM = [0, 10, 8]
T_CAM = [-40, 14, 8]
C_CAM = [10, 8, 4.5]
F_CAM = [-90, 8, 7]
PH_CAM = [-20, 14, 9]


def main():
    global OUT, BASE, P_CAM, T_CAM, C_CAM, F_CAM, PH_CAM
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
    log(f"ELK_SHOTS: ok={ok and not errors} errors={len(errors)} calls={g('foot')}/{g('millrace_courser')}/{g('lampfall_elk')}")
    sys.exit(0 if ok and not errors else 1)


if __name__ == '__main__':
    main()
