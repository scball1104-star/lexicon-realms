"""texforge: procedural, tileable PBR texture sets for Lexicon Realms' HD graphics tier (lane gfxmat, 2026-12-24).

Scott 12/24: "If you can't alone, build an application to do it". No downloads: every texel comes from the recipes in
recipes.py (layered periodic noise, Voronoi, droplet erosion, weave and brick patterns), so the sets are ours, CC0.

    python tools/texforge/texforge.py build                    every set at 1024 and 2048 into assets3d/tex_hd/
    python tools/texforge/texforge.py build --sets stone,cobble --sizes 1024
    python tools/texforge/texforge.py check                     seams, sizes, budget, manifest (no writing)
    python tools/texforge/texforge.py sheet --out <png>         a flat contact sheet of every set (colour, normal, ORM)

Per set and size it writes (WebP, the browser makes the mipmaps on upload; see README.md for why not KTX2):
    <set>_<size>_c.webp     base colour, sRGB (metals: the specular colour)
    <set>_<size>_n.webp     tangent-space normal, OpenGL convention (+Y up the image; load with three's default flipY)
    <set>_<size>_orm.webp   packed: R ambient occlusion, G roughness, B metalness (three's aoMap/roughnessMap/metalnessMap
                            channels, so one texture serves all three)
    <set>_<size>_h.webp     height, 0 = deepest (for parallax or displacement; the runtime does not need it today)
and assets3d/tex_hd/manifest.json (sizes, bytes, tile size in metres, depth, mean colour, sheen / clearcoat hints).
Last line of build and check: TEXFORGE_DONE: sets=<n> files=<n> bytes=<n> budget=<n> seam_max=<x> ok=<0|1>
"""
import argparse
import json
import os
import sys
import time

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import tf_core as T  # noqa: E402
import recipes as R  # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(ROOT, 'assets3d', 'tex_hd')
BUDGET = 50_000_000               # gfxmat's share of the HD pack, CC0 sets included (GFX_BRIEF.md: about 50 MB of 80)
SEAM_MAX = 1.05                   # a wrap seam may step at most this much more than the biggest step inside (tf_core)
SEAM_DECODED = 2.5                # the same ratio on a decoded WebP file (check --seams): codec noise on the edges
Q = {'c': 88, 'n': 90, 'orm': 88, 'h': 82}
Q2K = {'c': 84, 'n': 86, 'orm': 86, 'h': 80}   # the 2K files: a texel there is half the size, so slightly lower quality reads the same
# Which size each set ships at. Ground and walls are seen big and close, so they ship at 2K too; small things (gear
# metals, leather, cloth, skin) are seen at a few hundred pixels at most and ship at 1K only (budget).
SHIP = {
    'stone': (1024, 2048), 'cobble': (1024, 2048), 'dirt': (1024, 2048), 'grass_ground': (1024, 2048),
    'sand': (1024, 2048), 'planks': (1024, 2048), 'bark': (1024, 2048), 'plaster': (1024, 2048),
    'roof_tile': (1024, 2048), 'brick': (1024, 2048), 'iron': (1024,), 'steel': (1024,), 'gold': (1024,),
    'leather': (1024,), 'wood': (1024,), 'cloth_linen': (1024,), 'cloth_wool': (1024,), 'skin': (1024,),
}


def to8(a):
    return (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)


def make_set(name, N):
    t0 = time.time()
    m = R.META[name]
    out = R.SETS[name](N)
    h = np.clip(out['height'], 0, 1).astype(np.float32)
    depth_px = m['depth_m'] / (m['tile_m'] / N)
    nrm = T.normal_from_height(h, depth_px)
    ao = out.get('ao')
    if ao is None:
        ao = T.ao_from_height(h, depth_px, radii=tuple(max(1, int(r * N / 1024)) for r in (2, 6, 16, 40)),
                              strength=0.5 if out['metal'].mean() > 0.5 else 1.0)
    color = out['color']
    g = m.get('grain', 0.05 if out['metal'].mean() > 0.5 else 0.22)
    if g > 0:   # micro albedo: mineral and fibre speckle plus grime in the fine cavities, the detail colour maps lacked
        hp = h - T.blur(h, max(1.0, N / 1024 * 1.5))
        hp = np.clip(hp / (float(np.percentile(np.abs(hp), 98)) + 1e-6), -1, 1)
        # two grain scales tied to the tile, not the pixel count (the 1K and 2K sets match): about 2 mm and 6 mm on a 2 m tile
        s1 = T.fbm(N, 1024, 991, octaves=max(1, R.octs(N, 1024)))
        s2 = T.fbm(N, 320, 992, octaves=2)
        speck = np.clip(s1 * 1.6 + s2 * 1.0, -1, 1)
        color = color * np.clip(1 + g * (0.55 * speck + 0.45 * hp), 0.3, 1.8)[..., None]
    col = T.srgb_from_linear(np.clip(color, 0, 1))
    maps = {
        'c': to8(col),
        'n': to8(nrm * 0.5 + 0.5),
        'orm': to8(np.stack([ao, np.clip(out['rough'], 0.04, 1), np.clip(out['metal'], 0, 1)], -1)),
        'h': to8(h),
    }
    lin = np.clip(color, 0, 1).reshape(-1, 3).mean(0)
    stats = {
        'meanLinear': [round(float(x), 4) for x in lin],
        'roughMean': round(float(np.clip(out['rough'], 0.04, 1).mean()), 3),
        'metalMean': round(float(np.clip(out['metal'], 0, 1).mean()), 3),
        'aoMean': round(float(ao.mean()), 3),
        'seam': round(max(T.tile_seam_score(maps[k].astype(np.float32)) for k in maps), 3),
        'secs': round(time.time() - t0, 1),
    }
    return maps, stats


