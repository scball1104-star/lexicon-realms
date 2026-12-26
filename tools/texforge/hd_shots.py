"""HD material stills, material dump and frame numbers (lane gfxmat, 2026-12-24). Heavy: run it through
D:/LQOnline/roadmap/tools/heavy_run.py.

    python tools/texforge/hd_shots.py --out <dir> [--views town,field,dungeon,hero] [--gpu rtx|intel] [--perf 5]
                                      [--dump] [--sheet] [--base-root <untouched tree> --base-port 9319] [--port 9318]

For each view it boots the game the way the look-dev harness does (paused, seed 20261119, day 1, pinned 3D clock,
desktop 1920 x 1080, Quality pinned High with ?aq=high so both runs draw the same tier) twice: flag off and ?gfx=hd.
With --base-root it also shoots an untouched base tree, flag off, and reports how many pixels differ from this tree's
flag-off still (the flag-off frame must be the base frame). The HD run waits until every texture it asked for is in.
Writes <out>/<view>_off.png, <view>_hd.png, (<view>_base.png), <view>_pair.png (off | hd side by side), shots.json,
and with --dump mats_<view>.json (every material in the scene, what the HD layer made of it). --sheet also renders
tools/texforge/sheet.html (sheet_1024.png, sheet_2048.png). Last line: HD_SHOTS: ok=<n> fail=<n> errors=<n>
"""
import argparse, json, os, sys, threading, time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, os.path.join(ROOT, 'qa', 'lookdev'))
import serve  # noqa: E402  (qa/lookdev/serve.py: /game/ = the repo it lives in)
from playwright.sync_api import sync_playwright  # noqa: E402

BASE_GPU = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-gpu-rasterization']
GPUS = {'rtx': BASE_GPU + ['--force_high_performance_gpu'], 'intel': BASE_GPU + ['--force_low_power_gpu']}
FIX = 'r=3d&dev=1&paused=1&seed=20261119&day=1&name=Ash&look=0&aq=high'
VIEWS = {
    'town': ('skiptitle=1&cls=warden&tod=0.45&zoom=1', 20, None),
    'field': ('zone=valley&x=62&y=31&cls=wayfinder&tod=0.45&zoom=2', 20, None),
    'dungeon': ('zone=world&x=28&y=110&cls=warden&tod=0.45&zoom=1.5', 0, 'dungeon'),
    'hero': ('skiptitle=1&cls=warden&tod=0.45&zoom=2', 20, 'close'),
}
CLEAR = """(() => { const R = window.__realms, W = R.world, e = W.get(R.playerId), C = W.internals; let n = 0;
  for (const m of W.state.ents) if (m.kind === 'mob' && !m.dead && m.zone === e.zone && Math.hypot(m.x - e.x, m.y - e.y) < 24 * 256) { C.combat.kill(m, e); n++; }
  return n; })()"""
HD_WAIT = """(() => { const d = window.__realms.renderer.dev.matsHD; if (!d) return null;
  return { ready: d.ready, req: d.requested, got: d.textures, failed: d.failed.length, mats: d.materials }; })()"""
DUMP = """(() => { const { scene } = window.__realms.renderer.dev.three(); const out = new Map();
  scene.traverse((o) => { if (!o.isMesh && !o.isPoints && !o.isSprite) return;
    for (const m of (Array.isArray(o.material) ? o.material : [o.material])) { if (!m) continue;
      let e = out.get(m.uuid);
      if (!e) { let actor = false; for (let p = o; p; p = p.parent) if (p.isBone || p.isSkinnedMesh) { actor = true; break; }
        e = { name: m.name, type: m.type, hd: m.userData.hd || null, color: m.color ? '#' + m.color.getHexString() : null,
          map: m.map && m.map.image ? [m.map.image.width, m.map.image.height] : null, lrKind: m.map && m.map.userData ? m.map.userData.lrKind || null : null,
          metal: m.metalness, rough: m.roughness, flat: !!m.flatShading, vc: !!m.vertexColors, transparent: !!m.transparent,
          emissive: m.emissive ? +(Math.max(m.emissive.r, m.emissive.g, m.emissive.b) * (m.emissiveIntensity ?? 1)).toFixed(2) : 0,
          clearcoat: m.clearcoat || 0, sheen: m.sheen || 0, meshes: 0, sample: o.name || o.parent && o.parent.name || '', skinned: !!o.isSkinnedMesh, actor };
        out.set(m.uuid, e); }
      e.meshes++; } });
  return [...out.values()].sort((a, b) => b.meshes - a.meshes); })()"""
