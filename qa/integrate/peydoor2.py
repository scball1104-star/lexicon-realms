"""Lane peydoor2 (BACKLOG 238): solid dungeon doors, the door card, the way-out card and the 5 s back-dash, with REAL input.

    PORT=9310 python qa/integrate/peydoor2.py desktop     1280x720 keyboard and mouse
    PORT=9310 python qa/integrate/peydoor2.py phone       844x390 touch (CDP touch for the stick, taps for the buttons)

For each of three places: walk (key or stick) into the entrance and keep going 3 s (no zone change wanted), look at the
card, press Go in together (in), walk into the way out 3 s (no zone change), press Go out (out), then walk each of four
ways for 2 s (no zone change: never back in). Then the dash: standing still it steps back from her facing; again at once
nothing; after 5 s it works. Phone: a thumb that lands on the card itself still starts the stick.
Writes qa/out/peydoor2/<mode>.json and screenshots; prints PEYDOOR2_RUN: mode=<m> ok=<bool> errors=<n> fails=<n>.
One browser per run (closed in finally). Run it through heavy_run.py.
"""
import json, os, sys, time
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
MODE = sys.argv[1] if len(sys.argv) > 1 else 'desktop'
PORT = int(os.environ.get('PORT', '9310'))
OUT = os.path.join(ROOT, 'qa', 'out', 'peydoor2')
os.makedirs(OUT, exist_ok=True)
BASE = f'http://127.0.0.1:{PORT}/index.html'
BOOT_MS = int(os.environ.get('BOOT_TIMEOUT_MS', '120000'))
GPU = ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-gpu-rasterization']
errors, fails, report = [], [], {'mode': MODE, 'runs': []}

WATCH = r"""
(() => {
  const R = window.__realms;
  const W = window.__pw = { log: [], last: null };
  function frame() {
    const p = R.player();
    if (p) {
      const tx = Math.floor(p.x / 16), ty = Math.floor((p.y - 1) / 16);
      if (!W.last || W.last.zone !== p.zone) W.log.push({ tick: R.snapshot().tick, from: W.last ? W.last.zone : null, to: p.zone, tx, ty });
      W.last = { zone: p.zone };
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return true;
})()
"""
# the door into `to`: where to stand a few tiles back, and the direction that walks into it
DOOR = r"""(to) => {
  const C = window.__realms.content;
  for (const [zid, z] of Object.entries(C.zones)) for (const j of z.joins || []) if (j.to === to && !String(zid).includes('#')) {
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const tx = dx < 0 ? j.x + j.w : dx > 0 ? j.x - 1 : j.x, ty = dy < 0 ? j.y + j.h : dy > 0 ? j.y - 1 : j.y;   // the tile in front
      if (!(z.collision[ty] && z.collision[ty][tx] === '.')) continue;
      let sx = tx, sy = ty;
      for (let k = 1; k <= 5; k++) { const x = tx - dx * k, y = ty - dy * k; if (!(z.collision[y] && z.collision[y][x] === '.')) break; sx = x; sy = y; }
      return { zone: zid, sx, sy, dx, dy };
    }
  }
  return null; }"""
# the direction from the hero to the nearest way out of the place she is in
OUTDIR = r"""() => {
  const R = window.__realms, C = R.content, p = R.player();
  const z = C.zones[p.zone] || C.zones[String(p.zone).split('#')[0]];
  const tx = Math.floor(p.x / 16), ty = Math.floor((p.y - 1) / 16);
  let best = null;
  for (const j of z.joins || []) for (let y = j.y; y < j.y + j.h; y++) for (let x = j.x; x < j.x + j.w; x++) {
    const d = Math.abs(x - tx) + Math.abs(y - ty); if (!best || d < best.d) best = { d, x, y }; }
  const dx = best.x - tx, dy = best.y - ty;
  return Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)]; }"""
