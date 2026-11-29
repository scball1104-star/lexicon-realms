"""cloud_live soak: four players with the cloud on, against the REAL backend Worker (server/README.md), each in its own
browser context (own storage, like separate devices). Host and two desktop friends at 1280x720, one phone friend at
844x390 with touch. WebRTC links run on this PC through the relay signal (as in coop.py); the lobby, ICE and cloud
saves go to the live Worker.

    python tools/dev/serve.py --port 8853        (in another shell; the lane's own port)
    python qa/integrate/coop_cloud.py [base_url] [--cloudurl=http://127.0.0.1:8787] [--flag=cloud=1]

The dev port is not in the Worker's ALLOWED_ORIGINS (only the live site and 8834 are), so the browser's CORS check
would refuse the answers. The driver routes the Worker's requests through Playwright, which sends them to the real
Worker unchanged and copies the answer back with this page's origin allowed. Every request is counted.

Checks: the host's room code is in the live lobby while it hosts and gone after it ends; a made-up code gets the fast
"No game found" from the lobby; three friends join by room code (real clicks, one by touch); every hero's save reaches
the cloud (status ok, the blob read back from the Worker has the hero's name and level); at most one push a minute
while playing; the backup panel shows the Cloud line; Settings, Cloud saves Off sends nothing; a backup code (with the
hero key) restored in a fresh browser finds the newer cloud save, restores it, and keeps cloud-saving with the same key.
Screenshots: qa/out/integrate/cloud_*.png. Prints COOP_CLOUD_DONE ok requests=<n> (or COOP_CLOUD_DONE fail: <what>).
"""
import json, os, re, sys, time, urllib.parse, urllib.request
sys.path.insert(0, os.path.dirname(__file__))
import coop  # noqa: E402
from coop import Fail, check, log, pump, wait, join_by_code  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'qa', 'out', 'integrate')
os.makedirs(OUT, exist_ok=True)
SRC = open(os.path.join(ROOT, 'src', 'net', 'cloud.js'), encoding='utf-8').read()
WORKER = re.search(r"export const CLOUD_DEFAULT = '([^']+)'", SRC).group(1)
ARGS = [a for a in sys.argv[1:] if not a.startswith('--')]
OPT = dict(a[2:].split('=', 1) for a in sys.argv[1:] if a.startswith('--') and '=' in a)
FLAG = OPT.get('flag', 'cloud=1')          # after the default flips: --flag= (empty) checks the default-on path
CLOUDURL = OPT.get('cloudurl')
BACKEND = CLOUDURL or WORKER
SITE = re.search(r"export const CLOUD_SITE = '([^']+)'", SRC).group(1)
LOCAL = ARGS[0] if ARGS else 'http://127.0.0.1:8853/index.html'
# --site: the page is served AS the live site's origin (Playwright answers that origin from this tree), so the game's
# default-on rule and the Worker's own CORS run for real, with no flag and no CORS help from the driver
AS_SITE = 'site' in OPT or '--site' in sys.argv
if AS_SITE:
    FLAG = OPT.get('flag', '')
PAGE = f'{SITE}/lr-soak/index.html' if AS_SITE else LOCAL
BASE = PAGE + '?net=relay&stun=0&dev=1&r=2d' + (f'&{FLAG}' if FLAG else '') + (f'&cloudurl={CLOUDURL}' if CLOUDURL else '')
errors, results = coop.errors, {}
counts = {'browser': 0, 'driver': 0}
failed = []   # backend requests the browser saw fail or answer 4xx/5xx (each also logs a console error)
ALL = []   # every player: Playwright's sync API runs route handlers only while the driver is inside a Playwright call


def nap(secs):
    """Wait while letting the route handlers run (a plain time.sleep would hold every routed request)."""
    live = [p for p in ALL if not p.page.is_closed()]
    if live:
        live[0].page.wait_for_timeout(int(secs * 1000))
    else:
        time.sleep(secs)


def backend(path):
    counts['driver'] += 1
    try:
        with urllib.request.urlopen(urllib.request.Request(BACKEND + path, headers={'User-Agent': 'realms-soak'}), timeout=15) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b'null')


