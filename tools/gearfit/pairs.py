"""Body-fit before/after pairs (bodyfit, 2026-12-21): one sheet per class from the sheets sheet.py made.

    python tools/gearfit/pairs.py --dir <folder holding before/ and after/>
Writes <dir>/pairs/<class>_before_after.png. Prints PAIRS_DONE: sheets=.
"""
import argparse, os
from PIL import Image, ImageDraw

W, H = 250, 340


def row(path, tag):
    im = Image.open(path)
    n = (im.width - 170) // W
    pick = [0, 2, 3, 4, 5] if n > 8 else [0, 1, 2, 3, 5]
    r = Image.new('RGB', (170 + W * 10, H))
    r.paste(im.crop((n * W, 20, n * W + 170, 20 + H)), (0, 0))
    for i, c in enumerate(pick):
        r.paste(im.crop((c * W, 20, c * W + W, 20 + H)), (170 + i * 2 * W, 0))
        r.paste(im.crop((c * W, 20 + 2 * H, c * W + W, 20 + 3 * H)), (170 + (i * 2 + 1) * W, 0))
    d = ImageDraw.Draw(r)
    d.rectangle((0, H - 18, 90, H), fill='#203020' if tag == 'after' else '#402020')
    d.text((4, H - 15), tag.upper(), fill='white')
    return r


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dir', required=True)
    a = ap.parse_args()
    out = os.path.join(a.dir, 'pairs')
    os.makedirs(out, exist_ok=True)
    k = 0
    for cls in ('warden', 'mender', 'scribe', 'wayfinder', 'inkblade'):
        rows = [row(os.path.join(a.dir, t, f'{cls}_{tier}_{base}_{t}.png'), t)
                for tier in ('starter', 'band3') for base in ('male', 'female') for t in ('before', 'after')]
        s = Image.new('RGB', (rows[0].width, H * len(rows)))
        for i, r in enumerate(rows):
            s.paste(r, (0, H * i))
        s.save(os.path.join(out, f'{cls}_before_after.png'))
        k += 1
    print(f'PAIRS_DONE: sheets={k}')


if __name__ == '__main__':
    main()
