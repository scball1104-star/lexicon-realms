"""Helm fit audit (helmfit, 2026-12-20): how each helm style sits on each hero's head. Repeatable.

    python tools/gearfit/helmfit.py --port 9216 --tag after            the table: JSON + text in D:/LQOnline/roadmap/notes/helmfit
    python tools/gearfit/helmfit.py --port 9216 --quick                 Fit Middling only, warden and wayfinder
    python tools/gearfit/helmfit.py --port 9216 --shots --tag after     head close-ups (front, 3/4, side, back) + a game-zoom still

Needs a server on --port serving a tree with tools/gearfit (python tools/dev/serve.py --port 9216). Builds every helm
style (nasal, great, sallet, crested, horned) on both bodies, at Slim Short, Fit Middling, Strong Tall and Stout Tall
for the plate and mail classes (warden, wayfinder) and at Fit Middling for the rest, and poses idle, run, the class's
big swing and a cast. Per frame (tools/gearfit/helm_measure.js): head vertices out through the helm (count and mm,
per source: skin, eyes, beard, coif), the gap between the helm and the head per region (crown, brow, temple, back,
cheek, face, nape; + floats, - pokes), the eyes (open, slit or steel ahead; the brim above). Prints
HELMFIT_AUDIT_DONE: rows=<n> worst_poke_mm=<x> worst_float_mm=<x> blind=<n> errors=<n>.
"""
import argparse, json, math, os, threading
from playwright.sync_api import sync_playwright

STYLES = ['nasal', 'great', 'sallet', 'crested', 'horned']
SWING = {'warden': 'LR_Sword_Slash', 'mender': 'LR_Staff_Big', 'scribe': 'LR_Book_Big', 'wayfinder': 'LR_Bow_Release', 'inkblade': 'LR_Dagger_Combo3'}
CAST = {'warden': 'LR_Shield_Overhead', 'mender': 'LR_Staff_Charge', 'scribe': 'LR_Book_Charge', 'wayfinder': 'LR_Bow_Draw', 'inkblade': 'LR_Dual_Idle'}
BODIES = [(1, 2), (0, 0), (2, 4), (3, 4)]   # Fit Middling, Slim Short, Strong Tall, Stout Tall
BNAME = {0: 'Slim', 1: 'Fit', 2: 'Strong', 3: 'Stout'}
HNAME = {0: 'Short', 2: 'Middling', 4: 'Tall'}
GPU = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']
NPCS = ['holt', 'warden_ashsworn']
# fit3: the skill legendaries worn on the head (legend_kit.js Unwritten Cowl, margin_legends.js Surveyor's Brim), on the
# class that wears each, both bodies, every build
LEGEND_HEADS = {'inkblade': 'unwritten_cowl', 'wayfinder': 'surveyors_brim'}
EXTRA = 'LR_Shield_Overhead'   # fit3: the arms-high swing every class is measured in (the worst for throats and shoulders)
REG = ['crown', 'brow', 'temple', 'back', 'cheek', 'face', 'nape']


def jobs(quick, full=False, legend=False):
    out = []
    for cls in (['warden', 'wayfinder'] if quick else ['warden', 'wayfinder', 'mender', 'scribe', 'inkblade']):
        for look in (0, 1):   # look 1 is always the other body (appearance.js LOOKS)
            for (b, h) in (BODIES[:1] if quick or (cls not in ('warden', 'wayfinder') and not full) else BODIES):
                for st in STYLES:
                    out.append({'cls': cls, 'look': look, 'tier': 'band3', 'build': b, 'height': h, 'helm': st})
    if legend and not quick:
        for cls, lg in LEGEND_HEADS.items():
            for look in (0, 1):
                for (b, h) in BODIES:
                    out.append({'cls': cls, 'look': look, 'tier': 'band3', 'build': b, 'height': h, 'legend': [lg]})
    if not quick:
        out += [{'npc': n} for n in NPCS]   # the townsfolk who wear a helm (gear.js npcSpec: CC0 body parts, bare head)
    return out


