# tune1 2026-12-02: before/after tables for the balance loop (plan section 6). Reads the band runs written by
# qa/rc/bandrun.mjs (tagged: b4045 = live rows, a4045r60 = the candidate xpRate row, b3840 / a3840kt = the Terrace quest
# re-level) and prints per-run and per-tag minutes against PROGRESSION.md section 1. Python, so it never adds a node process.
#   python qa/rc/tune1_summary.py [runs dir]
import json, os, re, sys, statistics as st

RUNS = sys.argv[1] if len(sys.argv) > 1 else 'D:/LQOnline/rc/tune1/runs'
HERE = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(HERE, '..', '..', 'src', 'data', 'progression.js'), encoding='utf-8').read()
XP_AT = [int(x) for x in re.search(r'xpAtLevel:\s*\[([^\]]*)\]', src).group(1).replace('\n', ' ').split(',') if x.strip()]
EARLY = [0, 5, 7, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]


def target(L):
    """PROGRESSION.md section 1: minutes in level L."""
    if L < 14: return EARLY[L]
    if L < 30: return 20 + (L - 14)
    return 36 + 0.8 * (L - 30)


def band_target(a, b):
    return sum(target(L) for L in range(a, b))


def load():
    out = []
    for f in sorted(os.listdir(RUNS)):
        if not f.endswith('.json'): continue
        try: r = json.load(open(os.path.join(RUNS, f), encoding='utf-8'))
        except Exception: continue
        r['file'] = f[:-5]
        r['tag'] = f.split('_')[0]
        out.append(r)
    return out


def band(r):
    rc = r['rc']; a, b = rc['from'], rc['to']
    lm = {int(k): v for k, v in (r.get('levelMin') or {}).items()}
    end = rc['endLevel']
    if end >= b and b in lm: return lm[b], False, 1.0
    got = XP_AT[end] + (rc.get('endXp') or 0) - XP_AT[a]
    frac = got / (XP_AT[b] - XP_AT[a])
    return r['endMin'], True, frac


def per_level(r):
    lm = {int(k): v for k, v in (r.get('levelMin') or {}).items()}
    a, b = r['rc']['from'], r['rc']['to']
    lm[a] = 0.0
    out = {}
    for L in range(a, b):
        if L in lm and L + 1 in lm: out[L] = lm[L + 1] - lm[L]
        elif L in lm and r['rc']['endLevel'] == L: out[L] = None   # still in it at the end
    return out


def lf_done(r):
    return sum(1 for q, s in (r.get('quests') or {}).items() if q.startswith('lf_') and s.get('done') is not None)


def kt_done(r):
    return sum(1 for q, s in (r.get('quests') or {}).items() if q.startswith('kt_') and s.get('done') is not None)


def main():
    runs = load()
    tags = {}
    print('| run | seed | levels | minutes | x target | per level (min) | XP quest/bounty/kill | Lampfall q | Terrace q | deaths | end |')
    print('|---|---|---|---|---|---|---|---|---|---|---|')
    for r in runs:
        rc = r['rc']; a, b = rc['from'], rc['to']
        m, capped, frac = band(r)
        T = band_target(a, b)
        x = r['counters'].get('xpBy') or {}
        tot = sum(x.values()) or 1
        pl = per_level(r)
        pls = ' / '.join(f'{L}: ' + (f'{v:.1f}' if v is not None else f'>{r["endMin"] - (r.get("levelMin") or {}).get(str(L), 0):.0f}') for L, v in pl.items())
        if capped:
            proj = m / frac if frac > 0 else float('inf')
            mins = f'>{m:.0f} (cap, {frac * 100:.0f}% of the band XP; proj {proj:.0f})'
            ratio = f'{proj / T:.2f}x proj'
        else:
            mins = f'{m:.1f}'; ratio = f'{m / T:.2f}x'
        part = ' PARTIAL' if r.get('partial') else ''
        print(f"| {r['file']} | {rc['seed']} | {a}-{b} | {mins} | {ratio} | {pls} | {x.get('quest', 0) / tot:.0%}/{x.get('bounty', 0) / tot:.0%}/{x.get('kill', 0) / tot:.0%} | {lf_done(r)} | {kt_done(r)} | {len(r['deaths'])} | L{rc['endLevel']} {r['reason']}{part} |")
        key = (r['tag'], a, b)
        tags.setdefault(key, []).append((rc['cls'], rc['seed'], m, capped, frac, pl, bool(r.get('partial'))))
    print()
    print('| tag | band | target | class | runs (seeds) | minutes each | mean | x target | level ' + ' | level '.join([]) + ' |')
    print('|---|---|---|---|---|---|---|---|---|')
    for (tag, a, b), rows in sorted(tags.items()):
        T = band_target(a, b)
        bycls = {}
        for row in rows: bycls.setdefault(row[0], []).append(row)
        for cls, rs in sorted(bycls.items()):
            rs = [x for x in rs if not x[6]]
            if not rs: continue
            vals = [x[2] if not x[3] else x[2] / x[4] for x in rs]
            each = ', '.join((f'{x[2]:.0f}' if not x[3] else f'>{x[2]:.0f} (proj {x[2] / x[4]:.0f})') + f' s{x[1]}' for x in rs)
            mean = st.mean(vals)
            lv = {}
            for x in rs:
                for L, v in x[5].items():
                    if v is not None: lv.setdefault(L, []).append(v)
            lvs = '; '.join(f'L{L} {st.mean(v):.0f}' for L, v in sorted(lv.items()))
            print(f'| {tag} | {a}-{b} | {T:.0f} | {cls} | {len(rs)} ({",".join(str(x[1]) for x in rs)}) | {each} | {mean:.0f} | {mean / T:.2f}x | {lvs} |')


if __name__ == '__main__':
    main()
