"""The Millrace Courser (cap 35, 2026-11-29; D:/LQOnline/courser/BRIEF_millrace_courser.md): the built stills and the
3D checks. Playwright, GPU on, against a server you start on your own port:

    python tools/dev/serve.py --port 8839
    python qa/render/courser_shots.py --base http://127.0.0.1:8839 --out D:/LQOnline/courser [--only boot,1,2,3,phone]

A level 35 Warden boots in the Millrace (?zone=millrace, ?dev=1), learns the Courser (test-only learn), presses the real
Z key (the 1.5 s summon), then:
  boot   desktop 1600x900 and phone 844x390 (dpr 2, touch, Low quality): the boot has 0 console errors
  1      built_plaza.png   riding on the plank plaza at Ferrick's Mill, the wheel behind
  2      built_lineup.png  the hitching rail by the Wet Wheel (the Courser tied there), and three riders in the same
                           light: the Grey Charger, the Courser, the Moor Stag (the brief's still 2 comparison)
  3      built_splash.png  galloping west through the Flood Lanes shallows: the wade splash at the hooves (bursts counted)
  phone  built_phone.png   still 1's set-up at 844x390, dpr 2, Low quality, touch; then the shallows: Low quality throws
                           half the drops per burst (8, desktop 16)
Late afternoon light (tod 0.62). Foes are made passive and cleared, the hero kept topped up, the log emptied per shot.
Prints COURSER_SHOTS: ok=<bool> errors=<n> bursts=<desktop>/<phone> drops=<desktop>/<phone>.
"""
import json, os, sys, time
from playwright.sync_api import sync_playwright

GPU = ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-gpu-rasterization']
TP = """([tx, ty]) => { const R = window.__realms; const e = R.world.get(R.playerId); e.x = tx * 256 + 128; e.y = (ty + 1) * 256 - 16; e.mx = 0; e.my = 0; e.target = null; return e.zone; }"""
CAM = '''([yaw, pitch, dist]) => { window.__realms.view.cam = yaw == null ? null : { mode: 'horizon', yaw, pitch, dist, minPitch: 3 }; }'''
CLEAR = '''() => { const R = window.__realms, w = R.world, p = w.get(R.playerId); let n = 0;
  for (const m of w.state.ents) if (m.kind === 'mob' && m.zone === p.zone && !m.dead) { w.internals.combat.kill(m, p); n++; } return n; }'''
CALM = '''() => { const R = window.__realms, ms = R.world.content.mobs; for (const k in ms) { ms[k].aggroRadius = 0; ms[k].behavior = 'passive'; } }'''
FX = "async () => { const m = await import('/src/render3d/mount3d.js'); return { ...m.mountFx }; }"
errors, notes, metrics = [], [], {}
OUT = 'qa/out/courser'
BASE = 'http://127.0.0.1:8839/index.html'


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
    z = page.evaluate('(window.__realms.player() || {}).zone') or ''
    assert z == 'millrace', f'{name}: the hero is in {z}'
    page.evaluate('window.__realms.ui.clearLog()')
    time.sleep(0.15)
    path = os.path.join(OUT, name)
    page.screenshot(path=path)
    notes.append(f'{path}: {note}')
    log('  shot', path)


def boot(b, x, y, phone=False, tag=''):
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
    page.goto(f'{BASE}?r=3d&dev=1&zone=millrace&x={x}&y={y}&cls=warden&name=Ash&tod=0.62{q}', timeout=30000)
    page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=60000)
    err = page.evaluate('window.__realms.error || null')
    if err:
        raise RuntimeError(err)
    secs = wait_ready(page)
    page.evaluate('window.__realms.dev.level(35)')
    page.evaluate('window.__realms.view.tod = 0.62')
    page.evaluate(CALM)
    page.evaluate(CLEAR)
    topup(page)
    if tag:
        metrics['boot_' + tag] = {'ready_s': secs, 'console_errors': list(mine)}
    page._mine = mine
    return page


def done(page):
    errors.extend(page._mine)
    page.context.close()


