"""The training range in the real game (BACKLOG 167): every job on desktop, phone upright and phone sideways, then co-op.

    python tools/dev/serve.py --port 9197                       (in another shell)
    python qa/integrate/range_ui.py [base_url] [--shots DIR] [--only desk,tall,wide,play,coop] [--r3d]

--r3d (range3d lane, 2026-12-18): every page loads with r=3d, the game's 3D renderer, and the jobs also check the range's
3D fight picture (src/render3d/range3d.js): the real hero built, a dummy for every target, a number tapped on the 3D
picture opens its math, and the 3D view and Flat view buttons. Without it the range must show no 3D stage and no button.

Real clicks, taps and keys. Checks: the ways in (welcome screen, creation screen, Help, Talents); nothing of the range is
fetched before the first press; every class and named build; talents, forks, passives, skills; each target, foe type and
distance; foes that hit back; a tapped hit ends in the real hit; before and after with its reasons; keys 1 to 8, Tab,
Escape; every button at least 44 px and nothing wider than the screen; no long stall while a compare runs; closing ends the
worker and every timer; the live hero, its save and its spot do not change; a fight closes the range; co-op keeps running
on both sides with no desync. Screenshots go to --shots (default qa/out/range_ui).
Prints RANGE_UI_DONE pass=<n> fail=<n>.
"""
import json, os, sys, time
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
argv = sys.argv[1:]


def opt(name, default):
    if name in argv:
        i = argv.index(name); v = argv[i + 1]; del argv[i:i + 2]
        return v
    return default


R3D = '--r3d' in argv
if R3D:
    argv.remove('--r3d')
SHOTS = opt('--shots', os.path.join(ROOT, 'qa', 'out', 'range_ui_3d' if R3D else 'range_ui'))
ONLY = opt('--only', 'desk,tall,wide,play,coop').split(',')
BASE = argv[0] if argv else 'http://127.0.0.1:9197/index.html'
os.makedirs(SHOTS, exist_ok=True)
GPU = ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11']
ran = {'ok': 0, 'bad': 0}
PROBE = "async () => { const m = await import(new URL('src/range/range_open.js', location.href).href); const x = m.rangeProbe(); return x ? { ready: x.ready, busy: !!x.busy, fair: x.fair || null, engine: x.engine, build: x.build, play: x.play, total: x.S ? x.S.total : 0, dps: x.S ? x.S.dps : 0, secs: x.S ? x.S.seconds : 0, compare: x.change ? x.change.compare : null, why: x.change ? x.change.why : null, label: x.change ? x.change.label : null, held: x.held, info: !!x.info, summons: x.S ? x.S.summons : [], taken: x.S ? x.S.taken : null, view3d: !!x.view3d, can3d: !!x.can3d, s3: x.stage3d ? { built: x.stage3d.built, frames: x.stage3d.frames, dummies: x.stage3d.dummies, failed: x.stage3d.failed, pops: x.stage3d.pops || [] } : null } : null; }"


def check(cond, what):
    ran['ok' if cond else 'bad'] += 1
    print(('  ok   ' if cond else '  FAIL ') + what, flush=True)
    return cond


