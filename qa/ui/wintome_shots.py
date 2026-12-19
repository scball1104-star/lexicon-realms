"""Grand tome window stills (wintome lane): every window with the fullest demo state, 3D and 2D, four screen sizes.

    python qa/ui/wintome_shots.py --port 9051                       all scenarios, all sizes, 3D and 2D
    python qa/ui/wintome_shots.py --port 9051 --only bags --sizes 1920x1080 --r 3d
    python qa/ui/wintome_shots.py --port 9051 --style classic       the Classic look, for comparison

Uses a server already answering on --port (tools/dev/serve.py). Shots land in qa/out/wintome/<r>_<size>_<scenario>.png.
Prints one JSON line per shot (console errors counted) and WINTOME_SHOTS: pass=<n> fail=<n>. Bounded: every wait has a
timeout and the whole run is killed after --timeout s.
"""
import argparse, json, os, sys, threading

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'qa', 'out', 'wintome')
BOOT_MS = int(os.environ.get('BOOT_TIMEOUT_MS', '90000'))
RES = []

# scenario -> keys pressed after boot (the default binds: C character, B bags, L quest log, N talents, M map, Escape menu)
SCEN = {
    'bags': ['KeyB'],
    'character': ['KeyC'],
    'char_bags': ['KeyC', 'KeyB'],
    'quests': ['KeyL'],
    'talents': ['KeyN'],
    'map': ['KeyM'],
    'menu': ['Escape'],
    'help': ['KeyH'],
    'prof': ['@open:prof'],
    'glyphs': ['@open:glyphs'],
    'three': ['KeyC', 'KeyB', 'KeyL'],
    'bagtip': ['KeyB', '@hoverbag'],
    'vendor': ['@talk:pell|Let me browse your goods.'],
    'dialog': ['@talk:pell'],
    'chest': ['@at:willowmere:30:14', 'KeyF'],
    'mael': ['@talk:mael'],
    'trainer': ['@talk:holt|Train me.'],
}