PERF = """(async (ms) => { const R = window.__realms, r = R.renderer;
  R.resume();
  const d = []; const t0 = performance.now(); let last = t0;
  await new Promise((res) => { const f = (now) => { d.push(now - last); last = now; if (now - t0 < ms) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
  R.pause();
  d.shift(); d.sort((a, b) => a - b);
  const mean = d.reduce((a, b) => a + b, 0) / d.length;
  const m = r.measure ? r.measure(30) : null;
  return { fps: +(1000 / mean).toFixed(1), p95ms: +d[Math.floor(d.length * 0.95)].toFixed(1), frames: d.length,
    uncappedFps: m ? m.uncappedFps : null, uncappedMs: m ? m.uncappedMs : null, calls: m ? m.calls : null, triangles: m ? m.triangles : null,
    size: m ? m.size : null, gpu: r.gpu || null, quality: m && m.autoQ ? m.autoQ.level ?? null : null }; })"""


def shoot(b, base_url, view, hd, a, rec, extra=''):
    query, ticks, action = VIEWS[view]
    ctx = b.new_context(viewport={'width': 1920, 'height': 1080}, device_scale_factor=1)
    page = ctx.new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(f'pageerror {e}'[:300]))
    page.on('console', lambda m: errs.append(f'console {m.type} {m.text}'[:300]) if (m.type == 'error' or (m.type == 'warning' and ('materials_hd' in m.text or 'THREE' in m.text or 'renderer' in m.text))) else None)
    ev = page.evaluate
    clock = a.clock
    try:
        page.goto(f'{base_url}?{FIX}&{query}' + ('&gfx=hd' if hd else '') + extra, timeout=30000)
        page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=60000)
        if ev('window.__realms.error || null'):
            raise RuntimeError(ev('window.__realms.error'))
        for _ in range(600):
            ev(f'window.__realms.redraw({clock})')
            if ev('!!window.__realms.renderer.ready'):
                break
            time.sleep(0.1)
        ev(f'window.__realms.renderer.dev && (window.__realms.renderer.dev.clock = {clock})')
        for _ in range(40):
            ev(f'window.__realms.redraw({clock})')
            time.sleep(0.03)
        for _ in range(ticks):
            ev('window.__realms.step(1)')
        if action == 'dungeon':
            rec['cleared'] = ev(CLEAR)
            ev('window.__realms.step(2)')
            page.keyboard.down('KeyW')
            for _ in range(200):
                ev('window.__realms.step(1)')
                if str(ev('(window.__realms.player() || {}).zone')).startswith('barrow'):
                    break
            for _ in range(16):
                ev('window.__realms.step(1)')
            page.keyboard.up('KeyW')
            for _ in range(300):
                ev(f'window.__realms.redraw({clock})')
                if not ev('!!(window.__realms.renderer.loadingCard && window.__realms.renderer.loadingCard.active)'):
                    break
                time.sleep(0.05)
            for _ in range(40):
                ev(f'window.__realms.redraw({clock})')
                time.sleep(0.03)
        if action == 'close':
            ev('window.__realms.renderer.dev.camDist = 4.2')
            for _ in range(40):
                ev(f'window.__realms.redraw({clock})')
                time.sleep(0.03)
        if hd:   # every texture the layer asked for is in (bounded), then a few frames for the programs
            st = None
            t0 = time.time()
            while time.time() - t0 < 45:
                ev(f'window.__realms.redraw({clock})')
                st = ev(HD_WAIT)
                if st and st['ready'] and st['req'] > 0 and st['got'] + st['failed'] >= st['req']:
                    time.sleep(0.5)
                    ev(f'window.__realms.redraw({clock})')
                    st2 = ev(HD_WAIT)
                    if st2['req'] == st['req']:
                        break
                time.sleep(0.2)
            rec['hd'] = ev(HD_WAIT)
            rec['hdDev'] = ev('(() => { const d = window.__realms.renderer.dev.matsHD; return d ? { size: d.size, sets: d.sets, cc0: d.cc0, modes: d.modes, phys: d.phys, skipped: d.skipped, bytes: d.bytes, failed: d.failed, errors: d.errors } : null; })()')
        for _ in range(6):
            ev(f'window.__realms.redraw({clock})')
            time.sleep(0.05)
        # a still from the 2D fallback is not a 3D still (2026-12-24: every HD shot of job2 was the 2D renderer)
        rec['stage3d'] = ev('window.__realms.renderer.stageOk !== false')
        if not rec['stage3d']:
            raise RuntimeError('the 3D renderer fell back to 2D')
        rec['player'] = ev('(() => { const p = window.__realms.player(); return p ? { zone: p.zone, x: p.x, y: p.y } : null; })()')
        path = os.path.join(a.out, f'{view}_{rec["tag"]}.png')
        page.screenshot(path=path)
        rec['png'] = path
        if a.dump:
            json.dump(ev(DUMP), open(os.path.join(a.out, f'mats_{view}_{rec["tag"]}.json'), 'w', encoding='utf-8', newline='\n'), indent=0)
        if a.perf > 0:
            rec['perf'] = page.evaluate(PERF, int(a.perf * 1000))
        rec['ok'] = True
    except Exception as ex:  # noqa: BLE001
        rec['ok'] = False
        rec['fail'] = str(ex)[:400]
    rec['errors'] = errs[:8]
    ctx.close()
    return rec


