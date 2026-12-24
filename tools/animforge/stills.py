"""AnimForge contact sheets: before (today's move) vs after (our clip), 3 to 6 frames per clip, plus a game-camera frame.

    python tools/animforge/stills.py [--port 8851] [--out D:/LQOnline/forge/anim] [--frames 5]
                                     [--sheet early:LR_Bow_Draw,LR_Bow_Release,...] [--sheet ...] [--all] [--src file]
    python tools/animforge/stills.py --shot LR_Bow_Draw --t 0.5 --cam close [--cls wayfinder] [--walk] [--onion]

Serves the repo on --port (tools/dev/serve.py; reuses a server already answering there after checking a file only
this tree has), opens tools/animforge/preview.html headless with the GPU on, and has the page draw each sheet
(window.__af.sheet). --all writes one sheet per clip group. Every wait is bounded; prints STILLS_DONE: ok=<n> fail=<n>.
"""
import argparse, base64, os, subprocess, sys, time, urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
GPU = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--enable-gpu-rasterization']
GROUPS = {
    'bow': ['LR_Bow_Ready', 'LR_Bow_Draw', 'LR_Bow_Hold', 'LR_Bow_Release', 'LR_Bow_Shot'],
    'shield': ['LR_Sword_Ready', 'LR_Shield_Raise', 'LR_Shield_Hold', 'LR_Shield_Impact', 'LR_Shield_Bash', 'LR_Sword_Slash'],
    'dagger': ['LR_Dual_Idle', 'LR_Dagger_Stab', 'LR_Dagger_Combo1', 'LR_Dagger_Combo2', 'LR_Dagger_Combo3'],
    'twohand': ['LR_TwoHand_Overhead', 'LR_TwoHand_Sweep', 'LR_Shield_Overhead', 'LR_Shield_Sweep'],
    'staff': ['LR_Staff_Charge', 'LR_Staff_Channel', 'LR_Staff_Quick', 'LR_Staff_Big'],
    'book': ['LR_Book_Charge', 'LR_Book_Channel', 'LR_Book_Quick', 'LR_Book_Big'],
    'hits': ['LR_Hit_Front', 'LR_Hit_Back', 'LR_Hit_Left', 'LR_Hit_Right'],
    'jump': ['LR_Jump'],
    'emotes': ['LR_Wave', 'LR_Cheer', 'LR_Emote_Bow', 'LR_Laugh', 'LR_Dance'],
    'sit': ['LR_Sit_Down', 'LR_Sit_Ground', 'LR_Mount_Sit'],
    'run': ['LR_Run_Loop', 'LR_Jog_Loop', 'LR_Sneak_Loop'],
}


def up(port):
    try:
        return urllib.request.urlopen(f'http://127.0.0.1:{port}/tools/animforge/stills.py', timeout=2).status == 200
    except Exception:
        return False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=8851)
    ap.add_argument('--out', default='D:/LQOnline/forge/anim')
    ap.add_argument('--frames', type=int, default=5)
    ap.add_argument('--sheet', action='append', default=[])
    ap.add_argument('--all', action='store_true')
    ap.add_argument('--src', default='')
    ap.add_argument('--shot', default='')
    ap.add_argument('--t', type=float, default=0.3)
    ap.add_argument('--cam', default='close')
    ap.add_argument('--cls', default='')
    ap.add_argument('--walk', action='store_true')
    ap.add_argument('--onion', action='store_true')
    ap.add_argument('--timeout', type=int, default=600)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    srv = None
    if not up(a.port):
        srv = subprocess.Popen([sys.executable, os.path.join(ROOT, 'tools', 'dev', 'serve.py'), '--port', str(a.port)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(50):
            if up(a.port):
                break
            time.sleep(0.1)
    from playwright.sync_api import sync_playwright
    ok = fail = 0
    errors = []
    t0 = time.time()
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(headless=True, args=GPU)
            pg = b.new_page(viewport={'width': 1600, 'height': 900})
            pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
            pg.on('pageerror', lambda e: errors.append(str(e)))
            qs = f'?clip={a.shot or "LR_Bow_Draw"}&t={a.t}&cam={a.cam}' + (f'&cls={a.cls}' if a.cls else '') + ('&walk=1' if a.walk else '') + ('&onion=1' if a.onion else '') + (f'&src={a.src}' if a.src else '')
            pg.goto(f'http://127.0.0.1:{a.port}/tools/animforge/preview.html{qs}', timeout=60000)
            pg.wait_for_function('window.__af && (window.__af.ready || window.__af.error)', timeout=120000)
            if not pg.evaluate('window.__af.ready'):
                print('preview failed:', pg.evaluate('window.__af.error'))
                fail += 1
            elif a.shot:
                pg.wait_for_timeout(600)
                path = os.path.join(a.out, f'shot_{a.shot}_{a.cam}_{a.t:.2f}.png')
                pg.locator('#gl').screenshot(path=path)
                print('wrote', path); ok += 1
            else:
                sheets = []
                for s in a.sheet:
                    name, clips = s.split(':', 1)
                    sheets.append((name, clips.split(',')))
                if a.all:
                    sheets += [(g, c) for g, c in GROUPS.items()]
                names = set(pg.evaluate('window.__af.names'))
                for name, clips in sheets:
                    if time.time() - t0 > a.timeout:
                        print('timeout'); fail += 1; break
                    have = [c for c in clips if c in names]
                    if not have:
                        print('skip', name, '(no clips)'); continue
                    url = pg.evaluate('(o) => window.__af.sheet(o)', {'clips': have, 'n': a.frames, 'title': f'AnimForge {name}: our clip (gold) vs today (grey), close view plus the game camera'})
                    path = os.path.join(a.out, f'{name}_sheet.png')
                    with open(path, 'wb') as f:
                        f.write(base64.b64decode(url.split(',', 1)[1]))
                    print('wrote', path); ok += 1
            b.close()
    finally:
        if srv:
            srv.kill()
    for e in errors[:10]:
        print('console error:', e)
    print(f'STILLS_DONE: ok={ok} fail={fail} errors={len(errors)}')


if __name__ == '__main__':
    main()
