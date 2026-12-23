"""Gear fit stills (gearfit, 2026-12-17): front, side and back of one hero in one pose, plus a close look at each hand,
or a 5-frame strip of a clip. One sheet per call, from tools/gearfit/gearfit.html in headless Chromium.

    python tools/gearfit/shots.py --port 9202 --spec '{"cls":"warden","look":0}' --clip Sword_Idle --t 0.4 --out x.png
    python tools/gearfit/shots.py ... --strip 5          five frames of the clip, front and side
Prints SHOTS_DONE: <path> or SHOTS_DONE: error.
"""
import argparse, io, json, math, os, threading
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw

GPU = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']


def snap(page):
    return Image.open(io.BytesIO(page.screenshot(type='png')))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=9202)
    ap.add_argument('--spec', required=True)
    ap.add_argument('--clip', default='Idle_Loop')
    ap.add_argument('--t', type=float, default=0.4)
    ap.add_argument('--strip', type=int, default=0)
    ap.add_argument('--hands', default='hand_r,hand_l')
    ap.add_argument('--label', default='')
    ap.add_argument('--out', required=True)
    ap.add_argument('--size', type=int, default=300)
    ap.add_argument('--timeout', type=int, default=240)
    ap.add_argument('--base', default='', help='fit3: a copy of an older tree under the served root, e.g. qa/out/fit3_base/ (the before)')
    a = ap.parse_args()
    threading.Timer(a.timeout, lambda: (print('SHOTS_DONE: error (timeout)', flush=True), os._exit(2))).start()
    W, H = a.size, int(a.size * 1.5)
    tiles = []
    with sync_playwright() as pw:
        br = pw.chromium.launch(args=GPU)
        try:
            page = br.new_page(viewport={'width': W, 'height': H})
            page.goto(f'http://localhost:{a.port}/{a.base}tools/gearfit/gearfit.html', timeout=120000)
            page.wait_for_function('window.__ready === true', timeout=60000)
            page.evaluate('(s) => window.__build(s)', json.loads(a.spec))
            times = [(k + 0.5) / a.strip for k in range(a.strip)] if a.strip else [a.t]
            for t in times:
                for name, yaw in ([('front', 0.0), ('side', math.pi / 2)] if a.strip else [('front', 0.0), ('side', math.pi / 2), ('back', math.pi)]):
                    page.evaluate('([c, t]) => window.__pose(c, t)', [a.clip, t])
                    page.evaluate('(y) => window.__view({ yaw: y, camy: 0.95, dist: 4.6 })', yaw)
                    tiles.append((f'{name} t={t:.2f}', snap(page)))
            if not a.strip:
                for hb in [h for h in a.hands.split(',') if h]:
                    for name, yaw in [('front', 0.0), ('side', math.pi / 2), ('back', math.pi)]:
                        page.evaluate('([c, t]) => window.__pose(c, t)', [a.clip, a.t])
                        page.evaluate('(y) => window.__view({ yaw: y })', yaw)
                        p = page.evaluate('(n) => window.__bone(n)', hb)
                        if not p:
                            continue
                        page.evaluate('(o) => window.__look(o)', {'at': p, 'from': [p[0], p[1] + 0.1, p[2] + 0.9], 'fov': 30})
                        tiles.append((f'{hb} {name}', snap(page)))
        finally:
            br.close()
    cols = 6 if a.strip else len(tiles)
    rows = math.ceil(len(tiles) / cols)
    sheet = Image.new('RGB', (cols * W, rows * H + 24), '#1c1924')
    d = ImageDraw.Draw(sheet)
    d.text((6, 4), a.label or f'{a.spec} {a.clip}', fill='#e8e2d4')
    for i, (lab, im) in enumerate(tiles):
        x, y = (i % cols) * W, (i // cols) * H + 24
        sheet.paste(im.convert('RGB'), (x, y))
        d.text((x + 6, y + 4), lab, fill='#e8e2d4')
    os.makedirs(os.path.dirname(a.out) or '.', exist_ok=True)
    sheet.save(a.out)
    print(f'SHOTS_DONE: {a.out}', flush=True)
    os._exit(0)


if __name__ == '__main__':
    main()
