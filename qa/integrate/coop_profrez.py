"""Two-browser co-op check for the professions window and waking a fallen friend (playtest 12/22).

    timeout 900 python qa/integrate/coop_profrez.py <base_url> [--style tome|lantern|classic] [--phone] [--3d] [--base] [--out DIR]

One host and one guest (real WebRTC on this PC, the 'relay' signal of coop.py). --phone makes the guest a phone.
--base only records what the build does today (used once on the build before the change). Real clicks and taps on the
real buttons. Prints PROFREZ_COOP ok (or PROFREZ_COOP fail: <what>).
"""
import json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
def opt(name, d=None):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else d
STYLE, PHONE, BASELINE = opt('--style', 'tome'), '--phone' in sys.argv, '--base' in sys.argv
R3D = '--3d' in sys.argv
OUTDIR = opt('--out')
sys.argv = [sys.argv[0], sys.argv[1]]
import coop
from coop import P, pump, wait, check, log, join_by_code, errors, Fail
from playwright.sync_api import sync_playwright, Page
# the PC is shared: coop.py's 30 s boot limits are too short when it is busy
for _n in ('goto', 'wait_for_function'):
    def _slow(self, *a, _f=getattr(Page, _n), **k):
        return _f(self, *a, **{**k, 'timeout': 150000})
    setattr(Page, _n, _slow)
coop.BASE += {'tome': '&hud=tome', 'lantern': '&hud=classic&skin=lantern', 'classic': '&hud=classic&skin=classic'}[STYLE]
_wait = wait
def wait(every, fn, what, timeout=45.0):
    return _wait(every, fn, what, timeout)
coop.wait = wait
if R3D:
    coop.BASE += '&r=3d'
if OUTDIR:
    coop.OUT = OUTDIR
TAG = f'{STYLE}{"_phone" if PHONE else ""}{"_3d" if R3D else ""}'
CRAFT = ['mining', 'herbalism', 'skinning', 'smithing', 'leatherwork', 'tailoring', 'alchemy', 'inscription', 'cooking', 'first_aid', 'fishing']


def shot(p, name):
    p.ev('__realms.redraw()')
    p.shot(f'{TAG}_{name}')


def labels(p):
    p.ev('__realms.redraw()')
    return p.ev('__realms.ui.regions.map((r) => r.label).filter(Boolean)')


def see(every, p, label, what, timeout=40):
    def f():
        p.ev('__realms.redraw()')
        return p.region_xy(label)
    return wait(every, f, what, timeout)


def topmost(p, label):
    """The button is on the screen and nothing drawn later takes a press in its middle."""
    return p.ev('''(label) => { const R = __realms.ui.regions, r = R.find((o) => o.label === label); if (!r) return 'missing';
        const l = __realms.renderer.layout, x = r.rect.x + r.rect.w / 2, y = r.rect.y + r.rect.h / 2, d = devicePixelRatio || 1;
        const sx = (l.ox + x * l.base) / d, sy = (l.oy + y * l.base) / d;
        if (sx < 0 || sy < 0 || sx > innerWidth || sy > innerHeight) return 'off screen';
        const over = R.slice(R.indexOf(r) + 1).filter((o) => o.on && o.label !== label && x >= o.rect.x && x < o.rect.x + o.rect.w && y >= o.rect.y && y < o.rect.y + o.rect.h);
        return over.length ? `covered by ${over.map((o) => o.label || o.kind)}` : 'ok'; }''', label)


def set_profs(H, pid, profs):
    H.ev('''([id, profs]) => { const e = __realms.world.get(id); const R = __realms.content.professions.recipes;
        e.prof = { skills: Object.fromEntries(profs.map((p, i) => [p, { v: 40 + i, rank: 1 }])),
          recipes: Object.values(R).filter((r) => profs.includes(r.prof) && r.skill <= 40).map((r) => r.id) }; }''', [pid, profs])


def profs_check(every, H, who, pid, name):
    out = {}
    combos = [[p] for p in CRAFT] + [['mining', 'smithing'], ['mining', 'smithing', 'cooking', 'first_aid', 'fishing'], ['leatherwork', 'inscription', 'cooking', 'first_aid', 'fishing']]
    for profs in combos:
        set_profs(H, pid, profs)
        wait(every, lambda: who.ev('Object.keys(((__realms.hud ? __realms.hud() : null) || {}).prof ? __realms.hud().prof.skills : {}).sort().join()') == ','.join(sorted(profs)), f'{name} sees {profs}')
        who.ev('() => { __realms.ui.act.close("prof"); __realms.ui.act.profOpen({ mode: "book" }); }')
        for prof in profs:
            who.ev('(p) => { __realms.ui.state.prof.tab = p; __realms.redraw(); }', prof)
            ls = labels(who)
            nm = who.ev('(p) => __realms.content.professions.list[p].name', prof)
            tab = nm in ls
            lab = f'Drop {nm}' if BASELINE else f'Set aside {nm}'
            out[f'{"+".join(profs)}:{prof}'] = ('' if tab or len(profs) == 1 else 'NO TAB ') + topmost(who, lab)
    return out


def body_xy(p, eid):
    return p.ev('''(id) => { const R = __realms, r = R.renderer, c = document.querySelector('canvas').getBoundingClientRect();
        for (let y = 60; y < innerHeight - 60; y += 6) for (let x = 60; x < innerWidth - 60; x += 6) {
          const d = devicePixelRatio || 1; const got = r.pick ? r.pick(x * d, y * d) : null; if (got === id) return [x, y]; } return null; }''', eid)