def save(maps, name, N, out_dir):
    files = {}
    for k, a in maps.items():
        p = os.path.join(out_dir, f'{name}_{N}_{k}.webp')
        img = Image.fromarray(a, 'L' if a.ndim == 2 else 'RGB')
        img.save(p, 'WEBP', quality=(Q2K if N >= 2048 else Q)[k], method=6)
        files[k] = {'file': os.path.basename(p), 'bytes': os.path.getsize(p)}
    return files


def build_outfit(a, man):
    """The garment shader's HD detail packs (recipes.outfit_pack): RGBA WebP, alpha kept exact (it is a metal mask)."""
    ent = man.setdefault('outfit', {'rep': R.OUTFIT_REP, 'size': 1024, 'kinds': {},
                                    'format': 'RGBA: R albedo detail (0.5 = dye), G height, B roughness detail (0.5 = kind), A metal mask (src/render3d/outfit/tex.js)'})
    for k in R.OUTFIT_KINDS:
        t0 = time.time()
        ch = R.outfit_pack(k, 1024)
        arr = to8(np.stack([np.clip(c, 0, 1) for c in ch], -1))
        p = os.path.join(a.out, f'outfit_{k}_1024.webp')
        Image.fromarray(arr, 'RGBA').save(p, 'WEBP', quality=92, method=6, exact=True, alpha_quality=100)
        seam = T.tile_seam_score(arr.astype(np.float32))
        ent['kinds'][k] = {'file': os.path.basename(p), 'bytes': os.path.getsize(p), 'seam': round(seam, 3)}
        print(f'  outfit {k}: {time.time() - t0:.1f} s, seam {seam:.3f}, {os.path.getsize(p) // 1024} KB', flush=True)


def cmd_build(a):
    sets = [] if a.sets == 'none' else [s for s in (a.sets.split(',') if a.sets else R.SETS.keys())]
    os.makedirs(a.out, exist_ok=True)
    mpath = os.path.join(a.out, 'manifest.json')
    man = json.load(open(mpath, encoding='utf-8')) if os.path.exists(mpath) else {'sets': {}}
    seam_max = 0.0
    for s in sets:
        # a set whose scanned CC0 stand-in is preferred keeps only its 1K texforge files (fallback and the sheet)
        ship = (1024,) if man['sets'].get(s, {}).get('prefer') == 'cc0' else SHIP[s]
        sizes = [int(x) for x in a.sizes.split(',')] if a.sizes else list(ship)
        if a.sizes and any(N in z for N in sizes for z in SHIP.values()):
            sizes = [N for N in sizes if N in ship]   # a shipped size: only the sets that ship it (a trial size: all)
            if not sizes:
                continue
        meta = R.META[s]
        ent = man['sets'].get(s, {})
        ent.update({'tile_m': meta['tile_m'], 'depth_m': meta['depth_m'], 'note': meta['note'],
                    'sheen': meta.get('sheen', 0.0), 'clearcoat': meta.get('clearcoat', 0.0)})
        ent.setdefault('sizes', {})
        for N in sizes:
            maps, st = make_set(s, N)
            files = save(maps, s, N, a.out)
            ent['sizes'][str(N)] = {'files': files, **{k: v for k, v in st.items() if k != 'secs'}}
            ent['meanLinear'] = st['meanLinear']
            seam_max = max(seam_max, st['seam'])
            print(f'  {s} {N}: {st["secs"]} s, seam {st["seam"]}, ' + ', '.join(f'{k} {v["bytes"] // 1024} KB' for k, v in files.items()), flush=True)
        # drop sizes this build no longer ships (a full build only: --sizes is a trial run)
        for k in (list(ent['sizes'].keys()) if not a.sizes else []):
            if int(k) not in ship:
                for f in ent['sizes'][k]['files'].values():
                    fp = os.path.join(a.out, f['file'])
                    if os.path.exists(fp):
                        os.remove(fp)
                del ent['sizes'][k]
        man['sets'][s] = ent
    if a.outfit or not a.sets:
        build_outfit(a, man)
    man['generator'] = 'tools/texforge/texforge.py (procedural, no downloads; CC0 like the rest of assets3d)'
    man['normal'] = 'OpenGL convention (+Y up the image), three.js default flipY'
    man['orm'] = 'R ambient occlusion, G roughness, B metalness'
    man['budget'] = BUDGET
    json.dump(man, open(mpath, 'w', encoding='utf-8', newline='\n'), indent=1)
    return cmd_check(a, seam_hint=seam_max)