def ride(page, kind='millrace_courser'):
    page.evaluate(f"() => {{ const R = window.__realms; const e = R.world.get(R.playerId); R.world.internals.prog.learn(e, 'mount_{kind}'); e.mountPick = '{kind}'; }}")
    time.sleep(0.3)
    page.keyboard.down('KeyZ'); time.sleep(0.1); page.keyboard.up('KeyZ')
    t0 = time.time()
    while time.time() - t0 < 8:
        if page.evaluate('(window.__realms.player() || {}).mount') == kind and (page.evaluate('window.__realms.renderer.dev.actor(window.__realms.playerId)') or {}).get('mount'):
            break
        time.sleep(0.1)
    m = page.evaluate('(window.__realms.player() || {}).mount')
    assert m == kind, f'riding the {kind}: {m} {page.evaluate("window.__realms.ui.log.slice(-3)")}'
    time.sleep(1.2)


def hold_and_shoot(page, key, lead, name, note):
    page.keyboard.down(key)
    try:
        time.sleep(lead)
        topup(page)
        shot(page, name, note)
    finally:
        page.keyboard.up(key)


def wade(page, key, secs):
    """Hold a move key through the shallows; return the splash bursts thrown meanwhile and the drops per burst."""
    f0 = page.evaluate(FX)
    page.keyboard.down(key)
    try:
        time.sleep(secs)
    finally:
        page.keyboard.up(key)
    f1 = page.evaluate(FX)
    auras = page.evaluate("(window.__realms.player().auras || []).map((a) => a.id || a)")
    return f1['bursts'] - f0['bursts'], f1['lastDrops'], auras


def run(pw, only):
    b = pw.chromium.launch(args=GPU)
    try:
        if 'boot' in only:
            done(boot(b, 88, 46, tag='desktop'))
            done(boot(b, 88, 46, phone=True, tag='phone'))
            log('  boot', json.dumps({k: v for k, v in metrics.items() if k.startswith('boot')}))
        if '1' in only:
            page = boot(b, 80, 50)
            ride(page)
            page.evaluate(TP, S1['tp'])
            page.evaluate(CAM, S1['cam'])
            time.sleep(2.5)
            page.evaluate(CLEAR)
            if S1.get('key'):
                hold_and_shoot(page, S1['key'], S1['lead'], 'built_plaza.png', 'riding the Courser across the plank plaza at Ferrick\'s Mill')
            else:
                shot(page, 'built_plaza.png', 'the Courser on the plank plaza at Ferrick\'s Mill')
            done(page)
        if '2' in only:
            page = boot(b, 88, 47)
            page.evaluate(TP, S2['hero'])
            page.evaluate(CAM, S2['hook'])
            time.sleep(2.5)
            page.evaluate(CLEAR)
            shot(page, 'built_hook.png', 'the Courser tied at the hitching rail by the Wet Wheel, Dace Millward beside her')
            page.evaluate(TP, S2['tp'])
            # three riders in a row, the same light: Grey Charger, Courser, Moor Stag (the brief's comparison still)
            page.evaluate('''([row]) => { const R = window.__realms, W = R.world; window.__lineup = [];
              for (const [i, k] of ['grey_charger', 'millrace_courser', 'moor_stag'].entries()) {
                const id = W.addPlayer({ name: ['Ren', 'Tam', 'Ode'][i], cls: ['warden', 'scribe', 'mender'][i], level: 35, zone: 'millrace', x: row[0] + i * 3, y: row[1], known: ['mount_' + k], mountPick: k });
                window.__lineup.push(id); W.enqueue(id, { t: 'mount', kind: k }); } }''', [S2['row']])
            time.sleep(3.5)
            for _ in range(30):
                rows = page.evaluate("window.__lineup.map((id) => window.__realms.world.internals.mounts.mountOf(window.__realms.world.get(id)))")
                if all(rows):
                    break
                time.sleep(0.3)
            metrics['lineup'] = rows
            page.evaluate("() => { for (const id of window.__lineup) { const e = window.__realms.world.get(id); e.dir = 'down'; e.facing = Math.PI; } }")
            page.evaluate(CAM, S2['cam'])
            time.sleep(4.0)
            page.evaluate(CLEAR)
            # still only: the plaza's townsfolk step out of the frame (a driver move, like the hero's)
            page.evaluate('''() => { const R = window.__realms, w = R.world; for (const n of w.state.ents) if (n.kind === 'npc' && n.template !== 'mr_dace' && n.zone === 'millrace' && n.x > 80 * 256 && n.x < 95 * 256 && n.y > 42 * 256 && n.y < 52 * 256) { n.x = 99 * 256; n.y = 56 * 256; n.mx = 0; n.my = 0; if (n.home) { n.home.x = n.x; n.home.y = n.y; } } }''')
            time.sleep(1.5)
            shot(page, 'built_lineup.png', 'the hitching rail by the Wet Wheel (the Courser tied, Dace beside her) and three riders: Grey Charger, Courser, Moor Stag')
            done(page)
        if '3' in only:
            page = boot(b, 80, 50)
            ride(page)
            page.evaluate(TP, S3['tp'])
            page.evaluate(CAM, S3['cam'])
            time.sleep(1.0)
            wait_ready(page)
            page.evaluate(CLEAR)
            topup(page)
            time.sleep(2.0)
            page.evaluate(CLEAR)
            assert page.evaluate('(window.__realms.player() || {}).mount') == 'millrace_courser', 'still riding in the Flood Lanes'
            n, drops, auras = wade(page, S3['key'], 1.2)
            metrics['splash_desktop'] = {'bursts': n, 'drops': drops, 'auras': auras}
            log('  desktop wade', metrics['splash_desktop'])
            page.evaluate(TP, S3['tp'])
            time.sleep(0.8)
            hold_and_shoot(page, S3['key'], S3['lead'], 'built_splash.png', 'galloping through the Flood Lanes shallows, the wade splash at the hooves')
            done(page)
        if 'phone' in only:
            page = boot(b, 80, 50, phone=True)
            ride(page)
            page.evaluate(TP, S1['tp'])
            page.evaluate(CAM, SP['cam'])
            time.sleep(2.5)
            page.evaluate(CLEAR)
            if SP.get('key'):
                hold_and_shoot(page, SP['key'], SP['lead'], 'built_phone.png', 'phone: 844x390 dpr 2, Low quality, touch HUD')
            else:
                shot(page, 'built_phone.png', 'phone: 844x390 dpr 2, Low quality, touch HUD')
            page.evaluate(TP, S3['tp'])
            time.sleep(1.0)
            wait_ready(page)
            page.evaluate(CLEAR)
            time.sleep(1.5)
            n, drops, auras = wade(page, S3['key'], 1.2)
            metrics['splash_phone'] = {'bursts': n, 'drops': drops, 'auras': auras}
            log('  phone wade', metrics['splash_phone'])
            done(page)
    finally:
        b.close()


