"""Grand tome HUD states (hudgrand): qa/ui/hudgrand_states.html at the four sizes, every rare state at once (a boss
target, buffs, a fallen friend, cast glow, cooldowns, charges, rested XP, new loot, the tooltip, the phone tray).

    python qa/ui/hudgrand_states.py --port 9041 [--out qa/out/hudgrand]

Prints one JSON line per shot (frames drawn, the painter's average and worst ms, page errors), then
HUDGRAND_STATES: pass=<n> fail=<n>. Every wait is bounded.
"""
import argparse, json, os, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
CASES = [('pc1920', 1920, 1080, False, 'tip=1'), ('pc1280', 1280, 800, False, ''), ('ph390', 390, 844, True, 'phone=1&tray=1'),
         ('ph844', 844, 390, True, 'phone=1&tip=1'), ('pc1920dead', 1920, 1080, False, 'dead=1')]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=9041)
    ap.add_argument('--out', default=os.path.join(ROOT, 'qa', 'out', 'hudgrand'))
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    from playwright.sync_api import sync_playwright
    ok = bad = 0
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for name, w, h, mobile, qs in CASES:
            ctx = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=3 if mobile else 1, is_mobile=mobile, has_touch=mobile)
            page = ctx.new_page()
            errs = []
            page.on('pageerror', lambda e: errs.append(str(e)))
            page.goto(f'http://127.0.0.1:{a.port}/qa/ui/hudgrand_states.html?{qs}', timeout=30000)
            try:
                page.wait_for_function('window.__states && window.__states.frames > 40', timeout=30000)
            except Exception as e:  # noqa: BLE001
                errs.append(str(e)[:200])
            page.wait_for_timeout(300)
            s = page.evaluate('window.__states || null')
            p = os.path.join(a.out, f'states_{name}.png')
            page.screenshot(path=p)
            good = not errs and s and s['frames'] > 40
            ok += 1 if good else 0
            bad += 0 if good else 1
            print(json.dumps({'case': name, 'ok': bool(good), 'states': s, 'errors': errs[:3], 'png': p}), flush=True)
            ctx.close()
        browser.close()
    print(f'HUDGRAND_STATES: pass={ok} fail={bad}', flush=True)
    sys.exit(0 if not bad else 1)


if __name__ == '__main__':
    main()
