"""The wheel and pinch zoom of the default camera in a real browser (BACKLOG 194, src/input/zoom_ctl.js).

    python tools/dev/serve.py --port 9206            (in another shell; stop it by PID)
    timeout 900 python qa/ui/wheelzoom_shots.py --port 9206 [--out <dir>] [--only 2d,3d]

For 2D and 3D, at 1280x800 (mouse wheel) and 844x390 (phone, CDP two-finger pinch), in Willowmere and in a fight in the
valley: the zoom eases (several in-between frames), stays in 1x..2x, + and - still step, the page never scrolls or
zooms, and the wheel over chat, an open window and the world map does not move the camera. Ends with
WHEELZOOM_SHOTS: pass=<n> fail=<n>.
"""
import argparse, os, sys
from playwright.sync_api import sync_playwright

UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36'
TOWN = (166, 147)      # Willowmere (22, 21) on the one world
FIELD = (214, 150)     # the valley (14, 48): slimes near
GPU = ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11']
res = {'pass': 0, 'fail': 0}


def check(ok, what):
    res['pass' if ok else 'fail'] += 1
    print(('  ok   ' if ok else '  FAIL ') + what, flush=True)


ZOOM = '() => { const v = __realms.view; return v.zoom; }'
SAMPLE = '''(ms) => new Promise((done) => { const out = [], t0 = performance.now();
  const f = () => { out.push(__realms.view.zoom); if (performance.now() - t0 < ms) requestAnimationFrame(f); else done(out); }; requestAnimationFrame(f); })'''
WORLD_PT = '''() => { const R = __realms, W = innerWidth, H = innerHeight;
  for (const [fx, fy] of [[0.62, 0.38], [0.7, 0.3], [0.5, 0.3], [0.38, 0.4], [0.75, 0.5]]) {
    const x = W * fx, y = H * fy, p = R.ui.hudPoint(x, y);
    if (!R.ui.owns(p.x, p.y) && document.elementFromPoint(x, y) === document.getElementById('game')) return [x, y]; }
  return null; }'''
REGION_CSS = '''(kind) => { const R = __realms, r = [...R.ui.regions].reverse().find((o) => o.kind === kind || o.id === kind); if (!r) return null;
  const l = R.renderer.layout, d = devicePixelRatio || 1, b = l.base / d; return [l.ox / d + (r.rect.x + r.rect.w / 2) * b, l.oy / d + (r.rect.y + r.rect.h / 2) * b]; }'''
BURST = '''([x, y]) => { const c = document.getElementById('game');
  for (let i = 0; i < 80; i++) c.dispatchEvent(new WheelEvent('wheel', { deltaY: -3, clientX: x, clientY: y, bubbles: true, cancelable: true }));
  return [__realms.zoomTarget(), __realms.view.zoom]; }'''
FIGHT = '''() => { const R = __realms, W = R.world, e = W.get(R.playerId);
  const m = W.state.ents.filter((o) => o.kind === 'mob' && !o.dead && o.zone === e.zone).sort((a, b) => Math.hypot(a.x - e.x, a.y - e.y) - Math.hypot(b.x - e.x, b.y - e.y))[0];
  if (!m) return null; m.x = e.x + 3 * 256; m.y = e.y; W.enqueue(R.playerId, { t: 'target', id: m.id }); W.enqueue(R.playerId, { t: 'cast', slot: 1 }); return m.id; }'''


def boot(browser, r, w, h, touch, spot, port, extra=''):
    kw = dict(viewport={'width': w, 'height': h}, device_scale_factor=2 if touch else 1)
    if touch:
        kw.update(is_mobile=True, has_touch=True, user_agent=UA)
    ctx = browser.new_context(**kw)
    p = ctx.new_page()
    err = []
    p.on('pageerror', lambda e: err.append(str(e)))
    p.on('console', lambda m: err.append(m.text) if m.type == 'error' else None)
    p.goto(f'http://127.0.0.1:{port}/index.html?skiptitle=1&dev=1&r={r}&name=Ash&cls=scribe&zone=world&x={spot[0]}&y={spot[1]}&zoom=1{extra}', timeout=90000)
    p.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=90000)
    p.wait_for_timeout(2500)
    return ctx, p, err


def pinch(cdp, cx, cy, d0, d1, steps=8):
    pts = lambda d: [{'x': cx - d / 2, 'y': cy, 'id': 1}, {'x': cx + d / 2, 'y': cy, 'id': 2}]
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': pts(d0)[:1]})
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': pts(d0)})
    for i in range(1, steps + 1):
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': pts(d0 + (d1 - d0) * i / steps)})
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})