def cmd_check(a, seam_hint=None):
    mpath = os.path.join(a.out, 'manifest.json')
    man = json.load(open(mpath, encoding='utf-8'))
    total = 0
    nfiles = 0
    bad = []
    seam = 0.0
    worst_ex = 0.0
    for s, ent in man['sets'].items():
        for N, z in ent['sizes'].items():
            for k, f in z['files'].items():
                p = os.path.join(a.out, f['file'])
                if not os.path.exists(p):
                    bad.append(f'missing {f["file"]}')
                    continue
                b = os.path.getsize(p)
                total += b
                nfiles += 1
                if a.seams:
                    arr = np.asarray(Image.open(p).convert('RGB' if k != 'h' else 'L'), np.float32)
                    # the build gates each set on its exact pixels (SEAM_MAX, the manifest's seam). A decoded lossy file
                    # carries codec noise on its edges that the ratio reads as up to about 2x on smooth or patterned maps
                    # (looked at 2026-12-24: cloth_linen n 1.45, roof_tile orm 1.19, both seamless tiled 2 x 2); a broken
                    # wrap scores far higher (a Poly Haven roof that does not tile: 7.0)
                    sc = T.tile_seam_score(arr)
                    worst_ex = max(worst_ex, sc)
                    if sc > SEAM_DECODED:
                        bad.append(f'seam {f["file"]} {sc:.2f} (decoded)')
            seam = max(seam, z.get('seam', 0))
    for s, ent in man['sets'].items():
        for N, z in (ent.get('cc0') or {}).get('sizes', {}).items():
            for k, f in z['files'].items():
                p = os.path.join(a.out, f['file'])
                if not os.path.exists(p):
                    bad.append(f'missing {f["file"]}')
                    continue
                total += os.path.getsize(p)
                nfiles += 1
    if any(ent.get('cc0') for ent in man['sets'].values()):
        cr = os.path.join(a.out, 'cc0', 'CREDITS.md')
        if not os.path.exists(cr):
            bad.append('missing cc0/CREDITS.md')
        else:
            txt = open(cr, encoding='utf-8').read()
            total += os.path.getsize(cr)
            for s, ent in man['sets'].items():
                if ent.get('cc0') and ent['cc0']['asset'] not in txt:
                    bad.append(f'cc0/CREDITS.md does not name {ent["cc0"]["asset"]}')
    for k, f in man.get('outfit', {}).get('kinds', {}).items():
        p = os.path.join(a.out, f['file'])
        if not os.path.exists(p):
            bad.append(f'missing {f["file"]}')
            continue
        total += os.path.getsize(p)
        nfiles += 1
        seam = max(seam, f.get('seam', 0))
    extra = sum(os.path.getsize(os.path.join(a.out, f)) for f in os.listdir(a.out) if f.endswith('.json'))
    total += extra
    ok = int(not bad and total <= BUDGET and seam <= SEAM_MAX)
    for b in bad:
        print('  BAD', b)
    if a.seams:
        print(f'  decoded files: worst wrap ratio {worst_ex:.2f} (bar {SEAM_DECODED})', flush=True)
    print(f'TEXFORGE_DONE: sets={len(man["sets"])} files={nfiles} bytes={total} budget={BUDGET} seam_max={seam:.3f} ok={ok}', flush=True)
    return 0 if ok else 1


CC0_MAPS = {'c': ('_diff_', '_col_', '_albedo_', '_color_'), 'n': ('_nor_gl_',), 'orm': ('_arm_',), 'h': ('_disp_',)}


