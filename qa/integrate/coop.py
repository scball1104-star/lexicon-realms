"""Online co-op check (docs/NET.md): one host and up to three friends, each in its own browser context (own storage, like
separate devices), real WebRTC data channels between them on this PC.

    python tools/dev/serve.py --port 8793        (in another shell)
    python qa/integrate/coop.py [base_url]       the full check, nothing leaves this PC
    python qa/integrate/coop.py --live           a short check through the real room-code service (public MQTT
                                                 brokers) and Google STUN: host, join by code, see each other, leave

Signalling: the room-code path runs through the 'relay' signal (?net=relay): this script carries the offer and answer
between pages, the way the public MQTT brokers do in play. The copy-paste path is driven through its real text boxes.
STUN is off (?stun=0): localhost needs none, and the full check sends nothing off this PC.

Checks: host + guest join by room code (real clicks on Host a game / Join a game, the code typed), both see each other
move, input-to-move delay on the guest (and the host, for comparison), a guest kills a foe and both get the kill XP,
chat, a phone guest joins with touch, a third friend joins by copy-paste codes (4 players: everyone sees 4, 3 party
frames), a 5th is told the game is full, a guest leaves and its saved hero has the new XP, bandwidth per guest, the
host leaves and the game moves to the first friend still in (netfix hand-off; qa/integrate/coop_netfix.py has the rest). Group play (src/sim/party.js, trade.js): the guest
opens a trade from the host's target strip, a bound item is refused, both press Ready and the items and gold swap; the
guest dies, presses Wait for a rez and the host wakes them with lantern-ash from the party frame's Rez button.
Flight (polish 2026-11-22): the guest talks to the Willowmere kitemaster, opens the kites page and presses Fly with real
clicks; the host's sim flies the guest (gold paid, untargetable on the kite), the guest's own screen follows the kite
and the hero lands at Thornfold on both screens.
Screenshots: qa/out/integrate/coop_*.png.
Prints COOP_DONE ok (or COOP_DONE fail: <what>).
"""
import json, os, sys, time
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'qa', 'out', 'integrate')
os.makedirs(OUT, exist_ok=True)
LIVE = '--live' in sys.argv
ARGS = [a for a in sys.argv[1:] if not a.startswith('--')]
BASE = (ARGS[0] if ARGS else 'http://127.0.0.1:8793/index.html') + ('?coop=1&dev=1' if LIVE else '?net=relay&stun=0&dev=1')
errors, results = [], {}


def log(*a):
    print(*a, flush=True)


class Fail(Exception):
    pass


def check(cond, what):
    if not cond:
        raise Fail(what)
    log('  ok  ', what)


