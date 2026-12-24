"""Animation frame strips and a foot-slide measure, in the real game (3D, headless Chromium through Playwright).

    python tools/animpolish/strips.py --tag before [--port 9270] [--cls warden,mender,scribe,wayfinder,inkblade]
                                      [--looks 0,1] [--combat-looks 0] [--timeout 1500]

For each class and look (look 0 and 1 are the two bodies, male and female, for every class) it boots the game at a
field spot, stops the game loop and steps it by hand on a fixed clock (performance.now is replaced by a counter, so
every run sees the same 50 ms frames), then records:
  loco:   standing, the start of a run east, the run cycle, a turn north and back, the stop
  combat: (combat looks only) each ability on the bar against a sturdy foe, the auto attack, the foe's blows landing
Each frame is a crop round the hero from a low camera south of it (a run east is seen side on). Frames go to
qa/out/animpolish/<tag>/<cls><look>/<segment>_<n>.png and a strip per segment to <cls><look>_<segment>.png.

The foot measure: every frame, the world position of both balls of the feet; a foot within 4 cm of its lowest point
is planted, and how fast a planted foot moves over the ground is the slide (m/s; 0 is perfect). Printed per body
and written to qa/out/animpolish/<tag>/feet.json.

DEV harness only (?dev=1): it pokes the sim through window.__realms (level, known skills, a full bar, the foe's
health) and reads bones through globalThis.__lrActors, which the game never does. Every wait is bounded. The last
line is STRIPS_DONE: ok=<n> fail=<n> errors=<n>.
"""
import argparse, json, os, subprocess, sys, threading, time, urllib.request
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
_R3D = os.path.join(ROOT, 'qa', 'integrate', 'r3d.py')
r3d = type(sys)('r3d_driver')
r3d.__file__ = _R3D
exec(compile(open(_R3D, encoding='utf-8').read().split(chr(10) + 'ONLY = set(')[0], _R3D, 'exec'), r3d.__dict__)

SPOT = ('world', 214, 150, 'gorse_boar')
CAST = {'scribe_inkbolt': 2.0, 'scribe_bracket': 1.5, 'mender_kindle': 1.5, 'mender_mend': 2.0, 'mender_chorus': 2.5, 'wayfinder_aimed_shot': 2.0}

CLOCK = """(() => { const R = window.__realms; R.pause(); let T = performance.now(); performance.now = () => T;
  window.__adv = (ms) => { T += ms; }; return T; })()"""
SETUP = """((cls) => { const R = window.__realms, w = R.world, e = w.get(R.playerId);
  const ids = R.content.classes[cls].abilities.map((a) => a.id);
  for (const id of ids) if (!e.known.includes(id)) e.known.push(id);
  e.bar = ids.slice(0, 8); return ids; })"""
TOPUP = """((foeId) => { const R = window.__realms, w = R.world, e = w.get(R.playerId); if (e.res) e.res.cur = e.res.max; e.hp = e.hpMax; e.cds = {}; if (e.cooldowns) e.cooldowns = {};
  const f = w.get(foeId); if (f && !f.dead) { f.hp = f.hpMax; } return !!(f && !f.dead); })"""
# one 50 ms frame: a sim tick and a draw; then the hero's feet (world metres) and where it is on screen
STEP = """(() => { const R = window.__realms; window.__adv(50); R.step(1);
  const a = globalThis.__lrActors && globalThis.__lrActors.get(R.playerId); const p = R.player();
  const out = { hp: p ? p.hp : 0, moving: !!(p && p.moving) };
  if (a && a.body && a.body.ch) { const B = a.body.ch.bones, V = a.root.position.constructor, v = new V();
    const g = (n) => { B[n].getWorldPosition(v); return [+v.x.toFixed(4), +v.y.toFixed(4), +v.z.toFixed(4)]; };
    out.L = g('ball_l'); out.R = g('ball_r'); out.root = [+a.root.position.x.toFixed(4), +a.root.position.y.toFixed(4), +a.root.position.z.toFixed(4)];
    out.clip = a.body.anim ? a.body.anim.name : null; out.lr = a.body.ch.lr ? a.body.ch.lr.name : null; }
  const c = __drv.entCss(R.playerId); out.css = c; return out; })()"""


def up(port):
    try:
        urllib.request.urlopen(f'http://127.0.0.1:{port}/index.html', timeout=2)
        return True
    except Exception:
        return False


class Rec:
    def __init__(self, g, outdir, crop=(320, 420)):
        self.g, self.outdir, self.crop = g, outdir, crop
        self.frames = []          # (segment, path, data)

    def frame(self, seg, shoot=True):
        d = self.g.ev(STEP)
        path = None
        if shoot and d.get('css'):
            x, y = d['css']
            w, h = self.crop
            n = sum(1 for f in self.frames if f[0] == seg)
            path = os.path.join(self.outdir, f'{seg}_{n:02d}.png')
            self.g.p.screenshot(path=path, clip={'x': max(0, x - w / 2), 'y': max(0, y - h * 0.62), 'width': w, 'height': h})
        self.frames.append((seg, path, d))
        return d

    def run(self, seg, n, every=1):
        for i in range(n):
            self.frame(seg, shoot=(i % every == 0))


