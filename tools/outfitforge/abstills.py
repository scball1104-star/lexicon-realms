"""Outfit A/B stills (outfit4, 2026-11-29): tools/outfitforge/preview.html on a base tree and this tree, side by side, with
the share of pixels that differ. Any clip the hero library has can be posed (LR_Sit_Down, Death01, ...): the pose list
of the page is extended in the page before the build, so an untouched base copy works too.

    python tools/outfitforge/abstills.py --base 8894 --tree 8891 --out D:/LQOnline/outfit4 [--set all|quick|outfit5|outfit6|outfit7] [--tag after] [--base-q '&stow=0'] [--base-path /qa/out/o7base]

Writes <out>/<case>.png (base | tree | pixels that differ by more than 24), <out>/raw/<case>_<base|tree>.png and
<out>/abstills_<tag>.json. Bounded: every wait has a ceiling and the run is killed after --timeout s.
Prints ABSTILLS_DONE: cases=<n> errors=<n> identical=<n> (machine-read sentinel).
"""
import argparse, json, os, threading, time
from playwright.sync_api import sync_playwright
from PIL import Image, ImageChops, ImageDraw, ImageFont

GPU = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']
W, H = 360, 576
FAR = '&camy=0.95&dist=4.6&fov=28'
NEAR = '&camy=0.75&dist=3.0&fov=28'
# name, cls, tier, clip, t, yaw, look, cam
CASES = [
    # the cases meant to change (sinking in the hard poses)
    ('mender_raid_sit_l0_t04', 'mender', 'raid', 'Sitting_Idle_Loop', 0.4, 0.35, 0, NEAR),
    ('mender_raid_sit_l0_t12', 'mender', 'raid', 'Sitting_Idle_Loop', 1.2, 0.35, 0, NEAR),
    ('mender_raid_sit_l1_t04', 'mender', 'raid', 'Sitting_Idle_Loop', 0.4, 0.35, 1, NEAR),
    ('mender_raid_sit_l1_t12', 'mender', 'raid', 'Sitting_Idle_Loop', 1.2, 0.35, 1, NEAR),
    ('mender_raid_sit_side_l1', 'mender', 'raid', 'Sitting_Idle_Loop', 0.4, 1.4, 1, NEAR),
    ('mender_raid_sitdown_l1', 'mender', 'raid', 'LR_Sit_Down', 1.4, 0.35, 1, NEAR),
    ('mender_raid_sitground_l1', 'mender', 'raid', 'LR_Sit_Ground', 1.0, 0.6, 1, NEAR),
    ('mender_raid_crouch_l0', 'mender', 'raid', 'Crouch_Idle_Loop', 0.4, 0.35, 0, NEAR),
    ('mender_raid_crouch_l1', 'mender', 'raid', 'Crouch_Idle_Loop', 0.4, 0.35, 1, NEAR),
    ('mender_band3_sit_l1', 'mender', 'band3', 'Sitting_Idle_Loop', 0.4, 0.35, 1, NEAR),
    ('warden_raid_crouch', 'warden', 'raid', 'Crouch_Idle_Loop', 0.4, 0.35, 0, NEAR),
    ('warden_raid_sit', 'warden', 'raid', 'Sitting_Idle_Loop', 0.4, 0.35, 0, NEAR),
    ('warden_band3_sitground', 'warden', 'band3', 'LR_Sit_Ground', 1.0, 0.6, 0, NEAR),
    ('warden_raid_death', 'warden', 'raid', 'Death01', 1.2, 1.2, 0, FAR),
    ('warden_raid_overhead', 'warden', 'raid', 'LR_TwoHand_Overhead', 0.5, 0.8, 0, FAR),
    ('wayfinder_band3_crouch', 'wayfinder', 'band3', 'Crouch_Idle_Loop', 0.4, 0.35, 1, NEAR),
    ('wayfinder_band3_sit', 'wayfinder', 'band3', 'Sitting_Idle_Loop', 0.4, 0.35, 1, NEAR),
    ('scribe_raid_crouch', 'scribe', 'raid', 'Crouch_Idle_Loop', 0.4, 0.35, 0, NEAR),
    ('scribe_raid_sitdown', 'scribe', 'raid', 'LR_Sit_Down', 1.4, 0.35, 0, NEAR),
    ('scribe_raid_bookbig', 'scribe', 'raid', 'LR_Book_Big', 0.6, 0.8, 0, FAR),
    ('inkblade_band3_crouch', 'inkblade', 'band3', 'Crouch_Idle_Loop', 0.4, 0.35, 1, NEAR),
    ('inkblade_band3_sit', 'inkblade', 'band3', 'Sitting_Idle_Loop', 0.4, 0.35, 1, NEAR),
    # the cases NOT meant to change (rest and move poses)
    ('mender_raid_idle_l0', 'mender', 'raid', 'Idle_Loop', 0.4, 0.35, 0, FAR),
    ('mender_raid_idle_l1', 'mender', 'raid', 'Idle_Loop', 0.4, 0.35, 1, FAR),
    ('mender_raid_walk_l1', 'mender', 'raid', 'Walk_Loop', 0.4, 0.35, 1, FAR),
    ('warden_raid_idle', 'warden', 'raid', 'Idle_Loop', 0.4, 0.35, 0, FAR),
    ('warden_raid_walk', 'warden', 'raid', 'Walk_Loop', 0.4, 0.35, 0, FAR),
    ('scribe_raid_idle', 'scribe', 'raid', 'Idle_Loop', 0.4, 0.35, 0, FAR),
    ('wayfinder_band3_walk', 'wayfinder', 'band3', 'Walk_Loop', 0.4, 0.35, 1, FAR),
    ('inkblade_band3_idle', 'inkblade', 'band3', 'Idle_Loop', 0.4, 0.35, 1, FAR),
]
# outfit5 (2026-11-29): the int11 verifier's two oddities (Wayfinder raid hem trim in a sit-down and a mounted sit; the
# Warden's tabard and shield in a chair sit), what outfit4 fixed (Mender raid sits) and rest poses that must not change
CASES5 = [
    ('wayfinder_raid_sitdown_l0', 'wayfinder', 'raid', 'LR_Sit_Down', 1.4, 0.35, 0, NEAR),
    ('wayfinder_raid_sitdown_side_l0', 'wayfinder', 'raid', 'LR_Sit_Down', 1.4, 1.3, 0, NEAR),
    ('wayfinder_raid_sitdown_mid_l0', 'wayfinder', 'raid', 'LR_Sit_Down', 0.9, 2.6, 0, NEAR),
    ('wayfinder_raid_mount_l0', 'wayfinder', 'raid', 'LR_Mount_Sit', 0.4, 0.35, 0, NEAR),
    ('wayfinder_raid_sitdown_l1', 'wayfinder', 'raid', 'LR_Sit_Down', 1.4, 0.35, 1, NEAR),
    ('wayfinder_raid_mount_l1', 'wayfinder', 'raid', 'LR_Mount_Sit', 0.4, 0.35, 1, NEAR),
    ('wayfinder_raid_sitground_l0', 'wayfinder', 'raid', 'LR_Sit_Ground', 1.0, 0.6, 0, NEAR),
    ('wayfinder_band3_sit_l1', 'wayfinder', 'band3', 'Sitting_Idle_Loop', 0.4, 0.35, 1, NEAR),
    ('warden_raid_sit', 'warden', 'raid', 'Sitting_Idle_Loop', 0.4, 0.35, 0, NEAR),
    ('warden_band3_sit', 'warden', 'band3', 'Sitting_Idle_Loop', 0.4, 0.35, 0, NEAR),
    ('warden_raid_sit_left', 'warden', 'raid', 'Sitting_Idle_Loop', 0.4, -0.9, 0, NEAR),
    ('warden_raid_mount', 'warden', 'raid', 'LR_Mount_Sit', 0.4, 0.35, 0, NEAR),
    ('warden_raid_sitground', 'warden', 'raid', 'LR_Sit_Ground', 1.0, 0.6, 0, NEAR),
    ('mender_raid_sit_l0_t04', 'mender', 'raid', 'Sitting_Idle_Loop', 0.4, 0.35, 0, NEAR),
    ('mender_raid_sit_l1_t04', 'mender', 'raid', 'Sitting_Idle_Loop', 0.4, 0.35, 1, NEAR),
    ('mender_raid_sit_side_l1', 'mender', 'raid', 'Sitting_Idle_Loop', 0.4, 1.4, 1, NEAR),
    ('mender_raid_sitground_l1', 'mender', 'raid', 'LR_Sit_Ground', 1.0, 0.6, 1, NEAR),
    ('scribe_band3_sitdown', 'scribe', 'band3', 'LR_Sit_Down', 1.4, 0.35, 0, NEAR),
    ('inkblade_band3_sitdown_back', 'inkblade', 'band3', 'LR_Sit_Down', 0.9, 2.8, 1, NEAR),
    ('wayfinder_raid_idle_l0', 'wayfinder', 'raid', 'Idle_Loop', 0.4, 0.35, 0, FAR),
    ('wayfinder_raid_walk_l0', 'wayfinder', 'raid', 'Walk_Loop', 0.4, 0.35, 0, FAR),
    ('warden_raid_idle', 'warden', 'raid', 'Idle_Loop', 0.4, 0.35, 0, FAR),
    ('warden_raid_idle_near', 'warden', 'raid', 'Idle_Loop', 0.4, 0.35, 0, NEAR),
    ('mender_raid_idle_l1', 'mender', 'raid', 'Idle_Loop', 0.4, 0.35, 1, FAR),
    ('mender_raid_walk_l1', 'mender', 'raid', 'Walk_Loop', 0.4, 0.35, 1, FAR),
    ('inkblade_band3_idle', 'inkblade', 'band3', 'Idle_Loop', 0.4, 0.35, 1, FAR),
]
# outfit6 (2026-11-29): the off-hand stowed in the chair sit (Lantern Kite flight, chair-sit fallback). The before is
# the same page with stow=0 (--base-q), which is the base code path; the ground sit, the mounted sit and rest must not change
TOP = '&camy=0.45&dist=2.2&camh=2.4&fov=34'
CASES6 = [
    ('warden_raid_sit', 'warden', 'raid', 'Sitting_Idle_Loop', 0.4, 0.35, 0, NEAR),
    ('warden_raid_sit_left', 'warden', 'raid', 'Sitting_Idle_Loop', 0.4, -0.9, 0, NEAR),
    ('warden_raid_sit_top', 'warden', 'raid', 'Sitting_Idle_Loop', 0.4, 0.35, 0, TOP),
    ('warden_band3_sit', 'warden', 'band3', 'Sitting_Idle_Loop', 0.4, 0.35, 0, NEAR),
    ('warden_band3_sit_t12', 'warden', 'band3', 'Sitting_Idle_Loop', 1.2, -0.6, 1, NEAR),
    ('warden_raid_sitenter', 'warden', 'raid', 'Sitting_Enter', 0.9, 0.35, 0, NEAR),
    ('mender_raid_sit_l0', 'mender', 'raid', 'Sitting_Idle_Loop', 0.4, 0.35, 0, NEAR),
    ('scribe_raid_sit', 'scribe', 'raid', 'Sitting_Idle_Loop', 0.4, 0.35, 0, NEAR),
    ('inkblade_band3_sit', 'inkblade', 'band3', 'Sitting_Idle_Loop', 0.4, 0.35, 1, NEAR),
    ('warden_raid_mount', 'warden', 'raid', 'LR_Mount_Sit', 0.4, 0.35, 0, NEAR),
    ('warden_raid_sitground', 'warden', 'raid', 'LR_Sit_Ground', 1.0, 0.6, 0, NEAR),
    ('warden_raid_sitdown', 'warden', 'raid', 'LR_Sit_Down', 1.4, 0.35, 0, NEAR),
    ('warden_raid_idle', 'warden', 'raid', 'Idle_Loop', 0.4, 0.35, 0, FAR),
    ('warden_raid_walk', 'warden', 'raid', 'Walk_Loop', 0.4, 0.35, 0, FAR),
    ('mender_raid_idle_l1', 'mender', 'raid', 'Idle_Loop', 0.4, 0.35, 1, FAR),
]
# outfit7 (2026-11-30): the Inkblade cape from behind (all three looks, a band and the raid tier), the Far Tether held,
# Warden tassets in the crouch and the sits, and rest poses that must not change
BACK = '&camy=1.0&dist=3.6&fov=30'
CASES7 = [
    ('inkblade_band3_back_l0', 'inkblade', 'band3', 'Idle_Loop', 0.4, 3.0, 0, BACK),
    ('inkblade_band3_back_l1', 'inkblade', 'band3', 'Idle_Loop', 0.4, 3.0, 1, BACK),
    ('inkblade_band3_back_l2', 'inkblade', 'band3', 'Idle_Loop', 0.4, 3.0, 2, BACK),
    ('inkblade_band1_back_l0', 'inkblade', 'band1', 'Idle_Loop', 0.4, 3.0, 0, BACK),
    ('inkblade_raid_back_l0', 'inkblade', 'raid', 'Idle_Loop', 0.4, 3.0, 0, BACK),
    ('inkblade_band3_front_l0', 'inkblade', 'band3', 'Idle_Loop', 0.4, 0.35, 0, FAR),
    ('wayfinder_skill_bow_front', 'wayfinder', 'skill', 'Idle_Loop', 0.4, 0.35, 0, NEAR),
    ('wayfinder_skill_bow_side', 'wayfinder', 'skill', 'Idle_Loop', 0.4, 1.5, 0, NEAR),
    ('wayfinder_band3_bow_side', 'wayfinder', 'band3', 'Idle_Loop', 0.4, 1.5, 0, NEAR),
    ('warden_raid_crouch', 'warden', 'raid', 'Crouch_Idle_Loop', 0.4, 0.35, 0, NEAR),
    ('warden_raid_crouch_side', 'warden', 'raid', 'Crouch_Idle_Loop', 0.4, 1.4, 0, NEAR),
    ('warden_raid_sitdown', 'warden', 'raid', 'LR_Sit_Down', 1.4, 0.35, 0, NEAR),
    ('warden_raid_sitground', 'warden', 'raid', 'LR_Sit_Ground', 1.0, 0.6, 0, NEAR),
    ('warden_band3_sit', 'warden', 'band3', 'Sitting_Idle_Loop', 0.4, 0.35, 0, NEAR),
    ('warden_band3_crouch', 'warden', 'band3', 'Crouch_Idle_Loop', 0.4, 0.35, 1, NEAR),
    ('warden_raid_idle', 'warden', 'raid', 'Idle_Loop', 0.4, 0.35, 0, FAR),
    ('warden_raid_walk', 'warden', 'raid', 'Walk_Loop', 0.4, 0.35, 0, FAR),
    ('mender_raid_idle_l1', 'mender', 'raid', 'Idle_Loop', 0.4, 0.35, 1, FAR),
    ('mender_raid_sit_l1_t04', 'mender', 'raid', 'Sitting_Idle_Loop', 0.4, 0.35, 1, NEAR),
    ('scribe_raid_idle', 'scribe', 'raid', 'Idle_Loop', 0.4, 0.35, 0, FAR),
    ('wayfinder_raid_idle_l0', 'wayfinder', 'raid', 'Idle_Loop', 0.4, 0.35, 0, FAR),
]
QUICK = {'mender_raid_sit_l0_t04', 'mender_raid_sit_l1_t04', 'mender_raid_sit_side_l1', 'mender_raid_crouch_l1', 'warden_raid_crouch',
         'wayfinder_band3_crouch', 'mender_raid_idle_l1', 'mender_raid_walk_l1'}