# the ways (longer first) from the hero toward the nearest join cell of her zone; [] when she is on it or touching it
TODOOR = r"""() => {
  const R = window.__realms, C = R.content, p = R.player();
  const z = C.zones[p.zone] || C.zones[String(p.zone).split('#')[0]];
  const tx = Math.floor(p.x / 16), ty = Math.floor((p.y - 1) / 16);
  let best = null;
  for (const j of z.joins || []) for (let y = j.y; y < j.y + j.h; y++) for (let x = j.x; x < j.x + j.w; x++) {
    const d = Math.abs(x - tx) + Math.abs(y - ty); if (!best || d < best.d) best = { d, x, y }; }
  const dx = best.x - tx, dy = best.y - ty, out = [];
  if (Math.abs(dx) >= Math.abs(dy)) { if (dx) out.push([Math.sign(dx), 0]); if (dy) out.push([0, Math.sign(dy)]); }
  else { if (dy) out.push([0, Math.sign(dy)]); if (dx) out.push([Math.sign(dx), 0]); }
  return out; }"""
KEY = {(0, -1): 'KeyW', (0, 1): 'KeyS', (-1, 0): 'KeyA', (1, 0): 'KeyD'}


def log(*a):
    print(*a, flush=True)


def check(cond, what):
    if not cond:
        fails.append(what)
        log('  FAIL', what)
    return cond


def boot(page, zone, x, y):
    page.goto(f'{BASE}?dev=1&skiptitle=1&zone={zone}&x={x}&y={y}', timeout=BOOT_MS)
    page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=BOOT_MS)
    err = page.evaluate('window.__realms.error || null')
    if err:
        raise RuntimeError(err)
    page.evaluate('window.__realms.dev.level(30)')
    page.evaluate(WATCH)
    time.sleep(1.5)


def nlog(page):
    return page.evaluate('window.__pw.log.length')


def changes(page, since):
    return page.evaluate('(n) => window.__pw.log.slice(n)', since)


def shot(page, name):
    page.evaluate('window.__realms.redraw()')
    page.screenshot(path=os.path.join(OUT, f'{MODE}_{name}.png'))


def region(page, pred):
    return page.evaluate(f"(() => {{ const r = (window.__realms.ui.regions || []).slice().reverse().find({pred}); return r ? {{ rect: r.rect, id: r.id || null, label: r.label || null, through: !!r.through }} : null; }})()")


def css(page, r):   # HUD px -> css px (as qa/integrate/drv.js hudToCss)
    return tuple(page.evaluate('(r) => { const l = window.__realms.renderer.layout, d = window.devicePixelRatio || 1; return [(l.ox + (r.x + r.w / 2) * l.base) / d, (l.oy + (r.y + r.h / 2) * l.base) / d]; }', r))


def css_rect(page, r):
    return page.evaluate('(r) => { const l = window.__realms.renderer.layout, d = window.devicePixelRatio || 1; return { x: (l.ox + r.x * l.base) / d, y: (l.oy + r.y * l.base) / d, w: r.w * l.base / d, h: r.h * l.base / d }; }', r)


def player(page):
    return page.evaluate('(() => { const p = window.__realms.player(); return { zone: p.zone, x: p.x, y: p.y, dir: p.dir, cd: (p.cd || {}).dash || 0, tick: window.__realms.snapshot().tick }; })()')


class Walker:
    """Keyboard on a desktop, a thumb on the stick (CDP touch) on a phone."""
    def __init__(self, page, cdp=None):
        self.page, self.cdp, self.key, self.joy = page, cdp, None, None

    def touch(self, kind, x, y):
        pts = [] if kind == 'touchEnd' else [{'x': x, 'y': y, 'id': 1, 'radiusX': 8, 'radiusY': 8, 'force': 1}]
        self.cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': pts})

    def go(self, dx, dy, at=None):
        if self.cdp:
            x0, y0 = at or (90, int(self.page.viewport_size['height'] * 0.7))
            self.touch('touchStart', x0, y0); self.joy = (x0, y0)
            time.sleep(0.05)
            self.touch('touchMove', x0 + dx * 40, y0 + dy * 40)
        else:
            self.key = KEY[(dx, dy)]
            self.page.keyboard.down(self.key)

    def stop(self):
        if self.cdp and self.joy:
            self.touch('touchEnd', *self.joy); self.joy = None
        elif self.key:
            self.page.keyboard.up(self.key); self.key = None

    def walk(self, dx, dy, secs, at=None):
        self.go(dx, dy, at); time.sleep(secs); self.stop(); time.sleep(0.3)


