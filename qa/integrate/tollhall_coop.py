"""The Tollhall with four real clients (stage 4 lane s4raid; the qa/integrate/coop.py pattern): one host and three friends,
each in its own browser context, real WebRTC data channels on this PC (?net=relay&stun=0: nothing leaves the PC).

    python tools/dev/serve.py --port 8979        (in another shell; curl a file only this tree has first)
    python qa/integrate/tollhall_coop.py [base_url] [--soak 90]

The host makes a game, three friends join by room code. On the host (test-only moves, as the stage shots do): the cap is
raised to 50 on the host's own content, every hero is level 50 with The Streets Still Selling done, and a one-off join
sends the party to the Fair Gate street; then every hero walks up through the Tollhall door into ONE party copy. Each
client must see itself in that copy with four heroes. The soak: the Toll-Clerk's fight for --soak seconds (heroes kept
alive by the host; the bar's sweep must reach every client as a cast), the Clerk falls (each hero gets a Toll Ticket),
the Lot-Caller's fight for a while (a Lot! call must reach a friend's screen), he falls (each hero gets the Toll Purse's
Redeemed token). 0 console errors on every client. Screenshots: qa/out/integrate/tollhall_coop_*.png.
Prints TOLLHALL_COOP_DONE ok (or TOLLHALL_COOP_DONE fail: <what>).
"""
import json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
ARGV = sys.argv[1:]
SOAK = float(ARGV[ARGV.index('--soak') + 1]) if '--soak' in ARGV else 90.0
POS = [a for i, a in enumerate(ARGV) if not a.startswith('--') and (i == 0 or ARGV[i - 1] != '--soak')]
sys.argv = [sys.argv[0]] + POS[:1]          # coop.py reads its base url from argv on import
import coop                                  # noqa: E402  (P's helpers, pump, wait, join_by_code, check, Fail)
from coop import pump, wait, join_by_code, check, Fail, log  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

OUT = coop.OUT
errors, results = coop.errors, coop.results


class P(coop.P):
    """coop.P with longer waits: the 4th browser's goto times out under load on this shared PC."""

    def __init__(self, browser, name, cls_steps=0, phone=False):
        opts = dict(viewport={'width': 844, 'height': 390}, is_mobile=True, has_touch=True, device_scale_factor=2) if phone else dict(viewport={'width': 1280, 'height': 720})
        self.ctx = browser.new_context(**opts)
        self.page = self.ctx.new_page()
        self.name, self.phone = name, phone
        self.page.on('pageerror', lambda e: errors.append(f'{name} pageerror: {e}'))
        self.page.on('console', lambda m: errors.append(f'{name}: {m.text} ({(m.location or {}).get("url", "")})') if m.type == 'error' else None)
        for attempt in (1, 2):
            try:
                self.page.goto(coop.BASE, timeout=120000)
                self.page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=120000)
                break
            except Exception as e:  # noqa
                if attempt == 2:
                    raise
                log(f'  {name}: boot retry ({e!r})')
        err = self.ev('window.__realms.error || null')
        if err:
            raise Fail(f'{name} failed to boot: {err}')
        time.sleep(0.5)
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

    def zone(self):
        return self.ev('(__realms.player() || {}).zone || null')

    def shot(self, name):
        time.sleep(0.25)
        self.page.screenshot(path=os.path.join(OUT, f'tollhall_coop_{name}.png'))
        log(f'  shot tollhall_coop_{name}.png')


SETUP = '''() => { const W = __realms.world, P = W.content.progression;
  if (P.maxLevel < 50) { P.maxLevel = 50; while (P.xpToNext.length < 50) P.xpToNext.push(P.xpToNext[P.xpToNext.length - 1]); while (P.xpAtLevel.length <= 50) P.xpAtLevel.push(P.xpAtLevel[P.xpAtLevel.length - 1] + P.xpToNext[P.xpAtLevel.length - 1]); }
  const ps = W.state.ents.filter((e) => e.kind === 'player');
  for (const e of ps) { W.setLevel(e.id, 50); e.questsDone = [...new Set([...(e.questsDone || []), 'em_pay_going_in', 'em_streets_still_selling'])]; e.hp = e.hpMax; }
  // a one-off join under each hero's feet to the Fair Gate street (test only, never in the game's data)
  // (a new hero starts in a start realm, so the join goes on whatever zone each hero stands in)
  window.__qaJoinZones = [];
  for (const e of ps) { const Z = W.content.zones[e.zone]; window.__qaJoinZones.push(e.zone); const tx = Math.floor(e.x / 256), ty = Math.floor((e.y - 1) / 256); Z.joins.push({ x: tx - 1, y: ty - 1, w: 3, h: 3, to: 'drovers_reach', tx: 293, ty: 77, dir: 'up', qa: true }); W.enqueue(e.id, { t: 'move', dx: 1, dy: 0 }); }
  return ps.map((e) => ({ id: e.id, name: e.name, level: e.level })); }'''
