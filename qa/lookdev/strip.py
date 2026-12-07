"""fxstrip: a 5-frame strip of ONE move (wind-up, hold, impact, payload, aftermath), branch and base side by side.

    python qa/lookdev/strip.py --ability warden_strike --cls warden --branch-port 9014 --base-port 9016
    python qa/lookdev/strip.py --ability scribe_inkbolt --cls scribe --scene valley_field --tag inkbolt \
        --branch-port 9014 --branch-root D:/lr_x --base-port 9016 --base-root D:/LQOnline/capture2_base

Each side is a served game tree on its own port: either already running (python tools/dev/serve.py --port N
--root <tree>), or give --branch-root / --base-root and this script starts tools/dev/serve.py for that tree on that port
and stops it at the end. --base-port 0 shoots the branch only.

The scene is seeded and paused exactly like the look-dev harness (lookdev.FIX: ?paused=1, seed 20261119, day 1, pinned
3D clock, same boot and settle). The hero is levelled to the ability, the ability goes on bar slot 1, a sturdy foe
(gorse_boar, 999999 hp) stands 2 tiles east (in melee reach), and slot 1 is pressed for real through input. From then
the clock moves 1/60 s per drawn frame with a sim tick every 3 frames (lookdev's combat view schedule), and a still is
taken at the first frame at or after each phase time:

    wind-up    cast: 30% into the cast bar (at most 0.25 s)   melee blow: the swing's first frame   instant spell: first frame
    hold       cast: 0.1 s before the bar ends               melee blow: 0.10 s after it starts     instant spell: +0.08 s
    impact     melee blow: + the blade lead 0.17 s (fx3d MELEE_LEAD) + 1 frame; else the ability's first damage, heal or
               aura event + 0.05 s (no such event within 2.5 s: the cast's end + 0.05 s)
    payload    impact + 0.30 s
    aftermath  impact + 1.00 s

Writes qa/out/lookdev/strip/<tag>/{branch,base}_<n>_<phase>.png, strip.json (event times, phase clocks, errors) and
sheet.png (rows = phases, columns = branch | base). Every wait is bounded; the run is killed after --timeout s.
Last line: FXSTRIP: ok=<cells> fail=<cells> errors=<page errors> sheet=<path>
DEV harness only: it pokes the sim through window.__realms (?dev=1), which the game itself never does.
"""
import argparse, json, os, subprocess, sys, threading, time, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)
from lookdev import FIX, GPU, DESK, VIEWS, CLEAR  # noqa: E402  (the look-dev harness's seed, flags, viewport, views)

PHASES = ['windup', 'hold', 'impact', 'payload', 'aftermath']
PHASE_LABEL = {'windup': 'wind-up', 'hold': 'hold', 'impact': 'impact', 'payload': 'payload', 'aftermath': 'aftermath',
               'far': 'far', 'mid': 'mid', 'foot': 'foot level'}

# named scenes: every look-dev view that boots into the world, plus a few spots of our own (tiles, same seed)
SCENES = {v[0]: v[2] for v in VIEWS if v[5] in (None, 'hpose')}
SCENES.update({
    'willowmere_square': 'zone=willowmere&x=22&y=20&cls=warden&tod=0.45&zoom=1',   # Lantern Square, south of the well
    'valley_field': 'zone=valley&x=62&y=31&cls=warden&tod=0.45&zoom=1.5',        # lookdev's combat spot (open road)
    'moor_field': 'zone=moor&x=104&y=50&cls=warden&tod=0.45&zoom=1.5',
})


# ---------------------------------------------------------------------------------------------- servers and boot
def answers(url):
    try:
        urllib.request.urlopen(url, timeout=3).read(64)
        return True
    except Exception:
        return False


