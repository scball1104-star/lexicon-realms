"""Minimap zoom (minizoom, BACKLOG row 230): real clicks, taps and the wheel on the minimap's + and -, on PCs and phones.

    python qa/ui/minizoom_shots.py --port 9268 [--out DIR] [--only pc,pc_lantern,...] [--r 3d]

Each case boots into play, shoots the minimap at today's zoom, presses + to the closest stop and - to the widest (a real
mouse click or touch tap on the target's centre), checks the stop is saved on the device and comes back after a reload,
that the camera did not zoom, that the targets sit inside the minimap box and under no other button, and that the map
pass stops baking once a stop's view is ready. On a PC the wheel over the map is tried too; on an upright phone the
menu tray is opened. One case moves and resizes the map (hudmove) first. Shots go to --out. One JSON line per check,
then MINIZOOM_SHOTS: pass=<n> fail=<n>. Every wait is bounded; the browser is closed in a finally.
"""
import argparse, json, os, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
BOOT_MS = 90000
UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36'
TO_CSS = '''const R = window.__realms, l = R.renderer.layout, c = document.getElementById('game'), b = c.getBoundingClientRect();
  const css = (r) => ({ x: b.left + (l.ox + r.x * l.base) * b.width / c.width, y: b.top + (l.oy + r.y * l.base) * b.height / c.height, w: r.w * l.base * b.width / c.width, h: r.h * l.base * b.height / c.height });'''
