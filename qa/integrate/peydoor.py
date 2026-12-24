"""Lane peydoor (BACKLOG 226, 227): dungeon doors, leave_zone and the dash with REAL input in a headless browser.

    PORT=9258 python qa/integrate/peydoor.py desktop       keyboard: in and out of four doors holding the key, then a fight
    PORT=9258 python qa/integrate/peydoor.py phone         joystick (CDP touch) in and out, the Leave plate, the Dash button
    PORT=9259 python qa/integrate/peydoor.py desktop --before   the same keyboard runs on an untouched copy (no leave, no dash)
    PORT=9258 python qa/integrate/peydoor.py boot          one plain boot on a desktop and one on a phone: console errors

Watches the game every animation frame (zone, feet tile, the tile under the feet, zoom, the loading card) and writes
qa/out/peydoor/<mode>[_before].json plus screenshots. Prints PEYDOOR_RUN: mode=<m> ok=<bool> errors=<n>.
One browser per run (Playwright; closed in finally). Run it through heavy_run.py.
"""
import json, os, sys, time
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
MODE = sys.argv[1] if len(sys.argv) > 1 else 'desktop'
BEFORE = '--before' in sys.argv
PORT = int(os.environ.get('PORT', '9258'))
VIEW = os.environ.get('PHONE_VIEW', '844x390')
OUT = os.path.join(ROOT, 'qa', 'out', 'peydoor')
os.makedirs(OUT, exist_ok=True)
BASE = f'http://127.0.0.1:{PORT}/index.html'
BOOT_MS = int(os.environ.get('BOOT_TIMEOUT_MS', '120000'))
GPU = ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-gpu-rasterization']
errors, report = [], {'mode': MODE, 'before': BEFORE, 'runs': []}
tag = f"{MODE}{'_' + VIEW if MODE == 'phone' else ''}{'_before' if BEFORE else ''}"

# every animation frame: zone changes, a feet tile that is not walkable, zoom jumps, the loading card
WATCH = r"""
(() => {
  const R = window.__realms, C = R.content;
  const W = window.__pw = { log: [], bad: [], zoomJumps: [], last: null, lastZoom: null, cards: 0 };
  function frame() {
    const p = R.player();
    if (p) {
      const z = C.zones[p.zone] || C.zones[String(p.zone).split('#')[0]];
      const tx = Math.floor(p.x / 16), ty = Math.floor((p.y - 1) / 16);
      const cell = z && z.collision[ty] ? z.collision[ty][tx] : '?';
      if (!W.last || W.last.zone !== p.zone) W.log.push({ t: performance.now(), tick: R.snapshot().tick, from: W.last ? W.last.zone : null, to: p.zone, tx, ty, cell });
      if (cell !== '.' && cell !== 'v' && cell !== '>' && cell !== '<') W.bad.push({ zone: p.zone, tx, ty, cell, tick: R.snapshot().tick });
      const zm = R.view && R.view.zoom;
      if (W.lastZoom != null && zm != null && Math.abs(zm - W.lastZoom) > 0.35) W.zoomJumps.push({ from: W.lastZoom, to: zm, zone: p.zone });
      W.lastZoom = zm;
      W.last = { zone: p.zone, x: p.x, y: p.y };
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return true;
})()
"""


# test setup only (the keys and taps are the test): the nearest foe in her zone, made tough, set `far` tiles east of her,
# and she starts auto-attacking it (or, far > 0, it is only moved off)
FIGHT = r"""(far) => {
  const R = window.__realms, w = R.world, me = w.get(R.playerId);
  const ids = R.snapshot().entities.filter((e) => e.kind === 'mob' && e.zone === me.zone && !e.dead)
    .sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y)).map((e) => e.id);
  const foe = window.__pwFoe != null ? w.get(window.__pwFoe) : (ids.length ? w.get(ids[0]) : null);
  if (!foe) return null;
  window.__pwFoe = foe.id;
  if (!far) {
    foe.hpMax = foe.hp = 999999; foe.x = me.x + 20 * 16; foe.y = me.y;
    me.hpMax = me.hp = Math.max(me.hpMax, 999999);
    w.enqueue(R.playerId, { t: 'target', id: foe.id }); w.enqueue(R.playerId, { t: 'attack', id: foe.id });
  } else {
    foe.x = me.x + far * 16 * 16; foe.y = me.y; foe.dead = true; foe.hp = 0; foe.respawnAt = 1e9;
    w.enqueue(R.playerId, { t: 'attack', stop: true });
    me.inCombat = true; me.lastCombat = R.snapshot().tick;   // still in the fight's tail: nothing can hit her now
  }
  return { id: foe.id, template: foe.template || foe.name, level: foe.level };
}"""


