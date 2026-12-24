"""Before and after frame strips, one above the other (tools/animpolish/strips.py output).

    python tools/animpolish/compare_strips.py --before <dir> --after <dir> --out <dir> [--only run,start,stop]

For every <body>_<segment>.png in both folders: a sheet with a BEFORE label over the before strip and AFTER over the
after strip, written to --out/<body>_<segment>.png. Prints COMPARE_DONE: sheets=<n>.
"""
import argparse, os
from PIL import Image, ImageDraw


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--before', required=True)
    ap.add_argument('--after', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--only', default='')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    only = [x for x in a.only.split(',') if x]
    n = 0
    for f in sorted(os.listdir(a.after)):
        if not f.endswith('.png') or not os.path.exists(os.path.join(a.before, f)):
            continue
        seg = f[:-4].split('_', 1)[1] if '_' in f else f
        if only and not any(seg.startswith(o) for o in only):
            continue
        b, c = Image.open(os.path.join(a.before, f)).convert('RGB'), Image.open(os.path.join(a.after, f)).convert('RGB')
        w = max(b.width, c.width)
        lab = 22
        sheet = Image.new('RGB', (w, b.height + c.height + lab * 2), (16, 12, 24))
        d = ImageDraw.Draw(sheet)
        d.text((6, 4), f'BEFORE  {f[:-4]}', fill=(230, 200, 140))
        sheet.paste(b, (0, lab))
        d.text((6, lab + b.height + 4), 'AFTER', fill=(150, 230, 160))
        sheet.paste(c, (0, lab * 2 + b.height))
        sheet.save(os.path.join(a.out, f))
        n += 1
    print(f'COMPARE_DONE: sheets={n}')


if __name__ == '__main__':
    main()
