// wardencall2 (Scott 12/28 "go with recs" on done/wardencall_report.md): the Iron Marshal's next steps.
//   1. Saves keep how many Ashsworn are out and how hurt they are (a hurt pet's entry carries `~fraction`); old saves load as before.
//   2. (QA only: notes/wardencall2/dgns.mjs prints a lowest-health line per build.)
//   3. The send-away button for every summon that stays: command `send_away`, out of combat only; the HUD button.
//   4. Sworn Company behind ?sworn=1 (src/data/sworn_content.js): a third side of the Oathkeeper tier 3 fork, a trade.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWorld } from '../../src/sim/world.js';
import { buildContent } from '../../src/data/maps/index.js';
import { BUILDS2 } from '../../src/data/builds2.js';
import { applySworn, SWORN_NODE_ID, SWORN, SWORN_TEXT } from '../../src/data/sworn_content.js';
import { stayPetsOf, sendAwayTip, petsAwayLine, awaySpot, STAY_PET_WORDS } from '../../src/ui/send_away.js';
import { eventLines } from '../../src/ui/eventlog.js';
import { setAbilityContent, staySkillOf } from '../../src/ui/gamedata.js';
import { tomeLayout } from '../../src/ui/tome/layout.js';
import { createTomeHud } from '../../src/ui/tome/hud_tome.js';
import { hudLayout, hitPx } from '../../src/ui/layout.js';
import { talents2Rect, talents2Layout, layoutTargets, inBody, setB2Classes, b2Class, nodeWhy } from '../../src/ui/talents2.js';
import { inviteLink } from '../../src/net/dropin.js';
import { SIZES } from './hudgrand.test.mjs';
import { assert, eq, duelWorld, addMob, stepN, castNow, ofType, fixtureContent } from '../sim/_fixtures.mjs';
import { runBuild, NAMED_ALL } from '../sim/builds2.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const C = buildContent();
const SK = 'warden_iron_muster', ASH = 'warden_ashsworn', LW = 'scribe_living_words';
const mine = (w, pid, t = ASH) => w.state.ents.filter((o) => o.kind === 'object' && o.template === t && o.owner === pid);
const ROAD = { zone: 'world', x: 160, y: 120 };
const real = (content = C) => createWorld({ seed: 5, content: { ...content, spawns: [], nightSpawns: [] } });
const warden = (w, spec = {}) => w.addPlayer({ name: 'Bram', cls: 'warden', level: 20, gearMode: 'design', known: [SK], ...ROAD, ...spec });
const saveOf = (w, pid) => { const e = w.get(pid); return JSON.parse(JSON.stringify({ ...w.saveFields(pid), known: e.known, bar: e.bar })); };
/** main 0b1754c's restorePets parse, for the rollback check: the id before `@`, the key after it, else the first pet. */
const oldParse = (raw) => raw.split('@');
const overlap = (a, b) => a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01;
const inside = (r, W, H) => r.x >= -0.01 && r.y >= -0.01 && r.x + r.w <= W + 0.01 && r.y + r.h <= H + 0.01;
const fakeG = { frame: () => [0, 0, 24, 24], iconSrc: () => null };
const top = (regions, x, y) => { for (let i = regions.length - 1; i >= 0; i--) { const r = regions[i].rect; if (x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h) return regions[i]; } return null; };

function hudModel(extra = {}, bar = []) {
  return {
    tick: 1000,
    player: { id: 1, name: 'Bram', level: 20, cls: 'warden', clsName: 'Warden', hp: 300, hpMax: 400, res: { kind: 'resolve', cur: 40, max: 100, frac: 0.4 }, xp: 10, xpToLevel: 100, inCombat: false, mounts: ['horse'], dashAt: 0, leaving: null,
      stayPets: [{ objType: ASH, n: 2, ability: SK, name: 'Ashsworn', icon: 'icon_helm' }], ...extra },
    target: null, party: [], myAuras: [], bar, tracked: [], quests: [], selectedQuest: null, zone: { name: 'Willowmere', kind: 'field' }, minimap: { zone: 'z', x: 160, y: 160, markers: [] }, bag: { items: [] }, castBar: null,
  };
}