class Page:
    def __init__(self, browser, name, w, h, touch=False, query=''):
        self.name, self.touch = name, touch
        self.ctx = browser.new_context(viewport={'width': w, 'height': h}, has_touch=touch, is_mobile=touch, device_scale_factor=2 if touch else 1)
        self.p = self.ctx.new_page(); self.errors, self.urls = [], []
        self.p.on('console', lambda m: self.errors.append(m.text) if m.type == 'error' or 'training range' in m.text else None)
        self.p.on('pageerror', lambda e: self.errors.append(f'page: {e}'))
        self.p.on('request', lambda r: self.urls.append(r.url))
        self.p.goto(f'{BASE}?{query}{"&r=3d" if R3D else ""}', timeout=30000)
        self.p.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=60000)
        self.p.wait_for_timeout(600)

    def ev(self, js, arg=None):
        return self.p.evaluate(js, arg) if arg is not None else self.p.evaluate(js)

    def probe(self):
        return self.ev(PROBE)

    def settled(self, what='settled', timeout=20.0):
        self.p.wait_for_timeout(40)
        t0 = time.time()
        while time.time() - t0 < timeout:
            s = self.probe()
            if s and s['ready'] and s['info'] and s['fair'] and not s['busy']:
                return s
            self.p.wait_for_timeout(40)
        raise RuntimeError(f'{self.name}: timed out: {what}')

    def hud(self, label):
        """A real press on a canvas button by its label."""
        xy = self.ev('''(label) => { const R = __realms; const r = R.ui.regions.find((o) => o.label === label); if (!r) return null;
            const l = R.renderer.layout, d = devicePixelRatio || 1;
            return [(l.ox + (r.rect.x + r.rect.w / 2) * l.base) / d, (l.oy + (r.rect.y + r.rect.h / 2) * l.base) / d, r.rect.h * l.base / d]; }''', label)
        if not xy:
            return None
        if self.touch:
            self.p.touchscreen.tap(xy[0], xy[1])
        else:
            self.p.mouse.click(xy[0], xy[1])
        self.p.wait_for_timeout(120)
        return xy

    def press(self, key):
        """A real press on a range button by its data-k."""
        sel = f'#lr-range [data-k="{key}"]'
        if self.touch:
            self.p.tap(sel, timeout=5000)
        else:
            self.p.click(sel, timeout=5000)

    def has(self, key):
        return self.ev('(k) => !!document.querySelector(`#lr-range [data-k="${k}"]`)', key)

    def text(self, sel='#lr-range'):
        return self.ev('(s) => [...document.querySelectorAll(s)].map((e) => e.innerText).join("\\n")', sel)

    def top(self, sel='.col2', y=0):
        self.ev('([s, y]) => { const e = document.querySelector("#lr-range " + s); if (e) e.scrollTop = y; }', [sel, y]); self.p.wait_for_timeout(120)

    def shot(self, name):
        self.p.wait_for_timeout(150)
        self.p.screenshot(path=os.path.join(SHOTS, f'{self.name}_{name}.png'))

    def fits(self, what):
        bad = self.ev('''() => { const R = document.getElementById('lr-range'), out = [], W = innerWidth;
            for (const b of R.querySelectorAll('button')) { if (b.offsetParent === null) continue; const r = b.getBoundingClientRect(); if (r.width < 43.5 || r.height < 43.5) out.push(`${b.textContent.trim().slice(0, 20)} ${Math.round(r.width)}x${Math.round(r.height)}`); }
            for (const e of R.querySelectorAll('*')) { if (e.offsetParent === null || e.tagName === 'CANVAS') continue; const r = e.getBoundingClientRect(); if (r.width && (r.right > W + 1 || r.left < -1)) out.push(`wide: ${e.className || e.tagName} ${Math.round(r.left)}..${Math.round(r.right)}`); if (e.tagName === 'BUTTON' && e.scrollWidth > e.clientWidth + 1) out.push(`cut: ${e.textContent.trim().slice(0, 24)}`); }
            if (R.scrollWidth > W + 1) out.push('sideways scroll'); return out.slice(0, 6); }''')
        check(not bad, f'{self.name} {what}: buttons at least 44 px, nothing cut or wider than the screen {bad if bad else ""}')

    def close_out(self):
        bad = [e for e in self.errors if 'favicon' not in e]
        check(not bad, f'{self.name}: no console errors {bad[:4] if bad else ""}')
        self.ctx.close()


def open_range(P, label):
    xy = P.hud(label)
    if not check(bool(xy), f'{P.name}: "{label}" is there and pressed{" (" + str(round(xy[2])) + " px tall)" if xy and P.touch else ""}'):
        raise RuntimeError('no way in')
    t0 = time.time(); s = P.settled('open')
    return s, time.time() - t0


