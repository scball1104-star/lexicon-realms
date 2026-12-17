"""Hover help on the Character sheet in a real browser (BACKLOG 178, src/ui/stat_tips.js): hover on a PC, tap on a phone, both skins.

    timeout 600 python qa/ui/stat_tips_shots.py --port 9199 [--out <dir>]
Ends with STAT_TIPS_SHOTS: pass=<n> fail=<n>.
"""
import argparse, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mapmove_shots import Page, check, res, ROOT
from playwright.sync_api import sync_playwright

KEYS = ['sta', 'str', 'agi', 'int', 'spi', 'armor', 'health', 'res', 'ap', 'sp', 'crit']


def run(br, port, out, w, h, touch, tag, cls, skin):
    P = Page(br, w, h, touch, None, port, f'&skin={skin}')
    if cls != 'wayfinder':
        P.p.goto(P.p.url.replace('cls=wayfinder', f'cls={cls}')); P.p.wait_for_function('window.__realms && window.__realms.ready', timeout=60000); P.p.wait_for_timeout(900)
    P.ev("() => __realms.ui.act.toggle('character')"); P.p.wait_for_timeout(400)
    ok = [k for k in KEYS if P.rect(f'stat:{k}')]
    check(ok == KEYS, f'{tag}: all eleven rows ({len(ok)})')
    off = P.ev("() => __realms.ui.regions.filter((r) => r.kind === 'stat' && !(r.tip && r.tip.body)).length"); check(off == 0, f'{tag}: each has its words')
    if touch:
        P.tap('stat:agi'); check(P.ev('() => (__realms.ui.state.itemPick || {}).key') == 'agi', f'{tag}: a tap picks the row under the finger'); P.shot(out, f'{tag}_1_tap')
        for _ in range(8): P.tap('card:next')
        check(P.ev('() => (__realms.ui.state.itemPick || {}).key') == 'crit', f'{tag}: Next walks to Crit'); P.shot(out, f'{tag}_2_last'); P.tap('card:close')
        check(P.ev('() => __realms.ui.state.itemPick') is None, f'{tag}: Close')
        r = P.ev("() => { const c = document.getElementById('game').getBoundingClientRect(); return [c.width, c.height]; }"); check(r[0] <= w + 1, f'{tag}: fits')
    else:
        for k in ('int', 'crit'):
            P.p.mouse.move(*P.mid(f'stat:{k}')); P.p.wait_for_timeout(150); P.shot(out, f'{tag}_{k}')
        P.ev("() => __realms.ui.act.toggle('character')"); P.p.wait_for_timeout(100)
        s = P.ev("() => { const R = __realms, r = R.ui.regions.find((o) => o.kind === 'slot' && o.ability), l = R.renderer.layout; return [l.ox + (r.rect.x + 10) * l.base, l.oy + (r.rect.y + 10) * l.base]; }")
        P.p.mouse.move(*s); P.p.wait_for_timeout(150); P.shot(out, f'{tag}_bar')
    P.close(tag)


ap = argparse.ArgumentParser(); ap.add_argument('--port', default='9199'); ap.add_argument('--out', default=os.path.join(ROOT, 'qa', 'out', 'stat_tips'))
a = ap.parse_args(); os.makedirs(a.out, exist_ok=True)
with sync_playwright() as pw:
    b = pw.chromium.launch()
    try:
        for c in ((1280, 800, False, 'stat_desk', 'mender', 'lantern'), (1280, 800, False, 'stat_classic', 'warden', 'classic'), (390, 844, True, 'stat_tall', 'mender', 'lantern'), (844, 390, True, 'stat_wide', 'warden', 'lantern')):
            try: run(b, a.port, a.out, *c)
            except Exception as e:  # noqa: BLE001
                check(False, f'{c[3]} stopped: {str(e)[:300]}')
    finally:
        b.close()
print(f"STAT_TIPS_SHOTS: pass={res['pass']} fail={res['fail']}", flush=True)
sys.exit(1 if res['fail'] else 0)
