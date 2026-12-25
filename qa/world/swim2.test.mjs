// Under the Water, slice 2 (BACKLOG 228; D:/LQOnline/underwater/BRIEF.md "Slice 2"): the Gill Charm and quest 3, kelp and
// the Kelp Draught (breath for one dive; speed after the Gift), the Reef Seahorse and the mount medium rule, the Mender's
// and Warden's water rules, the six caves under old maps, and the save round trip of everything slice 2 keeps.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from '../tests/_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { applyUnderwater, UW_ZONES, SEAHORSE_ABILITY } from '../../src/data/underwater_content.js';
import { createWorld } from '../../src/sim/world.js';
import { bagAdd } from '../../src/sim/loot.js';
import { TICK_HZ } from '../../src/sim/constants.js';
import { SWIM, KIT, WORDS, PAGES, PAGE_AT, WATER_RULES, SEAHORSE, KELP_RECIPE } from '../../src/data/underwater.js';
import { UW_ITEMS } from '../../src/data/underwater_quests.js';
import { DIVE_SPOTS, UW_QUESTS, UW_MOBS } from '../../src/data/underwater_quests.js';
import { usable } from '../../src/input/input.js';
import { UW_RECIPES } from '../../src/data/underwater_content.js';
import { recipeSourceText, addProfRecipes } from '../../src/ui/prof_ui.js';
import { createBreathUI } from '../../src/ui/breath.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASE = buildContent();
const UC = applyUnderwater(BASE);
const T = 256;
const tileOf = (e) => [Math.floor(e.x / T), Math.floor((e.y - 1) / T)];
const KIT1 = { kit: ['reed_breather'], found: [], gift: false };
const KIT2 = { kit: ['reed_breather', 'gill_charm'], found: [], gift: false };
const UWZ = new Set(Object.keys(UW_ZONES));

