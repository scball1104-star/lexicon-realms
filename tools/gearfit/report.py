"""Gear fit report: one audit JSON (tools/gearfit/audit.py) as a ranked table, or two side by side (before, after).

    python tools/gearfit/report.py D:/LQOnline/roadmap/notes/gearfit/before.json [after.json]
Rows: each build x held thing, worst grip gap over its clips (mm) and the clip, worst angle; cape rows by build.
"""
import json, sys

BUILD = ['Slim', 'Fit', 'Strong', 'Stout']
HEIGHT = ['Short', 'Shorter', 'Middling', 'Taller', 'Tall']


def who(spec):
    if 'npc' in spec:
        return f"npc {spec['npc']}"
    s = f"{spec['cls']} look{spec['look']} {BUILD[spec['build']]} {HEIGHT[spec['height']]}"
    if spec.get('legend'):
        s += ' ' + ','.join(spec['legend'])
    return s


def table(path):
    rows = json.load(open(path))
    grip, cape = {}, {}
    for r in rows:
        w = who(r['spec'])
        for c in r['clips']:
            for k, g in c.get('grip', {}).items():
                key = (w, k.split(':')[0])
                cur = grip.get(key)
                if not cur or g['gapMax'] > cur['gap']:
                    grip[key] = {'gap': g['gapMax'], 'clip': c['clip'], 'ang': g['angMax'], 'mean': g['gapMm']}
            if c.get('capeChecked'):
                cur = cape.get(w)
                if not cur or c['capePoke'] > cur['poke']:
                    cape[w] = {'poke': c['capePoke'], 'clip': c['clip'], 'worst': c['capeWorst'], 'of': c['capeChecked']}
    return grip, cape


def main():
    a = table(sys.argv[1])
    b = table(sys.argv[2]) if len(sys.argv) > 2 else None
    print('GRIP (worst gap mm from the curled fingers centre to the held thing; worst angle to the knuckle line)')
    for key, g in sorted(a[0].items(), key=lambda kv: -kv[1]['gap']):
        line = f"  {key[0]:<46} {key[1]:<11} {g['gap']:6.1f} mm {g['ang']:4.0f} deg  {g['clip']}"
        if b and key in b[0]:
            h = b[0][key]
            line += f"   -> {h['gap']:6.1f} mm {h['ang']:4.0f} deg  {h['clip']}"
        print(line)
    print('CAPE (trunk and thigh vertices standing out through the cape by more than 8 mm, worst clip)')
    for w, c in sorted(a[1].items(), key=lambda kv: -kv[1]['poke']):
        line = f"  {w:<46} {c['poke']:5d} of {c['of']:5d}  worst {c['worst']:6.1f} mm  {c['clip']}"
        if b and w in b[1]:
            h = b[1][w]
            line += f"   -> {h['poke']:5d}  worst {h['worst']:6.1f} mm  {h['clip']}"
        print(line)


if __name__ == '__main__':
    main()