POSE = '''async (c) => { const el = document.getElementById('clip');
  if (![...el.options].some((o) => o.value === c)) { const o = document.createElement('option'); o.value = c; o.textContent = c; el.appendChild(o); }
  if (el.value !== c) { el.value = c; await window.__rebuild(); }
  window.__frame(); return window.__outfit; }'''


def pct(a, b):
    d = ImageChops.difference(a, b).convert('L')
    exact = d.getbbox() is None
    m = d.point(lambda v: 255 if v > 24 else 0)
    return round(m.histogram()[255] / (a.width * a.height) * 100, 3), m, exact


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', type=int, default=8894)
    ap.add_argument('--tree', type=int, default=8891)
    ap.add_argument('--out', default='D:/LQOnline/outfit4')
    ap.add_argument('--set', default='all')
    ap.add_argument('--only', default='')
    ap.add_argument('--tag', default='after')
    ap.add_argument('--timeout', type=int, default=1500)
    ap.add_argument('--base-q', default='', help='extra query for the base page (outfit6: &stow=0, base and tree on one port)')
    ap.add_argument('--base-path', default='', help='URL path prefix of the base tree (outfit7: an untouched copy served under the tree, one port)')
    a = ap.parse_args()
    threading.Timer(a.timeout, lambda: (print('ABSTILLS_DONE: cases=0 errors=1 identical=0 (timeout)', flush=True), os._exit(2))).start()
    raw = os.path.join(a.out, 'raw'); os.makedirs(raw, exist_ok=True)
    try:
        font = ImageFont.truetype('arial.ttf', 14)
    except Exception:
        font = ImageFont.load_default()
    pool = CASES5 if a.set == 'outfit5' else CASES6 if a.set == 'outfit6' else CASES7 if a.set == 'outfit7' else CASES
    cases = [c for c in pool if (a.set in ('all', 'outfit5', 'outfit6', 'outfit7') or c[0] in QUICK) and (not a.only or a.only in c[0])]
    res, errs = [], []
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True, args=GPU)
        pages = {}
        for k, port in (('base', a.base), ('tree', a.tree)):
            pg = b.new_page(viewport={'width': W, 'height': H})
            pg.on('console', lambda m, k=k: errs.append(f'{k}: {m.text[:200]}') if m.type == 'error' else None)
            pg.on('pageerror', lambda e, k=k: errs.append(f'{k} pageerror: {str(e)[:200]}'))
            pages[k] = (pg, port)

        def shot(k, name, cls, tier, clip, t, yaw, look, cam):
            pg, port = pages[k]
            url = f'http://127.0.0.1:{port}' + (a.base_path if k == 'base' else '') + f'/tools/outfitforge/preview.html?shot=1&cls={cls}&tier={tier}&look={look}&legacy=0&yaw={yaw}&clip=Idle_Loop&t={t}{cam}' + (a.base_q if k == 'base' else '')
            for attempt in range(2):
                try:
                    pg.goto(url, wait_until='load', timeout=60000)
                    pg.wait_for_function('window.__outfit && window.__outfit.ready', timeout=90000)
                    info = pg.evaluate(POSE, clip)
                    time.sleep(0.3)
                    f = os.path.join(raw, f'{name}_{k}.png'); pg.screenshot(path=f)
                    return Image.open(f).convert('RGB'), info
                except Exception as e:
                    if attempt:
                        raise
                    print('  retry', k, name, str(e)[:100], flush=True)

        for c in cases:
            name = c[0]
            A, ia = shot('base', *c); B, ib = shot('tree', *c)
            pc, m, exact = pct(A, B)
            r = {'name': name, 'cls': c[1], 'tier': c[2], 'clip': c[3], 't': c[4], 'yaw': c[5], 'look': c[6], 'diff_pct': pc, 'identical': exact,
                 'base_tris': ia.get('tris'), 'tree_tris': ib.get('tris')}
            print(json.dumps(r), flush=True); res.append(r)
            im = Image.new('RGB', (W * 3, H + 24), '#17141f'); dr = ImageDraw.Draw(im)
            for i, (x, lab) in enumerate(((A, 'before (base)'), (B, 'after (tree)'), (m.convert('RGB'), f'diff >24: {pc}%'))):
                im.paste(x, (i * W, 24)); dr.text((i * W + 6, 4), lab + ('  ' + name if i == 0 else ''), fill='#e8e2d4', font=font)
            im.save(os.path.join(a.out, f'{name}.png'))
        b.close()
    json.dump({'cases': res, 'errors': errs}, open(os.path.join(a.out, f'abstills_{a.tag}.json'), 'w'), indent=1)
    print('console/page errors:', len(errs), errs[:6])
    print(f'ABSTILLS_DONE: cases={len(res)} errors={len(errs)} identical={sum(1 for r in res if r["identical"])}', flush=True)
    os._exit(0)


if __name__ == '__main__':
    main()