OPT = 'lexicon_realms.options'
CASES = {
    'pc': dict(w=1920, h=1080, mobile=False, hud='tome', skin='lantern', prof='pc'),
    'pc_lantern': dict(w=1280, h=800, mobile=False, hud='classic', skin='lantern', prof='pc_pixel'),
    'pc_classic': dict(w=1920, h=1080, mobile=False, hud='classic', skin='classic', prof='pc_pixel'),
    'phone_port': dict(w=390, h=844, mobile=True, hud='tome', skin='lantern', prof='phone'),
    'phone_land': dict(w=844, h=390, mobile=True, hud='tome', skin='lantern', prof='phone'),
    'phone_pixel_port': dict(w=390, h=844, mobile=True, hud='classic', skin='lantern', prof='phone_pixel'),
    'phone_pixel_land': dict(w=844, h=390, mobile=True, hud='classic', skin='lantern', prof='phone_pixel'),
    # the map moved to the left middle and grown 130% (hudmove), its targets must go with it
    'pc_moved': dict(w=1920, h=1080, mobile=False, hud='tome', skin='lantern', prof='pc', move=dict(s=1.3, h='l', v='m', x=420, y=0)),
    'phone_moved': dict(w=390, h=844, mobile=True, hud='tome', skin='lantern', prof='phone', move=dict(s=0.8, h='l', v='m', x=40, y=40)),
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

    def url(self):
        return f"http://127.0.0.1:{self.a.port}/index.html?skiptitle=1&dev=1&r={self.a.r}&hud={self.c['hud']}&skin={self.c['skin']}"

    def boot(self, first=True):
        p = self.page
        if first:
            p.goto(self.url(), timeout=BOOT_MS)
        else:
            p.reload(timeout=BOOT_MS)
        p.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=BOOT_MS)
        if self.a.r == '3d':
            try:
                p.wait_for_function('window.__realms.renderer.ready === true', timeout=BOOT_MS)
            except Exception:  # noqa: BLE001
                pass
        if first:
            p.evaluate('window.__realms.dev && window.__realms.dev.level(20)')
        p.wait_for_function('(window.__realms.ui.regions || []).some(r => r.label === "minizoom:in")', timeout=30000)
        p.wait_for_timeout(1500)

    def check(self, what, ok, **extra):
        results.append(bool(ok))
        print(json.dumps({'case': self.name, 'check': what, 'ok': bool(ok), **extra}), flush=True)

    def shot(self, tag):
        self.page.screenshot(path=os.path.join(self.a.out, f'{self.name}_{tag}.png'))

    def region(self, label=None, kind=None):
        return self.page.evaluate('([label, kind]) => { ' + TO_CSS + ''' const o = (R.ui.regions || []).filter(r => r.rect && (!label || r.label === label) && (!kind || r.kind === kind)).pop(); return o ? { ...css(o.rect), tip: o.tip || null } : null; }''', [label, kind])

    def saved(self):
        return self.page.evaluate(f'() => {{ try {{ return JSON.parse(localStorage.getItem("{OPT}") || "{{}}").miniZoom ?? null; }} catch (e) {{ return "bad"; }} }}')

    def press(self, label):
        r = self.region(label)
        if not r:
            return None
        x, y = r['x'] + r['w'] / 2, r['y'] + r['h'] / 2
        if self.touch:
            self.page.touchscreen.tap(x, y)
        else:
            self.page.mouse.click(x, y)
        self.page.wait_for_timeout(350)
        return r

    def overlaps(self):
        """Other pressable regions under the zoom targets (css px), and whether the targets sit in the map's box."""
        return self.page.evaluate('() => { ' + TO_CSS + ''' const regs = R.ui.regions || [], L = R.ui.layout(), z = regs.filter(r => r.miniZoom);
          const hit = (a, b) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
          const skip = new Set(['minimap', 'window', 'xp', 'scroll']);
          const under = [];
          for (const t of z) for (const o of regs) if (o !== t && !o.miniZoom && !skip.has(o.kind) && o.rect && hit(t.rect, o.rect)) under.push(o.label || o.kind);
          const mb = (L.boxes && L.boxes.minimap) || null, mm = L.minimap;
          return { under, rects: z.map(r => r.rect), box: mb, minimap: mm, css: z.map(r => css(r.rect)) }; }''')

    def pass_stats(self):
        return self.page.evaluate('() => { const p = window.__realms.ui.mapPass; if (!p || !p.art) return null; const s = p.art.stats(); return { baked: s.baked, chunks: s.chunks, cost: p.cost }; }')

    def run(self):
        p, c = self.page, self.c
        if c.get('move'):
            p.goto(self.url(), timeout=BOOT_MS)
            p.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=BOOT_MS)
            p.evaluate('([k, prof, e]) => { const o = JSON.parse(localStorage.getItem(k) || "{}"); o.v = 1; o.hudLayout = { v: 1, [prof]: { all: 1, p: { minimap: e } } }; localStorage.setItem(k, JSON.stringify(o)); }', [OPT, c['prof'], c['move']])
            self.boot(first=False)
            p.evaluate('window.__realms.dev && window.__realms.dev.level(20)')
        else:
            self.boot()
        self.check('boots with no page error', not self.errs, errs=self.errs[:3])
        self.check('an old device (no miniZoom saved) draws today\'s zoom', (self.region('minizoom:in') or {}).get('tip', {}).get('sub', '').startswith('Minimap 1x'), tip=(self.region('minizoom:in') or {}).get('tip'))
        o = self.overlaps()
        inside = all(r['x'] >= o['box']['x'] - 0.6 and r['y'] >= o['box']['y'] - 0.6 and r['x'] + r['w'] <= o['box']['x'] + o['box']['w'] + 0.6 and r['y'] + r['h'] <= o['box']['y'] + o['box']['h'] + 0.6 for r in o['rects']) if o['box'] else True
        self.check('targets inside the minimap box, under no other button', inside and not o['under'], under=o['under'], css=[{k: round(v, 1) for k, v in r.items()} for r in o['css']])
        if self.touch:
            self.check('targets at least 44 css px', all(r['w'] >= 43.5 and r['h'] >= 43.5 for r in o['css']) or bool(c.get('move')), css=[round(r['w'], 1) for r in o['css']])
        self.shot('a_default')
        cam0 = p.evaluate('window.__realms.zoomTarget ? window.__realms.zoomTarget() : null')
        for _ in range(3):
            self.press('minizoom:in')
        self.check('+ to the closest stop, saved on the device', self.saved() == 2, saved=self.saved())
        p.wait_for_timeout(1500)
        self.shot('b_max')
        st = self.pass_stats()
        if st:
            b0 = st['baked']; p.wait_for_timeout(2000); st2 = self.pass_stats()
            self.check('zoom 2: no baking once the view is ready', st2['baked'] == b0, baked=[b0, st2['baked']], chunks=st2['chunks'], cost=st2['cost'])
        for _ in range(5):
            self.press('minizoom:out')
        self.check('- to the widest stop, saved', self.saved() == 0.5, saved=self.saved())
        p.wait_for_timeout(1500)
        self.shot('c_min')
        st = self.pass_stats()
        if st:
            b0 = st['baked']; p.wait_for_timeout(2000); st2 = self.pass_stats()
            self.check('zoom 0.5: no baking once the view is ready', st2['baked'] == b0, baked=[b0, st2['baked']], chunks=st2['chunks'], cost=st2['cost'])
        self.check('the camera did not zoom', p.evaluate('window.__realms.zoomTarget ? window.__realms.zoomTarget() : null') == cam0)
        if not self.touch:
            m = self.region(kind='minimap')
            p.mouse.move(m['x'] + m['w'] * 0.6, m['y'] + m['h'] * 0.6)
            p.mouse.wheel(0, -120); p.wait_for_timeout(500)
            self.check('the wheel over the map zooms in one stop, the camera stays', self.saved() == 0.75 and p.evaluate('window.__realms.zoomTarget ? window.__realms.zoomTarget() : null') == cam0, saved=self.saved())
            p.mouse.wheel(0, 120); p.wait_for_timeout(500)
            self.check('and out again', self.saved() == 0.5, saved=self.saved())
            p.mouse.move(m['x'] + m['w'] * 0.6, m['y'] + m['h'] * 0.6); p.wait_for_timeout(600)
        self.boot(first=False)
        self.check('the stop comes back after a reload', self.saved() == 0.5 and (self.region('minizoom:in') or {}).get('tip', {}).get('sub', '').startswith('Minimap 0.5x'), tip=(self.region('minizoom:in') or {}).get('tip'))
        if self.touch and c['w'] < c['h']:
            tray = self.region(kind='menu_tray') or self.region(label='tray')
            if tray:
                x, y = tray['x'] + tray['w'] / 2, tray['y'] + tray['h'] / 2
                p.touchscreen.tap(x, y); p.wait_for_timeout(500)
                o = self.overlaps()
                self.check('upright phone, menu tray open: nothing over the targets', not o['under'], under=o['under'])
                self.shot('d_tray_open')
                p.touchscreen.tap(x, y); p.wait_for_timeout(300)
        # back to today's zoom for the last shot
        self.press('minizoom:in'); self.press('minizoom:in')
        self.check('back to 1', self.saved() == 1, saved=self.saved())
        self.shot('e_back_to_1')
        self.check('no page error over the run', not self.errs, errs=self.errs[:3])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=9268)
    ap.add_argument('--out', default=os.path.join(ROOT, 'qa', 'out', 'minizoom'))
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
                except Exception as e:  # noqa: BLE001
                    c.check('ran to the end', False, error=str(e)[:300])
                    try:
                        c.shot('z_error')
                    except Exception:  # noqa: BLE001
                        pass
                finally:
                    c.ctx.close()
        finally:
            browser.close()
    print(f'MINIZOOM_SHOTS: pass={sum(results)} fail={len(results) - sum(results)}', flush=True)
    sys.exit(0 if results and all(results) else 1)


if __name__ == '__main__':
    main()
