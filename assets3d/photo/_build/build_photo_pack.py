"""Build the photo slice pack (lane photoreal, 2026-12-30): assets3d/photo/_src (raw CC0 downloads, never committed)
-> assets3d/photo/{tex,sky,mdl} (the shipped files, loaded only with ?gfx=hd&photo=1) and assets3d/photo/pack.json.

    python -I assets3d/photo/_build/build_photo_pack.py [--only tex,sky,mdl]

Run with -I (isolated): the sources are downloaded files and are read as pixels and geometry only, never run.

Textures: each 2k Poly Haven set becomes three WebP files: <id>_c.webp (base colour, sRGB), <id>_n.webp (OpenGL normal)
and <id>_m.webp (R ambient occlusion, G roughness, B height; these sets have no metal, so the metal channel carries the
height). Skies: the upper hemisphere (and 6 degrees under the horizon) of each 4k .hdr with the sun's core cut out and
filled from its ring, as a log-coded 8-bit WebP (decode: L = s * (exp2(v * k) - 1)); the sun's own light (its direction,
colour and strength, measured from the cut-out pixels) and the sky's light on a level surface go to pack.json, so the
game lights with a sun and a sky that sum to the photographed sky. Models: gltfpack (tools/vendor/gltfpack, vendored).
"""
import argparse, json, math, os, shutil, subprocess, sys

import cv2
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
PACK = os.path.dirname(HERE)
SRC = os.path.join(PACK, '_src')
ROOT = os.path.dirname(os.path.dirname(PACK))

TEX = {  # set id -> metres one tile of the texture covers (Poly Haven's stated real size)
    'grassy_cobblestone': 2.0, 'stony_dirt_path': 2.17, 'grass_path_2': 1.0, 'worn_mossy_plasterwall': 1.8, 'old_stone_wall': 2.0, 'rustic_stone_wall_02': 1.5, 'clay_roof_tiles': 4.0, 'thatch_roof_angled': 0.54, 'weathered_brown_planks': 1.8,
}
SKY = {'noon': 'kloofendal_48d_partly_cloudy_puresky', 'dusk': 'drackenstein_quarry_puresky'}
MODELS = [  # id, resolution, gltfpack simplify ratio
    ('wooden_barrels_01', '1k', 0.5), ('wooden_crate_01', '1k', 1), ('wooden_crate_02', '1k', 1), ('wooden_bucket_01', '1k', 1),
    ('wicker_basket_01', '1k', 0.5), ('wooden_lantern_01', '1k', 0.5), ('wooden_stool_01', '1k', 1),
    ('rock_moss_set_01', '2k', 0.5), ('rock_moss_set_02', '2k', 0.5), ('stone_01', '1k', 0.3), ('tree_stump_01', '1k', 0.4),
    ('dead_tree_trunk', '2k', 0.15), ('dry_branches_medium_01', '1k', 0.5), ('nettle_plant', '1k', 0.12), ('weed_plant_02', '1k', 0.15),
    ('dandelion_01', '1k', 0.1), ('fern_02', '1k', 0.35), ('shrub_02', '1k', 0.25), ('shrub_04', '1k', 0.25), ('moss_01', '1k', 0.3),
    ('tree_small_02', '2k', 0.012),
]


def webp(arr, path, q):
    Image.fromarray(arr).save(path, 'WEBP', quality=q, method=6)
    return os.path.getsize(path)


def read8(path, gray=False):
    im = Image.open(path)
    if gray:
        a = np.asarray(im)
        if a.dtype == np.uint16 or a.max() > 255:
            a = (a.astype(np.float32) / 257.0)
        if a.ndim == 3:
            a = a[..., 0]
        return np.clip(a, 0, 255).astype(np.uint8)
    return np.asarray(im.convert('RGB'))


def lin_mean(c):
    a = c.astype(np.float32) / 255.0
    lin = np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
    return [round(float(x), 4) for x in lin.reshape(-1, 3).mean(0)]


