"""Netfix check (docs/NET.md "Drops, hand-off and desync"): four players, each in its own browser context, real WebRTC
data channels on this PC, the relay signal standing in for the public room-code brokers (as in coop.py).

    python tools/dev/serve.py --port 8845        (in another shell; the lane's own port)
    python qa/integrate/coop_netfix.py [base_url] [--quick]

1. Desync: a guest's view is corrupted on purpose; the next checksum (every 10 s) finds it (tick, entity, field) in the
   console and the dev panel, the guest asks for a full frame, the check after it matches and the field is repaired.
2. Reconnect, silent: a guest's link goes quiet (a sleeping tab: nothing in or out, the link stays "open"). The guest
   shows "Reconnecting...", gets back in with its resume key, the same hero; the host never removed it.
3. Reconnect, 2 minutes: a guest's link dies and its network stays gone for 125 s (every try fails as unreachable).
   The host holds the hero in the world the whole time; the guest comes back as the same hero. (--quick: 20 s.)
4. Host leaves (tab closed): the game moves to the first friend who joined. It adopts the old host's world (a marked
   foe proves it is that world, not a fresh one) and opens the next room code; the others come back as the same heroes.
5. Host drops (tab killed, no goodbye): after two "no game found" the next friend in join order hosts, with the world
   the previous host had sent it; the last friend comes back in.
Real separate networks (two homes, phone carriers, NAT) cannot be tested on one PC: every link here is localhost.
Screenshots: qa/out/integrate/netfix_*.png. Prints NETFIX_DONE ok (or NETFIX_DONE fail: <what>).
"""
import json, os, sys, time
sys.path.insert(0, os.path.dirname(__file__))
import coop  # noqa: E402  (helpers: pump, check, Fail, log)
from coop import Fail, check, log, pump  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'qa', 'out', 'integrate')
os.makedirs(OUT, exist_ok=True)
QUICK = '--quick' in sys.argv
ARGS = [a for a in sys.argv[1:] if not a.startswith('--')]
BASE = (ARGS[0] if ARGS else 'http://127.0.0.1:8845/index.html') + '?net=relay&stun=0&dev=1&r=2d'
OFFLINE_MS = 20000 if QUICK else 125000
results, errors = {}, coop.errors


class P(coop.P):
    """coop.P with longer boot waits (a loaded PC: the 4th browser can take a while)."""

    def __init__(self, browser, name, cls_steps=0):
        self.ctx = browser.new_context(viewport={'width': 960, 'height': 600})
        self.page = self.ctx.new_page()
        self.name, self.phone = name, False
        self.page.on('pageerror', lambda e: errors.append(f'{name} pageerror: {e}'))
        self.page.on('console', lambda m: errors.append(f'{name}: {m.text}') if m.type == 'error' else None)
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
        self.page.keyboard.press('Enter'); time.sleep(0.5)
        self.ev('(k) => { __realms.ui.state.cls = Object.keys(__realms.content.classes)[k]; }', cls_steps)
        self.page.keyboard.type(name); time.sleep(0.2)
        self.page.keyboard.press('Enter'); time.sleep(1.2)
        check(self.ev('__realms.ui.mode') == 'game', f'{name}: made a hero and entered the world')
        self.ev('() => __realms.ui.act.logout()'); time.sleep(0.4)
        check(self.ev('__realms.ui.mode') == 'select', f'{name}: back on character select')

    def st(self):
        return self.ev('__realms.net.stats()')

    def netlog(self, kind=None):
        return [l for l in self.ev('__realms.net.netLog.map((l) => ({ kind: l.kind, text: l.text, data: l.data }))') if kind is None or l['kind'] == kind]

    def shot(self, name):
        time.sleep(0.25)
        self.page.screenshot(path=os.path.join(OUT, f'netfix_{name}.png'))
        log(f'  shot netfix_{name}.png')


