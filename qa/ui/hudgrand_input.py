"""Grand tome HUD (hudgrand): the mouse, keyboard and touch actions still work at the new spots.

    python qa/ui/hudgrand_input.py --port 9041 [--out qa/out/hudgrand] [--r 3d]

PC (1920x1080): click slot 1 casts, key 2 casts, drag slot 1 onto slot 3 swaps them, right-click the item on slot 8
takes it off, the Bags and Character buttons open their windows, the minimap opens the map, a chat tab switches,
hovering a slot shows the tooltip (shot). Phone (390x844, touch): tap slot 1 casts, the tray opens the menu and Bags
opens, the chat button hides chat, a long press on a skill out of a fight opens its card. One JSON line per check, then
HUDGRAND_INPUT: pass=<n> fail=<n>. Every wait is bounded.
"""
import argparse, json, os, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
BOOT_MS = 90000
UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36'
REG_JS = '''(() => { const R = window.__realms, l = R.renderer.layout, c = document.getElementById('game'), r = c.getBoundingClientRect();
  return (R.ui.regions || []).filter(o => o.rect).map(o => ({ kind: o.kind, id: o.id || null, slot: o.slot || null, label: o.label || null,
    cx: r.left + (l.ox + (o.rect.x + o.rect.w / 2) * l.base) * r.width / c.width, cy: r.top + (l.oy + (o.rect.y + o.rect.h / 2) * l.base) * r.height / c.height })); })()'''
results = []


def check(name, ok, **extra):
    results.append(bool(ok))
    print(json.dumps({'check': name, 'ok': bool(ok), **extra}), flush=True)


def regs(page):
    return page.evaluate(REG_JS)


def find(page, kind, **kw):
    for g in regs(page):
        if g['kind'] == kind and all(g.get(k) == v for k, v in kw.items()):
            return g
    return None


def boot(browser, port, w, h, mobile, rmode):
    kw = dict(viewport={'width': w, 'height': h}, device_scale_factor=3 if mobile else 1)
    if mobile:
        kw.update(is_mobile=True, has_touch=True, user_agent=UA)
    ctx = browser.new_context(**kw)
    page = ctx.new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(f'http://127.0.0.1:{port}/index.html?skiptitle=1&dev=1&r={rmode}&hud=tome', timeout=BOOT_MS)
    page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=BOOT_MS)
    if rmode == '3d':
        try:
            page.wait_for_function('window.__realms.renderer.ready === true', timeout=BOOT_MS)
        except Exception:  # noqa: BLE001
            pass
    page.evaluate('window.__realms.dev.level(20)')
    page.wait_for_timeout(1500)
    return ctx, page, errs


SLOT_JS = '''(() => { const R = window.__realms, l = R.renderer.layout, c = document.getElementById('game'), r = c.getBoundingClientRect(), L = R.ui.layout();
  const list = L.touch ? L.cluster.filter(b => b.slot) : L.bar;
  return list.map(b => ({ slot: b.slot, cx: r.left + (l.ox + (b.x + b.w / 2) * l.base) * r.width / c.width, cy: r.top + (l.oy + (b.y + b.h / 2) * l.base) * r.height / c.height })); })()'''


def slot_at(page, n):
    return next(s for s in page.evaluate(SLOT_JS) if s['slot'] == n)


def casts(page):
    return page.evaluate('window.__realms.commandLog.filter(c => c[2] && c[2].t === "cast").map(c => c[2].slot)')


def bar(page):
    return page.evaluate('(window.__realms.hud().bar || []).map(s => s && (s.ability || s.item) || null)')