def shot(browser, port, r, w, h, name, keys, style, mobile):
    kw = dict(viewport={'width': w, 'height': h}, device_scale_factor=3 if mobile else 1)
    if mobile:
        kw.update(is_mobile=True, has_touch=True, user_agent='Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36')
    ctx = browser.new_context(**kw)
    page = ctx.new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    q = f'zone=valley&x=6&y=33&uidemo=worst&hudstyle={style}' + ('&r=3d' if r == '3d' else '&r=2d') + ('&touch=1' if mobile else '')
    page.goto(f'http://127.0.0.1:{port}/index.html?{q}', timeout=BOOT_MS)
    page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=BOOT_MS)
    if r == '3d':
        try:
            page.wait_for_function('window.__realms.renderer && !window.__realms.renderer.loading', timeout=BOOT_MS)
        except Exception:
            pass
    page.wait_for_timeout(1500 if r == '3d' else 800)
    for k in keys:
        if k == '@help':
            rr = page.evaluate("(() => { const r = window.__realms.ui.regions.find(o => o.kind === 'button' && /help/i.test(o.label || '')); return r ? r.rect : null; })()")
            if rr:
                click_hud(page, rr['x'] + rr['w'] / 2, rr['y'] + rr['h'] / 2)
            continue
        if k.startswith('@at:'):
            # reload standing at zone:x:y (a Lantern Chest, a door), then the next keys act there
            zone, x, y = k[4:].split(':')
            q2 = q.replace('zone=valley&x=6&y=33', f'zone={zone}&x={x}&y={y}')
            page.goto(f'http://127.0.0.1:{port}/index.html?{q2}', timeout=BOOT_MS)
            page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=BOOT_MS)
            if r == '3d':
                try:
                    page.wait_for_function('window.__realms.renderer && !window.__realms.renderer.loading', timeout=BOOT_MS)
                except Exception:
                    pass
            page.wait_for_timeout(1200)
            continue
        if k.startswith('@open:'):
            page.evaluate(f"window.__realms.ui.act && window.__realms.ui.act.toggle ? window.__realms.ui.act.toggle({json.dumps(k[6:])}) : null")
            page.wait_for_timeout(300)
            continue
        if k == '@hoverbag':
            rr = page.evaluate("(() => { const r = window.__realms.ui.regions.filter(o => o.kind === 'bag'); return r.length ? r[Math.min(2, r.length - 1)].rect : null; })()")
            if rr:
                x, y = hud_css(page, rr['x'] + rr['w'] / 2, rr['y'] + rr['h'] / 2)
                page.mouse.move(x, y)
            continue
        if k.startswith('@talk:'):
            # walk up to an npc (reload next to it), press F, then click a dialog line (its region label) if given
            npc, _, line = k[6:].partition('|')
            n = page.evaluate(f"(() => {{ const e = window.__realms.snapshot().entities.find(o => o.kind === 'npc' && o.template === {json.dumps(npc)}); return e ? {{ zone: e.zone, x: Math.floor(e.x / 16), y: Math.floor((e.y - 1) / 16) }} : null; }})()")
            if not n:
                raise RuntimeError(f'no npc {npc}')
            q2 = q.replace('zone=valley&x=6&y=33', f"zone={n['zone']}&x={n['x']}&y={n['y'] + 1}")
            page.goto(f'http://127.0.0.1:{port}/index.html?{q2}', timeout=BOOT_MS)
            page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=BOOT_MS)
            if r == '3d':
                try:
                    page.wait_for_function('window.__realms.renderer && !window.__realms.renderer.loading', timeout=BOOT_MS)
                except Exception:
                    pass
            page.wait_for_timeout(1200)
            page.keyboard.press('KeyF')
            page.wait_for_timeout(600)
            if line:
                rr = page.evaluate(f"(() => {{ const r = window.__realms.ui.regions.find(o => o.label === {json.dumps(line)}); return r ? r.rect : null; }})()")
                if rr:
                    click_hud(page, rr['x'] + rr['w'] / 2, rr['y'] + rr['h'] / 2)
                    page.wait_for_timeout(400)
            continue
        if mobile:
            page.evaluate(f"window.__realms.ui.debugOpen && window.__realms.ui.debugOpen({json.dumps(k)})")
        page.keyboard.press(k)
        page.wait_for_timeout(200)
    page.wait_for_timeout(700)
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, f'{style}_{r}_{w}x{h}_{name}.png')
    page.screenshot(path=path)
    ok = not errs
    RES.append(ok)
    print(json.dumps({'shot': os.path.relpath(path, ROOT), 'ok': ok, 'errors': errs[:3]}), flush=True)
    ctx.close()


def hud_css(page, hx, hy):
    return page.evaluate(f'''(() => {{ const l = window.__realms.renderer.layout, c = document.getElementById('game'), r = c.getBoundingClientRect();
      const dx = l.ox + {hx} * l.base, dy = l.oy + {hy} * l.base; return [r.left + dx * r.width / c.width, r.top + dy * r.height / c.height]; }})()''')


def click_hud(page, hx, hy):
    x, y = hud_css(page, hx, hy)
    page.mouse.click(x, y)
    page.wait_for_timeout(150)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=9051)
    ap.add_argument('--only', default='')
    ap.add_argument('--sizes', default='1920x1080,1280x800,390x844,844x390')
    ap.add_argument('--r', default='3d,2d')
    ap.add_argument('--style', default='tome')
    ap.add_argument('--timeout', type=int, default=1500)
    a = ap.parse_args()
    killer = threading.Timer(a.timeout, lambda: os._exit(3))
    killer.daemon = True
    killer.start()
    from playwright.sync_api import sync_playwright
    names = [n for n in (a.only.split(',') if a.only else SCEN.keys()) if n in SCEN]
    with sync_playwright() as p:
        browser = p.chromium.launch(args=['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'])
        try:
            for r in a.r.split(','):
                for sz in a.sizes.split(','):
                    w, h = map(int, sz.split('x'))
                    mobile = w < 768 or h < 480
                    for n in names:
                        try:
                            shot(browser, a.port, r, w, h, n, SCEN[n], a.style, mobile)
                        except Exception as e:  # one bad shot does not stop the rest
                            RES.append(False)
                            print(json.dumps({'shot': f'{r}_{sz}_{n}', 'ok': False, 'errors': [str(e)[:300]]}), flush=True)
        finally:
            browser.close()
    print(f'WINTOME_SHOTS: pass={sum(RES)} fail={len(RES) - sum(RES)}', flush=True)


if __name__ == '__main__':
    main()
