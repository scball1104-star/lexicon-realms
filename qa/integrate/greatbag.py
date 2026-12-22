"""Real-browser check of Greatblade's two-hand sword and the worn bags (playtest 12/22, qa/tests/greatbag.test.mjs is the rules).

    timeout 900 python qa/integrate/greatbag.py <base_url> [--style tome|lantern|classic] [--phone] [--3d] [--coop] [--out DIR]

One Warden, or with --coop a host and a guest (real WebRTC, coop.py's relay signal; --phone makes the guest a phone).
Real clicks and taps on the real buttons. Prints GREATBAG_BROWSER ok (or GREATBAG_BROWSER fail: <what>).
"""
import json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
def opt(name, d=None):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else d
STYLE, PHONE, COOP, R3D, OUTDIR = opt('--style', 'tome'), '--phone' in sys.argv, '--coop' in sys.argv, '--3d' in sys.argv, opt('--out')
sys.argv = [sys.argv[0], sys.argv[1]]
import coop
from coop import P, check, log, join_by_code, errors, Fail
from playwright.sync_api import sync_playwright, Page
for _n in ('goto', 'wait_for_function'):      # the PC is shared: coop.py's 30 s boot limits are too short when it is busy
    def _slow(self, *a, _f=getattr(Page, _n), **k):
        return _f(self, *a, **{**k, 'timeout': 150000})
    setattr(Page, _n, _slow)
coop.BASE += {'tome': '&hud=tome', 'lantern': '&hud=classic&skin=lantern', 'classic': '&hud=classic&skin=classic'}[STYLE] + ('&r=3d' if R3D else '')
_wait = coop.wait
def wait(every, fn, what, timeout=45.0):
    return _wait(every, fn, what, timeout)
coop.wait = wait
if OUTDIR:
    coop.OUT = OUTDIR
TAG = f'gb_{"coop_" if COOP else ""}{STYLE}{"_phone" if PHONE else ""}{"_3d" if R3D else ""}'
GB = 'b2_warden_oathblade_greatblade'


def shot(p, name, settle=0.0):
    time.sleep(settle)
    p.ev('__realms.redraw()')
    p.shot(f'{TAG}_{p.name}_{name}')


def see(every, p, label, what):
    def f():
        p.ev('__realms.redraw()')
        return p.region_xy(label)
    return wait(every, f, what)


def press(every, p, label, what=None):
    see(every, p, label, what or f'{p.name}: "{label}" is on screen')
    box = p.ev('''(label) => { const r = __realms.ui.regions.find((o) => o.label === label), l = __realms.renderer.layout, d = devicePixelRatio || 1;
        const x = (l.ox + r.rect.x * l.base) / d, y = (l.oy + r.rect.y * l.base) / d; return [x, y, x + r.rect.w * l.base / d, y + r.rect.h * l.base / d, innerWidth, innerHeight]; }''', label)
    if not (box[0] >= -1 and box[1] >= -1 and box[2] <= box[4] + 1 and box[3] <= box[5] + 1):
        raise Fail(f'{p.name}: "{label}" runs off the screen {box}')
    p.press_button(label)


def right(p, label):
    x, y = p.region_xy(label)
    p.page.mouse.click(x, y, button='right'); time.sleep(0.3)


def owned(H, i):
    return H.ev('''(i) => { const p = __realms.world.get(i), n = {}, add = (k, q) => { n[k] = (n[k] || 0) + q; };
        for (const v of Object.values(p.equip)) if (v) add(typeof v === 'string' ? v : v.item, 1);
        for (const l of [p.bag, p.pendingLoot]) for (const s of l || []) add(s.item, s.qty); for (const b of p.bags) add(b, 1);
        return JSON.stringify(Object.entries(n).sort()); }''', i)