def wait(players, fn, what, timeout=40.0):
    t0, last = time.time(), None
    while time.time() - t0 < timeout:
        pump(players)
        try:
            v = fn()
        except Exception as e:  # noqa: BLE001  (a page mid-navigation)
            v, last = None, e
            if 'closed' in str(e).lower():
                raise
        if v:
            return v
        time.sleep(0.08)
    raise Fail(f'timed out after {timeout:.0f} s: {what}' + (f' (last error: {str(last)[:300]})' if last else ''))


def live(players):
    return [p for p in players if not p.page.is_closed()]


def join_by_code(players, g, code):
    g.press_button('Join a game')
    g.page.wait_for_selector('#net-code-in', timeout=10000)
    g.page.fill('#net-code-in', code)
    g.page.click('#net-join-go')
    wait(players, lambda: g.ev('__realms.net.role') == 'guest' and g.ev('__realms.ui.mode') == 'game', f'{g.name} joins by room code', timeout=60)


def hero_on(host, pid):
    return host.ev(f'!!__realms.world.get({pid})')


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        t_all = time.time()
        try:
            run(browser)
            # ERR_NO_BUFFER_SPACE: the shared PC running out of sockets while four pages load (LANES.md rule 4), not the game
            bad = [e for e in errors if 'favicon' not in e and 'ERR_NO_BUFFER_SPACE' not in e]
            results['buffer_space_flakes'] = sum('ERR_NO_BUFFER_SPACE' in e for e in errors)
            check(not bad, f'no console errors ({bad[:5]})')
            results['total_s'] = round(time.time() - t_all)
            log('RESULTS', json.dumps(results))
            log('NETFIX_DONE ok')
        except Fail as e:
            log('RESULTS', json.dumps(results))
            log('errors', errors[:10])
            log(f'NETFIX_DONE fail: {e}')
        finally:
            browser.close()