def pair(a, view, tags):
    from PIL import Image
    ims = [Image.open(os.path.join(a.out, f'{view}_{t}.png')).convert('RGB') for t in tags if os.path.exists(os.path.join(a.out, f'{view}_{t}.png'))]
    if len(ims) < 2:
        return None
    w = 960
    out = Image.new('RGB', (w * len(ims), 540))
    for i, im in enumerate(ims):
        out.paste(im.resize((w, 540), Image.LANCZOS), (i * w, 0))
    p = os.path.join(a.out, f'{view}_pair.png')
    out.save(p)
    return p


def diff_count(p1, p2):
    from PIL import Image, ImageChops
    a = Image.open(p1).convert('RGB')
    b = Image.open(p2).convert('RGB')
    d = ImageChops.difference(a, b).convert('L')
    hist = d.histogram()
    n = sum(hist[1:])
    big = sum(hist[9:])
    return {'pixels': n, 'over8': big, 'max': max(i for i, v in enumerate(hist) if v) if n else 0}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    ap.add_argument('--views', default='town,field,dungeon,hero')
    ap.add_argument('--gpu', default='rtx', choices=list(GPUS))
    ap.add_argument('--port', type=int, default=9318)
    ap.add_argument('--base-root', default='')
    ap.add_argument('--base-port', type=int, default=9319)
    ap.add_argument('--clock', type=float, default=12.0)
    ap.add_argument('--perf', type=float, default=0.0, help='seconds of real loop per shot for fps (0: none)')
    ap.add_argument('--dump', action='store_true')
    ap.add_argument('--sheet', action='store_true')
    ap.add_argument('--no-off', action='store_true', help='skip the flag-off shots')
    ap.add_argument('--tf', action='store_true', help='also HD with texforge sets only (?gfxsrc=tf): CC0 against texforge in game')
    ap.add_argument('--timeout', type=int, default=1500)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    killer = threading.Timer(a.timeout, lambda: (print('HD_SHOTS: ok=0 fail=timeout errors=0', flush=True), os._exit(2)))
    killer.daemon = True
    killer.start()
    srv = serve.start(a.port)
    bsrv = None
    if a.base_root:
        serve.MOUNTS['/base/'] = os.path.abspath(a.base_root)
        bsrv = serve.start(a.base_port)
    recs, ok, fail, nerr = [], 0, 0, 0
    with sync_playwright() as pw:
        b = pw.chromium.launch(headless=True, args=GPUS[a.gpu], timeout=30000)
        if a.sheet:
            for size in ('1024', '2048'):
                ctx = b.new_context(viewport={'width': 1920, 'height': 1080})
                page = ctx.new_page()
                page.goto(f'http://127.0.0.1:{a.port}/game/tools/texforge/sheet.html?size={size}', timeout=30000)
                page.wait_for_function('window.__sheetReady', timeout=60000)
                time.sleep(0.5)
                page.screenshot(path=os.path.join(a.out, f'sheet_{size}.png'))
                print(f'  sheet {size}: {page.evaluate("window.__sheetReady")}', flush=True)
                ctx.close()
        for view in [v for v in a.views.split(',') if v]:
            game = f'http://127.0.0.1:{a.port}/game/index.html'
            runs = ([] if a.no_off else [('off', False, game)]) + [('hd', True, game)] + ([('hdtf', True, game, '&gfxsrc=tf')] if a.tf else [])
            if a.base_root:
                runs.insert(0, ('base', False, f'http://127.0.0.1:{a.base_port}/base/index.html'))
            for tag, hd, url, *ex in runs:
                rec = {'view': view, 'tag': tag, 'gpu': a.gpu}
                t0 = time.time()
                shoot(b, url, view, hd, a, rec, ex[0] if ex else '')
                rec['secs'] = round(time.time() - t0, 1)
                ok += rec['ok']
                fail += not rec['ok']
                nerr += len(rec['errors'])
                print(f'  {view} {tag}: {"ok" if rec["ok"] else "FAIL " + rec.get("fail", "")} {rec.get("perf", "")} {rec.get("hd", "")}', flush=True)
                recs.append(rec)
            pair(a, view, ['off', 'hd', 'hdtf'])
            if a.base_root and not a.no_off:
                bp, op = os.path.join(a.out, f'{view}_base.png'), os.path.join(a.out, f'{view}_off.png')
                if os.path.exists(bp) and os.path.exists(op):
                    d = diff_count(bp, op)
                    print(f'  {view} base vs off: {d}', flush=True)
                    recs.append({'view': view, 'tag': 'base_vs_off', 'diff': d})
        b.close()
    srv.shutdown()
    if bsrv:
        bsrv.shutdown()
    json.dump(recs, open(os.path.join(a.out, 'shots.json'), 'w', encoding='utf-8', newline='\n'), indent=1)
    print(f'HD_SHOTS: ok={ok} fail={fail} errors={nerr}', flush=True)
    return 0 if fail == 0 else 1


if __name__ == '__main__':
    sys.exit(main())