def build_tex(out, man):
    os.makedirs(out, exist_ok=True)
    for sid, size_m in TEX.items():
        d = os.path.join(SRC, 'polyhaven', sid)
        c = read8(os.path.join(d, f'{sid}_diff_2k.jpg'))
        n = read8(os.path.join(d, f'{sid}_nor_gl_2k.jpg'))
        arm = read8(os.path.join(d, f'{sid}_arm_2k.jpg'))
        h = read8(os.path.join(d, f'{sid}_disp_2k.png'), gray=True)
        if h.shape[:2] != arm.shape[:2]:
            h = np.asarray(Image.fromarray(h).resize(arm.shape[1::-1], Image.BILINEAR))
        m = np.dstack([arm[..., 0], arm[..., 1], h])
        b = webp(c, os.path.join(out, f'{sid}_c.webp'), 86) + webp(n, os.path.join(out, f'{sid}_n.webp'), 90) + webp(m, os.path.join(out, f'{sid}_m.webp'), 90)
        hf = h.astype(np.float32) / 255.0
        man['tex'][sid] = {'size': size_m, 'bytes': b, 'hMean': round(float(hf.mean()), 4), 'hStd': round(float(hf.std()), 4),
                           'rough': round(float(arm[..., 1].mean()) / 255.0, 3), 'mean': lin_mean(c)}
        print(f'tex {sid}: {b / 1e6:.2f} MB', flush=True)
    # ambientCG: Grass004 (lawn) as a set; Leaking001 (streaks) as one grey mask
    d = os.path.join(SRC, 'ambientcg', 'Grass004')
    c = read8(os.path.join(d, 'Grass004_2K-JPG_Color.jpg'))
    n = read8(os.path.join(d, 'Grass004_2K-JPG_NormalGL.jpg'))
    ao = read8(os.path.join(d, 'Grass004_2K-JPG_AmbientOcclusion.jpg'), gray=True)
    r = read8(os.path.join(d, 'Grass004_2K-JPG_Roughness.jpg'), gray=True)
    h = read8(os.path.join(d, 'Grass004_2K-JPG_Displacement.jpg'), gray=True)
    b = webp(c, os.path.join(out, 'grass004_c.webp'), 86) + webp(n, os.path.join(out, 'grass004_n.webp'), 90) + webp(np.dstack([ao, r, h]), os.path.join(out, 'grass004_m.webp'), 90)
    man['tex']['grass004'] = {'size': 2.0, 'bytes': b, 'rough': round(float(r.mean()) / 255.0, 3)}
    print(f'tex grass004: {b / 1e6:.2f} MB', flush=True)
    d = os.path.join(SRC, 'ambientcg', 'Leaking001')
    op = read8(os.path.join(d, 'Leaking001_2K-JPG_Opacity.jpg'), gray=True)
    col = read8(os.path.join(d, 'Leaking001_2K-JPG_Color.jpg'))
    g = np.asarray(Image.fromarray(np.dstack([op, col[..., 0], col[..., 1]])).resize((1024, 1024), Image.LANCZOS))
    b = webp(g, os.path.join(out, 'leaking001_m.webp'), 88)
    man['tex']['leaking001'] = {'size': 2.0, 'bytes': b}
    print(f'tex leaking001: {b / 1e6:.2f} MB', flush=True)