class P(coop.P):
    """coop.P with the Worker's requests routed (CORS for the dev origin) and counted."""

    def __init__(self, browser, name, cls_steps=0, phone=False, make=True):
        opts = dict(viewport={'width': 844, 'height': 390}, is_mobile=True, has_touch=True, device_scale_factor=2) if phone else dict(viewport={'width': 1280, 'height': 720})
        self.ctx = browser.new_context(**opts)
        if AS_SITE:
            self.ctx.route(SITE + '/**', self._site)
        elif not CLOUDURL:
            self.ctx.route(WORKER + '/**', self._route)
        self.page = self.ctx.new_page()
        self.name, self.phone = name, phone
        ALL.append(self)
        self.page.on('pageerror', lambda e: errors.append(f'{name} pageerror: {e}'))
        self.page.on('console', lambda m: errors.append(f'{name}: {m.text}') if m.type == 'error' else None)
        self.page.on('requestfailed', lambda r: failed.append(f'{name} failed {r.url}: {r.failure}') if r.url.startswith(BACKEND) or 'ERR_ABORTED' not in str(r.failure) else None)
        self.page.on('response', lambda r: failed.append(f'{name} {r.status} {r.url}') if r.status >= 400 and r.url.startswith(BACKEND) else None)
        self.page.on('request', lambda r: counts.__setitem__('browser', counts['browser'] + 1) if r.url.startswith(BACKEND) and r.method != 'OPTIONS' else None)
        for attempt in range(2):
            try:
                self.page.goto(BASE, timeout=90000)
                self.page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=90000)
                break
            except Exception as e:  # noqa: BLE001
                if attempt:
                    raise Fail(f'{name} did not boot: {e}')
                log(f'  {name}: slow boot, retrying')
        err = self.ev('window.__realms.error || null')
        if err:
            raise Fail(f'{name} failed to boot: {err}')
        time.sleep(0.5)
        if not make:
            return
        if phone:
            self.page.touchscreen.tap(422, 300); time.sleep(0.4)
            self.ev('() => __realms.ui.act.focusName()')
        else:
            self.page.keyboard.press('Enter'); time.sleep(0.4)
        self.ev('(k) => { __realms.ui.state.cls = Object.keys(__realms.content.classes)[k]; }', cls_steps)
        self.page.keyboard.type(name); time.sleep(0.2)
        self.page.keyboard.press('Enter'); time.sleep(1.0)
        check(self.ev('__realms.ui.mode') == 'game', f'{name}: made a hero and entered the world')
        self.ev('() => __realms.ui.act.logout()'); time.sleep(0.4)
        check(self.ev('__realms.ui.mode') == 'select', f'{name}: back on character select')

    def _site(self, route):
        """The live site's origin, answered from this tree (nothing is fetched from the real site)."""
        u = route.request.url
        rest = (u.split('/lr-soak/', 1)[1] if '/lr-soak/' in u else '').split('?', 1)[0].split('#', 1)[0]
        f = os.path.normpath(os.path.join(ROOT, urllib.parse.unquote(rest) or 'index.html'))
        if rest == 'version.json' and not os.path.isfile(f):   # the deploy writes it (the commit); a soak build stands in
            route.fulfill(status=200, headers={'content-type': 'application/json', 'cache-control': 'no-store'}, body='{"v":"soak"}')
            return
        if not f.startswith(ROOT) or not os.path.isfile(f):   # read from disk: a burst of module loads refuses on the dev server's backlog
            route.fulfill(status=204 if rest.endswith('favicon.ico') else 404, body='' if rest.endswith('favicon.ico') else 'not found')
            return
        ctype = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.html': 'text/html', '.css': 'text/css', '.png': 'image/png',
                 '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml', '.wasm': 'application/wasm'}.get(os.path.splitext(f)[1].lower())
        route.fulfill(path=f, headers={'cache-control': 'no-store', **({'content-type': ctype} if ctype else {})})

    def _route(self, route):
        origin = BASE.split('/index.html')[0]
        if route.request.method == 'OPTIONS':   # the preflight: answered here, the Worker would name only its own sites
            route.fulfill(status=204, headers={'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, PUT, POST, DELETE, OPTIONS',
                                               'access-control-allow-headers': 'Content-Type, X-Lobby-Token', 'access-control-max-age': '86400'})
            return
        try:
            res = route.fetch(timeout=15000)
        except Exception:  # noqa: BLE001
            route.abort(); return
        h = {k: v for k, v in res.headers.items() if k.lower() not in ('access-control-allow-origin', 'content-encoding', 'content-length')}
        h['access-control-allow-origin'] = origin
        route.fulfill(status=res.status, headers=h, body=res.body())

    def char_id(self):
        return self.ev('__realms.ui.store.list()[0].id')

    def status(self, cid=None):
        return self.ev('(id) => __realms.net.cloudSave.status(id)', cid if cid is not None else self.char_id())

    def pushes(self):
        return self.ev('() => __realms.net.cloudSave.pushes')

    def shot(self, name):
        time.sleep(0.25)
        self.page.screenshot(path=os.path.join(OUT, f'cloud_{name}.png'))
        log(f'  shot cloud_{name}.png')


