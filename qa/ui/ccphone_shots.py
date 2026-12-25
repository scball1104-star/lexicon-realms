"""New Character on a phone in landscape with a notch (ccphone, BACKLOG 233, Scott 2026-12-24: "Can't see on the left").

    python qa/ui/ccphone_shots.py --port 9288 --out <dir> [--tag before|after] [--r 3d|2d]

Opens the game at each size (iPhone 12/13/14 844x390, Pro Max 932x430, SE 667x375, each with the notch's safe inset
of 47 css px on the left, then on the right; portrait 390x844; desktop 1280x720), goes to New Character, Class tab,
Warden, and checks from the UI's own hit regions (css px):
  - no class button, tab, button or field starts left of the left inset or ends right of the right inset
  - the Training range button does not overlap the class name over the stage
Desktop Chrome has no notch, so the inset is set on the page's own probe (index.html #safe, which main.js fit() reads
for env(safe-area-inset-*)). Prints one JSON line per size and CCPHONE_SHOTS: <pass>/<total> <dir>.
"""
import argparse, json, os, threading
from playwright.sync_api import sync_playwright

GPU = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']
UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
# name, css w, h, dpr, mobile, inset (l, t, r, b) css px
SIZES = [
    ('844x390_notchL', 844, 390, 3, True, (47, 0, 0, 21)),
    ('844x390_notchR', 844, 390, 3, True, (0, 0, 47, 21)),
    ('844x390_both', 844, 390, 3, True, (47, 0, 47, 21)),
    ('932x430_notchL', 932, 430, 3, True, (59, 0, 0, 21)),
    ('932x430_notchR', 932, 430, 3, True, (0, 0, 59, 21)),
    ('667x375_notchL', 667, 375, 2, True, (47, 0, 0, 0)),
    ('667x375_notchR', 667, 375, 2, True, (0, 0, 47, 0)),
    ('390x844_portrait', 390, 844, 3, True, (0, 47, 0, 34)),
    ('1280x720_desktop', 1280, 720, 1, False, (0, 0, 0, 0)),
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=9288)
    ap.add_argument('--out', required=True)
    ap.add_argument('--tag', default='after')
    ap.add_argument('--r', default='3d')
    ap.add_argument('--only', default='')
    ap.add_argument('--site', default='', help='the game at another address (the live site, for the before shots)')
    ap.add_argument('--timeout', type=int, default=900)
    a = ap.parse_args()
    tm = threading.Timer(a.timeout, lambda: (print('CCPHONE_SHOTS: error (timeout)', flush=True), os._exit(2)))
    tm.daemon = True
    tm.start()
    os.makedirs(a.out, exist_ok=True)
    ok_n, rows = 0, []
    with sync_playwright() as pw:
        br = pw.chromium.launch(args=GPU)
        try:
            for name, w, h, dpr, mobile, ins in SIZES:
                if a.only and a.only not in name:
                    continue
                kw = dict(viewport={'width': w, 'height': h}, device_scale_factor=dpr)
                if mobile:
                    kw.update(is_mobile=True, has_touch=True, user_agent=UA)
                ctx = br.new_context(**kw)
                page = ctx.new_page()
                errors, notes = [], []
                try:
                    shoot(a, page, name, ins, errors, notes, rows)
                except Exception as e:   # one size failing still leaves the others (and the sentinel)
                    rows.append({'size': name, 'ok': False, 'errors': [str(e)[:300]]})
                    print(json.dumps(rows[-1]), flush=True)
                ok_n += bool(rows and rows[-1].get('size') == name and rows[-1].get('ok'))
                ctx.close()
        finally:
            br.close()
    with open(os.path.join(a.out, f'{a.tag}_layout.json'), 'w', encoding='utf-8', newline='\n') as f:
        json.dump(rows, f, indent=1)
    print(f'CCPHONE_SHOTS: {ok_n}/{len(rows)} {a.out}', flush=True)
    os._exit(0)


def shoot(a, page, name, ins, errors, notes, rows):
    """one size: the game, New Character on the Warden's Class tab, a still and the regions (a row into rows)"""
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto((a.site or f'http://127.0.0.1:{a.port}/') + f'index.html?r={a.r}', timeout=180000)
    page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=180000)
    page.evaluate('localStorage.clear()')
    l, t, r, b = ins
    page.add_style_tag(content=f'#safe {{ padding: {t}px {r}px {b}px {l}px !important; }}')
    page.evaluate('() => window.dispatchEvent(new Event("resize"))')
    page.evaluate('() => { const u = window.__realms.ui; const s = u.state; Object.assign(s, { mode: "create", confirm: null, err: null, name: "", cls: "warden", look: 0, start: null, app: null, lookTab: "class", yaw: 0.5 }); }')
    # the turntable hero builds in the background: wait for it (3D), then a few frames
    if a.r == '3d':
        try:
            page.wait_for_function('() => { const t = window.__realms.renderer.dev && window.__realms.renderer.dev.turntable; return !!(t && t.built > 0 && !t.building); }', timeout=120000)
        except Exception:
            notes.append('turntable not built in 120 s')
    page.wait_for_timeout(1500)
    path = os.path.join(a.out, f'{a.tag}_{name}.png')
    page.screenshot(path=path)
    m = page.evaluate('''() => {
      const R = window.__realms, l = R.renderer.layout, c = document.getElementById('game'), k = c.getBoundingClientRect().width / c.width;
      const css = (q) => ({ x: (l.ox + q.x * l.base) * k, y: (l.oy + q.y * l.base) * k, w: q.w * l.base * k, h: q.h * l.base * k });
      const regs = R.ui.regions.filter((o) => o.kind !== 'turn' && o.kind !== 'window').map((o) => ({ kind: o.kind, label: o.label || o.id || '', ...css(o.rect) }));
      return { W: innerWidth, H: innerHeight, regs, touch: R.ui.state.metrics.touch };
    }''')
    cls = [q for q in m['regs'] if q['kind'] == 'class']
    rng = [q for q in m['regs'] if q['label'] == 'Training range']
    # the class name over the stage: drawn at the stage's top left (create_screen.js createPhone); the turn
    # region is the stage
    stage = page.evaluate('''() => { const R = window.__realms, l = R.renderer.layout, c = document.getElementById('game'), k = c.getBoundingClientRect().width / c.width;
      const s = R.ui.regions.find((o) => o.kind === 'turn'); return s ? { x: (l.ox + s.rect.x * l.base) * k, y: (l.oy + s.rect.y * l.base) * k, w: s.rect.w * l.base * k, h: s.rect.h * l.base * k } : null; }''')
    left = min([q['x'] for q in m['regs']] or [0])
    right = max([q['x'] + q['w'] for q in m['regs']] or [0])
    lo = min([q['x'] for q in cls] or [0])
    fits = left >= l - 0.5 and right <= m['W'] - r + 0.5
    ok = fits and not errors
    row = {'size': name, 'ok': ok, 'inset': ins, 'touch': m['touch'], 'leftmost': round(left, 1), 'rightmost': round(right, 1), 'W': m['W'],
           'classLeft': round(lo, 1), 'range': {k: round(v, 1) for k, v in rng[0].items() if k in 'xywh'} if rng else None,
           'stage': {k: round(v, 1) for k, v in stage.items()} if stage else None, 'errors': errors[:3], 'notes': notes, 'shot': path}
    rows.append(row)
    print(json.dumps(row), flush=True)


if __name__ == '__main__':
    main()