def rez(every, H, by, down, ids, where, item=0):
    """`down` falls and waits; `by` wakes them with the real button on the party frame."""
    b, d = ids[by.name], ids[down.name]
    H.ev('''([b, n]) => { const p = __realms.world.get(b); p.bag = p.bag.filter((s) => s.item !== 'lantern_ash'); if (n) p.bag.push({ item: 'lantern_ash', qty: n, uid: 9000 + b }); }''', [b, item])
    H.ev('(d) => { const w = __realms.world, e = w.get(d); e.hp = 1; w.internals.combat.kill(e, null); }', d)
    see(every, down, 'grp:wait', f'{where}: {down.name} sees Release and Wait')
    if topmost(down, 'grp:release') != 'ok':
        raise Fail('Release is covered')
    shot(down, f'{where}_{down.name}_fallen')
    down.press_button('grp:wait')
    wait(every, lambda: H.ev(f'(__realms.world.get({d}).deathWait || {{}}).choice') == 'wait', 'the Wait press reached the host')
    see(every, by, f'grp:rez:{d}', f'{where}: {by.name} sees Rez')
    check(topmost(by, f'grp:rez:{d}') == 'ok', 'Rez is not covered')
    shot(by, f'{where}_{by.name}_rez_button')
    t0 = time.time()
    by.press_button(f'grp:rez:{d}')
    wait(every, lambda: H.ev(f'!!__realms.world.get({b}).rezCast'), 'the cast started on the host')
    wait(every, lambda: down.ev('!!(__realms.ui.model.group && __realms.ui.model.group.death && __realms.ui.model.group.death.rez)'), f'{down.name} sees it coming')
    shot(by, f'{where}_{by.name}_casting'); shot(down, f'{where}_{down.name}_being_woken')
    wait(every, lambda: not H.ev(f'__realms.world.get({d}).dead'), f'{down.name} is awake')
    s = round(time.time() - t0, 1)
    wait(every, lambda: not down.ev('!!(__realms.player() || {}).dead'), f'{down.name} sees it')
    r = H.ev(f'(() => {{ const e = __realms.world.get({d}); return Math.round(100 * e.hp / e.hpMax); }})()')
    shot(down, f'{where}_{down.name}_awake')
    log(f'  ok   {where}: {by.name} woke {down.name} in {s} s at {r}% health')
    return s, r


def place(H, ids, zone=None):
    """Both heroes side by side: at the start, or at the door inside a dungeon."""
    H.ev('''([ids, zone]) => { const w = __realms.world, C = w.internals; let k = 0;
        for (const id of ids) { const p = w.get(id); if (zone) { p.zone = C.dungeons.enter(p, zone); }
          const l = zone ? p.lantern : __realms.content.start; if (!zone) p.zone = l.zone;
          p.x = l.x * 256 + 128 + 384 * k++; p.y = l.y * 256 + 255; p.mx = 0; p.my = 0; p.inCombat = false; p.lastCombat = -99999; p.hp = p.hpMax; } }''', [list(ids.values()), zone])


def main_run(browser):
    H = P(browser, 'Hosta')
    G = P(browser, 'Gusta', cls_steps=2, phone=PHONE)
    every = [H, G]
    H.press_button('Host a game')
    code = wait(every, lambda: H.ev('(document.getElementById("net-room-code") || {}).textContent || null'), 'room code shows')
    H.page.click('#net-host-close')
    join_by_code(every, G, code)
    wait(every, lambda: len(G.players()) == 2 and len(H.players()) == 2, 'both see two heroes')
    ids = {p.name: p.me()['id'] for p in every}
    cls = {p.name: H.ev(f'__realms.world.get({ids[p.name]}).cls') for p in every}
    log('classes', cls)
    time.sleep(1.5)
    for p in every:
        got = profs_check(every, H, p, ids[p.name], p.name)
        bad = {k: v for k, v in got.items() if v != 'ok'}
        log(f'{p.name}: {len(got) - len(bad)} of {len(got)} profession pages have a working drop button; not:', json.dumps(bad))
        coop.results[p.name] = bad
        if not BASELINE:
            check(not bad, f'{p.name}: every profession page has the button')
    if not BASELINE:
        import coop_profrez_new as N
        N.professions(every, H, G, ids, sys.modules[__name__])
    for p in every:
        p.ev('() => __realms.ui.act.close("prof")')
    for where, zone in [('world', None), ('dungeon', 'lampblack_mine')]:
        for by, down in [(H, G), (G, H)]:
            place(H, ids, zone)
            time.sleep(2.0 if zone else 0.8)
            coop.results[f'{where}:{by.name}'] = rez(every, H, by, down, ids, where, item=1 if BASELINE else 0)
    if not BASELINE:
        N.rez_extra(every, H, G, ids, sys.modules[__name__])


if __name__ == '__main__':
    sys.modules['coop_profrez'] = sys.modules['__main__']
    with sync_playwright() as pw:
        br = pw.chromium.launch(args=['--use-angle=d3d11', '--enable-gpu'] if R3D else [])
        try:
            main_run(br)
            bad = [e for e in errors if 'favicon' not in e]
            check(not bad, f'no console errors ({bad[:5]})')
            log('RESULTS', json.dumps(coop.results)); log('PROFREZ_COOP ok')
        except Fail as e:
            log('RESULTS', json.dumps(coop.results)); log('errors', errors[:6]); log(f'PROFREZ_COOP fail: {e}')
        finally:
            br.close()