def until(fn, what, timeout=20.0, players=()):
    t0 = time.time()
    while time.time() - t0 < timeout:
        if players:
            pump(players)
        v = fn()
        if v:
            return v
        nap(0.2)
    raise Fail(f'timed out: {what}')


def run(browser):
    log(f'backend: {BACKEND}  page: {BASE}')
    st, d = backend('/health')
    check(st == 200 and d.get('ok'), f'Worker health {d}')
    log('boot: host, two desktop friends, a phone friend')
    H = P(browser, 'Hostc')
    G1 = P(browser, 'Gustc', cls_steps=2)
    G2 = P(browser, 'Phonc', cls_steps=1, phone=True)
    G3 = P(browser, 'Thirc', cls_steps=3)
    every = [H, G1, G2, G3]
    check(H.ev('__realms.net.cloudSave.on') is True, 'the cloud is on')
    for p in every:
        s = until(lambda p=p: p.status(), f'{p.name}: first cloud save', 25)
        check(s.get('ok') and len(s.get('heroKey', '')) == 43, f'{p.name}: hero saved to the cloud on its first save')

    log('host a game: its code is in the live lobby')
    H.press_button('Host a game')
    code = wait(every, lambda: H.ev('(document.getElementById("net-room-code") || {}).textContent || null'), 'room code shows')
    H.page.click('#net-host-close')
    st, d = until(lambda: (lambda r: r if r[0] == 200 else None)(backend(f'/lobby/{code}')), f'lobby lists {code}', 20)
    check(d.get('name') == 'Hostc', f'lobby {code}: {d}')
    results['lobby_entry'] = d

    log('a made-up code: the lobby says no game at once')
    fake = 'ZZZZ9' if code != 'ZZZZ9' else 'ZZZZ8'
    G3.press_button('Join a game')
    G3.page.wait_for_selector('#net-code-in', timeout=5000)
    G3.page.fill('#net-code-in', fake)
    t0 = time.time()
    G3.page.click('#net-join-go')
    msg = until(lambda: (lambda t: t if 'No game found' in t else None)(G3.ev('(document.querySelector("#net-join .net-status") || document.querySelector("#net-join [class*=status]") || {}).textContent || ""')), 'fast no-game message', 10, every)
    results['no_game_ms'] = round((time.time() - t0) * 1000)
    check(results['no_game_ms'] < 6000, f'"No game found" in {results["no_game_ms"]} ms ({msg[:60]})')
    G3.shot('no_game_fast')
    G3.ev('() => { const b = document.getElementById("net-join-cancel"); if (b) b.click(); }')
    nap(0.5)

    log('three friends join by room code (one by touch)')
    join_by_code(every, G1, code)
    join_by_code(every, G2, code)
    G3.ev('() => { const b = document.getElementById("net-join-cancel"); if (b) b.click(); }')
    join_by_code(every, G3, code)
    wait(every, lambda: all(len(p.players()) == 4 for p in every), 'everyone sees 4 heroes', 30)
    st, d = backend(f'/lobby/{code}')
    H.shot('host_four')
    G2.shot('phone_guest')

    log('play for 75 s: saves every 5 s, at most one cloud push a minute per hero')
    p0 = {p.name: p.pushes() for p in every}
    t0 = time.time()
    while time.time() - t0 < 75:
        for p in every:
            p.ev('() => { const R = __realms; R.input.press("KeyD"); setTimeout(() => R.input.release("KeyD"), 300); }')
        pump(every)
        nap(1.0)
    p1 = {p.name: p.pushes() for p in every}
    results['pushes_in_75s'] = {k: p1[k] - p0[k] for k in p1}
    check(all(1 <= v <= 2 for v in results['pushes_in_75s'].values()), f'one or two pushes per hero in 75 s ({results["pushes_in_75s"]})')
    if H.ev('__realms.net.role') == 'host':
        st, d = backend(f'/lobby/{code}')
        check(st == 200 and d.get('players') == 4, f'lobby refreshed by the host ({d})')

    log('a guest leaves: its hero (saved from the host\'s game) goes to the cloud at once')
    lvl = G1.ev('__realms.player().level')
    n0 = G1.pushes()
    G1.ev('() => __realms.ui.act.logout()')
    until(lambda: G1.pushes() > n0, 'logout push', 15, every)
    s = until(lambda: (lambda x: x if x and x.get('ok') else None)(G1.status()), 'logout push done', 15, every)
    blob = until(lambda: (lambda b: b if b['char'].get('lastPlayedSeq') is not None and b['char']['name'] == 'Gustc' else None)(json.loads(backend(f'/save/{s["heroKey"]}')[1]['blob'])), 'Gustc in the cloud', 15, every)
    check(blob['k'] == 'lrcloud' and blob['char']['name'] == 'Gustc' and blob['char'].get('state'), f'the cloud has Gustc ({blob["char"].get("level")})')

    log('the backup panel shows the Cloud line')
    G1.ev('(id) => __realms.ui.act.backupHero(id)', G1.char_id())
    G1.page.wait_for_selector('#bu-cloud', timeout=5000)
    line = until(lambda: (lambda t: t if t.startswith('Cloud: saved') else None)(G1.ev('document.getElementById("bu-cloud").textContent')), 'Cloud line', 10)
    check('Cloud: saved' in line, f'Cloud line: {line}')
    code_txt = until(lambda: (lambda t: t if t.startswith('LR1-') else None)(G1.ev('document.getElementById("bu-code").value')), 'backup code', 10)
    G1.shot('backup_cloud_line')
    G1.ev('() => document.getElementById("bu-close").click()')

    log('the phone friend leaves too (touch-size layout), then the host ends the game: the code leaves the lobby')
    G2.ev('() => __realms.ui.act.logout()')
    G3.ev('() => __realms.ui.act.logout()')
    nap(1.0)
    H.ev('() => __realms.net.endHosting("host_left")')
    gone = until(lambda: backend(f'/lobby/{code}')[0] == 404, 'lobby entry removed when hosting ends', 15)
    check(gone, f'lobby {code} gone after the host ended')

    log('the friend plays on alone, a newer cloud save than the code')
    G1.ev('(id) => __realms.ui.act.enter(id)', G1.char_id())
    nap(1.0)
    G1.ev('() => __realms.dev.xp(5000)')
    nap(0.5)
    level_after = G1.ev('__realms.player().level')
    n0 = G1.pushes()
    G1.ev('() => __realms.ui.act.logout()')
    until(lambda: G1.pushes() > n0, 'push after more play', 15)
    until(lambda: json.loads(backend(f'/save/{s["heroKey"]}')[1]['blob'])['char']['level'] == level_after, f'cloud has level {level_after}', 20)
    check(True, f'cloud has level {level_after} after logout')

    log('Settings, Cloud saves Off: nothing is sent')
    G3.ev('() => __realms.ui.act.setOption("cloud", false)')
    n0 = G3.pushes()
    G3.ev('(id) => __realms.ui.act.enter(id)', G3.char_id())
    nap(7)
    G3.ev('() => __realms.ui.act.logout()')
    nap(1.5)
    check(G3.pushes() == n0, f'no push with Cloud saves off ({n0} -> {G3.pushes()})')
    G3.ev('(id) => __realms.ui.act.backupHero(id)', G3.char_id())
    G3.page.wait_for_selector('#bu-cloud', timeout=5000)
    check('off' in G3.ev('document.getElementById("bu-cloud").textContent'), 'Cloud line says off')
    G3.ev('() => document.getElementById("bu-close").click()')

    log('the phone: the Cloud saves switch is on Back up hero (its Settings has no room for the row)')
    G2.ev('(id) => __realms.ui.act.backupHero(id)', G2.char_id())
    G2.page.wait_for_selector('#bu-cloudswitch', timeout=5000)
    check(G2.ev('__realms.ui.regions.some((r) => String(r.label || "").startsWith("opt:cloud"))') is False, 'phone Settings has no hidden Cloud row')
    G2.page.tap('#bu-cloudswitch'); nap(0.5)
    check(G2.ev('__realms.ui.options.cloud') is False and G2.ev('document.getElementById("bu-cloudswitch").textContent') == 'Turn cloud saves on', 'phone: switch turns cloud saves off')
    G2.shot('phone_cloud_switch')
    G2.page.tap('#bu-cloudswitch'); nap(0.5)
    check(G2.ev('__realms.ui.options.cloud') is True, 'phone: and back on')
    G2.ev('() => document.getElementById("bu-close").click()')

    log('a new device: restore the code, find the newer cloud save, keep cloud-saving with the same key')
    N = P(browser, 'Newdev', make=False, phone=True)
    N.ev('() => __realms.ui.act.restoreHero()')
    N.page.wait_for_selector('#bu-paste', timeout=5000)
    N.page.fill('#bu-paste', code_txt)
    N.page.tap('#bu-check')
    try:
        N.page.wait_for_selector('#bu-usecloud', timeout=20000)
    except Exception:  # noqa: BLE001
        N.shot('restore_no_newer')
        raise Fail(f'no newer cloud save offered: {N.ev("(document.getElementById('bu-restore') || {}).innerText || null")!r} code {code_txt[:12]}... len {len(code_txt)}')
    N.shot('restore_newer_cloud')
    N.page.tap('#bu-usecloud')
    N.page.wait_for_selector('#bu-import', timeout=5000)
    N.page.tap('#bu-import')
    nap(1.0)
    c = N.ev('__realms.ui.store.list()[0]')
    check(c['name'] == 'Gustc' and c['level'] == level_after, f'restored the cloud save (level {c["level"]})')
    check(N.ev('(id) => __realms.net.cloudSave.exportKey(id).then((k) => k && k.heroKey)', c['id']) == s['heroKey'], 'the new device has the hero key')
    N.ev('(id) => __realms.ui.act.enter(id)', c['id'])
    until(lambda: (lambda x: x and x.get('ok'))(N.status(c['id'])), 'new device cloud-saves', 25)
    N.ev('() => __realms.ui.act.logout()')
    until(lambda: (lambda x: x and x.get('ok') and x.get('heroKey') == s['heroKey'])(N.status(c['id'])), 'same hero key', 15)
    N.shot('restored_select')
    st, d = backend(f'/save/{s["heroKey"]}')
    results['final_rev'] = d['rev']
    check(d['rev'] >= 3, f'the hero kept saving from the new device (rev {d["rev"]})')


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        try:
            run(browser)
            bad = [e for e in errors if 'favicon' not in e]
            check(not bad, f'no console errors ({bad[:5]})')
            log('RESULTS', json.dumps(results))
            log(f'requests: browser {counts["browser"]}, driver {counts["driver"]}')
            log('backend failures seen by the browser', failed)
            log(f'COOP_CLOUD_DONE ok requests={counts["browser"] + counts["driver"]}')
        except Fail as e:
            log('RESULTS', json.dumps(results))
            log('errors', errors[:10])
            log('backend failures seen by the browser', failed)
            log(f'requests: browser {counts["browser"]}, driver {counts["driver"]}')
            log(f'COOP_CLOUD_DONE fail: {e}')
        finally:
            browser.close()


if __name__ == '__main__':
    main()
