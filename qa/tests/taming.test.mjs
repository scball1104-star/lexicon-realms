// Taming, slice 1 (BACKLOG 171, ?tame=1; design D:/LQOnline/roadmap/done/taming_report.md, "go with recs" 2026-12-28).
// The Wayfinder's fourth signature, Beast Bond: wear a wild wolf below 30%, hold still 3 s while it calms, and it leaves its
// camp like a kill and fights beside you as a pet that stays (combat.js keepPet). One companion place with the Sand Kestrel.
import { createWorld } from '../../src/sim/world.js';
import { buildContent } from '../../src/data/maps/index.js';
import { applyTaming, TAME_ID, BEAST_ID, TAMEABLE, BEAST_NAMES, KINDS, TAME_STRINGS } from '../../src/data/taming.js';
import { cleanCompanion } from '../../src/sim/world.js';
import { createTameUI } from '../../src/ui/tame_ui.js';
import fs from 'node:fs';
import { BUILDS2 } from '../../src/data/builds2.js';
import { assert, eq, stepN, castNow, ofType } from '../sim/_fixtures.mjs';

const BASE = buildContent();
const TC = applyTaming({ ...BASE, spawns: [], nightSpawns: [] });
const SK = 'wayfinder_sand_kestrel', BIRD = 'wayfinder_kestrel';
const ROAD = { zone: 'world', x: 160, y: 120 };
const mine = (w, pid, id) => w.state.ents.filter((o) => o.kind === 'object' && o.owner === pid && o.template === id);
const real = (content = TC) => createWorld({ seed: 5, content });
function hero(w, spec = {}) {
  const pid = w.addPlayer({ name: 'Tess', cls: 'wayfinder', level: 12, gearMode: 'design', known: [TAME_ID, SK], ...ROAD, ...spec });
  stepN(w, 25);
  return { pid, p: w.get(pid) };
}
function wolf(w, extra = {}, dx = 3) {
  const id = w.spawnMob({ mob: 'briar_wolf', zone: 'world', x: ROAD.x + dx, y: ROAD.y, level: 5, wander: 0, respawn: 90, ...extra });
  return w.get(id);
}
/** Target the wolf, wear it down, start the calm, and hold still until it ends. Returns the events. */
function tame(w, pid, m, { hold = 70, extra = {} } = {}) {
  w.enqueue(pid, { t: 'target', id: m.id }); w.step();
  m.hp = Math.floor(m.hpMax * 0.25);
  const ev = [...castNow(w, pid, TAME_ID, undefined, extra)];
  ev.push(...stepN(w, hold));
  return ev;
}
const failOf = (ev) => ofType(ev, 'cast_fail').filter((x) => x.ability === TAME_ID).map((x) => x.reason);

