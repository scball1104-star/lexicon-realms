"""foedebuffs (2026-12-18): in 3D, a foe with three party debuffs under its overhead bar (two yours, one a party mate's,
one with stacks, and a "+N"), and floating numbers coloured by school (burn, poison, crit, ink, and a heal on the mate),
at 1280x800 and 390x844 (phone).

    python tools/dev/serve.py --port 9011
    timeout 300 python qa/ui/foedebuff_shots.py http://127.0.0.1:9011/index.html <out dir>

Prints what the plate drew and FOEDEBUFF_SHOTS ok | fail.
"""
import sys, time
from playwright.sync_api import sync_playwright
BASE, OUT = (sys.argv[1:] + ['http://127.0.0.1:9011/index.html', 'D:/LQOnline/roadmap/notes/foedebuffs'][len(sys.argv) - 1:])[:2]
PUT = '''([ids, extra, dx, dy]) => { const R = __realms, w = R.world, C = w.internals, me = w.get(R.playerId);
  w.state.ents.filter((e) => e.kind === 'mob' && e.zone === me.zone && Math.hypot(e.x - me.x, e.y - me.y) < 60 * 256).forEach((e) => C.remove(e));
  w.state.ents.filter((e) => e.kind === 'player' && e.id !== me.id).forEach((e) => w.removePlayer(e.id));
  w.setParty(me.id, 1); const px = Math.floor(me.x / 256), py = Math.floor(me.y / 256);
  w.addPlayer({ name: 'Bram', cls: 'mender', zone: me.zone, x: px - 2, y: py + 1, level: 20, party: 1 });
  const all = new Map(), seen = new Set(); const walk = (o) => { if (!o || typeof o !== 'object' || seen.has(o)) return; seen.add(o); if (o.kind === 'debuff' && o.id) all.set(o.id, o); Object.values(o).forEach(walk); };
  [R.content.abilities, R.content.talents, R.content.mobAbilities, R.content.builds2].forEach(walk);
  const id = w.spawnMob({ mob: 'vw_mudsnapper', zone: me.zone, x: px + dx, y: py + dy }), m = w.get(id), mate = w.state.ents.find((e) => e.kind === 'player' && e.name === 'Bram');
  m.hp = Math.round(m.hpMax * 0.7); me.target = id; me.hp = me.hpMax;
  const put = (aid, src, stacks, secs) => { const def = all.get(aid); if (!def) throw new Error('no debuff ' + aid); m.auras.push({ id: aid, src, ab: null, stacks, startTick: w.tick, until: w.tick + 20 * secs, nextTick: null, absorb: 0, data: {}, def }); };
  // a buff on the foe itself and a debuff from nobody in the party must NOT show
  ids.forEach(([aid, who, n, secs]) => put(aid, who === 'me' ? me.id : who === 'mate' ? mate.id : id, n, secs));
  for (let i = 0; i < extra; i++) put(['b2_sundered', 'mender_brand', 'scribe_underline'][i], me.id, 1, 30);
  m.ai.leash = 1e9; m.stunQA = 1; return { mob: id, me: me.id, mate: mate.id }; }'''
DEB = [['warden_ember_sweep', 'me', 1, 12], ['inkblade_envenom', 'me', 3, 6], ['chilled', 'mate', 1, 4], ['sand_venom', 'foe', 1, 20]]
NUMS = '''([mob, me, mate]) => { const ev = (o) => ({ type: 'damage', src: me, dst: mob, result: 'hit', absorbed: 0, crit: false, periodic: false, ...o });
  return [ev({ ability: 'warden_ember_sweep', school: 'fire', amount: 12, periodic: true }), { type: 'heal', src: me, dst: mate, ability: 'mender_mend', amount: 30, crit: false, periodic: false },
    ev({ ability: 'inkblade_nick', school: 'nature', amount: 7, periodic: true }), ev({ ability: 'warden_strike', school: 'physical', amount: 48, crit: true }),
    ev({ ability: 'scribe_inkbolt', school: 'ink', amount: 22 })]; }'''
PLATE = '''() => { const R = __realms, r = R.renderer; return { is3d: !!r.is3d, ready: r.ready, frameMs: r.dev && r.dev.stats ? +r.dev.stats.avg.toFixed(2) : null }; }'''


def main():
    ok = True
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--mute-audio'])
        try:
            for w, h in ((1280, 800), (390, 844)):
                touch = w != 1280
                c = b.new_context(viewport={'width': w, 'height': h}, is_mobile=touch, has_touch=touch, device_scale_factor=2 if touch else 1)
                pg = c.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
                pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'favicon' not in m.text else None)
                pg.goto(BASE + '?dev=1&skiptitle=1&seed=3&r=3d&zone=valewyn&x=165&y=90', timeout=60000)
                pg.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=60000)
                pg.evaluate('__realms.dev.level(20)'); time.sleep(5)
                for name, extra in (('three', 0), ('more', 2)):
                    ids = pg.evaluate(PUT, [DEB, extra, *((1, -1) if touch else (2, -2))]); time.sleep(0.6)
                    # one after another (150 ms apart), as ticks and hits come in play
                    # the renderer's dev clock holds the picture still at 0.15 s after the last one (a screenshot takes longer than a number lives)
                    pg.evaluate('''(evs) => { const d = __realms.renderer.dev, t0 = performance.now() / 1000; evs.forEach((ev, i) => { d.clock = t0 + i * 0.15; __realms.renderer.feed([ev]); }); d.clock = t0 + evs.length * 0.15; }''', pg.evaluate(NUMS, [ids['mob'], ids['me'], ids['mate']]))
                    time.sleep(0.3)
                    st = pg.evaluate(PLATE); print(f'{w}x{h} {name}: {st}', flush=True)
                    nums = pg.evaluate('() => (__realms.renderer.dev.nums ? __realms.renderer.dev.nums.list : [])'); print('  numbers', nums, flush=True)
                    want = {'12': 'fire', '7': 'nature', '48': 'crit_y', '22': 'ink', '+30': 'heal'}
                    got = {n['text']: n['color'] for n in nums}
                    if any(got.get(k) != v for k, v in want.items()): ok = False; print('  WRONG colours', got)
                    if not st['is3d']: ok = False
                    pg.screenshot(path=f'{OUT}/foedebuffs_{name}_{w}x{h}.png')
                    pg.evaluate('() => { __realms.renderer.dev.clock = null; }')
                if errs: ok = False; print('errors', errs[:3])
                c.close()
        finally:
            b.close()
    print('FOEDEBUFF_SHOTS', 'ok' if ok else 'fail')


main()
