"""The Tollhall (the Endmarket's wing 3, stage 4 lane s4raid): boot checks and stills. Playwright, GPU on, against the lane's
own server (curl a file only this tree has first; the default base is port 8979).

    python qa/render/tollhall_shots.py [out_dir] [--base http://127.0.0.1:8979/index.html] [--only desk,phone]

desk   1600 x 900, desktop quality: a level 50 Warden at the Tollhall door on the Fair Gate street (Drovers' Reach), walks
       in with the real W key, then stills of the Calling Floor (the block, the Lot-Caller, the gold squares, a pen, the
       Book's lectern, a party of four), the Clerk's Hall (the bar and its squares) and the bar's sweep telegraphed in a
       fight; outside, the street door; in the Fair Streets, the Tollhall Doors.
phone  844 x 390, dpr 2, Low quality, touch: the same walk in and a Calling Floor still.
Every page must log 0 console errors. Prints TOLLHALL_SHOTS: ok=<bool> errors=<n> (machine-read sentinel).
Test-only moves (as the stage shots do): the cap is raised to 50 on this page's own content, the quest the door waits
on is marked done, the hero is placed with world.get(id).x/y, friends are world.addPlayer, foes are calmed for stills.
"""
import os, sys, time
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
GPU = ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-gpu-rasterization']
ARGS = [a for a in sys.argv[1:]]
def opt(k, d):
    return ARGS[ARGS.index(k) + 1] if k in ARGS else d
BASE = opt('--base', 'http://127.0.0.1:8979/index.html')
ONLY = opt('--only', 'desk,streets,phone').split(',')
POS = [a for i, a in enumerate(ARGS) if not a.startswith('--') and (i == 0 or not ARGS[i - 1].startswith('--'))]
OUT = os.path.abspath(POS[0]) if POS else os.path.join(ROOT, 'qa', 'out', 'tollhall')
DOOR_OUT = (293, 77)
TP = """([tx, ty]) => { const R = window.__realms; const e = R.world.get(R.playerId); e.x = tx * 256 + 128; e.y = (ty + 1) * 256 - 16; e.mx = 0; e.my = 0; e.target = null; return e.zone; }"""
CAM = '''([yaw, pitch, dist]) => { window.__realms.view.cam = yaw == null ? null : { mode: 'horizon', yaw, pitch, dist, minPitch: 3 }; }'''
DEVCAM = '''(c) => { const d = window.__realms.renderer.dev; d.camPitch = c ? c.pitch : null; d.camDist = c ? c.dist : null; d.camLift = c ? c.lift : null; if (c && c.yaw != null) d.camYaw = c.yaw; }'''
CALM = '''() => { const ms = window.__realms.world.content.mobs; for (const k in ms) { ms[k].aggroRadius = 0; ms[k].behavior = 'passive'; } }'''
LEVEL50 = '''() => { const R = window.__realms, P = R.world.content.progression, e = R.world.get(R.playerId);
  if (P.maxLevel < 50) { try { P.maxLevel = 50; while (P.xpToNext.length < 50) P.xpToNext.push(P.xpToNext[P.xpToNext.length - 1]); while (P.xpAtLevel.length <= 50) P.xpAtLevel.push(P.xpAtLevel[P.xpAtLevel.length - 1] + P.xpToNext[P.xpAtLevel.length - 1]); } catch (x) {} }
  if (R.dev) R.dev.level(50); if (e.level < 50) e.level = 50;
  if (!(e.questsDone || []).includes('em_streets_still_selling')) e.questsDone = [...(e.questsDone || []), 'em_streets_still_selling'];
  return e.level; }'''
FRIENDS = '''(spots) => { const R = window.__realms, W = R.world, me = W.get(R.playerId); W.setParty(me.id, 1); const out = [];
  spots.forEach(([cls, name, x, y], i) => { const id = W.addPlayer({ name, cls, level: 50 }); W.setParty(id, 1); const f = W.get(id); f.zone = me.zone; f.x = x * 256 + 128; f.y = (y + 1) * 256 - 16; f.dir = 'up'; out.push(id); });
  return out; }'''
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


