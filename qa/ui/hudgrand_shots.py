"""Grand tome HUD (hudgrand, 2026-12-18): the in-game HUD at PC and phone sizes, 3D and 2D, Grand tome and Classic.

    python qa/ui/hudgrand_shots.py --port 9041 [--out qa/out/hudgrand] [--only 1920x1080] [--r 3d,2d] [--hud tome,classic]

Each case boots the game (?skiptitle=1&uidemo=normal), targets the nearest foe or npc, waits for the 3D world, and saves a
PNG. It prints one JSON line per case: every HUD region in css px, the ones off the window, and (phone) the tappable
ones under 44 css px. Ends with HUDGRAND_SHOTS: pass=<n> fail=<n>. Every wait is bounded.
"""
import argparse, json, os, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SIZES = [(1920, 1080, False), (1280, 800, False), (390, 844, True), (844, 390, True)]
BOOT_MS = int(os.environ.get('BOOT_TIMEOUT_MS', '90000'))
UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36'
TAPPABLE = ('button', 'slot', 'menu_button', 'menu_tray', 'interact', 'attack', 'next_target', 'mount')

REGIONS_JS = '''(() => { const R = window.__realms, l = R.renderer.layout, c = document.getElementById('game'), r = c.getBoundingClientRect();
  return (R.ui.regions || []).filter(o => o.rect).map(o => ({ kind: o.kind, id: o.id || o.slot || o.label || null,
    x: Math.round(r.left + (l.ox + o.rect.x * l.base) * r.width / c.width), y: Math.round(r.top + (l.oy + o.rect.y * l.base) * r.height / c.height),
    w: Math.round(o.rect.w * l.base * r.width / c.width), h: Math.round(o.rect.h * l.base * r.height / c.height) })); })()'''


def run_case(browser, port, w, h, mobile, rmode, hud, out, extra, demo='normal'):
    kw = dict(viewport={'width': w, 'height': h}, device_scale_factor=3 if mobile else 1)
    if mobile:
        kw.update(is_mobile=True, has_touch=True, user_agent=UA)
    ctx = browser.new_context(**kw)
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    name = f'{hud}_{rmode}_{w}x{h}{extra and "_" + extra or ""}{"_" + demo if demo != "normal" else ""}'
    info = {'case': name}
    try:
        page.goto(f'http://127.0.0.1:{port}/index.html?skiptitle=1&uidemo={demo}&dev=1&r={rmode}&hud={hud}', timeout=BOOT_MS)
        page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=BOOT_MS)
        if rmode == '3d':
            try:
                page.wait_for_function('window.__realms.renderer.ready === true', timeout=BOOT_MS)
            except Exception:  # noqa: BLE001
                info['note'] = '3d not ready in time'
        page.wait_for_timeout(1500)
        # a target: the nearest foe (tab), else anyone; level 20 so the bar has skills on it
        page.evaluate('''(() => { const R = window.__realms; if (R.dev) R.dev.level(20); R.input.inject({ k: 'tab', back: false }); })()''')
        page.wait_for_timeout(1200)
        if extra == 'tip':
            # hover slot 2 (PC) for its tooltip
            reg = [g for g in page.evaluate(REGIONS_JS) if g['kind'] == 'slot']
            if reg:
                page.mouse.move(reg[1]['x'] + reg[1]['w'] / 2, reg[1]['y'] + reg[1]['h'] / 2)
                page.wait_for_timeout(500)
        regs = page.evaluate(REGIONS_JS)
        info['regions'] = len(regs)
        info['offscreen'] = [g for g in regs if g['kind'] != 'mark' and (g['x'] < -1 or g['y'] < -1 or g['x'] + g['w'] > w + 1 or g['y'] + g['h'] > h + 1)][:12]
        info['small_hits'] = [g for g in regs if mobile and (g['w'] < 44 or g['h'] < 44) and g['kind'] in TAPPABLE][:12]
        info['style'] = page.evaluate('window.__realms.ui.hudStyle')
        p = os.path.join(out, f'{name}.png')
        page.screenshot(path=p)
        info['png'] = p
    except Exception as e:  # noqa: BLE001
        info['exception'] = str(e)[:300]
    info['errors'] = [e for e in errors if 'favicon' not in e][:5]
    info['ok'] = not info.get('exception') and not info['errors'] and not info.get('offscreen')
    print(json.dumps(info), flush=True)
    ctx.close()
    return info['ok']


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=9041)
    ap.add_argument('--out', default=os.path.join(ROOT, 'qa', 'out', 'hudgrand'))
    ap.add_argument('--only', default='')
    ap.add_argument('--r', default='3d,2d')
    ap.add_argument('--hud', default='tome')
    ap.add_argument('--extra', default='')
    ap.add_argument('--demo', default='normal')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    from playwright.sync_api import sync_playwright
    ok = bad = 0
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=['--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        for (w, h, mobile) in SIZES:
            if a.only and f'{w}x{h}' not in a.only.split(','):
                continue
            for rmode in a.r.split(','):
                for hud in a.hud.split(','):
                    if run_case(browser, a.port, w, h, mobile, rmode, hud, a.out, a.extra, a.demo):
                        ok += 1
                    else:
                        bad += 1
        browser.close()
    print(f'HUDGRAND_SHOTS: pass={ok} fail={bad}', flush=True)
    sys.exit(0 if not bad else 1)


if __name__ == '__main__':
    main()
