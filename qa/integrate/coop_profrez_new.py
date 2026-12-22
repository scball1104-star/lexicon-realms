"""The parts of coop_profrez.py that need the 12/22 change: set aside and pick up, the grey Rez reasons, the body."""


def professions(every, H, G, ids, M):
    """Set aside and pick up with real presses, host and guest, checked on the host and in the presser's own view."""
    for p in every:
        i = ids[p.name]
        M.set_profs(H, i, ['mining', 'smithing', 'cooking'])
        H.ev('(i) => { __realms.world.get(i).prof.skills.smithing = { v: 87, rank: 3 }; }', i)
        M.wait(every, lambda: p.ev('((__realms.hud().prof || {}).skills.smithing || {}).v') == 87, 'skills on screen')
        n = H.ev(f'__realms.world.get({i}).prof.recipes.length')
        p.ev('() => { __realms.ui.act.close("prof"); __realms.ui.act.profOpen({ mode: "book", tab: "smithing" }); }')
        M.shot(p, f'prof_{p.name}_1_smithing'); p.press_button('Set aside Smithing')
        M.wait(every, lambda: H.ev(f'((__realms.world.get({i}).prof.aside || {{}}).smithing || {{}}).v') == 87, f'{p.name}: the press reached the host')
        M.see(every, p, 'Pick up Smithing', f'{p.name}: the set-aside page')
        M.shot(p, f'prof_{p.name}_2_aside')
        H.ev('(i) => { __realms.world.get(i).prof.skills.leatherwork = { v: 4, rank: 1 }; }', i)
        M.see(every, p, 'Set aside Leatherwork, pick up Smithing', f'{p.name}: the swap')
        M.shot(p, f'prof_{p.name}_3_swap')
        p.press_button('Set aside Leatherwork, pick up Smithing')
        M.wait(every, lambda: p.ev('((__realms.hud().prof || {}).skills.smithing || {}).v') == 87, f'{p.name}: Smithing is back at 87')
        M.check(H.ev(f'__realms.world.get({i}).prof.recipes.length') == n, f'{p.name}: all {n} recipes are back')
        for prof in ('mining', 'fishing'):
            M.set_profs(H, i, ['mining', 'inscription', 'cooking', 'first_aid', 'fishing'])
            H.ev('(i) => { const a = __realms.world.get(i).prof; a.aside = {}; for (const k of ["smithing", "herbalism", "skinning", "leatherwork", "tailoring", "alchemy"]) a.aside[k] = { v: 60, rank: 2, recipes: [] }; }', i)
            M.see(every, p, 'Alchemy', f'{p.name}: all eleven tabs')
            p.press_button({'mining': 'Mining', 'fishing': 'Fishing'}[prof])
            M.shot(p, f'prof_{p.name}_4_full_{prof}')
            M.check(M.topmost(p, {'mining': 'Set aside Mining', 'fishing': 'Set aside Fishing'}[prof]) == 'ok', f'{p.name}: {prof} button with eleven tabs')
        M.set_profs(H, i, ['mining'])


def rez_extra(every, H, G, ids, M):
    """The grey button's reasons reach a guest, release under the cast, ash, and waking from the body."""
    h, g = ids['Hosta'], ids['Gusta']
    fall = '(d) => { const w = __realms.world; w.internals.combat.kill(w.get(d), null); }'
    M.place(H, ids); H.ev(fall, h)
    H.ev(f'() => {{ __realms.world.get({g}).x += 256 * 13; }}')
    M.wait(every, lambda: G.ev('((__realms.ui.model.group || {}).party || [{}])[0].rezWhy') == 'range', 'the guest is too far')
    M.see(every, G, f'grp:rez:{h}', 'the grey Rez is there'); M.shot(G, 'why_far')
    G.press_button(f'grp:rez:{h}')
    M.wait(every, lambda: any('Too far away' in t for t in G.log_text()), 'the refusal reaches the guest in words')
    M.shot(G, 'why_far_told')
    H.ev(f'() => {{ const p = __realms.world.get({g}); p.x -= 256 * 13; p.inCombat = true; p.lastCombat = __realms.world.tick + 60; }}')
    M.wait(every, lambda: G.ev('((__realms.ui.model.group || {}).party || [{}])[0].rezWhy') == 'combat', 'the guest is in combat')
    M.shot(G, 'why_combat')
    H.ev(f'() => {{ const p = __realms.world.get({g}); p.inCombat = false; p.lastCombat = -99999; }}')
    M.wait(every, lambda: G.ev('((__realms.ui.model.group || {}).party || [{}])[0].rezWhy') is None, 'and out again')
    # from the body: the real click or tap on the fallen hero
    G.ev('__realms.redraw()')
    xy = M.wait(every, lambda: M.body_xy(G, h), 'the body can be picked on screen')
    if G.phone:
        G.page.touchscreen.tap(*xy)
    else:
        G.page.mouse.click(xy[0], xy[1], button='right')
    M.wait(every, lambda: H.ev(f'!!__realms.world.get({g}).rezCast'), 'a press on the body starts the cast')
    M.see(every, H, 'grp:release', 'the host can still release'); H.press_button('grp:release')
    M.wait(every, lambda: not H.ev(f'__realms.world.get({h}).dead'), 'the host released')
    M.wait(every, lambda: any('Hosta woke at the lantern' in t for t in G.log_text()), 'the guest is told they released')
    # lantern-ash: half the time
    M.place(H, ids); M.coop.results['ash'] = M.rez(every, H, H, G, ids, 'ash', item=2)
    M.check(M.coop.results['ash'][0] < 30 and H.ev(f"__realms.world.get({h}).bag.find((s) => s.item === 'lantern_ash').qty") == 1, 'one ash used')
