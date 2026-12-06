"""hudfix2 (backlog 26): HUD fit on phones and narrow desktop windows, in game, in the start town.

    python qa/ui/hudfix2_shots.py --port 9006 [--tag base] [--out qa/out/hudfix2] [--only phone|desktop]

Phones (390x844, 375x667 portrait, 844x390 landscape) are real phone emulation: touch, mobile UA, dpr 3. Desktop
windows (1280x720, 1920x1080 and the narrow 600x800, 700x800, 800x600) are plain non-touch, dpr 1.
Each case boots ?skiptitle=1, saves a plain shot (<tag>_<kind>_<w>x<h>.png), then loads qa/ui/hudfix2/probe.js (a small
party, a foe targeted, the foe's cast bar, threat and your buffs drawn by group_ui.js at the game's own layout spots;
MOCK numbers) and saves <tag>_<kind>_<w>x<h>_group.png. It prints one JSON line per case and flags:
  offscreen: a HUD box or a drawn HUD region leaving the window,
  on_minimap: (phones) the buffs, foe cast bar or threat sitting on the zone name + minimap column or the menu tray.
Ends with HUD2_SHOTS: pass=<n> fail=<n> (fail = a flag above or a console error). Every wait is bounded.
"""
import argparse, json, os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PHONES = [(390, 844), (375, 667), (844, 390)]
DESKTOPS = [(1280, 720), (1920, 1080), (600, 800), (700, 800), (800, 600)]
BOOT_MS = int(os.environ.get('BOOT_TIMEOUT_MS', '60000'))
SETTLE_MS = int(os.environ.get('SETTLE_MS', '2500'))     # the 3D world (--r3d) needs longer to build on a software GPU
UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36'

REGIONS_JS = '''(() => { const R = window.__realms, l = R.renderer.layout, c = document.getElementById('game'), r = c.getBoundingClientRect();
  return (R.ui.regions || []).filter(o => o.rect).map(o => ({ kind: o.kind, id: o.id || o.slot || o.label || null,
    x: Math.round(r.left + (l.ox + o.rect.x * l.base) * r.width / c.width), y: Math.round(r.top + (l.oy + o.rect.y * l.base) * r.height / c.height),
    w: Math.round(o.rect.w * l.base * r.width / c.width), h: Math.round(o.rect.h * l.base * r.height / c.height) })); })()'''


def hit(a, b):
    return a['x'] < b['x'] + b['w'] and b['x'] < a['x'] + a['w'] and a['y'] < b['y'] + b['h'] and b['y'] < a['y'] + a['h']


def off(r, w, h):
    return r['x'] < 0 or r['y'] < 0 or r['x'] + r['w'] > w + 1 or r['y'] + r['h'] > h + 1


def run_case(browser, port, w, h, mobile, out, tag, r3d=False):
    kw = dict(viewport={'width': w, 'height': h}, device_scale_factor=3 if mobile else 1)
    if mobile:
        kw.update(is_mobile=True, has_touch=True, user_agent=UA)
    ctx = browser.new_context(**kw)
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    name = f'{tag}{"_3d" if r3d else ""}_{"phone" if mobile else "desk"}_{w}x{h}'
    info = {'case': name}
    try:
        page.goto(f'http://127.0.0.1:{port}/index.html?skiptitle=1' + ('&r=3d' if r3d else ''), timeout=BOOT_MS)
        page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=BOOT_MS)
        page.wait_for_timeout(SETTLE_MS)
        info['touch'] = page.evaluate('!!window.__realms.renderer.layout.touch')
        regs = page.evaluate(REGIONS_JS)
        # 'mark' regions are world marks over npcs (they follow the world, not the HUD), so they may leave the window
        info['regions_off'] = [g for g in regs if off(g, w, h) and g['kind'] != 'mark'][:10]
        p = os.path.join(out, f'{name}.png')
        page.screenshot(path=p, timeout=20000)
        info['png'] = p
        page.evaluate("async () => { const m = await import('/qa/ui/hudfix2/probe.js'); await m.install(); }")
        page.evaluate('window.__realms.pause && window.__realms.pause()')
        page.evaluate('window.__realms.redraw()')
        page.wait_for_timeout(300)
        page.evaluate('window.__realms.redraw()')
        geo = page.evaluate('window.__hudfix2 || null')
        info['layer'] = geo and geo['layer']
        css = (geo or {}).get('css', {})
        info['boxes_css'] = css
        info['offscreen'] = sorted(k for k, r in css.items() if off(r, w, h) and r['w'] > 0)
        if mobile and geo:
            b = geo['boxes']
            col = {'x': b['minimap']['x'], 'y': b['zoneLabel']['y'], 'w': b['minimap']['w'],
                   'h': b['minimap']['y'] + b['minimap']['h'] - b['zoneLabel']['y']}
            keep = [col] + ([b['tray']] if 'tray' in b else [])
            info['on_minimap'] = sorted(k for k in ('buffs', 'targetCast', 'threat') if k in b and b[k]['w'] > 0 and any(hit(b[k], c) for c in keep))
        p2 = os.path.join(out, f'{name}_group.png')
        page.screenshot(path=p2, timeout=20000)
        info['png_group'] = p2
    except Exception as e:  # noqa: BLE001
        info['exception'] = str(e)[:300]
    info['errors'] = errors[:5]
    info['ok'] = not info.get('exception') and not errors and not info.get('offscreen') and not info.get('on_minimap') and not info.get('regions_off')
    print(json.dumps(info), flush=True)
    ctx.close()
    return info['ok']


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=9006)
    ap.add_argument('--tag', default='shot')
    ap.add_argument('--out', default=os.path.join(ROOT, 'qa', 'out', 'hudfix2'))
    ap.add_argument('--only', choices=['phone', 'desktop'], default=None)
    ap.add_argument('--size', default=None, help='one case, e.g. 390x844')
    ap.add_argument('--r3d', action='store_true', help='the 3D renderer (?r=3d) instead of the default 2D')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    from playwright.sync_api import sync_playwright
    cases = [(w, h, True) for w, h in PHONES] + [(w, h, False) for w, h in DESKTOPS]
    if a.only:
        cases = [c for c in cases if c[2] == (a.only == 'phone')]
    if a.size:
        cases = [c for c in cases if f'{c[0]}x{c[1]}' == a.size]
    ok = fail = 0
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, timeout=60000)
        try:
            for w, h, mobile in cases:
                if run_case(browser, a.port, w, h, mobile, a.out, a.tag, a.r3d):
                    ok += 1
                else:
                    fail += 1
        finally:
            browser.close()
    print(f'HUD2_SHOTS: pass={ok} fail={fail}', flush=True)


if __name__ == '__main__':
    main()