def summarise(frames):
    """worst over a clip's frames"""
    s = {'poke_mm': 0, 'poke_n': 0, 'by': {}, 'gap': {}, 'eyes': frames[0].get('eyes'), 'slitDy': frames[0].get('slitDy'), 'head': frames[0].get('head'), 'band': None}
    for f in frames:
        if not f.get('helm'):
            continue
        if f.get('band') is not None:
            s['band'] = max(s['band'] or 0, f['band'])
        s['poke_mm'] = max(s['poke_mm'], f['worstPokeMm'])
        s['poke_n'] = max(s['poke_n'], sum(p['n'] for p in f['poke'].values()))
        for k, p in f['poke'].items():
            b = s['by'].setdefault(k, {'n': 0, 'mm': 0})
            b['n'] = max(b['n'], p['n']); b['mm'] = max(b['mm'], p['mm'])
        for k, g in f['gaps'].items():
            r = s['gap'].setdefault(k, {'mean': [], 'min': 9e9, 'max': -9e9, 'skin': []})
            r['mean'].append(g['mean']); r['min'] = min(r['min'], g['min']); r['max'] = max(r['max'], g['max'])
            if g['skin'] is not None:
                r['skin'].append(g['skin'])
    for r in s['gap'].values():
        r['mean'] = round(sum(r['mean']) / len(r['mean']), 1)
        r['skin'] = round(sum(r['skin']) / len(r['skin']), 1) if r['skin'] else None
    return s


def label(spec, base=None):
    if spec.get('npc'):
        return f"npc {spec['npc']}"
    if spec.get('legend'):
        b = base or spec.get('base') or ('male?' if spec['look'] == 0 else 'female?')
        return f"{spec['cls']}/{b}/{BNAME[spec['build']]} {HNAME.get(spec['height'], spec['height'])}/{spec['legend'][0]}"
    b = base or spec.get('base') or ('male?' if spec['look'] == 0 else 'female?')
    return f"{spec['cls']}/{b}/{BNAME[spec['build']]} {HNAME.get(spec['height'], spec['height'])}/{spec['helm']}"


