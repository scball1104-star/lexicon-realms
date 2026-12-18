"""Party kill XP and loot in a real co-op room (BACKLOG 200 and 201): a host and a friend, one browser, two contexts,
everything on this PC (the relay signal of coop.py). Built like coop_kills.py.

    python tools/dev/serve.py --port 9215                                   (in another shell)
    timeout 900 python qa/integrate/coop_xp.py http://127.0.0.1:9215/index.html

The foe is one with a sure quest drop (shrine bell shards) and both heroes hold the quest that wants it. Each case
places the friend, lets one hero kill the foe with the real target and attack commands from his own page, and prints
the XP each hero gained and the shards each holds, in the sim AND on that hero's own screen.
Prints COOP_XP pass=<n> fail=<n> last.
"""
import sys, time
sys.argv = [sys.argv[0], sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:9215/index.html']
import coop
from coop import P, wait, join_by_code, pump
from playwright.sync_api import sync_playwright

rows = []
SHARD = 'shrine_bell_shard'


def case(every, H, what, by, want, place=''):
    """want = [host gets XP and shards, friend gets XP and shards] (True/False each)."""
    G = [p for p in every if p is not H][0]
    H.ev('''([code, item]) => { const w = __realms.world; const A = w.get(__realms.playerId), B = w.state.ents.find((e) => e.kind === 'player' && e.id !== A.id);
      for (const m of w.state.ents) if (m.kind === 'mob') { m.x = 10 * 256; m.y = 10 * 256; m.threat = {}; m.target = null; }
      for (const e of [A, B]) { e.dead = false; e.hp = e.hpMax; e.respawnAt = null; e.zone = 'valewyn'; e.y = 108 * 256; e.target = null; e.autoOn = false;
        e.qbag = (e.qbag || []).filter((x) => x.item !== item); for (const s of Object.values(e.quests || {})) { s.counts = s.counts.map(() => 0); s.state = 'active'; } }
      A.x = 300 * 256; B.x = 302 * 256; new Function('w', 'A', 'B', code)(w, A, B); }''', [place, SHARD])
    for _ in range(6):
        pump(every); time.sleep(0.1)
    before = H.ev('''() => __realms.world.state.ents.filter((e) => e.kind === 'player').sort((a, b) => a.id - b.id).map((e) => e.xp + e.level * 1e7)''')
    screen0 = [p.ev('() => { const e = __realms.player(); return e.xp + e.level * 1e7; }') for p in (H, G)]
    killer = H if by == 'host' else G
    kid = killer.ev('__realms.playerId')
    mob = H.ev('''(id) => { const w = __realms.world, k = w.get(id); const mid = Object.keys(__realms.content.mobs).find((m) => ((__realms.content.mobs[m].loot || {}).table || []).some((t) => t.item === 'shrine_bell_shard' && t.chance >= 1));
      const e = w.get(w.spawnMob({ mob: mid, zone: k.zone, x: Math.floor(k.x / 256) + 1, y: Math.floor((k.y - 1) / 256) })); e.hp = 1; e.level = 4; return e.id; }''', kid)
    wait(every, lambda: killer.ev(f'__realms.snapshot().entities.some((e) => e.id === {mob})'), 'the killer sees the foe')
    killer.ev(f'() => {{ __realms.ui.act.send({{ t: "target", id: {mob} }}); __realms.ui.act.send({{ t: "attack", id: {mob} }}); }}')
    wait(every, lambda: H.ev(f'(__realms.world.get({mob}) || {{ dead: true }}).dead'), f'{what}: the foe dies', timeout=20)
    for _ in range(10):
        pump(every); time.sleep(0.1)
    after = H.ev('''() => __realms.world.state.ents.filter((e) => e.kind === 'player').sort((a, b) => a.id - b.id).map((e) => e.xp + e.level * 1e7)''')
    ids = H.ev('''() => __realms.world.state.ents.filter((e) => e.kind === 'player').sort((a, b) => a.id - b.id).map((e) => e.id)''')
    hid = H.ev('__realms.playerId')
    gain = {('host' if i == hid else 'friend'): after[k] - before[k] for k, i in enumerate(ids)}
    shards = H.ev('''(item) => { const w = __realms.world, a = w.get(__realms.playerId), b = w.state.ents.find((e) => e.kind === 'player' && e.id !== a.id);
      const n = (e) => (e.qbag || []).filter((x) => x.item === item).reduce((s, x) => s + x.qty, 0); return [n(a), n(b)]; }''', SHARD)
    screen = [p.ev('() => { const e = __realms.player(); return e.xp + e.level * 1e7; }') - s0 for p, s0 in zip((H, G), screen0)]
    got = [gain['host'] > 0 and shards[0] > 0, gain['friend'] > 0 and shards[1] > 0]
    seen = [screen[0] > 0, screen[1] > 0]
    ok = got == want and seen == want
    rows.append(ok)
    print(('PASS ' if ok else 'FAIL ') + f'{what}: XP gain sim host {gain["host"]:.0f} friend {gain["friend"]:.0f}, on screen {screen[0]:.0f}/{screen[1]:.0f}; shards {shards}; expected {want}', flush=True)


def main():
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        try:
            run(b)
        except Exception as e:
            rows.append(False); print('FAIL stopped:', str(e)[:600], flush=True)
        finally:
            b.close()
    print(f'errors {[e for e in coop.errors if "favicon" not in e][:4]}')
    print(f'COOP_XP pass={sum(rows)} fail={len(rows) - sum(rows)}', flush=True)


def run(b):
    H, G = P(b, 'Hosta'), P(b, 'Gusta', cls_steps=1)
    every = [H, G]
    H.press_button('Host a game')
    code = wait(every, lambda: H.ev('(document.getElementById("net-room-code") || {}).textContent || null'), 'room code')
    H.page.click('#net-host-close')
    join_by_code(every, G, code)
    wait(every, lambda: len(G.players()) == 2 and len(H.players()) == 2, 'both in')
    H.ev('''() => { const w = __realms.world, C = __realms.content; const q = Object.values(C.quests).find((x) => x.objectives.some((o) => o.kind === 'collect' && o.item === 'shrine_bell_shard'));
      for (const e of w.state.ents.filter((e) => e.kind === 'player')) { w.setLevel(e.id, 4); e.quests = { [q.id]: { state: 'active', counts: q.objectives.map(() => 0), at: 0 } }; } }''')
    case(every, H, 'host kills, friend beside', 'host', [True, True])
    case(every, H, 'host kills, friend 100 tiles off in the zone', 'host', [True, True], 'B.x = 400 * 256;')
    case(every, H, 'friend kills, host 100 tiles off', 'friend', [True, True], 'A.x = 400 * 256; B.x = 402 * 256;')
    case(every, H, 'host kills, friend dead and far', 'host', [True, False], 'B.dead = true; B.hp = 0; B.respawnAt = 1e12; B.x = 400 * 256;')
    case(every, H, 'host kills, friend in another zone', 'host', [True, False], 'B.zone = __realms.content.start.zone; B.x = 40 * 256; B.y = 40 * 256;')


if __name__ == '__main__':
    main()
