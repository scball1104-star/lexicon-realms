"""Edit HUD (hudmove): real drags, resizes, a reload, and a moved ability button pressed, on a PC and a phone.

    python qa/ui/hudmove_input.py --port 9230 [--out DIR] [--only pc,pc_pixel,phone,phone_pixel] [--r 3d]

Each case opens Settings, presses Edit HUD, drags the skill bar and other pieces, resizes one by its corner and one with
+, checks that the world got no press meanwhile, presses Done, reloads the page, finds the pieces where they were left,
casts from a moved slot, resizes the window (PC) or turns the phone, and resets all. Shots go to --out. One JSON line per
check, then HUDMOVE_INPUT: pass=<n> fail=<n>. Every wait is bounded.
"""
import argparse, json, os, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
BOOT_MS = 90000
UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36'
TO_CSS = '''const R = window.__realms, l = R.renderer.layout, c = document.getElementById('game'), b = c.getBoundingClientRect();
  const css = (r) => ({ x: b.left + (l.ox + r.x * l.base) * b.width / c.width, y: b.top + (l.oy + r.y * l.base) * b.height / c.height, w: r.w * l.base * b.width / c.width, h: r.h * l.base * b.height / c.height });'''
CASES = {
    'pc': dict(w=1920, h=1080, mobile=False, hud='tome', skin='lantern'),
    'pc_pixel': dict(w=1920, h=1080, mobile=False, hud='classic', skin='classic'),
    'pc_lantern': dict(w=1280, h=800, mobile=False, hud='classic', skin='lantern'),
    'phone': dict(w=844, h=390, mobile=True, hud='tome', skin='lantern'),
    'phone_pixel': dict(w=844, h=390, mobile=True, hud='classic', skin='lantern'),
}
results = []