def greatblade(every, H, p, i):
    H.ev('''([i, ke]) => { const w = __realms.world, e = w.get(i); w.setLevel(i, 12); e.inCombat = false; e.bags = ['starter_satchel'];
        e.build.ranks = { [ke]: 4 }; e.build.undo = []; e.build.freeRespec = true; w.internals.data.forget(i);
        e.equip = { main: { item: 'gate_sword', inst: { ilvl: 12, rarity: 'rare', affixes: [] } }, off: { item: 'plank_shield', inst: { ilvl: 12, rarity: 'rare', affixes: [], margins: 1 } }, chest: e.equip.chest };
        e.bag = [{ item: 'potion', qty: 3, uid: 901 }]; e.uidNext = 950; w.internals.stats.recalc(e); }''', [i, 'b2_warden_oathblade_keen_edge'])
    was = owned(H, i)
    wait(every, lambda: p.ev('((__realms.player().equip.off || {}).item)') == 'plank_shield' and p.ev('__realms.player().level') == 12, f'{p.name}: dressed')
    # full bags: the talent says why it cannot be taken
    H.ev("(i) => { const e = __realms.world.get(i); e.keepBag = e.bag; e.bag = Array.from({ length: 16 }, (_, k) => ({ item: 'padded_jerkin', qty: 1, uid: 960 + k })); }", i)
    p.ev('(n) => __realms.ui.act.b2({ t: "b2_learn", node: n })', GB)
    wait(every, lambda: any('Free one bag slot' in t for t in p.log_text()), f'{p.name}: full bags, told in words')
    check(H.ev(f'!!__realms.world.get({i}).equip.off'), f'{p.name}: and the shield stays on')
    H.ev('(i) => { const e = __realms.world.get(i); e.bag = e.keepBag; delete e.keepBag; }', i)
    if R3D:
        H.ev('(i) => { const e = __realms.world.get(i), s = __realms.content.start; e.x = (s.x + 9 + (i % 2) * 2) * 256 + 128; e.y = (s.y + 5) * 256 + 255; e.gold = 1234567; }', i)
        for q in every: q.ev('() => __realms.setZoom(4.5)')
        shot(p, '1_one_hand', 2.5)
    # the real node in the talents window
    p.ev('() => { __realms.ui.act.close("bags"); __realms.ui.act.toggle("talents"); }')
    if PHONE and p.phone:
        p.ev("() => { __realms.redraw(); const r = __realms.ui.regions.find((o) => /^b2:tab:/.test(o.label || '')); if (r) __realms.ui.state.b2Tab = 'strength'; }")
    press(every, p, f'b2node:{GB}')
    p.ev('__realms.redraw()')
    if not H.ev(f'!!__realms.world.get({i}).build.ranks["{GB}"]'):
        time.sleep(0.6); p.ev('__realms.redraw()')
        ls = p.ev('__realms.ui.regions.map((r) => r.label).filter(Boolean)')
        shot(p, '2_node_card')
        lab = next((x for x in ls if x.startswith('b2:') and ('learn' in x.lower() or 'add' in x.lower() or 'take' in x.lower())), None)
        if not H.ev(f'!!__realms.world.get({i}).build.ranks["{GB}"]'):
            if not lab: raise Fail(f'no learn button; have {ls}')
            press(every, p, lab)
    wait(every, lambda: p.ev('!!(__realms.player().equip.main || {}).twoHand && !__realms.player().equip.off'), f'{p.name}: sword in both hands, shield off')
    check(owned(H, i) == was, f'{p.name}: nothing lost')
    wait(every, lambda: any('is in your bags' in t for t in p.log_text()), f'{p.name}: and told where the shield went')
    p.ev('() => { __realms.ui.act.close("talents"); __realms.ui.act.toggle("character"); __realms.ui.act.toggle("bags"); }')
    k = p.ev("__realms.hud().bag.items.findIndex((s) => s.item === 'plank_shield')")
    see(every, p, f'bag:{k}', 'the shield in the bags')
    shot(p, '3_sheet_and_bags', 3 if R3D else 0)
    if p.phone:
        press(every, p, f'bag:{k}'); shot(p, '4_shield_card')
        p.ev('(k) => { __realms.ui.state.itemPick = null; __realms.ui.act.useItem(k); }', k)
    else:
        right(p, f'bag:{k}')
    wait(every, lambda: any('so you cannot use a shield' in t for t in p.log_text()), f'{p.name}: a shield is refused and says why')
    p.ev('() => { __realms.ui.act.close("character"); __realms.ui.act.close("bags"); }')


def moves(every, p, other=None):
    """Idle, run and a cut, seen by the player and by the friend."""
    who = [q for q in (p, other) if q]
    for q in who: shot(q, f'5_idle_{p.name}', 1.0)
    if not p.phone:
        p.page.keyboard.down('KeyD'); time.sleep(0.5)
        for q in who: shot(q, f'6_run_{p.name}')
        p.page.keyboard.up('KeyD')


def respec(every, H, p, i):
    was = owned(H, i)
    H.ev(f'() => {{ __realms.world.get({i}).build.freeRespec = true; }}')
    p.ev('() => __realms.ui.act.b2({ t: "b2_respec" })')
    wait(every, lambda: p.ev('(__realms.player().equip.off || {}).item') == 'plank_shield' and not p.ev('!!__realms.player().equip.main.twoHand'), f'{p.name}: respec, sword and shield again')
    check(owned(H, i) == was, f'{p.name}: nothing lost')
    if R3D: shot(p, '7_respec', 2.5)