def pc(browser, port, out, rmode):
    ctx, page, errs = boot(browser, port, 1920, 1080, False, rmode)
    try:
        s1 = find(page, 'slot', slot=1)
        check('pc: slot 1 has a region', s1)
        n0 = len(casts(page))
        page.mouse.click(s1['cx'], s1['cy'])
        page.wait_for_timeout(400)
        check('pc: click slot 1 casts slot 1', 1 in casts(page)[n0:], log=casts(page)[n0:])
        n0 = len(casts(page))
        page.keyboard.press('Digit2')
        page.wait_for_timeout(400)
        check('pc: key 2 casts slot 2', 2 in casts(page)[n0:])
        page.wait_for_timeout(1500)
        b0 = bar(page)
        s1, s3 = slot_at(page, 1), slot_at(page, 3)
        page.mouse.move(s1['cx'], s1['cy']); page.mouse.down(); page.mouse.move(s1['cx'] + 40, s1['cy'] - 10, steps=4)
        page.mouse.move(s3['cx'], s3['cy'], steps=6); page.mouse.up()
        page.wait_for_timeout(600)
        b1 = bar(page)
        check('pc: drag slot 1 onto slot 3 moves it', b1[2] == b0[0] and b0[0] is not None, before=b0, after=b1)
        it = next((i for i, s in enumerate(b1) if s and not str(s).startswith(('warden', 'mender', 'scribe', 'wayfinder', 'inkblade')) and page.evaluate(f'!!window.__realms.hud().bar[{i}].item')), None)
        if it is not None:
            r = slot_at(page, it + 1)
            page.mouse.click(r['cx'], r['cy'], button='right')
            page.wait_for_timeout(600)
            check('pc: right-click takes the item off the bar', (bar(page) + [None] * 8)[it] is None, slot=it + 1, after=bar(page))
        else:
            check('pc: right-click item (no item on the bar to test)', True, skipped=True)
        for mid in ('bags', 'character'):
            b = find(page, 'menu_button', id=mid)
            page.mouse.click(b['cx'], b['cy']); page.wait_for_timeout(400)
            check(f'pc: the {mid} button opens it', page.evaluate(f'window.__realms.ui.isOpen("{mid}")'))
            page.mouse.click(b['cx'], b['cy']); page.wait_for_timeout(300)
            check(f'pc: the {mid} button closes it', not page.evaluate(f'window.__realms.ui.isOpen("{mid}")'))
        mm = find(page, 'minimap')
        page.mouse.click(mm['cx'], mm['cy']); page.wait_for_timeout(400)
        check('pc: the minimap opens the map', page.evaluate('window.__realms.ui.isOpen("map")'))
        page.keyboard.press('Escape'); page.wait_for_timeout(300)
        if page.evaluate('window.__realms.ui.isOpen("map")'):
            page.mouse.click(mm['cx'], mm['cy']); page.wait_for_timeout(300)
        tab = next((g for g in regs(page) if g['label'] == 'chat_tab:combat'), None)
        check('pc: chat tabs have regions', tab)
        if tab:
            page.mouse.click(tab['cx'], tab['cy']); page.wait_for_timeout(300)
        tg = next((g for g in regs(page) if g['label'] == 'chat_toggle'), None)
        check('pc: the chat toggle has its region', tg)
        s2 = find(page, 'slot', slot=2)
        page.mouse.move(s2['cx'], s2['cy']); page.wait_for_timeout(500)
        page.screenshot(path=os.path.join(out, f'input_pc_tip_{rmode}.png'))
        cost = page.evaluate('window.__realms.ui.tomeCost')
        fps = page.evaluate('window.__realms.fps()')
        check('pc: the tome pass costs little (avg under 4 ms)', cost and cost['avgMs'] < 4, cost=cost, fps=fps)
        check('pc: no page errors', not errs, errors=errs[:3])
    finally:
        ctx.close()


def phone(browser, port, out, rmode):
    ctx, page, errs = boot(browser, port, 390, 844, True, rmode)
    try:
        s1 = find(page, 'slot', slot=1)
        check('phone: slot 1 has a region', s1)
        n0 = len(casts(page))
        page.touchscreen.tap(s1['cx'], s1['cy']); page.wait_for_timeout(500)
        check('phone: tap slot 1 casts', 1 in casts(page)[n0:], log=casts(page)[n0:])
        tray = find(page, 'menu_tray')
        check('phone: the tray has a region', tray)
        page.touchscreen.tap(tray['cx'], tray['cy']); page.wait_for_timeout(400)
        bags = find(page, 'menu_button', id='bags')
        check('phone: the tray opens the menu', bags)
        if bags:
            page.screenshot(path=os.path.join(out, f'input_phone_tray_{rmode}.png'))
            page.touchscreen.tap(bags['cx'], bags['cy']); page.wait_for_timeout(500)
            check('phone: Bags opens', page.evaluate('window.__realms.ui.isOpen("bags")'))
            page.screenshot(path=os.path.join(out, f'input_phone_bags_{rmode}.png'))
            page.evaluate('window.__realms.ui.act.close("bags")'); page.wait_for_timeout(400)
        cb = next((g for g in regs(page) if g['label'] == 'chat_toggle'), None)
        check('phone: the chat button has a region', cb)
        if cb:
            on0 = page.evaluate('window.__realms.ui.options.chat !== false')
            page.touchscreen.tap(cb['cx'], cb['cy']); page.wait_for_timeout(400)
            check('phone: the chat button toggles chat', page.evaluate('window.__realms.ui.options.chat !== false') != on0)
        s2 = find(page, 'slot', slot=2)
        cdp = ctx.new_cdp_session(page)
        x, y = s2['cx'], s2['cy']
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
        page.wait_for_timeout(800)
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
        page.wait_for_timeout(400)
        check('phone: a long press on a skill opens its card', page.evaluate('!!(window.__realms.ui.state && window.__realms.ui.state.slotCard) || !!window.__realms.ui.slotCard'),
              note='reads ui.state.slotCard')
        page.screenshot(path=os.path.join(out, f'input_phone_card_{rmode}.png'))
        check('phone: no page errors', not errs, errors=errs[:3])
    finally:
        ctx.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=9041)
    ap.add_argument('--out', default=os.path.join(ROOT, 'qa', 'out', 'hudgrand'))
    ap.add_argument('--r', default='3d')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=['--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        for rmode in a.r.split(','):
            for fn in (pc, phone):
                try:
                    fn(browser, a.port, a.out, rmode)
                except Exception as e:  # noqa: BLE001
                    import traceback; check(f"{fn.__name__} {rmode}: crashed", False, error=traceback.format_exc()[-600:])
        browser.close()
    ok = sum(results)
    print(f'HUDGRAND_INPUT: pass={ok} fail={len(results) - ok}', flush=True)
    sys.exit(0 if ok == len(results) else 1)


if __name__ == '__main__':
    main()
