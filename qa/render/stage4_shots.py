"""Stage 4 (cap 50, lane s4zone, 2026-12-01): the built Far Margin stills and boot checks. Grown from stage3_shots.py.
Playwright, GPU on, against the lane's server on 8972 (curl a file only this tree has first).

    python qa/render/stage4_shots.py --out <dir> [--only 1,2,3,4,inked,phone,phone_hub] [--tag v1] [--base URL]

A level 45 Warden boots in the Far Margin (?zone=far_margin), daylight (tod 0.42), clear weather, photo-clean HUD.
Desktop is High quality (?q3d=high) at 1600 x 900; the phone is 844 x 390, dpr 2, Low quality, touch.
  1          the Salt Pans inked (the hero's own map: both pans marks), looking west to the drafted Pencil Reach
  2          Unmarked: the pale yard, whitewash and slate, the map table, the bare post (draw calls measured here)
  3          the Last Headland: the scriptorium, its door, the end of the map
  4          the Drafted Hamlet, drafted (outlines on paper)
  inked      still 4's spot with the hamlet inked (whitewash and slate where the outlines were)
  phone      still 1's set-up on the phone
  phone_hub  Unmarked on the phone
Foes are made passive for the photo. Prints STAGE4_SHOTS: ok=<bool> errors=<n> and the hub's draw calls.
"""
import json, os, sys, time
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
GPU = ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-gpu-rasterization']
TP = """([tx, ty]) => { const R = window.__realms; const e = R.world.get(R.playerId); e.x = tx * 256 + 128; e.y = (ty + 1) * 256 - 16; e.mx = 0; e.my = 0; e.target = null; return e.zone; }"""
CAM = '''([yaw, pitch, dist]) => { window.__realms.view.cam = yaw == null ? null : { mode: 'horizon', yaw, pitch, dist, minPitch: 3 }; }'''
DEVCAM = '''(c) => { const d = window.__realms.renderer.dev; d.camPitch = c ? c.pitch : null; d.camDist = c ? c.dist : null; d.camLift = c ? c.lift : null; if (c && c.yaw != null) d.camYaw = c.yaw; }'''
CALM = '''() => { const ms = window.__realms.world.content.mobs; for (const k in ms) { ms[k].aggroRadius = 0; ms[k].behavior = 'passive'; } }'''
LEVEL = '''(lv) => { const R = window.__realms; if (R.dev) R.dev.level(lv); const e = R.world.get(R.playerId); return e.level; }'''
INK = '''(ids) => { const R = window.__realms; const e = R.world.get(R.playerId); e.margin = [...ids]; return e.margin.length; }'''
BASE = 'http://127.0.0.1:8972/index.html'
OUT = os.path.join(ROOT, 'qa', 'out', 'stage4')
TAG = ''
TOD = 0.42
S1 = {'tp': [64, 50], 'cam': [-80, 14, 16], 'ink': ['fm_mark_pans_w', 'fm_mark_pans_e'], 'wait': 4.0}
S2 = {'tp': [72, 86], 'cam': [0, 16, 18], 'ink': [], 'wait': 4.0}
S3 = {'tp': [72, 34], 'cam': [0, 10, 18], 'ink': ['fm_mark_head_w', 'fm_mark_head_e'], 'wait': 4.0}
S4 = {'tp': [24, 19], 'cam': [10, 20, 15], 'ink': [], 'wait': 4.0}
SP = {'tp': [64, 50], 'cam': [-80, 16, 14], 'ink': ['fm_mark_pans_w', 'fm_mark_pans_e']}
SPH = {'tp': [72, 86], 'cam': [0, 18, 16], 'ink': []}
errors, notes, stats = [], [], {}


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
        page = b.new_page(viewport={'width': 1600, 'height': 900}); q = '&q3d=high'
    page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.goto(f'{BASE}?r=3d&dev=1&zone=far_margin&x=71&y=92&cls=warden&name=Ash&tod={TOD}&weather=clear{q}', timeout=30000)
    page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=90000)
    err = page.evaluate('window.__realms.error || null')
    if err:
        raise RuntimeError(err)
    secs = wait_ready(page)
    stats.setdefault('ready_secs', []).append(secs)
    page.evaluate(LEVEL, 45)
    page.evaluate(CALM)
    page.evaluate(f'window.__realms.view.tod = {TOD}')
    return page