def ensure_tree(port, root, procs):
    """http://127.0.0.1:<port>/ serving a game tree: already up, or started here from <root> (stopped by stop_trees)."""
    base = f'http://127.0.0.1:{port}/'
    if answers(base + 'index.html'):
        if root:
            print(f'  port {port} already answers: using it as is (not {root})', flush=True)
        return base
    if not root:
        raise SystemExit(f'nothing answers on port {port}; start a server there or pass its --*-root')
    serve = os.path.join(ROOT, 'tools', 'dev', 'serve.py')
    p = subprocess.Popen([sys.executable, serve, '--port', str(port), '--root', os.path.abspath(root), '--idle-minutes', '15'],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    procs.append(p)
    print(f'  started serve.py pid {p.pid} on {port} for {root}', flush=True)
    for _ in range(100):
        if answers(base + 'index.html'):
            return base
        time.sleep(0.1)
    raise SystemExit(f'dev server did not start on {port}')


def stop_trees(procs):
    for p in procs:
        try:
            p.kill()
            p.wait(timeout=5)
        except Exception:
            pass


def tree_sides(a, procs):
    """[(side, label, base url)] for branch and (unless --base-port 0) base."""
    out = [('branch', a.branch_label or f'branch :{a.branch_port}', ensure_tree(a.branch_port, a.branch_root, procs))]
    if a.base_port:
        out.append(('base', a.base_label or f'base :{a.base_port}', ensure_tree(a.base_port, a.base_root, procs)))
    return out


def merge_query(*parts):
    """later parts win (the game reads the FIRST value of a key, so keys are de-duplicated here)."""
    d = {}
    for p in parts:
        for k, v in urllib.parse.parse_qsl(p or '', keep_blank_values=True):
            d[k] = v
    return '&'.join(f'{k}={v}' if v != '' else k for k, v in d.items())


def boot(page, base, query, clock, errs):
    """lookdev's boot: load paused + seeded, redraw until the 3D world is ready, pin the clock, settle 40 frames."""
    ev = page.evaluate
    page.goto(f'{base}index.html?{query}', timeout=30000)
    page.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=60000)
    if ev('window.__realms.error || null'):
        raise RuntimeError('boot: ' + str(ev('window.__realms.error'))[:200])
    if not ev('!!window.__realms.renderer.is3d'):
        raise RuntimeError('boot: the renderer is not 3D')
    settle(page, clock)


def settle(page, clock, n=40):
    ev = page.evaluate
    for _ in range(600):
        ev(f'window.__realms.redraw({clock})')
        if ev('!!window.__realms.renderer.ready'):
            break
        time.sleep(0.1)
    ev(f'window.__realms.renderer.dev && (window.__realms.renderer.dev.clock = {clock})')
    for _ in range(n):
        ev(f'window.__realms.redraw({clock})')
        time.sleep(0.03)


def git_head(root):
    try:
        return subprocess.run(['git', '-C', root, 'log', '-1', '--format=%h'], capture_output=True, text=True, timeout=10).stdout.strip() or None
    except Exception:
        return None


