"""Body-fit check (bodyfit, 2026-12-21): how deep each held thing goes into the hero's own body, per class, body and clip.

    python tools/gearfit/pen.py --port 9228 --out before.json
    python tools/gearfit/pen.py --compare before.json after.json
Prints PEN_DONE: rows= worst_mm= sum_mm= errors=.
"""
import argparse, json, os, threading
from playwright.sync_api import sync_playwright

GPU = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']
C = {
    'warden': 'Sword_Idle LR_Sword_Ready Walk_Loop Jog_Fwd_Loop LR_Sword_Slash LR_Shield_Bash LR_Shield_Sweep LR_Shield_Overhead LR_Hit_Front',
    'mender': 'Idle_Torch_Loop Walk_Loop Jog_Fwd_Loop LR_Staff_Charge LR_Staff_Channel LR_Staff_Big LR_Staff_Quick LR_Hit_Front LR_Staff_Strike',
    'scribe': 'Idle_Loop Spell_Simple_Idle_Loop Walk_Loop Jog_Fwd_Loop LR_Book_Charge LR_Book_Channel LR_Book_Big LR_Book_Quick LR_Hit_Front LR_Quill_Slash',
    'wayfinder': 'Idle_Loop LR_Bow_Ready Walk_Loop Jog_Fwd_Loop LR_Bow_Draw LR_Bow_Release LR_Bow_Shot LR_Hit_Front',
    'inkblade': 'Idle_Loop LR_Dual_Idle Crouch_Idle_Loop Walk_Loop Jog_Fwd_Loop LR_Dagger_Combo1 LR_Dagger_Combo2 LR_Dagger_Combo3 LR_Dagger_Stab LR_Hit_Front',
    # fit3: the Warden with Greatblade (greatbag: any sword in both hands, no shield), its idle, walk, run and the two-hand cuts
    'warden2h': 'Sword_Idle LR_Sword_Ready Walk_Loop Jog_Fwd_Loop LR_Sword_Slash LR_TwoHand_Sweep LR_TwoHand_Overhead LR_Hit_Front',
}
BUILDS = [(0, 1), (1, 1), (0, 3), (1, 3)]   # (look, build): both bodies, Fit and Stout (--builds all: Slim and Strong too)


def compare(b, a):
    B, A = json.load(open(b)), json.load(open(a))
    print(f"{'class':10} {'held on':11} {'clip':24} before  after   (worst of both bodies and builds, mm)")
    rows = []
    for k in B:
        cls, clip, bone = k.split('|')
        if bone in ('capeN', 'gripFree'):
            continue
        rows.append((max(B[k]), max(A.get(k, [0])), cls, bone, clip))
    for r in sorted(rows, reverse=True):
        print(f'{r[2]:10} {r[3]:11} {r[4]:24} {r[0]:6.1f} {r[1]:6.1f}')
    for cls in C:
        q = [r for r in rows if r[2] == cls and r[3] not in ('cape', 'grip_l2h')]
        if not q:
            continue
        print(f'SUM {cls:10} worst {max(r[0] for r in q):.1f} -> {max(r[1] for r in q):.1f}   sum {sum(r[0] for r in q):.0f} -> {sum(r[1] for r in q):.0f}   over 20 mm {sum(r[0] > 20 for r in q)} -> {sum(r[1] > 20 for r in q)} of {len(q)}')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=9228)
    ap.add_argument('--out', default='pen.json')
    ap.add_argument('--cls', default=','.join(C))
    ap.add_argument('--verbose', action='store_true')
    ap.add_argument('--compare', nargs=2)
    ap.add_argument('--base', default='', help='a copy of an older tree under the served root, e.g. _head/')
    ap.add_argument('--timeout', type=int, default=580)
    ap.add_argument('--cape', action='store_true', help='fit3: also the body through the cape, per clip')
    ap.add_argument('--builds', default='fs', help='fs: Fit and Stout (default); all: Slim, Fit, Strong, Stout')
    a = ap.parse_args()
    if a.compare:
        return compare(*a.compare)
    threading.Timer(a.timeout, lambda: (print('PEN_DONE: error (timeout)', flush=True), os._exit(2))).start()
    out, errs = {}, []
    with sync_playwright() as pw:
        br = pw.chromium.launch(args=GPU)
        try:
            page = br.new_page(viewport={'width': 64, 'height': 64})
            page.on('pageerror', lambda e: errs.append(str(e)))
            page.goto(f'http://localhost:{a.port}/{a.base}tools/gearfit/gearfit.html', timeout=60000)
            page.wait_for_function('window.__ready === true', timeout=60000)
            for cls in a.cls.split(','):
                for look, build in (BUILDS if a.builds == 'fs' else [(lk, b) for lk in (0, 1) for b in (0, 1, 2, 3)]):
                    page.evaluate('(s) => window.__build(s)', dict(cls=cls.replace('2h', ''), two=cls.endswith('2h'), look=look, build=build, tier='band3', cape=a.cape))
                    for r in page.evaluate('(o) => window.__pen(o)', dict(clips=C[cls].split(), samples=6, cape=a.cape)) or []:
                        if r.get('missing'):
                            errs.append('missing ' + r['clip']); continue
                        for bone, p in r['pen'].items():
                            out.setdefault(f"{cls}|{r['clip']}|{bone}", []).append(p['max'])
                            if bone == 'cape':
                                out.setdefault(f"{cls}|{r['clip']}|capeN", []).append(p.get('poke', 0))
                            if bone == 'grip_l2h':
                                out.setdefault(f"{cls}|{r['clip']}|gripFree", []).append(p.get('free', 0))
                            if p['max'] > 12 and a.verbose: print(cls, look, build, r['clip'], bone, p['max'], p.get('at'))
        finally:
            br.close()
    json.dump(out, open(a.out, 'w'), indent=0)
    w = [max(v) for k, v in out.items() if not k.endswith(('capeN', 'gripFree'))]
    print(f'PEN_DONE: rows={len(w)} worst_mm={max(w or [0])} sum_mm={sum(w):.0f} errors={len(errs)} {errs[:3]}', flush=True)
    os._exit(0)


if __name__ == '__main__':
    main()