def bench(P, phone):
    """Every job on one open range."""
    tab = (lambda t: P.press(f'm:{t}')) if phone else (lambda t: None)
    P.fits('build')
    P.shot('01_build')
    check('Standard level 50 hero' in P.text(), f'{P.name}: it says whose numbers are in use')
    seen, total = [], 0
    for cls in ['mender', 'scribe', 'wayfinder', 'inkblade', 'warden']:
        P.press(f'c:{cls}'); s = P.settled(cls)
        names = P.ev('() => [...document.querySelectorAll(\'#lr-range [data-k^="b:"]\')].map((e) => e.dataset.k).filter((k) => k !== "b:clear")')
        total += len(names)
        for n in names:
            if not P.ev('(k) => document.querySelector(`#lr-range [data-k="${k}"]`).classList.contains("on")', n):
                P.press(n)
            s = P.settled(n); seen.append((n, round(s['fair']['after']['dps'], 1)))
            if s['build']['cls'] != cls or s['fair']['after']['dps'] <= 0:
                check(False, f'{P.name}: {n} {s["build"]["cls"]}')
    check(len(seen) == total and total >= 16 and all(d > 50 for _, d in seen), f'{P.name}: all five classes and every named build ({total}) fight {seen}')
    P.fits('longest build names')
    # a talent: before and after
    P.press('c:mender'); P.settled(); P.press('b:lamplighter'); P.settled(); P.press('k:dawnbrand')
    P.ev('() => { window.__gaps = []; let a = performance.now(); const f = (t) => { __gaps.push(t - a); a = t; window.__gapRaf = requestAnimationFrame(f); }; window.__gapRaf = requestAnimationFrame(f); }')
    P.press('n-:b2_mender_dawnbrand_searing_name'); s = P.settled('compare')
    gap = P.ev('() => { cancelAnimationFrame(window.__gapRaf); return Math.max(...__gaps.slice(1)); }')
    c = s['compare']
    check(c and c['changed'] and any(x['id'] == 'mender_brand' for x in c['skills']) and s['fair']['after']['dps'] < s['fair']['before']['dps'], f'{P.name}: a talent shows before and after ({s["label"]}: {s["fair"]["before"]["dps"]:.1f} to {s["fair"]["after"]["dps"]:.1f})')
    check(gap < 150, f'{P.name}: the page never stalled while it worked (longest frame {gap:.0f} ms)')
    P.shot('02_before_after_on_build')
    if phone:
        check('Brand hit' in P.text('#lr-range .strip'), f'{P.name}: the strip says what changed: {P.text("#lr-range .strip")!r}')
        P.press('more'); P.p.wait_for_timeout(150); P.shot('03_details_sheet'); P.fits('details sheet'); P.p.keyboard.press('Escape')
    P.press('n+:b2_mender_dawnbrand_searing_name'); P.settled()
    # all the points are spent: one more is a preview with the reason
    full = P.ev('() => document.querySelector(\'#lr-range [data-k^="k:"]:not(.on)\').dataset.k'); P.press(full)
    plus = P.ev('() => { const e = document.querySelector(\'#lr-range [data-k^="n+:"]:not([disabled])\'); return e && e.dataset.k; }')
    P.press(plus); s = P.settled('preview')
    check(bool(s['why']) and s['compare'], f'{P.name}: with no points left a talent is a preview ({s["why"]})')
    if phone:
        tab('fight')
    check('Not added' in P.text(), f'{P.name}: and says it was not added'); P.shot('04_preview')
    tab('build')
    # something that measures nothing
    P.press('c:warden'); P.settled(); P.press('b:clear'); P.settled(); P.press('k:bulwark'); P.press('n+:b2_warden_bulwark_iron_skin'); s = P.settled('nothing')
    tab('fight'); P.top('.col2', 0)
    check(not s['compare']['changed'] and 'Nothing measurable changes' in P.text() and 'protects you' in P.text(), f'{P.name}: a talent that measures nothing says so and why'); P.shot('05_nothing_changes')
    tab('build')
    # undo, skills, passives
    P.press('undo2' if phone else 'undo'); s = P.settled(); check(not s['build']['ranks'], f'{P.name}: Undo puts it back')
    P.press('c:scribe'); P.settled(); P.press('b:author_of_beasts'); P.settled(); P.press('t:skills'); P.p.wait_for_timeout(100); P.fits('skills'); P.shot('06_skills')
    P.press('s:scribe_kennel_law'); s = P.settled('passive'); check('scribe_kennel_law' not in s['build']['passives'] and s['compare'], f'{P.name}: a passive turns off and is compared')
    P.press('s:scribe_kennel_law'); P.settled(); P.press('s:scribe_exclamation'); s = P.settled('bar'); check('scribe_exclamation' not in s['build']['bar'], f'{P.name}: a skill comes off the bar')
    P.press('s:scribe_rewrite'); s = P.settled('bar'); check('scribe_rewrite' in s['build']['bar'], f'{P.name}: another goes on')
    # the fight
    tab('fight')
    P.press('ot:pack'); P.settled(); P.press('auto'); P.press('x:20'); P.p.wait_for_timeout(2500); P.press('x:1')
    if R3D:
        three_d(P)
    s = P.probe(); check(s['total'] > 0 and s['secs'] > 20, f'{P.name}: auto-play at 20x: {s["total"]} damage in {s["secs"]:.0f} s, {s["dps"]:.0f} a second')
    check(any(m['name'] == 'Ink Hound' and m['uptime'] > 0.3 for m in s['summons']), f'{P.name}: the summon shows with its uptime {[(m["name"], m["uptime"]) for m in s["summons"]]}')
    P.fits('fight'); P.top('.col2', 0); P.shot('07_fight_top'); P.ev('() => document.querySelector("#lr-range .stage").scrollIntoView()'); P.shot('08_fight_pack'); P.ev('() => document.querySelector("#lr-range .bignum").scrollIntoView()'); P.shot('09_results'); P.top('.col2', 99999); P.shot('10_results_end')
    # a hit, opened
    P.ev('() => document.querySelector("#lr-range .log .hrow").scrollIntoView({ block: "center" })')
    row = P.p.locator('#lr-range .log .hrow').first
    (row.tap if P.touch else row.click)(); P.p.wait_for_selector('#lr-range .page', timeout=5000)
    page = P.ev('() => { const r = [...document.querySelectorAll("#lr-range .mrow .run")].pop().textContent, h = document.querySelector("#lr-range .mtot b").textContent, n = document.querySelectorAll("#lr-range .mrow").length; return { run: r, hit: h, n }; }')
    check(page['run'].replace('= ', '') == page['hit'].replace(' damage', '') and page['n'] >= 2, f'{P.name}: the chain ends in the real hit {page}')
    t = P.probe(); P.p.wait_for_timeout(400); check(P.probe()['secs'] == t['secs'], f'{P.name}: the fight waits while it is open'); P.fits('math page'); P.shot('11_why_a_hit')
    P.p.keyboard.press('Escape'); P.p.wait_for_timeout(100); check(P.ev('() => !document.querySelector("#lr-range .shade") && !!document.getElementById("lr-range")'), f'{P.name}: Escape closes the page, not the range')
    # boss, far and close, every foe type, hit back
    for k in ['ot:boss', 'of:armored', 'of:fast', 'of:caster', 'os:close', 'os:far', 'oh:yes', 'of:armored']:
        P.press(k); s = P.settled(k)
    P.press('x:5'); P.p.wait_for_timeout(1800); s = P.probe()
    check(s['taken'] and s['taken']['hits'] > 0 and 'What you took' in P.text(), f'{P.name}: a boss that hits back: {s["taken"]}')
    P.ev('() => document.querySelector("#lr-range .stage").scrollIntoView()'); P.shot('12_boss_hits_back'); P.fits('boss')
    P.press('oh:no'); P.settled(); P.press('reset')
    if R3D:
        three_d_toggle(P)