def boot(b, phone=False, zone='drovers_reach', xy=DOOR_OUT):
    if phone:
        ctx = b.new_context(viewport={'width': 844, 'height': 390}, device_scale_factor=2, is_mobile=True, has_touch=True)
        page = ctx.new_page(); q = '&q3d=low'
    else:
        page = b.new_page(viewport={'width': 1600, 'height': 900}); q = ''
    tag = 'phone' if phone else 'desk'
    page.on('pageerror', lambda e: errors.append(f'{tag} pageerror: {e}'))
    page.on('console', lambda m: errors.append(f'{tag}: {m.text}') if m.type == 'error' else None)
    page.goto(f'{BASE}?r=3d&dev=1&zone={zone}&x={xy[0]}&y={xy[1]}&cls=warden&name=Ash&tod=0.42&weather=clear{q}', timeout=60000)
    page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=120000)
    err = page.evaluate('window.__realms.error || null')
    if err:
        raise RuntimeError(err)
    assert page.evaluate('!!window.__realms.renderer.is3d'), '3D renderer in use'
    wait_ready(page)
    page.evaluate(LEVEL50)
    return page


def shot(page, name, zone, note):
    page.evaluate('() => { const d = window.__realms.dev; if (d) d.hp(99999); }')
    z = page.evaluate('(window.__realms.player() || {}).zone') or ''
    assert z.startswith(zone), f'{name}: the hero is in {z}'
    page.evaluate('() => { const u = window.__realms.ui; if (u && u.clearLog) u.clearLog(); }')
    time.sleep(0.4)
    path = os.path.join(OUT, name)
    page.screenshot(path=path)
    notes.append(f'{path}: {note}')
    log('  shot', path)


def walk_into(page, key, pred, timeout=14):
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


def settle(page, secs=3.5):
    t0 = time.time()
    while time.time() - t0 < 30 and page.evaluate('window.__realms.renderer.loadingCard.active'):
        time.sleep(0.1)
    time.sleep(secs)


def enter(page):
    page.evaluate(TP, [DOOR_OUT[0], DOOR_OUT[1] - 1]); time.sleep(0.6)
    z = walk_into(page, 'KeyW', lambda z: bool(z) and z.startswith('tollhall'))
    assert z and z.startswith('tollhall'), f'walked into the Tollhall: {z}'
    settle(page, 1.0)
    wait_ready(page)
    return z


