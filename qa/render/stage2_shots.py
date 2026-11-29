"""Stage 2 (cap 40) stills in the real 3D game: Keepers' Terrace and the Sealed Stacks, the same six angles as the approved
brief stills (D:/LQOnline/stage2/BRIEF_cap40_terrace_stacks.md section 10), on the finished zone and dungeon.

    python tools/dev/serve.py --port 8838          (the lane's own server)
    python qa/render/stage2_shots.py [--base http://127.0.0.1:8838/index.html] [--out <dir>] [--only terrace|stacks|polish]
                                     [--prefix built_]
--only polish takes the s2polish close-ups (the Stacks door, a Tender, the Stacks water) as <prefix>door.png, tender.png,
water.png; --prefix replaces the leading 'built_' of every file name (e.g. before_ / after_).

A Warden starts in the Terrace (?zone=), late afternoon (tod 0.62), desktop quality, 1600 x 900, photo-clean HUD; the
Stacks by the real door in the terrace wall (W). Foes in shot are made passive for the photo only. The hero is raised to
40 in the page so the door (level 37) opens whatever the shipped cap is. Prints STAGE2_SHOTS: ok=<bool> errors=<n>.
"""
import json, os, sys, time
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
GPU = ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-gpu-rasterization']
TP = """([tx, ty]) => { const R = window.__realms; const e = R.world.get(R.playerId); e.x = tx * 256 + 128; e.y = (ty + 1) * 256 - 16; e.mx = 0; e.my = 0; e.target = null; return e.zone; }"""
CAM = '''([yaw, pitch, dist]) => { window.__realms.view.cam = yaw == null ? null : { mode: 'horizon', yaw, pitch, dist, minPitch: 3 }; }'''
DEVCAM = '''(c) => { const d = window.__realms.renderer.dev; d.camPitch = c ? c.pitch : null; d.camDist = c ? c.dist : null; d.camLift = c ? c.lift : null; if (c && c.yaw != null) d.camYaw = c.yaw; }'''
PASSIVE = '''(ids) => { for (const id of ids) { const t = window.__realms.world.content.mobs[id]; if (t) { t.aggroRadius = 0; t.behavior = 'passive'; } } }'''
LEVEL = '''(lv) => { const R = window.__realms, P = R.world.content.progression; if (P.maxLevel < lv) { try { P.maxLevel = lv; } catch (e) {} } if (R.dev) R.dev.level(lv); const e = R.world.get(R.playerId); if (e.level < lv) e.level = lv; return e.level; }'''
FOES = ['kt_tender', 'kt_watch_lamp', 'kt_knotwolf', 'kt_crossed_off', 'kt_pruner', 'kt_old_burr', 'kt_the_weeder', 'ss_unread', 'ss_shelver', 'ss_blotter', 'ss_underreader']
SPEC = {
    'terrace': [
        # 1: the Lower Cloister, the "you have arrived" view: courtyard, arcade, the centre chime post, the lantern, the
        # terrace wall with the Stacks door behind
        {'name': 'built_terrace_1.png', 'tp': [70, 76], 'cam': [20, 30, 15]},
        # 2: the Hour Garden: chime posts round the dial, Tenders at a lit watch-lamp, beds, the knot by the west steps
        {'name': 'built_terrace_2.png', 'tp': [59, 47], 'cam': [20, 24, 15]},
        # 3: the Balustrade: the garden's edge, the wood below, the Watchtower's lamp far off
        {'name': 'built_terrace_3.png', 'tp': [17, 56], 'cam': [275, 8, 8]},
    ],
    'stacks': [
        {'name': 'built_stacks_1.png', 'tp': [38, 76], 'dev': {'pitch': 28, 'dist': 15, 'lift': 2.5}},     # the Drip Stair
        {'name': 'built_stacks_2.png', 'tp': [38, 52], 'dev': {'pitch': 24, 'dist': 14, 'lift': 2.5}},     # the Unread Aisles
        {'name': 'built_stacks_3.png', 'tp': [39, 20], 'dev': {'pitch': 20, 'dist': 12, 'lift': 2.2}},     # the Seal Room
    ],
    # s2polish close-ups (2026-11-29): the Stacks door in the terrace wall, a Tender in the Hour Garden, the water
    'polish_terrace': [
        {'name': 'built_door.png', 'tp': [75, 66], 'cam': [0, 14, 7]},
        {'name': 'built_tender.png', 'tp': [57, 46], 'cam': [20, 18, 7], 'near': 'kt_tender'},
    ],
    'polish_stacks': [
        {'name': 'built_water.png', 'tp': [26, 43], 'dev': {'pitch': 40, 'dist': 11, 'lift': 2.0}},
        {'name': 'built_water_aisles.png', 'tp': [38, 52], 'dev': {'pitch': 24, 'dist': 14, 'lift': 2.5}},     # still 2's angle
    ],
}
NEAR = '''(t) => { const R = window.__realms, me = R.world.get(R.playerId); let best = null, bd = 1e18;
  for (const e of R.world.state.ents) { if (!e || e.kind !== 'mob' || e.zone !== me.zone || e.template !== t || e.dead) continue;
    const d = (e.x - me.x) ** 2 + (e.y - me.y) ** 2; if (d < bd) { bd = d; best = e; } }
  if (!best) return null; best.mx = 0; best.my = 0; best.x = me.x + 2 * 256; best.y = me.y - 256; return [best.x, best.y]; }'''