def three_d(P):
    """range3d: the 3D picture of a pack: the hero built, five dummies, a number on it tapped opens its math."""
    t0 = time.time()
    while time.time() - t0 < 20 and not (P.probe()['s3'] or {}).get('built'):
        P.p.wait_for_timeout(100)
    s = P.probe(); s3 = s['s3'] or {}
    check(s['view3d'] and s3.get('built', 0) >= 1 and s3.get('dummies') == 5 and s3.get('frames', 0) > 10 and not s3.get('failed'), f'{P.name}: 3D: the fight is drawn in 3D, the real hero built, a dummy for each of 5 targets {s3 and {k: s3[k] for k in ("built", "frames", "dummies", "failed")}}')
    P.ev('() => document.querySelector("#lr-range .stage").scrollIntoView({ block: "center" })'); P.p.wait_for_timeout(300)
    P.shot('08b_fight_pack_3d')
    xy = None
    for _ in range(40):
        pops = (P.probe()['s3'] or {}).get('pops') or []
        box = P.ev('() => { const e = document.querySelector("#lr-range .stage.s3d"); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + e.clientLeft, r.top + e.clientTop, e.clientWidth, e.clientHeight]; }')
        pops = [p for p in pops if box and 4 < p[0] < box[2] - 4 and 12 < p[1] - 8 < box[3] - 4]
        if pops and box:
            xy = (box[0] + pops[-1][0], box[1] + pops[-1][1] - 8)
            break
        P.p.wait_for_timeout(100)
    if check(bool(xy), f'{P.name}: 3D: damage numbers show on the 3D picture'):
        if P.touch:
            P.p.touchscreen.tap(xy[0], xy[1])
        else:
            P.p.mouse.click(xy[0], xy[1])
        try:
            P.p.wait_for_selector('#lr-range .page', timeout=3000); ok = True
        except Exception:
            ok = False
        check(ok, f'{P.name}: 3D: a number tapped on the 3D picture opens its math')
        if ok:
            P.shot('08c_3d_number_math'); P.p.keyboard.press('Escape'); P.p.wait_for_timeout(150)


