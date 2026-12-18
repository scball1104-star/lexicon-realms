"""Gear fit audit (gearfit, 2026-12-17): does each weapon sit in the closed hand, and does the cape cover the back,
for every class, both bodies, the smallest and largest build and height, the legendaries with their own models and the
townsfolk who carry props. Repeatable overnight.

    python tools/gearfit/audit.py --port 9202                     the full table, JSON + text in D:/LQOnline/roadmap/notes/gearfit
    python tools/gearfit/audit.py --port 9202 --quick              one build per class (Fit, Middling)
    python tools/gearfit/audit.py --port 9202 --shots name ...     stills only (see SHOTS)

Needs a server on --port serving the worktree root (python tools/dev/serve.py --port 9202). Measures, per clip at
--samples evenly spaced frames: grip gap (mm from the centre of the curled fingers to the nearest surface of what the
hand holds; a held handle reads about its own radius, 10 to 25 mm), grip angle (degrees between the held thing's long
axis and the knuckle line; a fist round a handle reads under about 30), shield gap (mm between the forearm's flesh and
the shield's nearest surface), cape poke (body and clothing vertices behind the spine that stand out through the
cape by more than 8 mm). Prints GEARFIT_AUDIT_DONE: rows=<n> worst_grip_mm=<x> cape_poke=<n> errors=<n>.
"""
import argparse, json, os, sys, threading, time
from playwright.sync_api import sync_playwright

CLIPS = {
    'warden': ['Sword_Idle', 'Walk_Loop', 'Jog_Fwd_Loop', 'LR_Sword_Ready', 'LR_Sword_Slash', 'Sword_Attack', 'LR_Shield_Overhead', 'LR_Shield_Sweep', 'LR_Mount_Sit', 'LR_Sit_Ground', 'Death01'],
    'mender': ['Idle_Torch_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'LR_Staff_Charge', 'LR_Staff_Big', 'LR_Staff_Quick', 'LR_Mount_Sit', 'LR_Sit_Ground', 'Death01'],
    'scribe': ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Spell_Simple_Idle_Loop', 'LR_Book_Charge', 'LR_Book_Big', 'LR_Book_Quick', 'LR_Mount_Sit', 'LR_Sit_Ground', 'Death01'],
    'wayfinder': ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'LR_Bow_Ready', 'LR_Bow_Draw', 'LR_Bow_Hold', 'LR_Bow_Release', 'LR_Bow_Shot', 'LR_Mount_Sit', 'LR_Sit_Ground', 'Death01'],
    'inkblade': ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'LR_Dual_Idle', 'LR_Dagger_Combo1', 'LR_Dagger_Combo2', 'LR_Dagger_Combo3', 'LR_Mount_Sit', 'LR_Sit_Ground', 'Death01'],
}
LEGENDS = {'mender': ['the_tolling_rod'], 'scribe': ['errata_quill', 'the_fair_copy', 'last_desk_lamp', 'margin_door'], 'wayfinder': ['far_tether_bow'], 'inkblade': ['penknife']}
NPCS = ['mael', 'holt', 'hazel', 'iris', 'tess', 'sloe', 'garrick']
NPC_CLIPS = ['Idle_Loop', 'Walk_Loop', 'Sword_Attack']
# (build, height): Fit Middling, Slim Short, Strong Tall, Stout Tall
BODIES = [(1, 2), (0, 0), (2, 4), (3, 4)]
GPU = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']


def run(page, fn, arg, timeout=120):
    return page.evaluate(f'(a) => {fn}(a)', arg)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=9202)
    ap.add_argument('--out', default='D:/LQOnline/roadmap/notes/gearfit')
    ap.add_argument('--tag', default='audit')
    ap.add_argument('--quick', action='store_true')
    ap.add_argument('--cls', nargs='*', default=list(CLIPS))
    ap.add_argument('--samples', type=int, default=5)
    ap.add_argument('--no-npc', action='store_true')
    ap.add_argument('--no-legend', action='store_true')
    ap.add_argument('--timeout', type=int, default=1500)
    a = ap.parse_args()
    threading.Timer(a.timeout, lambda: (print('GEARFIT_AUDIT_DONE: rows=0 worst_grip_mm=0 cape_poke=0 errors=1 (timeout)', flush=True), os._exit(2))).start()
    os.makedirs(a.out, exist_ok=True)
    rows, errors = [], 0
    with sync_playwright() as pw:
        br = pw.chromium.launch(args=GPU)
        try:
            page = br.new_page(viewport={'width': 400, 'height': 600})
            page.on('pageerror', lambda e: print('PAGEERROR', e, flush=True))
            page.goto(f'http://localhost:{a.port}/tools/gearfit/gearfit.html', timeout=60000)
            page.wait_for_function('window.__ready === true', timeout=60000)
            jobs = []
            for cls in a.cls:
                for look in range(3):
                    for (b, h) in (BODIES[:1] if a.quick else BODIES):
                        if look and (b, h) != (1, 2):
                            continue   # every look once at Fit Middling; the build extremes on look 0 and the other body's look
                        jobs.append(({'cls': cls, 'look': look, 'tier': 'band3', 'build': b, 'height': h}, CLIPS[cls], True))
                # the other body (look 1 is always the other body from look 0, appearance.js LOOKS) at the build extremes
                if not a.quick:
                    for (b, h) in BODIES[1:]:
                        jobs.append(({'cls': cls, 'look': 1, 'tier': 'band3', 'build': b, 'height': h}, CLIPS[cls], True))
                if not a.no_legend:
                    for lg in LEGENDS.get(cls, []):
                        jobs.append(({'cls': cls, 'look': 0, 'tier': 'band3', 'build': 1, 'height': 2, 'legend': [lg]}, CLIPS[cls], False))
            if not a.no_npc:
                for n in NPCS:
                    jobs.append(({'npc': n}, NPC_CLIPS, True))
            for spec, clips, cape in jobs:
                try:
                    info = run(page, 'window.__build', spec)
                    res = run(page, 'window.__measure', {'clips': clips, 'samples': a.samples, 'cape': cape and info['cape']})
                    rows.append({'spec': spec, 'info': info, 'clips': res})
                    worst = max([g['gapMax'] for r in res for g in r.get('grip', {}).values()] or [0])
                    print(f"{json.dumps(spec)} calls={info['calls']} worstGrip={worst:.0f}mm capePoke={max([r.get('capePoke', 0) for r in res] or [0])}", flush=True)
                except Exception as e:
                    errors += 1
                    print('ERROR', spec, str(e)[:300], flush=True)
        finally:
            br.close()
    with open(os.path.join(a.out, f'{a.tag}.json'), 'w') as f:
        json.dump(rows, f, indent=1)
    worst = max([g['gapMax'] for r in rows for c in r['clips'] for g in c.get('grip', {}).values()] or [0])
    poke = max([c.get('capePoke', 0) for r in rows for c in r['clips']] or [0])
    print(f'GEARFIT_AUDIT_DONE: rows={len(rows)} worst_grip_mm={worst:.0f} cape_poke={poke} errors={errors}', flush=True)
    os._exit(0)


if __name__ == '__main__':
    main()
