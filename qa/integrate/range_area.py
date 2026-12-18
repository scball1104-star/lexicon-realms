"""The training range's area and buff numbers in the real game (BACKLOG 198), at 1280x800, 390x844 and 844x390.

    python tools/dev/serve.py --port 9211                       (in another shell)
    python qa/integrate/range_area.py [base_url] [--shots DIR] [--only desk,tall,wide]

Real clicks and taps. A Wayfinder with Storm Quiver on a Pack of 5 (the jump, its uptime and what it added); a Mender with
Blessing of Flame and Chorus on Boss and 4; a Warden's Sweeping Blow on Boss and 4 with its ring on the stage, then the
tapped hit's Area part. Every button at least 44 px, nothing wider than the screen, no console errors. A 5-frame strip of a
ring landing. Uses Page, check and open_range from range_ui.py. Prints RANGE_AREA_DONE pass=<n> fail=<n>.
"""
import os, sys, time

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
argv = sys.argv[1:]


def opt(name, default):
    if name in argv:
        i = argv.index(name); v = argv[i + 1]; del argv[i:i + 2]
        return v
    return default


SHOTS = opt('--shots', os.path.join(ROOT, 'qa', 'out', 'range_area'))
ONLY = opt('--only', 'desk,tall,wide').split(',')
BASE = argv[0] if argv else 'http://127.0.0.1:9211/index.html'
sys.argv = ['range_ui.py', BASE, '--shots', SHOTS]
sys.path.insert(0, os.path.dirname(__file__))
import range_ui as U                       # noqa: E402  (its argv is ours)
from playwright.sync_api import sync_playwright  # noqa: E402

check = U.check
AREA = "() => { const x = window.__rangeArea; return x; }"
STATE = """async () => { const m = await import(new URL('src/range/range_open.js', location.href).href); const x = m.rangeProbe(); if (!x || !x.S) return null;
  return { skills: x.S.skills, buffs: x.S.buffs, rings: x.rings, place: x.S.place, bar: x.build.bar, cls: x.build.cls, total: x.S.total, secs: x.S.seconds }; }"""


def state(P):
    return P.ev(STATE)


def bar_has(P, phone, ids):
    """Put these skills on the bar (taking the last others off when it is full)."""
    if phone:
        P.press('m:build')
    P.press('t:skills'); P.settled('skills')
    for sid in ids:
        bar = P.probe()['build']['bar']
        if sid in bar:
            continue
        if len(bar) >= 8:
            drop = next(b for b in reversed(bar) if b not in ids)
            P.press(f's:{drop}'); P.settled('drop')
        P.press(f's:{sid}'); P.settled(sid)
    check(all(s in P.probe()['build']['bar'] for s in ids), f'{P.name}: {ids} on the bar')
    if phone:
        P.press('m:fight')


def fight(P, secs, speed='x:5'):
    P.press('reset'); P.p.wait_for_timeout(100)
    if not P.probe()['play']['auto']:
        P.press('auto')
    P.press(speed); P.p.wait_for_timeout(int(secs * 1000)); P.press('x:1')


def strip(P, name, want):
    """Five frames of the stage, 0.2 s apart, from when a ring of `want` lands."""
    t0 = time.time()
    while time.time() - t0 < 30:
        r = [x for x in (state(P) or {}).get('rings') or [] if x['skill'] == want and x['age'] < 0.4]
        if r:
            break
        P.p.wait_for_timeout(30)
    check(bool(r), f'{P.name}: a {want} ring landed for the strip')
    el = P.p.locator('#lr-range .stage')
    el.scroll_into_view_if_needed()
    files = []
    for i in range(5):
        f = os.path.join(SHOTS, f'{P.name}_{name}_f{i}.png'); el.screenshot(path=f); files.append(f); P.p.wait_for_timeout(200)
    try:
        from PIL import Image
        ims = [Image.open(f) for f in files]
        w, h = ims[0].size
        out = Image.new('RGB', (w, h * 5 + 8 * 4), (7, 6, 13))
        for i, im in enumerate(ims):
            out.paste(im, (0, i * (h + 8)))
        out.save(os.path.join(SHOTS, f'{P.name}_{name}_strip.png'))
        for f in files:
            os.remove(f)
    except ImportError:
        pass


