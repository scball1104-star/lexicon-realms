"""The world map in a real browser (BACKLOG 176, src/ui/mapmove.js): drag, wheel, pinch, buttons, Find me, lost pointers.

    python tools/dev/serve.py --port 9199            (in another shell; stop it by PID)
    timeout 900 python qa/ui/mapmove_shots.py --port 9199 [--out <dir>] [--only desk,tall,wide,classic,second]

One browser, one page at a time. Real mouse on the desktop page, real touches (CDP) on the phone pages. Ends with
MAPMOVE_SHOTS: pass=<n> fail=<n>.
"""
import argparse, json, os, sys
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36'
SMALL = ('millrace', 64, 44)      # the smallest outdoor zone; a cave's page is opened from there (no dungeon run needed)
CAVE = "() => { __realms.ui.state.mapZone = 'smugglers_cut'; }"
BIG = ('larchhill', 400, 300)
res = {'pass': 0, 'fail': 0}


def check(ok, what):
    res['pass' if ok else 'fail'] += 1
    print(('  ok   ' if ok else '  FAIL ') + what, flush=True)


RECT = '''(label) => { const R = __realms, r = [...R.ui.regions].reverse().find((o) => o.label === label || o.kind === label); if (!r) return null;
  const l = R.renderer.layout, d = devicePixelRatio || 1, b = l.base / d; return [l.ox / d + r.rect.x * b, l.oy / d + r.rect.y * b, r.rect.w * b, r.rect.h * b]; }'''
VIEW = '''() => { const s = __realms.ui.state, c = s.mapCenter || {}; return { ...s.mapView, x: c.x, y: c.y, me: c.me, open: s.open.has('map'), shown: s.mapShown }; }'''


class Page:
    def __init__(self, browser, w, h, touch, zone, port, extra=''):
        kw = dict(viewport={'width': w, 'height': h}, device_scale_factor=2 if touch else 1)
        if touch:
            kw.update(is_mobile=True, has_touch=True, user_agent=UA)
        self.ctx = browser.new_context(**kw)
        self.p = self.ctx.new_page()
        self.err = []
        self.p.on('pageerror', lambda e: self.err.append(str(e)))
        self.p.on('console', lambda m: self.err.append(m.text) if m.type == 'error' and 'touchcancel' not in m.text else None)
        z = f'&zone={zone[0]}&x={zone[1]}&y={zone[2]}' if zone else ''
        self.p.goto(f'http://127.0.0.1:{port}/index.html?skiptitle=1&dev=1&r=2d&name=Ash&cls=wayfinder{z}{extra}', timeout=60000)
        self.p.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=60000)
        self.p.wait_for_timeout(1200)
        self.touch = touch
        self.cdp = self.ctx.new_cdp_session(self.p) if touch else None

    def ev(self, js, arg=None):
        return self.p.evaluate(js, arg) if arg is not None else self.p.evaluate(js)

    def open_map(self):
        self.ev("() => { if (__realms.ui.isOpen('map')) __realms.ui.act.toggle('map'); }")
        self.p.wait_for_timeout(80)
        self.ev("() => __realms.ui.act.toggle('map')")
        self.settle()

    def settle(self, ms=1500):
        self.p.wait_for_timeout(120)
        try:
            self.p.wait_for_function('() => { const s = __realms.ui.mapPass.art.stats(); return !s.queued && !s.busy; }', timeout=15000)
        except Exception:  # noqa: BLE001
            print('  note: bakes still queued', flush=True)
        self.p.wait_for_timeout(120)

    def view(self):
        return self.ev(VIEW)

    def rect(self, label):
        return self.ev(RECT, label)

    def mid(self, label, fx=0.5, fy=0.5):
        r = self.rect(label)
        return (r[0] + r[2] * fx, r[1] + r[3] * fy)

    def touches(self, kind, pts):
        self.cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': x, 'y': y, 'id': i} for i, (x, y) in enumerate(pts)]})

    def swipe(self, a, b, n=12, end=True):
        self.touches('touchStart', [a])
        for i in range(1, n + 1):
            self.touches('touchMove', [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)])
            self.p.wait_for_timeout(16)
        if end:
            self.touches('touchEnd', [])
        self.p.wait_for_timeout(60)

    def drag(self, a, b, n=12, up=True):
        m = self.p.mouse
        m.move(*a); m.down()
        for i in range(1, n + 1):
            m.move(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)
            self.p.wait_for_timeout(16)
        if up:
            m.up()
        self.p.wait_for_timeout(60)

    def tap(self, label):
        x, y = self.mid(label, 0.5, 0.25 if label.startswith('map_zone') else 0.5)
        if self.touch:
            self.touches('touchStart', [(x, y)]); self.touches('touchEnd', [])
        else:
            self.p.mouse.click(x, y)
        self.p.wait_for_timeout(100)

    def shot(self, out, name):
        self.p.screenshot(path=os.path.join(out, name + '.png'))

    def close(self, what):
        check(not self.err, f'{what}: no page errors {self.err[:3]}')
        self.ctx.close()