def log(*a):
    print(*a, flush=True)


def boot(page, zone, x, y, extra=''):
    page.goto(f'{BASE}?dev=1&skiptitle=1&zone={zone}&x={x}&y={y}{extra}', timeout=BOOT_MS)
    page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=BOOT_MS)
    err = page.evaluate('window.__realms.error || null')
    if err:
        raise RuntimeError(err)
    page.evaluate('window.__realms.dev.level(30)')
    page.evaluate(WATCH)
    time.sleep(1.5)


def door(page, to):
    """The world join into `to`, the tile to stand on, and the key that walks into it."""
    if not page.evaluate('!!(window.__realms && window.__realms.content)'):
        boot(page, 'world', 164, 146)
    return page.evaluate("""(to) => {
      const C = window.__realms.content;
      for (const [zid, z] of Object.entries(C.zones)) for (const j of z.joins || []) if (j.to === to && !String(zid).includes('#')) {
        for (const [dx, dy, key] of [[0, 1, 'KeyW'], [0, -1, 'KeyS'], [1, 0, 'KeyA'], [-1, 0, 'KeyD']]) {
          const tx = j.x + (dx > 0 ? j.w : dx < 0 ? -1 : 0), ty = j.y + (dy > 0 ? j.h : dy < 0 ? -1 : 0);
          if (z.collision[ty] && z.collision[ty][tx] === '.') {
            // sx, sy: up to 5 tiles further back on the same line, outside the door card's 3 tiles (a phone walks in from there)
            let sx = tx, sy = ty;
            for (let k = 1; k <= 5; k++) { const x = tx + dx * k, y = ty + dy * k; if (!(z.collision[y] && z.collision[y][x] === '.')) break; sx = x; sy = y; }
            return { zone: zid, tx, ty, sx, sy, key, back: { KeyW: 'KeyS', KeyS: 'KeyW', KeyA: 'KeyD', KeyD: 'KeyA' }[key] };
          }
        }
      }
      return null; }""", to)


def out_key(page):
    """The key that walks the hero straight at the nearest way out of the place she stands in."""
    return page.evaluate("""() => {
      const R = window.__realms, C = R.content, p = R.player();
      const z = C.zones[p.zone] || C.zones[String(p.zone).split('#')[0]];
      const tx = Math.floor(p.x / 16), ty = Math.floor((p.y - 1) / 16);
      let best = null;
      for (const j of z.joins || []) for (let y = j.y; y < j.y + j.h; y++) for (let x = j.x; x < j.x + j.w; x++) {
        const d = Math.abs(x - tx) + Math.abs(y - ty);
        if (!best || d < best.d) best = { d, x, y };
      }
      if (!best) return null;
      const dx = best.x - tx, dy = best.y - ty;
      return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'KeyD' : 'KeyA') : (dy > 0 ? 'KeyS' : 'KeyW'); }""")


def changes(page, since):
    return page.evaluate('(n) => window.__pw.log.slice(n)', since)


def nlog(page):
    return page.evaluate('window.__pw.log.length')


def shot(page, name):
    page.screenshot(path=os.path.join(OUT, f'{tag}_{name}.png'))


def hold_key(page, key, secs):
    page.keyboard.down(key)
    time.sleep(secs)
    page.keyboard.up(key)