def cmd_cc0(a):
    """Pack the scanned CC0 sets that cc0_fetch.py brought down (2K JPG originals in --cache, never shipped) into WebP
    at the sizes cc0_sets.json ships, under <out>/cc0/<source>/<asset>/, list them in the manifest next to texforge's
    set (sets.<name>.cc0, prefer = 'cc0'), drop texforge's 2K files for that set (its 1K stays: fallback and the
    sheet), and write cc0/CREDITS.md. Only image files are opened (PIL), nothing downloaded is run."""
    cfg = json.load(open(os.path.join(HERE, 'cc0_sets.json'), encoding='utf-8'))
    src = cfg['source']
    mpath = os.path.join(a.out, 'manifest.json')
    man = json.load(open(mpath, encoding='utf-8'))
    want = a.sets.split(',') if a.sets else list(cfg['sets'])
    credits = []
    for name in cfg['sets']:
        sc = cfg['sets'][name]
        folder = os.path.join(a.cache or os.path.join(a.out, 'cc0', src), sc['asset'])
        orig = [f for f in (os.listdir(folder) if os.path.isdir(folder) else []) if f.lower().endswith(('.jpg', '.jpeg', '.png'))]
        if name in want and not orig:
            print(f'  {name}: {sc["asset"]} not fetched (no originals in {folder}), ' + ('the packed set stays' if man['sets'][name].get('cc0') else 'texforge stays'), flush=True)
        if name in want and orig:
            t0 = time.time()
            imgs = {}
            for f in os.listdir(folder):
                lf = f.lower()
                if not lf.endswith(('.jpg', '.jpeg', '.png')):
                    continue
                for k, keys in CC0_MAPS.items():
                    if any(x in lf for x in keys):
                        imgs[k] = os.path.join(folder, f)
            need = ['c', 'n', 'orm'] + (['h'] if sc.get('h') else [])
            miss = [k for k in need if k not in imgs]
            if miss:
                print(f'  {name}: {sc["asset"]} lacks {miss}, skipped', flush=True)
                continue
            od = os.path.join(a.out, 'cc0', src, sc['asset'])
            os.makedirs(od, exist_ok=True)
            ent = {'source': src, 'asset': sc['asset'], 'page': f'https://polyhaven.com/a/{sc["asset"]}', 'license': 'CC0 1.0',
                   'authors': sc.get('authors', []), 'tile_m': sc.get('tile_m', 2.0), 'sizes': {}}
            for N in sc['ship']:
                files, st = {}, {}
                arrs = {}
                for k in need:
                    im = Image.open(imgs[k])
                    im = im.convert('L' if k == 'h' else 'RGB')
                    if im.size != (N, N):
                        im = im.resize((N, N), Image.LANCZOS)
                    arrs[k] = np.asarray(im)
                    p = os.path.join(od, f'{sc["asset"]}_{N}_{k}.webp')
                    im.save(p, 'WEBP', quality=(Q2K if N >= 2048 else Q)[k], method=6)
                    files[k] = {'file': os.path.relpath(p, a.out).replace(os.sep, '/'), 'bytes': os.path.getsize(p)}
                lin = T.linear_from_srgb(arrs['c'].astype(np.float32) / 255).reshape(-1, 3).mean(0)
                o = arrs['orm'].astype(np.float32) / 255
                st = {'meanLinear': [round(float(x), 4) for x in lin], 'aoMean': round(float(o[..., 0].mean()), 3),
                      'roughMean': round(float(o[..., 1].mean()), 3), 'metalMean': round(float(o[..., 2].mean()), 3),
                      'seam': round(max(T.tile_seam_score(v.astype(np.float32)) for v in arrs.values()), 3)}
                ent['sizes'][str(N)] = {'files': files, **st}
                ent['meanLinear'] = st['meanLinear']
                print(f'  {name} <- {sc["asset"]} {N}: seam {st["seam"]}, ' + ', '.join(f'{k} {v["bytes"] // 1024} KB' for k, v in files.items()), flush=True)
            s_ent = man['sets'][name]
            s_ent['cc0'] = ent
            s_ent['prefer'] = 'cc0'
            for k in [k for k in s_ent['sizes'] if k != '1024']:   # texforge's 2K goes; its 1K stays
                for f in s_ent['sizes'][k]['files'].values():
                    fp = os.path.join(a.out, f['file'])
                    if os.path.exists(fp):
                        os.remove(fp)
                del s_ent['sizes'][k]
            # the originals leave the shipped tree (2K JPGs would blow the budget); kept under qa/out for a re-pack
            keep = os.path.join(a.keep_src, sc['asset'])
            os.makedirs(keep, exist_ok=True)
            for f in orig:
                os.replace(os.path.join(folder, f), os.path.join(keep, f))
            print(f'  {name}: {time.time() - t0:.1f} s, originals moved to {keep}', flush=True)
        if man['sets'][name].get('cc0'):
            e = man['sets'][name]['cc0']
            credits.append(f'| `{e["source"]}/{e["asset"]}/` | {e["asset"]} by {", ".join(e["authors"]) or "Poly Haven"} | {e["page"]} | CC0 1.0 | gfxmat (stands in for texforge set `{name}`) |')
    if credits:
        cr = os.path.join(a.out, 'cc0', 'CREDITS.md')
        os.makedirs(os.path.dirname(cr), exist_ok=True)
        head = ('# CC0 assets in the HD pack\n\nDownloaded under Scott\'s OK of 2026-12-24 (GFX_BRIEF.md), from polyhaven.com and ambientcg.com only,'
                ' image files only, web-compressed to WebP. One line per asset. Other lanes add their own lines.\n\n'
                '| folder | asset | source | license | used by |\n|---|---|---|---|---|\n')
        keep = []
        if os.path.exists(cr):   # the file the coordinator keeps: never rewritten, a line added only for an asset it does not name
            old = open(cr, encoding='utf-8').read()
            add = [l for l in credits if l.split('|')[2].strip().split(' ')[0] not in old]
            if add:
                open(cr, 'a', encoding='utf-8', newline='\n').write(('' if old.endswith('\n') else '\n') + '\n'.join(add) + '\n')
        else:
            open(cr, 'w', encoding='utf-8', newline='\n').write(head + '\n'.join(credits) + '\n')
    json.dump(man, open(mpath, 'w', encoding='utf-8', newline='\n'), indent=1)
    return cmd_check(a)