UNJOIN = '''() => { for (const z of window.__qaJoinZones || []) { const Z = __realms.world.content.zones[z]; Z.joins = Z.joins.filter((j) => !j.qa); } for (const e of __realms.world.state.ents.filter((x) => x.kind === 'player')) __realms.world.enqueue(e.id, { t: 'move', dx: 0, dy: 0 }); }'''
DOOR = '''() => { const W = __realms.world; const ps = W.state.ents.filter((e) => e.kind === 'player');
  ps.forEach((e, i) => { e.x = (292 + (i % 3)) * 256 + 128; e.y = 75 * 256 - 16; e.mx = 0; e.my = 0; W.enqueue(e.id, { t: 'move', dx: 0, dy: -1 }); });
  return ps.map((e) => e.zone); }'''
STOP = '''() => { for (const e of __realms.world.state.ents.filter((x) => x.kind === 'player')) __realms.world.enqueue(e.id, { t: 'move', dx: 0, dy: 0 }); }'''
CALM_TRASH = '''() => { const W = __realms.world, me = W.get(__realms.playerId);
  for (const m of W.state.ents.filter((e) => e.kind === 'mob' && e.zone === me.zone && !(e.spawn && e.spawn.boss))) W.internals.remove(m); }'''
TO_BOSS = '''(tpl) => { const W = __realms.world, me = W.get(__realms.playerId); const b = W.state.ents.find((e) => e.zone === me.zone && e.template === tpl && !e.dead);
  const ps = W.state.ents.filter((e) => e.kind === 'player' && e.zone === me.zone);
  ps.forEach((e, i) => { e.x = b.x + (i - 1.5) * 300; e.y = b.y + 600; e.hp = e.hpMax; W.enqueue(e.id, { t: 'target', id: b.id }); W.enqueue(e.id, { t: 'attack', id: b.id }); });
  W.internals.ai.engage(b, ps[0], false); return b.id; }'''
# the soak is about four screens in one fight, not the numbers: the host keeps every hero up (a test-only ward that takes
# no damage, refreshed) so nobody lies dead out of the loot
TOPUP = '''() => { const W = __realms.world, K = W.internals.combat;
  for (const e of W.state.ents.filter((x) => x.kind === 'player' && !x.dead)) { e.hp = e.hpMax;
    if (!(e.auras || []).some((a) => a.id === 'qa_ward')) K.applyAura(e, e, { id: 'qa_ward', name: 'QA Ward', icon: 'icon_shield', kind: 'buff', duration: 600, flags: ['immune'] }, {}); } }'''
KILL = '''(tpl) => { const W = __realms.world, me = W.get(__realms.playerId); const b = W.state.ents.find((e) => e.zone === me.zone && e.template === tpl && !e.dead); if (b) W.internals.combat.kill(b, me); return !!b; }'''
# the hero's own bag and the loot still waiting on the corpse (pendingLoot), as this client sees them
BAG = '''(ids) => { const p = __realms.player(); const txt = JSON.stringify([p.bag || [], p.pendingLoot || []]); return ids.map((id) => txt.split('"' + id + '"').length - 1); }'''


def soak(every, H, secs, probe):
    """Keep the relay pumped for secs, the host topping the heroes up; returns what probe(p) saw on each client."""
    seen = {p.name: set() for p in every}
    t0 = time.time()
    while time.time() - t0 < secs:
        pump(every)
        H.ev(TOPUP)
        for p in every:
            for v in probe(p) or []:
                seen[p.name].add(v)
        time.sleep(0.1)
    return seen


