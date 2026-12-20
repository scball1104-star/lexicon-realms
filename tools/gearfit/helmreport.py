"""Helm fit report (helmfit, 2026-12-20): ranks the rows of two helmfit.py runs, worst first, and sums them by style and
body. Repeatable:

    python tools/gearfit/helmreport.py D:/LQOnline/roadmap/notes/helmfit/before.json D:/LQOnline/roadmap/notes/helmfit/after.json

Per row: worst poke (mm a head vertex lies outside the steel, any clip), crown gap (mean mm from the head's top to the
dome, idle), brim (mm the first steel above the eye stands over it, idle), eyes (open, slit or steel straight ahead).
Misfit = the larger of the worst poke and the crown gap. Classes that can wear a helm in game (plate and mail: warden,
wayfinder) are summed apart from the rest (any style forced on any class, for the audit).
Prints HELMREPORT_DONE: before_worst=<mm> after_worst=<mm> worn_before=<mm> worn_after=<mm> blind_before=<n> blind_after=<n>.
"""
import json, sys

WORN = ('warden', 'wayfinder')


def rows(path):
    out = {}
    for r in json.load(open(path)):
        idle = r['clips']['Idle_Loop']
        pk = max(c['poke_mm'] for c in r['clips'].values())
        clip = max(r['clips'].items(), key=lambda kv: kv[1]['poke_mm'])[0] if pk else ''
        crown = idle['gap'].get('crown', {}).get('mean', 0)
        eyes = [e['ahead'] for e in idle['eyes']]
        brim = idle['eyes'][0]['brimMm'] if idle['eyes'] else None
        out[r['label']] = {'poke': pk, 'clip': clip, 'crown': crown, 'temple': idle['gap'].get('temple', {}).get('mean'), 'brow': idle['gap'].get('brow', {}).get('mean'),
                           'brim': brim, 'eyes': eyes, 'misfit': max(pk, crown), 'cls': r['spec'].get('cls', 'npc'), 'style': r['spec'].get('helm', 'npc'), 'base': r['spec'].get('base')}
    return out


def main():
    b, a = rows(sys.argv[1]), rows(sys.argv[2])
    keys = sorted(b, key=lambda k: -b[k]['misfit'])
    print('Ranked by misfit before (mm), worst first: label | before poke/crown/brim/eyes | after poke/crown/brim/eyes')
    for k in keys[:30]:
        x, y = b[k], a.get(k, {})
        print(f"{k:42s} | {x['poke']:5.1f} {x['crown']:5.1f} {str(x['brim']):>5} {'/'.join(x['eyes']):11s} | {y.get('poke', 0):5.1f} {y.get('crown', 0):5.1f} {str(y.get('brim')):>5} {'/'.join(y.get('eyes', []))}")
    print('\nBy style and body (mean over classes and builds): before -> after')
    for st in ['nasal', 'great', 'sallet', 'crested', 'horned', 'npc']:
        for base in ['male', 'female', None]:
            ks = [k for k in b if b[k]['style'] == st and b[k]['base'] == base]
            if not ks:
                continue
            m = lambda d, f: sum(d[k][f] or 0 for k in ks) / len(ks)
            mx = lambda d, f: max(d[k][f] or 0 for k in ks)
            print(f"{st:8s} {str(base):6s} n={len(ks):2d}  crown {m(b, 'crown'):5.1f} -> {m(a, 'crown'):5.1f}  temple {m(b, 'temple'):5.1f} -> {m(a, 'temple'):5.1f}  brow {m(b, 'brow'):5.1f} -> {m(a, 'brow'):5.1f}"
                  f"  brim {m(b, 'brim'):5.1f} -> {m(a, 'brim'):5.1f}  worst poke {mx(b, 'poke'):5.1f} -> {mx(a, 'poke'):5.1f}")
    bw, aw = max(v['misfit'] for v in b.values()), max(v['misfit'] for v in a.values())
    wb = max(v['misfit'] for v in b.values() if v['cls'] in WORN)
    wa = max(v['misfit'] for v in a.values() if v['cls'] in WORN)
    blind = lambda d: sum(1 for v in d.values() if 'steel' in v['eyes'])
    print(f'\nHELMREPORT_DONE: before_worst={bw:.1f} after_worst={aw:.1f} worn_before={wb:.1f} worn_after={wa:.1f} blind_before={blind(b)} blind_after={blind(a)}')


if __name__ == '__main__':
    main()