def common(P, tag, out):
    """Zoom, drag, clamp, Find me, reopen: the same on mouse and touch."""
    pull = P.swipe if P.touch else P.drag
    P.open_map(); P.shot(out, f'{tag}_1_open')
    v0 = P.view()
    check(v0['open'] and not v0['whole'] and v0['me'], f'{tag}: opens zoomed on you ({v0})')
    pull(P.mid('map_pan', 0.6, 0.6), P.mid('map_pan', 0.35, 0.4)); v1 = P.view()
    r = P.rect('map_pan')
    check(v1['x'] > v0['x'] + 5 and v1['y'] > v0['y'] + 0.5 and not v1['me'], f"{tag}: drag moves the map ({v0['x']:.0f},{v0['y']:.0f} to {v1['x']:.0f},{v1['y']:.0f})")
    P.settle(); P.shot(out, f'{tag}_2_dragged')
    for _ in range(14):
        pull(P.mid('map_pan', 0.25, 0.3), P.mid('map_pan', 0.8, 0.8), n=3)
        if P.view()['sx'] == 0 and P.view()['sy'] == 0: break
    for _ in range(4): P.tap('map_out')
    v2 = P.view(); P.settle(); P.shot(out, f'{tag}_3_out')
    check(v2['sx'] >= -400 and v2['ppt'] < v1['ppt'], f'{tag}: - zooms out ({v2["ppt"]:.2f})')
    P.tap('map_me'); v3 = P.view()
    check(abs(v3['x'] - v0['x']) < 2 and abs(v3['y'] - v0['y']) < 2 and v3['me'], f'{tag}: Find me comes back to you')
    P.tap('map_in'); P.tap('map_in'); P.settle(); P.shot(out, f'{tag}_4_in')
    check(P.view()['ppt'] > v3['ppt'], f'{tag}: + zooms in')
    # a drag that starts on the picker name or a button end: nothing is pressed by the drag
    shown = P.view()['shown']
    pull(P.mid('map_pan', 0.5, 0.3), P.mid('map_zone:next'), n=8)
    check(P.view()['shown'] == shown and P.view()['open'], f'{tag}: a drag let go on the zone picker does not press it')
    P.tap('map_zone:next'); check(P.view()['shown'] != shown, f'{tag}: a tap on the picker still works')
    P.tap('map_me'); check(P.view()['shown'] == shown and P.view()['me'], f"{tag}: Find me from another zone's page")
    P.open_map(); v5 = P.view()
    check(v5['me'] and abs(v5['ppt'] - v0['ppt']) < 0.01 and not v5['whole'], f'{tag}: reopening opens on your area again')
    # closed mid-drag
    if P.touch: P.swipe(P.mid('map_pan', 0.5, 0.5), P.mid('map_pan', 0.4, 0.4), end=False)
    else: P.drag(P.mid('map_pan', 0.5, 0.5), P.mid('map_pan', 0.4, 0.4), up=False)
    P.ev("() => __realms.ui.act.toggle('map')"); P.p.wait_for_timeout(80)
    if P.touch: P.touches('touchCancel', [])
    else: P.p.mouse.up()
    P.open_map(); a = P.view()
    if not P.touch: P.p.mouse.move(400, 400); P.p.mouse.move(500, 450)
    P.p.wait_for_timeout(60); b = P.view()
    check(a['x'] == b['x'] and b['me'], f'{tag}: closed mid-drag, nothing sticks')


