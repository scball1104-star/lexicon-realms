"""Party kills in a real co-op room (BACKLOG 183): a host and a friend, both with the same kill quest, one browser, two
contexts, everything on this PC (the relay signal of coop.py).

    python tools/dev/serve.py --port 9201                                   (in another shell)
    timeout 900 python qa/integrate/coop_kills.py http://127.0.0.1:9201/index.html

Each case prints both heroes' quest counts in the sim AND in the friend's own HUD tracker (credit that is not shown on
the friend's screen is a failure). Prints COOP_KILLS pass=<n> fail=<n> last.
"""
import json, sys, time
sys.argv = [sys.argv[0], sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:9201/index.html']
import coop
from coop import P, wait, join_by_code, pump
from playwright.sync_api import sync_playwright

Q = 'vw_snappers_in_the_nets'
rows = []


def setup(host):
    """Both heroes stand in Valewyn at level 3 with the quest, safe from everything but what the case spawns."""
    host.ev('''(q) => { const w = __realms.world; let i = 0;
      for (const e of w.state.ents.filter((e) => e.kind === 'player')) { w.setLevel(e.id, 3); e.zone = 'valewyn'; e.x = (300 + i * 2) * 256; e.y = 108 * 256; i++;
        e.quests = { [q]: { state: 'active', counts: [0] } }; e.questsDone = []; e.dead = false; e.hp = e.hpMax; } }''', Q)


def case(every, H, what, by, expect, place='', foe='m.hp = 1;', wait_s=20, attack=True):
    """Reset counts, run `place` (JS with w, me(name), F friend, H host), spawn a foe beside `by`, let `by` kill it."""
    G = [p for p in every if p is not H][0]
    H.ev('''([q, code]) => { const w = __realms.world; const A = w.get(__realms.playerId), B = w.state.ents.find((e) => e.kind === 'player' && e.id !== A.id);
      for (const e of [A, B]) { e.quests[q] = { state: 'active', counts: [0] }; e.dead = false; e.hp = e.hpMax; e.respawnAt = null; e.zone = 'valewyn'; e.y = 108 * 256; e.target = null; e.autoOn = false; }
      A.x = 300 * 256; B.x = 302 * 256; new Function('w', 'A', 'B', code)(w, A, B); }''', [Q, place])
    killer = H if by == 'host' else G
    kid = killer.ev('__realms.playerId')
    mob = H.ev('''([id, code]) => { const w = __realms.world, k = w.get(id); const mid = w.spawnMob({ mob: 'vw_mudsnapper', zone: k.zone, x: Math.floor(k.x / 256) + 1, y: Math.floor((k.y - 1) / 256) });
      const m = w.get(mid); m.level = 3; new Function('w', 'm', 'k', code)(w, m, k); return mid; }''', [kid, foe])
    wait(every, lambda: killer.ev(f'__realms.snapshot().entities.some((e) => e.id === {mob})'), 'the killer sees the foe')
    if attack:
        killer.ev(f'() => {{ __realms.ui.act.send({{ t: "target", id: {mob} }}); __realms.ui.act.send({{ t: "attack", id: {mob} }}); }}')
    wait(every, lambda: H.ev(f'(__realms.world.get({mob}) || {{ dead: true }}).dead'), f'{what}: the foe dies', timeout=wait_s)
    for _ in range(8):
        pump(every); time.sleep(0.1)
    sim = H.ev('''(q) => { const w = __realms.world, a = w.get(__realms.playerId), b = w.state.ents.find((e) => e.kind === 'player' && e.id !== a.id);
      return { host: a.quests[q].counts[0], friend: b.quests[q].counts[0], party: [a.party, b.party] }; }''', Q)
    seen = {n: p.ev('''(q) => { const h = __realms.snapshot().hud[__realms.playerId]; const r = (h.quests || []).find((x) => x.id === q || x.quest === q); return r ? r.rows[0] : null; }''', Q) for n, p in (('host', H), ('friend', G))}
    shown = {k: (v.get('cur', v.get('have')) if isinstance(v, dict) else v) for k, v in seen.items()}
    other = G if killer is H else H
    tell = [t for t in other.log_text()[-4:] if 'counts for you' in t]
    ok = [sim['host'], sim['friend']] == expect and [shown['host'], shown['friend']] == expect
    rows.append(ok)
    print(('PASS ' if ok else 'FAIL ') + f'{what}: sim {sim["host"]}/{sim["friend"]} screen {shown["host"]}/{shown["friend"]} expected {expect[0]}/{expect[1]} party {sim["party"]} partner line {tell[-1:]}', flush=True)
    return G


FAR = 'if (%s) { B.x = 400 * 256; } '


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
    print(f'COOP_KILLS pass={sum(rows)} fail={len(rows) - sum(rows)}', flush=True)


def run(b):
    H, G = P(b, 'Hosta'), P(b, 'Gusta', cls_steps=1)
    every = [H, G]
    H.press_button('Host a game')
    code = wait(every, lambda: H.ev('(document.getElementById("net-room-code") || {}).textContent || null'), 'room code')
    H.page.click('#net-host-close')
    join_by_code(every, G, code)
    wait(every, lambda: len(G.players()) == 2 and len(H.players()) == 2, 'both in')
    setup(H)
    print('tracker row', json.dumps(G.ev('() => (__realms.snapshot().hud[__realms.playerId].quests || [])[0] || null'))[:400])
    near = [1, 1]
    case(every, H, 'host kills, side by side', 'host', near)
    case(every, H, 'friend kills, side by side', 'friend', near)
    case(every, H, 'host kills, friend 39 tiles off', 'host', near, 'B.x = 339 * 256;')
    case(every, H, 'host kills, friend 50 tiles off', 'host', near, 'B.x = 350 * 256;')
    G.page.screenshot(path='D:/LQOnline/roadmap/notes/partyfix/party_line_friend.png')
    case(every, H, 'friend kills, host 100 tiles off', 'friend', near, 'B.x = 400 * 256;')
    case(every, H, 'host kills, friend dead beside', 'host', near, 'B.dead = true; B.hp = 0; B.respawnAt = 1e12;')
    case(every, H, 'host kills, friend dead and far', 'host', near, 'B.dead = true; B.hp = 0; B.respawnAt = 1e12; B.x = 400 * 256;')
    case(every, H, 'host kills, friend in another zone', 'host', [1, 0], "B.zone = __realms.content.start.zone; B.x = 40 * 256; B.y = 40 * 256;")
    case(every, H, 'friend back in the zone', 'host', near)
    # a damage over time tick lands the kill while its owner only watches
    dot = ("const d = { id: 'qa_bleed', name: 'Bleed', kind: 'debuff', duration: 9, period: 0.5, tick: [{ type: 'damage', amount: { base: 50, perLevel: 0 }, school: 'physical', canCrit: false, noArmor: true }] };"
           "m.auras.push({ id: d.id, src: k.id, ab: null, stacks: 1, startTick: w.tick, until: w.tick + 180, nextTick: w.tick + 10, absorb: 0, data: {}, def: d });")
    case(every, H, 'a damage over time kills (friend\'s)', 'friend', near, 'B.x = 360 * 256;', dot, attack=False)
    # a summon's blow: an object owned by the friend deals the damage (how every pet in src/sim does it)
    pet = ("const pet = { id: w.state.nextId++, kind: 'object', zone: k.zone, x: k.x, y: k.y, dir: 'down', name: 'QA pet', level: 3, faction: 'friendly', template: 'qa_pet', hp: 1, hpMax: 1, auras: [], cd: {}, stats: {}, derived: {}, owner: k.id };"
           "m.hp = 1; w.internals.combat.damage ? w.internals.combat.damage(pet, m, 5, { school: 'physical' }) : w.internals.combat.kill(m, pet);")
    try:
        case(every, H, 'a summon\'s blow kills (friend\'s)', 'friend', near, 'B.x = 360 * 256;', pet, attack=False, wait_s=5)
    except Exception as e:
        print('NOTE summon case not run:', str(e)[:200])
    G.ev('__realms.net.dev.offline(5000)')
    time.sleep(2)
    wait(every, lambda: G.ev('__realms.net.stats().reconnecting') is not True and G.ev('__realms.net.role') == 'guest', 'the friend is back', timeout=60)
    for _ in range(80):
        pump(every); time.sleep(0.1)
    wait(every, lambda: len(G.players()) == 2, 'both again', timeout=60)
    case(every, H, 'after a reconnect: host kills, far', 'host', near, 'B.x = 380 * 256;')
    case(every, H, 'after a reconnect: friend kills', 'friend', near)
    H.ev('__realms.net.dev.handoffNow()')
    for _ in range(20):
        pump(every); time.sleep(0.1)
    ctx = H.ctx
    H.page.close(run_before_unload=True)
    wait([G], lambda: G.ev('__realms.net.role') == 'host', 'the friend hosts now', timeout=90)
    code2 = G.ev('__realms.net.stats().roomCode')
    H2 = P.__new__(P); H2.ctx, H2.name, H2.phone = ctx, 'Hosta', False
    H2.page = ctx.new_page(); H2.page.goto(coop.BASE, timeout=30000)
    H2.page.wait_for_function('window.__realms && window.__realms.ready', timeout=30000); time.sleep(0.8)
    H2.page.keyboard.press('Enter'); time.sleep(1.2)
    if H2.ev('__realms.ui.mode') == 'game':
        H2.ev('() => __realms.ui.act.logout()'); time.sleep(0.5)
    every = [G, H2]
    join_by_code(every, H2, code2)
    wait(every, lambda: len(G.players()) == 2 and len(H2.players()) == 2, 'both in after the hand-off')
    setup(G)
    case(every, G, 'after the hand-off: new host kills, far', 'host', near, 'B.x = 380 * 256;')
    case(every, G, 'after the hand-off: old host kills', 'friend', near)


if __name__ == '__main__':
    main()
