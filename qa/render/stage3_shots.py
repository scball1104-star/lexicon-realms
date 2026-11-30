"""Stage 3 (cap 45, lane s3zone, 2026-11-29): the built Lampfall and Lampblack Mine stills. Grown from the brief's mock
driver. Playwright, GPU on, against the lane's server on 8906 (curl a file only this tree has first).

    python qa/render/stage3_shots.py --out <dir> [--only 1,2,3,phone] [--tag v1] [--cfg '{"S1": {...}}']

A level 45 Warden boots in Lampfall (?zone=lampfall) at dusk (the zone holds its own dusk floor), desktop quality,
1600 x 900, photo-clean HUD.
  1      the Lamp Road: lit and guttered lamp cairns up the ridge, the next ridge beyond
  2      the Lampblack Mine's Vat Chamber (walked in through the real adit door)
  3      Last Lamp's yard and beacon (the Elk is lane s3elk's)
  cave_phone  the Vat Chamber at 844 x 390 (a console-error check on the phone)
  phone  still 1's set-up at 844 x 390, dpr 2, Low quality, touch
Foes are made passive for the photo. Prints STAGE3_SHOTS: ok=<bool> errors=<n>.
"""
import json, os, sys, time
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
GPU = ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-gpu-rasterization']
TP = """([tx, ty]) => { const R = window.__realms; const e = R.world.get(R.playerId); e.x = tx * 256 + 128; e.y = (ty + 1) * 256 - 16; e.mx = 0; e.my = 0; e.target = null; return e.zone; }"""
CAM = '''([yaw, pitch, dist]) => { window.__realms.view.cam = yaw == null ? null : { mode: 'horizon', yaw, pitch, dist, minPitch: 3 }; }'''
DEVCAM = '''(c) => { const d = window.__realms.renderer.dev; d.camPitch = c ? c.pitch : null; d.camDist = c ? c.dist : null; d.camLift = c ? c.lift : null; if (c && c.yaw != null) d.camYaw = c.yaw; }'''
CALM = '''() => { const ms = window.__realms.world.content.mobs; for (const k in ms) { ms[k].aggroRadius = 0; ms[k].behavior = 'passive'; } }'''
LEVEL = '''(lv) => { const R = window.__realms, P = R.world.content.progression; if (P.maxLevel < lv) { try { P.maxLevel = lv; } catch (e) {} } if (R.dev) R.dev.level(lv); const e = R.world.get(R.playerId); if (e.level < lv) e.level = lv; return e.level; }'''
BASE = 'http://127.0.0.1:8906/index.html'
OUT = os.path.join(ROOT, 'qa', 'out', 'stage3')
TAG = ''
TOD = [0.78]
S1 = {'tp': [61, 49], 'cam': [8, 12, 11], 'wait': 4.0}
S2 = {'tp': [26, 18], 'dev': {'pitch': 26, 'dist': 13, 'lift': 2.4}}
S3 = {'tp': [70, 88], 'cam': [10, 12, 12], 'wait': 4.0}
SP = {'tp': [61, 49], 'cam': [8, 14, 11]}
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
    page.goto(f'{BASE}?r=3d&dev=1&zone=lampfall&x=71&y=92&cls=warden&name=Ash&tod={TOD[0]}{q}', timeout=30000)
    page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=90000)
    err = page.evaluate('window.__realms.error || null')
    if err:
        raise RuntimeError(err)
    wait_ready(page)
    page.evaluate(LEVEL, 45)
    page.evaluate(CALM)
    page.evaluate(f'window.__realms.view.tod = {TOD[0]}')
    return page


def shot(page, name, zone, note):
    page.evaluate('() => { const d = window.__realms.dev; if (d) d.hp(99999); }')
    z = page.evaluate('(window.__realms.player() || {}).zone') or ''
    assert z.startswith(zone), f'{name}: the hero is in {z}'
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


