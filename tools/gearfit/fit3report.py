"""fit3 helm table (fit3, 2026-12-23): one helmfit.py JSON ranked worst first, or two side by side.

    python tools/gearfit/fit3report.py <helm.json> [<after.json>]

Per row: worst poke (mm a head vertex lies outside the shell, any clip, with the clip), crown, temple and brow gaps
(idle means, mm), the band's stand-off off the steel (mm, worst clip) and the eyes. Misfit = the larger of the worst
poke and the crown and temple gaps. Prints FIT3REPORT_DONE: rows=<n> worst=<mm> [after_worst=<mm>].
"""
import json, sys


def rows(path):
    out = {}
    for r in json.load(open(path)):
        c = r['clips']
        idle = c['Idle_Loop']
        pk = max(x['poke_mm'] for x in c.values())
        clip = max(c.items(), key=lambda kv: kv[1]['poke_mm'])[0] if pk else ''
        g = idle['gap']
        crown, temple, brow = (g.get(k, {}).get('mean') or 0 for k in ('crown', 'temple', 'brow'))
        band = max([x.get('band') or 0 for x in c.values()] or [0])
        sp = r['spec']
        kind = 'npc' if sp.get('npc') else (sp.get('legend') or [sp.get('helm')])[0]
        eyes = '/'.join(e['ahead'] for e in idle['eyes'] or [])
        out[r['label']] = dict(poke=pk, clip=clip, crown=crown, temple=temple, brow=brow, band=band, eyes=eyes, kind=kind, cls=sp.get('cls', 'npc'),
                               misfit=max(pk, crown, temple))
    return out


def main():
    b = rows(sys.argv[1])
    a = rows(sys.argv[2]) if len(sys.argv) > 2 else None
    ks = sorted(b, key=lambda k: -b[k]['misfit'])
    f = lambda x: f"{x['poke']:5.1f} {x['clip'][:20]:20s} c{x['crown']:5.1f} t{x['temple']:5.1f} b{x['brow']:5.1f} band{x['band']:5.1f} {x['eyes']}"
    for k in ks[:60]:
        print(f"{k:44s} {f(b[k])}" + (f"  ->  {f(a[k])}" if a and k in a else ''))
    print('\nby kind (max poke, mean crown / temple / brow, max band):')
    for kind in sorted({v['kind'] for v in b.values()}):
        for d, tag in ((b, 'before'), (a, 'after')):
            if not d:
                continue
            q = [v for v in d.values() if v['kind'] == kind]
            if not q:
                continue
            m = lambda fld: sum(v[fld] for v in q) / len(q)
            print(f"  {kind:16s} {tag:6s} n={len(q):3d} poke {max(v['poke'] for v in q):5.1f}  crown {m('crown'):5.1f}  temple {m('temple'):5.1f} (max {max(v['temple'] for v in q):5.1f})  brow {m('brow'):5.1f}  band {max(v['band'] for v in q):5.1f}")
    print(f"FIT3REPORT_DONE: rows={len(b)} worst={max(v['misfit'] for v in b.values()):.1f}" + (f" after_worst={max(v['misfit'] for v in a.values()):.1f}" if a else ''))


if __name__ == '__main__':
    main()