def press(page, label, phone):
    r = region(page, f"(x) => x.label === 'delve:{label}'")
    if not check(r, f'a {label} button on screen'):
        return False
    xy = css(page, r['rect'])
    if phone:
        page.touchscreen.tap(*xy)
    else:
        page.mouse.click(*xy)
    time.sleep(0.8)
    return True


def place_run(page, walker, place, phone):
    d = page.evaluate(DOOR, place)
    boot(page, d['zone'], d['sx'], d['sy'])
    run = {'place': place}
    # 1. walk into the entrance and keep going: nothing, and the card is up
    n0 = nlog(page)
    walker.walk(d['dx'], d['dy'], 3.0)
    run['zone_changes_walking_into_door'] = len(changes(page, n0))
    check(run['zone_changes_walking_into_door'] == 0, f'{place}: walking into the door zoned her')
    page.evaluate('window.__realms.redraw()')
    card = region(page, "(x) => x.id === 'delve_door'")
    run['door_card'] = card and {**card, 'css': css_rect(page, card['rect'])}
    check(card, f'{place}: the door card is up at the door')
    shot(page, f'{place}_door_card')
    if phone and card:
        check(card['through'], f'{place}: on a phone a thumb on the card reaches the stick')
        # a thumb that lands on the card itself (its left part, on the left half) still starts the stick and walks her off
        cr = css_rect(page, card['rect'])
        tx = max(cr['x'] + 10, 10)
        if tx < page.viewport_size['width'] / 2:
            p0 = player(page)
            walker.walk(-d['dx'] or 0, -d['dy'] or 1, 0.6, at=(tx, cr['y'] + cr['h'] / 2 - 4))
            p1 = player(page)
            run['stick_from_card_moved_px'] = round(((p1['x'] - p0['x']) ** 2 + (p1['y'] - p0['y']) ** 2) ** 0.5, 1)
            check(run['stick_from_card_moved_px'] > 8, f'{place}: a thumb on the card started the stick')
            walker.walk(d['dx'], d['dy'], 1.2)   # back up to the door
    # 2. Go in together
    n1 = nlog(page)
    press(page, 'Go in together', phone)
    time.sleep(1.5)
    inn = changes(page, n1)
    run['go_in'] = inn
    check(len(inn) == 1 and '#' in str(inn[-1]['to']), f'{place}: Go in took her in ({inn})')
    shot(page, f'{place}_inside')
    run['exit_card_on_arrival'] = bool(region(page, "(x) => x.id === 'delve_exit'"))
    # 3. walk into the way out and keep going: nothing, and the way-out card is up
    od = page.evaluate(OUTDIR)
    n2 = nlog(page)
    walker.walk(od[0], od[1], 3.0)
    run['zone_changes_walking_into_way_out'] = len(changes(page, n2))
    check(run['zone_changes_walking_into_way_out'] == 0, f'{place}: walking into the way out zoned her')
    page.evaluate('window.__realms.redraw()')
    ex = region(page, "(x) => x.id === 'delve_exit'")
    run['exit_card'] = ex and {**ex, 'css': css_rect(page, ex['rect'])}
    check(ex, f'{place}: the way-out card is up at the way out')
    shot(page, f'{place}_exit_card')
    # 4. Go out
    n3 = nlog(page)
    press(page, 'Go out', phone)
    time.sleep(1.5)
    out = changes(page, n3)
    run['go_out'] = out
    check(len(out) == 1 and '#' not in str(out[-1]['to']), f'{place}: Go out took her out ({out})')
    shot(page, f'{place}_out')
    # 5. just out (the card waits), walking straight back into the door brings its card up, and does not zone her
    n5 = nlog(page)
    # in short legs toward the nearest door (she may come out a tile to one side of it): the longer way first, the other
    # way when that one is blocked; she ends pressing into the door
    for _ in range(8):
        dd = page.evaluate(TODOOR)
        if not dd:
            break
        moved = False
        for ax in dd:
            p0 = player(page)
            walker.walk(ax[0], ax[1], 0.4)
            p1 = player(page)
            if abs(p1['x'] - p0['x']) + abs(p1['y'] - p0['y']) > 2:
                moved = True
                break
        if not moved:
            break
    page.evaluate('window.__realms.redraw()')
    run['door_card_again'] = bool(region(page, "(x) => x.id === 'delve_door'"))
    check(run['door_card_again'], f'{place}: just out, walking into the door brings the card up')
    check(len(changes(page, n5)) == 0, f'{place}: just out, walking into the door zoned her')
    shot(page, f'{place}_door_again')
    # 6. any way she walks now, she stays out
    run['after_out'] = {}
    for dx, dy in [(0, 1), (0, -1), (1, 0), (-1, 0)]:
        n4 = nlog(page)
        walker.walk(dx, dy, 2.0)
        c = changes(page, n4)
        run['after_out'][f'{dx},{dy}'] = len(c)
        check(len(c) == 0, f'{place}: out, walking {dx},{dy} put her back in ({c})')
        walker.walk(-dx, -dy, 2.0)   # back to the door for the next way
    shot(page, f'{place}_after_walks')
    report['runs'].append(run)
    log(f"  {place}: into door {run['zone_changes_walking_into_door']}, card {bool(card)}, in {len(inn)}, into way out {run['zone_changes_walking_into_way_out']}, exit card {bool(ex)}, out {len(out)}, after {run['after_out']}")


