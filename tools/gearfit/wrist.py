"""Wrist check (ccphone, BACKLOG 233, 2026-12-24): every class and body, the wrist of each hand that holds something,
in the creation screen's turntable idle and in the world's idle, run and attacks. Drives tools/gearfit/wrist.html in
headless Chromium (the dev server must already answer on --port).

    python tools/gearfit/wrist.py --port 9288 --out D:/somewhere/wrist.json [--sheet D:/somewhere/wrist.png] [--quick]

Prints one JSON line per case and WRIST_DONE: bend <worst deg> ext <worst extension deg> dev <worst deviation deg> <path> (or WRIST_DONE: error).
flex < 0 is the hand bent back (extension); dev is the bend to the thumb or little finger side.
"""
import argparse, io, json, os, threading
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw

GPU = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']
CLASSES = ['warden', 'mender', 'scribe', 'wayfinder', 'inkblade']
# the world's clips per class (actors.js CLASS_IDLE / LR_COMBAT_IDLE, footfall.js gaitFor, anim_clips.js attackClipFor)
WORLD = {
    'warden': [('Sword_Idle', 0), ('LR_Sword_Ready', 0), ('LR_Run_Loop', 0), ('LR_Sword_Slash', 1), ('LR_Sword_Backhand', 1), ('LR_Shield_Overhead', 1)],
    'mender': [('Idle_Torch_Loop', 0), ('LR_Run_Loop', 0), ('LR_Staff_Quick', 1)],
    'scribe': [('Idle_Loop', 0), ('Spell_Simple_Idle_Loop', 0), ('LR_Run_Loop', 0), ('LR_Book_Quick', 1)],
    'wayfinder': [('Idle_Loop', 0), ('LR_Bow_Ready', 0), ('LR_Run_Loop', 0), ('LR_Bow_Shot', 1)],
    'inkblade': [('Idle_Loop', 0), ('LR_Dual_Idle', 0), ('LR_Run_Loop', 0), ('LR_Dagger_Stab', 1), ('LR_Dagger_Combo1', 1)],
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=9288)
    ap.add_argument('--out', required=True)
    ap.add_argument('--sheet', default='')
    ap.add_argument('--quick', action='store_true', help='the turntable idle only')
    ap.add_argument('--classes', default=','.join(CLASSES))
    ap.add_argument('--timeout', type=int, default=900)
    ap.add_argument('--path', default='tools/gearfit/wrist.html', help='the harness under the served root (an older tree copied under qa/out: its own)')
    ap.add_argument('--query', default='', help='e.g. assets=/assets3d/&clips=/qa/out/cclive/clips/lr_clips.json')
    a = ap.parse_args()
    threading.Timer(a.timeout, lambda: (print('WRIST_DONE: error (timeout)', flush=True), os._exit(2))).start()
    rows, tiles = [], []
    worst_ext, worst_dev, worst_bend = 0.0, 0.0, 0.0
    with sync_playwright() as pw:
        br = pw.chromium.launch(args=GPU)
        try:
            page = br.new_page(viewport={'width': 260, 'height': 360})
            page.on('requestfailed', lambda r: print(f'REQUEST_FAILED: {r.url} {r.failure}', flush=True))
            page.on('console', lambda m: m.type == 'error' and print(f'CONSOLE_ERROR: {m.text}', flush=True))
            page.goto(f'http://127.0.0.1:{a.port}/{a.path}' + (f'?{a.query}' if a.query else ''), timeout=120000)
            page.wait_for_function('window.__ready === true', timeout=90000)
            for cls in a.classes.split(','):
                for body in (0, 1):
                    info = page.evaluate('(s) => window.__build(s)', {'cls': cls, 'body': body})
                    cases = [(None, 0, True)] + ([] if a.quick else [(c, b, False) for c, b in WORLD[cls]])
                    for clip, busy, preview in cases:
                        r = page.evaluate('(o) => window.__run(o)', {'clip': clip, 'preview': preview, 'busy': busy})
                        row = {'cls': cls, 'base': info['base'], 'mode': 'preview' if preview else 'world', **r}
                        rows.append(row)
                        print(json.dumps(row), flush=True)
                        for h in r['hands'].values():
                            worst_ext = min(worst_ext, h['flex'][0])
                            worst_bend = max(worst_bend, h.get('bend', 0))
                            worst_dev = max(worst_dev, abs(h['dev'][0]), abs(h['dev'][1]))
                        if preview and a.sheet:
                            page.evaluate('() => window.__shot({ orbit: 0 })')
                            full = Image.open(io.BytesIO(page.screenshot(type='png')))
                            hand = 'hand_r' if 'r' in r['hands'] else 'hand_l'
                            page.evaluate('(h) => window.__shot({ orbit: 0, at: h, dist: 0.9 })', hand)
                            close = Image.open(io.BytesIO(page.screenshot(type='png')))
                            now = page.evaluate('() => window.__now()')
                            lab = f"{cls} {info['base']}  " + '  '.join(f"{s}: bend {v['bend']} flex {v['flex']} dev {v['dev']}" for s, v in now.items())
                            tiles.append((lab, full, close))
        finally:
            br.close()
    with open(a.out, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(rows, f, indent=1)
    if a.sheet and tiles:
        tw, th = 260, 360
        sheet = Image.new('RGB', (tw * 2 * 5, (th + 18) * ((len(tiles) + 4) // 5)), '#18151f')
        d = ImageDraw.Draw(sheet)
        for i, (lab, full, close) in enumerate(tiles):
            x, y = (i % 5) * tw * 2, (i // 5) * (th + 18)
            sheet.paste(full, (x, y + 18)); sheet.paste(close, (x + tw, y + 18))
            d.text((x + 4, y + 3), lab, fill='#f9d77a')
        sheet.save(a.sheet)
    print(f'WRIST_DONE: bend {worst_bend:.1f} ext {worst_ext:.1f} dev {worst_dev:.1f} {a.out}', flush=True)
    os._exit(0)


if __name__ == '__main__':
    main()