def frames(P, tag):
    """The map pass's cost a frame: still, then while it is moved every frame."""
    js = '''async (move) => { const R = __realms, s = R.ui.state, c = R.ui.mapPass; const t = []; const w = [];
      for (let i = 0; i < 90; i++) { if (move) s.mapCenter = { ...s.mapCenter, x: s.mapCenter.x + (i % 60 < 30 ? 0.7 : -0.7), me: false };
        await new Promise((r) => requestAnimationFrame(r)); await new Promise((r) => setTimeout(r, 0)); t.push(c.cost.lastMs); }
      t.sort((a, b) => a - b); return { med: t[45], p95: t[85], max: t[89], baked: c.art.stats().baked }; }'''
    P.open_map()
    print(f'  {tag} still', json.dumps(P.ev(js, False)), flush=True)
    print(f'  {tag} moving', json.dumps(P.ev(js, True)), flush=True)


def desk(br, port, out):
    P = Page(br, 1280, 800, False, None, port); common(P, 'desk_world', out); frames(P, 'world'); P.close('desk world')
    P = Page(br, 1280, 800, False, BIG, port); common(P, 'desk_big', out); frames(P, 'larchhill')
    P.open_map(); v = P.view()
    x, y = P.mid('map_pan', 0.2, 0.3); P.p.mouse.move(x, y)
    tile = lambda q, r: (q['sx'] + (x - r[0]) / (r[2] / P.ev('() => __realms.ui.state.mapGeo.area.w'))) / q['ppt']
    t0 = tile(v, P.rect('map_pan')); P.p.mouse.wheel(0, -100); P.p.wait_for_timeout(100); v1 = P.view()
    check(v1['ppt'] > v['ppt'] and abs(tile(v1, P.rect('map_pan')) - t0) < 0.6, f"wheel zooms around the pointer (tile {t0:.1f} stays)")
    for _ in range(10): P.p.mouse.wheel(0, 100); P.p.wait_for_timeout(40)
    check(P.view()['whole'], 'wheel out ends on the whole zone'); P.settle(); P.shot(out, 'desk_big_5_whole')
    b = P.rect('map_pan'); a0 = P.ev('() => ({...__realms.ui.state.winOff.map})')
    w = P.ev("() => { const R = __realms, r = R.ui.regions.find((o) => o.kind === 'window' && o.id === 'map').rect, l = R.renderer.layout; return [l.ox + (r.x + 110) * l.base, l.oy + (r.y + 8) * l.base]; }")
    P.drag(tuple(w), (w[0] - 90, w[1] + 60)); P.shot(out, 'desk_big_6_window_moved')
    check(P.rect('map_pan')[0] < b[0] - 60 and P.rect('map_pan')[1] > b[1] + 40, 'the window moves by its title bar')
    P.drag((w[0] - 90, w[1] + 60), (2, 799)); r = P.rect('map_pan')
    check(P.rect('map_zone:next') is not None and r[1] < 800, 'the window cannot be lost off the screen'); P.shot(out, 'desk_big_7_window_corner')
    P.open_map(); check(abs(P.rect('map_pan')[0] - b[0]) < 2, 'reopened, the window is back in its place')
    P.close('desk big')
    P = Page(br, 1280, 800, False, SMALL, port); P.open_map(); P.shot(out, 'desk_small_0_millrace'); check(P.view()['whole'], 'a small zone opens whole'); P.ev(CAVE); P.settle(); P.shot(out, 'desk_small_1_open'); v = P.view()
    check(v['whole'], 'a small cave opens whole, as before'); P.tap('map_in'); P.tap('map_in'); v = P.view()
    P.drag(P.mid('map_pan', 0.5, 0.5), P.mid('map_pan', 0.3, 0.3)); v1 = P.view(); P.settle(); P.shot(out, 'desk_small_2_in_dragged')
    check(not v1['whole'] and (v1['sx'], v1['sy']) != (v['sx'], v['sy']), 'a small cave zooms in and drags'); P.close('desk small')


