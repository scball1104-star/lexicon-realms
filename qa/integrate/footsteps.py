"""Footstep timing (BACKLOG 185): when a foot lands on screen against when the step sound starts, in the real game.

    python tools/dev/serve.py --port 9201                                   (in another shell)
    timeout 600 python qa/integrate/footsteps.py http://127.0.0.1:9201/index.html [--old] [--2d]

--old serves HEAD's synth_game.js and actors.js in place of the tree's (the before numbers). A foot "lands" when its
heel or ball comes back down to standing height, read from the drawn skeleton every frame (not from the game's own code). Prints one line per gait and FOOTSTEPS_DONE ok | fail.
"""
import json, subprocess, sys, time
from playwright.sync_api import sync_playwright
BASE = next((a for a in sys.argv[1:] if a.startswith('http')), 'http://127.0.0.1:9201/index.html')
OLD, TWOD = '--old' in sys.argv, '--2d' in sys.argv

REC = '''async ([ms, speed, aura, startStop]) => {
  const LANE = window.__lane; const R = __realms, w = R.world, me = w.get(R.playerId), out = { hits: [], snd: [], v: [], frames: 0, clip: {} };
  const count = () => Object.entries((R.audio.debug().synth || {}).played || {}).filter(([k]) => k.startsWith('step')).reduce((s, [, n]) => s + n, 0);
  let last = count();   me.auras = me.auras.filter((a) => !String(a.id).startsWith('qa_'));
  if (speed !== 1) me.auras.push({ id: 'qa_speed', src: me.id, stacks: 1, startTick: w.tick, until: null, nextTick: null, absorb: 0, data: {}, def: { id: 'qa_speed', name: 'QA', kind: 'buff', mods: [{ stat: 'speed', mul: speed }] } });
  if (aura) me.auras.push({ id: aura, src: me.id, stacks: 1, startTick: w.tick, until: null, nextTick: null, absorb: 0, data: {}, def: { id: aura, name: 'QA', kind: 'buff' } });
  if (w.internals.combat && w.internals.stats) w.internals.stats.recalc(me);
  me.zone = 'valewyn'; me.y = LANE[1] * 256; me.x = LANE[0] * 256; await new Promise((r) => setTimeout(r, 2500));
  const bones = {};
  if (R.renderer.is3d && R.renderer.dev && R.renderer.dev.scene) R.renderer.dev.scene.traverse((o) => { if (o.isBone && /^(ball|foot)_[lr]$/.test(o.name)) { let p = o, root = null; while (p) { if (p.parent && p.parent.name === 'actors') root = p; p = p.parent; } (bones[root ? root.id : 0] = bones[root ? root.id : 0] || []).push([o, root]); } });
  const V = R.player();
  const mine = Object.values(bones).sort((a, b) => Math.hypot(a[0][1].position.x - V.x / 16, a[0][1].position.z - V.y / 16) - Math.hypot(b[0][1].position.x - V.x / 16, b[0][1].position.z - V.y / 16))[0] || [];
  const tr = mine.map(() => []); last = count(); const t0 = performance.now();
  let dir = 'KeyD'; R.input.press(dir); const x0 = me.x; let turn = t0, px = me.x, dist = 0, down = true;
  while (performance.now() - t0 < ms) {
    await new Promise((r) => requestAnimationFrame(r));
    const t = performance.now(); out.frames++;
    dist += Math.abs(me.x - px); px = me.x;
    if (startStop) { if (down && t - turn > 900) { R.input.release(dir); down = false; turn = t; } else if (!down && t - turn > 700) { R.input.press(dir); down = true; turn = t; } }
    else if (t - turn > 3000) { R.input.release(dir); dir = dir === 'KeyD' ? 'KeyA' : 'KeyD'; R.input.press(dir); turn = t; }
    const n = count(); for (; last < n; last++) out.snd.push(Math.round(t - t0));
    mine.forEach(([b, root], i) => { const m = b.matrixWorld.elements; tr[i].push([t - t0, m[13] - root.position.y]); });
    const a = R.renderer.dev && R.renderer.dev.actor && R.renderer.dev.actor(R.playerId); if (a) out.clip[a.anim] = (out.clip[a.anim] || 0) + 1;
  }
  R.input.release(dir); me.auras = me.auras.filter((a) => !String(a.id).startsWith('qa_') && a.id !== aura); if (w.internals.stats) w.internals.stats.recalc(me);
  const UP = /stealth/.test(aura || '') ? 0.025 : 0.05, DN = /stealth/.test(aura || '') ? 0.012 : 0.03, low = (a) => { const q = a.map((x) => x[1]).sort((x, y) => x - y); return q[Math.floor(q.length * 0.1)] || 0; };
  for (const side of ['l', 'r']) {
    const f = tr[mine.findIndex(([b]) => b.name === 'foot_' + side)], b = tr[mine.findIndex(([x]) => x.name === 'ball_' + side)];
    if (!f || !b) continue;
    const lf = low(f), lb = low(b); let up = false;
    f.forEach(([t, y], i) => { const h = Math.min(y - lf, b[i][1] - lb); if (h > UP) up = true; else if (up && h < DN) { up = false; out.hits.push(Math.round(t)); } });
  }
  out.hits.sort((a, b) => a - b); out.pxps = Math.round(dist / 16 / (ms / 1000)); return out; }'''