export const tests = [
  // ------------------------------------------------------------------ 1. saves
  { name: 'wardencall2 save: one Ashsworn fell and one is hurt: the save keeps one, at its health; the load brings back one, as hurt', fn() {
    const w = real(), pid = warden(w);
    stepN(w, 25); castNow(w, pid, SK); stepN(w, 5);
    const [a, b] = mine(w, pid);
    assert(a && b, 'two out');
    w.internals.combat.despawnObject(b, 'dead');
    a.hp = Math.round(a.hpMax * 0.4);
    const save = saveOf(w, pid);
    eq(save.build.pets.length, 1, JSON.stringify(save.build.pets));
    assert(/^warden_iron_muster@~0\.\d+$/.test(save.build.pets[0]), save.build.pets[0]);
    const v = real(), id = warden(v, save); v.step();
    const back = mine(v, id);
    eq(back.length, 1, 'one back, not two');
    assert(Math.abs(back[0].hp / back[0].hpMax - 0.4) < 0.01, `health kept: ${back[0].hp}/${back[0].hpMax}`);
  } },
  { name: 'wardencall2 save: unhurt pets save as today (`warden_iron_muster` twice); old saves load at full health; junk is ignored', fn() {
    const w = real(), pid = warden(w);
    stepN(w, 25); castNow(w, pid, SK); stepN(w, 5);
    const save = saveOf(w, pid);
    eq(JSON.stringify(save.build.pets), JSON.stringify([SK, SK]), 'today\'s strings for unhurt pets');
    for (const pets of [[SK], [SK, SK], [`${SK}@muster`], [`${SK}@~abc`], [`${SK}@~0`], [`${SK}@~1.5`], [`${SK}@~-1`], [5, null, `${SK}`]]) {
      const v = real(), id = warden(v, { ...save, build: { ...save.build, pets } }); v.step();
      const n = pets.filter((x) => typeof x === 'string').length;
      eq(mine(v, id).length, n, JSON.stringify(pets));
      assert(mine(v, id).every((o) => o.hp === o.hpMax), `${JSON.stringify(pets)}: full health`);
    }
  } },
  { name: 'wardencall2 save: rollback safe: main\'s parse of a hurt entry still finds the skill (its first pet), and a hurt Ink Hound keeps its key', fn() {
    for (const raw of [`${SK}@~0.4`, `${LW}@hound2~0.5`]) {
      const [id, key] = oldParse(raw);
      assert(id === SK || id === LW, `old build reads the skill id: ${id}`);
      assert(key && !['muster', 'hound', 'hound2'].includes(key), `old build finds no such key and falls back to the first pet: ${key}`);
    }
    // the hounds: two out, the first hurt: it comes back hurt, the other whole
    const w = real(), pid = w.addPlayer({ name: 'Ink', cls: 'scribe', level: 20, gearMode: 'design', known: [LW], ...ROAD });
    stepN(w, 25); for (let i = 0; i < 2; i++) { const p = w.get(pid); p.cd[LW] = 0; p.gcdUntil = 0; p.res.cur = p.res.max; castNow(w, pid, LW); stepN(w, 70); }
    const hounds = mine(w, pid, 'scribe_ink_hound');
    assert(hounds.length >= 1, 'a hound out');
    hounds[0].hp = Math.max(1, Math.round(hounds[0].hpMax * 0.5));
    const save = saveOf(w, pid);
    assert(save.build.pets.some((x) => /~0\.5/.test(x)), JSON.stringify(save.build.pets));
    const v = real(), id = v.addPlayer({ name: 'Ink', cls: 'scribe', level: 20, gearMode: 'design', known: [LW], ...ROAD, ...save }); v.step();
    const back = mine(v, id, 'scribe_ink_hound');
    eq(back.length, hounds.length, 'as many hounds');
    assert(back.some((o) => Math.abs(o.hp / o.hpMax - 0.5) < 0.02), back.map((o) => `${o.hp}/${o.hpMax}`).join());
    eq(JSON.stringify(back.map((o) => o.obj.key).sort()), JSON.stringify(hounds.map((o) => o.obj.key).sort()), 'the same keys');
  } },
  { name: 'wardencall2 save: the Sand Kestrel (no health share) saves as today', fn() {
    const w = real(), pid = w.addPlayer({ name: 'Wren', cls: 'wayfinder', level: 20, gearMode: 'design', known: ['wayfinder_sand_kestrel'], ...ROAD });
    stepN(w, 25); castNow(w, pid, 'wayfinder_sand_kestrel'); stepN(w, 5);
    eq(JSON.stringify(saveOf(w, pid).build.pets), JSON.stringify(['wayfinder_sand_kestrel']));
  } },

  // ------------------------------------------------------------------ 3. send away (sim)
  { name: 'wardencall2 send_away: out of combat it sends both Ashsworn away at once, free, no cooldown; the next press calls two fresh ones', fn() {
    const w = real(), pid = warden(w);
    stepN(w, 25); castNow(w, pid, SK); stepN(w, 5);
    eq(mine(w, pid).length, 2);
    const p = w.get(pid); const cd0 = p.cd[SK] || 0;
    w.enqueue(pid, { t: 'send_away' });
    const ev = w.step();
    eq(mine(w, pid).length, 0, 'gone');
    const e = ofType(ev, 'pets_away')[0];
    assert(e && e.id === pid && e.n === 2 && e.templates.join() === ASH, JSON.stringify(e));
    eq(ofType(ev, 'despawn').filter((x) => x.reason === 'dismissed').length, 2, 'despawn dismissed x2');
    eq(p.cd[SK] || 0, cd0, 'no cooldown change');
    w.get(pid).cd[SK] = 0; w.get(pid).gcdUntil = 0; stepN(w, 2); castNow(w, pid, SK); stepN(w, 3);
    eq(mine(w, pid).length, 2, 'two fresh');
    assert(mine(w, pid).every((o) => o.hp === o.hpMax), 'full');
  } },
  { name: 'wardencall2 send_away: refused in a fight (pets_away_fail combat), and with none out (none); the log words', fn() {
    const d = duelWorld({ cls: 'warden', level: 15, learnAll: false, builds2: true });
    d.C.prog.learn(d.p, SK);
    stepN(d.world, 2); castNow(d.world, d.pid, SK); stepN(d.world, 3);
    const tx = Math.round(d.p.x / 256), ty = Math.round(d.p.y / 256);
    const m = addMob(d.world, 'brute_15', tx + 2, ty);
    d.world.enqueue(d.pid, { t: 'attack', id: m.id }); stepN(d.world, 20);
    assert(d.p.inCombat, 'in a fight');
    const n0 = mine(d.world, d.pid).length;
    d.world.enqueue(d.pid, { t: 'send_away' });
    const ev = d.world.step();
    eq(ofType(ev, 'pets_away_fail')[0] && ofType(ev, 'pets_away_fail')[0].reason, 'combat');
    eq(mine(d.world, d.pid).length, n0, 'still there');
    const lines = eventLines({ type: 'pets_away_fail', id: 7, reason: 'combat' }, { me: 7 });
    eq(lines[0].text, 'Not while in combat.');
    eq(eventLines({ type: 'pets_away_fail', id: 7, reason: 'none' }, { me: 7 }).length, 0, 'none: no line');
    eq(eventLines({ type: 'pets_away', id: 7, n: 2, templates: [ASH] }, { me: 7 })[0].text, 'You send your Ashsworn away.');
    eq(eventLines({ type: 'pets_away', id: 8, n: 2, templates: [ASH] }, { me: 7 }).length, 0, 'not mine');
    const w = real(), pid = warden(w); stepN(w, 3);
    w.enqueue(pid, { t: 'send_away' });
    eq(ofType(w.step(), 'pets_away_fail')[0].reason, 'none');
  } },
  { name: 'wardencall2 send_away: every summon that stays (Sand Kestrel, Ink Hounds, Kindred Light) goes the same way; placed objects stay', fn() {
    for (const [cls, ab, t] of [['wayfinder', 'wayfinder_sand_kestrel', 'wayfinder_kestrel'], ['scribe', LW, 'scribe_ink_hound'], ['mender', 'mender_kindred_light', 'mender_kindred_light']]) {
      const w = real(), pid = w.addPlayer({ name: 'X', cls, level: 20, gearMode: 'design', known: [ab], ...ROAD });
      stepN(w, 25); castNow(w, pid, ab); stepN(w, 70);
      assert(mine(w, pid, t).length >= 1, `${ab}: out`);
      w.enqueue(pid, { t: 'send_away' });
      const ev = w.step();
      eq(mine(w, pid, t).length, 0, `${ab}: sent away`);
      assert(ofType(ev, 'pets_away').length === 1, ab);
      assert(staySkillOf(t) && staySkillOf(t).ability === ab, `${t} maps to ${ab}`);
      assert(Object.hasOwn(STAY_PET_WORDS, t), `${t}: words`);
    }
    eq(staySkillOf('constructor'), null); eq(staySkillOf('wayfinder_briar_trap'), null, 'a trap is not a pet that stays');
  } },

  // ------------------------------------------------------------------ 3. send away (UI)
  { name: 'wardencall2 button model: the HUD model lists my summons that stay (snapshot objects), not a friend\'s; words for one and many', fn() {
    setAbilityContent(C.abilities, C.mobAbilities);
    const ents = [{ kind: 'object', owner: 1, objType: ASH }, { kind: 'object', owner: 1, objType: ASH }, { kind: 'object', owner: 2, objType: 'wayfinder_kestrel' }, { kind: 'object', owner: 1, objType: 'wayfinder_briar_trap' }, { kind: 'mob' }];
    const rows = stayPetsOf(ents, 1);
    eq(rows.length, 1); eq(rows[0].n, 2); eq(rows[0].ability, SK); eq(rows[0].icon, 'icon_helm');
    eq(stayPetsOf(ents, 3).length, 0);
    eq(JSON.stringify(sendAwayTip(rows)), JSON.stringify({ title: 'Send away', body: 'Send your Ashsworn away. Iron Muster calls them again.' }));
    eq(sendAwayTip(rows, true).body, 'Not while in combat. Out of a fight, this sends your Ashsworn away.');
    eq(sendAwayTip([{ objType: 'wayfinder_kestrel', n: 1, ability: 'wayfinder_sand_kestrel' }]).body, 'Send your Sand Kestrel away. Sand Kestrel calls it again.');
    eq(sendAwayTip([{ objType: 'scribe_ink_hound', n: 2, ability: LW }]).body, 'Send your Ink Hounds away. Living Words calls them again.');
    eq(sendAwayTip([{ objType: 'scribe_ink_hound', n: 1, ability: LW }]).body, 'Send your Ink Hound away. Living Words calls it again.');   // one hound reads 'it' (Scott's draft)
    eq(petsAwayLine(['scribe_ink_hound'], 2), 'You send your Ink Hounds away.');
    eq(petsAwayLine(['mender_kindred_light'], 1), 'You send your Kindred Light away.');
    eq(petsAwayLine(['nope'], 1), 'You send your summons away.');
    for (const s of [sendAwayTip(rows).body, sendAwayTip(rows, true).body, petsAwayLine([ASH], 2)]) assert(!/\u2014/.test(s), `no em dash: ${s}`);
    // the real HUD model, from a world
    const w = real(), pid = warden(w);
    stepN(w, 25); castNow(w, pid, SK); stepN(w, 5);
    const snap = w.snapshot();
    eq(stayPetsOf(snap.entities, pid).length, 1);
    eq(stayPetsOf(snap.entities, pid)[0].n, 2);
  } },
  { name: 'wardencall2 button, Grand tome: shown only with a summon out; on a phone beside Dash, 44 css px, clear of every other button; on PC on its slot\'s corner, on top; a press sends send_away', fn() {
    setAbilityContent(C.abilities, C.mobAbilities);
    const tome = createTomeHud({ g: fakeG });
    const bar = [{ slot: 1, ability: 'warden_strike', icon: 'x', usable: true, inRange: true }, { slot: 5, ability: SK, icon: 'icon_helm', usable: true, inRange: true }];
    for (const [name, a] of SIZES) {
      const L = tomeLayout(a), d = L.tome.d, k = L.tome.k;
      const sent = [];
      const act = { send: (c) => sent.push(c), leaveZone() {} };
      const none = tome.frame(hudModel({ stayPets: [] }, bar), L, { now: 1, open: new Set() }, { act });
      assert(!none.some((r) => r.kind === 'send_away'), `${name}: no button with nothing out`);
      const regs = tome.frame(hudModel({}, bar), L, { now: 1, open: new Set() }, { act });
      const r = regs.find((x) => x.kind === 'send_away');
      assert(r, `${name}: the button`);
      eq(r.tip.title, 'Send away');
      const box = { x: r.rect.x / k, y: r.rect.y / k, w: r.rect.w / k, h: r.rect.h / k };
      assert(inside(box, L.tome.DW, L.tome.DH), `${name}: on screen ${JSON.stringify(box)}`);
      const [cx, cy] = [r.rect.x + r.rect.w / 2, r.rect.y + r.rect.h / 2];
      eq(top(regs, cx, cy), r, `${name}: on top at its middle`);
      top(regs, cx, cy).on();
      eq(JSON.stringify(sent), JSON.stringify([{ t: 'send_away' }]), `${name}: a press sends the command`);
      if (L.touch) {
        assert(Math.min(r.rect.w, r.rect.h) * a.cssPerHud >= 43.9, `${name}: ${r.rect.w * a.cssPerHud} css`);
        const others = [['player', d.player], ['target', d.target], ['minimap', d.mm], ['ribbon', d.ribbon], ['orbL', d.orbL], ['orbR', d.orbR], ['cast', d.cast], ['skills', d.skills], ['tray', d.tray], ['chatBtn', d.chatBtn], ['mount', d.mount], ['dash', d.dash], ['leave', d.leave],
          ...d.acts.map((b) => [b.id, b]), ...d.mapBtns.map((b) => [b.id, b]), ['quest', { ...d.quest, h: 40 }]];
        for (let i = 0; i < 3; i++) others.push([`party${i}`, d.party(i)]);
        for (const [o, q] of others) assert(!overlap(box, q), `${name}: overlaps ${o} ${JSON.stringify(box)} ${JSON.stringify(q)}`);
      } else {
        const s5 = d.slots[4];
        assert(overlap(box, s5) && box.x + box.w > s5.x + s5.w - 1, `${name}: on slot 5's top right corner ${JSON.stringify(box)} ${JSON.stringify(s5)}`);
        for (const [o, q] of [['orbL', d.orbL], ['orbR', d.orbR], ['chat', d.chat], ['cast', d.cast]]) assert(!overlap(box, q), `${name}: overlaps ${o}`);
        const off = tome.frame(hudModel({}, [bar[0]]), L, { now: 1, open: new Set() }, { act });
        const r2 = off.find((x) => x.kind === 'send_away');
        assert(r2 && overlap({ x: r2.rect.x / k, y: r2.rect.y / k, w: r2.rect.w / k, h: r2.rect.h / k }, d.slots[7]), `${name}: skill off the bar: on the last slot`);
      }
      const busy = tome.frame(hudModel({ inCombat: true }, bar), L, { now: 1, open: new Set() }, { act }).find((x) => x.kind === 'send_away');
      assert(/Not while in combat/.test(busy.tip.body), `${name}: in a fight the tip says why`);
    }
  } },
  { name: 'wardencall2 button, Classic HUD: desktop on its slot, phone left of the horseshoe spot (44 css px, clear of the cluster)', fn() {
    const L = hudLayout({ touch: false, W: 640, H: 360 });
    const s = awaySpot({ slots: L.bar, abilities: L.bar.map((r, i) => (i === 2 ? SK : null)), ability: SK, size: 12 });
    assert(overlap(s, L.bar[2]) && inside(s, 640, 360), JSON.stringify(s));
    for (const [W, H, css] of [[234, 506, 5 / 3], [506, 234, 5 / 3], [400, 225, 5 / 3]]) {
      const T = hudLayout({ touch: true, minHit: hitPx(css), W, H });
      const b = awaySpot({ beside: T.mountBtn, gap: 0 });
      assert(inside(b, W, H), `${W}x${H}: inside ${JSON.stringify(b)}`);
      assert(b.w * css >= 43.9, `${W}x${H}: ${b.w * css} css`);
      for (const c of [...T.cluster, T.mountBtn, T.menuTray]) assert(!overlap(b, c), `${W}x${H}: overlaps ${c.id}`);
    }
  } },

  // ------------------------------------------------------------------ 4. Sworn Company (?sworn=1)
  { name: 'wardencall2 sworn data: applySworn adds the third fork node and moves the Iron Marshal\'s Challenge to it; nothing shared is written', fn() {
    const before = JSON.stringify(BUILDS2.warden);
    const base = buildContent();
    const on = applySworn(base);
    eq(JSON.stringify(BUILDS2.warden), before, 'BUILDS2 untouched');
    eq(base.builds2.classes.warden.nodes[SWORN_NODE_ID], undefined, 'the base content has no node');
    eq(buildContent().sworn, undefined);
    const w = on.builds2.classes.warden, n = w.nodes[SWORN_NODE_ID];
    assert(n && n.track === 'oathkeeper' && n.tier === 3 && n.fork === 'c' && n.maxRanks === 1, JSON.stringify(n));
    eq(Object.values(w.nodes).filter((x) => x.track === 'oathkeeper' && x.tier === 3).length, 3, 'a fork of three');
    const im = w.builds.find((b) => b.id === 'iron_marshal');
    assert(im.path.includes(SWORN_NODE_ID) && !im.path.includes('b2_warden_oathkeeper_challenge'), 'Marshal takes it');
    eq(im.path.indexOf(SWORN_NODE_ID), BUILDS2.warden.builds.find((b) => b.id === 'iron_marshal').path.indexOf('b2_warden_oathkeeper_challenge'), 'at the same point');
    for (const b of w.builds.filter((x) => x.id !== 'iron_marshal')) eq(JSON.stringify(b), JSON.stringify(BUILDS2.warden.builds.find((x) => x.id === b.id)), `${b.id} unchanged`);
    for (const c of ['mender', 'scribe', 'wayfinder', 'inkblade']) eq(on.builds2.classes[c], base.builds2.classes[c], `${c} shared, unchanged`);
    assert(!/\u2014/.test(SWORN_TEXT + n.name), SWORN_TEXT);
    eq(SWORN_TEXT, 'Your Ashsworn have 25% more health, and Taunt calls back one that fell, at half health. You deal 10% less damage.');
  } },
  { name: 'wardencall2 sworn sim: with the node the Ashsworn have 25% of his health and he deals 10% less; Taunt calls one fallen back at half health, not a third', fn() {
    const on = applySworn(fixtureContent({ builds2: true }));
    const mk = (content) => {
      const w = createWorld({ seed: 5, content });
      const pid = w.addPlayer({ name: 'Bram', cls: 'warden', level: 25, gearMode: 'design', zone: 'arena', x: 10, y: 15 });
      const p = w.get(pid), I = w.internals;
      I.b2.pick(p, { level: 3, ability: 'warden_taunt' }); I.b2.pick(p, { level: 10, ability: SK });
      return { w, pid, p, I };
    };
    const A = mk(on);
    const mpath = on.builds2.classes.warden.builds.find((b) => b.id === 'iron_marshal').path;
    for (const id of mpath.slice(0, 25)) A.I.b2.learn(A.p, { node: id });
    assert((A.p.build.ranks[SWORN_NODE_ID] || 0) === 1, `learned: ${JSON.stringify(A.p.build.ranks)}`);
    A.I.stats.recalc(A.p); A.p.hp = A.p.hpMax;
    stepN(A.w, 2); castNow(A.w, A.pid, SK); stepN(A.w, 3);
    const ash = mine(A.w, A.pid);
    eq(ash.length, 2);
    eq(ash[0].hpMax, Math.round(A.p.hpMax * SWORN.health), 'a 25% share');
    A.I.combat.despawnObject(ash[1], 'dead');
    const tx = Math.round(A.p.x / 256), ty = Math.round(A.p.y / 256);
    const m = addMob(A.w, 'brute_15', tx + 3, ty);
    A.p.target = m.id; A.p.cd.warden_taunt = 0; A.p.gcdUntil = 0;
    const ev = [...castNow(A.w, A.pid, 'warden_taunt'), ...A.w.step()];
    const back = mine(A.w, A.pid);
    eq(back.length, 2, 'one called back');
    const fresh = back.find((o) => o !== ash[0]);
    assert(Math.abs(fresh.hp - Math.round(fresh.hpMax * 0.5)) <= 1, `half health ${fresh.hp}/${fresh.hpMax}`);
    assert(ofType(ev, 'b2_proc').some((x) => x.what === 'sworn_recall'), 'proc event');
    A.p.cd.warden_taunt = 0; A.p.gcdUntil = 0; castNow(A.w, A.pid, 'warden_taunt'); stepN(A.w, 2);
    eq(mine(A.w, A.pid).length, 2, 'never a third');
    // without the node (flag off): 20%, no recall
    const B = mk(fixtureContent({ builds2: true }));
    for (const id of BUILDS2.warden.builds.find((b) => b.id === 'iron_marshal').path.slice(0, 25)) B.I.b2.learn(B.p, { node: id });
    B.I.stats.recalc(B.p); B.p.hp = B.p.hpMax;
    stepN(B.w, 2); castNow(B.w, B.pid, SK); stepN(B.w, 3);
    const bash = mine(B.w, B.pid);
    eq(bash[0].hpMax, Math.round(B.p.hpMax * 0.2), '20% off');
    const ratio = A.I.stats.mod(A.p, 'damageDone', {}).mul / B.I.stats.mod(B.p, 'damageDone', {}).mul;
    assert(Math.abs(ratio - SWORN.damage) < 1e-6, `his damage x${ratio}`);
    B.I.combat.despawnObject(bash[1], 'dead');
    const m2 = addMob(B.w, 'brute_15', Math.round(B.p.x / 256) + 3, Math.round(B.p.y / 256));
    B.p.target = m2.id; B.p.cd.warden_taunt = 0; B.p.gcdUntil = 0; castNow(B.w, B.pid, 'warden_taunt'); stepN(B.w, 2);
    eq(mine(B.w, B.pid).length, 1, 'no recall without the node');
  } },
  { name: 'wardencall2 sworn flag off: buildContent has no node and no flag; the gate bot\'s Iron Marshal is today\'s; ?sworn=1 is a lazy import; invites keep it', fn() {
    const c = buildContent();
    eq(c.sworn, undefined);
    assert(!Object.keys(c.builds2.classes.warden.nodes).includes(SWORN_NODE_ID));
    eq(NAMED_ALL.warden.find((b) => b.id === 'iron_marshal').forks.join(), 'greatblade,challenge');
    const main = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
    assert(/q\.get\('sworn'\)\s*===\s*'1'/.test(main), 'main.js reads ?sworn=1');
    assert(/await import\('\.\/data\/sworn_content\.js'\)/.test(main), 'lazy import');
    for (const f of ['src/main.js', 'src/data/maps/index.js', 'src/sim/world.js', 'src/sim/scripts_b2.js', 'src/ui/ui.js', 'src/ui/talents2.js', 'src/data/builds2.js', 'src/data/builds2_warden.js']) {
      const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
      const statics = [...src.matchAll(/^\s*import\s[^;]*?from\s+['"]([^'"]+)['"]/gm)].map((x) => x[1]);
      eq(statics.filter((s) => /sworn/.test(s)).length, 0, `${f} imports sworn statically`);
    }
    const loc = { origin: 'https://x.test', pathname: '/', search: '?sworn=1&r=3d' };
    assert(/[?&]sworn=1/.test(inviteLink(loc, 'ABCDE') || inviteLink(loc, 'ABCDEF') || ''), 'an invite keeps ?sworn=1');
  } },
  { name: 'wardencall2 sworn window: with ?sworn=1 the talents window lays the fork of three out on every layer: inside, no overlaps, 44 css px; off again: two', fn() {
    const on = applySworn(buildContent());
    const LAYERS = [
      { name: 'desktop', touch: false, W: 640, H: 360, css: 1 }, { name: '844x390', touch: true, W: 844, H: 390, css: 1 }, { name: '932x430', touch: true, W: 932, H: 430, css: 1 },
      { name: '780x360', touch: true, W: 780, H: 360, css: 1 }, { name: '667x375 tabs', touch: true, W: 667, H: 375, css: 1 }, { name: '640x360 tabs', touch: true, W: 640, H: 360, css: 1 },
      { name: '844x390 at 1.5', touch: true, W: 844, H: 390, css: 1.5 }, { name: '390x844 css (234x506 HUD)', touch: true, W: 506, H: 234, css: 5 / 3 },
    ];
    try {
      setB2Classes(on.builds2.classes);
      eq(Object.keys(b2Class('warden').nodes).includes(SWORN_NODE_ID), true);
      for (const ly of LAYERS) for (const level of [14, 25]) for (const tab of ['strength', 'weakness', 'skills']) {
        const L = { touch: ly.touch, W: ly.W, H: ly.H, minHit: ly.touch ? hitPx(ly.css) : 15 };
        const R = talents2Rect(L);
        const lay = talents2Layout(R, 'warden', { touch: L.touch, hit: L.minHit, tab, level });
        if (!ly.touch && tab !== 'strength') continue;
        const T = layoutTargets(lay);
        for (let i = 0; i < T.length; i++) for (let j = i + 1; j < T.length; j++) assert(!overlap(T[i].r, T[j].r), `${ly.name} ${tab} L${level}: ${T[i].id} overlaps ${T[j].id}`);
        for (const t of T) {
          if (L.touch) assert(Math.min(t.r.w, t.r.h) * ly.css >= 43.9, `${ly.name}: ${t.id} ${Math.min(t.r.w, t.r.h) * ly.css} css`);
          if (!inBody(lay, t.r)) assert(t.r.x >= R.x - 0.01 && t.r.x + t.r.w <= R.x + R.w + 0.01, `${ly.name}: ${t.id} in the window`);
        }
        const col = lay.cols.find((c) => c.track.id === 'oathkeeper');
        if (col) {
          eq(col.rows[2].length, 3, `${ly.name}: three on the fork`);
          for (const n of col.rows[2]) assert(n.x >= col.x - 0.01 && n.x + n.w <= col.x + col.w + 0.01, `${ly.name}: ${n.id} inside its column ${JSON.stringify(n)} ${JSON.stringify(col)}`);
        }
      }
      // the rule mirror: Challenge taken, the other two are 'fork'
      const ranks = { b2_warden_oathkeeper_commanding_voice: 2, b2_warden_oathkeeper_hold_the_line: 2, b2_warden_oathkeeper_challenge: 1 };
      eq(nodeWhy(b2Class('warden'), { ranks }, 25, 5, SWORN_NODE_ID), 'fork', 'the third side is shut once another is taken');
      eq(nodeWhy(b2Class('warden'), { ranks: { ...ranks, b2_warden_oathkeeper_challenge: 0 } }, 25, 5, SWORN_NODE_ID) === 'fork', false, 'open while none is taken');
    } finally { setB2Classes(null); }
    eq(Object.keys(b2Class('warden').nodes).includes(SWORN_NODE_ID), false, 'back to BUILDS2');
  } },
];
