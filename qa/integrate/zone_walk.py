"""Zone walk (load lane, 2026-11-28): every zone's art still arrives now that models load on demand (no up-front load of
all of assets3d/). Headless Chromium, GPU on, 3D.

    PORT=8832 python qa/integrate/zone_walk.py [--site <dir>] [--only world,barrow]

Needs a server on PORT serving the tree under test: the repo (python tools/dev/serve.py --port 8832) or the built site
(node tools/build/build_site.mjs --out qa/out/site, then serve.py --port 8832 --root qa/out/site; pass the same --site
here so the report names it). For each zone in content.zones it opens a fresh page at ?r=3d&dev=1&zone=<id>&x&y (the
zone's arrival; the one world also at seven points across it): each stop is a fresh page that starts in Willowmere,
settles, then puts the hero in that zone at that tile (the renderer follows the hero's zone and asks for the zone's
models only then), waits for the 3D world (renderer.ready with that zone built, no build in flight, then 2 s), and
records:
  - every response with status 400 or more, and every failed request that is not an abort (ERR_ABORTED: a cancelled
    duplicate, also seen before this lane)
  - the loader's failed list (renderer.progress.failed) and the renderer's own failure
  - console errors and page errors
  - how many assets3d/ files were asked for after the move (the on-demand part)
Then one page loses its WebGL context on purpose: the 2D fallback must draw with the images the 3D start leaves out
(core/assets.js rest()), with no error.
Writes qa/out/zone_walk/report.json. Prints ZONE_WALK_DONE: stops=<n> ok=<n> missing=<n> errors=<n> fallback=<ok|fail>
(machine-read sentinel). Exit 0 only when every stop is clean.
"""
import argparse, json, os, sys, time
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'qa', 'out', 'zone_walk')
PORT = int(os.environ.get('PORT', '8832'))
BASE = f'http://127.0.0.1:{PORT}/index.html'
GPU = ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-gpu-rasterization']


def log(*a):
    print(*a, flush=True)


def watch(page):
    rec = {'bad': [], 'failed': [], 'errors': [], 'assets3d': set()}
    page.on('response', lambda r: rec['bad'].append(f'{r.status} {urlparse(r.url).path}') if r.status >= 400 else None)
    page.on('requestfailed', lambda r: rec['failed'].append(f'{r.failure} {urlparse(r.url).path}') if 'ERR_ABORTED' not in str(r.failure) else None)
    page.on('request', lambda r: rec['assets3d'].add(urlparse(r.url).path) if '/assets3d/' in r.url else None)
    page.on('console', lambda m: rec['errors'].append(m.text[:300]) if m.type == 'error' else None)
    page.on('pageerror', lambda e: rec['errors'].append('pageerror: ' + str(e)[:300]))
    return rec


def settle(page, timeout=120):
    t0 = time.time()
    while time.time() - t0 < timeout:
        st = page.evaluate("""() => { const R = window.__realms; if (!R) return null; if (R.error) return { error: R.error };
          const r = R.renderer; if (!r) return null; const p = r.progress || {};
          return { ready: !!r.ready, building: (r.dev && r.dev.building) || 0, failed: p.failed || null, lf: (p.failed && p.failed.length) || 0, zone: (R.player() || {}).zone }; }""")
        if st and st.get('error'):
            return st
        if st and (st.get('failed') and not isinstance(st['failed'], list)):
            return st
        if st and st['ready'] and not st['building']:
            time.sleep(2.0)
            return page.evaluate("""() => { const R = window.__realms, p = R.renderer.progress; return { ready: !!R.renderer.ready, zone: (R.player() || {}).zone,
              loaderFailed: p.failed, rendererFailed: R.renderer.progress.failed, builds: (R.renderer.dev.builds || []).length }; }""")
        time.sleep(0.25)
    return {'timeout': True}