def run(pw):
    os.makedirs(OUT, exist_ok=True)
    b = pw.chromium.launch(args=GPU)
    try:
        if 'desk' in ONLY:
            page = boot(b)
            # the street door outside, by day
            page.evaluate(TP, [DOOR_OUT[0], DOOR_OUT[1] + 3])
            page.evaluate(CAM, [0, 16, 10]); page.evaluate('() => { window.__realms.view.photo = { dx: 0, dz: 0, clean: true }; }')
            time.sleep(3.0)
            shot(page, 'tollhall_street_door.png', 'drovers_reach', 'the Tollhall door on the Fair Gate street (Drovers\' Reach), its board and lamps')
            page.evaluate(CAM, [None, 0, 0]); page.evaluate('() => { window.__realms.view.photo = null; }')
            z = enter(page)
            log('  in', z)
            page.evaluate(CALM)
            # the Calling Floor: three friends, the Lot-Caller on the block
            page.evaluate(FRIENDS, [['mender', 'Mira', 26, 17], ['wayfinder', 'Wren', 34, 18], ['scribe', 'Quill', 37, 12]])
            page.evaluate(TP, [30, 18])
            page.evaluate(CAM, [None, 0, 0]); page.evaluate(DEVCAM, {'pitch': 24, 'dist': 13, 'lift': 3.0})
            page.evaluate('() => { window.__realms.view.photo = { dx: 0, dz: 0, clean: true }; }')
            time.sleep(4.5)
            shot(page, 'tollhall_calling_floor.png', 'tollhall', 'the Calling Floor: the block and the Lot-Caller, the gold squares, the lectern, a party of four (compare margin_still_3.png)')
            page.evaluate(TP, [26, 19])
            page.evaluate(DEVCAM, {'pitch': 34, 'dist': 22, 'lift': 2.0, 'yaw': 0.5})
            time.sleep(3.0)
            shot(page, 'tollhall_calling_floor_wide.png', 'tollhall', 'the Calling Floor wide: a side pen, the pillars, the squares, the lectern with the Book of Lots')
            # the Clerk's Hall: the bar on its pivot and the four squares
            page.evaluate(TP, [30, 49])
            page.evaluate(DEVCAM, {'pitch': 34, 'dist': 18, 'lift': 2.0, 'yaw': 0})
            time.sleep(3.5)
            shot(page, 'tollhall_clerks_hall.png', 'tollhall', 'the Clerk\'s Hall: the Toll-Clerk, the striped bar on its pivot, the four gold squares')
            # the sweep telegraphed: start the Clerk's fight and wait for the bar
            page.evaluate('''() => { const ms = window.__realms.world.content.mobs; ms.th_toll_clerk.behavior = 'elite'; ms.th_toll_clerk.aggroRadius = 96; }''')
            page.evaluate('''() => { const R = window.__realms, W = R.world, me = W.get(R.playerId); const c = W.state.ents.find((e) => e.zone === me.zone && e.template === 'th_toll_clerk');
              me.x = c.x; me.y = c.y + 700; W.internals.ai.engage(c, me, false); }''')
            seen = False
            t0 = time.time()
            while time.time() - t0 < 30:
                page.evaluate('() => { const d = window.__realms.dev; if (d) d.hp(99999); }')
                c = page.evaluate('''() => { const R = window.__realms, W = R.world, me = W.get(R.playerId); const c = W.state.ents.find((e) => e.zone === me.zone && e.template === 'th_toll_clerk'); return c && c.cast ? c.cast.ability : null; }''')
                if c == 'th_bar_sweep':
                    seen = True
                    break
                time.sleep(0.1)
            time.sleep(1.0)
            shot(page, 'tollhall_bar_sweep.png', 'tollhall', f'the Bar sweeping (telegraph on screen: {seen}); the gold squares are where it lifts')
            page.close()
        if 'streets' in ONLY:
            # the Fair Streets: the Tollhall Doors at the top of Bailiff's Lane
            page = boot(b, zone='drovers_reach', xy=(307, 77))
            page.evaluate("() => { const R = window.__realms, e = R.world.get(R.playerId); e.questsDone = [...new Set([...(e.questsDone || []), 'em_pay_going_in', 'em_streets_still_selling'])]; }")
            page.evaluate(TP, [307, 75]); time.sleep(0.5)
            z = walk_into(page, 'KeyW', lambda z: bool(z) and z.startswith('endmarket_streets'))
            assert z and z.startswith('endmarket_streets'), f'into the Fair Streets: {z}'
            settle(page, 2.0)
            page.evaluate(CALM)
            page.evaluate(TP, [40, 6])
            page.evaluate(DEVCAM, {'pitch': 42, 'dist': 5.5, 'lift': 2.0}); page.evaluate('() => { window.__realms.view.photo = { dx: 0, dz: 0, clean: true }; }')
            time.sleep(3.5)
            shot(page, 'tollhall_doors_in_streets.png', 'endmarket_streets', 'the Tollhall Doors at the top of the Fair Streets')
            # walk through them: out onto the street door, and straight on into the Tollhall
            page.evaluate(DEVCAM, None); page.evaluate('() => { window.__realms.view.photo = null; }')
            page.evaluate(TP, [40, 6]); time.sleep(0.4)
            z = walk_into(page, 'KeyW', lambda z: bool(z) and z.startswith('tollhall'), timeout=20)
            assert z and z.startswith('tollhall'), f'through the Tollhall Doors into the wing: {z}'
            settle(page, 2.0)
            notes.append(f'through the Fair Streets doors: in {z}')
            page.close()
        if 'phone' in ONLY:
            page = boot(b, phone=True)
            enter(page)
            page.evaluate(CALM)
            page.evaluate(TP, [30, 20])
            time.sleep(3.0)
            shot(page, 'tollhall_phone.png', 'tollhall', 'phone, Low quality: the Calling Floor')
            page.close()
    finally:
        b.close()


def main():
    ok = True
    with sync_playwright() as pw:
        try:
            run(pw)
        except Exception as e:
            ok = False
            log('FAIL', repr(e))
    bad = [e for e in errors if 'favicon' not in e]
    for n in notes:
        log('  note', n)
    for e in bad[:20]:
        log('  error', e)
    log(f'TOLLHALL_SHOTS: ok={ok and not bad} errors={len(bad)}')


if __name__ == '__main__':
    main()
