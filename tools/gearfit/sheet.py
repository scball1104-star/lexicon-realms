"""Body-fit contact sheets (bodyfit, 2026-12-21): one sheet per hero, a column per moment (idle, run, attacks, cast,
hit), a row per camera: front three-quarter, the character sheet's own front, and the game's camera behind and above.

    python tools/gearfit/sheet.py --port 9228 --out <folder> --tag before [--cls warden,mender] [--tier starter,band3] [--look 0,1]
Prints SHEET_DONE: sheets= errors=.
"""
import argparse, io, os, threading
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw

GPU = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']
CLIPS = {
    'warden': [('Sword_Idle', .3), ('LR_Sword_Ready', .3), ('Jog_Fwd_Loop', .2), ('Jog_Fwd_Loop', .7), ('LR_Sword_Slash', .3), ('LR_Sword_Slash', .5), ('LR_Shield_Bash', .4), ('LR_Shield_Overhead', .4), ('LR_Hit_Front', .2)],
    'mender': [('Idle_Torch_Loop', .3), ('Jog_Fwd_Loop', .2), ('Jog_Fwd_Loop', .7), ('LR_Staff_Charge', .5), ('LR_Staff_Channel', .5), ('LR_Staff_Big', .3), ('LR_Staff_Quick', .4), ('LR_Hit_Front', .2)],
    'scribe': [('Idle_Loop', .3), ('Spell_Simple_Idle_Loop', .3), ('Jog_Fwd_Loop', .2), ('Jog_Fwd_Loop', .7), ('LR_Book_Charge', .5), ('LR_Book_Channel', .5), ('LR_Book_Big', .3), ('LR_Book_Quick', .4), ('LR_Hit_Front', .2)],
    'wayfinder': [('Idle_Loop', .3), ('LR_Bow_Ready', .3), ('Jog_Fwd_Loop', .2), ('Jog_Fwd_Loop', .7), ('LR_Bow_Draw', .5), ('LR_Bow_Draw', .95), ('LR_Bow_Release', .3), ('LR_Bow_Shot', .5), ('LR_Hit_Front', .2)],
    'inkblade': [('Idle_Loop', .3), ('LR_Dual_Idle', .3), ('Jog_Fwd_Loop', .2), ('Jog_Fwd_Loop', .7), ('LR_Dagger_Combo1', .4), ('LR_Dagger_Combo2', .4), ('LR_Dagger_Combo3', .4), ('LR_Dagger_Stab', .4), ('LR_Hit_Front', .2)],
}
VIEWS = [('front 3/4', dict(yaw=-0.6, camy=0.95, dist=4.4)), ('side', dict(yaw=1.35, camy=0.95, dist=4.4)), ('game camera', dict(yaw=2.7, camy=0.95, dist=4.2, camh=2.5))]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=9228)
    ap.add_argument('--out', required=True)
    ap.add_argument('--tag', default='after')
    ap.add_argument('--cls', default=','.join(CLIPS))
    ap.add_argument('--tier', default='starter,band3')
    ap.add_argument('--look', default='0,1')
    ap.add_argument('--clips', default='', help='override: name:t,name:t')
    ap.add_argument('--build', type=int, default=1)
    ap.add_argument('--sheetclip', default='LR_Sword_Ready')
    ap.add_argument('--base', default='', help='a copy of an older tree under the served root, e.g. _head/')
    ap.add_argument('--timeout', type=int, default=500)
    a = ap.parse_args()
    threading.Timer(a.timeout, lambda: (print('SHEET_DONE: error (timeout)', flush=True), os._exit(2))).start()
    W, H, n, errs = 250, 340, 0, []
    os.makedirs(a.out, exist_ok=True)
    with sync_playwright() as pw:
        br = pw.chromium.launch(args=GPU)
        try:
            page = br.new_page(viewport={'width': W, 'height': H})
            page.on('pageerror', lambda e: errs.append(str(e)))
            page.goto(f'http://localhost:{a.port}/{a.base}tools/gearfit/gearfit.html', timeout=60000)
            page.wait_for_function('window.__ready === true', timeout=60000)
            for cls in a.cls.split(','):
                clips = [(c.split(':')[0], float(c.split(':')[1])) for c in a.clips.split(',')] if a.clips else CLIPS[cls]
                for tier in a.tier.split(','):
                    for look in a.look.split(','):
                        info = page.evaluate('(s) => window.__build(s)', dict(cls=cls, tier=tier, look=int(look), build=a.build))
                        sh = Image.new('RGB', (W * len(clips) + 170, H * len(VIEWS) + 20), '#1c1924')
                        d = ImageDraw.Draw(sh)
                        d.text((6, 4), f"{a.tag}  {cls}  {tier}  {info['base']}  build {a.build}", fill='#e8e2d4')
                        for i, (c, t) in enumerate(clips):
                            for j, (vn, v) in enumerate(VIEWS):
                                page.evaluate('([c, t]) => window.__pose(c, t)', [c, t])
                                page.evaluate('(v) => window.__view(v)', v)
                                im = Image.open(io.BytesIO(page.screenshot(type='png'))).convert('RGB')
                                sh.paste(im, (i * W, j * H + 20))
                                d.text((i * W + 5, j * H + 24), f'{c} {t} {vn}', fill='#ffd080')
                        # the character sheet's own camera (turntable.js) and arch (about half as wide as tall)
                        idle = {'warden': a.sheetclip, 'mender': 'Idle_Torch_Loop'}.get(cls, 'Idle_Loop')
                        page.evaluate('([c, t, w]) => { window.__cur().ch.bladeOut = w ? 0.5 : 0; window.__pose(c, t); }', [idle, .3, cls == 'warden' and not a.base])
                        page.evaluate('(v) => window.__view(v)', dict(yaw=.45, camy=.8, dist=5.8, camh=1.5, fov=24))
                        im = Image.open(io.BytesIO(page.screenshot(type='png'))).convert('RGB').crop((40, 0, 210, H))
                        sh.paste(im, (len(clips) * W, 20)); d.text((len(clips) * W + 5, 24), 'character sheet', fill='#ffd080')
                        sh.save(os.path.join(a.out, f"{cls}_{tier}_{info['base']}_b{a.build}_{a.tag}.png" if a.build != 1 else f"{cls}_{tier}_{info['base']}_{a.tag}.png"))
                        n += 1
        finally:
            br.close()
    print(f'SHEET_DONE: sheets={n} errors={len(errs)} {errs[:2]}', flush=True)
    os._exit(0)


if __name__ == '__main__':
    main()
