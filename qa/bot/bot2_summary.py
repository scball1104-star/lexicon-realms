# bot2 2026-12-02: the before/after tables for the bot2 re-measure (qa/bot/bot2_queue.sh runs, qa/rc/bandrun.mjs files).
# Python so it never adds a node process to the shared PC. Reads run JSON files, prints markdown tables.
#   python qa/bot/bot2_summary.py            (defaults: D:/LQOnline/rc/bot2/runs, tune1 and rcbots runs for "before")
import json, glob, os, re, sys
from collections import defaultdict

BOT2 = 'D:/LQOnline/rc/bot2/runs'
TUNE1 = 'D:/LQOnline/rc/tune1/runs'
RCBOTS = 'D:/LQOnline/rc/runs'
XP = json.load(open('D:/LQOnline/rc/bot2/xp_to_next.json'))
TARGET = {(30, 35): 188, (40, 45): 228, (1, 20): 300}
CLASSES = ['warden', 'mender', 'scribe', 'wayfinder', 'inkblade']


def load(path):
    try:
        with open(path) as f:
            return json.load(f)
    except Exception:
        return None


def band_minutes(r):
    """minutes for the band; when capped, projected from the share of the band's XP done (Inference)."""
    rc = r['rc']
    frm, to = rc['from'], rc['to']
    if r['reason'] == 'level' and rc['endLevel'] >= to:
        return r['endMin'], False
    L = rc['endLevel']
    need = sum(XP[str(l)] if isinstance(XP, dict) else XP[l] for l in range(frm, to))
    done = sum(XP[str(l)] if isinstance(XP, dict) else XP[l] for l in range(frm, L)) + rc['endXp']
    if done <= 0:
        return None, True
    return r['endMin'] * need / done, True


def deaths_by_zone(r):
    zmin = r['counters'].get('zoneMin', {})
    d = defaultdict(int)
    for x in r['deaths']:
        d[x['zone'].split('#')[0]] += 1
    return d, {k.split('#')[0]: v for k, v in zmin.items()}


def row(r):
    m, proj = band_minutes(r)
    d, zm = deaths_by_zone(r)
    hrs = r['endMin'] / 60 if r['endMin'] else 0
    c = r['counters']
    return {
        'min': m, 'proj': proj, 'reached': r['rc']['endLevel'], 'end': r['endMin'], 'deaths': len(r['deaths']),
        'dph': len(r['deaths']) / hrs if hrs else 0,
        'mr': (d.get('millrace', 0), zm.get('millrace', 0)), 'lf': (d.get('lampfall', 0), zm.get('lampfall', 0)),
        'kt': (d.get('keepers_terrace', 0), zm.get('keepers_terrace', 0)),
        'gold': r['rc']['endGold'], 'stuck': len(r['stuck']),
        'navstuck': sum(1 for v in r['violations'] if v['kind'] == 'nav_stuck_repeat'),
        'mountUp': c.get('mountUp'), 'mountBuy': c.get('mountBuy'), 'backoff': c.get('backoff'), 'why': c.get('backoffWhy'),
        'areaLeft': c.get('areaLeft'), 'knot': c.get('knotReplan'), 'potions': c.get('potions', 0), 'bought': c.get('bought', {}),
        'restock': c.get('restock'), 'castFailRes': sum(v for k, v in c.get('castFail', {}).items() if k.endswith(':resource')),
        'spentBuy': r.get('goldBy', {}).get('spentBuy', 0),
        'ground': c.get('groundFix', {}), 'losFail': sum(v for k, v in c.get('castFail', {}).items() if k.endswith(':los')),
    }


def fmt_m(x):
    m, proj = x['min'], x['proj']
    if m is None:
        return 'n/a'
    return ('proj %d' % round(m)) if proj else '%d' % round(m)


def rate(pair):
    n, mins = pair
    return '%.1f (%d in %d min)' % (n / (mins / 60), n, mins) if mins >= 5 else '-'


def pooled(rows, key):
    n = sum(r[key][0] for r in rows)
    mins = sum(r[key][1] for r in rows)
    return rate((n, mins)) if mins else '-'


def runs(dirn, pat):
    out = {}
    for f in sorted(glob.glob(os.path.join(dirn, pat))):
        r = load(f)
        if r and r.get('rc') and not r.get('partial'):
            out[os.path.basename(f)] = row(r)
    return out