def build_sky(out, man):
    os.makedirs(out, exist_ok=True)
    for slot, sid in SKY.items():
        p = os.path.join(SRC, 'polyhaven', sid, f'{sid}_4k.hdr')
        img = cv2.imread(p, cv2.IMREAD_ANYDEPTH | cv2.IMREAD_COLOR)
        if img is None:
            raise RuntimeError(f'cannot read {p}')
        img = img[..., ::-1].astype(np.float32)          # BGR -> RGB, linear
        H, W = img.shape[:2]
        lum = img @ np.array([0.2126, 0.7152, 0.0722], np.float32)
        theta = (np.arange(H) + 0.5) / H * math.pi       # 0 at the zenith
        phi = (np.arange(W) + 0.5) / W * 2 * math.pi
        dOm = (np.sin(theta) * (math.pi / H) * (2 * math.pi / W)).astype(np.float32)[:, None]
        up = H // 2
        # the sun: the brightest pixel of the upper half; its core every pixel within 1.5 degrees brighter than 3x the
        # ring round it (1.5 to 3 degrees); its light is what the core has over the ring (the aureole stays in the sky)
        yy, xx = np.unravel_index(np.argmax(lum[:up]), lum[:up].shape)
        peak = float(lum[yy, xx])
        rad = int(3.0 / 180 * H)
        y0, y1 = max(0, yy - rad), min(H, yy + rad + 1)
        xs = np.arange(xx - rad * 2, xx + rad * 2 + 1) % W
        gy = (np.arange(y0, y1) + 0.5 - (yy + 0.5)) / H * 180.0
        gx = (np.arange(xx - rad * 2, xx + rad * 2 + 1) - xx) / W * 360.0 * math.sin(theta[yy])
        dist = np.sqrt(gy[:, None] ** 2 + gx[None, :] ** 2)
        win = lum[y0:y1][:, xs]
        annulus = (dist > 1.5) & (dist <= 3.0)
        sub = img[y0:y1][:, xs]
        ringc = np.median(sub[annulus], axis=0)
        ringl = float(ringc @ np.array([0.2126, 0.7152, 0.0722], np.float32))
        core = (dist <= 1.5) & (win > 3.0 * ringl)
        e_sun = ((sub - ringc[None, None, :]) * core[..., None] * dOm[y0:y1, :, None]).sum(axis=(0, 1)) if core.any() else np.zeros(3)
        sub[core] = ringc
        img[y0:y1, xs] = sub
        # where the sun stands (the core's light-weighted centre)
        wts = (win * core).astype(np.float64)
        cy = float((wts.sum(axis=1) * np.arange(y0, y1)).sum() / max(wts.sum(), 1e-9)) + 0.5
        sel = np.arange(xx - rad * 2, xx + rad * 2 + 1)
        cx = float((wts.sum(axis=0) * sel).sum() / max(wts.sum(), 1e-9)) + 0.5
        el = 90.0 - cy / H * 180.0
        u = (cx % W) / W                                  # equirect u of the sun (0..1, three's equirect: u = atan(dz, dx) / 2pi + 0.5)
        # the sky's light on a level surface (sun removed) and straight up's radiance
        lumc = img @ np.array([0.2126, 0.7152, 0.0722], np.float32)
        cosz = np.cos(theta)[:up, None]
        e_sky = (img[:up] * (cosz * dOm[:up])[..., None]).sum(axis=(0, 1))
        # the background: rows to 6 degrees under the horizon, log-coded
        rows = up + int(6 / 180 * H)
        bg = img[:rows]
        s = float(np.median(lumc[:up]))
        M = float(np.percentile(bg.max(axis=2), 99.95))
        k = math.log2(1 + M / s)
        v = np.log2(1 + np.clip(bg, 0, M) / s) / k
        b8 = np.clip(v * 255 + 0.5, 0, 255).astype(np.uint8)
        fn = f'sky_{slot}.webp'
        nb = webp(b8, os.path.join(out, fn), 92)
        man['sky'][slot] = {
            'id': sid, 'file': fn, 'w': W, 'h': rows, 'hFull': H, 'bytes': nb, 's': s, 'k': k,
            'sunEl': round(el, 3), 'sunU': round(u, 5), 'sunE': [round(float(x), 4) for x in e_sun],
            'skyE': [round(float(x), 4) for x in e_sky], 'zenith': [round(float(x), 5) for x in img[0].mean(axis=0)],
            'horizon': [round(float(x), 5) for x in img[up - 2].mean(axis=0)], 'peak': peak, 'corePx': int(core.sum()),
        }
        print(f'sky {slot} {sid}: sun el {el:.1f} u {u:.3f} E_sun {e_sun.round(2)} E_sky {e_sky.round(2)} ratio '
              f'{float(e_sun.mean() * max(math.sin(math.radians(el)), 0) / max(e_sky.mean(), 1e-6)):.2f} file {nb / 1e6:.2f} MB', flush=True)