# ---------------------------------------------------------------------------------------------- the contact sheet
def sheet(path, title, rows, sides, cells, w=760):
    """rows: [(key, label)]; sides: [(side, label)]; cells[(key, side)] = png path or {'fail': text}."""
    from PIL import Image, ImageDraw, ImageFont
    h, lab, pad, top, left = int(w * 9 / 16), 30, 10, 70, 150
    S = Image.new('RGB', (left + len(sides) * (w + pad) + pad, top + len(rows) * (h + lab + pad)), (24, 22, 30))
    d = ImageDraw.Draw(S)
    try:
        f = ImageFont.truetype(r'C:\Windows\Fonts\arialbd.ttf', 20)
        ft = ImageFont.truetype(r'C:\Windows\Fonts\arialbd.ttf', 24)
    except OSError:
        f = ft = ImageFont.load_default()
    d.text((pad, 10), title, fill=(240, 232, 210), font=ft)
    for j, (side, slabel) in enumerate(sides):
        d.text((left + j * (w + pad) + 4, 42), slabel, fill=(250, 210, 120) if side == 'branch' else (160, 200, 250), font=f)
    for i, (key, rlabel) in enumerate(rows):
        y = top + i * (h + lab + pad)
        d.text((pad, y + lab + h // 2 - 12), rlabel, fill=(240, 232, 210), font=f)
        for j, (side, _) in enumerate(sides):
            x = left + j * (w + pad)
            c = cells.get((key, side))
            if isinstance(c, str) and os.path.exists(c):
                im = Image.open(c).convert('RGB')
                im.thumbnail((w, h), Image.LANCZOS)
                S.paste(im, (x + (w - im.width) // 2, y + lab + (h - im.height) // 2))
                d.text((x + 4, y + 4), os.path.basename(c), fill=(200, 196, 186), font=f)
            else:
                d.rectangle([x, y + lab, x + w, y + lab + h], outline=(200, 80, 80), width=2)
                msg = (c or {}).get('fail', 'no still') if isinstance(c, dict) else 'no still'
                for k, line in enumerate([msg[i:i + 60] for i in range(0, min(len(msg), 360), 60)]):
                    d.text((x + 12, y + lab + 12 + k * 24), line, fill=(240, 140, 140), font=f)
    S.save(path)
    return path


# ---------------------------------------------------------------------------------------------- the move
SETUP = """((a) => { const R = window.__realms, w = R.world, e = w.get(R.playerId), ab = R.content.abilities[a.id];
  if (!ab) return { fail: 'no ability ' + a.id };
  if (e.cls !== a.cls) return { fail: 'hero is ' + e.cls + ', not ' + a.cls };
  R.dev.level(Math.max(a.level, ab.learnLevel || 1));
  if (!e.known.includes(a.id)) e.known.push(a.id);
  e.bar = [a.id, ...(e.bar || []).filter((x) => x !== a.id)].slice(0, 8);
  const p = R.player();
  const foe = w.spawnMob({ mob: a.mob, zone: p.zone, x: Math.floor(p.x / 16) + a.dx, y: Math.floor((p.y - 1) / 16) + a.dy });
  const f = w.get(foe); if (f) { f.hpMax = 999999; f.hp = 999999; f.level = Math.max(1, a.level - 2); }
  e.target = ab.target === 'self' || ab.target === 'ally' ? e.id : foe;
  if (e.res) e.res.cur = e.res.max;
  window.__evlog = []; const f0 = R.renderer.feed.bind(R.renderer);
  R.renderer.feed = (ev, ...r) => { for (const x of ev || []) if (x.src === R.playerId)
    window.__evlog.push({ t: window.__ldClock, type: x.type, ability: x.ability || null, aura: x.aura || null, castTicks: x.castTicks ?? null, reason: x.reason || null, amount: x.amount ?? null });
    return f0(ev, ...r); };
  const range = ab.range ? ab.range.max : 0;
  return { foe, bar: e.bar, castTime: ab.castTime || 0, range, school: ab.school || null, melee: range > 0 && range <= 40 && (a.cls === 'warden' || a.cls === 'inkblade'),
    effects: (ab.effects || []).map((x) => x.type) };
})(%s)"""
FRAME = "(() => { const R = window.__realms; window.__ldClock += 1 / 60; R.renderer.dev.clock = window.__ldClock; R.redraw(window.__ldClock); return window.__ldClock; })()"
TICK = "(() => { const R = window.__realms; window.__ldClock += 1 / 60; R.renderer.dev.clock = window.__ldClock; R.step(1); return window.__ldClock; })()"
LANDS = ('damage', 'heal', 'aura_add')


def shoot_move(page, a, clock, shot_path):
    """press slot 1, run the fixed clock, a still at each phase time; returns (record, {phase: png})"""
    ev = page.evaluate
    rec = {'cleared': ev(CLEAR)}
    ev('window.__realms.step(2)')
    rec['setup'] = ev(SETUP % json.dumps({'id': a.ability, 'cls': a.cls, 'level': a.level, 'mob': a.mob, 'dx': a.dx, 'dy': a.dy}))
    if rec['setup'].get('fail'):
        raise RuntimeError(rec['setup']['fail'])
    melee = rec['setup']['melee']
    ev(f'window.__ldClock = {clock}')
    for i in range(3 * a.lead_ticks):           # the hero turns to its target and the foe takes notice, on the fixed clock
        ev(TICK if i % 3 == 2 else FRAME)
    t_press = ev('window.__ldClock')
    page.keyboard.press('Digit1')               # slot 1 for real through input
    times, shots, seen, n = {}, {}, 0, 0
    tS = tRel = tH = None
    for n in range(int(60 * 8)):                # 8 s of clock at most
        t = ev(TICK if n % 3 == 2 else FRAME)
        log = ev('window.__evlog')
        for x in log[seen:]:
            if x['ability'] != a.ability and not (x['type'] == 'aura_add' and tS is not None):
                continue
            if x['type'] == 'cast_fail':
                raise RuntimeError(f"cast_fail {x.get('reason')}")
            if tS is None and x['type'] in ('cast_start', 'swing') + LANDS:
                tS = x['t']
                ct = (x.get('castTicks') or 0) / 20 if x['type'] == 'cast_start' else 0
                tRel = tS + ct
                if ct > 0:
                    times['windup'] = tS + min(0.25, 0.3 * ct)
                    times['hold'] = max(times['windup'] + 1 / 60, tRel - 0.1)
                elif melee:
                    times['windup'] = tS
                    times['hold'] = tS + 0.10
                    times['impact'] = tS + 0.17 + 1 / 60
                else:
                    times['windup'] = tS
                    times['hold'] = tS + 0.08
            if tH is None and x['type'] in LANDS and (tRel is None or x['t'] >= tRel - 1e-6):
                tH = x['t']
        seen = len(log)
        if tS is not None and 'impact' not in times:
            if tH is not None:
                times['impact'] = max(tH + 0.05, times['hold'] + 1 / 60)
            elif t > tRel + 2.5:
                times['impact'] = tRel + 0.05
        if 'impact' in times:
            times.setdefault('payload', times['impact'] + 0.30)
            times.setdefault('aftermath', times['impact'] + 1.00)
        for ph in PHASES:
            if ph in times and ph not in shots and t >= times[ph] - 1e-6:
                ev(f'window.__realms.redraw({t})')
                shots[ph] = shot_path(ph)
                page.screenshot(path=shots[ph])
                rec.setdefault('shotClock', {})[ph] = round(t, 4)
        if len(shots) == len(PHASES):
            break
        if tS is None and t - t_press > 3.0:
            raise RuntimeError('the move never started within 3 s of pressing slot 1')
    rec.update({'pressClock': round(t_press, 4), 'startClock': tS, 'releaseClock': tRel, 'landClock': tH,
                'phaseClock': {k: round(v, 4) for k, v in times.items()}, 'events': ev('window.__evlog')[:40]})
    return rec, shots


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--ability', required=True, help='ability id, e.g. warden_strike')
    ap.add_argument('--cls', required=True, help='class id, e.g. warden')
    ap.add_argument('--scene', default='valley_field', help='named scene: ' + ', '.join(sorted(SCENES)))
    ap.add_argument('--query', default='', help='extra URL query (wins over the scene), e.g. zoom=2 or cam=horizon')
    ap.add_argument('--level', type=int, default=14)
    ap.add_argument('--mob', default='gorse_boar')
    ap.add_argument('--dx', type=int, default=2, help='foe offset east of the hero (tiles)')
    ap.add_argument('--dy', type=int, default=0, help='foe offset south of the hero (tiles)')
    ap.add_argument('--lead-ticks', type=int, default=6, help='sim ticks between the setup and the press')
    ap.add_argument('--branch-port', type=int, required=True)
    ap.add_argument('--base-port', type=int, required=True, help='0: branch only')
    ap.add_argument('--branch-root', default='', help='tree to serve on --branch-port if nothing answers there')
    ap.add_argument('--base-root', default='', help='tree to serve on --base-port if nothing answers there')
    ap.add_argument('--branch-label', default='')
    ap.add_argument('--base-label', default='')
    ap.add_argument('--tag', default='')
    ap.add_argument('--out', default=os.path.join(ROOT, 'qa', 'out', 'lookdev', 'strip'))
    ap.add_argument('--clock', type=float, default=12.0)
    ap.add_argument('--timeout', type=int, default=240)
    a = ap.parse_args()
    if a.scene not in SCENES:
        raise SystemExit(f'unknown scene {a.scene}; named scenes: {", ".join(sorted(SCENES))}')
    tag = a.tag or f'{a.ability}_{a.scene}'
    out = os.path.join(a.out, tag)
    os.makedirs(out, exist_ok=True)
    procs = []
    killer = threading.Timer(a.timeout, lambda: (print('FXSTRIP: ok=0 fail=timeout errors=0', flush=True), stop_trees(procs), os._exit(2)))
    killer.daemon = True
    killer.start()
    t0 = time.time()
    query = merge_query(FIX, SCENES[a.scene], f'cls={a.cls}', a.query)
    cells, recs, ok, fail, nerr, path = {}, [], 0, 0, 0, None
    from playwright.sync_api import sync_playwright
    try:
        sides = tree_sides(a, procs)
        with sync_playwright() as pw:
            b = pw.chromium.launch(headless=True, args=GPU, timeout=30000)
            for side, label, base in sides:
                ctx = b.new_context(**DESK)
                page = ctx.new_page()
                errs = []
                page.on('pageerror', lambda e: errs.append(f'pageerror {e}'[:300]))
                page.on('console', lambda m: errs.append(f'console {m.text}'[:300]) if m.type == 'error' else None)
                rec = {'side': side, 'label': label, 'url': f'{base}index.html?{query}'}
                ts = time.time()
                try:
                    boot(page, base, query, a.clock, errs)
                    r, shots = shoot_move(page, a, a.clock, lambda ph: os.path.join(out, f'{side}_{PHASES.index(ph) + 1}_{ph}.png'))
                    rec.update(r)
                    for ph in PHASES:
                        cells[(ph, side)] = shots.get(ph) or {'fail': f'{ph}: no still (move ended early?)'}
                        ok += ph in shots
                        fail += ph not in shots
                except Exception as ex:  # noqa: BLE001
                    rec['fail'] = str(ex)[:300]
                    for ph in PHASES:
                        cells[(ph, side)] = {'fail': f'{side}: {ex}'[:300]}
                    fail += len(PHASES)
                rec['seconds'] = round(time.time() - ts, 1)
                rec['errors'] = errs[:8]
                nerr += len(errs)
                recs.append(rec)
                print(f"  {side}: {'FAIL ' + rec['fail'] if rec.get('fail') else 'ok'} ({rec['seconds']} s, {len(errs)} page errors)", flush=True)
                ctx.close()
            b.close()
        heads = {s: git_head(r) for s, r in (('branch', a.branch_root), ('base', a.base_root)) if r}
        title = f'fxstrip {a.ability} ({a.cls}) in {a.scene}: seed 20261119, paused, clock {a.clock} s, 1/60 s frames'
        path = sheet(os.path.join(out, 'sheet.png'), title, [(p, PHASE_LABEL[p]) for p in PHASES], [(s, l) for s, l, _ in sides], cells)
        with open(os.path.join(out, 'strip.json'), 'w', encoding='utf-8') as f:
            json.dump({'ability': a.ability, 'cls': a.cls, 'scene': a.scene, 'query': query, 'heads': heads, 'runs': recs,
                       'seconds': round(time.time() - t0, 1)}, f, indent=1)
    finally:
        stop_trees(procs)
    killer.cancel()
    print(f'FXSTRIP: ok={ok} fail={fail} errors={nerr} seconds={round(time.time() - t0, 1)} sheet={path}', flush=True)
    sys.exit(1 if fail else 0)


if __name__ == '__main__':
    main()