def ride(page, kind='lampfall_elk'):
    page.evaluate(f"() => {{ const R = window.__realms; const e = R.world.get(R.playerId); R.world.internals.prog.learn(e, 'mount_{kind}'); e.mountPick = '{kind}'; }}")
    time.sleep(0.3)
    page.keyboard.down('KeyZ'); time.sleep(0.1); page.keyboard.up('KeyZ')
    t0 = time.time()
    while time.time() - t0 < 8:
        if page.evaluate('(window.__realms.player() || {}).mount') == kind and (page.evaluate('window.__realms.renderer.dev.actor(window.__realms.playerId)') or {}).get('mount'):
            break
        time.sleep(0.1)
    m = page.evaluate('(window.__realms.player() || {}).mount')
    assert m == kind, f'riding the {kind}: {m}'
    time.sleep(1.2)


def walk_into(page, key, pred, timeout=12):
    page.keyboard.down(key)
    t0, z = time.time(), None
    try:
        while time.time() - t0 < timeout:
            z = page.evaluate('(window.__realms.player() || {}).zone')
            if pred(z):
                break
            time.sleep(0.03)
    finally:
        page.keyboard.up(key)
    return z


def run(pw, only):
    b = pw.chromium.launch(args=GPU)
    try:
        if '1' in only:
            page = boot(b); place(page, S1)
            shot(page, 'lampfall_still_1.png', 'lampfall', 'the Lamp Road at dusk')
            page.close()
        if '3' in only:
            page = boot(b); place(page, S3)
            shot(page, 'lampfall_still_3.png', 'lampfall', 'Last Lamp, the yard and the beacon')
            page.close()
        for key in ['2', 'cave_phone']:
            if key not in only:
                continue
            page = boot(b, phone=(key == 'cave_phone'))
            page.evaluate('() => { const R = window.__realms, e = R.world.get(R.playerId); R.dev.level(44); e.level = 44; }')   # no level-sync toast in a 42 to 44 cave
            page.evaluate(TP, [22, 42]); time.sleep(1.5)
            z = walk_into(page, 'KeyW', lambda z: bool(z) and z.startswith('lampblack_mine'), timeout=10)
            assert z and z.startswith('lampblack_mine'), f'walked into the mine: {z}'
            wait_ready(page); page.evaluate(CALM)
            place(page, S2)
            shot(page, 'lampfall_still_2.png' if key == '2' else 'lampblack_still_phone.png', 'lampblack_mine', 'the Vat Chamber')
            page.close()
        if 'phone' in only:
            page = boot(b, phone=True); place(page, SP)
            shot(page, 'lampfall_still_1_phone.png', 'lampfall', 'phone 844x390')
            page.close()
        if 'probe' in only:
            page = boot(b); page.evaluate(TP, [50, 64]); time.sleep(1.0)
            ride(page); place(page, {'tp': [50, 64], 'cam': PROBE, 'wait': 3})
            shot(page, 'probe.png', 'lampfall', 'close look at the Elk')
            page.close()
    finally:
        b.close()


PROBE = [100, 6, 4.5]


def main():
    global OUT, TAG
    if '--out' in sys.argv:
        OUT = sys.argv[sys.argv.index('--out') + 1]
    if '--tag' in sys.argv:
        TAG = '_' + sys.argv[sys.argv.index('--tag') + 1]
    only = sys.argv[sys.argv.index('--only') + 1].split(',') if '--only' in sys.argv else ['1', '2', '3', 'phone', 'cave_phone']
    if '--cfg' in sys.argv:
        cfg = json.loads(sys.argv[sys.argv.index('--cfg') + 1])
        for k, v in cfg.items():
            g = globals()[k]
            if isinstance(g, dict):
                g.clear(); g.update(v)
            else:
                g[:] = v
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
    log(f'STAGE3_SHOTS: ok={ok and not errors} errors={len(errors)}')


if __name__ == '__main__':
    main()