def strip(paths, out, cell=150):
    paths = [p for p in paths if p]
    if not paths:
        return
    ims = [Image.open(p) for p in paths]
    w, h = ims[0].size
    k = cell / w
    cw, chh = cell, int(h * k)
    per = 12
    rows = (len(ims) + per - 1) // per
    sheet = Image.new('RGB', (cw * min(per, len(ims)), chh * rows), (20, 16, 30))
    for i, im in enumerate(ims):
        sheet.paste(im.resize((cw, chh)), ((i % per) * cw, (i // per) * chh))
    sheet.save(out)


def slide(frames):
    """planted-foot ground speed, m/s, over the frames of a steady run (skip the first 6: the start)"""
    out = []
    data = [f[2] for f in frames]
    for side in ('L', 'R'):
        ys = [d[side][1] for d in data if side in d]
        if not ys:
            continue
        lo = min(ys)
        for a, b in zip(data, data[1:]):
            if side in a and side in b and a[side][1] < lo + 0.04 and b[side][1] < lo + 0.04:
                out.append(((b[side][0] - a[side][0]) ** 2 + (b[side][2] - a[side][2]) ** 2) ** 0.5 / 0.05)
    out.sort()
    if not out:
        return None
    return {'median': round(out[len(out) // 2], 3), 'p90': round(out[int(len(out) * 0.9)], 3), 'n': len(out),
            'ground': round(((data[-1]['root'][0] - data[0]['root'][0]) ** 2 + (data[-1]['root'][2] - data[0]['root'][2]) ** 2) ** 0.5 / (0.05 * (len(data) - 1)), 3) if data and 'root' in data[0] else None}


def body(b, cls, look, combat, outroot, zoom):
    page = b.new_page(viewport={'width': 1280, 'height': 800})
    r3d.hook(page)
    g = r3d.Game(page, f'{cls}{look}_')
    od = os.path.join(outroot, f'{cls}{look}')
    os.makedirs(od, exist_ok=True)
    zone, x, y, mob = SPOT
    res = {}
    try:
        g.boot(f'r=3d&dev=1&zone={zone}&x={x}&y={y}&cls={cls}&look={look}&name=Ash&zoom={zoom}&tod=0.45')
        g.ev('window.__realms.dev.level(14)')
        ids = g.ev(SETUP, cls)
        time.sleep(1.5)
        g.ev(CLOCK)
        g.ev('(() => { const d = window.__realms.renderer.dev; d.camPitch = 14; d.camDist = 8; d.camLift = 0.3; })()')
        rec = Rec(g, od)
        rec.run('warm', 6, every=99)
        rec.run('idle', 3)
        page.keyboard.down('KeyD')
        rec.run('start', 10)
        rec.run('run', 18)
        page.keyboard.up('KeyD'); page.keyboard.down('KeyW')
        rec.run('turn', 8)
        page.keyboard.up('KeyW'); page.keyboard.down('KeyD')
        rec.run('turnback', 8)
        page.keyboard.up('KeyD')
        rec.run('stop', 12)
        # slowed (0.7x: the jog) and sneaking (an aura named like stealth, 0.8x: the sneak), run east again
        try:
            for seg, aura in (('slowed', "{ id: 'test_slowed', name: 'Slowed', kind: 'debuff', duration: 6, flags: ['slow'], mods: [{ stat: 'speed', mul: 0.7 }] }"),
                              ('sneak', "{ id: 'test_stealth', name: 'Sneak', kind: 'buff', duration: 6, mods: [{ stat: 'speed', add: -0.2 }] }")):
                g.ev(f"""(() => {{ const R = window.__realms, w = R.world, e = w.get(R.playerId), C = w.internals;
                  for (const a of [...e.auras]) if (/^test_/.test(a.id || (a.def && a.def.id))) e.auras.splice(e.auras.indexOf(a), 1);
                  C.combat.applyAura(e, e, {aura}, {{}}); }})()""")
                page.keyboard.down('KeyD')
                rec.run('warm', 8, every=99)
                rec.run(seg, 16)
                page.keyboard.up('KeyD')
                rec.run('warm', 10, every=99)
                res['slide_' + seg] = slide([f for f in rec.frames if f[0] == seg])
                res['clips_' + seg] = sorted(set(str(f[2].get('clip')) for f in rec.frames if f[0] == seg))
            g.ev("""(() => { const R = window.__realms, e = R.world.get(R.playerId); for (const a of [...e.auras]) if (/^test_/.test(a.id || (a.def && a.def.id))) e.auras.splice(e.auras.indexOf(a), 1); })()""")
        except Exception as ex:
            res['aura_error'] = str(ex)[:200]
            page.keyboard.up('KeyD')
        res['slide_run'] = slide([f for f in rec.frames if f[0] == 'run'])
        res['clips_run'] = sorted(set(str(f[2].get('clip')) for f in rec.frames if f[0] == 'run'))
        if combat:
            near = 2 if cls in ('warden', 'inkblade') else 4
            foe = g.ev(f"""(() => {{ const R = window.__realms, p = R.player();
              const id = R.world.spawnMob({{ mob: '{mob}', zone: p.zone, x: Math.floor(p.x / 16) + {near}, y: Math.floor((p.y - 1) / 16) }});
              const f = R.world.get(id); if (f) {{ f.hpMax = 999999; f.hp = 999999; f.level = 12; }} return id; }})()""")
            rec.run('warm', 4, every=99)
            xy = g.ev(f'__drv.entCss({foe})')
            if xy:
                page.mouse.click(xy[0], xy[1], button='left')
            rec.run('warm', 2, every=99)
            for i, ab in enumerate(ids[:6]):
                g.ev(TOPUP, foe)
                page.keyboard.press(f'Digit{i + 1}')
                n = int((CAST.get(ab, 0) + 0.9) / 0.05)
                rec.run(f'ab{i + 1}_{ab}', n, every=2 if n > 24 else 1)
                rec.run('warm', 14, every=99)
            # the auto attack and the foe's blows (a frame strip from the first blow that lands)
            xy = g.ev(f'__drv.entCss({foe})') or xy
            if xy:
                page.mouse.click(xy[0], xy[1], button='right')
            g.ev(TOPUP, foe)
            rec.run('auto', 30)
            last = None
            hits = []
            for i in range(80):
                d = rec.frame('hitscan', shoot=True)
                if last is not None and d['hp'] < last:
                    hits.append(i)
                last = d['hp']
                if len(hits) >= 2:
                    break
            res['hits_at'] = hits
        segs = []
        for f in rec.frames:
            if f[0] not in segs and f[0] != 'warm':
                segs.append(f[0])
        for s in segs:
            strip([f[1] for f in rec.frames if f[0] == s], os.path.join(outroot, f'{cls}{look}_{s}.png'))
        with open(os.path.join(od, 'frames.json'), 'w') as fh:
            json.dump([[f[0], f[2]] for f in rec.frames], fh)
        res['ok'] = True
    except Exception as ex:
        res['ok'] = False
        res['error'] = str(ex)[:300]
        print(f'{cls}{look}: FAIL {ex}', flush=True)
    page.close()
    return res


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--tag', default='before')
    ap.add_argument('--port', type=int, default=9270)
    ap.add_argument('--cls', default='warden,mender,scribe,wayfinder,inkblade')
    ap.add_argument('--looks', default='0,1')
    ap.add_argument('--combat-looks', default='0')
    ap.add_argument('--zoom', default='2')
    ap.add_argument('--timeout', type=int, default=1500)
    a = ap.parse_args()
    outroot = os.path.join(ROOT, 'qa', 'out', 'animpolish', a.tag)
    os.makedirs(outroot, exist_ok=True)
    killer = threading.Timer(a.timeout, lambda: (print('STRIPS_DONE: ok=0 fail=timeout', flush=True), os._exit(2)))
    killer.daemon = True
    killer.start()
    srv = None
    if not up(a.port):
        srv = subprocess.Popen([sys.executable, os.path.join(ROOT, 'tools', 'dev', 'serve.py'), '--port', str(a.port), '--idle-minutes', '20'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        print(f'serve.py pid={srv.pid} port={a.port}', flush=True)
        for _ in range(100):
            if up(a.port):
                break
            time.sleep(0.1)
    r3d.BASE = f'http://127.0.0.1:{a.port}/index.html'
    ok = fail = 0
    feet = {}
    try:
        with r3d.sync_playwright() as pw:
            b = pw.chromium.launch(headless=True, args=r3d.GPU, timeout=30000)
            try:
                for cls in a.cls.split(','):
                    for look in a.looks.split(','):
                        r = body(b, cls, int(look), look in a.combat_looks.split(','), outroot, a.zoom)
                        feet[f'{cls}{look}'] = r
                        if r.get('ok'):
                            ok += 1
                            print(f'STRIP {cls}{look}: slide_run={r.get("slide_run")} clips={r.get("clips_run")} slowed={r.get("slide_slowed")} {r.get("clips_slowed")} sneak={r.get("slide_sneak")} {r.get("clips_sneak")} hits={r.get("hits_at")}', flush=True)
                        else:
                            fail += 1
            finally:
                b.close()
    finally:
        if srv:
            srv.terminate()
            try:
                srv.wait(timeout=5)
            except subprocess.TimeoutExpired:
                srv.kill()
    with open(os.path.join(outroot, 'feet.json'), 'w') as fh:
        json.dump(feet, fh, indent=1)
    errs = [e for e in r3d.errors if not e.startswith('warning')]
    if errs:
        print('page errors:', errs[:8], flush=True)
    print(f'STRIPS_DONE: ok={ok} fail={fail} errors={len(errs)}', flush=True)


if __name__ == '__main__':
    main()