def run(browser):
    log('boot: a host and three friends (own contexts, 2D renderer to spare the PC)')
    H = P(browser, 'Hosta')
    A = P(browser, 'Abbie', cls_steps=1)
    B = P(browser, 'Bryn', cls_steps=2)
    C = P(browser, 'Cato', cls_steps=3)
    every = [H, A, B, C]

    H.press_button('Host a game')
    code = wait(every, lambda: H.ev('(document.getElementById("net-room-code") || {}).textContent || null'), 'room code shows')
    H.page.click('#net-host-close')
    for g in (A, B, C):
        join_by_code(every, g, code)
    wait(every, lambda: all(len(p.players()) == 4 for p in every), 'all four see four heroes', timeout=60)
    ids = {p.name: p.st()['myId'] for p in (A, B, C)}
    log('  heroes', ids)
    roster = H.st()['roster']
    check([r['name'] for r in sorted(roster, key=lambda r: r['order'])] == ['Abbie', 'Bryn', 'Cato'], f'join order {roster}')
    wait(every, lambda: A.st()['hasHandoff'], 'the first friend (next host) has the world from the host', timeout=30)
    check(not B.st()['hasHandoff'] and not C.st()['hasHandoff'], 'only the next host gets the world')

    # ------------------------------------------------------------------ 1. desync
    log('1. desync: corrupt a guest view, the checksum catches it, a full frame repairs it')
    hit = B.ev('__realms.net.dev.corrupt()')
    check(hit and hit['field'] == 'name', f'corrupted {hit}')
    bad = wait(every, lambda: B.netlog('desync'), 'the desync detector fires (checks every 10 s)', timeout=30)[0]
    log('  logged:', bad['text'])
    check(hit['id'] in bad['data']['ids'] and 'name' in bad['data']['fields'], f'it names the entity {hit["id"]} and the field "name"')
    wait(every, lambda: H.netlog('resync'), 'the host sent a full frame')
    wait(every, lambda: B.netlog('check'), 'the next check matches the host', timeout=30)
    name_now = B.ev(f'(__realms.snapshot().entities.find((e) => e.id === {hit["id"]}) || {{}}).name')
    check('(corrupted)' not in (name_now or ''), f'the field is repaired ({name_now})')
    check(B.ev('document.getElementById("net-dev") ? document.getElementById("net-dev").textContent : ""').count('desync') >= 1, 'the dev panel shows the desync line')
    B.shot('desync_dev_panel')
    results['desync'] = {'logged': bad['text'], 'repaired_name': name_now}

    # ------------------------------------------------------------------ 2. silent drop
    log('2. reconnect: a silent drop (the tab sleeps; the host has not noticed)')
    cid = ids['Cato']
    t0 = time.time()
    C.ev('__realms.net.dev.freeze()')
    wait(every, lambda: (C.st()['banner'] or '').startswith('Reconnecting'), 'Cato shows "Reconnecting..."', timeout=30)
    C.shot('reconnecting_banner')
    check(hero_on(H, cid), "Cato's hero is still in the host's world")
    wait(every, lambda: C.st()['role'] == 'guest' and not C.st()['reconnecting'] and C.st()['banner'] is None, 'Cato is back in', timeout=60)
    check(C.st()['myId'] == cid, 'the same hero')
    check(any('reconnected' in l['text'] for l in C.netlog('resume')), 'Cato: "reconnected" (resume) in the log')
    check(any('Cato is back' in t for t in H.log_text()), 'host chat: "Cato is back."')
    check(not any('Cato left' in t for t in H.log_text()), 'the host never dropped Cato')
    results['silent_drop_back_s'] = round(time.time() - t0, 1)
    gx0 = next(p for p in H.players() if p['name'] == 'Cato')['x']
    coop.hold(C, 'KeyD', 0.8); time.sleep(0.4)
    pump(every)
    gx1 = next(p for p in H.players() if p['name'] == 'Cato')['x']
    check(gx1 > gx0 + 10, f'after the reconnect the host sees Cato walk ({gx0:.0f} -> {gx1:.0f})')

    # ------------------------------------------------------------------ 3. long drop
    log(f'3. reconnect: the link dies and the network stays gone {OFFLINE_MS // 1000} s')
    t0 = time.time()
    C.ev(f'__realms.net.dev.offline({OFFLINE_MS})')
    C.ev('__realms.net.dev.dropLink()')
    wait(every, lambda: H.st()['held'], 'the host holds Cato', timeout=20)
    H.shot('host_holding')
    mid = None
    while time.time() - t0 < OFFLINE_MS / 1000 - 3:
        pump(every)
        if mid is None and time.time() - t0 > OFFLINE_MS / 2000:
            mid = {'held': H.st()['held'], 'reconnecting': C.st()['reconnecting']}
            check(mid['held'] and mid['held'][0]['id'] == cid and hero_on(H, cid), f'halfway: the hero is held in the world ({mid["held"]})')
            check(mid['reconnecting'] and (C.st()['banner'] or '').startswith('Reconnecting'), f'halfway: Cato still shows Reconnecting ({mid["reconnecting"]})')
        time.sleep(0.5)
    check(hero_on(H, cid), f'after {round(time.time() - t0)} s the hero is still in the world')
    wait(every, lambda: C.st()['role'] == 'guest' and not C.st()['reconnecting'], 'Cato is back after the long drop', timeout=60)
    back = round(time.time() - t0, 1)
    check(C.st()['myId'] == cid, 'the same hero after the long drop')
    check(back >= OFFLINE_MS / 1000, f'back after {back} s (network gone {OFFLINE_MS // 1000} s)')
    results['long_drop'] = {'offline_s': OFFLINE_MS // 1000, 'back_s': back, 'halfway': mid}

    # ------------------------------------------------------------------ 4. host leaves
    log('4. the host closes its tab: the game moves to Abbie, the others follow')
    mark = H.ev('''() => { const w = __realms.world, h = w.get(__realms.playerId);
        const id = w.spawnMob({ mob: 'ink_slime', zone: h.zone, x: Math.floor(h.x / 256) + 30, y: Math.floor(h.y / 256) });
        const m = w.get(id); m.hp = 7; return { id, tick: w.tick }; }''')
    H.ev('__realms.net.dev.handoffNow()')  # the marked foe reaches the next host now (else within 10 s)
    for _ in range(20):
        pump(every); time.sleep(0.1)
    hid = H.ev('__realms.playerId')
    t0 = time.time()
    H.page.close(run_before_unload=True)   # beforeunload runs (coop.shutdown: the handoff goodbye); close does not wait
    every = [A, B, C]
    wait(every, lambda: A.st()['role'] == 'host', 'Abbie hosts now', timeout=60)
    results['handoff_host_s'] = round(time.time() - t0, 1)
    am = A.ev(f'(() => {{ const m = __realms.world.get({mark["id"]}); return m ? {{ hp: m.hp, tick: __realms.world.tick }} : null; }})()')
    check(am is not None and am['hp'] == 7, f'the new host runs the old host world (the marked foe is there: {am})')
    check(am['tick'] >= mark['tick'], 'the world tick carried on')
    check(not A.ev(f'!!__realms.world.get({hid})'), "the old host's hero went home with it")
    for g in (B, C):
        wait(every, lambda g=g: g.st()['role'] == 'guest' and not g.st()['reconnecting'], f'{g.name} is in Abbie\'s game', timeout=90)
        check(g.st()['myId'] == ids[g.name], f'{g.name}: the same hero')
    wait(every, lambda: all(len(p.players()) == 3 for p in every), 'all three see three heroes', timeout=30)
    check(A.ev('__realms.net.stats().roomCode') != code, f'a new room code ({A.ev("__realms.net.stats().roomCode")})')
    results['handoff_all_in_s'] = round(time.time() - t0, 1)
    A.shot('new_host'); B.shot('guest_after_handoff')
    bx0 = next(p for p in A.players() if p['name'] == 'Bryn')['x']
    coop.hold(B, 'KeyA', 0.8); time.sleep(0.4); pump(every)
    bx1 = next(p for p in A.players() if p['name'] == 'Bryn')['x']
    check(bx1 < bx0 - 10, f'the new host sees Bryn walk ({bx0:.0f} -> {bx1:.0f})')
    wait(every, lambda: B.st()['hasHandoff'], 'Bryn (next in line) now gets the world from Abbie', timeout=30)

    # ------------------------------------------------------------------ 5. host drops
    log('5. the new host is killed (no goodbye): after two "no game found" Bryn hosts, Cato follows')
    aid = ids['Abbie']
    t0 = time.time()
    A.page.close(run_before_unload=False)  # no beforeunload: no goodbye, the links just die
    every = [B, C]
    wait(every, lambda: (B.st()['banner'] or '') != '' or B.st()['reconnecting'], 'Bryn notices', timeout=30)
    wait(every, lambda: B.st()['role'] == 'host', 'Bryn hosts now', timeout=120)
    results['drop_handoff_host_s'] = round(time.time() - t0, 1)
    bm = B.ev(f'(() => {{ const m = __realms.world.get({mark["id"]}); return m ? m.hp : null; }})()')
    check(bm is not None, f'still the same world (the marked foe: hp {bm})')
    check(not B.ev(f'!!__realms.world.get({aid})'), "the dropped host's hero is not in the new world")
    wait(every, lambda: C.st()['role'] == 'guest' and not C.st()['reconnecting'], "Cato is in Bryn's game", timeout=90)
    check(C.st()['myId'] == ids['Cato'], 'Cato: the same hero')
    wait(every, lambda: all(len(p.players()) == 2 for p in every), 'both see two heroes', timeout=30)
    results['drop_handoff_all_in_s'] = round(time.time() - t0, 1)
    B.shot('host_after_drop'); C.shot('guest_after_drop')
    results['logs'] = {p.name: [l['text'] for l in p.netlog()][-8:] for p in every}


if __name__ == '__main__':
    main()