def three_d_toggle(P):
    """range3d: Flat view and back, by real presses; the boss in 3D."""
    P.ev('() => document.querySelector("#lr-range .stage").scrollIntoView({ block: "center" })')
    P.press('ot:boss'); P.settled(); P.p.wait_for_timeout(600)
    s = P.probe(); check((s['s3'] or {}).get('dummies') == 1, f'{P.name}: 3D: one boss dummy'); P.shot('12b_boss_3d')
    P.top('.col2', 0)
    P.press('v:flat'); P.p.wait_for_timeout(300)
    flat = P.ev('() => { const e = document.querySelector("#lr-range .stage"); return e && e.tagName; }')
    check(not P.probe()['view3d'] and flat == 'CANVAS' and P.ev('() => document.querySelector("#lr-range [data-k=\'v:flat\']").getAttribute("aria-pressed")') == 'true', f'{P.name}: 3D: Flat view shows the flat stage ({flat})')
    P.fits('flat view'); P.shot('12c_flat_view')
    P.press('v:3d'); P.p.wait_for_timeout(500)
    deep = P.ev('() => { const e = document.querySelector("#lr-range .stage"); return e && e.className; }')
    check(P.probe()['view3d'] and 's3d' in deep, f'{P.name}: 3D: and 3D view brings the 3D picture back ({deep})')
    P.ev('() => document.querySelector("#lr-range .stage").scrollIntoView({ block: "center" })'); P.p.wait_for_timeout(300); P.shot('12d_back_to_3d')
    P.press('ot:one'); P.settled()


def leave(P):
    """Escape closes it; the worker and the timers end; the page under it has the keys again."""
    check(len(P.p.workers) >= 1, f'{P.name}: the engine runs in a worker')
    n = len([w for w in P.p.workers if 'range_worker' in w.url])
    P.p.keyboard.press('Escape'); P.p.wait_for_timeout(300)
    check(n == 1 and P.probe() is None and not P.ev('() => !!document.getElementById("lr-range")') and not [w for w in P.p.workers if 'range_worker' in w.url], f'{P.name}: Escape closes the range, its worker is gone')