def cmd_sheet(a):
    """A flat contact sheet: per set, colour / normal / ORM / colour tiled 2 x 2 (shows the wrap)."""
    from PIL import ImageDraw
    man = json.load(open(os.path.join(a.out, 'manifest.json'), encoding='utf-8'))
    names = list(man['sets'].keys())
    cell = 220
    W = cell * 4 + 10
    img = Image.new('RGB', (W, (cell + 22) * len(names)), (24, 24, 28))
    d = ImageDraw.Draw(img)
    for i, s in enumerate(names):
        sz = man['sets'][s]['sizes']
        z = sz['1024' if '1024' in sz else sorted(sz, key=int)[0]]['files']
        y = i * (cell + 22)
        d.text((6, y + 4), f'{s}  ({man["sets"][s]["tile_m"]} m tile)  {man["sets"][s]["note"]}', fill=(230, 230, 230))
        for j, k in enumerate(['c', 'n', 'orm']):
            im = Image.open(os.path.join(a.out, z[k]['file'])).convert('RGB').resize((cell, cell), Image.LANCZOS)
            img.paste(im, (j * cell, y + 20))
        c = Image.open(os.path.join(a.out, z['c']['file'])).convert('RGB').resize((cell // 2, cell // 2), Image.LANCZOS)
        for ox in (0, 1):
            for oy in (0, 1):
                img.paste(c, (3 * cell + 8 + ox * cell // 2, y + 20 + oy * cell // 2))
    img.save(a.png)
    print('sheet', a.png, img.size)
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['build', 'check', 'sheet', 'cc0'])
    ap.add_argument('--cache', default='', help='cc0: where the originals are (default: <out>/cc0/<source>/<asset>/, where the coordinator puts them)')
    ap.add_argument('--keep-src', default=os.path.join(ROOT, 'qa', 'out', 'gfxmat', 'cc0_src'), help='cc0: the originals move here once packed (gitignored, never shipped)')
    ap.add_argument('--sets', default='')
    ap.add_argument('--sizes', default='')
    ap.add_argument('--out', default=OUT)
    ap.add_argument('--png', default=os.path.join(ROOT, 'qa', 'out', 'texforge_sheet.png'))
    ap.add_argument('--seams', action='store_true', help='check: decode every file and measure its wrap seam')
    ap.add_argument('--outfit', action='store_true', help='build: also (only, with --sets) the outfit detail packs')
    ap.add_argument('--low', action='store_true', help='run at below-normal CPU priority (Windows), for a shared PC')
    a = ap.parse_args()
    if a.low and os.name == 'nt':
        import ctypes
        ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(), 0x00004000)
    return {'build': cmd_build, 'check': cmd_check, 'sheet': cmd_sheet, 'cc0': cmd_cc0}[a.cmd](a)


if __name__ == '__main__':
    sys.exit(main())