def shot(page, name, note):
    page.evaluate('() => { const d = window.__realms.dev; if (d) d.hp(99999); }')
    z = page.evaluate('(window.__realms.player() || {}).zone') or ''
    assert z == 'far_margin', f'{name}: the hero is in {z}'
    page.evaluate('() => { const u = window.__realms.ui; if (u && u.clearLog) u.clearLog(); }')
    time.sleep(0.4)
    path = os.path.join(OUT, name.replace('.png', TAG + '.png'))
    page.screenshot(path=path)
    notes.append(f'{path}: {note}')
    log('  shot', path)


def place(page, s):
    page.evaluate(INK, s.get('ink', []))
    page.evaluate(TP, s['tp'])
    page.evaluate(DEVCAM, None); page.evaluate(CAM, s['cam'])
    page.evaluate('() => { window.__realms.view.photo = { dx: 0, dz: 0, clean: true }; }')
    time.sleep(s.get('wait', 3.5))


def calls(page, key):
    m = page.evaluate('(() => { const m = window.__realms.renderer.measure(20); return { calls: m.calls, triangles: m.triangles, fps: m.uncappedFps }; })()')
    stats[key] = m
    log(f'  {key}: {m}')


def run(pw, only):
    b = pw.chromium.launch(args=GPU)
    try:
        for key, s, name, note in [('1', S1, 'margin_built_1.png', 'the Salt Pans inked, the Pencil Reach drafted beyond'),
                                   ('2', S2, 'margin_built_hub.png', 'Unmarked'),
                                   ('3', S3, 'margin_built_headland.png', 'the Last Headland and the scriptorium'),
                                   ('4', S4, 'margin_built_hamlet_drafted.png', 'the Drafted Hamlet, drafted')]:
            if key not in only:
                continue
            page = boot(b); place(page, s)
            shot(page, name, note)
            if key == '2':
                calls(page, 'hub_desktop_high')
            if key == '4' and 'inked' in only:
                page.evaluate(INK, ['fm_mark_hamlet']); time.sleep(3.0)
                shot(page, 'margin_built_hamlet_inked.png', 'the Drafted Hamlet after its mark is inked')
            page.close()
        if 'phone' in only:
            page = boot(b, phone=True); place(page, SP)
            shot(page, 'margin_built_1_phone.png', 'phone 844x390, Low')
            page.close()
        if 'phone_hub' in only:
            page = boot(b, phone=True); place(page, SPH)
            shot(page, 'margin_built_hub_phone.png', 'Unmarked, phone 844x390, Low')
            calls(page, 'hub_phone_low')
            page.close()
    finally:
        b.close()


def main():
    global OUT, TAG, BASE
    if '--out' in sys.argv:
        OUT = sys.argv[sys.argv.index('--out') + 1]
    if '--tag' in sys.argv:
        TAG = '_' + sys.argv[sys.argv.index('--tag') + 1]
    if '--base' in sys.argv:
        BASE = sys.argv[sys.argv.index('--base') + 1]
    only = sys.argv[sys.argv.index('--only') + 1].split(',') if '--only' in sys.argv else ['1', '2', '3', '4', 'inked', 'phone', 'phone_hub']
    os.makedirs(OUT, exist_ok=True)
    ok = True
    try:
        with sync_playwright() as pw:
            run(pw, only)
    except Exception as e:  # noqa
        ok = False
        log('FAILED:', repr(e))
    log('notes:', json.dumps(notes, indent=1))
    log('stats:', json.dumps(stats))
    log('console errors:', errors[:15])
    log(f'STAGE4_SHOTS: ok={ok and not errors} errors={len(errors)}')


if __name__ == '__main__':
    main()
