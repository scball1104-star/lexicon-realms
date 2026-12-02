"""Stage 4 (cap 50, lane s4dun, 2026-12-01): the built List-Writer's Scriptorium stills and boot checks. Grown from
qa/render/stage3_shots.py. Playwright, GPU on, against the lane's server on 8978 (curl a file only this tree has first).

    python qa/render/stage4_dun_shots.py --out <dir> [--only 2,hall,lodge,phone] [--tag v1] [--port 8978]

A level 50 Warden boots in the world, then is put into a fresh copy of the scriptorium (the Far Margin and its door are
lane s4zone's and not in this tree), desktop quality, 1600 x 900, photo-clean HUD.
  2      the Writing Room: the dais and the great desk, the Hand and its cold nib, the list across the floor (brief still 2)
  hall   the Copy Hall: desks, hung pages, ledger cases, the lancet windows
  lodge  the Porter's Lodge, the arrival
  phone  the Writing Room at 844 x 390, dpr 2, Low quality, touch (a console-error check on the phone)
Foes are made passive for the photo. Prints STAGE4_DUN_SHOTS: ok=<bool> errors=<n>.
"""
import json, os, sys, time
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
GPU = ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-gpu-rasterization']
ENTER = """() => { const R = window.__realms, W = R.world, e = W.get(R.playerId); const zid = W.internals.dungeons.enter(e, 'scriptorium'); e.zone = zid; const z = W.content.zones[zid]; e.x = z.arrival[0] * 256 + 128; e.y = (z.arrival[1] + 1) * 256 - 16; e.mx = 0; e.my = 0; return zid; }"""
TP = """([tx, ty]) => { const R = window.__realms; const e = R.world.get(R.playerId); e.x = tx * 256 + 128; e.y = (ty + 1) * 256 - 16; e.mx = 0; e.my = 0; e.target = null; return e.zone; }"""
CAM = '''([yaw, pitch, dist]) => { window.__realms.view.cam = yaw == null ? null : { mode: 'horizon', yaw, pitch, dist, minPitch: 3 }; }'''
DEVCAM = '''(c) => { const d = window.__realms.renderer.dev; d.camPitch = c ? c.pitch : null; d.camDist = c ? c.dist : null; d.camLift = c ? c.lift : null; if (c && c.yaw != null) d.camYaw = c.yaw; }'''
CALM = '''() => { const ms = window.__realms.world.content.mobs; for (const k in ms) { ms[k].aggroRadius = 0; ms[k].behavior = 'passive'; } }'''
LEVEL = '''(lv) => { const R = window.__realms, P = R.world.content.progression; if (P.maxLevel < lv) { try { P.maxLevel = lv; } catch (e) {} } if (R.dev) R.dev.level(lv); const e = R.world.get(R.playerId); if (e.level < lv) e.level = lv; return e.level; }'''
PORT = 8978
OUT = os.path.join(ROOT, 'qa', 'out', 'stage4_dun')
TAG = ''
S2 = {'tp': [42, 21], 'dev': {'pitch': 22, 'dist': 15, 'lift': 2.8}}
SH = {'tp': [42, 56], 'dev': {'pitch': 34, 'dist': 16, 'lift': 2.2}}
SL = {'tp': [42, 77], 'dev': {'pitch': 36, 'dist': 13, 'lift': 2.0}}
errors, notes = [], []


def log(*a):
    print(*a, flush=True)


def wait_ready(page, timeout=150):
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


def boot(b, phone=False):
    if phone:
        ctx = b.new_context(viewport={'width': 844, 'height': 390}, device_scale_factor=2, is_mobile=True, has_touch=True)
        page = ctx.new_page(); q = '&q3d=low'
    else:
        page = b.new_page(viewport={'width': 1600, 'height': 900}); q = ''
    page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.goto(f'http://127.0.0.1:{PORT}/index.html?r=3d&dev=1&zone=lampfall&x=71&y=92&cls=warden&name=Ash&tod=0.42{q}', timeout=30000)
    page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=90000)
    err = page.evaluate('window.__realms.error || null')
    if err:
        raise RuntimeError(err)
    wait_ready(page)
    page.evaluate(LEVEL, 50)
    page.evaluate(CALM)
    zid = page.evaluate(ENTER)
    time.sleep(1.0)
    t = wait_ready(page)
    z = page.evaluate('(window.__realms.player() || {}).zone') or ''
    assert z.startswith('scriptorium'), f'in the scriptorium: {z}'
    log(f'  in {zid} (built in {t} s)')
    return page


def shot(page, name, note):
    page.evaluate('() => { const d = window.__realms.dev; if (d) d.hp(99999); }')
    z = page.evaluate('(window.__realms.player() || {}).zone') or ''
    assert z.startswith('scriptorium'), f'{name}: the hero is in {z}'
    page.evaluate('() => { const u = window.__realms.ui; if (u && u.clearLog) u.clearLog(); }')
    time.sleep(0.4)
    path = os.path.join(OUT, name.replace('.png', TAG + '.png'))
    page.screenshot(path=path)
    notes.append(f'{path}: {note}')
    log('  shot', path)


def place(page, s):
    page.evaluate(TP, s['tp'])
    if 'cam' in s:
        page.evaluate(DEVCAM, None); page.evaluate(CAM, s['cam'])
    else:
        page.evaluate(CAM, [None, 0, 0]); page.evaluate(DEVCAM, s['dev'])
    page.evaluate('() => { window.__realms.view.photo = { dx: 0, dz: 0, clean: true }; }')
    time.sleep(s.get('wait', 3.5))


def run(pw, only):
    b = pw.chromium.launch(args=GPU)
    try:
        for key, s, name, note in [('2', S2, 'scriptorium_still_2.png', 'the Writing Room: the dais, the great desk, the Hand, the list'),
                                   ('hall', SH, 'scriptorium_copy_hall.png', 'the Copy Hall: desks, hung pages, cases, windows'),
                                   ('lodge', SL, 'scriptorium_lodge.png', "the Porter's Lodge (the arrival)")]:
            if key not in only:
                continue
            page = boot(b); place(page, s); shot(page, name, note); page.close()
        if 'phone' in only:
            page = boot(b, phone=True); place(page, S2)
            shot(page, 'scriptorium_still_2_phone.png', 'phone 844x390, Low quality')
            page.close()
    finally:
        b.close()


def main():
    global OUT, TAG, PORT
    if '--out' in sys.argv:
        OUT = sys.argv[sys.argv.index('--out') + 1]
    if '--tag' in sys.argv:
        TAG = '_' + sys.argv[sys.argv.index('--tag') + 1]
    if '--port' in sys.argv:
        PORT = int(sys.argv[sys.argv.index('--port') + 1])
    only = sys.argv[sys.argv.index('--only') + 1].split(',') if '--only' in sys.argv else ['2', 'hall', 'lodge', 'phone']
    os.makedirs(OUT, exist_ok=True)
    ok = True
    try:
        with sync_playwright() as pw:
            run(pw, only)
    except Exception as e:  # noqa
        ok = False
        log('FAILED:', repr(e))
    log('notes:', json.dumps(notes, indent=1))
    log('console errors:', errors[:15])
    log(f'STAGE4_DUN_SHOTS: ok={ok and not errors} errors={len(errors)}')


if __name__ == '__main__':
    main()