def run(browser):
    log('boot: a host and three friends (one on a phone)')
    H = P(browser, 'Hosta')
    G1 = P(browser, 'Gusta', cls_steps=1)
    G2 = P(browser, 'Phona', cls_steps=2, phone=True)
    G3 = P(browser, 'Thirda', cls_steps=3)
    every = [H, G1, G2, G3]
    H.press_button('Host a game')
    code = wait(every, lambda: H.ev('(document.getElementById("net-room-code") || {}).textContent || null'), 'room code shows')
    H.page.click('#net-host-close')
    for g in (G1, G2, G3):
        join_by_code(every, g, code)
    wait(every, lambda: all(len(p.players()) == 4 for p in every), 'all four see four heroes', timeout=60)
    party = {p.name: p.me()['party'] for p in every}
    check(len(set(party.values())) == 1 and None not in party.values(), f'one party ({party})')

    log('to the Fair Gate street, then through the Tollhall door')
    results['setup'] = H.ev(SETUP)
    wait(every, lambda: all(p.zone() == 'drovers_reach' for p in every), 'all four on the Fair Gate street', timeout=60)
    H.ev(UNJOIN)
    time.sleep(2.0)
    H.ev(DOOR)
    zones = wait(every, lambda: (lambda z: z if all(x and x.startswith('tollhall#') for x in z) else None)([p.zone() for p in every]), 'all four in the Tollhall', timeout=90)
    H.ev(STOP)
    check(len(set(zones)) == 1, f'one party copy ({zones})')
    results['copy'] = zones[0]
    for p in every:
        wait(every, lambda: p.ev('!window.__realms.renderer.is3d || (window.__realms.renderer.ready && !(window.__realms.renderer.loadingCard || {}).active)'), f'{p.name}: the wing is drawn', timeout=180)
    wait(every, lambda: all(len(p.players()) == 4 for p in every), 'four heroes on every screen in the wing', timeout=30)
    H.ev(CALM_TRASH)
    for p in every:
        p.shot(f'in_{p.name.lower()}')

    log(f'the Toll-Clerk, {SOAK:.0f} s')
    H.ev(TOPUP)
    results['chest_id'] = H.ev('''() => { const W = __realms.world, me = W.get(__realms.playerId); return W.state.ents.filter((e) => e.zone === me.zone && e.kind === 'object').map((e) => e.id + ':' + e.template); }''')
    H.ev(TO_BOSS, 'th_toll_clerk')
    probe = lambda p: [e for e in p.ev('''() => __realms.snapshot().entities.filter((e) => e.kind === 'mob' && e.cast).map((e) => e.cast.ability)''')]
    seen = soak(every, H, SOAK, probe)
    results['clerk_casts_seen'] = {k: sorted(v) for k, v in seen.items()}
    for p in every:
        check('th_bar_sweep' in seen[p.name], f'{p.name} saw the Bar sweep cast')
    H.shot('clerk_host'); G2.shot('clerk_phone')
    H.ev(KILL, 'th_toll_clerk')
    wait(every, lambda: all(sum(p.ev(BAG, ['toll_ticket_head', 'toll_ticket_hands', 'toll_ticket_feet'])) >= 1 for p in every), 'every hero got a Toll Ticket', timeout=30)

    log('the Lot-Caller')
    H.ev(TO_BOSS, 'th_lot_caller')
    probe2 = lambda p: [a for a in p.ev('''() => __realms.snapshot().entities.filter((e) => e.kind === 'player').flatMap((e) => (e.auras || []).map((a) => a.id)).filter((id) => /^th_/.test(id))''')]
    seen2 = soak(every, H, max(40.0, SOAK / 2), probe2)
    results['caller_auras_seen'] = {k: sorted(v) for k, v in seen2.items()}
    check(any('th_lot_called' in v for v in seen2.values()), 'a Lot! call reached the screens')
    G1.shot('caller_guest')
    H.ev(KILL, 'th_lot_caller')
    wait(every, lambda: all(p.ev(BAG, ['th_redeemed'])[0] >= 1 for p in every), 'every hero got the Toll Purse (Redeemed)', timeout=30)
    stats = H.ev('__realms.net.stats().guests')
    results['guests'] = [{'name': g.get('name'), 'out': g.get('stats', {}).get('out')} for g in stats]


def main():
    ok, why = True, ''
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'])
        try:
            run(browser)
            bad = [e for e in errors if 'favicon' not in e]
            check(not bad, f'no console errors ({bad[:5]})')
        except Exception as e:  # noqa
            ok, why = False, repr(e)
        finally:
            browser.close()
    log('RESULTS', json.dumps(results))
    if not ok:
        log('errors', errors[:10])
    log('TOLLHALL_COOP_DONE ok' if ok else f'TOLLHALL_COOP_DONE fail: {why}')


if __name__ == '__main__':
    main()