class P:
    """One player: a page in its own context."""

    def __init__(self, browser, name, cls_steps=0, phone=False):
        opts = dict(viewport={'width': 844, 'height': 390}, is_mobile=True, has_touch=True, device_scale_factor=2) if phone else dict(viewport={'width': 1280, 'height': 720})
        self.ctx = browser.new_context(**opts)
        self.page = self.ctx.new_page()
        self.name, self.phone = name, phone
        self.page.on('pageerror', lambda e: errors.append(f'{name} pageerror: {e}'))
        self.page.on('console', lambda m: errors.append(f'{name}: {m.text}') if m.type == 'error' else None)
        self.page.goto(BASE, timeout=30000)
        self.page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=30000)
        err = self.ev('window.__realms.error || null')
        if err:
            raise Fail(f'{name} failed to boot: {err}')
        time.sleep(0.5)
        # a new hero (title -> create), then back to the character select screen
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

    def ev(self, js, arg=None):
        return self.page.evaluate(js, arg) if arg is not None else self.page.evaluate(js)

    def region_xy(self, label):
        return self.ev('''(label) => { const R = __realms; const r = R.ui.regions.find((o) => o.label === label); if (!r) return null;
            const l = R.renderer.layout, d = devicePixelRatio || 1;
            return [(l.ox + (r.rect.x + r.rect.w / 2) * l.base) / d, (l.oy + (r.rect.y + r.rect.h / 2) * l.base) / d]; }''', label)

    def press_button(self, label):
        xy = self.region_xy(label)
        if not xy:
            raise Fail(f'{self.name}: no "{label}" button; have {self.ev("__realms.ui.regions.map((r) => r.label).filter(Boolean)")}')
        if self.phone:
            self.page.touchscreen.tap(xy[0], xy[1])
        else:
            self.page.mouse.click(xy[0], xy[1])
        time.sleep(0.3)

    def tap_dom(self, sel):
        if self.phone:
            self.page.tap(sel)
        else:
            self.page.click(sel)

    def me(self):
        return self.ev('(() => { const p = __realms.player(); return p ? { id: p.id, x: p.x, y: p.y, xp: p.xp, level: p.level, zone: p.zone, party: p.party } : null; })()')

    def players(self):
        return self.ev('__realms.snapshot().entities.filter((e) => e.kind === "player").map((e) => ({ id: e.id, name: e.name, x: e.x, y: e.y }))')

    def log_text(self):
        return self.ev('__realms.ui.log.map((l) => l.text)')

    def shot(self, name):
        time.sleep(0.25)
        self.page.screenshot(path=os.path.join(OUT, f'coop_{name}.png'))
        log(f'  shot coop_{name}.png')


def pump(players):
    """Carry relay-signal messages between pages (the room-code broker's job)."""
    pages = [p for p in players if not p.page.is_closed()]
    ids = {}
    for p in pages:
        for i in p.ev('() => (window.__netRelay && window.__netRelay.ids) || []'):
            ids[i] = p
    for p in pages:
        msgs = p.ev('() => { const r = window.__netRelay; if (!r) return []; const o = r.out; r.out = []; return o; }')
        for m in msgs:
            q = ids.get(m['dst'])
            if q:
                q.ev('(m) => window.__netRelay.deliver(m)', m)


def wait(players, fn, what, timeout=20.0):
    t0 = time.time()
    while time.time() - t0 < timeout:
        pump(players)
        v = fn()
        if v:
            return v
        time.sleep(0.05)
    raise Fail(f'timed out: {what}')


def hold(p, key, secs):
    p.page.keyboard.down(key); time.sleep(secs); p.page.keyboard.up(key)


DELAY_JS = '''async (n) => {
  const R = __realms, out = [];
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  for (let i = 0; i < n; i++) {
    const key = i % 2 ? 'KeyD' : 'KeyA';
    const x0 = R.player().x, t0 = performance.now();
    R.input.press(key);
    while (R.player().x === x0 && performance.now() - t0 < 3000) await frame();
    out.push(Math.round(performance.now() - t0));
    R.input.release(key);
    await new Promise((r) => setTimeout(r, 350));
  }
  return out;
}'''


def join_by_code(players, g, code, shot=None):
    g.press_button('Join a game')
    g.page.wait_for_selector('#net-code-in', timeout=5000)
    if g.phone:
        g.page.tap('#net-code-in')
    g.page.fill('#net-code-in', code.lower())   # typed in lower case: the code is case-blind
    if shot:
        g.shot(shot)
    g.tap_dom('#net-join-go')
    wait(players, lambda: g.ev('__realms.net.role') == 'guest' and g.ev('__realms.ui.mode') == 'game', f'{g.name} joins by room code')


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        try:
            (run_live if LIVE else run)(browser)
            bad = [e for e in errors if 'favicon' not in e]
            check(not bad, f'no console errors ({bad[:5]})')
            log('RESULTS', json.dumps(results))
            log('COOP_DONE ok')
        except Fail as e:
            log('RESULTS', json.dumps(results))
            log('errors', errors[:10])
            log(f'COOP_DONE fail: {e}')
        finally:
            browser.close()