def band_table(title, frm, to, before_sets, after_pat, seeds):
    print('\n### ' + title + '\n')
    print('| class | before (min, seeds) | after (min, seeds) | before deaths/h | after deaths/h | after: backoffs, areas left, knot replans, potions drunk, rides |')
    print('|---|---|---|---|---|---|')
    allb, alla = [], []
    for cls in CLASSES:
        b = []
        for dirn, pat in before_sets:
            for s in seeds:
                b += list(runs(dirn, pat.format(cls=cls, frm=frm, to=to, s=s)).values())
        a = []
        for s in seeds:
            a += list(runs(BOT2, after_pat.format(cls=cls, frm=frm, to=to, s=s)).values())
        allb += b; alla += a
        bt = ' / '.join(fmt_m(x) for x in b) or '-'
        at = ' / '.join(fmt_m(x) for x in a) or '-'
        bd = ' / '.join('%.1f' % x['dph'] for x in b) or '-'
        ad = ' / '.join('%.1f' % x['dph'] for x in a) or '-'
        ex = ' / '.join('%s, %s, %s, %s, %s' % (x['backoff'], x['areaLeft'], x['knot'], x['potions'], x['mountUp']) for x in a) or '-'
        print('| %s | %s | %s | %s | %s | %s |' % (cls, bt, at, bd, ad, ex))
    return allb, alla


def main():
    # 30-35: before = the legacy bot on this tree (old_*), after = new_*
    b3, a3 = band_table('30 to 35 (target 188 min), band start at 30 (Millrace hub)', 30, 35,
                        [(BOT2, 'old_{cls}_*_{frm}-{to}_s{s}.json')], 'new_{cls}_*_{frm}-{to}_s{s}.json', [1, 2, 3])
    print('\nPooled Millrace deaths an hour: before %s, after %s. Keepers\' Terrace: before %s, after %s.' %
          (pooled(b3, 'mr'), pooled(a3, 'mr'), pooled(b3, 'kt'), pooled(a3, 'kt')))
    # 40-45: before = tune1 a4045r70 (the live xpRate, same tree), after = new_*
    b4, a4 = band_table('40 to 45 (target 228 min), band start at 40 (Lampfall hub)', 40, 45,
                        [(TUNE1, 'a4045r70_{cls}_*_{frm}-{to}_s{s}.json')], 'new_{cls}_*_{frm}-{to}_s{s}.json', [3, 4, 5])
    print('\nPooled Lampfall deaths an hour: before %s, after %s.' % (pooled(b4, 'lf'), pooled(a4, 'lf')))
    for cls in CLASSES:
        bb = [x for k, x in runs(TUNE1, 'a4045r70_%s_*_40-45_s*.json' % cls).items()]
        aa = [x for k, x in runs(BOT2, 'new_%s_*_40-45_s*.json' % cls).items()]
        if aa:
            print('- %s Lampfall deaths/h: before %s, after %s' % (cls, pooled(bb, 'lf'), pooled(aa, 'lf')))
    # gold at 20: before = rcbots *_1-20_s1 (older tree), after = new_*_1-20
    print('\n### Gold at level 20 (from scratch, seed 1)\n')
    print('| class | before: reached, min, gold | after: reached, min, gold | after: mounts bought, potions bought, gold spent at vendors |')
    print('|---|---|---|---|')
    for cls in CLASSES:
        b = list(runs(RCBOTS, '%s_*_1-20_s1.json' % cls).values())
        a = list(runs(BOT2, 'new_%s_*_1-20_s1.json' % cls).values())
        bt = ' / '.join('L%d, %s, %d' % (x['reached'], fmt_m(x), x['gold']) for x in b) or '-'
        at = ' / '.join('L%d, %s, %d' % (x['reached'], fmt_m(x), x['gold']) for x in a) or '-'
        ex = ' / '.join('%s, %s, %d' % (','.join('%s@L%s' % (k.replace('mount_', ''), v['level']) for k, v in (x['mountBuy'] or {}).items()) or 'none',
                                         sum(v for k, v in x['bought'].items() if 'potion' in k or 'ether' in k), abs(x['spentBuy'])) for x in a) or '-'
        print('| %s | %s | %s | %s |' % (cls, bt, at, ex))
    # every bot2 run, raw
    print('\n### Every bot2 run (raw)\n')
    print('| run | reached | end min | band min | deaths | d/h | stuck | nav_stuck_repeat | backoff (why) | areas left | knot replans | potions | rides | resource cast fails | los cast fails | ground points fixed |')
    print('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
    for k, x in runs(BOT2, '*.json').items():
        print('| %s | %d | %s | %s | %d | %.1f | %d | %d | %s %s | %s | %s | %s | %s | %d | %d | %s |' % (k.replace('.json', ''), x['reached'], x['end'], fmt_m(x), x['deaths'], x['dph'], x['stuck'], x['navstuck'],
              x['backoff'], json.dumps(x['why']), x['areaLeft'], x['knot'], x['potions'], x['mountUp'], x['castFailRes'], x['losFail'], json.dumps(x['ground'])))


if __name__ == '__main__':
    main()
