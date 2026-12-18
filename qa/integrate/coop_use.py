"""Party quest USE in a real co-op room (BACKLOG 187): a host and a friend, both on Valewyn's Stranded, one browser, two
contexts, everything on this PC (the relay signal of coop.py). Built like coop_kills.py.

    python tools/dev/serve.py --port 9215                                   (in another shell)
    timeout 900 python qa/integrate/coop_use.py http://127.0.0.1:9215/index.html

Each case resets both heroes' Stranded counts, lets one hero bandage a stranded villager with the real interact command
from his own page, and prints both counts in the sim AND in each hero's own HUD tracker (credit not shown on the
partner's screen is a failure) and the partner's chat line. Prints COOP_USE pass=<n> fail=<n> last.
"""
import json, sys, time
sys.argv = [sys.argv[0], sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:9215/index.html']
import coop
from coop import P, wait, join_by_code, pump
from playwright.sync_api import sync_playwright

Q = 'vw_stranded'
rows = []
SHOT = 'D:/LQOnline/roadmap/notes/fixups/coop_use_friend.png'


def setup(host):
    """Both heroes in Valewyn at level 4 with Stranded; the world stepped to high tide so the villagers are out."""
    host.ev('''(q) => { const w = __realms.world; let i = 0;
      for (const e of w.state.ents.filter((e) => e.kind === 'player')) { w.setLevel(e.id, 4); e.zone = 'valewyn'; e.x = (300 + i * 2) * 256; e.y = 106 * 256; i++;
        e.quests = { [q]: { state: 'active', counts: [0], at: 0 } }; e.questsDone = ['vw_wet_feet']; e.dead = false; e.hp = e.hpMax; } }''', Q)
    n = host.ev('''() => { const w = __realms.world; const up = () => w.state.ents.some((o) => /^vw_stranded_/.test(o.template || '') && !o.dead);
      let k = 0; for (; k < 5000 && !up(); k++) w.step(); for (let j = 0; j < 40; j++) w.step(); return up() ? k : -1; }''')
    print('stepped to high tide in', n, 'ticks', flush=True)


def calm(H):
    H.ev('''() => { for (const m of __realms.world.state.ents) if (m.kind === 'mob') { m.x = 10 * 256; m.y = 10 * 256; m.threat = {}; m.target = null; } }''')


def case(every, H, what, by, expect, place='', both=False):
    """Reset counts, run `place` (JS with w, A host, B friend), stand `by` (and with both, the other too) at a living
    villager, send interact from that hero's own page, wait out the 2 s bandage."""
    G = [p for p in every if p is not H][0]
    calm(H)
    vid = H.ev('''([q, code]) => { const w = __realms.world; const A = w.get(__realms.playerId), B = w.state.ents.find((e) => e.kind === 'player' && e.id !== A.id);
      for (const e of [A, B]) { e.quests[q] = { state: 'active', counts: [0], at: 0 }; e.dead = false; e.hp = e.hpMax; e.respawnAt = null; e.zone = 'valewyn'; e.target = null; e.autoOn = false; e.questChannel = null;
        e.qbag = (e.qbag || []).filter((x) => x.item !== 'vw_safe_villager'); e.x = 300 * 256; e.y = 106 * 256; }
      const o = w.state.ents.find((x) => /^vw_stranded_/.test(x.template || '') && !x.dead); if (!o) return null;
      new Function('w', 'A', 'B', code)(w, A, B); return o.id; }''', [Q, place])
    if vid is None:
        rows.append(False); print(f'FAIL {what}: no villager out', flush=True); return
    users = [H, G] if both else [H if by == 'host' else G]
    for u in users:
        uid = u.ev('__realms.playerId')
        H.ev('''([id, vid]) => { const w = __realms.world, e = w.get(id), o = w.get(vid); e.x = o.x + 256; e.y = o.y; e.hp = e.hpMax; }''', [uid, vid])
    for _ in range(6):
        pump(every); time.sleep(0.1)
    for u in users:
        u.ev(f'() => __realms.ui.act.send({{ t: "interact", id: {vid} }})')
    for _ in range(40):
        pump(every); time.sleep(0.1)
    sim = H.ev('''(q) => { const w = __realms.world, a = w.get(__realms.playerId), b = w.state.ents.find((e) => e.kind === 'player' && e.id !== a.id);
      return { host: a.quests[q].counts[0], friend: b.quests[q].counts[0], party: [a.party, b.party] }; }''', Q)
    seen = {n: p.ev('''(q) => { const h = __realms.snapshot().hud[__realms.playerId]; const r = (h.quests || []).find((x) => x.id === q || x.quest === q); return r ? r.rows[0] : null; }''', Q) for n, p in (('host', H), ('friend', G))}
    shown = {k: (v.get('cur', v.get('have')) if isinstance(v, dict) else v) for k, v in seen.items()}
    other = G if users[0] is H else H
    tell = [t for t in other.log_text()[-6:] if 'counts for you' in t]
    want_line = not both and expect[0] == expect[1]
    ok = [sim['host'], sim['friend']] == expect and [shown['host'], shown['friend']] == expect and (bool(tell) or not want_line)
    rows.append(ok)
    print(('PASS ' if ok else 'FAIL ') + f'{what}: sim {sim["host"]}/{sim["friend"]} screen {shown["host"]}/{shown["friend"]} expected {expect[0]}/{expect[1]} party {sim["party"]} partner line {tell[-1:]}', flush=True)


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
    print(f'COOP_USE pass={sum(rows)} fail={len(rows) - sum(rows)}', flush=True)


def run(b):
    H, G = P(b, 'Hosta'), P(b, 'Gusta', cls_steps=1)
    every = [H, G]
    H.press_button('Host a game')
    code = wait(every, lambda: H.ev('(document.getElementById("net-room-code") || {}).textContent || null'), 'room code')
    H.page.click('#net-host-close')
    join_by_code(every, G, code)
    wait(every, lambda: len(G.players()) == 2 and len(H.players()) == 2, 'both in')
    setup(H)
    case(every, H, 'host bandages, friend in town (far)', 'host', [1, 1])
    G.page.screenshot(path=SHOT)
    case(every, H, 'friend bandages, host in town (far)', 'friend', [1, 1])
    case(every, H, 'both bandage one villager at once', 'host', [1, 1], both=True)
    case(every, H, 'host bandages, friend dead', 'host', [1, 1], 'B.dead = true; B.hp = 0; B.respawnAt = 1e12;')
    case(every, H, 'host bandages, friend in another zone', 'host', [1, 0], "B.zone = __realms.content.start.zone; B.x = 40 * 256; B.y = 40 * 256;")


if __name__ == '__main__':
    main()
