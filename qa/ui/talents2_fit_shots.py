"""The Builds 2 talents window on short phone screens, in the real game (3D, touch), for the talentsfit lane (Scott
2026-11-29, iPhone landscape in Safari: "Can't see the bottom half of skills. Skills menu has a star even when no skill
points available.").

    PORT=8867 python qa/ui/talents2_fit_shots.py <out_dir> <prefix>     (needs python tools/dev/serve.py --port 8867)

For each phone viewport (667x263 at dpr 3, the short Safari-with-toolbars case; 667x375 and 844x390 at dpr 2; 740x300 and
932x340 at dpr 3) it boots the 3D game with ?dev=1 in Willowmere, makes Goober, a level 14 Warden on the Shieldwheel
leaning (13 points spent on the leaning's path, picks 1, 3 and 6 and the level 10 signature taken, one point left, the level
14 pick open, Auto on: Scott's screenshot), and writes:
  <prefix>_hud_<w>x<h>.png         the HUD with the talents button and its badge
  <prefix>_<w>x<h>.png             the talents window as it opens (tapped open from the star button)
  <prefix>_<w>x<h>_bottom.png      the window after a finger drag up on its body (the rows below, when it scrolls)
  <prefix>_hud_pick_<w>x<h>.png    the HUD after the last point is spent, the level 14 pick still open ("!")
  <prefix>_<w>x<h>_pick.png        the window opened again then (scrolled to the open pick, or on the Skills tab)
  <prefix>_hud_spent_<w>x<h>.png   the HUD after the level 14 pick is taken too (no badge)
It also reads back what the window drew: every node and skill pick button's region, and whether it was inside the visible
window. Prints TALENTS_FIT: shots=<n> errors=<n> (machine-read sentinel). Every wait is bounded.
"""
import json, os, sys, time
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PORT = int(os.environ.get('PORT', '8790'))
BOOT_MS = int(os.environ.get('BOOT_TIMEOUT_MS', '30000'))   # a busy shared PC can take 50 s+ to load: BOOT_TIMEOUT_MS=120000
DRV = open(os.path.join(ROOT, 'qa', 'integrate', 'drv.js'), encoding='utf-8').read()
VIEWS = [(667, 263, 3), (667, 375, 2), (844, 390, 2), (740, 300, 3), (932, 340, 3)]
errors, shots = [], []

SETUP = '''() => { const R = window.__realms; const e = R.world.get(R.playerId); const C = R.world.internals;
  const cd = C.content.builds2.classes[e.cls]; const b = cd.builds.find((x) => x.id === 'shieldwheel');
  e.build.ranks = {}; e.build.undo = []; e.build.firstKill = true; e.build.freeRespec = false; e.build.auto = true; e.build.leaning = b.id;
  for (const lv of [1, 3, 6]) if (b.picks[lv] && !e.build.picks[lv]) C.b2.pick(e, { level: lv, ability: b.picks[lv] });
  if (b.signature && !e.build.sigs.length) C.b2.pick(e, { level: 10, ability: b.signature });
  for (const id of b.path.slice(0, e.level - 1)) C.b2.learn(e, { node: id });
  return { free: C.b2.points(e).free, open: C.b2.picksOpen(e).map((p) => p.level) }; }'''

# what the window drew this frame: the window rect and every node / pick region (HUD px), and the badge state
READ = '''() => { const R = window.__realms; const rg = R.ui.regions || [];
  const win = rg.find((o) => o.kind === 'window' && o.id === 'talents');
  const hits = rg.filter((o) => /^b2(node|pick):/.test(o.label || '')).map((o) => ({ label: o.label, r: o.rect }));
  return { win: win ? win.rect : null, hits, scroll: R.ui.state.b2Scroll || 0, tab: R.ui.state.b2Tab || null, layer: { W: R.renderer.layout.hudW, H: R.renderer.layout.hudH, base: R.renderer.layout.base } }; }'''


def boot(browser, w, h, dpr):
    ctx = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=dpr, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(f'{w}x{h}: {e}'))
    page.on('console', lambda m: errors.append(f'{w}x{h}: {m.text}'[:300]) if m.type == 'error' else None)
    q = 'r=3d&dev=1&skiptitle=1&cls=warden&name=Goober&zone=world&x=166&y=147'
    page.goto(f'http://127.0.0.1:{PORT}/index.html?{q}', timeout=BOOT_MS)
    page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=60000)
    err = page.evaluate('window.__realms.error || null')
    if err:
        raise RuntimeError(err)
    if not page.evaluate('!!window.__realms.renderer.is3d'):
        errors.append(f'{w}x{h}: not 3D')
    t0 = time.time()
    while time.time() - t0 < 90 and not page.evaluate('!!window.__realms.renderer.ready'):
        time.sleep(0.25)
    page.evaluate(DRV)
    return ctx, page


def shot(page, out, name):
    time.sleep(0.4)
    p = os.path.join(out, f'{name}.png')
    page.screenshot(path=p)
    shots.append(p)
    print(json.dumps({'shot': p}), flush=True)