PREFIX = 'built_'
errors, notes, metrics = [], [], {}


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
    raise RuntimeError(f'3D not ready: {page.evaluate("window.__realms.renderer.progress")}')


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


def take(page, out, s, zone):
    page.evaluate(TP, s['tp'])
    if 'cam' in s:
        page.evaluate(DEVCAM, None)
        page.evaluate(CAM, s['cam'])
    elif 'dev' in s:
        page.evaluate(CAM, [None, 0, 0])
        page.evaluate(DEVCAM, s['dev'])
    page.evaluate('(c) => { window.__realms.view.photo = c ? { dx: 0, dz: 0, clean: true } : null; }', s.get('clean', True))
    if s.get('near'):
        metrics['near_' + s['near']] = page.evaluate(NEAR, s['near'])
    time.sleep(s.get('wait', 3.5))
    page.evaluate('() => { const d = window.__realms.dev; if (d) d.hp(99999); }')
    z = page.evaluate('(window.__realms.player() || {}).zone') or ''
    assert z.startswith(zone), f"{s['name']}: the hero is in {z}, not {zone}"
    page.evaluate('() => { const u = window.__realms.ui; if (u && u.clearLog) u.clearLog(); }')
    time.sleep(0.5)
    name = s['name']
    if name.startswith('built_'):
        name = PREFIX + name[len('built_'):]
    path = os.path.join(out, name)
    page.screenshot(path=path)
    notes.append(path)
    log('  shot', path)


def run(pw, base, out, only):
    b = pw.chromium.launch(args=GPU)
    try:
        page = b.new_page(viewport={'width': 1600, 'height': 900})
        page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        page.goto(f'{base}?r=3d&dev=1&zone=keepers_terrace&x=74&y=88&cls=warden&name=Ash&tod=0.62', timeout=30000)
        page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=90000)
        err = page.evaluate('window.__realms.error || null')
        if err:
            raise RuntimeError(err)
        metrics['boot_s'] = wait_ready(page)
        metrics['level'] = page.evaluate(LEVEL, 40)
        page.evaluate(PASSIVE, FOES)
        page.evaluate('window.__realms.view.tod = 0.62')
        metrics['zone'] = page.evaluate('window.__realms.player().zone')
        time.sleep(1.0)
        if only in (None, 'terrace'):
            for s in SPEC['terrace']:
                take(page, out, s, 'keepers_terrace')
        if only == 'polish':
            for s in SPEC['polish_terrace']:
                take(page, out, s, 'keepers_terrace')
        if only in (None, 'stacks', 'polish'):
            page.evaluate(CAM, [None, 0, 0]); page.evaluate(DEVCAM, None)
            page.evaluate(TP, [75, 64])
            time.sleep(1.5)
            z = walk_into(page, 'KeyW', lambda z: bool(z) and z.startswith('sealed_stacks'), timeout=10)
            assert z and z.startswith('sealed_stacks'), f'walked into the Stacks: {z}'
            metrics['stacks_build_s'] = wait_ready(page)
            page.evaluate(PASSIVE, FOES)
            for s in SPEC['polish_stacks' if only == 'polish' else 'stacks']:
                take(page, out, s, 'sealed_stacks')
            page.evaluate(DEVCAM, None)
        metrics['info'] = page.evaluate('window.__realms.renderer.dev.info')
    finally:
        b.close()


def main():
    out = sys.argv[sys.argv.index('--out') + 1] if '--out' in sys.argv else os.path.join(ROOT, 'qa', 'out', 'stage2')
    base = sys.argv[sys.argv.index('--base') + 1] if '--base' in sys.argv else 'http://127.0.0.1:8838/index.html'
    only = sys.argv[sys.argv.index('--only') + 1] if '--only' in sys.argv else None
    global PREFIX
    PREFIX = sys.argv[sys.argv.index('--prefix') + 1] if '--prefix' in sys.argv else 'built_'
    os.makedirs(out, exist_ok=True)
    ok = True
    try:
        with sync_playwright() as pw:
            run(pw, base, out, only)
    except Exception as e:  # noqa
        ok = False
        log('FAILED:', repr(e))
    log('metrics:', json.dumps(metrics))
    log('console errors:', errors[:15])
    log(f'STAGE2_SHOTS: ok={ok and not errors} errors={len(errors)}')
    sys.exit(0 if ok and not errors else 1)


if __name__ == '__main__':
    main()