S1 = {'tp': [82, 50], 'cam': [0, 14, 9], 'key': 'KeyD', 'lead': 0.7}
S2 = {'tp': [89, 45], 'row': [86, 49], 'cam': [0, 10, 12], 'hero': [88, 47], 'hook': [15, 16, 6]}
S3 = {'tp': [57, 46], 'cam': [275, 14, 10], 'key': 'KeyA', 'lead': 0.9}
SP = {'cam': [0, 18, 11], 'key': 'KeyD', 'lead': 0.7}


def main():
    global OUT, BASE
    if '--out' in sys.argv:
        OUT = sys.argv[sys.argv.index('--out') + 1]
    if '--base' in sys.argv:
        BASE = sys.argv[sys.argv.index('--base') + 1].rstrip('/') + '/index.html'
    only = sys.argv[sys.argv.index('--only') + 1].split(',') if '--only' in sys.argv else ['boot', '1', '2', '3', 'phone']
    if '--cfg' in sys.argv:
        for k, v in json.loads(sys.argv[sys.argv.index('--cfg') + 1]).items():
            globals()[k].update(v)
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
    sd, sp = metrics.get('splash_desktop', {}), metrics.get('splash_phone', {})
    log(f"COURSER_SHOTS: ok={ok and not errors} errors={len(errors)} bursts={sd.get('bursts')}/{sp.get('bursts')} drops={sd.get('drops')}/{sp.get('drops')}")
    sys.exit(0 if ok and not errors else 1)


if __name__ == '__main__':
    main()
