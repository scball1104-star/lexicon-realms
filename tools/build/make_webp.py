"""WebP copies of the 3D textures for the site build (load lane, 2026-11-28).

    python tools/build/make_webp.py [--check]

For each assets3d/tex/*.jpg and *.png it writes assets3d/_build/tex_webp/<stem>.webp (Pillow, quality 90, method 6; a png's
alpha is kept lossless) and assets3d/_build/tex_webp/index.json: { "<file>": { "src": <sha1 of the source>, "webp": "<stem>.webp",
"bytes": [<source bytes>, <webp bytes>] } }. A texture whose WebP is not at least 10% smaller gets no copy.

The site build (tools/build/build_site.mjs) ships a copy only while its "src" hash still matches the texture on disk, so
a re-exported texture falls back to the original file (and the build says so) until this is run again. The dev site
never reads these files. GitHub Pages runs no Python: that is why the copies are checked in instead of made in CI.

--check: write nothing; exit 1 when any copy is stale or missing (prints the names).
Prints MAKE_WEBP_DONE: textures=<n> copies=<n> bytes=<src>-><webp> stale=<n> (machine-read sentinel).
"""
import argparse, hashlib, io, json, os, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
TEX = os.path.join(ROOT, 'assets3d', 'tex')
OUT = os.path.join(ROOT, 'assets3d', '_build', 'tex_webp')
QUALITY = 90


def sha1(path):
    return hashlib.sha1(open(path, 'rb').read()).hexdigest()


def encode(path):
    from PIL import Image
    im = Image.open(path)
    o = io.BytesIO()
    if im.mode in ('RGBA', 'LA', 'P'):
        im = im.convert('RGBA')
        im.save(o, 'WEBP', quality=QUALITY, alpha_quality=100, method=6)
    else:
        im.convert('RGB').save(o, 'WEBP', quality=QUALITY, method=6)
    return o.getvalue()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--check', action='store_true')
    a = ap.parse_args()
    idx_path = os.path.join(OUT, 'index.json')
    old = json.load(open(idx_path, encoding='utf-8')) if os.path.exists(idx_path) else {}
    names = sorted(n for n in os.listdir(TEX) if n.lower().endswith(('.jpg', '.jpeg', '.png')))
    stems = [os.path.splitext(n)[0] for n in names]
    if len(set(stems)) != len(stems):
        raise SystemExit('two textures share a stem; their WebP copies would collide')
    idx, stale, src_b, out_b = {}, [], 0, 0
    for n in names:
        p = os.path.join(TEX, n)
        h = sha1(p)
        e = old.get(n)
        if e and e.get('src') == h and (e.get('webp') is None or os.path.exists(os.path.join(OUT, e['webp']))):
            idx[n] = e
        elif a.check:
            stale.append(n)
            continue
        else:
            data = encode(p)
            size = os.path.getsize(p)
            if len(data) <= size * 0.9:
                w = os.path.splitext(n)[0] + '.webp'
                os.makedirs(OUT, exist_ok=True)
                open(os.path.join(OUT, w), 'wb').write(data)
                idx[n] = {'src': h, 'webp': w, 'bytes': [size, len(data)]}
            else:
                idx[n] = {'src': h, 'webp': None, 'bytes': [size, size]}
        if idx[n].get('webp'):
            src_b += idx[n]['bytes'][0]
            out_b += idx[n]['bytes'][1]
    if not a.check:
        # copies of textures that are gone
        keep = {e['webp'] for e in idx.values() if e.get('webp')}
        for f in os.listdir(OUT):
            if f.endswith('.webp') and f not in keep:
                os.remove(os.path.join(OUT, f))
        with open(idx_path, 'w', encoding='utf-8', newline='\n') as f:
            json.dump(idx, f, indent=1, sort_keys=True)
            f.write('\n')
    for n in stale:
        print(f'stale: {n}')
    copies = sum(1 for e in idx.values() if e.get('webp'))
    print(f'MAKE_WEBP_DONE: textures={len(names)} copies={copies} bytes={src_b}->{out_b} stale={len(stale)}')
    sys.exit(1 if stale else 0)


if __name__ == '__main__':
    main()