const world = (seed = 31, content = UC) => createWorld({ seed, content });
function calm(w) { for (const m of w.state.ents) if (m.kind === 'mob' && UWZ.has(m.zone)) { m.dead = true; m.respawnAt = 1e9; m.hp = 0; } }
function run(w, n, cmds = null) { const out = []; for (let i = 0; i < n; i++) { if (cmds) cmds(i); out.push(...w.step()); } return out; }
const hero = (w, o = {}) => w.addPlayer({ name: o.name || 'Wren', cls: o.cls || 'warden', level: o.level || 26, swim: o.swim === undefined ? KIT1 : o.swim, ...o });
/** An open tile of an underwater zone far from air (no pocket or shaft near), with open tiles round it. */
function deepTile(zid, skip = 0) {
  const z = UC.zones[zid], u = z.underwater;
  for (let y = 1; y < z.h - 1; y++) for (let x = 1; x < z.w - 1; x++) {
    if (z.collision[y][x] !== '.') continue;
    if (u.pockets.some((p) => (x - p.x) ** 2 + (y - p.y) ** 2 <= (p.r + 3) ** 2)) continue;
    if (u.shafts.some((s) => Math.abs(x - s.x) < 4 && Math.abs(y - s.y) < 4)) continue;
    if (![[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].every(([dx, dy]) => z.collision[y + dy][x + dx] === '.')) continue;
    if (skip-- > 0) continue;
    return [x, y];
  }
  throw new Error('no deep tile in ' + zid);
}
/** The first open run of seven tiles in a row (with open rows above and below) in a zone. */
function rowOf(zid) {
  const c = UC.zones[zid].collision, ok = (x, y) => c[y] && (c[y][x] === '.');
  for (let y = 2; y < c.length - 2; y++) for (let x = 2; x < c[0].length - 9; x++) {
    let good = true;
    for (let k = 0; k < 7 && good; k++) good = ok(x + k, y) && ok(x + k, y - 1) && ok(x + k, y + 1);
    if (good) return [x, y];
  }
  throw new Error('no clear row in ' + zid);
}
const place = (e, tx, ty) => { e.x = tx * T + 128; e.y = ty * T + 200; };
const objAt = (w, zone, pred) => w.state.ents.find((o) => o.kind === 'object' && o.zone === zone && pred(o));
const mossaOf = (w) => w.state.ents.find((n) => n.kind === 'npc' && n.template === 'uw_mossa');
const give = (w, e, item, n) => bagAdd(e, item, n, null, UC);
const ridingAura = (e) => (e.auras || []).find((a) => a.def && a.def.flags && a.def.flags.includes('mounted')) || null;
/** Summon with Z and wait out the 1.5 s cast. */
function summon(w, id) { const ev = run(w, 40, (i) => { if (!i) w.enqueue(id, { t: 'mount' }); }); return ev; }
/** px a hero moves in one tick going left (after a step to get going). */
function stepLeft(w, id) { const e = w.get(id); w.enqueue(id, { t: 'move', dx: -1, dy: 0 }); w.step(); const x0 = e.x; w.enqueue(id, { t: 'move', dx: -1, dy: 0 }); w.step(); return x0 - e.x; }

export const tests = [
  { name: 'swim2: The Gill Charm (quest 3) from Mossa; a Gulper Eel can carry it; handing it in puts the charm in the kit: 60 s of breath', fn() {
    const q = UW_QUESTS.uw_gill_charm;
    eq(q.level, 26, 'quest 3 is level 26 (the brief)');
    eq(q.zone, 'drovers_reach', "in Drovers' Reach");
    eq(JSON.stringify(q.requires.quests), '["uw_river_kept"]', 'after quest 2');
    assert(UW_MOBS.uw_gulper_eel.loot.table.some((t) => t.item === 'uw_gill_charm_q' && t.quest === 'uw_gill_charm'), 'the gulpers swallowed it');
    const w = world(); calm(w);
    const id = hero(w, { zone: 'larchhill', x: 712, y: 268, questsDone: ['uw_wet_feet', 'uw_river_kept'] }); const e = w.get(id);
    const mossa = mossaOf(w);
    run(w, 2, (i) => { if (!i) w.enqueue(id, { t: 'quest_accept', quest: 'uw_gill_charm', npc: mossa.id }); });
    assert(e.quests.uw_gill_charm, 'quest 3 taken');
    eq(e.swim.kit.includes('gill_charm'), false, 'no charm yet');
    // the sump's gulpers: kill them until one coughs it up (the world's own drop roll)
    const gulpers = w.state.ents.filter((m) => m.kind === 'mob' && m.template === 'uw_gulper_eel');
    eq(gulpers.length, 4, 'four Gulper Eels in the Kennel Sump');
    e.zone = 'kennel_sump';
    let got = false;
    for (let k = 0; k < 60 && !got; k++) {
      const m = gulpers[k % gulpers.length];
      m.dead = false; m.hp = m.hpMax; m.x = e.x; m.y = e.y; m.threat = { [id]: 1 }; m.tagger = id; m.tapped = id;
      w.internals.combat.kill(m, e);
      run(w, 2);
      got = e.quests.uw_gill_charm.counts[0] >= 1;
    }
    assert(got, 'a Gulper Eel dropped the Swallowed Gill Charm');
    e.zone = 'larchhill'; e.x = mossa.x; e.y = mossa.y + T;
    const ev = run(w, 2, (i) => { if (!i) w.enqueue(id, { t: 'quest_turnin', quest: 'uw_gill_charm', npc: mossa.id }); });
    assert(e.questsDone.includes('uw_gill_charm'), 'handed in');
    assert(ev.some((x) => x.type === 'swim_learn' && x.id === id && x.kit === 'gill_charm'), 'the Gill Charm goes in the Dive Kit');
    eq(w.internals.swim.maxBreath(e), KIT.gill_charm.breath, 'the bar is the charm\'s');
    eq(KIT.gill_charm.breath / SWIM.breath.perTick / TICK_HZ, 60, 'the Gill Charm holds 60 s of the Shallows (the brief)');
    // under: 60 s, not 30
    const [dx, dy] = deepTile('kennel_sump');
    e.zone = 'kennel_sump'; place(e, dx, dy);
    e.uw.breath = w.internals.swim.maxBreath(e);
    run(w, 30 * TICK_HZ);
    assert(e.uw.breath > 0, 'still breathing after 30 s');
    eq(e.uw.breath, KIT.gill_charm.breath - 30 * TICK_HZ * SWIM.breath.perTick, 'half the charm\'s air left at 30 s');
    run(w, 30 * TICK_HZ);
    eq(e.uw.breath, 0, 'empty at exactly 60 s');
  } },
  { name: 'swim2: kelp nodes under the water: a swimmer gathers two; shared, first come; back in a minute; no swimmer, no kelp', fn() {
    const w = world(); calm(w);
    let n = 0; for (const z of Object.values(UW_ZONES)) n += (z.underwater.kelpNodes || []).length;
    const nodes = w.state.ents.filter((o) => o.kind === 'object' && o.kelp);
    eq(nodes.length, n, 'one kelp object for each kelp node of every underwater zone');
    for (const z of Object.values(UW_ZONES)) assert((z.underwater.kelpNodes || []).length >= 1, `${z.id} has kelp`);
    const k = nodes.find((o) => o.zone === 'larchwater_pool');
    const a = hero(w, { name: 'Ana', zone: 'larchwater_pool', x: 5, y: 4 }), b = hero(w, { name: 'Bo', zone: 'larchwater_pool', x: 5, y: 4 });
    const A = w.get(a), B = w.get(b);
    A.x = k.x; A.y = k.y; B.x = k.x; B.y = k.y;
    let ev = run(w, 2, (i) => { if (!i) { w.enqueue(a, { t: 'interact', id: k.id }); w.enqueue(b, { t: 'interact', id: k.id }); } });
    const loot = ev.find((x) => x.type === 'loot' && x.id === a);
    assert(loot && loot.items[0].item === 'uw_kelp' && loot.items[0].qty === SWIM.kelp.qty, 'two Sea Kelp');
    eq(ev.find((x) => x.type === 'swim_fail' && x.id === b).reason, 'kelp_gone', 'the second swimmer finds it picked');
    eq(w.snapshot().entities.find((o) => o.id === k.id).kelp.ready, false, 'the snapshot says it is picked');
    run(w, SWIM.kelp.regrowTicks);
    B.zone = k.zone; B.x = k.x; B.y = k.y; B.dead = false; B.hp = B.hpMax;    // (a minute under: Bo rose for air)
    ev = run(w, 2, (i) => { if (!i) w.enqueue(b, { t: 'interact', id: k.id }); });
    assert(ev.some((x) => x.type === 'loot' && x.id === b), 'grown back after a minute');
    const dry = hero(w, { name: 'Dry', swim: null, zone: 'larchwater_pool', x: 5, y: 4 }); const D = w.get(dry);
    run(w, SWIM.kelp.regrowTicks);
    D.zone = k.zone; D.x = k.x; D.y = k.y;
    ev = run(w, 2, (i) => { if (!i) w.enqueue(dry, { t: 'interact', id: k.id }); });
    eq(ev.find((x) => x.type === 'swim_fail' && x.id === dry).reason, 'cannot', 'a hero who cannot swim gets none');
    assert(usable({ kind: 'object', kelp: { ready: true } }, { swim: { can: true } }) && !usable({ kind: 'object', kelp: { ready: true } }, { swim: { can: false } }), 'kelp is usable only by a swimmer');
  } },
  { name: 'swim2: the Kelp Draught: a swimmer who cooks knows it; three kelp make one; +45 s for one dive (or the next); one a dive; with the Gift, 20% faster swimming for 2 minutes', fn() {
    eq(KELP_RECIPE.reagents[0].join(','), 'uw_kelp,3', 'three kelp');
    eq(SWIM.draught.breath / SWIM.breath.perTick / TICK_HZ, 45, '+45 s of the Shallows (the brief)');
    const w = world(); calm(w);
    const id = hero(w, { zone: 'larchhill', x: 712, y: 264, prof: { skills: { cooking: { v: 1, rank: 1 } }, recipes: [] } }); const e = w.get(id);
    let ev = run(w, 25);
    assert(e.prof.recipes.includes('uw_kelp_draught'), 'the swimmer who cooks knows the Kelp Draught');
    eq(ev.filter((x) => x.type === 'swim_recipe' && x.id === id).length, 1, 'told once');
    assert(e.swim.found.includes('r:kelp'), 'kept in the swim field');
    ev = run(w, 25); eq(ev.filter((x) => x.type === 'swim_recipe').length, 0, 'not told again');
    const nocook = hero(w, { name: 'Nocook', zone: 'larchhill', x: 712, y: 264 }); run(w, 25);
    assert(!(w.get(nocook).prof && (w.get(nocook).prof.recipes || []).includes('uw_kelp_draught')), 'no Cooking, no recipe');
    give(w, e, 'uw_kelp', 6);
    run(w, 200, (i) => { if (!i) w.enqueue(id, { t: 'prof_craft', recipe: 'uw_kelp_draught', qty: 2 }); });
    const have = (item) => (e.bag || []).filter((s) => s.item === item).reduce((t, s) => t + s.qty, 0);
    eq(have('uw_kelp_draught'), 2, 'two draughts made');
    eq(have('uw_kelp'), 0, 'from six kelp');
    // drunk on the surface: the next dive is 45 s longer
    const SW = w.internals.swim;
    ev = run(w, 2, (i) => { if (!i) w.enqueue(id, { t: 'use_item', item: 'uw_kelp_draught' }); });
    assert(ev.some((x) => x.type === 'swim_draught' && x.id === id && !x.under), 'drunk on the bank');
    eq(SW.maxBreath(e), KIT.reed_breather.breath + SWIM.draught.breath, 'the bar is 45 s bigger');
    ev = run(w, 2, (i) => { if (!i) w.enqueue(id, { t: 'use_item', item: 'uw_kelp_draught' }); });
    assert(ev.some((x) => x.type === 'swim_fail' && x.id === id && x.reason === 'had'), 'one a dive');
    eq(have('uw_kelp_draught'), 1, 'the second is not used up');
    run(w, 30);    // the surface fills the bigger bar
    const sp = objAt(w, 'larchhill', (o) => o.dive && o.dive.id === 'uw_dive_larchwater');
    e.x = sp.x; e.y = sp.y;
    run(w, 2, (i) => { if (!i) w.enqueue(id, { t: 'interact', id: sp.id }); });
    eq(e.zone, 'larchwater_pool', 'dived');
    const [dx, dy] = deepTile('larchwater_pool'); place(e, dx, dy);
    run(w, 30 * TICK_HZ);
    assert(e.uw.breath > 0, 'air left after 30 s (the draught: the breather alone is empty at 30 s)');
    run(w, 45 * TICK_HZ - 4);
    assert(e.uw.breath >= 0 && e.uw.breath <= 2 * SWIM.breath.perTick + 4, `75 s of breath in all (left ${e.uw.breath})`);
    // Rise: the draught is over
    place(e, 5, 3); run(w, 2, (i) => { if (!i) w.enqueue(id, { t: 'swim_rise' }); }); run(w, SWIM.riseTicks + 2);
    eq(e.zone, 'larchhill', 'up');
    eq(e.uw.draught, 0, 'the draught lasted one dive');
    eq(SW.maxBreath(e), KIT.reed_breather.breath, 'the bar is back to the breather\'s');
    // drunk under water: air at once
    e.x = sp.x; e.y = sp.y; run(w, 2, (i) => { if (!i) w.enqueue(id, { t: 'interact', id: sp.id }); });
    place(e, dx, dy); run(w, 10 * TICK_HZ);
    const before = e.uw.breath;
    run(w, 1, (i) => { if (!i) w.enqueue(id, { t: 'use_item', item: 'uw_kelp_draught' }); });
    eq(e.uw.breath, before + SWIM.draught.breath - SWIM.breath.perTick, 'under water: 45 s more air at once');
    // after the Gift of the Tide (slice 5's find, already in the save shape): 20% faster swimming for 2 minutes
    const g = hero(w, { name: 'Gift', zone: 'larchhill', x: 712, y: 262, swim: { kit: ['reed_breather'], found: [], gift: true } }); const G = w.get(g);
    run(w, 40, () => w.enqueue(g, { t: 'move', dx: -1, dy: 0 }));
    eq(UC.zones.larchhill.collision[tileOf(G)[1]][tileOf(G)[0]], '~', 'swimming');
    const slow = stepLeft(w, g);
    give(w, G, 'uw_kelp_draught', 1);
    ev = run(w, 1, (i) => { if (!i) w.enqueue(g, { t: 'use_item', item: 'uw_kelp_draught' }); });
    assert(ev.some((x) => x.type === 'swim_draught' && x.id === g && x.swift), 'the draught makes you swift');
    const a = G.auras.find((x) => x.id === 'uw_kelp_swift');
    assert(a, 'a Kelp Swiftness buff');
    eq(a.until - w.state.tick, SWIM.draught.swiftSecs * TICK_HZ - 0, 'for 2 minutes');
    const fast = stepLeft(w, g);
    assert(Math.abs(fast - slow * (1 + SWIM.draught.swift)) <= 1, `20% faster swimming (${fast} vs ${slow})`);
    eq(SW.maxBreath(G), KIT.reed_breather.breath, 'and no breath change (none is needed)');
  } },
  { name: 'swim2: the Reef Seahorse: Mossa sells it (500 gold, level 25); it rides only in water (+60% on swimming), dives with you, and is off at the shore', fn() {
    eq(SEAHORSE.price, 500, '500 gold'); eq(SEAHORSE.level, 25, 'level 25'); eq(SEAHORSE.speed, 0.6, '+60%'); eq(SEAHORSE.medium, 'water', 'a water mount');
    assert(UC.npcs.uw_mossa.vendor.items.some((s) => s.item === 'mount_reef_seahorse'), 'in Mossa\'s shop');
    eq(BASE.mounts.kinds.reef_seahorse, undefined, 'not in the flag-off mounts');
    eq(BASE.abilities.mount_reef_seahorse, undefined, 'nor its summon');
    eq(UC.mounts.shop.includes('reef_seahorse'), false, 'Wynn does not sell it');
    const w = world(); calm(w);
    const mossa = mossaOf(w);
    const low = hero(w, { name: 'Low', level: 24, gold: 600, zone: 'larchhill', x: 713, y: 270 });
    const id = hero(w, { level: 25, gold: 600, zone: 'larchhill', x: 713, y: 270 }); const e = w.get(id);
    for (const p of [w.get(low), e]) { p.x = mossa.x; p.y = mossa.y + T; }
    let ev = run(w, 2, (i) => { if (!i) { w.enqueue(low, { t: 'buy', npc: mossa.id, item: 'mount_reef_seahorse' }); w.enqueue(id, { t: 'buy', npc: mossa.id, item: 'mount_reef_seahorse' }); } });
    assert(ev.some((x) => x.type === 'inventory_fail' || (x.type === 'inv_fail') || (x.id === low && /fail/.test(x.type))), 'level 24 cannot buy it');
    assert(ev.some((x) => x.type === 'mount_learn' && x.id === id && x.kind === 'reef_seahorse'), 'bought');
    eq(e.gold, 100, 'for 500 gold');
    assert(e.swim.found.includes('m:reef_seahorse'), 'kept in the swim field too');
    const MT = w.internals.mounts;
    // on land: no land mount owned, so Z gives nothing (the seahorse will not come out of the water)
    ev = summon(w, id);
    assert(!MT.mountOf(e), 'no riding on land');
    assert(ev.some((x) => x.type === 'mount_fail' && x.id === id && x.reason === 'needs_water'), 'Z on land: only a water mount');
    // casting the summon off the bar on land fails too (requires.water)
    eq(SEAHORSE_ABILITY.requires.water, true, 'the summon needs water');
    ev = run(w, 2, (i) => { if (!i) w.enqueue(id, { t: 'cast', ability: 'mount_reef_seahorse' }); });
    assert(ev.some((x) => x.type === 'cast_fail' && x.src === id && x.reason === 'water'), 'the summon on land: not in water');
    // in the water: walk in, swim speed, then summon and ride
    e.x = 712 * T + 128; e.y = 262 * T + 200;
    run(w, 40, () => w.enqueue(id, { t: 'move', dx: -1, dy: 0 }));
    eq(UC.zones.larchhill.collision[tileOf(e)[1]][tileOf(e)[0]], '~', 'swimming');
    const swim = stepLeft(w, id);
    run(w, 2, () => w.enqueue(id, { t: 'stop' }));
    ev = summon(w, id);
    eq(MT.mountOf(e), 'reef_seahorse', 'riding the seahorse in the water');
    const ride = stepLeft(w, id);
    assert(Math.abs(ride - swim * (1 + SEAHORSE.speed)) <= 1, `+60% on swimming (${ride} vs ${swim})`);
    // it dives with you, and swims under
    run(w, 2, () => w.enqueue(id, { t: 'stop' }));
    const sp = objAt(w, 'larchhill', (o) => o.dive && o.dive.id === 'uw_dive_larchwater');
    e.x = sp.x; e.y = sp.y;
    run(w, 2, (i) => { if (!i) w.enqueue(id, { t: 'interact', id: sp.id }); });
    eq(e.zone, 'larchwater_pool', 'dived');
    eq(MT.mountOf(e), 'reef_seahorse', 'still on the seahorse under the water');
    run(w, 5);
    eq(MT.mountOf(e), 'reef_seahorse', 'and it stays (an underwater zone has no land mounts, but water is its medium)');
    // Rise: up on the bank, and off at the shore
    ev = run(w, SWIM.riseTicks + 4, (i) => { if (!i) w.enqueue(id, { t: 'swim_rise' }); });
    eq(e.zone, 'larchhill', 'up on the bank');
    assert(ev.some((x) => x.type === 'dismount' && x.id === id && x.reason === 'land'), 'off at the shore');
    assert(!MT.mountOf(e), 'not riding on land');
  } },
  { name: 'swim2: the mount medium: a land mount still slides off at the water; Z picks by medium; the pace rule runs per medium', fn() {
    const w = world(); calm(w);
    const id = hero(w, { zone: 'larchhill', x: 712, y: 262, mounts: ['bay_horse', 'lampfall_elk', 'reef_seahorse'] }); const e = w.get(id);
    const MT = w.internals.mounts;
    eq(MT.mediumOf('reef_seahorse'), 'water', 'the seahorse is a water mount');
    eq(MT.mediumOf('lampfall_elk'), 'land', 'the Elk a land one');
    eq(MT.bestSpeed(e, 'land'), 1.4, 'the land pace: the Elk');
    eq(MT.bestSpeed(e, 'water'), 0.6, 'the water pace: the seahorse (the Elk does not swim)');
    summon(w, id);
    assert(MT.mountOf(e) && MT.mountOf(e) !== 'reef_seahorse', 'Z on land: a land mount');
    eq(ridingAura(e).def.mods.find((m) => m.stat === 'speed').add, 1.4, 'at the Elk\'s pace');
    const ev = run(w, 40, () => w.enqueue(id, { t: 'move', dx: -1, dy: 0 }));
    assert(ev.some((x) => x.type === 'dismount' && x.id === id && x.reason === 'water'), 'a land mount: off at the water');
    run(w, 2, () => w.enqueue(id, { t: 'stop' }));
    summon(w, id);
    eq(MT.mountOf(e), 'reef_seahorse', 'Z in water: the seahorse');
    eq(ridingAura(e).def.mods.find((m) => m.stat === 'speed').add, 0.6, 'at the water pace, not the Elk\'s');
    // the flag-off world: no swim rules, every mount a land mount, the old pace (a quick check of the default)
    const off = createWorld({ seed: 2, content: BASE });
    const o = off.addPlayer({ name: 'Off', cls: 'warden', level: 26, mounts: ['bay_horse', 'lampfall_elk', 'reef_seahorse'] });
    eq(JSON.stringify(off.internals.mounts.owned(off.get(o))), '["bay_horse","lampfall_elk"]', 'without the flag the seahorse is not a mount at all');
    eq(off.internals.mounts.bestSpeed(off.get(o)), 1.4, 'the old pace rule');
  } },
  { name: 'swim2: the Mender\'s Chorus gives every friend it heals 10 s of breath under water (not on land)', fn() {
    eq(WATER_RULES.chorusBreath / SWIM.breath.perTick / TICK_HZ, 10, '10 s of the Shallows (the brief)');
    for (const where of ['under', 'land']) {
      const w = world(41); calm(w);
      const [dx, dy] = deepTile('larchwater_pool');
      const at = where === 'under' ? { zone: 'larchwater_pool', x: dx, y: dy } : { zone: 'larchhill', x: 712, y: 270 };
      const m = hero(w, { name: 'Mend', cls: 'mender', known: ['mender_chorus'], ...at }), f = hero(w, { name: 'Friend', ...at });
      const M = w.get(m), F = w.get(f);
      if (where === 'under') { place(M, dx, dy); place(F, dx + 1, dy); } else { F.x = M.x + T; F.y = M.y; }
      F.uw.breath = 300; M.uw.breath = 300;
      const ev = run(w, 70, (i) => { if (!i) w.enqueue(m, { t: 'cast', ability: 'mender_chorus' }); });
      assert(ev.some((x) => x.type === 'heal' && x.ability === 'mender_chorus' && x.dst === f), `${where}: the Chorus healed the friend`);
      const air = ev.filter((x) => x.type === 'swim_air');
      if (where === 'under') {
        const fa = air.find((x) => x.id === f);
        assert(fa && fa.by === m, 'the friend gets air from the Mender');
        eq(fa.amount, WATER_RULES.chorusBreath, '10 s of it');
        assert(air.some((x) => x.id === m), 'and the Mender too (the Chorus touches her)');
      } else eq(air.length, 0, 'on land: no air (nothing to breathe for)');
    }
  } },
  { name: 'swim2: the Warden\'s Taunt pulls the foe one tile toward her under water (a current; not on land)', fn() {
    eq(WATER_RULES.tauntPull, 16, 'one tile (16 px)');
    for (const where of ['under', 'land']) {
      const w = world(43);
      const zone = where === 'under' ? 'larchwater_pool' : 'larchhill';
      const mob = w.state.ents.find((x) => x.kind === 'mob' && x.zone === zone && !x.dead);
      for (const x of w.state.ents) if (x.kind === 'mob' && x !== mob) { x.dead = true; x.respawnAt = 1e9; }
      const id = hero(w, { cls: 'warden', known: ['warden_taunt'], zone, x: 5, y: 4 }); const e = w.get(id);
      const [lx, ly] = rowOf(zone);                       // a clear row: the foe at one end, the Warden five tiles on
      place(mob, lx, ly); place(e, lx + 5, ly); e.zone = zone;
      mob.ai.mode = 'idle';
      const d0 = Math.hypot(e.x - mob.x, e.y - mob.y);
      run(w, 1, () => w.enqueue(id, { t: 'target', id: mob.id }));
      const ev = run(w, 1, () => w.enqueue(id, { t: 'cast', ability: 'warden_taunt' }));
      assert(ev.some((x) => x.type === 'aura_add' && x.aura === 'warden_taunted' && x.dst === mob.id), `${where}: taunted`);
      const pull = ev.find((x) => x.type === 'swim_pull' && x.id === mob.id);
      if (where === 'under') {
        assert(pull && pull.by === id, 'a pull toward the Warden');
        assert(mob.forced, 'the foe is carried by the current');
        eq(pull.px, 16, 'one tile');
        const dir0 = [(e.x - mob.x) / d0, (e.y - mob.y) / d0], f = mob.forced;
        assert(f.vx * dir0[0] + f.vy * dir0[1] > 0, 'toward her');
        run(w, 6);
        const d1 = Math.hypot(e.x - mob.x, e.y - mob.y);
        assert(d0 - d1 >= 14 * 16, `carried at least the tile (${(d0 - d1) / 16} px; its own chase adds the rest)`);
      } else assert(!pull, 'on land: no pull');
    }
  } },
  { name: 'swim2: six more caves under old maps: each dive spot on deep water; each strongbox gives a good piece at your level and its page, once per hero', fn() {
    const six = ['uw_dive_kennels', 'uw_dive_ferry', 'uw_dive_tarn', 'uw_dive_ford', 'uw_dive_widow', 'uw_dive_eels'];
    eq(DIVE_SPOTS.length, 8, 'two from slice 1, six from slice 2');
    const zonesOf = new Set();
    for (const sid of six) {
      const sp = DIVE_SPOTS.find((s) => s.id === sid);
      assert(sp, sid);
      eq(UC.zones[sp.zone].collision[sp.y][sp.x], '~', `${sid} is on deep water`);
      zonesOf.add(sp.zone);
      const z = UC.zones[sp.to];
      eq(z.secrets.length, 1, `${sp.to} has one strongbox`);
      const page = PAGE_AT[z.secrets[0].id];
      assert(page && PAGES[page], `${sp.to}: its strongbox gives a page`);
      const w = world(51); calm(w);
      const id = hero(w, { level: 31, zone: sp.to, x: sp.tx, y: sp.ty }); const e = w.get(id);
      const box = objAt(w, sp.to, (o) => o.node && o.node.secret);
      e.x = box.x; e.y = box.y;
      let ev = run(w, 2, (i) => { if (!i) w.enqueue(id, { t: 'interact', id: box.id }); });
      const loot = ev.find((x) => x.type === 'loot' && x.id === id);
      assert(loot && loot.items.length === 1, `${sp.to}: one good piece`);
      const inst = loot.items[0].inst;
      assert(inst && inst.ilvl === 31, `${sp.to}: at the hero's own level (${inst && inst.ilvl})`);
      const pg = ev.find((x) => x.type === 'swim_page' && x.id === id);
      assert(pg && pg.page === page, `${sp.to}: ${page}`);
      ev = run(w, 2, (i) => { if (!i) w.enqueue(id, { t: 'interact', id: box.id }); });
      assert(!ev.some((x) => x.type === 'loot' && x.id === id) && !ev.some((x) => x.type === 'swim_page'), `${sp.to}: once per hero`);
    }
    for (const z of ['world', 'drovers_reach', 'valewyn']) assert(zonesOf.has(z), `a spot in ${z}`);
    eq(Object.keys(PAGES).length, 7, 'pages one to seven');
  } },
  { name: 'swim2 save: the kit, pages, the recipe mark and the seahorse round-trip; a save from a game without the flag gets its seahorse and charm back', fn() {
    const w = world(61);
    const spec = { kit: ['reed_breather', 'gill_charm'], found: ['page_1', 'page_5', 'r:kelp', 'm:reef_seahorse'], gift: false };
    const id = hero(w, { name: 'Kit', swim: spec, mounts: ['bay_horse', 'reef_seahorse'], questsDone: ['uw_wet_feet', 'uw_river_kept', 'uw_gill_charm'] });
    const saved = w.saveFields(id);
    eq(JSON.stringify(saved.swim), JSON.stringify(spec), 'the swim field as it was');
    assert(saved.mounts.includes('reef_seahorse'), 'the mounts list has the seahorse');
    const w2 = world(62); const id2 = hero(w2, { name: 'Kit', ...JSON.parse(JSON.stringify({ swim: saved.swim, mounts: saved.mounts, questsDone: ['uw_wet_feet', 'uw_river_kept', 'uw_gill_charm'] })) });
    eq(JSON.stringify(w2.saveFields(id2).swim), JSON.stringify(spec), 'the same after a load');
    eq(JSON.stringify(w2.saveFields(id2).mounts), JSON.stringify(saved.mounts), 'mounts too');
    // a game without the flag saves no seahorse in `mounts` (it is not a mount there); main.js keeps the swim field as it was
    const off = createWorld({ seed: 3, content: BASE });
    const o = off.addPlayer({ name: 'Kit', cls: 'warden', level: 26, swim: spec, mounts: saved.mounts });
    const offSave = off.saveFields(o);
    eq(JSON.stringify(offSave.mounts), '["bay_horse"]', 'the flag-off save drops the seahorse from mounts');
    // back with the flag: the seahorse comes back from the swim field; a lost charm comes back from questsDone
    const w3 = world(63);
    const id3 = hero(w3, { name: 'Kit', swim: { kit: ['reed_breather'], found: spec.found, gift: false }, mounts: offSave.mounts, questsDone: ['uw_wet_feet', 'uw_river_kept', 'uw_gill_charm'] });
    const E3 = w3.get(id3);
    assert(w3.internals.mounts.owned(E3).includes('reef_seahorse'), 'the seahorse is back');
    assert(E3.swim.kit.includes('gill_charm'), 'the charm is back (quest 3 was handed in)');
    eq(w3.internals.swim.maxBreath(E3), KIT.gill_charm.breath, 'with its 60 s');
    // a hero with no swim field: no field written, nothing taught
    const plain = hero(w3, { name: 'Plain', swim: null });
    assert(!('swim' in w3.saveFields(plain)), 'no swim field for a hero who never swam');
    // main.js still writes v 2 and keeps the swim field through a flag-off game
    const main = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
    assert(/return \{ v: 2, name: e\.name/.test(main) && /keptSwim\(e\)/.test(main), 'save format v 2; the swim field kept');
  } },
  { name: 'swim2 UI (verify Medium 1): the seahorse dropped at the shore says so; ui.js hands the breath UI a dismount for land as well as water', fn() {
    const lines = [];
    const B = createBreathUI({ g: null, send() {}, say: (ch, t) => lines.push(t), toast() {} });
    B.onEvent({ type: 'dismount', id: 7, kind: 'reef_seahorse', reason: 'land' }, 7);
    eq(lines.join('|'), WORDS.slideOffLand, 'the shore line prints');
    B.onEvent({ type: 'dismount', id: 7, kind: 'bay_horse', reason: 'water' }, 7);
    eq(lines[1], WORDS.slideOffWater, 'and the land mount line still does');
    const ui = fs.readFileSync(path.join(ROOT, 'src/ui/ui.js'), 'utf8');
    assert(/ev\.type === 'dismount' && \(ev\.reason === 'water' \|\| ev\.reason === 'land'\)/.test(ui), 'ui.js forwards reason land to the breath UI');
    // and the sim does send it: a seahorse rider who rises is dropped with reason 'land'
    const w = world(71); calm(w);
    const id = hero(w, { zone: 'larchwater_pool', x: 5, y: 3, mounts: ['reef_seahorse'] }); const e = w.get(id);
    const [dx, dy] = deepTile('larchwater_pool'); place(e, dx, dy);
    summon(w, id);
    eq(w.internals.mounts.mountOf(e), 'reef_seahorse', 'riding under water');
    place(e, 5, 3);
    const ev = run(w, SWIM.riseTicks + 4, (i) => { if (!i) w.enqueue(id, { t: 'swim_rise' }); });
    assert(ev.some((x) => x.type === 'dismount' && x.id === id && x.reason === 'land'), 'the sim sends dismount reason land');
  } },
  { name: 'swim2 UI (verify Medium 2): the Kelp Draught\'s Cooking card says how a swimmer knows it; the draught text names no later feature', fn() {
    addProfRecipes(UW_RECIPES);
    const t = recipeSourceText(UW_RECIPES[0]);
    eq(t, WORDS.recipeSource, 'its own source line');
    assert(!/boss|Pattern/.test(t), 'not the boss-pattern line');
    eq(recipeSourceText({ source: 'trainer' }), 'Learned from a trainer.', 'other recipes unchanged');
    assert(!/for good|Gift/i.test(UW_ITEMS.uw_kelp_draught.text), 'the item text does not promise slice 5');
  } },
  { name: 'swim2: words: every new line is plain text with no em dash; the new files too', fn() {
    const strs = [];
    const walk = (v) => { if (typeof v === 'string') strs.push(v); else if (typeof v === 'function') strs.push(v('Ana')); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
    walk(WORDS); walk(PAGES); walk(SEAHORSE.text); walk(UW_QUESTS.uw_gill_charm.text); walk(UW_ITEMS.uw_kelp_draught.text);
    for (const s of strs) assert(!s.includes('\u2014') && !s.includes('\u2013'), `a dash in: ${s.slice(0, 60)}`);
    for (const f of ['src/data/underwater.js', 'src/data/underwater_quests.js', 'src/data/underwater_content.js', 'src/sim/swim.js', 'src/ui/breath.js', 'src/render3d/seahorse3d.js',
      ...Object.keys(UW_ZONES).map((z) => `src/data/maps/${z}.js`)]) {
      assert(!fs.readFileSync(path.join(ROOT, f), 'utf8').includes('\u2014'), `${f} has an em dash`);
    }
  } },
];