# an open lane in Valewyn: 24 clear tiles in a row (the sim's own collision), as a start tile
LANE = '''() => { const z = __realms.content.zones.valewyn, w = __realms.world, me = w.get(__realms.playerId); __realms.dev.level(20); let best = null;
  const ok = (x, y) => { const c = z.collision && z.collision[y] && z.collision[y][x]; return c === '.' || c === 0; };
  const g = (x, y) => z.legend[z.ground[y][x]];
  for (let y = 90; y < 140 && !best; y++) for (let x = 150; x < 420 && !best; x++) { let n = 0; while (n < 24 && ok(x + n, y) && ok(x + n, y - 1) && /grass/.test(g(x + n, y))) n++; if (n >= 24) best = [x + 2, y]; }
  window.__lane = best; w.state.ents.filter((e) => e.kind === 'mob' && e.zone === 'valewyn').forEach((e) => w.internals.remove(e)); return best; }'''


def med(a): a = sorted(a); return a[len(a) // 2] if a else None


def gaps(a): return [y - x for x, y in zip(a, a[1:]) if y - x < 1400]


def main():
    ok = True
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--autoplay-policy=no-user-gesture-required', '--mute-audio'])
        try:
            pg = b.new_context(viewport={'width': 640, 'height': 400}).new_page()
            if OLD:
                for f in ('src/audio/synth_game.js', 'src/render3d/actors.js'):
                    body = subprocess.run(['git', 'show', f'HEAD:{f}'], capture_output=True, cwd='D:/lr_partyfix', timeout=30).stdout
                    pg.route(f'**/{f}*', lambda r, body=body: r.fulfill(body=body, content_type='text/javascript'))
            errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
            pg.goto(BASE + ('?dev=1&skiptitle=1&seed=3' + ('&r=2d' if TWOD else '&r=3d')), timeout=60000)
            pg.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=60000)
            pg.mouse.click(300, 200); pg.keyboard.press('KeyW')
            pg.wait_for_function('(__realms.audio.debug().synth || {}).bank && (__realms.audio.debug().synth.bankDone || __realms.audio.debug().synth.bank.rendered >= 40)', timeout=150000)
            print('lane', pg.evaluate(LANE))
            print('3d', pg.evaluate('!!__realms.renderer.is3d'), 'fps', pg.evaluate('__realms.fps()'), flush=True)
            for name, sp, aura, ss in (('run', 1, None, 0), ('slowed 30%', .7, None, 0), ('slowed 50% (walk)', .5, None, 0), ('sped up 30%', 1.3, None, 0), ('stealth', .7, 'qa_stealth', 0), ('wading', .6, 'realm_wading', 0), ('start and stop', 1, None, 1)):
                r = pg.evaluate(REC, [9000, sp, aura, ss]); h, s = r['hits'], r['snd']
                off = [min((x - y for y in h), key=abs) for x in s] if h else []
                gh, gs = gaps(h), gaps(s)
                print(f"{name}: {r['pxps']} px/s, clip {r['clip']}, frames {r['frames']}; feet {len(h)} every {med(gh)} ms; sound {len(s)} every {med(gs)} ms (min {min(gs or [0])}, max {max(gs or [0])}); sound minus nearest landing: median {med(off)} ms, within 80 ms {sum(abs(o) <= 80 for o in off)}/{len(off)}", flush=True)
                if not OLD and not TWOD and (not off or sum(abs(o) <= 80 for o in off) < .85 * len(off) or (not ss and abs(len(h) - len(s)) > 2)): ok = False
            print('errors', errs[:3])
        finally:
            b.close()
    print('FOOTSTEPS_DONE', 'ok' if ok else 'fail')


main()
