"""Debuffs under the target frame, the boss frame and beside a party frame (BACKLOG 184), at 1280x800, 390x844, 844x390.

    python tools/dev/serve.py --port 9201
    timeout 300 python qa/ui/debuff_shots.py http://127.0.0.1:9201/index.html <out dir>

Also checks that no debuff icon overlaps another HUD piece drawn the same frame. Prints DEBUFF_SHOTS ok | fail.
"""
import json, sys, time
from playwright.sync_api import sync_playwright
BASE, OUT = (sys.argv[1:] + ['http://127.0.0.1:9201/index.html', 'D:/LQOnline/roadmap/notes/partyfix'][len(sys.argv) - 1:])[:2]
PUT = '''([kind, ids, friend, friends]) => { const R = __realms, w = R.world, C = w.internals, me = w.get(R.playerId);
  w.state.ents.filter((e) => e.kind === 'mob' && e.zone === me.zone && Math.hypot(e.x - me.x, e.y - me.y) < 60 * 256).forEach((e) => C.remove(e));
  w.state.ents.filter((e) => e.kind === 'player' && e.id !== me.id).forEach((e) => w.removePlayer(e.id));
  w.setParty(me.id, 1); const px = Math.floor(me.x / 256), py = Math.floor(me.y / 256);
  for (let i = 0; i < friends; i++) w.addPlayer({ name: ['Bram', 'Tess', 'Wren'][i], cls: ['mender', 'scribe', 'warden'][i], zone: me.zone, x: px - 2 - i, y: py, level: 20, party: 1 });
  const all = new Map(), seen = new Set(); const walk = (o) => { if (!o || typeof o !== 'object' || seen.has(o)) return; seen.add(o); if (o.kind === 'debuff' && o.id) all.set(o.id, o); Object.values(o).forEach(walk); };
  [R.content.abilities, R.content.talents, R.content.mobAbilities, R.content.builds2].forEach(walk);
  const id = w.spawnMob({ mob: kind, zone: me.zone, x: px + 4, y: py }), m = w.get(id), mate = w.state.ents.find((e) => e.name === 'Bram');
  m.hp = Math.round(m.hpMax * 0.7); me.target = id; me.hp = me.hpMax;
  const put = (e, src, aid, stacks, i) => { const def = all.get(aid); if (!def) throw new Error('no debuff ' + aid); e.auras.push({ id: aid, src, ab: null, stacks, startTick: w.tick, until: w.tick + 20 * (4 + i * 3), nextTick: null, absorb: 0, data: {}, def }); };
  ids.forEach(([aid, mine, n], i) => put(m, mine ? me.id : mate ? mate.id : id, aid, n || 1, i));
  if (mate) friend.forEach((aid, i) => put(mate, id, aid, 1, i));
  m.ai.leash = 1e9; m.stunQA = 1; return m.name; }'''
MANY = [['inkblade_envenom', 1, 3], ['warden_ember_sweep', 1], ['wayfinder_hunters_mark', 0], ['scribe_scrawl', 1], ['b2_sundered', 0], ['inkblade_bleed_line', 0], ['mender_brand', 1], ['mender_still_air', 0], ['scribe_underline', 0], ['inkblade_ink_poison', 0]]
CASES = [('foe', 'vw_mudsnapper', [['warden_ember_sweep', 1], ['inkblade_envenom', 1, 3], ['wayfinder_pinning_shot', 0]], ['chilled'], 1),
         ('many', 'vw_mudsnapper', MANY, ['chilled', 'sand_venom', 'leech_latch', 'boar_stun'], 3), ('boss', None, MANY, ['chilled'], 1), ('elite', None, MANY[:4], [], 1), ('rare', None, MANY[:4], [], 0)]
OVER = '''() => { const R = __realms.ui.regions, A = R.filter((r) => r.kind === 'aura'), B = R.filter((r) => ['party', 'target', 'player', 'button'].includes(r.kind) || /tray/.test(r.label || ''));
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; const bad = [];
  for (const a of A) for (const b of [...B, ...A]) if (a !== b && hit(a.rect, b.rect)) bad.push([a.id, b.kind, b.label || b.id]); return { n: A.length, bad: bad.slice(0, 5), tips: A.slice(0, 12).map((a) => a.tip.title + ': ' + a.tip.body) }; }'''


def main():
    ok = True
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--mute-audio'])
        try:
            for w, h in ((1280, 800), (390, 844), (844, 390)):
                touch = w != 1280
                c = b.new_context(viewport={'width': w, 'height': h}, is_mobile=touch, has_touch=touch, device_scale_factor=2 if touch else 1)
                pg = c.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
                pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'favicon' not in m.text else None)
                pg.goto(BASE + '?dev=1&skiptitle=1&seed=3&r=3d&zone=valewyn&x=165&y=90', timeout=60000)
                pg.wait_for_function('window.__realms && (window.__realms.ready || window.__realms.error)', timeout=60000)
                pg.evaluate('__realms.dev.level(20)'); time.sleep(5)
                kinds = pg.evaluate('''() => { const M = __realms.content.mobs, f = (t) => Object.keys(M).find(t); return { boss: f((k) => M[k].boss), elite: f((k) => M[k].elite && !M[k].boss), rare: f((k) => M[k].rare) }; }''')
                for name, kind, ids, friend, n in CASES:
                    who = pg.evaluate(PUT, [kind or kinds[name], ids, friend, n])
                    if name == 'boss':   # the boss frame and a cast bar, as a fight shows them
                        pg.evaluate('''() => { const w = __realms.world, o = w.snapshot.bind(w); if (!w.__qa) { w.__qa = 1; } }''')
                    pg.evaluate('() => { const w = __realms.world, m = w.get(w.get(__realms.playerId).target); m.cast = { ability: Object.keys(__realms.content.mobAbilities)[0], kind: "cast", startTick: w.tick, endTick: w.tick + 200, target: __realms.playerId }; }') if name != 'rare' else None
                    time.sleep(0.7)
                    r = pg.evaluate(OVER); print(f'{w}x{h} {name} ({who}): {r["n"]} icons, overlaps {r["bad"]}', flush=True)
                    if name in ('foe', 'many') and w == 1280: print('  ' + '\n  '.join(r['tips']))
                    if not r['n'] or r['bad']: ok = False
                    if name == 'foe' and w == 1280:
                        xy = pg.evaluate('''() => { const R = __realms, r = R.ui.regions.find((o) => o.kind === 'aura'), l = R.renderer.layout, d = devicePixelRatio || 1; return [(l.ox + (r.rect.x + 8) * l.base) / d, (l.oy + (r.rect.y + 8) * l.base) / d]; }''')
                        pg.mouse.move(*xy); time.sleep(0.3)
                    pg.screenshot(path=f'{OUT}/debuff_{name}_{w}x{h}.png')
                    pg.mouse.move(w // 2, h // 2) if not touch else None
                if errs: ok = False; print('errors', errs[:3])
                c.close()
        finally:
            b.close()
    print('DEBUFF_SHOTS', 'ok' if ok else 'fail')


main()