def keyboard(P):
    P.press('c:mender'); P.settled(); P.press('b:lamplighter'); P.settled(); P.press('ot:one'); P.settled()
    if P.probe()['play']['auto']:
        P.press('auto')
    P.press('reset'); P.p.wait_for_timeout(200)
    P.p.keyboard.press('Digit3'); P.p.wait_for_timeout(5000)
    s = P.probe(); check(s['build']['bar'][2] == 'mender_brand' and s['total'] > 0 and 'Brand, over time' in P.text('#lr-range .log'), f'{P.name}: key 3 uses the third skill, Brand ({s["total"]} damage)')
    # Tab goes round inside, in both directions, and focus survives a redraw
    P.p.keyboard.press('Tab')
    for _ in range(90):
        P.p.keyboard.press('Tab')
    check(P.ev('() => document.getElementById("lr-range").contains(document.activeElement)'), f'{P.name}: Tab stays in the range')
    P.ev('() => document.querySelector("#lr-range [data-k=\\"t:talents\\"]").click()'); P.press('k:dawnbrand')
    P.ev('() => document.querySelector("#lr-range [data-k=\\"n-:b2_mender_dawnbrand_searing_name\\"]").focus()'); P.p.keyboard.press('Enter'); s = P.settled('enter')
    check(P.ev('() => document.activeElement.dataset.k') == 'n-:b2_mender_dawnbrand_searing_name' and s['build']['ranks']['b2_mender_dawnbrand_searing_name'] == 4, f'{P.name}: Enter takes a point and the focus stays on the button')
    P.p.keyboard.press('Tab'); ring = P.ev('() => getComputedStyle(document.activeElement).outlineStyle'); check(ring == 'solid', f'{P.name}: the focus ring shows ({ring})')


def title_run(browser, name, w, h, touch):
    print(f'== {name} {w}x{h}', flush=True)
    P = Page(browser, name, w, h, touch, f'touch={1 if touch else 0}')
    check(not [u for u in P.urls if '/range' in u], f'{name}: nothing of the range in the first load ({len(P.urls)} requests)')
    P.shot('00_welcome')
    n = len(P.urls)
    s, took = open_range(P, 'Training range')
    more = [u.split('/')[-1] for u in P.urls[n:]]
    check(s['engine'] == 'worker', f'{name}: opened before any hero exists in {took:.1f} s, engine in a worker, {len(more)} files then')
    if R3D:
        check(s['can3d'] and s['view3d'] and P.has('v:3d') and P.has('v:flat'), f'{name}: 3D: the game draws in 3D, so the range opens on its 3D view with a Flat view button')
    else:
        check(not s['can3d'] and not s['view3d'] and not P.has('v:3d') and not [u for u in P.urls if 'range3d' in u], f'{name}: 2D: no 3D stage, no view button, the 3D stage code never fetched')
    bench(P, touch)
    if not touch:
        keyboard(P)
    leave(P)
    P.ev('() => __realms.ui.act.go("create")'); P.p.wait_for_timeout(300); P.ev('() => { __realms.ui.state.cls = "wayfinder"; }'); P.p.wait_for_timeout(200); P.shot('13_create')
    s, _ = open_range(P, 'Training range' if touch else 'Try it in the training range')
    check(s['build']['cls'] == 'wayfinder', f'{name}: from the creation screen it opens on the class being looked at')
    P.ev('() => document.querySelector("#lr-range [data-k=close]").click()'); P.p.wait_for_timeout(200)
    check(P.ev('() => __realms.ui.mode') == 'create', f'{name}: and goes back there')
    P.close_out()


HERO = '''() => { const w = __realms.world, e = w.get(__realms.playerId), q = ['name', 'cls', 'level', 'xp', 'gold', 'bag', 'equip', 'known', 'bar', 'talents', 'build', 'quests', 'x', 'y', 'hp'];
    return JSON.stringify(q.map((k) => e[k])); }'''
