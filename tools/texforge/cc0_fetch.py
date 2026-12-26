"""Fetch the scanned CC0 texture sets listed in tools/texforge/cc0_sets.json from Poly Haven (lane gfxmat, 2026-12-24).

    python tools/texforge/cc0_fetch.py            dry run: reads Poly Haven's file list (metadata only) and prints every
                                                  file it would download, its URL and size, and the total. Writes nothing.
    python tools/texforge/cc0_fetch.py --list     the same as a hand-over list: URL, target path under assets3d/tex_hd/cc0/,
                                                  bytes (the coordinator downloads under Scott's in-chat OK, 2026-12-24)
    python tools/texforge/cc0_fetch.py --go       downloads them (only in the session that holds Scott's yes for downloads)

Rules it keeps (GFX_BRIEF.md, "Scott OK'd free CC0 downloads"):
  * polyhaven.com only (the file host dl.polyhaven.org), CC0 assets, IMAGE FILES ONLY: each URL must end .jpg or .png, the
    response must say image/*, and the first bytes must be a JPEG or PNG signature, or the file is deleted and the run fails.
    No .blend, .gltf, .mtlx, zips or scripts are ever requested; nothing downloaded is run, imported or opened as code.
  * each asset goes into its own NEW, empty folder: <cache>/<asset>/ (default qa/out/gfxmat/cc0_src, gitignored, so the
    2K originals never ship); `texforge.py cc0` then packs them as WebP into assets3d/tex_hd/cc0/polyhaven/<asset>/.
  * bounded: 60 s a request, 40 MB a file cap, 400 MB a run cap.
Maps fetched per asset (2K JPG for sets that ship 2K, else 1K JPG): Diffuse, nor_gl (OpenGL normal, our convention), arm (R AO, G roughness, B metal: our ORM
order), and Displacement where the set keeps a height map. Last line: CC0_FETCH: files=<n> bytes=<n> go=<0|1> ok=<0|1>
"""
import argparse, json, os, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
API = 'https://api.polyhaven.com'
HOSTS = ('https://dl.polyhaven.org/',)
UA = {'User-Agent': 'texture-pack-builder'}
FILE_CAP = 40 * 2 ** 20
RUN_CAP = 400 * 2 ** 20


def get_json(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return json.loads(r.read().decode('utf-8'))


def plan(cfg):
    out = []
    info = get_json(f'{API}/assets?t=textures')
    for name, s in cfg['sets'].items():
        a = s['asset']
        meta = info.get(a)
        if not meta:
            raise SystemExit(f'{a}: not a Poly Haven texture')
        files = get_json(f'{API}/files/{a}')
        res = '2k' if 2048 in s.get('ship', [1024]) else '1k'
        maps = ['Diffuse', 'nor_gl', 'arm'] + (['Displacement'] if s.get('h') else [])
        for m in maps:
            f = files.get(m, {}).get(res, {}).get('jpg')
            if not f:
                raise SystemExit(f'{a}: no {m} {res} jpg')
            if not f['url'].startswith(HOSTS) or not f['url'].lower().endswith(('.jpg', '.png')):
                raise SystemExit(f'{a}: refused url {f["url"]}')
            out.append({'set': name, 'asset': a, 'map': m, 'url': f['url'], 'size': f['size'],
                        'dimensions_mm': meta.get('dimensions'), 'authors': list((meta.get('authors') or {}).keys())})
    return out


def fetch(item, folder):
    dst = os.path.join(folder, os.path.basename(item['url']))
    req = urllib.request.Request(item['url'], headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        ctype = r.headers.get('Content-Type', '')
        if not ctype.startswith('image/'):
            raise RuntimeError(f'{item["url"]}: content-type {ctype!r}, not an image')
        data = r.read(FILE_CAP + 1)
    if len(data) > FILE_CAP:
        raise RuntimeError(f'{item["url"]}: over the {FILE_CAP} byte cap')
    if not (data[:3] == b'\xff\xd8\xff' or data[:8] == b'\x89PNG\r\n\x1a\n'):
        raise RuntimeError(f'{item["url"]}: not a JPEG or PNG')
    with open(dst, 'wb') as f:
        f.write(data)
    return len(data)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--go', action='store_true', help='download (default: dry run, metadata only)')
    ap.add_argument('--list', action='store_true', help='print the hand-over list (URL, target path, bytes) and stop')
    ap.add_argument('--cache', default=os.path.join(ROOT, 'qa', 'out', 'gfxmat', 'cc0_src'))
    ap.add_argument('--sets', default='', help='comma list of set names (default: all in cc0_sets.json)')
    a = ap.parse_args()
    cfg = json.load(open(os.path.join(HERE, 'cc0_sets.json'), encoding='utf-8'))
    if a.sets:
        cfg['sets'] = {k: v for k, v in cfg['sets'].items() if k in a.sets.split(',')}
    items = plan(cfg)
    total = sum(i['size'] for i in items)
    if a.list:
        tgt = os.path.join(ROOT, 'assets3d', 'tex_hd', 'cc0', 'polyhaven').replace(os.sep, '/')
        for i in items:
            print(f'{i["url"]}  ->  {tgt}/{i["asset"]}/{os.path.basename(i["url"])}  ({i["size"]} bytes)')
        print(f'TOTAL {len(items)} files, {total} bytes')
        return 0
    for i in items:
        print(f'  {i["set"]:13s} {i["asset"]:24s} {i["map"]:13s} {i["size"] / 2 ** 20:6.2f} MB  {i["url"]}', flush=True)
    print(f'  total {len(items)} files, {total / 2 ** 20:.1f} MB to download (2K JPG originals; they stay out of the site)', flush=True)
    if total > RUN_CAP:
        print(f'CC0_FETCH: files={len(items)} bytes={total} go=0 ok=0 (over the run cap)')
        return 1
    if not a.go:
        print(f'CC0_FETCH: files={len(items)} bytes={total} go=0 ok=1')
        return 0
    got = 0
    for asset in sorted({i['asset'] for i in items}):
        folder = os.path.join(a.cache, asset)
        if os.path.isdir(folder) and os.listdir(folder):
            raise SystemExit(f'{folder}: not empty (each asset goes into its own new, empty folder); move it away first')
        os.makedirs(folder, exist_ok=True)
        for i in [x for x in items if x['asset'] == asset]:
            try:
                got += fetch(i, folder)
            except Exception as ex:  # noqa: BLE001
                print(f'  FAILED {i["url"]}: {ex}', flush=True)
                print(f'CC0_FETCH: files={len(items)} bytes={got} go=1 ok=0')
                return 1
        json.dump([x for x in items if x['asset'] == asset], open(os.path.join(folder, 'source.json'), 'w', encoding='utf-8', newline='\n'), indent=1)
        print(f'  {asset}: in', flush=True)
    print(f'CC0_FETCH: files={len(items)} bytes={got} go=1 ok=1')
    return 0


if __name__ == '__main__':
    sys.exit(main())