def shots(page, out_dir, tag, specs, size=320):
    from PIL import Image, ImageDraw
    import io
    paths = []
    for spec in specs:
        info = page.evaluate('(s) => window.__build(s)', spec)
        spec = {**spec, 'base': info.get('base')}
        page.evaluate('([c, t]) => window.__pose(c, t)', ['Idle_Loop', 0.4])
        tiles = []
        for name, yaw in [('front', 0.0), ('3/4', 0.75), ('side', math.pi / 2), ('back', math.pi)]:
            page.evaluate('(y) => window.__view({ yaw: y })', yaw)
            hp = page.evaluate("(n) => window.__bone(n)", 'Head')
            c = [hp[0], hp[1] + 0.09, hp[2]]
            page.evaluate('(o) => window.__look(o)', {'at': c, 'from': [c[0], c[1] + 0.04, c[2] + 1.5], 'fov': 20})
            tiles.append((name, Image.open(io.BytesIO(page.screenshot(type='png')))))
        # game zoom: the third-person camera's distance, a little above and behind the shoulder, and from the front
        page.evaluate('(y) => window.__view({ yaw: y, camy: 1.2, dist: 5.5 })', 0.5)
        tiles.append(('game zoom', Image.open(io.BytesIO(page.screenshot(type='png')))))
        W, H = tiles[0][1].size
        sheet = Image.new('RGB', (W * len(tiles), H + 22), '#1c1924')
        d = ImageDraw.Draw(sheet)
        d.text((6, 4), f'{tag}  {label(spec)}', fill='#e8e2d4')
        for i, (lab, im) in enumerate(tiles):
            sheet.paste(im.convert('RGB'), (i * W, 22)); d.text((i * W + 6, 26), lab, fill='#e8e2d4')
        name = f"npc_{spec['npc']}" if spec.get('npc') else f"{spec['cls']}_{info.get('base')}_{BNAME[spec['build']].lower()}_{spec['helm']}"
        p = os.path.join(out_dir, f"{name}_{tag}.png")
        sheet.save(p); paths.append(p)
        print('SHOT', p, flush=True)
    return paths


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=9216)
    ap.add_argument('--out', default='D:/LQOnline/roadmap/notes/helmfit')
    ap.add_argument('--tag', default='audit')
    ap.add_argument('--quick', action='store_true')
    ap.add_argument('--full', action='store_true', help='fit3: every class at all four builds (not only the plate and mail classes)')
    ap.add_argument('--legend', action='store_true', help="fit3: the Unwritten Cowl and the Surveyor's Brim too")
    ap.add_argument('--base', default='', help='a copy of an older tree under the served root, e.g. qa/out/fit3_base/')
    ap.add_argument('--samples', type=int, default=3)
    ap.add_argument('--shots', action='store_true')
    ap.add_argument('--only', default='', help='JSON list of specs to run instead of the matrix')
    ap.add_argument('--timeout', type=int, default=2400)
    a = ap.parse_args()
    threading.Timer(a.timeout, lambda: (print('HELMFIT_AUDIT_DONE: rows=0 worst_poke_mm=0 worst_float_mm=0 blind=0 errors=1 (timeout)', flush=True), os._exit(2))).start()
    os.makedirs(a.out, exist_ok=True)
    rows, errors = [], 0
    with sync_playwright() as pw:
        br = pw.chromium.launch(args=GPU)
        try:
            page = br.new_page(viewport={'width': 320, 'height': 420})
            page.on('pageerror', lambda e: print('PAGEERROR', e, flush=True))
            page.goto(f'http://localhost:{a.port}/{a.base}tools/gearfit/gearfit.html', timeout=60000)
            page.wait_for_function('window.__ready === true', timeout=60000)
            if a.shots:
                specs = json.loads(a.only) if a.only else [{'cls': 'warden', 'look': lk, 'tier': 'band3', 'build': 1, 'height': 2, 'helm': st} for st in STYLES for lk in (0, 1)]
                shots(page, a.out, a.tag, specs)
                print(f'HELMFIT_SHOTS_DONE: {len(specs)}', flush=True)
                os._exit(0)
            for spec in (json.loads(a.only) if a.only else jobs(a.quick, a.full, a.legend)):
                try:
                    info = page.evaluate('(s) => window.__build(s)', spec)
                    clips = ['Idle_Loop', 'Walk_Loop', 'Sword_Attack'] if spec.get('npc') else ['Idle_Loop', 'Jog_Fwd_Loop', SWING[spec['cls']], CAST[spec['cls']]]
                    if (a.full or a.legend) and not spec.get('npc') and EXTRA not in clips:
                        clips.append(EXTRA)
                    res = page.evaluate('(o) => window.__helm(o)', {'clips': clips, 'samples': a.samples})
                    per = {r['clip']: summarise(r['frames']) for r in res if not r.get('missing')}
                    spec['base'] = info.get('base')
                    rows.append({'spec': spec, 'label': label(spec), 'calls': info['calls'], 'tris': info['tris'], 'clips': per})
                    w = max(c['poke_mm'] for c in per.values())
                    g = per['Idle_Loop']['gap']
                    bd = max([c['band'] or 0 for c in per.values()] or [0])
                    print(f"{label(spec):40s} band {bd:4.1f} poke {w:5.1f}mm  crown {g.get('crown', {}).get('mean')}  temple {g.get('temple', {}).get('mean')}  brow {g.get('brow', {}).get('mean')}  eyes {[e['ahead'] + '/' + str(e['brimMm']) for e in per['Idle_Loop']['eyes']]}", flush=True)
                except Exception as e:
                    errors += 1
                    print('ERROR', spec, str(e)[:300], flush=True)
        finally:
            br.close()
    with open(os.path.join(a.out, f'{a.tag}.json'), 'w', newline='\n') as f:
        json.dump(rows, f, indent=1)
    wp = max([c['poke_mm'] for r in rows for c in r['clips'].values()] or [0])
    wf = max([c['gap'][k]['mean'] for r in rows for c in r['clips'].values() for k in ('crown', 'temple') if k in c['gap']] or [0])
    blind = sum(1 for r in rows if any(e['ahead'] == 'steel' for e in r['clips']['Idle_Loop']['eyes']))
    print(f'HELMFIT_AUDIT_DONE: rows={len(rows)} worst_poke_mm={wp:.1f} worst_float_mm={wf:.1f} blind={blind} errors={errors}', flush=True)
    os._exit(0)


if __name__ == '__main__':
    main()