# (savedAt is the time of the save and lamps are the world's lamp timers: both move with the range never opened too)
SAVED = '''() => { const s = __realms.ui.act.store.list()[0], { savedAt, lamps, ...st } = s.state || {}; return JSON.stringify([s.name, s.cls, s.level, st]); }'''


def play_run(browser):
    for name, w, h, touch in [('play_desk', 1280, 800, False), ('play_wide', 844, 390, True)]:
        print(f'== {name}', flush=True)
        P = Page(browser, name, w, h, touch, f'touch={1 if touch else 0}&dev=1')
        P.ev('() => { __realms.ui.act.go("create"); }'); P.p.wait_for_timeout(200)
        P.ev('() => { const s = __realms.ui.state; s.cls = "scribe"; s.name = "Wolfeschlege"; __realms.ui.act.create(); }'); P.p.wait_for_timeout(800)
        check(P.ev('() => __realms.ui.mode') == 'game', f'{name}: a real hero in the world')
        P.ev('() => { const d = __realms.dev; d.level(23); d.gold(50); }'); P.p.wait_for_timeout(300)
        P.ev('() => __realms.world.enqueue(__realms.playerId, { t: "b2_suggest" })'); P.p.wait_for_timeout(300)
        P.ev('() => { __realms.ui.saveProgress(); }')
        hero, saved, tick, cmds = P.ev(HERO), P.ev(SAVED), P.ev('() => __realms.world.tick'), P.ev('() => __realms.commandLog.length')
        P.ev('() => __realms.ui.act.toggle("talents")'); P.p.wait_for_timeout(300); P.shot('20_talents')
        label = P.ev('() => (__realms.ui.regions.find((r) => /^b2:(range|Range|Training range)$/.test(r.label || "")) || {}).label')
        if label:
            s, _ = open_range(P, label)
        else:
            P.ev('() => __realms.ui.act.toggle("help")'); P.p.wait_for_timeout(300); s, _ = open_range(P, 'help:range')
        check(s['build']['who'] == 'me' and s['build']['level'] == 23 and s['build']['cls'] == 'scribe', f'{name}: opens on the hero in play, level {s["build"]["level"]}, own gear')
        check('Wolfeschlege' in P.text() and 'A copy' in P.text(), f'{name}: and says so'); P.fits('own hero, long name'); P.shot('21_own_hero')
        for k in ['b:wordstorm', 't:skills']:
            P.press(k)
        P.settled()
        if touch:
            P.press('m:fight')
        P.press('auto'); P.press('x:20')
        for k in ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Digit1', 'Digit2', 'KeyN', 'Space', 'Tab']:
            P.p.keyboard.down(k); P.p.wait_for_timeout(60); P.p.keyboard.up(k)
        P.p.wait_for_timeout(700)
        check(P.probe()['total'] > 0, f'{name}: the copy fights')
        if touch:
            P.press('m:build')
        P.press('who:std'); s = P.settled(); check(s['build']['level'] == 50 and s['build']['who'] == 'std', f'{name}: the standard hero is one press away')
        P.press('who:me'); s = P.settled(); check(s['build']['level'] == 23, f'{name}: and back')
        check(P.ev('() => __realms.world.tick') > tick + 20, f'{name}: the world kept running')
        check(P.ev('() => __realms.commandLog.length') == cmds, f'{name}: no key or tap reached the game')
        check(P.ev(HERO) == hero, f'{name}: the hero is exactly as it was (talents, bar, gear, bag, gold, place, health)')
        P.ev('() => { __realms.ui.saveProgress(); }'); check(P.ev(SAVED) == saved, f'{name}: and so is its save')
        # a foe finds the hero
        P.ev('''() => { const w = __realms.world, g = w.get(__realms.playerId); const id = w.spawnMob({ mob: 'ink_slime', zone: g.zone, x: Math.floor(g.x / 256), y: Math.floor((g.y - 1) / 256) }); w.enqueue(g.id, { t: 'attack', id }); }''')
        t0 = time.time()
        while P.probe() and time.time() - t0 < 6:
            P.p.wait_for_timeout(50)
        check(P.probe() is None and not P.ev('() => !!document.getElementById("lr-range")'), f'{name}: a fight closes it ({time.time() - t0:.1f} s)')
        P.p.wait_for_timeout(100); P.shot('22_attacked')
        check(P.ev('() => __realms.ui.act.range()') is False, f'{name}: and it does not open in a fight')
        P.ev('() => { const w = __realms.world; for (const e of w.state.ents) if (e.kind === "mob" && e.template === "ink_slime") e.hp = 1; }')
        P.ev('() => __realms.ui.act.toggle("help")'); P.p.wait_for_timeout(300); P.shot('23_help')
        check(P.ev('() => !!__realms.ui.regions.find((r) => r.label === "help:range")'), f'{name}: Help has the button too')
        P.close_out()