export const tests = [
  { name: 'taming data: applyTaming adds Beast Bond (a fourth Wayfinder signature) and the Packfriend, and leaves buildContent() and the static tables as they were', fn() {
    eq(BUILDS2.wayfinder.signatures.length, 3, 'the static Wayfinder keeps three signatures');
    assert(!BUILDS2.wayfinder.builds.some((b) => b.id === 'packfriend'), 'no Packfriend in the static table');
    assert(!('taming' in BASE), 'no content.taming without the flag');
    assert(!(BASE.builds2.abilities || {})[TAME_ID], 'no Beast Bond in the static abilities');
    const wf = TC.builds2.classes.wayfinder;
    eq(wf.signatures.map((s) => s.id).at(-1), TAME_ID, 'Beast Bond is the fourth signature');
    eq(wf.signatures.length, 4, 'four signatures with the flag');
    const pf = wf.builds.find((b) => b.id === 'packfriend');
    assert(pf && pf.signature === TAME_ID && pf.path.length === 50, 'the Packfriend takes Beast Bond, 50 points');
    assert(!pf.signatures.includes(SK), 'the Packfriend leaves the Kestrel out (one partner)');
    eq(TC.builds2.abilities[TAME_ID].learnLevel, 10, 'a signature at 10');
  } },
  { name: 'taming data: the tameable list is wolves only, each a real normal beast, none named, rare, elite or boss; names come from a fixed list', fn() {
    for (const [id, kind] of Object.entries(TAMEABLE)) {
      const m = BASE.mobs[id];
      assert(m, `${id} is a real foe`);
      eq(kind, 'wolf', `${id} is a wolf`);
      eq(m.family, 'beast', `${id} is a beast`);
      assert(m.kind === 'normal' || m.kind === 'weak', `${id} is not elite or boss`);
      assert(!m.rare && !m.elite && !m.boss, `${id} is not rare`);
    }
    for (const bad of ['bramblejaw', 'grimmet', 'hollowfang', 'mr_old_gnaw', 'kt_old_burr', 'lf_old_smoke']) assert(!TAMEABLE[bad], `${bad} is never tameable`);
    eq(Object.keys(KINDS).join(), 'wolf', 'slice 1 builds the Wolf only');
    assert(BEAST_NAMES.length >= 8 && BEAST_NAMES.every((n) => /^[A-Z][a-z]+$/.test(n)), 'plain picked names');
    eq(cleanCompanion({ mob: 'briar_wolf', kind: 'wolf', name: 'Fern' }).name, 'Fern', 'a sane field is kept');
    eq(cleanCompanion({ mob: 'briar_wolf', kind: 'wolf', name: '<b>x</b>' }), null, 'a strange name is dropped');
    eq(cleanCompanion({ mob: 'Briar Wolf', kind: 'wolf', name: 'Fern' }), null, 'a strange id is dropped');
  } },
  { name: 'taming list: over every zone and spawn, a tameable wolf in a dungeon or cave, or a temporary spawn, is refused; one in an open field is allowed', fn() {
    const w = real({ ...TC, spawns: BASE.spawns.filter((s) => TAMEABLE[s.mob]), nightSpawns: [] });
    const T = w.internals.taming;
    const pid = w.addPlayer({ name: 'Tess', cls: 'wayfinder', level: 60, gearMode: 'design', ...ROAD });
    const p = w.get(pid);
    let fields = 0, closed = 0;
    for (const m of w.state.ents.filter((e) => e.kind === 'mob' && TAMEABLE[e.template])) {
      const z = BASE.zones[m.zone] || {};
      p.zone = m.zone; p.x = m.x; p.y = m.y; m.hp = 1;
      const why = T.canTame(p, m);
      if (z.kind === 'field' && !(m.spawn || {}).temporary && !(m.spawn || {}).noRespawn) { eq(why, null, `${m.template} in ${m.zone} can be bonded`); fields++; }
      else { assert(why, `${m.template} in ${m.zone} (${z.kind}) is refused`); closed++; }
    }
    assert(fields > 10, `field wolves were checked (${fields}, ${closed} closed)`);
    for (const [zid, z] of Object.entries(BASE.zones)) if (z.kind !== 'field') {
      const m = w.get(w.spawnMob({ mob: 'briar_wolf', zone: zid, x: 4, y: 4, level: 5, wander: 0 }));
      p.zone = zid; p.x = m.x; p.y = m.y; m.hp = 1;
      eq(T.canTame(p, m), 'bond_place', `never inside ${zid} (${z.kind})`);
    }
  } },
  { name: 'taming rules: full health, above your level, too far, not a wolf, a temporary spawn are refused with their reason', fn() {
    const w = real(); const { pid, p } = hero(w);
    const T = w.internals.taming;
    const m = wolf(w);
    eq(T.canTame(p, m), 'bond_hp', 'full health');
    m.hp = 1;
    eq(T.canTame(p, m), null, 'worn down: yes');
    m.level = 13; eq(T.canTame(p, m), 'bond_level', 'above your level'); m.level = 5;
    const far = wolf(w, {}, 12); far.hp = 1; eq(T.canTame(p, far), 'bond_range', 'more than 8 tiles away');
    const t = wolf(w, { temporary: true }); t.hp = 1; eq(T.canTame(p, t), 'bond_rank', 'a temporary (quest or event) spawn');
    const crow = w.get(w.spawnMob({ mob: 'gorse_crow', zone: 'world', x: ROAD.x + 2, y: ROAD.y, level: 3, wander: 0 })); crow.hp = 1;
    eq(T.canTame(p, crow), 'bond_kind', 'not a wolf');
    w.enqueue(pid, { t: 'target', id: wolf(w).id }); w.step();
    eq(failOf(castNow(w, pid, TAME_ID)).join(), 'bond_hp', 'the press says why');
  } },
  { name: 'taming bond: the calm holds 3 s; the wild wolf leaves like a kill (respawn timer, quest count, XP), no loot and no corpse; the named beast fights beside you and slows', fn() {
    const w = real(); const { pid, p } = hero(w, { quests: { wm_pilgrim_wolves: { state: 'active', counts: [0], at: 0 } } });
    const m = wolf(w);
    const xp0 = p.xp;
    const ev = tame(w, pid, m);
    eq(ofType(ev, 'tamed').length, 1, 'one tamed event');
    eq(ofType(ev, 'death').filter((d) => d.id === m.id).length, 0, 'no death event (nothing to draw or skin)');
    assert(m.dead && m.respawnAt > w.state.tick, 'its camp refills on the usual timer');
    eq(p.quests.wm_pilgrim_wolves.counts[0], 1, 'the quest counts it');
    assert(p.xp > xp0, 'XP as for a kill');
    eq(ofType(ev, 'loot').length + ((w.get(m.id) || {}).loot ? 1 : 0), 0, 'no loot');
    assert(p.companion && p.companion.mob === 'briar_wolf' && p.companion.kind === 'wolf' && BEAST_NAMES.includes(p.companion.name), 'the companion field');
    const b = mine(w, pid, BEAST_ID);
    eq(b.length, 1, 'the beast is out');
    eq(b[0].name, p.companion.name, 'it carries its name');
    eq(b[0].beast, 'briar_wolf', 'drawn as the wild one');
    const foe = wolf(w, {}, 2);
    w.enqueue(pid, { t: 'target', id: foe.id }); w.step();
    castNow(w, pid, 'wayfinder_quick_shot');
    const fight = stepN(w, 80);
    assert(ofType(fight, 'damage').some((d) => d.src === b[0].id && d.dst === foe.id), 'it bites your target');
    assert(foe.auras.some((a) => a.id === 'wayfinder_beast_hamstring') || ofType(fight, 'aura_add').some((a) => a.aura === 'wayfinder_beast_hamstring' || a.id === 'wayfinder_beast_hamstring'), 'its bite slows');
  } },
  { name: 'taming calm: moving or a hit breaks it (the 20 s wait); the beast is never hit by your own pets while it calms', fn() {
    const w = real(); const { pid, p } = hero(w);
    const m = wolf(w);
    w.enqueue(pid, { t: 'target', id: m.id }); w.step();
    m.hp = Math.floor(m.hpMax * 0.25);
    castNow(w, pid, TAME_ID);
    assert(m.auras.some((a) => a.id === 'wayfinder_calm'), 'the calm is on');
    w.enqueue(pid, { t: 'move', dx: 1, dy: 0 });
    const ev = stepN(w, 4);
    eq(ofType(ev, 'tame_fail').length, 1, 'moving breaks it');
    assert(!m.auras.some((a) => a.id === 'wayfinder_calm') && m.calmBy == null, 'the calm is gone');
    assert(p.cd.b2_calm > w.state.tick + 19 * 20, 'a 20 s wait');
    w.enqueue(pid, { t: 'move', dx: 0, dy: 0 }); stepN(w, 30);
    eq(failOf(castNow(w, pid, TAME_ID)).join(), 'bond_wait', 'the press waits');
    // a hit
    const w2 = real(); const h = hero(w2);
    const m2 = wolf(w2);
    w2.enqueue(h.pid, { t: 'target', id: m2.id }); w2.step();
    m2.hp = Math.floor(m2.hpMax * 0.25);
    castNow(w2, h.pid, TAME_ID); stepN(w2, 5);
    const other = w2.addPlayer({ name: 'Bryn', cls: 'warden', level: 12, gearMode: 'design', ...ROAD });
    w2.internals.combat.dealDamage(w2.get(other), m2, 1, { school: 'physical' });
    const ev2 = stepN(w2, 3);
    eq(ofType(ev2, 'tame_fail').length, 1, 'a hit breaks it');
    assert(!h.p.companion, 'no bond');
  } },
  { name: 'taming pushback: hits on the tamer push the 3 s cast back, and the calm lasts as long as the hold (it never runs out first)', fn() {
    const w = real(); const { pid, p } = hero(w);
    const m = wolf(w), pack = wolf(w, {}, -2);
    w.enqueue(pid, { t: 'target', id: m.id }); w.step();
    m.hp = Math.floor(m.hpMax * 0.25);
    castNow(w, pid, TAME_ID);
    const end0 = p.cast.endTick;
    const ev = [];
    for (let i = 0; i < 4; i++) { w.internals.combat.dealDamage(pack, p, 3, { school: 'physical' }); ev.push(...stepN(w, 6)); }
    assert(p.cast && p.cast.endTick > end0, 'the hits pushed the cast back');
    const calm = m.auras.find((a) => a.id === 'wayfinder_calm');
    assert(calm && calm.until > p.cast.endTick, 'the calm outlasts the pushed-back cast');
    ev.push(...stepN(w, 80));
    eq(ofType(ev, 'tame_fail').length, 0, 'no fail');
    assert(p.companion && m.dead, 'it bonds');
  } },
  { name: 'taming second beast: the press asks first (bond_ask), then bondOk sends the old friend home and bonds the new one', fn() {
    const w = real(); const { pid, p } = hero(w);
    tame(w, pid, wolf(w));
    const first = p.companion.name, firstObj = mine(w, pid, BEAST_ID)[0];
    const m2 = wolf(w, { mob: 'thornback_wolf', level: 6 });
    stepN(w, 30);
    w.enqueue(pid, { t: 'target', id: m2.id }); w.step();
    m2.hp = Math.floor(m2.hpMax * 0.28);
    eq(failOf(castNow(w, pid, TAME_ID)).join(), 'bond_ask', 'it asks');
    assert(TAME_STRINGS.ask(first).includes(first), 'the ask names the old friend');
    castNow(w, pid, TAME_ID, undefined, { bondOk: true });
    stepN(w, 70);
    eq(p.companion.mob, 'thornback_wolf', 'the new one');
    const b = mine(w, pid, BEAST_ID);
    eq(b.length, 1, 'one beast');
    assert(b[0].id !== firstObj.id && !w.get(firstObj.id), 'the old one went home');
  } },
  { name: 'taming shared place: calling the Kestrel sends the beast home; calling the beast sends the bird home; out of combat with no foe the press sends it away', fn() {
    const w = real(); const { pid, p } = hero(w);
    tame(w, pid, wolf(w));
    p.target = null; p.autoOn = false; stepN(w, 200);
    castNow(w, pid, SK); stepN(w, 3);
    eq(mine(w, pid, BEAST_ID).length, 0, 'the beast went home');
    eq(mine(w, pid, BIRD).length, 1, 'the bird is out');
    stepN(w, 30);
    castNow(w, pid, TAME_ID); stepN(w, 3);
    eq(mine(w, pid, BIRD).length, 0, 'the bird went home');
    eq(mine(w, pid, BEAST_ID).length, 1, 'the beast came back (instant: no calm)');
    stepN(w, 80);
    castNow(w, pid, TAME_ID); stepN(w, 2);
    eq(mine(w, pid, BEAST_ID).length, 0, 'out of combat, no foe: it leaves');
    assert(p.companion, 'it is still your friend');
  } },
  { name: 'taming with main\'s wardencall2: the send-away button (send_away) sends the beast home out of combat; the beast rides in build.pets and comes back from a save', fn() {
    const w = real(); const { pid, p } = hero(w);
    tame(w, pid, wolf(w));
    w.enqueue(pid, { t: 'target', id: null }); stepN(w, 140);
    eq(mine(w, pid, BEAST_ID).length, 1, 'the beast is out');
    assert(!p.inCombat, 'out of combat');
    const save = w.saveFields(pid);
    assert(((save.build || {}).pets || []).some((x) => String(x).startsWith(TAME_ID)), 'its skill is in build.pets');
    const ev = (w.enqueue(pid, { t: 'send_away' }), stepN(w, 2));
    eq(mine(w, pid, BEAST_ID).length, 0, 'the button sends it home');
    assert(ofType(ev, 'pets_away').length === 1, 'pets_away');
    assert(p.companion, 'it is still your friend (call it back with the skill)');
    const w2 = real();
    const pid2 = w2.addPlayer({ name: 'Tess', cls: 'wayfinder', level: 12, gearMode: 'design', known: p.known, ...ROAD, ...save });
    stepN(w2, 5);
    const b = mine(w2, pid2, BEAST_ID);
    eq(b.length, 1, 'it comes back from the save');
    eq(b[0].name, p.companion.name, 'with its name');
  } },
  { name: 'taming hook: keepPet builds the bonded beast from the owner\'s companion every tick (its kind, name and look); an unknown mob looks like a Briar Wolf', fn() {
    const w = real(); const { pid, p } = hero(w);
    tame(w, pid, wolf(w));
    const b = mine(w, pid, BEAST_ID)[0];
    p.companion = { ...p.companion, name: 'Moss', mob: 'mist_wolf' };
    w.step();
    eq(b.name, 'Moss', 'the name follows the hero');
    eq(b.beast, 'mist_wolf', 'the look follows the hero');
    eq(b.obj.def.pet.period, KINDS.wolf.pet.period, 'the wolf numbers');
    p.companion = { ...p.companion, mob: 'zz_newer_beast', kind: 'zz_kind' };
    w.step();
    eq(b.beast, 'briar_wolf', 'an unknown mob is drawn as the Briar Wolf');
    eq(b.obj.def.pet.period, KINDS.wolf.pet.period, 'an unknown kind plays as a wolf');
    w.enqueue(pid, { t: 'companion_name', name: 'Hazel' }); w.step();
    eq(p.companion.name, 'Hazel', 'a name from the list');
    const ev = (w.enqueue(pid, { t: 'companion_name', name: 'Typed Name' }), w.step());
    eq(p.companion.name, 'Hazel', 'a name off the list is refused');
    assert(ofType(ev, 'cmd_reject').length === 1, 'with a reject');
  } },
  { name: 'taming save: companion is one optional field; a reload brings the beast back with its name; flag off keeps the field and calls nothing', fn() {
    const w = real(); const { pid, p } = hero(w);
    tame(w, pid, wolf(w));
    const save = JSON.parse(JSON.stringify(w.saveFields(pid)));
    eq(JSON.stringify(save.companion), JSON.stringify(p.companion), 'saved');
    assert(save.build.pets.includes(TAME_ID), 'the pet rides in build.pets');
    const w2 = real();
    const pid2 = w2.addPlayer({ name: 'Tess', cls: 'wayfinder', level: 12, gearMode: 'design', known: p.known, ...ROAD, ...save });
    stepN(w2, 3);
    const b = mine(w2, pid2, BEAST_ID);
    eq(b.length, 1, 'the beast is back');
    eq(b[0].name, save.companion.name, 'with its name');
    const w3 = real({ ...BASE, spawns: [], nightSpawns: [] });
    const pid3 = w3.addPlayer({ name: 'Tess', cls: 'wayfinder', level: 12, gearMode: 'design', known: p.known, ...ROAD, ...save });
    stepN(w3, 3);
    eq(mine(w3, pid3, BEAST_ID).length, 0, 'flag off: no beast');
    eq(JSON.stringify(w3.saveFields(pid3).companion), JSON.stringify(save.companion), 'flag off: the field is kept');
    eq(w3.snapshot().entities.find((e) => e.id === pid3).companion, undefined, 'flag off: not in the snapshot');
    eq(JSON.stringify(w2.snapshot().entities.find((e) => e.id === pid2).companion), JSON.stringify(save.companion), 'flag on: in the snapshot');
  } },
  { name: 'taming UI: a card never outlives its hero (logout, entering a world and a guest joining a host close it)', fn() {
    const said = [];
    const TU = createTameUI({ g: {}, send() {}, toast() {}, say: (c, t) => said.push(t), words: TAME_STRINGS, names: BEAST_NAMES, skill: TAME_ID });
    TU.onEvent({ type: 'tame', id: 7, name: 'Fern' }, 7, null);
    assert(TU.covers() && said.includes(TAME_STRINGS.bonded('Fern')), 'the name card opens on the bond');
    TU.reset();
    assert(!TU.covers(), 'reset closes it');
    const ui = fs.readFileSync(new URL('../../src/ui/ui.js', import.meta.url), 'utf8');
    eq((ui.match(/tameUi\.reset\(\)/g) || []).length, 3, 'ui.js resets on enter, logout and attach');
  } },
  { name: 'taming UI: the ask card wraps its words at the size it draws them (desktop large), so the longest name stays inside the card', fn() {
    const cw = (large) => (large ? 9 : 6);
    const wrap = (t, w, large) => { const out = []; let cur = ''; for (const word of t.split(' ')) { const nx = cur ? `${cur} ${word}` : word; if (nx.length * cw(large) > w && cur) { out.push(cur); cur = word; } else cur = nx; } if (cur) out.push(cur); return out; };
    const drawn = [], wins = [];
    const g = { lh: 10, big: false, ls: (n) => n, clip: (t) => t, wrap, textW: (t, large) => t.length * cw(large), scrim() {},
      window: (c, x, y, w, h) => wins.push({ x, w }), text: (c, t, x, y, col, o) => drawn.push({ t, x, large: !!(o && o.large) }) };
    const TU = createTameUI({ g, send() {}, toast() {}, say() {}, words: TAME_STRINGS, names: BEAST_NAMES, skill: TAME_ID });
    const longest = [...BEAST_NAMES].sort((a, b) => b.length - a.length)[0];
    TU.onEvent({ type: 'cast_fail', src: 7, ability: TAME_ID, reason: 'bond_ask' }, 7, { companion: { name: longest } });
    assert(TU.draw(null, { W: 1280, H: 720, touch: false }, [], { id: 7, companion: { name: longest, kind: 'wolf' } }, false), 'the ask card is up');
    const card = wins[0];
    const lines = drawn.filter((d) => d.large);
    assert(lines.length >= 2, `the ask wraps (${lines.map((l) => l.t).join(' | ')})`);
    for (const l of lines) assert(l.x + l.t.length * cw(true) <= card.x + card.w - 8, `"${l.t}" fits in the card`);
  } },
  { name: 'taming co-op: a guest\'s bonded beast comes from the guest\'s own save, the host runs it, and it goes back in the guest\'s save only', fn() {
    const w = real();
    const host = w.addPlayer({ name: 'Ash', cls: 'wayfinder', level: 12, gearMode: 'design', known: [TAME_ID], ...ROAD, party: 1 });
    const guestSave = { companion: { mob: 'briar_wolf', kind: 'wolf', name: 'Pepper' }, build: { pets: [TAME_ID] } };
    const guest = w.addPlayer({ name: 'Bryn', cls: 'wayfinder', level: 12, gearMode: 'design', known: [TAME_ID], ...ROAD, party: 1, ...guestSave });
    stepN(w, 5);
    eq(mine(w, guest, BEAST_ID).length, 1, 'the guest\'s beast is out on the host');
    eq(mine(w, guest, BEAST_ID)[0].name, 'Pepper', 'named from the guest save');
    eq(mine(w, host, BEAST_ID).length, 0, 'the host has none');
    eq(w.saveFields(guest).companion.name, 'Pepper', 'the guest save keeps it');
    eq(w.saveFields(host).companion, undefined, 'the host save has none');
  } },
];
