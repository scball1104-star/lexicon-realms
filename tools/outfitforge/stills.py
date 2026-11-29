"""Outfit Forge stills: contact sheets of every class family across its tiers, before (the pack outfits) and after
(our own), from tools/outfitforge/preview.html in headless Chromium with the GPU on.

    python tools/outfitforge/stills.py                         every class, sheets in D:/LQOnline/forge/outfit
    python tools/outfitforge/stills.py --cls warden --early    one class, also written as early_sheet.png
    python tools/outfitforge/stills.py --port 8852 --gpu rtx   use the lane's server; rtx adds --force_high_performance_gpu

Each sheet: one column per tier (bare .. skill), rows = before front, after front, after back. Bounded: every wait
has a ceiling and the whole run is killed after --timeout s. Prints STILLS_DONE: sheets=<n> errors=<n>.
"""
import argparse, json, os, sys, threading, time
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw, ImageFont

TIERS = ['bare', 'starter', 'band1', 'band2', 'band3', 'band4', 'dungeon', 'set', 'raid', 'skill']
CLASSES = ['warden', 'mender', 'scribe', 'wayfinder', 'inkblade']
GPU = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=8852)
    ap.add_argument('--cls', nargs='*', default=CLASSES)
    ap.add_argument('--tiers', nargs='*', default=TIERS)
    ap.add_argument('--out', default='D:/LQOnline/forge/outfit')
    ap.add_argument('--early', action='store_true')
    ap.add_argument('--gpu', default='intel')
    ap.add_argument('--look', type=int, default=0)
    ap.add_argument('--size', type=int, default=300)
    ap.add_argument('--timeout', type=int, default=900)
    ap.add_argument('--extra', default='')
    a = ap.parse_args()
    threading.Timer(a.timeout, lambda: (print('STILLS_DONE: sheets=0 errors=1 (timeout)', flush=True), os._exit(2))).start()
    os.makedirs(a.out, exist_ok=True)
    flags = GPU + (['--force_high_performance_gpu'] if a.gpu == 'rtx' else [])
    errors, sheets = 0, 0
    W, H = a.size, int(a.size * 1.6)
    try:
        font = ImageFont.truetype('arial.ttf', 15)
    except Exception:
        font = ImageFont.load_default()
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True, args=flags)
        page = b.new_page(viewport={'width': W, 'height': H})
        msgs = []
        page.on('console', lambda m: msgs.append(m.text) if m.type == 'error' else None)
        page.on('pageerror', lambda e: msgs.append(str(e)))

        def shot(cls, tier, legacy, yaw, look=a.look):
            url = f'http://127.0.0.1:{a.port}/tools/outfitforge/preview.html?shot=1&cls={cls}&tier={tier}&look={look}&legacy={1 if legacy else 0}&yaw={yaw}&camy=0.95&dist=4.6&fov=28{a.extra}'
            page.goto(url, wait_until='load', timeout=60000)
            page.wait_for_function('window.__outfit && window.__outfit.shot', timeout=90000)
            info = page.evaluate('window.__outfit')
            path = os.path.join(a.out, '_tmp.png')
            page.screenshot(path=path)
            return Image.open(path).convert('RGB'), info

        for cls in a.cls:
            cols = a.tiers
            rows = [('before (pack)', True, 0.35), ('after', False, 0.35), ('after, back', False, 3.5)]
            sheet = Image.new('RGB', (W * len(cols), H * len(rows) + 30), '#17141f')
            d = ImageDraw.Draw(sheet)
            stats = {}
            for ci, tier in enumerate(cols):
                d.text((ci * W + 8, 6), tier, fill='#e8e2d4', font=font)
                for ri, (label, legacy, yaw) in enumerate(rows):
                    try:
                        try:
                            im, info = shot(cls, tier, legacy, yaw)
                        except Exception as e1:   # the shared PC flakes (ERR_NO_BUFFER_SPACE): one retry
                            print(f'  retry {cls} {tier} {label}: {str(e1)[:80]}', flush=True)
                            im, info = shot(cls, tier, legacy, yaw)
                        sheet.paste(im, (ci * W, 30 + ri * H))
                        if not legacy and ri == 1:
                            stats[tier] = {k: info.get(k) for k in ('calls', 'tris', 'verts', 'ms')}
                    except Exception as e:
                        errors += 1
                        print(f'  shot failed {cls} {tier} {label}: {e}', flush=True)
                    if ci == 0:
                        d.text((6, 30 + ri * H + 6), label, fill='#c9a24c', font=font)
            out = os.path.join(a.out, f'{cls}_before_after.png')
            sheet.save(out)
            sheets += 1
            print(f'  {out} {json.dumps(stats)}', flush=True)
            if a.early and cls == a.cls[0]:
                sheet.save(os.path.join(a.out, 'early_sheet.png'))
        if msgs:
            print('  console errors:', len(msgs), msgs[:5], flush=True)
            errors += len(msgs)
        b.close()
    print(f'STILLS_DONE: sheets={sheets} errors={errors}', flush=True)
    os._exit(0)


if __name__ == '__main__':
    main()
