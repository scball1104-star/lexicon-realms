"""Player HUD on phone sizes (BACKLOG row 24, hud390): in game, standing in the start town, portrait and landscape.

    python qa/ui/hud390_shots.py --port 9002 [--tag base] [--out qa/out/hud390]

For each size it opens the game twice: as a real phone (touch, mobile UA, dpr 3) and as a plain narrow desktop window
(no touch, the way the int32 verifier shot it). It saves a PNG per case and prints one JSON line with the HUD layer
geometry and the CSS rect of the player frame, flagging any HUD box that falls outside the visible window.
Ends with HUD390_SHOTS: pass=<n> fail=<n> (fail = a HUD box off screen or a boot error). Every wait is bounded.
"""
import argparse, json, os, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SIZES = [(390, 844), (844, 390), (375, 667), (430, 932)]
BOOT_MS = int(os.environ.get('BOOT_TIMEOUT_MS', '60000'))
UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36'

GEOM_JS = '''(() => {
  const R = window.__realms, l = R.renderer.layout, c = document.getElementById('game'), r = c.getBoundingClientRect();
  return { layout: { ox: l.ox, oy: l.oy, base: l.base, touch: !!l.touch, hudW: l.hudW, hudH: l.hudH },
    canvas: { w: c.width, h: c.height, css: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] },
    win: [innerWidth, innerHeight] };
})()'''


def run_case(browser, port, w, h, mobile, out, tag):
    kw = dict(viewport={'width': w, 'height': h}, device_scale_factor=3 if mobile else 1)
    if mobile:
        kw.update(is_mobile=True, has_touch=True, user_agent=UA)
    ctx = browser.new_context(**kw)
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    name = f'{tag}_{"phone" if mobile else "plain"}_{w}x{h}'
    info = {'case': name}
    try:
        page.goto(f'http://127.0.0.1:{port}/index.html?skiptitle=1', timeout=BOOT_MS)
        page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=BOOT_MS)
        page.wait_for_timeout(2500)
        info.update(page.evaluate(GEOM_JS))
        # every HUD region the UI drew this frame, in CSS px, and which of them leave the window
        regs = page.evaluate('''(() => { const R = window.__realms, l = R.renderer.layout, c = document.getElementById('game'), r = c.getBoundingClientRect();
          return (R.ui.regions || []).filter(o => o.rect).map(o => ({ kind: o.kind, id: o.id || o.slot || null,
            x: Math.round(r.left + (l.ox + o.rect.x * l.base) * r.width / c.width), y: Math.round(r.top + (l.oy + o.rect.y * l.base) * r.height / c.height),
            w: Math.round(o.rect.w * l.base * r.width / c.width), h: Math.round(o.rect.h * l.base * r.height / c.height) })); })()''')
        off = [g for g in regs if g['x'] < 0 or g['y'] < 0 or g['x'] + g['w'] > w + 1 or g['y'] + g['h'] > h + 1]
        info['regions'] = len(regs)
        info['offscreen'] = off[:12]
        info['small_hits'] = [g for g in regs if mobile and (g['w'] < 44 or g['h'] < 44) and g['kind'] in ('button', 'slot', 'touch')][:12]
        p = os.path.join(out, f'{name}.png')
        page.screenshot(path=p)
        info['png'] = p
    except Exception as e:  # noqa: BLE001
        info['exception'] = str(e)[:300]
    info['errors'] = errors[:5]
    info['ok'] = not info.get('exception') and not errors and not info.get('offscreen')
    print(json.dumps(info), flush=True)
    ctx.close()
    return info['ok']


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=9002)
    ap.add_argument('--tag', default='shot')
    ap.add_argument('--out', default=os.path.join(ROOT, 'qa', 'out', 'hud390'))
    ap.add_argument('--only', choices=['phone', 'plain'], default=None)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    from playwright.sync_api import sync_playwright
    ok = fail = 0
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, timeout=60000)
        try:
            for w, h in SIZES:
                for mobile in (True, False):
                    if a.only and a.only != ('phone' if mobile else 'plain'):
                        continue
                    if run_case(browser, a.port, w, h, mobile, a.out, a.tag):
                        ok += 1
                    else:
                        fail += 1
        finally:
            browser.close()
    print(f'HUD390_SHOTS: pass={ok} fail={fail}', flush=True)


if __name__ == '__main__':
    main()