def dash_run(page, walker, phone):
    boot(page, 'world', 164, 146)
    walker.walk(0, -1, 0.4)            # face up, then stand
    time.sleep(0.5)

    def do_dash():
        if phone:
            r = region(page, "(x) => x.kind === 'dash'")
            page.touchscreen.tap(*css(page, r['rect']))
        else:
            page.keyboard.down('Space'); time.sleep(0.05); page.keyboard.up('Space')
        time.sleep(0.5)
    p0 = player(page); do_dash(); p1 = player(page)
    do_dash(); p2 = player(page)
    shot(page, 'dash_cooldown')
    wait = max(0.0, (p1['cd'] - p2['tick']) / 20.0) + 0.3
    time.sleep(wait)
    p3a = player(page); do_dash(); p3 = player(page)
    res = {'facing': p0['dir'], 'first': [p1['x'] - p0['x'], p1['y'] - p0['y']], 'cd_ticks': p1['cd'] - p0['tick'],
           'again_at_once_px': round(((p2['x'] - p1['x']) ** 2 + (p2['y'] - p1['y']) ** 2) ** 0.5, 1),
           'after_wait_px': round(((p3['x'] - p3a['x']) ** 2 + (p3['y'] - p3a['y']) ** 2) ** 0.5, 1), 'waited_s': round(wait, 2), 'dir_after': p3['dir']}
    report['dash'] = res
    log(f'  dash: {res}')
    check(p0['dir'] == 'up' and res['first'][1] >= 40 and abs(res['first'][0]) < 4, 'standing, facing up: the dash went back (down) about 48 px')
    check(res['again_at_once_px'] < 2, 'again at once: nothing (cooldown)')
    check(95 <= res['cd_ticks'] <= 112, f"cooldown about 5 s ({res['cd_ticks']} ticks from the press)")
    check(res['after_wait_px'] >= 40, 'after 5 s: it dashes again')


def main():
    ok = False
    phone = MODE == 'phone'
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=GPU)
        try:
            if phone:
                ctx = b.new_context(viewport={'width': 844, 'height': 390}, device_scale_factor=3, is_mobile=True, has_touch=True)
            else:
                ctx = b.new_context(viewport={'width': 1280, 'height': 720})
            page = ctx.new_page()
            page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
            page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
            walker = Walker(page, ctx.new_cdp_session(page) if phone else None)
            boot(page, 'world', 164, 146)
            for place in ['smugglers_cut', 'tarn_hollow', 'barrow']:
                place_run(page, walker, place, phone)
            dash_run(page, walker, phone)
            ok = True
        except Exception as e:  # noqa: BLE001
            errors.append(f'run: {e}')
            log('ERROR', e)
        finally:
            b.close()
    report['errors'], report['fails'] = errors, fails
    with open(os.path.join(OUT, f'{MODE}.json'), 'w', encoding='utf-8') as f:
        json.dump(report, f, indent=1)
    print(f'PEYDOOR2_RUN: mode={MODE} ok={ok and not fails} errors={len(errors)} fails={len(fails)}', flush=True)


if __name__ == '__main__':
    main()