def run_one(browser, r, place, touch, port, out):
    w, h = (844, 390) if touch else (1280, 800)
    tag = f'{r}_{"phone" if touch else "desk"}_{place}'
    ctx, p, err = boot(browser, r, w, h, touch, TOWN if place == 'town' else FIELD, port)
    try:
        if place == 'fight':
            ok = False
            for _ in range(6):
                mid = p.evaluate(FIGHT)
                p.wait_for_timeout(1500)
                if mid and p.evaluate('() => !!(__realms.player() || {}).inCombat'):
                    ok = True
                    break
            check(ok, f'{tag}: in a fight')
        pt = p.evaluate(WORLD_PT)
        check(pt is not None, f'{tag}: a world point to zoom on')
        if not pt:
            return
        is3 = p.evaluate('() => !!__realms.renderer.is3d')
        check(is3 == (r == '3d'), f'{tag}: renderer is {r}')
        z0 = p.evaluate(ZOOM)
        p.screenshot(path=os.path.join(out, f'{tag}_a_before.png'))
        if not touch:
            p.mouse.move(*pt)
            p.mouse.wheel(0, -100)
            seq = p.evaluate(SAMPLE, 500)
            mids = {round(v, 4) for v in seq if v not in (1, 1.5, 2)}
            if r == '2d':
                check(seq[-1] > z0 and not mids, f'{tag}: one notch zooms in by one whole step, no easing in the frozen 2D view ({z0} -> {seq[-1]:.3f})')
            else:
                check(seq[-1] > z0 and len(mids) >= 3, f'{tag}: one notch zooms in, eased over {len(mids)} in-between frames ({z0} -> {seq[-1]:.3f})')
            for _ in range(12):
                p.mouse.wheel(0, -100); p.wait_for_timeout(40)
            p.wait_for_timeout(900)
            zin = p.evaluate(ZOOM)
            check(abs(zin - 2) < 1e-6, f'{tag}: wheel in stops at 2x, the + key\'s nearest ({zin})')
            p.screenshot(path=os.path.join(out, f'{tag}_b_in.png'))
            for _ in range(20):
                p.mouse.wheel(0, 100); p.wait_for_timeout(30)
            p.wait_for_timeout(900)
            zout = p.evaluate(ZOOM)
            check(abs(zout - 1) < 1e-6, f'{tag}: wheel out stops at 1x, the - key\'s farthest ({zout})')
            # trackpad: a burst of tiny deltas, ctrl (a trackpad pinch) included: no race, no page zoom or scroll
            lead = p.evaluate(BURST, pt)
            check(lead[0] <= (1.5 if r == '2d' else 1.24), f'{tag}: 80 trackpad events in one frame do not race: target {lead[0]:.3f}, shown {lead[1]:.3f}')
            p.wait_for_timeout(900)
            p.keyboard.down('Control'); p.mouse.wheel(0, -50); p.keyboard.up('Control')
            p.wait_for_timeout(600)
            vv = p.evaluate('() => [window.scrollX, window.scrollY, (window.visualViewport || {}).scale || 1]')
            check(vv == [0, 0, 1], f'{tag}: the page itself never scrolls or zooms {vv}')
            # keys still step
            p.evaluate('() => __realms.setZoom(1)')
            p.keyboard.press('Equal'); p.wait_for_timeout(700)
            zk = p.evaluate(ZOOM)
            p.keyboard.press('Equal'); p.wait_for_timeout(700)
            zk2 = p.evaluate(ZOOM)
            p.keyboard.press('Minus'); p.wait_for_timeout(700)
            check([zk, zk2, p.evaluate(ZOOM)] == [1.5, 2, 1.5], f'{tag}: + + - still step 1.5, 2, 1.5')
            # the wheel over chat, an open window and the map does not move the camera
            zc = p.evaluate(ZOOM)
            chat = p.evaluate(REGION_CSS, 'chat')
            if chat:
                s0 = p.evaluate('() => __realms.ui.state.chatScroll')
                p.mouse.move(*chat); p.mouse.wheel(0, -100); p.wait_for_timeout(400)
                check(p.evaluate(ZOOM) == zc, f'{tag}: wheel over chat leaves the camera ({s0} -> {p.evaluate("() => __realms.ui.state.chatScroll")})')
            p.evaluate("() => __realms.ui.act.toggle('map')"); p.wait_for_timeout(800)
            mp = p.evaluate(REGION_CSS, 'map_pan')
            if mp:
                m0 = p.evaluate('() => JSON.stringify(__realms.ui.state.mapView || null)')
                p.mouse.move(*mp); p.mouse.wheel(0, -100); p.wait_for_timeout(500)
                check(p.evaluate(ZOOM) == zc and p.evaluate('() => JSON.stringify(__realms.ui.state.mapView || null)') != m0, f'{tag}: wheel over the map zooms the map, not the camera')
                p.screenshot(path=os.path.join(out, f'{tag}_c_map.png'))
            else:
                check(False, f'{tag}: map region found')
            p.evaluate("() => __realms.ui.act.toggle('map')"); p.wait_for_timeout(300)
            p.evaluate("() => __realms.ui.act.toggle('bags')"); p.wait_for_timeout(500)
            bg = p.evaluate(REGION_CSS, 'bags')
            if bg:
                p.mouse.move(*bg); p.mouse.wheel(0, -100); p.wait_for_timeout(400)
                check(p.evaluate(ZOOM) == zc, f'{tag}: wheel over the bags window leaves the camera')
            p.evaluate("() => __realms.ui.act.toggle('bags')"); p.wait_for_timeout(300)
            p.mouse.move(*pt); p.mouse.wheel(0, -100); p.wait_for_timeout(200)
            p.screenshot(path=os.path.join(out, f'{tag}_d_mid.png'))
        else:
            cdp = ctx.new_cdp_session(p)
            pinch(cdp, pt[0], pt[1], 80, 200)
            seq = p.evaluate(SAMPLE, 600)
            check(seq[-1] > z0, f'{tag}: two fingers spread: zoom in ({z0} -> {seq[-1]:.3f})')
            p.wait_for_timeout(600)
            p.screenshot(path=os.path.join(out, f'{tag}_b_in.png'))
            for _ in range(4):
                pinch(cdp, pt[0], pt[1], 240, 60); p.wait_for_timeout(500)
            p.wait_for_timeout(800)
            check(abs(p.evaluate(ZOOM) - 1) < 1e-6, f'{tag}: pinch in many times: stops at 1x ({p.evaluate(ZOOM)})')
            me = p.evaluate('() => { const e = __realms.player(); return [e.x, e.y]; }')
            vv = p.evaluate('() => [window.scrollX, window.scrollY, (window.visualViewport || {}).scale || 1]')
            check(vv == [0, 0, 1], f'{tag}: the page never zooms {vv}')
            p.screenshot(path=os.path.join(out, f'{tag}_c_out.png'))
        check(not err, f'{tag}: no page errors {err[:3]}')
    finally:
        ctx.close()