def bags(every, H, p, i):
    H.ev('''(i) => { const e = __realms.world.get(i); e.bags = ['starter_satchel', 'drovers_pack', 'travel_satchel', 'travel_satchel']; e.uidNext = 1000;
        e.bag = [{ item: 'loom_bag', qty: 1, uid: 990 }, ...Array.from({ length: 25 }, (_, k) => ({ item: 'potion', qty: 20, uid: 991 + k }))]; e.uidNext = 1100; }''', i)
    was = owned(H, i)
    cap = lambda: p.ev('__realms.hud().bag.size')
    wait(every, lambda: cap() == 42, f'{p.name}: four bags worn, 42 slots')
    p.ev('() => { __realms.ui.act.toggle("bags"); }')
    shot(p, '8_bags')
    # using a new bag with four worn asks which it replaces, the smallest first
    if p.phone:
        press(every, p, 'bag:0'); press(every, p, 'card:equip')
    else:
        right(p, 'bag:0')
    lab = 'card:replace travel satchel (8)'
    see(every, p, lab, f'{p.name}: the replace card'); shot(p, '9_replace')
    press(every, p, lab)
    wait(every, lambda: cap() == 46, f'{p.name}: one step, 46 slots'); check(owned(H, i) == was, f'{p.name}: nothing lost')
    # one comes off
    k = p.ev("__realms.hud().bag.bags.indexOf('drovers_pack')")
    press(every, p, f'wornbag:{k}'); shot(p, '10_worn_card'); press(every, p, 'card:take off')
    wait(every, lambda: cap() == 36, f'{p.name}: the pack is off, 36 slots'); check(owned(H, i) == was, f'{p.name}: nothing lost')
    # too full: refused with the number short
    H.ev('(i) => { const e = __realms.world.get(i); while (e.bag.length < 30) e.bag.push({ item: "potion", qty: 20, uid: e.uidNext++ }); }', i)
    k = p.ev("__realms.hud().bag.bags.indexOf('loom_bag')")
    press(every, p, f'wornbag:{k}'); press(every, p, 'card:take off')
    wait(every, lambda: any('Clear 7 more bag slots' in t for t in p.log_text()), f'{p.name}: refused, 7 slots short')
    shot(p, '11_refused')
    if not p.phone:                       # PC: a bag dropped on a worn one
        d = p.ev("__realms.hud().bag.items.findIndex((s) => s.item === 'drovers_pack')"); t = p.ev("__realms.hud().bag.bags.indexOf('travel_satchel')")
        a, b = p.region_xy(f'bag:{d}'), p.region_xy(f'wornbag:{t}')
        p.page.mouse.move(*a); p.page.mouse.down(); p.page.mouse.move(a[0] + 9, a[1] + 9); p.page.mouse.move(*b); p.page.mouse.up()
        wait(every, lambda: 'drovers_pack' in p.ev('__realms.hud().bag.bags'), f'{p.name}: dropped on a worn bag, swapped')
    p.ev('() => __realms.ui.act.close("bags")')


def run(br):
    H = P(br, 'Hosta', phone=PHONE and not COOP)
    every = [H]
    if COOP:
        G = P(br, 'Gusta', phone=PHONE); every.append(G)
        H.press_button('Host a game')
        code = wait(every, lambda: H.ev('(document.getElementById("net-room-code") || {}).textContent || null'), 'room code shows')
        H.page.click('#net-host-close'); join_by_code(every, G, code)
        wait(every, lambda: len(G.players()) == 2 and len(H.players()) == 2, 'both see two heroes')
    else:
        lab = next((x for x in H.ev('__realms.ui.regions.map((r) => r.label).filter(Boolean)') if x.lower() in ('play', 'enter world', 'enter the world', 'continue')), None)
        if lab: H.press_button(lab)
        else: H.page.keyboard.press('Enter')
        wait(every, lambda: H.ev('__realms.ui.mode') == 'game', 'in the world')
    ids = {p.name: p.me()['id'] for p in every}
    time.sleep(1)
    for p in every: p.ev('() => { if (__realms.ui.act.skipTips) __realms.ui.act.skipTips(); }')
    for p in every: greatblade(every, H, p, ids[p.name])
    if R3D:
        for p in every: moves(every, p, next((q for q in every if q is not p), None))
    for p in every:
        respec(every, H, p, ids[p.name]); bags(every, H, p, ids[p.name])


if __name__ == '__main__':
    with sync_playwright() as pw:
        br = pw.chromium.launch(args=['--use-angle=d3d11', '--enable-gpu'] if R3D else [])
        try:
            run(br)
            bad = [e for e in errors if 'favicon' not in e]
            check(not bad, f'no console errors ({bad[:5]})'); log('GREATBAG_BROWSER ok')
        except Fail as e:
            log('errors', errors[:6]); log(f'GREATBAG_BROWSER fail: {e}')
        finally:
            br.close()