def phone(br, port, out, w, h, tag):
    P = Page(br, w, h, True, BIG, port); common(P, tag, out)
    v = P.view(); c = P.mid('map_pan')
    P.touches('touchStart', [(c[0] - 30, c[1]), (c[0] + 30, c[1])])
    for i in range(1, 11):
        P.touches('touchMove', [(c[0] - 30 - i * 4, c[1]), (c[0] + 30 + i * 4, c[1])]); P.p.wait_for_timeout(16)
    P.touches('touchEnd', []); P.p.wait_for_timeout(80); v1 = P.view()
    check(1.8 < v1['ppt'] / v['ppt'] < 2.8 or v1['ppt'] >= 6, f"{tag}: pinch zooms in ({v['ppt']:.2f} to {v1['ppt']:.2f})")
    check(abs(v1['x'] - v['x']) < 4, f'{tag}: the pinch stays put'); P.settle(); P.shot(out, f'{tag}_5_pinched'); P.close(tag)
    P = Page(br, w, h, True, SMALL, port); P.open_map(); P.ev(CAVE); P.settle(); P.tap('map_in'); P.tap('map_in'); P.settle(); P.shot(out, f'{tag}_6_small'); P.close(tag + ' small')


def classic(br, port, out):
    P = Page(br, 1280, 800, False, BIG, port, '&skin=classic')
    P.open_map(); v = P.view(); P.shot(out, 'classic_1_open')
    check(v['whole'], 'Classic opens on the whole zone, as before')
    P.drag(P.mid('map_pan', 0.5, 0.5), P.mid('map_pan', 0.3, 0.3)); P.shot(out, 'classic_2_whole_hint')
    for _ in range(4): P.tap('map_in')
    P.drag(P.mid('map_pan', 0.5, 0.5), P.mid('map_pan', 0.3, 0.3)); P.shot(out, 'classic_3_in_dragged'); v1 = P.view()
    check(not v1['whole'], 'Classic zooms in and drags'); P.tap('map_me'); P.shot(out, 'classic_4_me')
    check(P.view()['me'], 'Classic: Find me'); P.close('classic')


def second(br, port, out):
    # the phone's second screen (second_ui.js), switched on by hand: the same map, shrunk to fit beside the tab rail
    for w, h, tag in ((844, 390, 'second_wide'), (667, 375, 'second_se'), (390, 844, 'second_tall')):
        P = Page(br, w, h, True, BIG, port)
        P.ev("() => { const S = __realms.ui.second.state; S.on = true; S.status = 'paired'; S.tab = 'map'; }"); P.settle(); P.shot(out, f'{tag}_1')
        a = P.view(); P.swipe(P.mid('map_pan', 0.6, 0.6), P.mid('map_pan', 0.3, 0.4)); b = P.view(); P.settle(); P.shot(out, f'{tag}_2_dragged')
        check(b['x'] > a['x'] + 5 and not b['me'], f'{tag}: the second screen map drags')
        # changing tab with the finger down, then back: nothing sticks
        P.swipe(P.mid('map_pan', 0.5, 0.5), P.mid('map_pan', 0.4, 0.4), end=False); P.ev("() => { __realms.ui.second.state.tab = 'quests'; }"); P.p.wait_for_timeout(100); P.touches('touchCancel', [])
        P.ev("() => { __realms.ui.second.state.tab = 'map'; }"); P.p.wait_for_timeout(150); c = P.view(); P.p.wait_for_timeout(200)
        check(P.view()['x'] == c['x'], f'{tag}: a tab change mid-drag leaves nothing stuck'); P.tap('map_me'); check(P.view()['me'], f'{tag}: Find me'); P.close(tag)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', default='9199'); ap.add_argument('--out', default=os.path.join(ROOT, 'qa', 'out', 'mapmove')); ap.add_argument('--only', default='desk,tall,wide,classic,second')
    a = ap.parse_args(); os.makedirs(a.out, exist_ok=True)
    runs = {'desk': lambda b: desk(b, a.port, a.out), 'tall': lambda b: phone(b, a.port, a.out, 390, 844, 'tall'), 'wide': lambda b: phone(b, a.port, a.out, 844, 390, 'wide')}
    runs['second'] = lambda b: second(b, a.port, a.out)
    runs['classic'] = lambda b: classic(b, a.port, a.out)
    with sync_playwright() as pw:
        br = pw.chromium.launch()
        try:
            for k in a.only.split(','):
                try: runs[k](br)
                except Exception as e:  # noqa: BLE001
                    check(False, f'{k} stopped: {str(e)[:400]}')
        finally:
            br.close()
    print(f"MAPMOVE_SHOTS: pass={res['pass']} fail={res['fail']}", flush=True)
    sys.exit(1 if res['fail'] else 0)


if __name__ == '__main__':
    main()