def horizon(browser, port, out):
    ctx, p, err = boot(browser, '3d', 1280, 800, False, TOWN, port, '&cam=horizon')
    try:
        pt = p.evaluate(WORLD_PT)
        check(pt is not None, 'horizon: a world point')
        d0 = p.evaluate('() => __realms.view.cam && __realms.view.cam.dist'); z0 = p.evaluate(ZOOM)
        p.mouse.move(*pt)
        for _ in range(3):
            p.mouse.wheel(0, -100); p.wait_for_timeout(100)
        p.wait_for_timeout(600)
        d1 = p.evaluate('() => __realms.view.cam && __realms.view.cam.dist')
        check(d0 is not None and d1 < d0 and p.evaluate(ZOOM) == z0, f'horizon: its own wheel zoom as before ({d0} -> {d1}), the default zoom untouched')
        p.screenshot(path=os.path.join(out, '3d_desk_horizon.png'))
    finally:
        ctx.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, required=True)
    ap.add_argument('--out', default=r'D:\LQOnline\roadmap\notes\wheelzoom')
    ap.add_argument('--only', default='2d,3d')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=GPU)
        try:
            for r in [x for x in a.only.split(',') if x in ('2d', '3d')]:
                for touch in (False, True):
                    for place in ('town', 'fight'):
                        try:
                            run_one(b, r, place, touch, a.port, a.out)
                        except Exception as e:  # noqa: BLE001
                            check(False, f'{r} {"phone" if touch else "desk"} {place}: {e}')
            if '3d' in a.only or 'horizon' in a.only:
                try:
                    horizon(b, a.port, a.out)
                except Exception as e:  # noqa: BLE001
                    check(False, f'horizon: {e}')
        finally:
            b.close()
    print(f"WHEELZOOM_SHOTS: pass={res['pass']} fail={res['fail']}")
    sys.exit(1 if res['fail'] else 0)


if __name__ == '__main__':
    main()
