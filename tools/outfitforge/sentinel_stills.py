"""Sentinel stills (outfit4, 2026-11-29): the Pruner and the Weeder (with a Tender for scale) in the real 3D game on
Keepers' Terrace, at day (tod 0.45) and dusk (tod 0.74), from the front and the back, on a base tree and this tree,
side by side.

    python tools/outfitforge/sentinel_stills.py --base 8894 --tree 8891 --out D:/LQOnline/outfit4/sentinel

A Warden in the Crossing Yard, desktop quality, 1600 x 900 cropped to the foes, photo-clean HUD. The foes are made
passive and brought next to the hero for the photo only. Prints SENTINEL_STILLS: ok=<bool> errors=<n>.
"""
import argparse, json, os, threading, time
from playwright.sync_api import sync_playwright
from PIL import Image, ImageChops, ImageDraw, ImageFont

GPU = ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-gpu-rasterization']
TP = """([tx, ty]) => { const R = window.__realms; const e = R.world.get(R.playerId); e.x = tx * 256 + 128; e.y = (ty + 1) * 256 - 16; e.mx = 0; e.my = 0; e.target = null; return e.zone; }"""
CAM = '''([yaw, pitch, dist]) => { window.__realms.view.cam = yaw == null ? null : { mode: 'horizon', yaw, pitch, dist, minPitch: 3 }; }'''
PASSIVE = '''(ids) => { for (const id of ids) { const t = window.__realms.world.content.mobs[id]; if (t) { t.aggroRadius = 0; t.behavior = 'passive'; t.wander = 0; } } }'''
# bring the nearest live foe of a template to the hero, dx/dy tiles off, standing still and facing the camera side
BRING = '''([t, dx, dy]) => { const R = window.__realms, me = R.world.get(R.playerId); let best = null, bd = 1e18;
  for (const e of R.world.state.ents) { if (!e || e.kind !== 'mob' || e.zone !== me.zone || e.template !== t || e.dead) continue;
    const d = (e.x - me.x) ** 2 + (e.y - me.y) ** 2; if (d < bd) { bd = d; best = e; } }
  if (!best) return null; best.mx = 0; best.my = 0; best.x = me.x + dx * 256; best.y = me.y + dy * 256; best.target = null; return [best.id, best.x, best.y]; }'''
LEVEL = '''(lv) => { const R = window.__realms, P = R.world.content.progression; if (P.maxLevel < lv) { try { P.maxLevel = lv; } catch (e) {} } if (R.dev) R.dev.level(lv); const e = R.world.get(R.playerId); if (e.level < lv) e.level = lv; return e.level; }'''
FOES = [('kt_pruner', [121, 18], 9), ('kt_the_weeder', [121, 18], 8), ('kt_tender', [121, 18], 7)]   # template, hero tile near its spawn, camera distance
TODS = [('day', 0.45), ('dusk', 0.74)]
VIEWS = [('front', 20, [2, -1]), ('back', 200, [-2, 1])]   # camera yaw, foe offset from the hero (tiles)


def run(pw, port, tag, out, errors):
    b = pw.chromium.launch(args=GPU)
    shots = {}
    try:
        page = b.new_page(viewport={'width': 1600, 'height': 900})
        page.on('pageerror', lambda e: errors.append(f'{tag} pageerror: ' + str(e)[:200]))
        page.on('console', lambda m: errors.append(f'{tag}: ' + m.text[:200]) if m.type == 'error' else None)
        page.goto(f'http://127.0.0.1:{port}/index.html?r=3d&dev=1&zone=keepers_terrace&x=74&y=88&cls=warden&name=Ash&tod=0.45', timeout=30000)
        page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=90000)
        t0 = time.time()
        while time.time() - t0 < 150:
            if page.evaluate('window.__realms.renderer.ready') and not page.evaluate('window.__realms.renderer.dev.building || 0'):
                break
            time.sleep(0.25)
        time.sleep(1.0)
        page.evaluate(LEVEL, 40)
        zone = page.evaluate('window.__realms.player().zone')
        if zone != 'keepers_terrace':
            errors.append(f'{tag}: the hero is in {zone}')
        page.evaluate(PASSIVE, [f[0] for f in FOES])
        page.evaluate('() => { const d = window.__realms.dev; if (d) d.hp(99999); }')
        page.evaluate('(c) => { window.__realms.view.photo = c ? { dx: 0, dz: 0, clean: true } : null; }', True)
        for name, tod in TODS:
            page.evaluate(f'window.__realms.view.tod = {tod}')
            for t, tp, dist in FOES:
              for view, yaw, off in VIEWS:
                page.evaluate(TP, tp)
                page.evaluate(CAM, [yaw, 16, dist])
                time.sleep(2.5)
                got = None
                for _ in range(6):   # passive foes still walk home: keep them in shot until the photo, the others out of it
                    for o, _, _ in FOES:
                        if o != t:
                            page.evaluate(BRING, [o, 30, 30])
                    got = page.evaluate(BRING, [t, *off]); time.sleep(0.4)
                if not got:
                    errors.append(f'{tag}: no {t} near {tp}')
                page.evaluate('() => { const u = window.__realms.ui; if (u && u.clearLog) u.clearLog(); }')
                f = os.path.join(out, 'raw', f'{t}_{view}_{name}_{tag}.png')
                page.screenshot(path=f)
                shots[(t, view, name)] = f
    finally:
        b.close()
    return shots


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', type=int, default=8894)
    ap.add_argument('--tree', type=int, default=8891)
    ap.add_argument('--out', default='D:/LQOnline/outfit4/sentinel')
    ap.add_argument('--timeout', type=int, default=900)
    a = ap.parse_args()
    threading.Timer(a.timeout, lambda: (print('SENTINEL_STILLS: ok=False errors=1 (timeout)', flush=True), os._exit(2))).start()
    os.makedirs(os.path.join(a.out, 'raw'), exist_ok=True)
    errors, ok = [], True
    try:
        font = ImageFont.truetype('arial.ttf', 18)
    except Exception:
        font = ImageFont.load_default()
    try:
        with sync_playwright() as pw:
            S = {k: run(pw, port, k, a.out, errors) for k, port in (('base', a.base), ('tree', a.tree))}
        for t, _, _ in FOES:
            rows = []
            for view, _, _ in VIEWS:
              for name, _ in TODS:
                A, B = Image.open(S['base'][(t, view, name)]).convert('RGB'), Image.open(S['tree'][(t, view, name)]).convert('RGB')
                box = (500, 100, 1300, 700)
                rows.append((f'{view} {name}', A.crop(box), B.crop(box)))
            w, h = rows[0][1].width, rows[0][1].height
            im = Image.new('RGB', (w * 2, (h + 30) * len(rows)), '#17141f'); dr = ImageDraw.Draw(im)
            for i, (name, A, B) in enumerate(rows):
                y = i * (h + 30)
                im.paste(A, (0, y + 30)); im.paste(B, (w, y + 30))
                dr.text((8, y + 5), f'before (base)  {t}  {name}', fill='#e8e2d4', font=font); dr.text((w + 8, y + 5), 'after (outfit4)', fill='#e8e2d4', font=font)
                print(t, name, 'diff bbox', ImageChops.difference(A, B).getbbox(), flush=True)
            im.save(os.path.join(a.out, f'{t}.png'))
    except Exception as e:  # noqa
        ok = False
        print('FAILED:', repr(e), flush=True)
    print('errors:', errors[:8])
    print(f'SENTINEL_STILLS: ok={ok and not errors} errors={len(errors)}', flush=True)
    os._exit(0)


if __name__ == '__main__':
    main()