def run(browser):
    log('boot: host, guest (desktop), phone guest, a third friend, a fifth who will not fit')
    H = P(browser, 'Hosta')
    G1 = P(browser, 'Gusta', cls_steps=2)
    G2 = P(browser, 'Phona', cls_steps=1, phone=True)
    G3 = P(browser, 'Thirda', cls_steps=3)
    G5 = P(browser, 'Fifta')
    every = [H, G1, G2, G3, G5]

    log('host a game')
    H.press_button('Host a game')
    code = wait(every, lambda: H.ev('(document.getElementById("net-room-code") || {}).textContent || null'), 'room code shows')
    check(len(code) == 5, f'room code {code}')
    H.shot('host_panel')
    H.page.click('#net-host-close')
    check(H.ev('__realms.ui.mode') == 'game' and H.ev('__realms.net.role') == 'host', 'host is in the world, hosting')

    log('guest joins by room code')
    join_by_code(every, G1, code)
    wait(every, lambda: len(G1.players()) == 2 and len(H.players()) == 2, 'both see two heroes')
    hp, gp = H.me(), G1.me()
    check(hp['party'] is not None and gp['party'] == hp['party'], f'one party ({hp["party"]})')
    check(abs(hp['x'] - gp['x']) < 48 and abs(hp['y'] - gp['y']) < 48, 'the guest arrives beside the host')
    check(G1.ev('__realms.ui.model.party.map((u) => u.name)') == ['Hosta'], 'guest party frame shows the host')
    check(H.ev('__realms.ui.model.party.map((u) => u.name)') == ['Gusta'], 'host party frame shows the guest')
    check(any('Gusta joined' in t for t in H.log_text()), 'host chat: "Gusta joined the party."')
    check(any("joined Hosta's game" in t for t in G1.log_text()), "guest chat: \"You joined Hosta's game.\"")

    log('both see each other move')
    hx0 = next(p for p in G1.players() if p['name'] == 'Hosta')['x']
    hold(H, 'KeyD', 0.8)
    time.sleep(0.3)
    hx1 = next(p for p in G1.players() if p['name'] == 'Hosta')['x']
    check(hx1 > hx0 + 20, f'guest sees the host walk right ({hx0:.0f} -> {hx1:.0f})')
    gx0 = next(p for p in H.players() if p['name'] == 'Gusta')['x']
    hold(G1, 'KeyD', 0.8)
    time.sleep(0.3)
    gx1 = next(p for p in H.players() if p['name'] == 'Gusta')['x']
    check(gx1 > gx0 + 20, f'host sees the guest walk right ({gx0:.0f} -> {gx1:.0f})')
    check(abs(G1.me()['x'] - gx1) < 6, 'the guest sees itself where the host has it')

    log('input-to-move delay (key press to the hero drawn moving)')
    g_delay = G1.ev(DELAY_JS, 8)
    h_delay = H.ev(DELAY_JS, 8)
    med = lambda a: sorted(a)[len(a) // 2]
    results['guest_input_to_move_ms'] = {'median': med(g_delay), 'max': max(g_delay), 'samples': g_delay}
    results['host_input_to_move_ms'] = {'median': med(h_delay), 'max': max(h_delay), 'samples': h_delay}
    ack = G1.ev('__realms.net.stats().guest.ackMs')
    results['guest_cmd_to_host_frame_ms'] = {'median': med(ack) if ack else None, 'n': len(ack)}
    check(med(g_delay) < 400, f'guest input-to-move median {med(g_delay)} ms (host {med(h_delay)} ms)')

    log('a guest kills a foe: both get the kill XP')
    mob = H.ev('''() => { const w = __realms.world; const g = w.state.ents.find((e) => e.kind === 'player' && e.name === 'Gusta');
        const id = w.spawnMob({ mob: 'ink_slime', zone: g.zone, x: Math.floor(g.x / 256), y: Math.floor((g.y - 1) / 256) });
        const m = w.get(id); m.hp = 1; return id; }''')
    xp_h0 = H.ev('__realms.world.state.ents.find((e) => e.name === "Hosta").xp')
    xp_g0 = H.ev('__realms.world.state.ents.find((e) => e.name === "Gusta").xp')
    wait(every, lambda: G1.ev(f'__realms.snapshot().entities.some((e) => e.id === {mob})'), 'the guest sees the new foe')
    G1.ev(f'() => {{ __realms.ui.act.send({{ t: "target", id: {mob} }}); __realms.ui.act.send({{ t: "attack", id: {mob} }}); }}')
    wait(every, lambda: H.ev(f'(__realms.world.get({mob}) || {{ dead: true }}).dead'), 'the foe dies', timeout=15)
    time.sleep(0.6)
    tagger = H.ev(f'(() => {{ const m = __realms.world.get({mob}); return m ? m.tagger : null; }})()')
    xp_h1 = H.ev('__realms.world.state.ents.find((e) => e.name === "Hosta").xp')
    xp_g1 = H.ev('__realms.world.state.ents.find((e) => e.name === "Gusta").xp')
    check(xp_g1 > xp_g0, f'the guest got kill XP ({xp_g0} -> {xp_g1})')
    check(xp_h1 > xp_h0, f'the host, nearby, got kill XP too ({xp_h0} -> {xp_h1})')
    check(G1.me()['xp'] == xp_g1, 'the guest sees its own new XP')
    check(any('You gain' in t for t in G1.log_text()), 'guest chat: "You gain ... experience."')
    check(any('You gain' in t for t in H.log_text()), 'host chat: "You gain ... experience." (shared)')
    results['kill'] = {'host_xp': [xp_h0, xp_h1], 'guest_xp': [xp_g0, xp_g1], 'tagger': tagger}

    log('chat')
    x_before = G1.me()['x']
    G1.page.keyboard.press('Enter')
    G1.page.wait_for_selector('#net-chat-input', timeout=3000)
    G1.page.keyboard.type('hello from Gusta')
    G1.page.keyboard.press('Enter')
    wait(every, lambda: any('[Party] Gusta: hello from Gusta' in t for t in H.log_text()), 'host sees the chat line')
    wait(every, lambda: any('[Party] Gusta: hello from Gusta' in t for t in G1.log_text()), 'guest sees its own line come back')
    check(G1.me()['x'] == x_before, 'typing (w, a, s, d among the letters) did not walk the hero')

    group_checks(every, H, G1)
    flight_checks(every, H, G1)

    log('phone guest joins with touch')
    join_by_code(every, G2, code, shot='phone_join')
    wait(every, lambda: len(G2.players()) == 3 and len(H.players()) == 3, 'three heroes')

    log('a third friend joins by copy-paste codes')
    G3.press_button('Join a game')
    G3.page.wait_for_selector('#net-manual-join')
    G3.page.click('#net-manual-join summary')
    G3.page.click('#net-joincode-make')
    jc = wait(every, lambda: G3.ev('document.getElementById("net-joincode-out").value || null'), 'join code made')
    H.page.click('#net-bar-room')
    H.page.wait_for_selector('#net-manual-host')
    H.page.click('#net-manual-host summary')
    H.page.fill('#net-joincode-in', jc)
    H.page.click('#net-reply-make')
    rc = wait(every, lambda: H.ev('document.getElementById("net-reply-out").value || null'), 'reply code made')
    results['copy_paste_code_chars'] = {'join': len(jc), 'reply': len(rc)}
    H.shot('host_reply_code')
    H.page.click('#net-host-close')
    G3.page.fill('#net-reply-in', rc)
    G3.page.click('#net-reply-go')
    wait(every, lambda: G3.ev('__realms.net.role') == 'guest' and G3.ev('__realms.ui.mode') == 'game', 'Thirda joins by copy-paste codes')
    wait(every, lambda: all(len(p.players()) == 4 for p in (H, G1, G2, G3)), 'all four see four heroes')
    for p in (H, G1, G2, G3):
        check(len(p.ev('__realms.ui.model.party')) == 3, f'{p.name}: three party frames')
    check(H.ev('document.getElementById("net-bar-count").textContent') == '4 of 4', 'host bar: 4 of 4')

    log('a fifth is told the game is full')
    G5.press_button('Join a game')
    G5.page.wait_for_selector('#net-code-in')
    G5.page.fill('#net-code-in', code)
    G5.page.click('#net-join-go')
    wait(every, lambda: 'full' in (G5.ev('(document.getElementById("net-join-status") || {}).textContent || ""')), 'the fifth sees "That game is full"')
    check(G5.ev('__realms.ui.mode') == 'select', 'the fifth stays on character select')

    log('bandwidth over 10 s (host walks a square, a guest fights a slime)')
    b0 = {g['name']: g['stats']['out'] for g in H.ev('__realms.net.stats().guests')}
    in0 = G1.ev('__realms.net.stats().guest.link.out')
    t0 = time.time()
    G2.ev('''() => { const m = __realms.snapshot().entities.find((e) => e.kind === 'mob' && !e.dead); if (m) __realms.ui.act.send({ t: 'attack', id: m.id }); }''')
    for k in ('KeyD', 'KeyS', 'KeyA', 'KeyW'):
        hold(H, k, 2.4)
    dt = time.time() - t0
    b1 = {g['name']: g['stats']['out'] for g in H.ev('__realms.net.stats().guests')}
    in1 = G1.ev('__realms.net.stats().guest.link.out')
    bw = {n: round((b1[n] - b0.get(n, 0)) / dt / 1024, 2) for n in b1}
    results['host_to_guest_KiB_per_s'] = bw
    results['guest_to_host_KiB_per_s'] = round((in1 - in0) / dt / 1024, 3)
    check(all(v < 40 for v in bw.values()), f'host to each guest under 40 KiB/s ({bw})')
    H.shot('host_4p'); G1.shot('guest_4p'); G2.shot('phone_guest_4p')

    log('a guest leaves: its saved hero has the new XP')
    G1.page.click('#net-bar-leave')
    wait(every, lambda: G1.ev('__realms.ui.mode') == 'select', 'Gusta back on character select')
    time.sleep(0.8)
    xp_g_host = xp_g1
    stored = G1.ev('(() => { const c = __realms.ui.store.list().find((o) => o.name === "Gusta"); return { xp: c.xp, level: c.level, sxp: c.state && c.state.xp, slv: c.state && c.state.level }; })()')
    results['left_guest_saved'] = stored
    check(stored['sxp'] is not None and (stored['slv'] > 1 or stored['sxp'] >= xp_g_host), f'the stored hero has the new XP ({stored}, earned {xp_g_host})')
    wait(every, lambda: len(H.players()) == 3, 'host: Gusta is gone')
    check(any('Gusta left' in t for t in H.log_text()), 'host chat: "Gusta left."')
    check(any('Gusta left' in t for t in G2.log_text()), 'phone guest chat: "Gusta left."')

    log('the host leaves: the game moves to the first friend still in (netfix hand-off), heroes kept')
    G2.ev('() => __realms.ui.saveProgress()')
    g3id = G3.ev('__realms.playerId')
    H.page.close(run_before_unload=True)
    wait([G2, G3], lambda: G2.ev('__realms.net.role') == 'host', 'Phona (joined first of those left) hosts now', timeout=60)
    wait([G2, G3], lambda: G3.ev('__realms.net.role') == 'guest' and not G3.ev('__realms.net.stats().reconnecting'), "Thirda is in Phona's game", timeout=90)
    check(G3.ev('__realms.playerId') == g3id, 'Thirda: the same hero')
    wait([G2, G3], lambda: len(G2.players()) == 2 and len(G3.players()) == 2, 'both see two heroes (the old host went home)', timeout=30)
    for g in (G2, G3):
        check(g.ev('__realms.ui.mode') == 'game', f'{g.name} kept playing')
        saved = g.ev(f'(() => {{ const c = __realms.ui.store.list().find((o) => o.name === "{g.name}"); return !!(c && c.state); }})()')
        check(saved, f'{g.name}: hero saved on this device')
    G2.shot('phone_host_left')
    # the guest leaves and plays solo again afterwards
    G3.page.click('#net-bar-leave')
    wait([G2, G3], lambda: G3.ev('__realms.ui.mode') == 'select', 'Thirda back on character select')
    G3.press_button('Enter World')
    check(G3.ev('__realms.ui.mode') == 'game' and G3.ev('__realms.net.role') is None, 'Thirda plays solo again')


def group_checks(every, H, G1):
    """Trade and rez between two browsers, through the real buttons (group play basics)."""
    log('trade: guest opens it from the host target strip, a bound item is refused, both Ready, the swap')
    ids = H.ev('''() => { const w = __realms.world, R = __realms; const h = w.get(R.playerId), g = w.state.ents.find((e) => e.kind === 'player' && e.name === 'Gusta');
        g.zone = h.zone; g.x = h.x + 256; g.y = h.y; g.mx = 0; g.my = 0; g.gold = 40;
        h.bag.push({ item: 'potion', qty: 3, uid: 4101 });
        h.bag.push({ item: 'reeves_tally_ring', qty: 1, uid: 4102, inst: { ilvl: 12, rarity: 'legendary', affixes: [] } });
        return { h: h.id, g: g.id, hg: h.gold || 0 }; }''')
    G1.ev(f'() => __realms.ui.act.send({{ t: "target", id: {ids["h"]} }})')
    wait(every, lambda: G1.region_xy('grp:trade'), 'the guest sees Trade under the host target frame')
    G1.press_button('grp:trade')
    wait(every, lambda: H.ev('!!(__realms.hud().group && __realms.hud().group.trade)') and G1.ev('!!(__realms.ui.model.group && __realms.ui.model.group.trade)'), 'both trade windows open')
    H.page.wait_for_timeout(200); H.ev('__realms.redraw()')
    wait(every, lambda: H.region_xy('trade:bag:4102'), 'host sees its bags in the trade window')
    H.press_button('trade:bag:4102')
    wait(every, lambda: any('binds when picked up' in t for t in H.log_text()), 'host: the legendary is refused ("binds when picked up")')
    check(H.ev('__realms.hud().group.trade.mine.items.length') == 0, 'nothing offered')
    H.press_button('trade:bag:4101')
    G1.press_button('trade:gold:+10')
    wait(every, lambda: G1.ev('(__realms.ui.model.group.trade || {}).theirs && __realms.ui.model.group.trade.theirs.items.length === 1')
         and H.ev('__realms.hud().group.trade.theirs.gold') == 10, 'each sees the other offer')
    H.shot('trade_host')
    G1.press_button('trade:ready')
    wait(every, lambda: H.ev('__realms.hud().group.trade.theirs.ready'), 'host sees the guest Ready')
    H.press_button('trade:ready')
    wait(every, lambda: not H.ev('!!(__realms.hud().group && __realms.hud().group.trade)'), 'the trade completes')
    got = H.ev(f'''() => {{ const w = __realms.world, h = w.get({ids["h"]}), g = w.get({ids["g"]});
        return {{ hGold: h.gold || 0, gGold: g.gold, gPotions: g.bag.filter((s) => s.item === 'potion').reduce((n, s) => n + s.qty, 0), hHas: h.bag.some((s) => s.uid === 4101), ring: h.bag.some((s) => s.uid === 4102) }}; }}''')
    results['trade'] = got
    check(got['hGold'] == ids['hg'] + 10 and got['gGold'] == 30, f'gold moved: host +10, guest 40 -> 30 ({got})')
    check(got['gPotions'] >= 3 and not got['hHas'] and got['ring'], 'the potions moved; the bound ring stayed')
    wait(every, lambda: any('Trade with Hosta' in t for t in G1.log_text()), 'guest chat: the trade line')

    log('rez: the guest dies, waits; the host wakes them with lantern-ash from the party frame')
    H.ev('() => __realms.dev.item("lantern_ash", 2)')
    H.ev(f'() => {{ const w = __realms.world; w.internals.combat.kill(w.get({ids["g"]}), null); }}')
    wait(every, lambda: G1.ev('!!(__realms.ui.model.group && __realms.ui.model.group.death)'), 'the guest sees the death panel')
    G1.ev('__realms.redraw()')
    G1.shot('death_panel')
    G1.press_button('grp:wait')
    wait(every, lambda: H.ev(f'__realms.world.get({ids["g"]}).deathWait.choice') == 'wait', 'the guest chose Wait')
    time.sleep(4)
    check(H.ev(f'__realms.world.get({ids["g"]}).dead'), 'still dead after the usual 3 s (waiting for a rez)')
    H.ev('__realms.redraw()')
    wait(every, lambda: H.region_xy(f'grp:rez:{ids["g"]}'), 'the host sees Rez on the guest party frame')
    H.press_button(f'grp:rez:{ids["g"]}')
    wait(every, lambda: G1.ev('!!(__realms.ui.model.group.death && __realms.ui.model.group.death.rez)'), 'the guest sees the rez coming')
    G1.shot('rez_incoming')
    wait(every, lambda: not H.ev(f'__realms.world.get({ids["g"]}).dead'), 'the guest is awake', timeout=20)
    st = H.ev(f'''() => {{ const w = __realms.world, g = w.get({ids["g"]}), h = w.get({ids["h"]});
        return {{ hp: g.hp, hpMax: g.hpMax, ash: h.bag.filter((s) => s.item === 'lantern_ash').reduce((n, s) => n + s.qty, 0) }}; }}''')
    results['rez'] = st
    check(st['hp'] == round(st['hpMax'] * 0.35), f'woke at 35% health ({st})')
    check(st['ash'] == 1, 'one lantern-ash used')
    wait(every, lambda: any('woke you where you fell' in t for t in G1.log_text()), 'guest chat: "Hosta woke you where you fell."')
    # back to full, so the bandwidth check below is not measuring a mana bar refilling (every point of mana resends the
    # guest's whole HUD block, about 22 KiB/s while it refills: a frames.js matter, not group play)
    H.ev(f'() => {{ const g = __realms.world.get({ids["g"]}); g.hp = g.hpMax; if (g.res) g.res.cur = g.res.kind === "resolve" ? 0 : g.res.max; }}')


def flight_checks(every, H, G1):
    """A guest flies with a kitemaster: the command goes to the host, the host's sim moves the guest, both see it land."""
    log('flight: the guest flies from Willowmere to Thornfold (host-authoritative)')
    ids = H.ev('''() => { const w = __realms.world, R = __realms; const g = w.state.ents.find((e) => e.kind === 'player' && e.name === 'Gusta');
        const fm = w.state.ents.find((e) => e.kind === 'npc' && e.template === 'fm_willowmere');
        g.level = Math.max(g.level, 8); w.internals.stats.recalc(g); g.hp = g.hpMax;
        g.flights = [...new Set([...(g.flights || []), 'willowmere', 'thornfold'])]; g.gold = 100;
        g.zone = fm.zone; g.x = fm.x; g.y = fm.y + 256; g.mx = 0; g.my = 0; g.target = null; g.inCombat = false; g.lastCombat = -99999;
        return { g: g.id, fm: fm.id, land: __realms.content.travel.flight.points.thornfold.land }; }''')
    wait(every, lambda: G1.ev(f'__realms.snapshot().entities.some((e) => e.id === {ids["fm"]})'), 'the guest sees the kitemaster')
    G1.ev(f'() => __realms.ui.act.send({{ t: "interact", id: {ids["fm"]} }})')
    wait(every, lambda: G1.ev('!!(__realms.ui.state.dialog && __realms.ui.state.dialog.flight)'), 'the guest sees the kitemaster window')
    G1.ev('__realms.redraw()')
    G1.press_button('Show me where the kites fly.')
    G1.ev('__realms.redraw()')
    wait(every, lambda: G1.region_xy('Fly'), 'the guest sees a lit Fly button')
    G1.shot('flight_page')
    G1.press_button('Fly')
    wait(every, lambda: H.ev(f'!!__realms.world.get({ids["g"]}).flight'), 'the host flies the guest')
    gold = H.ev(f'__realms.world.get({ids["g"]}).gold')
    check(gold < 100, f'the guest paid for the kite (100 -> {gold})')
    wait(every, lambda: G1.ev('!!(__realms.player() || {}).flight'), "the guest's own screen has the kite")
    x0 = G1.me()['x']
    time.sleep(2.0)
    wait(every, lambda: abs(G1.me()['x'] - x0) > 16, 'the guest moves on its own screen while flying')
    H.shot('flight_host'); G1.shot('flight_guest')
    lx, ly = ids['land'][0] * 16 + 8, ids['land'][1] * 16 + 8
    wait(every, lambda: not H.ev(f'!!__realms.world.get({ids["g"]}).flight'), 'the guest lands (host)', timeout=180)
    hp = H.ev(f'(() => {{ const g = __realms.world.get({ids["g"]}); return {{ x: g.x / 16, y: g.y / 16, zone: g.zone }}; }})()')
    check(abs(hp['x'] - lx) < 40 and abs(hp['y'] - ly) < 40, f'landed at Thornfold on the host ({hp}, want ~{lx},{ly})')
    wait(every, lambda: not G1.ev('!!(__realms.player() || {}).flight') and abs(G1.me()['x'] - lx) < 40 and abs(G1.me()['y'] - ly) < 40, 'landed at Thornfold on the guest screen', timeout=10)
    results['flight'] = {'gold_after': gold, 'landed': hp}
    # back beside the host for the rest of the run
    H.ev(f'''() => {{ const w = __realms.world, R = __realms; const h = w.get(R.playerId), g = w.get({ids["g"]}); g.zone = h.zone; g.x = h.x + 256; g.y = h.y; g.mx = 0; g.my = 0; }}''')


def run_live(browser):
    log('live: room code over the public MQTT brokers, Google STUN')
    H = P(browser, 'Hosta')
    G = P(browser, 'Gusta', cls_steps=2)
    H.press_button('Host a game')
    t0 = time.time()
    code = wait([H, G], lambda: H.ev('(document.getElementById("net-room-code") || {}).textContent || null'), 'room code shows', timeout=20)
    results['room_open_s'] = round(time.time() - t0, 1)
    H.page.click('#net-host-close')
    t0 = time.time()
    join_by_code([H, G], G, code)
    results['join_s'] = round(time.time() - t0, 1)
    wait([H, G], lambda: len(G.players()) == 2 and len(H.players()) == 2, 'both see two heroes')
    hx0 = next(p for p in G.players() if p['name'] == 'Hosta')['x']
    hold(H, 'KeyA', 0.8)
    time.sleep(0.3)
    hx1 = next(p for p in G.players() if p['name'] == 'Hosta')['x']
    check(hx1 < hx0 - 20, f'guest sees the host walk ({hx0:.0f} -> {hx1:.0f})')
    G.page.click('#net-bar-leave')
    wait([H, G], lambda: G.ev('__realms.ui.mode') == 'select' and len(H.players()) == 1, 'the guest leaves')


if __name__ == '__main__':
    main()