def desktop(page):
    for place in ['smugglers_cut', 'millrace', 'barrow', 'tarn_hollow']:
        d = door(page, place)
        boot(page, d['zone'], d['tx'], d['ty'])
        n0 = nlog(page)
        hold_key(page, d['key'], 2.0)              # in, and keep holding as a player does
        time.sleep(1.2)
        into = changes(page, n0)
        shot(page, f'{place}_in')
        if place == 'tarn_hollow' and not BEFORE:   # the fight below starts in here; she leaves with O
            report['runs'].append({'place': place, 'enter_key': d['key'], 'zone_changes_holding_in': len(into), 'in': into, 'out': 'by O, below',
                                   'bad_tiles': page.evaluate('window.__pw.bad.slice(-5)'), 'zoom_jumps': page.evaluate('window.__pw.zoomJumps')})
            log(f"  {place}: holding in -> {len(into)} zone change(s); out by O below")
            break
        # walk back out: the key toward the way out, held until the zone changes (or 4 s), then a moment more
        n1 = nlog(page)
        ok_key = out_key(page) or d['back']
        page.keyboard.down(ok_key)
        t0 = time.time()
        while time.time() - t0 < 4 and len(changes(page, n1)) == 0:
            time.sleep(0.05)
        time.sleep(1.0)                              # keep holding a moment past the door
        page.keyboard.up(ok_key)
        time.sleep(0.8)
        out = changes(page, n1)
        shot(page, f'{place}_out')
        run = {'place': place, 'enter_key': d['key'], 'zone_changes_holding_in': len(into), 'in': into, 'zone_changes_walking_out': len(out), 'out': out,
               'bad_tiles': page.evaluate('window.__pw.bad.slice(-5)'), 'zoom_jumps': page.evaluate('window.__pw.zoomJumps')}
        report['runs'].append(run)
        log(f"  {place}: holding in -> {len(into)} zone change(s); walking out -> {len(out)}; bad tiles {len(run['bad_tiles'])}; zoom jumps {len(run['zoom_jumps'])}")
    if BEFORE:
        return
    # a fight in Tarn Hollow: a foe on her (setup through the world, the test is the keys): O with it hitting her (the
    # channel breaks), then O with it pulled far off while she is still in combat (the channel runs out: outside)
    report['fight_zone'] = page.evaluate('window.__realms.player().zone')
    fight = page.evaluate(FIGHT, 0)
    time.sleep(1.5)
    in_combat = page.evaluate('window.__realms.hud().inCombat')
    page.keyboard.down('KeyO'); time.sleep(0.1); page.keyboard.up('KeyO')   # O: the channel starts
    time.sleep(0.4)
    chan = page.evaluate('window.__realms.player().leaving || null')
    shot(page, 'fight_channel')
    time.sleep(3.0)
    hurt = {'zone': page.evaluate('window.__realms.player().zone'), 'leaving': page.evaluate('window.__realms.player().leaving || null')}
    page.evaluate(FIGHT, 60)                     # the foe gone: she is still in the fight's tail, nothing hits her
    time.sleep(0.1)
    in_combat2 = page.evaluate('window.__realms.hud().inCombat')
    n0 = nlog(page)
    page.keyboard.down('KeyO'); time.sleep(0.1); page.keyboard.up('KeyO')
    time.sleep(0.5)
    chan2 = page.evaluate('window.__realms.player().leaving || null')
    shot(page, 'fight_channel2')
    time.sleep(3.2)
    left = changes(page, n0)
    shot(page, 'fight_left')
    report['fight'] = {'foe': fight, 'in_combat': in_combat, 'channel_seen': chan, 'after_hits': hurt, 'in_combat_far': in_combat2,
                       'channel2_seen': chan2, 'zone_changes': left, 'hp_after': page.evaluate('window.__realms.player().hp')}
    log(f"  fight: inCombat={in_combat} channel={bool(chan)} after hits={hurt}; far: inCombat={in_combat2} channel={bool(chan2)} -> {[(c['to'], c['tx'], c['ty']) for c in left]}")
    # Space: a dash (outside now, on open ground), then Space again at once: the cooldown refuses it
    p0 = page.evaluate('window.__realms.player()')
    page.keyboard.down('Space'); time.sleep(0.05); page.keyboard.up('Space')
    time.sleep(0.5)
    p1 = page.evaluate('window.__realms.player()')
    page.keyboard.down('Space'); time.sleep(0.05); page.keyboard.up('Space')
    time.sleep(0.4)
    p2 = page.evaluate('window.__realms.player()')
    report['dash'] = {'moved_px': round(((p1['x'] - p0['x']) ** 2 + (p1['y'] - p0['y']) ** 2) ** 0.5, 1), 'second_moved_px': round(((p2['x'] - p1['x']) ** 2 + (p2['y'] - p1['y']) ** 2) ** 0.5, 1),
                      'cd_until': p1['cd'].get('dash'), 'emote': p1.get('emote'), 'zone': p1['zone']}
    log(f"  dash: {report['dash']}")
    shot(page, 'dash')