def run(browser, name, w, h, touch):
    print(f'== {name} {w}x{h}', flush=True)
    P = U.Page(browser, name, w, h, touch, f'touch={1 if touch else 0}')
    U.open_range(P, 'Training range')
    tab = (lambda t: P.press(f'm:{t}')) if touch else (lambda t: None)
    # Wayfinder, Storm Quiver, Pack of 5
    P.press('c:wayfinder'); P.settled('wayfinder')
    bar_has(P, touch, ['wayfinder_storm_quiver', 'wayfinder_volley', 'wayfinder_quick_shot'])
    tab('fight'); P.press('ot:pack'); P.settled('pack')
    fight(P, 3.5)
    s = state(P)
    check(s and len(s['place']['foes']) == 5, f'{name}: a pack of five stands')
    storm = next((b for b in s['buffs'] if b['id'] == 'wayfinder_storm_quiver'), None)
    check(storm and storm['upOnYou'] > 0.5 and storm['added'] > 0, f'{name}: Storm Quiver is up {storm and storm["upOnYou"]} and added {storm and round(storm["added"])}')
    jumped = [k for k in s['skills'] if k['onOthers'] > 0]
    check(jumped and all(k['mostFoes'] >= 2 for k in jumped), f'{name}: shots reach more than one foe {[(k["id"], k["foesPerUse"], k["mostFoes"]) for k in s["skills"]]}')
    txt = P.text()
    check('Jumps to 1 more foe within 3 tiles for 50%' in txt and 'Storm Quiver' in P.text('#lr-range .sum.buff') and 'Up on you' in txt, f'{name}: the area and buff panels say it in words')
    P.fits('area and buffs')
    P.ev('() => document.querySelector("#lr-range .arow").scrollIntoView({ block: "start" })'); P.shot('01_wayfinder_area_buffs')
    P.ev('() => document.querySelector("#lr-range .stage").scrollIntoView({ block: "start" })')
    P.press('x:1'); P.press('auto'); P.p.wait_for_timeout(9000)       # auto-play spends the Focus on cheaper shots first: refill, then Volley by hand
    P.press('p:wayfinder_volley'); strip(P, '02_volley_ring', 'wayfinder_volley')
    # Mender, Blessing of Flame and Chorus, Boss and 4
    tab('build'); P.press('c:mender'); P.settled('mender')
    bar_has(P, touch, ['mender_blessing_flame', 'mender_chorus'])
    tab('fight'); P.press('ot:bosspack'); P.settled('boss and 4'); P.press('os:close'); P.settled('close')
    fight(P, 4)
    s = state(P)
    bl = next((b for b in s['buffs'] if b['id'] == 'mender_blessing'), None)
    check(bl and bl['upOnYou'] > 0.8 and 0.05 < bl['share'] < 0.09, f'{name}: Blessing of Flame up {bl and bl["upOnYou"]}, {bl and bl["share"]} of the damage (x1.08 is 7.4%)')
    ch = next((k for k in s['skills'] if k['id'] == 'mender_chorus'), None)
    check(ch and ch['mostFoes'] == 5 and ch['onOthers'] > ch['onMain'], f'{name}: Chorus reaches the boss and its four {ch and (ch["mostFoes"], round(ch["onMain"]), round(ch["onOthers"]))}')
    check(P.ev('() => document.querySelector("#lr-range .stage").getBoundingClientRect().width') > 0, f'{name}: the stage shows')
    P.ev('() => document.querySelector("#lr-range .buff").scrollIntoView({ block: "center" })'); P.shot('03_mender_blessing'); P.fits('mender')
    # Warden, Sweeping Blow on Boss and 4, then the tapped hit
    tab('build'); P.press('c:warden'); P.settled('warden')
    bar_has(P, touch, ['warden_sweeping_blow'])
    tab('fight'); P.press('ot:bosspack'); P.settled('boss and 4')
    P.press('reset'); P.p.wait_for_timeout(100); P.press('x:1')
    if not P.probe()['play']['auto']:
        P.press('auto')
    P.ev('() => document.querySelector("#lr-range .stage").scrollIntoView({ block: "start" })')
    rg, t0 = [], time.time()
    while not rg and time.time() - t0 < 20:
        P.p.wait_for_timeout(40)
        rg = [r for r in (state(P) or {}).get('rings') or [] if r['skill'] == 'warden_sweeping_blow' and r['age'] < 0.3]
    P.p.wait_for_timeout(120); P.shot('04_sweep_cone')
    check(rg and rg[0]['shape'] == 'cone' and rg[0]['radius'] == 32 and rg[0]['hit'] >= 3, f'{name}: Sweeping Blow draws its cone, 2 tiles, on the stage ({rg and rg[0]["hit"]} hit)')
    strip(P, '06_sweep_strip', 'warden_sweeping_blow')
    P.press('auto')
    s = state(P)
    sw = next((k for k in s['skills'] if k['id'] == 'warden_sweeping_blow'), None)
    check(sw and sw['mostFoes'] >= 3, f'{name}: Sweeping Blow reached {sw and sw["mostFoes"]} of the five')
    P.p.wait_for_timeout(1500)
    row = P.p.locator('#lr-range .log .hrow', has_text='Sweeping Blow').first
    row.scroll_into_view_if_needed(); (row.tap if touch else row.click)(); P.p.wait_for_selector('#lr-range .page', timeout=5000)
    page = P.text('#lr-range .page')
    check('Reach: Cone, 2 tiles long, 120 degrees wide, up to 4 foes' in page and 'This cast: reached' in page, f'{name}: the tapped hit has its Area part')
    P.ev('() => document.querySelector("#lr-range .areabox").scrollIntoView({ block: "center" })'); P.shot('05_hit_area'); P.fits('hit sheet')
    P.p.keyboard.press('Escape')
    P.press('ot:one'); P.settled('one')
    P.close_out()


def main():
    os.makedirs(SHOTS, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=U.GPU)
        try:
            for key, args in [('desk', (1280, 800, False)), ('tall', (390, 844, True)), ('wide', (844, 390, True))]:
                if key not in ONLY:
                    continue
                try:
                    run(browser, key, *args)
                except Exception as e:
                    check(False, f'{key} stopped: {type(e).__name__}: {str(e)[:400]}')
        finally:
            browser.close()
    print(f'RANGE_AREA_DONE pass={U.ran["ok"]} fail={U.ran["bad"]}', flush=True)
    return 1 if U.ran['bad'] else 0


if __name__ == '__main__':
    sys.exit(main())