def build_mdl(out, man):
    """gltfpack (the vendored node build) cannot write WebP, so the textures are made WebP here first (our own tool:
    PIL, at most 1024 px, colour q86, data q90), the glTF copied into a staging folder pointing at them (with
    EXT_texture_webp), and gltfpack then packs geometry (meshopt, quantized, optionally simplified) and embeds them."""
    os.makedirs(out, exist_ok=True)
    gp = os.path.join(ROOT, 'tools', 'vendor', 'gltfpack', 'cli.js')
    stage_root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '_stage')
    for mid, res, si in MODELS:
        sdir = os.path.join(SRC, 'polyhaven', mid)
        src = os.path.join(sdir, f'{mid}_{res}.gltf')
        g = json.load(open(src, encoding='utf-8'))
        stage = os.path.join(stage_root, mid)
        os.makedirs(os.path.join(stage, 'textures'), exist_ok=True)
        for im in g.get('images', []):
            uri = im['uri']
            base = os.path.splitext(os.path.basename(uri))[0]
            a = Image.open(os.path.join(sdir, uri))
            has_a = a.mode in ('RGBA', 'LA') or 'transparency' in a.info
            a = a.convert('RGBA' if has_a else 'RGB')
            if max(a.size) > 1024:
                k = 1024 / max(a.size)
                a = a.resize((max(1, round(a.size[0] * k)), max(1, round(a.size[1] * k))), Image.LANCZOS)
            q = 86 if 'diff' in base or 'col' in base else 90
            a.save(os.path.join(stage, 'textures', base + '.webp'), 'WEBP', quality=q, method=6)
            im['uri'] = 'textures/' + base + '.webp'
            im['mimeType'] = 'image/webp'
        for t in g.get('textures', []):
            if 'source' in t:
                t.setdefault('extensions', {})['EXT_texture_webp'] = {'source': t.pop('source')}
        for k in ('extensionsUsed', 'extensionsRequired'):
            g[k] = sorted(set(g.get(k, []) + ['EXT_texture_webp']))
        for b in g.get('buffers', []):
            shutil.copyfile(os.path.join(sdir, b['uri']), os.path.join(stage, b['uri']))
        sg = os.path.join(stage, f'{mid}.gltf')
        json.dump(g, open(sg, 'w', encoding='utf-8'))
        dst = os.path.join(out, f'{mid}.glb')
        cmd = ['node', gp, '-i', sg, '-o', dst, '-cc']
        if si < 1:
            cmd += ['-si', str(si), '-sa']
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=900)
        if r.returncode != 0 or not os.path.exists(dst):
            print(f'mdl {mid}: gltfpack failed {r.stderr[-400:]}', flush=True)
            continue
        man['mdl'][mid] = {'file': f'{mid}.glb', 'bytes': os.path.getsize(dst), 'si': si}
        print(f'mdl {mid}: {os.path.getsize(dst) / 1e6:.2f} MB', flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', default='tex,sky,mdl')
    a = ap.parse_args()
    mp = os.path.join(PACK, 'pack.json')
    man = json.load(open(mp, encoding='utf-8')) if os.path.exists(mp) else {}
    for k in ('tex', 'sky', 'mdl'):
        man.setdefault(k, {})
    only = set(a.only.split(','))
    if 'tex' in only:
        build_tex(os.path.join(PACK, 'tex'), man)
    if 'sky' in only:
        build_sky(os.path.join(PACK, 'sky'), man)
    if 'mdl' in only:
        build_mdl(os.path.join(PACK, 'mdl'), man)
    with open(mp, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(man, f, indent=1)
    tot = 0
    for dp, _, fs in os.walk(PACK):
        if '_src' in dp or '_build' in dp:
            continue
        tot += sum(os.path.getsize(os.path.join(dp, f)) for f in fs)
    print(f'PHOTO_PACK bytes={tot} ({tot / 1e6:.1f} MB)', flush=True)


if __name__ == '__main__':
    sys.exit(main())
