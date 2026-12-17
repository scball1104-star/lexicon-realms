"""Hide chat in a real browser (BACKLOG 177, src/ui/chat_ui.js): the button and V, hidden and shown, solo and co-op, kept over a reload.

    timeout 600 python qa/ui/chathide_shots.py --port 9199 [--out <dir>]
The co-op chat is switched on by hand (no second player): lines go in through ui.say as src/net/talk_coop.js does.
Ends with CHATHIDE_SHOTS: pass=<n> fail=<n>.
"""
import argparse, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mapmove_shots import Page, check, res, ROOT
from playwright.sync_api import sync_playwright

TALK = "(b) => __realms.ui.say('party', 'Bee: ' + b, { talk: { kind: 'party', from: 'Bee', body: b, at: '4:10 PM' } })"


def run(br, port, out, w, h, touch, tag):
    P = Page(br, w, h, touch, None, port)
    P.ev("() => { const u = __realms.ui; u.say('system', 'Welcome to Willowmere, Ash.'); u.say('loot', 'You receive a Tin Cup.'); u.say('combat', 'Ink Slime dies.'); }")
    P.p.wait_for_timeout(200); P.shot(out, f'{tag}_1_shown')
    n = lambda: P.ev('() => ({ opt: __realms.ui.options.chat, shown: __realms.ui.chat.shown, unread: __realms.ui.chat.unread })')
    check(n()['shown'], f'{tag}: shown by default')
    P.tap('chat_toggle'); check(n()['opt'] is False, f'{tag}: the button hides it')
    P.ev("() => { const u = __realms.ui; u.say('system', 'You learn Aimed Shot. It is on your bar.'); u.say('loot', 'You receive a Hat.'); }")
    P.p.wait_for_timeout(200); P.shot(out, f'{tag}_2_hidden_notice'); P.p.wait_for_timeout(6500); P.shot(out, f'{tag}_3_hidden')
    P.ev("() => __realms.ui.chat.setActive(true, { host: true })")
    for b in ('are you coming?', 'bring potions', 'by the gate'): P.ev(TALK, b)
    P.p.wait_for_timeout(200); P.shot(out, f'{tag}_4_unread'); check(n()['unread'] == 3, f'{tag}: 3 unread')
    if touch: P.tap('chat_toggle')
    else: P.p.keyboard.press('v'); P.p.wait_for_timeout(150)
    check(n()['shown'] and n()['unread'] == 0, f'{tag}: back with {"the button" if touch else "V"}'); P.shot(out, f'{tag}_5_coop_shown')
    P.tap('chat_toggle'); P.p.reload(); P.p.wait_for_function('window.__realms && window.__realms.ready', timeout=60000); P.p.wait_for_timeout(800)
    check(n()['shown'] is False and P.rect('chat_toggle') is not None, f'{tag}: still hidden after a reload, with its button'); P.close(tag)


ap = argparse.ArgumentParser(); ap.add_argument('--port', default='9199'); ap.add_argument('--out', default=os.path.join(ROOT, 'qa', 'out', 'chathide'))
a = ap.parse_args(); os.makedirs(a.out, exist_ok=True)
with sync_playwright() as pw:
    b = pw.chromium.launch()
    try:
        for c in ((1280, 800, False, 'chat_desk'), (390, 844, True, 'chat_tall'), (844, 390, True, 'chat_wide')):
            try: run(b, a.port, a.out, *c)
            except Exception as e:  # noqa: BLE001
                check(False, f'{c[3]} stopped: {str(e)[:300]}')
    finally:
        b.close()
print(f"CHATHIDE_SHOTS: pass={res['pass']} fail={res['fail']}", flush=True)
sys.exit(1 if res['fail'] else 0)