class Case:
    def __init__(self, browser, name, a):
        c = CASES[name]
        self.name, self.c, self.a, self.touch = name, c, a, c['mobile']
        kw = dict(viewport={'width': c['w'], 'height': c['h']}, device_scale_factor=3 if self.touch else 1)
        if self.touch:
            kw.update(is_mobile=True, has_touch=True, user_agent=UA)
        self.ctx = browser.new_context(**kw)
        self.page = self.ctx.new_page()
        self.errs = []
        self.page.on('pageerror', lambda e: self.errs.append(str(e)))
        self.cdp = self.ctx.new_cdp_session(self.page) if self.touch else None

    def boot(self):
        p = self.page
        p.goto(f"http://127.0.0.1:{self.a.port}/index.html?skiptitle=1&dev=1&r={self.a.r}&hud={self.c['hud']}&skin={self.c['skin']}", timeout=BOOT_MS)
        p.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=BOOT_MS)
        if self.a.r == '3d':
            try:
                p.wait_for_function('window.__realms.renderer.ready === true', timeout=BOOT_MS)
            except Exception:  # noqa: BLE001
                pass
        p.evaluate('window.__realms.dev.level(20)')
        p.wait_for_timeout(1500)

    def check(self, what, ok, **extra):
        results.append(bool(ok))
        print(json.dumps({'case': self.name, 'check': what, 'ok': bool(ok), **extra}), flush=True)

    def shot(self, tag):
        self.page.screenshot(path=os.path.join(self.a.out, f'{self.name}_{tag}.png'))

    def region(self, label=None, kind=None, slot=None):
        return self.page.evaluate('([label, kind, slot]) => { ' + TO_CSS + ''' const o = (R.ui.regions || []).filter(r => r.rect && (!label || r.label === label) && (!kind || r.kind === kind) && (!slot || r.slot === slot)).pop(); return o ? css(o.rect) : null; }''', [label, kind, slot])

    def boxes(self):
        """The pieces while editing, or where the layout puts the changed ones, css px."""
        return self.page.evaluate('() => { ' + TO_CSS + ' const E = R.ui.hudEdit, B = E.on ? E.boxes : R.ui.layout().boxes || {}; return Object.fromEntries(Object.entries(B).map(([k, r]) => [k, css(r)])); }')

    def handle(self):
        return self.page.evaluate('() => { ' + TO_CSS + ' const h = R.ui.hudEdit.handleRect(); return h ? css(h) : null; }')

    def drag(self, x0, y0, x1, y1):
        p = self.page
        n = 8
        if self.touch:
            self.cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x0, 'y': y0}]})
            for i in range(1, n + 1):
                self.cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x0 + (x1 - x0) * i / n, 'y': y0 + (y1 - y0) * i / n}]})
            p.wait_for_timeout(120)
            self.cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
        else:
            p.mouse.move(x0, y0); p.mouse.down(); p.mouse.move(x1, y1, steps=n); p.wait_for_timeout(120); p.mouse.up()
        p.wait_for_timeout(250)

    def tap(self, r):
        x, y = r['x'] + r['w'] / 2, r['y'] + r['h'] / 2
        if self.touch:
            self.page.touchscreen.tap(x, y)
        else:
            self.page.mouse.click(x, y)
        self.page.wait_for_timeout(350)

    def press(self, label):
        r = self.region(label=label)
        self.check(f'{label} is there', r)
        if r:
            self.tap(r)

    def open_editor(self):
        self.page.evaluate("window.__realms.ui.isOpen('menu') || window.__realms.ui.act.toggle('menu')")
        self.page.wait_for_timeout(1000)
        if not self.region(label='opt:hudLayout:edit'):
            self.check('Edit HUD is in Settings', False)
        self.shot('settings')
        self.press('opt:hudLayout:edit')
        self.check('Edit HUD opens and Settings closes', self.page.evaluate('window.__realms.ui.hudEdit.on && !window.__realms.ui.isOpen("menu")'))

    def grab(self, pid):
        """A point of piece pid that neither the panel nor a smaller piece covers."""
        b = self.boxes()[pid]
        panel = self.page.evaluate('() => { ' + TO_CSS + " const o = R.ui.regions.find(r => r.id === 'hud_edit'); return css(o.rect); }")
        others = [q for k, q in self.boxes().items() if k != pid and q['w'] * q['h'] < b['w'] * b['h']]
        pt = None
        for fy in (0.5, 0.2, 0.8, 0.1, 0.9):
            for fx in (0.5, 0.2, 0.8, 0.05, 0.95):
                x, y = b['x'] + b['w'] * fx, b['y'] + b['h'] * fy
                if any(r['x'] - 12 <= x <= r['x'] + r['w'] + 12 and r['y'] - 12 <= y <= r['y'] + r['h'] + 12 for r in [panel, *others]):
                    continue
                pt = pt or (x, y)
        if not pt:
            self.check(f'{pid}: a free spot to grab', False)
        return pt

    def move_piece(self, pid, dx, dy):
        b, pt = self.boxes()[pid], self.grab(pid)
        if not pt:
            return
        self.drag(pt[0], pt[1], pt[0] + dx, pt[1] + dy)
        a = self.boxes()[pid]
        self.check(f'{pid} follows the drag', abs(a['x'] - b['x'] - dx) < 14 and abs(a['y'] - b['y'] - dy) < 14, moved=[round(a['x'] - b['x'], 1), round(a['y'] - b['y'], 1)], asked=[dx, dy])

    def cmds(self):
        return self.page.evaluate('window.__realms.commandLog.length')

    def run(self):
        p, t = self.page, self.touch
        self.boot()
        self.shot('0_default')
        c0 = p.evaluate('window.__realms.ui.tomeCost'); f0 = p.evaluate('window.__realms.fps()')
        me = 'JSON.stringify(((s) => [Math.round(s.x), Math.round(s.y)])(window.__realms.player()))'
        self.open_editor()
        pos0, n0 = p.evaluate(me), self.cmds()
        self.shot('1_edit')
        if t:
            pr = self.page.evaluate('() => { ' + TO_CSS + " const o = R.ui.regions.find(r => r.id === 'hud_edit'); return css(o.rect); }")
            self.drag(pr['x'] + 30, pr['y'] + 8, 42, 10)   # the panel out of the way
            self.move_piece('bar', -40, -70)
            self.move_piece('quest', -120, 0)
        else:
            self.move_piece('bar', 120, -260)
            self.move_piece('player', 60, 330)
            self.move_piece('minimap', -300, 20)
            self.move_piece('chat', 40, -160)
        else_panel = self.page.evaluate('() => { ' + TO_CSS + " const o = R.ui.regions.find(r => r.id === 'hud_edit'); return css(o.rect); }")
        if not t:
            self.drag(else_panel['x'] + 60, else_panel['y'] + 6, 1000, 8)   # the panel by its heading, to the top
        # the corner: the piece picked last grows (a press on the panel keeps the pick)
        pid = 'quest' if t else 'chat'
        b0, h = self.boxes()[pid], self.handle()
        self.check('the picked piece has a corner to pull', h)
        cx, cy = h['x'] + h['w'] / 2, h['y'] + h['h'] / 2
        sx = 1 if cx > b0['x'] + b0['w'] / 2 else -1
        sy = 1 if cy > b0['y'] + b0['h'] / 2 else -1
        self.drag(cx, cy, cx + sx * b0['w'] * 0.25, cy + sy * b0['h'] * 0.25)
        b1 = self.boxes()[pid]
        self.check(f'{pid}: the corner resizes it', 1.1 < b1['w'] / b0['w'] < 1.4, ratio=round(b1['w'] / b0['w'], 3))
        # + on the bar
        s0 = self.boxes()['bar']
        x, y = self.grab('bar') or (0, 0)
        self.drag(x, y, x, y)
        self.check('a press picks the bar', p.evaluate('window.__realms.ui.hudEdit.selected') == 'bar')
        self.press('hudedit:piece:plus'); self.press('hudedit:piece:plus')
        s1 = self.boxes()['bar']
        self.check('+ makes the bar bigger', s1['w'] > s0['w'] * 1.05, ratio=round(s1['w'] / s0['w'], 3))
        p.keyboard.down('KeyW'); p.wait_for_timeout(400); p.keyboard.up('KeyW')
        self.check('the world took no press or key', p.evaluate(me) == pos0 and self.cmds() == n0, before=pos0, after=p.evaluate(me), commands=self.cmds() - n0)
        self.shot('2_edited')
        left = self.boxes()
        self.press('hudedit:done')
        self.check('Done closes it', not p.evaluate('window.__realms.ui.hudEdit.on'))
        p.wait_for_timeout(400)
        # a reload: everything where it was left
        self.boot()
        now = self.boxes()
        far = {k: [round(now[k][i] - left[k][i], 1) for i in 'xywh'] for k in left if k in now and max(abs(now[k][i] - left[k][i]) for i in 'xywh') > 3}
        self.check('after a reload every piece is where it was left', bool(now) and not far, off=far)
        self.shot('3_reloaded')
        s = self.region(kind='slot', slot=1)
        b = now['bar']
        self.check('slot 1 is inside the moved bar', s and b['x'] - 2 <= s['x'] and s['x'] + s['w'] <= b['x'] + b['w'] + 2, slot=s, bar=b)
        m0 = p.evaluate('window.__realms.commandLog.filter(c => c[2] && c[2].t === "cast").map(c => c[2].slot).length')
        self.tap(s)
        casts = p.evaluate('window.__realms.commandLog.filter(c => c[2] && c[2].t === "cast").map(c => c[2].slot)')[m0:]
        self.check('pressing the moved slot 1 casts slot 1', 1 in casts, casts=casts)
        if not t:
            p.wait_for_timeout(1200)
            bar = 'window.__realms.hud().bar.map(s => s && (s.ability || s.item) || null)'
            q0 = p.evaluate(bar)
            s1, s3 = self.region(kind='slot', slot=1), None
            s3 = p.evaluate('() => { ' + TO_CSS + ' return css(R.ui.layout().bar[2]); }')
            self.drag(s1['x'] + s1['w'] / 2, s1['y'] + s1['h'] / 2, s3['x'] + s3['w'] / 2, s3['y'] + s3['h'] / 2)
            p.wait_for_timeout(400)
            self.check('dragging slot 1 onto slot 3 works on the moved bar', p.evaluate(bar)[2] == q0[0], before=q0, after=p.evaluate(bar))
            s2 = self.region(kind='slot', slot=2)
            if s2:
                p.mouse.move(s2['x'] + s2['w'] / 2, s2['y'] + s2['h'] / 2); p.wait_for_timeout(500); self.shot('4_tooltip'); p.mouse.move(5, 5)
            mm = self.region(kind='minimap'); self.tap(mm)
            self.check('the moved minimap opens the map', p.evaluate('window.__realms.ui.isOpen("map")')); self.shot('5_map')
            p.evaluate('window.__realms.ui.act.close("map")')
            p.set_viewport_size({'width': 1280, 'height': 720})
        else:
            # the joystick still walks (left half, clear of the pieces)
            a0 = p.evaluate(me)
            self.cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': 100, 'y': 200}]})
            self.cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': 100, 'y': 260}]})
            p.wait_for_timeout(900); self.shot('4_joystick')
            self.cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
            p.wait_for_timeout(200)
            self.check('the joystick walks the hero', p.evaluate(me) != a0, before=a0, after=p.evaluate(me))
            p.set_viewport_size({'width': 390, 'height': 844})
        p.wait_for_timeout(1200)
        vw, vh = p.viewport_size['width'], p.viewport_size['height']
        off = {k: [round(v) for v in r.values()] for k, r in self.boxes().items() if r['x'] < -1.5 or r['y'] < -1.5 or r['x'] + r['w'] > vw + 1.5 or r['y'] + r['h'] > vh + 1.5}
        moved = p.evaluate('Object.keys(window.__realms.ui.layout().xf || {})')
        self.check('another window size (or the phone turned) keeps every changed piece on the screen', not {k: v for k, v in off.items() if k in moved}, off=off, moved=moved)
        self.shot('6_other_size')
        p.set_viewport_size({'width': self.c['w'], 'height': self.c['h']}); p.wait_for_timeout(1000)
        c1 = p.evaluate('window.__realms.ui.tomeCost'); f1 = p.evaluate('window.__realms.fps()')
        print(json.dumps({'case': self.name, 'tome_ms_default': c0 and c0['avgMs'], 'tome_ms_moved': c1 and c1['avgMs'], 'fps_default': f0, 'fps_moved': f1}), flush=True)
        # Whole HUD, Cancel, then Reset all
        self.open_editor(); self.press('hudedit:all:plus'); self.press('hudedit:all:plus'); self.shot('7_whole'); self.press('hudedit:cancel')
        self.check('Cancel keeps the size as it was', p.evaluate('Object.values(window.__realms.ui.options.hudLayout).every(q => q === 1 || q.all === 1)'))
        self.open_editor(); self.press('hudedit:all:reset')
        if t:
            self.press('hudedit:done')
        else:
            p.keyboard.press('Escape'); p.wait_for_timeout(300)
        self.check('Reset all is the designed layout again', p.evaluate('window.__realms.ui.options.hudLayout === null && !window.__realms.ui.layout().custom && !window.__realms.ui.hudEdit.on'))
        self.shot('8_reset')
        self.check('no page errors', not self.errs, errors=self.errs[:3])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=9230)
    ap.add_argument('--out', default=os.path.join(ROOT, 'qa', 'out', 'hudmove'))
    ap.add_argument('--only', default=','.join(CASES))
    ap.add_argument('--r', default='3d')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=['--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        try:
            for name in a.only.split(','):
                c = Case(browser, name, a)
                try:
                    c.run()
                except Exception:  # noqa: BLE001
                    import traceback
                    c.check('crashed', False, error=traceback.format_exc()[-900:]); c.shot('crash')
                finally:
                    c.ctx.close()
        finally:
            browser.close()
    ok = sum(results)
    print(f'HUDMOVE_INPUT: pass={ok} fail={len(results) - ok}', flush=True)
    sys.exit(0 if ok == len(results) else 1)


if __name__ == '__main__':
    main()