def stops_for(page):
    return page.evaluate("""() => Object.values(window.__realms.content.zones).map((z) => ({ id: z.id, kind: z.kind || null, w: z.w, h: z.h,
      arrival: z.arrival || [Math.floor(z.w / 2), Math.floor(z.h / 2)] }))""")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--site', default=None)
    ap.add_argument('--only', default=None)
    a = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    report = {'base': BASE, 'site': a.site or 'dev', 'stops': [], 'fallback': None}
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=GPU)
        ctx = b.new_context(viewport={'width': 1280, 'height': 720})
        pg = ctx.new_page()
        pg.goto(f'{BASE}?r=3d&dev=1&skiptitle=1&cls=warden&name=Walk')
        pg.wait_for_function('() => window.__realms && (window.__realms.ready || window.__realms.error)', timeout=90000)
        zones = stops_for(pg)
        ctx.close()
        only = set(a.only.split(',')) if a.only else None
        plan = []
        for z in zones:
            if only and z['id'] not in only:
                continue
            plan.append((z['id'], 'arrival', z['arrival'][0], z['arrival'][1]))
            if z['id'] == 'world':      # the one world builds in rings round the hero: stops across all of it
                for gx, gy in ((40, 40), (40, 150), (120, 60), (230, 40), (250, 150), (170, 185), (100, 110)):
                    plan.append((z['id'], f'grid{gx}_{gy}', gx, gy))
        log(f'{len(zones)} zones, {len(plan)} stops')
        for zid, label, x, y in plan:
            ok = False
            for attempt in (1, 2):      # one retry for this shared PC's socket flakes, recorded
                ctx = b.new_context(viewport={'width': 1280, 'height': 720})
                pg = ctx.new_page()
                rec = watch(pg)
                t0 = time.time()
                before = 0
                try:
                    # start in Willowmere, let it settle, then put the hero in the zone (the renderer follows the hero's
                    # zone: it builds that zone and asks for its models then, which is the on-demand load under test)
                    pg.goto(f'{BASE}?r=3d&dev=1&skiptitle=1&cls=warden&name=Walk&tod=0.5', timeout=60000)
                    pg.wait_for_function('() => window.__realms && (window.__realms.ready || window.__realms.error)', timeout=90000)
                    settle(pg)
                    before = len(rec['assets3d'])
                    pg.evaluate("""([zid, x, y]) => { const R = window.__realms, e = R.world.get(R.playerId); e.zone = zid; e.x = x * 256 + 128; e.y = y * 256 + 128; e.mx = 0; e.my = 0; }""", [zid, x, y])
                    time.sleep(1.0)
                    st = settle(pg)
                    st['built'] = pg.evaluate('() => window.__realms.renderer.dev.zonesBuilt')
                    st['heroZone'] = pg.evaluate('() => (window.__realms.player() || {}).zone')
                except Exception as e:
                    st = {'exception': str(e).splitlines()[0][:300] if str(e) else 'error'}
                stop = {'zone': zid, 'at': label, 'x': x, 'y': y, 'sec': round(time.time() - t0, 1), 'state': st, 'attempt': attempt,
                        'bad': rec['bad'], 'failed': rec['failed'], 'errors': rec['errors'], 'assets3d': len(rec['assets3d']), 'newAssets3d': len(rec['assets3d']) - before}
                ok = (bool(st.get('ready')) and not st.get('loaderFailed') and zid in (st.get('built') or []) and st.get('heroZone') == zid
                      and not rec['bad'] and not rec['failed'] and not rec['errors'])
                stop['ok'] = ok
                ctx.close()
                if ok or attempt == 2:
                    break
                log(f'  {zid}/{label}: attempt 1 not clean, retrying ({st}, {rec["bad"][:2]}, {rec["failed"][:2]}, {rec["errors"][:2]})')
            report['stops'].append(stop)
            log(f'  {zid}/{label} ({x},{y}): {"ok" if ok else "FAIL"} in {stop["sec"]} s, {stop["newAssets3d"]} assets3d files asked for after the move ({stop["assets3d"]} in all)' + ('' if ok else f' {st} {stop["bad"][:3]} {stop["failed"][:3]} {stop["errors"][:3]}'))
        # the 2D fallback after a lost context
        ctx = b.new_context(viewport={'width': 1280, 'height': 720})
        pg = ctx.new_page()
        rec = watch(pg)
        fb = {'ok': False}
        try:
            pg.goto(f'{BASE}?r=3d&dev=1&skiptitle=1&cls=warden&name=Walk&tod=0.5', timeout=60000)
            pg.wait_for_function('() => window.__realms && (window.__realms.ready || window.__realms.error)', timeout=90000)
            settle(pg)
            pg.evaluate("() => { const t = window.__realms.renderer.dev.three(); const x = t.renderer.getContext().getExtension('WEBGL_lose_context'); x.loseContext(); }")
            time.sleep(4)
            fb = pg.evaluate("() => ({ terrain: window.__realms.renderer.dev ? null : null, has: ['terrain', 'npcs', 'char_warden'].map((k) => k) })")
            # the fallback is drawing when the 2D canvas has non-background pixels and the page logged no error
            px = pg.evaluate("() => { const c = document.getElementById('game'); const g = c.getContext('2d'); if (!g) return -1; const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4 * 97) if (d[i] + d[i + 1] + d[i + 2] > 60) n++; return n; }")
            fb = {'ok': px > 50 and not rec['errors'] and not rec['bad'], 'litSamples': px, 'errors': rec['errors'][:5], 'bad': rec['bad'][:5]}
            pg.screenshot(path=os.path.join(OUT, 'fallback2d.png'))
        except Exception as e:
            fb = {'ok': False, 'exception': str(e).split('\n')[0][:300], 'errors': rec['errors'][:5]}
        ctx.close()
        report['fallback'] = fb
        log(f'  fallback 2D after a lost context: {fb}')
        b.close()
    n = len(report['stops'])
    okn = sum(1 for s in report['stops'] if s['ok'])
    missing = sum(len(s['bad']) + len(s['failed']) + len(s['state'].get('loaderFailed') or []) for s in report['stops'])
    errs = sum(len(s['errors']) for s in report['stops'])
    with open(os.path.join(OUT, 'report.json'), 'w', encoding='utf-8') as f:
        json.dump(report, f, indent=1)
    log(f'ZONE_WALK_DONE: stops={n} ok={okn} missing={missing} errors={errs} fallback={"ok" if report["fallback"].get("ok") else "fail"}')
    sys.exit(0 if okn == n and report['fallback'].get('ok') else 1)


if __name__ == '__main__':
    main()