def tap(page, sel):
    xy = page.evaluate('(s) => __drv.region(s)', sel)
    if not xy and sel.get('kind') == 'menu_button':
        # uiwin: on a phone the top menu buttons sit in a folded tray (kind 'menu_tray'): tap it open first
        tray = page.evaluate("__drv.region({kind: 'menu_tray'})")
        if tray:
            page.touchscreen.tap(tray[0], tray[1])
            time.sleep(0.3)
            page.evaluate('window.__realms.redraw()')
            xy = page.evaluate('(s) => __drv.region(s)', sel)
    if not xy:
        raise RuntimeError(f'no region {sel}')
    page.touchscreen.tap(xy[0], xy[1])
    time.sleep(0.4)


def drag(page, x, y0, y1, steps=8):
    cdp = page.context.new_cdp_session(page)
    pt = lambda yy: [{'x': x, 'y': yy, 'id': 1, 'radiusX': 6, 'radiusY': 6, 'force': 1}]  # noqa: E731
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': pt(y0)})
    for i in range(1, steps + 1):
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': pt(y0 + (y1 - y0) * i / steps)})
        time.sleep(0.03)
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    time.sleep(0.4)


def report(page, tag):
    d = page.evaluate(READ)
    W = d['win']
    if not W:
        return {'tag': tag, 'window': None}
    inside = lambda r: r['x'] >= W['x'] and r['y'] >= W['y'] and r['x'] + r['w'] <= W['x'] + W['w'] and r['y'] + r['h'] <= W['y'] + W['h']  # noqa: E731
    nodes = [x for x in d['hits'] if x['label'].startswith('b2node:')]
    picks = [x for x in d['hits'] if x['label'].startswith('b2pick:')]
    full = lambda xs: sum(1 for x in xs if inside(x['r']) and x['r']['h'] >= 0.99 * max(o['r']['w'] for o in xs))  # noqa: E731
    res = {'tag': tag, 'layer': d['layer'], 'window': W, 'scroll': d['scroll'], 'tab': d['tab'], 'nodes': len(nodes), 'nodes_full': full(nodes), 'picks': len(picks), 'picks_full': full(picks),
           'pick_levels': sorted({int(x['label'].split(':')[1]) for x in picks if inside(x['r'])})}
    print(json.dumps(res), flush=True)
    return res


def main():
    out, prefix = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-gpu-rasterization'], timeout=30000)
        for (w, h, dpr) in VIEWS:
            try:
                ctx, page = boot(browser, w, h, dpr)
                page.evaluate('window.__realms.dev.level(14)')
                st = page.evaluate(SETUP)
                print(json.dumps({'view': f'{w}x{h}@{dpr}', 'setup': st}), flush=True)
                time.sleep(0.6)
                shot(page, out, f'{prefix}_hud_{w}x{h}')
                tap(page, {'kind': 'menu_button', 'id': 'talents'})
                time.sleep(0.4)
                shot(page, out, f'{prefix}_{w}x{h}')
                report(page, f'{w}x{h} open')
                win = page.evaluate(READ)['win']
                lay = page.evaluate('() => { const l = window.__realms.renderer.layout; return { ox: l.ox, oy: l.oy, base: l.base, dpr: window.devicePixelRatio }; }')
                cx = (lay['ox'] + (win['x'] + win['w'] * 0.45) * lay['base']) / lay['dpr']
                y0 = (lay['oy'] + (win['y'] + win['h'] - 20) * lay['base']) / lay['dpr']
                y1 = (lay['oy'] + (win['y'] + win['h'] * 0.35) * lay['base']) / lay['dpr']
                drag(page, cx, y0, y1)
                shot(page, out, f'{prefix}_{w}x{h}_bottom')
                report(page, f'{w}x{h} dragged')
                # spend the last point through the window's own command, close it: the level 14 pick still waits ("!")
                page.evaluate('() => window.__realms.ui.act.b2({ t: "b2_suggest" })')
                time.sleep(0.6)
                page.evaluate('window.__realms.ui.act.close("talents")')
                time.sleep(0.5)
                hud = page.evaluate('() => { const h = window.__realms.hud(); return { free: h.builds2.points.free, picks: h.builds2.picks.map((p) => p.level) }; }')
                print(json.dumps({'view': f'{w}x{h}', 'point_spent': hud}), flush=True)
                shot(page, out, f'{prefix}_hud_pick_{w}x{h}')
                # open again: the window shows the waiting pick (scrolled to it, or on the Skills tab)
                tap(page, {'kind': 'menu_button', 'id': 'talents'})
                time.sleep(0.4)
                shot(page, out, f'{prefix}_{w}x{h}_pick')
                report(page, f'{w}x{h} reopened with the pick waiting')
                page.evaluate('() => window.__realms.ui.act.b2({ t: "b2_pick", level: 14, ability: "warden_oath_of_iron" })')
                time.sleep(0.6)
                page.evaluate('window.__realms.ui.act.close("talents")')
                time.sleep(0.5)
                hud = page.evaluate('() => { const h = window.__realms.hud(); return { free: h.builds2.points.free, picks: h.builds2.picks.map((p) => p.level) }; }')
                print(json.dumps({'view': f'{w}x{h}', 'after_spend': hud}), flush=True)
                shot(page, out, f'{prefix}_hud_spent_{w}x{h}')
                ctx.close()
            except Exception as e:  # noqa: BLE001
                errors.append(f'{w}x{h}: {e}')
                print(json.dumps({'error': str(e)[:400]}), flush=True)
        browser.close()
    for e in errors:
        print('ERR', e)
    print(f'TALENTS_FIT: shots={len(shots)} errors={len(errors)}', flush=True)


if __name__ == '__main__':
    main()