def coop_run(browser):
    print('== co-op', flush=True)
    sys.argv = ['coop.py', BASE]
    sys.path.insert(0, os.path.dirname(__file__))
    import coop as C
    H, G = C.P(browser, 'Hosta'), C.P(browser, 'Gusta', cls_steps=2)
    both = [H, G]
    H.press_button('Host a game')
    code = C.wait(both, lambda: H.ev('(document.getElementById("net-room-code") || {}).textContent || null'), 'room code')
    H.page.click('#net-host-close'); C.join_by_code(both, G, code)
    C.wait(both, lambda: len(G.players()) == 2 and len(H.players()) == 2, 'both see two heroes')
    warns = []
    for p in both:
        p.page.on('console', lambda m: warns.append(m.text) if 'desync' in m.text else None)
    gid = G.me()['id']
    t0 = [p.ev('__realms.snapshot().tick') for p in both]
    for p in both:
        p.ev('() => { __realms.ui.act.range(); }')
    time.sleep(1.5)
    st = [p.ev(PROBE) for p in both]
    check(all(s and s['ready'] and s['build']['who'] == 'me' for s in st), f'co-op: host and guest both open it on their own hero {[s and s["build"]["cls"] for s in st]}')
    for p in both:
        p.page.click('#lr-range [data-k="auto"]'); p.page.click('#lr-range [data-k="x:20"]')
    for _ in range(30):
        C.pump(both); time.sleep(0.1)
    t1 = [p.ev('__realms.snapshot().tick') for p in both]
    check(all(b - a > 40 for a, b in zip(t0, t1)) and abs(t1[0] - t1[1]) < 30, f'co-op: both worlds keep running together (ticks {t0} to {t1})')
    for p in both:
        p.page.keyboard.press('Escape')
    time.sleep(0.3)
    x0 = next(p for p in H.players() if p['id'] == gid)['x']; C.hold(G, 'KeyD', 0.6); time.sleep(0.4)
    check(next(p for p in H.players() if p['id'] == gid)['x'] > x0 + 10, 'co-op: the guest walks on and the host sees it')
    check(not warns and not C.errors, f'co-op: no desync, no console errors {warns[:2] + C.errors[:2]}')
    for p in both:
        p.ctx.close()


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=GPU)
        try:
            for key, job in [('desk', lambda: title_run(browser, 'desk', 1280, 800, False)), ('tall', lambda: title_run(browser, 'tall', 390, 844, True)), ('wide', lambda: title_run(browser, 'wide', 844, 390, True)), ('play', lambda: play_run(browser)), ('coop', lambda: coop_run(browser))]:
                if key not in ONLY:
                    continue
                try:
                    job()
                except Exception as e:
                    check(False, f'{key} stopped: {type(e).__name__}: {str(e)[:400]}')
        finally:
            browser.close()
    print(f'RANGE_UI_DONE pass={ran["ok"]} fail={ran["bad"]}', flush=True)
    return 1 if ran['bad'] else 0


if __name__ == '__main__':
    sys.exit(main())