def phone(page, cdp):
    class Thumb:
        joy = None
        def touch(self, kind, x, y):
            pts = [] if kind == 'touchEnd' else [{'x': x, 'y': y, 'id': 1, 'radiusX': 8, 'radiusY': 8, 'force': 1}]
            cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': pts})
        def stick(self, dx, dy):
            x0, y0 = (90, int(page.viewport_size['height'] * 0.62))
            if dx == 0 and dy == 0:
                if self.joy: self.touch('touchEnd', x0, y0); self.joy = None
                return
            if not self.joy: self.touch('touchStart', x0, y0); self.joy = (x0, y0)
            self.touch('touchMove', x0 + dx, y0 + dy)
    th = Thumb()
    vec = {'KeyW': (0, -40), 'KeyS': (0, 40), 'KeyA': (-40, 0), 'KeyD': (40, 0)}
    for place in ['smugglers_cut', 'barrow', 'tarn_hollow']:
        d = door(page, place)
        boot(page, d['zone'], d['sx'], d['sy'])     # a few tiles back: the door card (3 tiles) is not up yet
        n0 = nlog(page)
        th.stick(*vec[d['key']]); time.sleep(3.2); th.stick(0, 0)
        time.sleep(1.2)
        into = changes(page, n0)
        shot(page, f'{place}_in')
        if place == 'tarn_hollow' and not BEFORE:   # the Leave plate and the Dash button below, in here
            report['runs'].append({'place': place, 'zone_changes_holding_in': len(into), 'in': into, 'out': 'by the Leave plate, below',
                                   'bad_tiles': page.evaluate('window.__pw.bad.slice(-5)'), 'zoom_jumps': page.evaluate('window.__pw.zoomJumps')})
            log(f"  phone {place}: holding in -> {len(into)}; out by the plate below")
            break
        n1 = nlog(page)
        th.stick(*vec[out_key(page) or d['back']])
        t0 = time.time()
        while time.time() - t0 < 4 and len(changes(page, n1)) == 0:
            time.sleep(0.05)
        th.stick(0, 0); time.sleep(0.6)             # out, thumb up: is the door card over her?
        page.evaluate('window.__realms.redraw()')
        card_after = page.evaluate("(window.__realms.ui.regions || []).some((r) => r.id === 'delve_door')")
        shot(page, f'{place}_out')
        th.stick(*vec[d['back']]); time.sleep(0.8); th.stick(0, 0); time.sleep(0.5)   # and the stick still walks her away
        walked = page.evaluate('window.__realms.player()')
        out = changes(page, n1)
        run = {'place': place, 'zone_changes_holding_in': len(into), 'in': into, 'zone_changes_walking_out': len(out), 'out': out, 'door_card_after_out': card_after,
               'after_out_at': [walked['x'] // 16, (walked['y'] - 1) // 16],
               'bad_tiles': page.evaluate('window.__pw.bad.slice(-5)'), 'zoom_jumps': page.evaluate('window.__pw.zoomJumps')}
        report['runs'].append(run)
        log(f"  phone {place}: holding in -> {len(into)}; walking out -> {len(out)}; door card after out: {card_after}; then at {run['after_out_at']}")
    if BEFORE:
        return
    # in again, then the Leave plate and the Dash button with real taps
    report['hud_zone'] = page.evaluate('window.__realms.player().zone')
    page.evaluate('window.__realms.redraw()')
    shot(page, 'cave_hud')
    hud = page.evaluate("""() => { const ui = window.__realms.ui, regs = ui.regions || [];
      const f = (pred) => { const r = regs.slice().reverse().find(pred); return r ? r.rect : null; };
      return { leave: f((r) => r.id === 'leave'), dash: f((r) => r.kind === 'dash') }; }""")
    report['hud'] = hud
    def css(r):   # HUD px -> css px, as qa/integrate/drv.js hudToCss
        return tuple(page.evaluate('(r) => { const l = window.__realms.renderer.layout, d = window.devicePixelRatio || 1; return [(l.ox + (r.x + r.w / 2) * l.base) / d, (l.oy + (r.y + r.h / 2) * l.base) / d]; }', r))
    if hud['dash']:
        p0 = page.evaluate('window.__realms.player()')
        xy = css(hud['dash']); page.touchscreen.tap(*xy); time.sleep(0.5)
        p1 = page.evaluate('window.__realms.player()')
        report['dash_tap'] = {'at': xy, 'moved_px': round(((p1['x'] - p0['x']) ** 2 + (p1['y'] - p0['y']) ** 2) ** 0.5, 1), 'cd': p1['cd'].get('dash')}
        page.evaluate('window.__realms.redraw()')
        shot(page, 'dash_cooldown')
    # overlap: the Dash button and the Leave plate against every other tap region on screen
    report['overlap'] = page.evaluate("""() => {
      const regs = window.__realms.ui.regions || [];
      const mine = regs.filter((r) => r.kind === 'dash' || r.id === 'leave');
      const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      const out = [];
      for (const m of mine) for (const r of regs) if (r !== m && r.kind !== 'world' && r.kind !== 'window' && r.rect && hit(m.rect, r.rect) && !(r.rect.w >= 300 && r.rect.h >= 200))
        out.push({ mine: m.kind === 'dash' ? 'dash' : 'leave', other: r.kind + ':' + (r.id || r.label || ''), a: m.rect, b: r.rect });
      return out; }""")
    log(f"  overlap: {report['overlap']}")
    # a wolf on her, tap Leave: the 3 s channel with Cancel; tap Cancel; then tap Leave again and let it finish
    page.evaluate(FIGHT, 0)
    time.sleep(1.2)
    page.evaluate(FIGHT, 60)                     # pulled far off: still in combat, nothing hits her during the channel
    time.sleep(0.6)
    page.evaluate('window.__realms.redraw()')
    lv = page.evaluate("(() => { const r = (window.__realms.ui.regions || []).slice().reverse().find((x) => x.id === 'leave'); return r ? r.rect : null; })()")
    if lv:
        page.touchscreen.tap(*css(lv)); time.sleep(0.7)
        page.evaluate('window.__realms.redraw()')
        report['channel'] = {'in_combat': page.evaluate('window.__realms.hud().inCombat'), 'leaving': page.evaluate('window.__realms.player().leaving || null'),
                             'label': page.evaluate("(() => { const r = (window.__realms.ui.regions || []).slice().reverse().find((x) => x.id === 'leave'); return r ? r.label : null; })()")}
        shot(page, 'channel_cancel')
        lv2 = page.evaluate("(() => { const r = (window.__realms.ui.regions || []).slice().reverse().find((x) => x.id === 'leave'); return r ? r.rect : null; })()")
        if lv2:
            page.touchscreen.tap(*css(lv2)); time.sleep(0.5)
            report['channel']['after_cancel'] = page.evaluate('window.__realms.player().leaving || null')
        log(f"  channel: {report['channel']}")
    page.evaluate('window.__realms.redraw()')
    hud = page.evaluate("""() => { const regs = window.__realms.ui.regions || []; const f = (pred) => { const r = regs.slice().reverse().find(pred); return r ? r.rect : null; };
      return { leave: f((r) => r.id === 'leave'), dash: f((r) => r.kind === 'dash') }; }""")
    if hud['leave']:
        n2 = nlog(page)
        xy = css(hud['leave']); page.touchscreen.tap(*xy); time.sleep(4.0)
        report['leave_tap'] = {'at': xy, 'zone_changes': changes(page, n2)}
        shot(page, 'after_leave')
    log(f"  phone hud: dash {report.get('dash_tap')} leave {report.get('leave_tap')}")


def boots(b):
    """The title screen and a hero in the world, on a desktop and on a phone: every console error and page error counts."""
    report['boots'] = {}
    for name, opts in (('desktop', {'viewport': {'width': 1280, 'height': 800}}),
                       ('phone', {'viewport': {'width': 375, 'height': 812}, 'device_scale_factor': 3, 'is_mobile': True, 'has_touch': True})):
        ctx = b.new_context(**opts)
        pg = ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e, errs=errs: errs.append('pageerror: ' + str(e)))
        pg.on('console', lambda m, errs=errs: errs.append(m.text) if m.type == 'error' else None)
        pg.goto(BASE, timeout=BOOT_MS)
        pg.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=BOOT_MS)
        time.sleep(4)
        pg.goto(f'{BASE}?dev=1&skiptitle=1&zone=world&x=164&y=146', timeout=BOOT_MS)
        pg.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=BOOT_MS)
        time.sleep(8)
        pg.screenshot(path=os.path.join(OUT, f'boot_{name}.png'))
        report['boots'][name] = {'errors': errs, 'error': pg.evaluate('window.__realms.error || null')}
        errors.extend(errs)
        log(f'  boot {name}: {len(errs)} error(s) {errs[:3]}')
        ctx.close()


def main():
    ok = False
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=GPU)
        try:
            if MODE == 'phone':
                w, h = (int(v) for v in VIEW.split('x'))
                ctx = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=3, is_mobile=True, has_touch=True)
            else:
                ctx = b.new_context(viewport={'width': 1280, 'height': 800})
            page = ctx.new_page()
            page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
            page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
            if MODE == 'phone':
                phone(page, ctx.new_cdp_session(page))
            elif MODE == 'boot':
                boots(b)
            else:
                desktop(page)
            ok = True
        except Exception as e:  # noqa: BLE001
            errors.append(f'run: {e}')
            log('ERROR', e)
        finally:
            b.close()
    report['errors'] = errors
    with open(os.path.join(OUT, f'{tag}.json'), 'w', encoding='utf-8') as f:
        json.dump(report, f, indent=1)
    print(f'PEYDOOR_RUN: mode={tag} ok={ok} errors={len(errors)}', flush=True)


if __name__ == '__main__':
    main()
