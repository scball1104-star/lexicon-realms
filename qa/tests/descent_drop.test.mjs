// BACKLOG 219, the Long Descent, slice 2 (row 219 piece 1): what a run gives the REAL hero, and what it may take in.
// Scott's order holds: save safety first. The game's own save code runs here (qa/tests/_descent_harness.mjs).
//
//   drop once under crash   a whole run to the floor 10 landing, with the tab killed after EVERY write, a torn write at
//                           every write the Descent makes, and a full device at every write: on each next load the real
//                           hero is intact but for its awards, and each award (the floor 5 and floor 10 Deepfound
//                           pieces, the floor 10 mark and title) is there once or not at all; finishing the run then
//                           leaves each exactly once
//   the pieces              item level = the real level + 3 (floor 5) and + 4 (floor 10), worn at once (their own wear
//                           level), bound, sold for little, the Deepfound colour, the normal loot-waiting and bag paths
//   carry in                up to 2 Deepfound pieces go in as copies at the run hero's level, grow with it, survive a
//                           landing reload, and the real ones come back out unchanged
//   floor 10                resume at the floor 10 landing; the depth mark and title saved once, shown where titles
//                           show, never mirrored to the account's other heroes; the best floor kept
//   keepsakes               15 run-only finds in the same chests; they work, and a landing keeps them
//   determinism             the same seed and hero give the same floors, chests and drops (row 221 depends on it)
import { assert, eq } from './_helpers.mjs';
import { CHAR_KEY, WAL_KEY, createCharStore, mirrorTitles } from '../../src/ui/save.js';
import { RUN_KEY, hidOf } from '../../src/descent/run_store.js';
import { DESCENT_RULES, KEEPSAKES, KEEPSAKE_IDS, parseDescentId, deepLevels } from '../../src/data/descent.js';
import { TITLES } from '../../src/data/titles.js';
import { resolveItem } from '../../src/sim/loot.js';
import { noTrade } from '../../src/sim/trade.js';
import { itemTooltip } from '../../src/ui/menus.js';
import { RARITY_COLOR } from '../../src/ui/gamedata.js';
import { C, cleanup, fakeStorage, game, realHero, charOf, plainOf, awardsOf, heroView } from './_descent_harness.mjs';

const EM = '\u2014';

/** The run the crash test replays: in at the door, a keepsake and a gear find, on to the floor 10 landing, walk out. */
function run10(G) {
  G.flow.go(); G.step(2);
  if (!G.flow.active) return 'refused';
  G.saveProgress();                          // the 5 s autosave while the run hero plays: never a hero save
  G.takeKind('keep');
  G.downTo(5);
  G.saveProgress();
  G.downTo(10);
  G.flow.walkOut(); G.step(2);
  return 'done';
}
/** After a crash: the next load. The real hero is intact but for its awards, each there at most once; then the run is
 *  finished (resumed where it was, or begun again: the harness's seed is fixed, so the same drop ids) and each award is
 *  there exactly once. Returns how many awards were there before finishing. */
function loadAndFinish(dump, id, plain0, label) {
  const G = game(fakeStorage(dump));
  const at = (when) => {
    const a = awardsOf(G.storage.dump(), id);
    eq(plainOf(G.storage.dump(), id), plain0, `${label}: ${when}: the real hero byte-identical but for its awards`);
    for (const f of [5, 10]) assert((a.byFloor[f] || 0) <= 1, `${label}: ${when}: the floor ${f} piece at most once`);
    eq(new Set(a.taken).size, a.taken.length, `${label}: ${when}: each drop id once`);
    eq(a.pieces.length, a.taken.length, `${label}: ${when}: a piece for each id`);
    assert(a.titles.filter((t) => t === 'deep_tenth').length <= 1, `${label}: ${when}: the title at most once`);
    if (a.deep && a.deep.marks.includes(10)) assert(a.titles.includes('deep_tenth') && a.deep.best === 10, `${label}: ${when}: the mark and its title together`);
    assert(G.storage.getItem(WAL_KEY) == null, `${label}: ${when}: no write-ahead copy left`);
    return a;
  };
  const a0 = at('on load');
  const e = G.enter(id);
  assert(e && G.w.state.ents.filter((x) => x.kind === 'player').length === 1, `${label}: one hero in the world`);
  if (!G.flow.active) { G.flow.go(); G.step(2); }
  assert(G.flow.active, `${label}: the run goes on`);
  G.downTo(10);
  G.flow.walkOut(); G.step(2);
  const a1 = at('finished');
  eq(JSON.stringify(a1.byFloor), JSON.stringify({ 5: 1, 10: 1 }), `${label}: finished: each piece exactly once`);
  eq(a1.titles.filter((t) => t === 'deep_tenth').length, 1, `${label}: finished: the title once`);
  eq(JSON.stringify(a1.deep.marks), '[10]', `${label}: finished: the mark once`);
  const back = G.me();
  assert(back && !back.descent && (back.pendingLoot || []).filter((x) => x.inst && x.inst.deep).length === 2, `${label}: the hero that comes back holds both`);
  return a0.pieces.length + (a0.deep && a0.deep.marks.length ? 1 : 0);
}
const deepIn = (list) => (list || []).filter((x) => x && x.inst && x.inst.deep);

export const tests = [
  {
    name: 'descent drop: a run to floor 10 killed after every write, torn at every Descent write, full at every write: each award once or not at all, never a damaged hero; finished, each exactly once',
    fn() {
      try {
        const { dump, id } = realHero();
        const plain0 = plainOf(dump, id);
        const st0 = fakeStorage(dump);
        const G0 = game(st0); G0.enter(id);
        const w0 = st0.writes;
        eq(run10(G0), 'done', 'the whole run');
        const N = st0.writes - w0;
        const a = awardsOf(st0.dump(), id);
        eq(JSON.stringify(a.byFloor), JSON.stringify({ 5: 1, 10: 1 }), 'an unbroken run: the two pieces');
        assert(st0.keys.slice(w0).filter((k) => k === WAL_KEY).length === 2, 'two locked writes, each behind its write-ahead copy');
        const seen = new Set();
        for (let k = 0; k <= N; k++) {
          const S = fakeStorage(dump, { dieAt: k });
          const G = game(S); G.enter(id); S.writes = 0;
          run10(G);
          seen.add(loadAndFinish(S.dump(), id, plain0, `died after write ${k} of ${N}`));
        }
        assert(seen.has(0) && seen.has(1) && seen.has(3), `every outcome is met (awards on the next load: ${[...seen].join()})`);
        let torn = 0;
        for (let k = 1; k <= N; k++) {
          const S = fakeStorage(dump, { tearAt: k });
          const G = game(S); G.enter(id); S.writes = 0;
          run10(G);
          if (S.torn.length) torn++;
          loadAndFinish(S.dump(), id, plain0, `torn at write ${k} (${S.torn.join() || 'not a Descent write'})`);
        }
        assert(torn >= 6, `the run record, both write-ahead copies and both locked hero writes were torn (${torn})`);
        for (let k = 1; k <= N; k++) {
          const S = fakeStorage(dump, { quotaAt: k });
          const G = game(S); G.enter(id); S.writes = 0;
          run10(G);
          if (G.flow.active) { G.flow.walkOut(); G.step(2); }
          loadAndFinish(S.dump(), id, plain0, `full at write ${k}`);
        }
      } finally { cleanup(); }
    },
  },
  {
    name: 'descent drop: a refused award is owed: tried again at the landing, kept in the landing record over a reload, and paid before the run ends; a lost award event is swept up at the landing',
    fn() {
      try {
        const { dump, id } = realHero();
        // the write-ahead copy of the floor 5 award is refused (full): the award is owed, then paid at the landing
        const S = fakeStorage(dump);
        const G = game(S); G.enter(id);
        G.flow.go(); G.step(2);
        const real = S.setItem.bind(S);
        let refuse = true;
        S.setItem = (k, v) => { if (refuse && k === WAL_KEY) throw new Error('QuotaExceededError'); return real(k, v); };
        G.downTo(5);
        assert(G.toasts.some((t) => /could not be saved yet/.test(t)), 'told it is owed');
        const rec = JSON.parse(S.getItem(RUN_KEY)).runs[hidOf({ id, name: 'Rowan' })];
        eq(rec.owed && rec.owed.length, 1, 'the landing record keeps it owed');
        eq(awardsOf(S.dump(), id).pieces.length, 0, 'not on the hero yet');
        // reload with room again: the resume pays it
        refuse = false;
        const G2 = game(fakeStorage(S.dump()));
        G2.enter(id);
        assert(G2.flow.active && parseDescentId(G2.me().zone).floor === 5, 'back at the floor 5 landing');
        eq(awardsOf(G2.storage.dump(), id).pieces.length, 1, 'paid on the resume, once');
        G2.flow.walkOut(); G2.step(2);
        eq(awardsOf(G2.storage.dump(), id).pieces.length, 1, 'still once');
        // an award whose event never reached the flow (a boss killed between world steps): the landing's sweep pays it
        const S3 = fakeStorage(dump);
        const G3 = game(S3); G3.enter(id);
        G3.flow.go(); G3.step(2);
        const onEvent = G3.flow.onEvent;
        G3.flow.onEvent = (ev) => (ev.type === 'descent' && ev.kind === 'deep' ? undefined : onEvent(ev));
        G3.downTo(5);
        eq(awardsOf(S3.dump(), id).pieces.length, 1, 'a lost award event: paid by the landing\'s sweep, once');
        G3.flow.onEvent = onEvent;
        G3.flow.walkOut(); G3.step(2);
        eq(awardsOf(S3.dump(), id).pieces.length, 1, 'and never twice');
      } finally { cleanup(); }
    },
  },
  {
    name: 'descent drop: a Deepfound piece is the real level + 3 (floor 5) or + 4 (floor 10), worn at once, bound, sold for little, in its own colour, through the normal loot and bag paths',
    fn() {
      try {
        const { dump, id } = realHero({ level: 14 });
        const S = fakeStorage(dump);
        const G = game(S); G.enter(id);
        G.flow.go(); G.step(2);
        G.downTo(10);
        G.flow.walkOut(); G.step(2);
        const a = awardsOf(S.dump(), id);
        const p5 = a.pieces.find((x) => x.inst.deep.floor === 5), p10 = a.pieces.find((x) => x.inst.deep.floor === 10);
        eq(p5.inst.ilvl, 17, 'floor 5: level 14 + 3'); eq(p10.inst.ilvl, 18, 'floor 10: level 14 + 4');
        eq(JSON.stringify(deepLevels(14, 5)), JSON.stringify({ ilvl: 17, req: 14 }), 'deepLevels');
        eq(deepLevels(49, 10).ilvl, 50, 'item level stops at 50'); eq(deepLevels(50, 5).req, 50, 'and so does the wear level');
        for (const p of [p5, p10]) {
          eq(p.inst.rarity, 'rare', 'rolled as a rare');
          eq(p.inst.bind, 'pickup', 'bound');
          const it = resolveItem(C, p, 'warden');
          eq(it.reqLevel, 14, 'worn at once: its wear level is the real hero\'s level');
          const plain = resolveItem(C, { item: p.item, inst: { ...p.inst, deep: undefined, bind: undefined } }, 'warden');
          eq(plain.reqLevel, p.inst.ilvl - 2, 'the normal rule would have been item level - 2');
          assert(it.value <= Math.max(1, Math.round(plain.value * DESCENT_RULES.deep.sellMul)) && it.value < plain.value, `sold for little (${it.value} of ${plain.value})`);
          eq(noTrade(C, p), 'pickup', 'never traded');
        }
        // the real hero is back: the pieces wait in the loot strip; it takes them into the bag and wears one at level 14
        const e = G.me();
        eq(e.level, 14, 'the real hero');
        eq(deepIn(e.pendingLoot).length, 2, 'both pieces waiting');
        G.w.enqueue(G.heroId, { t: 'loot_take' }); G.step(1);
        const inBag = deepIn(e.bag);
        eq(inBag.length, 2, 'taken into the bag (the game\'s own loot_take)');
        const v = G.w.snapshot().hud[G.heroId];
        const view = (v.bag.items || []).find((x) => x.deep);
        assert(view && view.rarity === 'deepfound' && view.deep.floor >= 5 && view.reqLevel === 14 && view.bind === 'pickup', 'the bag view: Deepfound colour, its floor, its wear level, bound');
        assert(RARITY_COLOR.deepfound, 'the Deepfound colour');
        const tip = itemTooltip(view);
        assert(tip.titleColor === RARITY_COLOR.deepfound && /Deepfound/.test(tip.sub) && /Long Descent/.test(tip.body), 'the tooltip names it');
        const slot = inBag[0];
        G.w.enqueue(G.heroId, { t: 'equip', uid: slot.uid, item: slot.item }); G.step(1);
        const worn = e.equip[C.items[slot.item].slot];
        assert(worn && worn.item === slot.item && worn.inst && worn.inst.deep, 'worn at once by the level 14 hero');
        // saved and loaded: the piece, its record and the hero's depth record go through the normal save
        G.saveProgress();
        const G2 = game(fakeStorage(S.dump()));
        const e2 = G2.enter(id);
        assert(Object.values(e2.equip).some((x) => x && x.inst && x.inst.deep), 'a reload keeps it worn');
        eq(JSON.stringify(e2.deep), JSON.stringify(awardsOf(S.dump(), id).deep), 'the depth record round-trips');
      } finally { cleanup(); }
    },
  },
  {
    name: 'descent drop: carry in up to 2 Deepfound pieces: copies at the run hero\'s level that grow with it and survive a landing reload; the real ones come back out unchanged',
    fn() {
      try {
        let pieces = null;
        const { dump, id } = realHero({ prep: (e, G) => {
          const ds = { real: { level: 14, cleared: [] }, seed: 99, cls: 'warden' };
          const a = G.w.descent.deepPiece(ds, 5), b = G.w.descent.deepPiece({ ...ds, seed: 98 }, 10), c = G.w.descent.deepPiece({ ...ds, seed: 97 }, 5);
          pieces = [a, b, c];
          const slotA = C.items[a.item].slot;
          e.equip[slotA] = { item: a.item, qty: 1, inst: a.inst, uid: 801 };
          e.bag.push({ item: b.item, qty: 1, inst: b.inst, uid: 802 }, { item: c.item, qty: 1, inst: c.inst, uid: 803 }, { item: 'gear_sword', qty: 1, inst: { ilvl: 12, rarity: 'magic', affixes: [] }, uid: 804 });
        } });
        const before = JSON.parse(charOf(dump, id)).state;
        const slotA = C.items[pieces[0].item].slot;
        const S = fakeStorage(dump);
        const G = game(S); G.enter(id);
        G.flow.go({ carry: [{ slot: slotA }, { uid: 802 }, { uid: 803 }] }); G.step(2);
        assert(G.flow.active, 'in the run');
        const e = G.me();
        const carried = G.w.descent.carriedOf(e);
        eq(carried.length, DESCENT_RULES.deep.carry, 'two carried, the third left at the door');
        for (const x of carried) {
          eq(x.inst.ilvl, 1, 'made the run hero\'s level (1)');
          eq(resolveItem(C, x, 'warden').reqLevel, 1, 'worn at level 1');
          assert(x.inst.carried && x.inst.carried.ilvl >= 17, 'the real numbers kept');
          assert(x.inst.affixes.every((f, k) => f.value <= x.inst.carried.affixes[k].value), 'its affixes scaled down');
          assert(Object.values(e.equip).includes(x), 'worn');
        }
        const rec = JSON.parse(S.getItem(RUN_KEY)).runs[hidOf({ id, name: 'Rowan' })];
        eq(rec.carry.length, 2, 'the run record holds the two copies');
        eq(rec.carry[0].inst.minor, pieces[0].inst.minor, 'with their own power');
        // a plain piece can never be carried
        const G9 = game(fakeStorage(dump)); G9.enter(id);
        G9.flow.go({ carry: [{ uid: 804 }] }); G9.step(2);
        eq(G9.w.descent.carriedOf(G9.me()).length, 0, 'only Deepfound pieces go in');
        G9.flow.walkOut(); G9.step(2);
        // they grow with the run hero
        G.toStair();
        eq(G.me().level, 3, 'floor 2: level 3');
        assert(G.w.descent.carriedOf(G.me()).every((x) => x.inst.ilvl === 3), 'and so are the carried pieces');
        G.downTo(5);
        const lvl = G.me().level;
        // a reload at the floor 5 landing: still worn, at the run level
        const G2 = game(fakeStorage(S.dump()));
        const e2 = G2.enter(id);
        assert(G2.flow.active && parseDescentId(e2.zone).landing, 'the floor 5 landing');
        const c2 = G2.w.descent.carriedOf(e2);
        eq(c2.length, 2, 'the carried pieces came back with the landing');
        assert(c2.every((x) => x.inst.ilvl === Math.min(lvl, x.inst.carried.ilvl)), 'at the run level');
        G2.flow.walkOut(); G2.step(2);
        // the real hero: the pieces exactly as they were, where they were (the floor 5 award is the only change)
        const after = JSON.parse(charOf(G2.storage.dump(), id)).state;
        eq(JSON.stringify(after.equip), JSON.stringify(before.equip), 'worn gear unchanged');
        eq(JSON.stringify(after.bag), JSON.stringify(before.bag), 'bag unchanged');
        eq(plainOf(G2.storage.dump(), id), plainOf(dump, id), 'the whole hero unchanged but for its award');
        const back = G2.me();
        eq(JSON.stringify(back.equip[slotA]), JSON.stringify(before.equip[slotA]), 'the real piece comes back out unchanged');
        eq(heroView(G2.io.saveState(G2.heroId)), heroView(before), 'the same hero');
      } finally { cleanup(); }
    },
  },
  {
    name: 'descent drop: a reload at the floor 10 landing resumes there (level, gear, keepsakes kept); stop and carry on from it; its stair is shut',
    fn() {
      try {
        const { dump, id } = realHero();
        const S = fakeStorage(dump);
        const G = game(S); G.enter(id);
        G.flow.go(); G.step(2);
        G.takeKind('keep');
        const keep = G.me().descent.keeps[0];
        assert(keep && G.me().keepPw.length === 1, 'a keepsake taken on floor 1');
        assert(G.downTo(10), 'on to the floor 10 landing');
        const e = G.me();
        const lvl = e.level, eq0 = JSON.stringify(Object.keys(e.equip).sort());
        const rec = JSON.parse(S.getItem(RUN_KEY)).runs[hidOf({ id, name: 'Rowan' })];
        eq(rec.landing, 10, 'the record is at the floor 10 landing'); eq(rec.deepest, 10, 'deepest 10');
        eq(JSON.stringify(rec.keeps), JSON.stringify([keep]), 'with its keepsake');
        const G2 = game(fakeStorage(S.dump()));
        const e2 = G2.enter(id);
        const z = parseDescentId(e2.zone);
        assert(G2.flow.active && z.landing && z.floor === 10, 'back at the floor 10 landing');
        assert(G2.toasts.some((t) => /floor 10 landing/.test(t)), 'told where');
        eq(e2.level, lvl, 'its level'); eq(JSON.stringify(Object.keys(e2.equip).sort()), eq0, 'its gear');
        eq(JSON.stringify(e2.descent.keeps), JSON.stringify([keep]), 'its keepsake');
        assert(e2.keepPw && e2.keepPw[0].id === keep, 'working again');
        const st = G2.objs('stair')[0];
        assert(st && st.dsc.shut, 'the stair down from floor 10 is shut');
        const h = G2.w.descent.hudOf(e2);
        assert(h.landing && h.last && h.floor === 10, 'the HUD: the last landing of this piece');
        G2.flow.stop(); G2.step(1);
        assert(!G2.flow.active && !G2.me().descent, 'stopped: the real hero is back');
        eq(G2.flow.state().stopped.landing, 10, 'the door card offers carry on from floor 10');
        G2.flow.carryOn(); G2.step(2);
        assert(G2.flow.active && parseDescentId(G2.me().zone).floor === 10, 'carry on: the floor 10 landing');
        G2.flow.walkOut(); G2.step(2);
        eq(G2.cards[0].deepest, 10, 'the end card: deepest 10');
        eq(G2.flow.state().best.floor, 10, 'the best floor is kept');
      } finally { cleanup(); }
    },
  },
  {
    name: 'descent drop: the floor 10 depth mark and title are saved once, shown where titles show, hidden with the title, and stay with their own hero',
    fn() {
      try {
        const { dump, id } = realHero();
        const S = fakeStorage(dump);
        const G = game(S);
        const r2 = G.store.add({ name: 'Ashlin', cls: 'scribe', look: 0 });   // another hero on the same device
        G.enter(id);
        for (let n = 0; n < 2; n++) { G.flow.go(); G.step(2); G.downTo(10); G.flow.walkOut(); G.step(2); }
        const a = awardsOf(S.dump(), id);
        eq(a.titles.filter((t) => t === 'deep_tenth').length, 1, 'the title once, after two runs to floor 10');
        eq(a.title, 'deep_tenth', 'shown (the hero showed none)');
        eq(JSON.stringify(a.deep.marks), '[10]', 'the mark once'); eq(a.deep.best, 10, 'best 10');
        eq(a.byFloor[5], 1, 'the second clear of floor 5: no sure thing (this seed\'s 25% roll missed)');
        eq(TITLES.deep_tenth.text, 'of the Tenth Floor', 'its words'); assert(TITLES.deep_tenth.hero, 'a hero\'s own title');
        // shown where titles show: the character panel's list and the nameplate's line, with the lantern mark beside it
        const e = G.me();
        assert(e.titles.includes('deep_tenth') && e.title === 'deep_tenth', 'the real hero holds it');
        const view = G.w.internals.titles.view(e);
        assert(view && view.list.some((t) => t.id === 'deep_tenth' && t.text === 'of the Tenth Floor'), 'the character panel lists it');
        const pub = G.w.snapshot().entities.find((x) => x.id === G.heroId);
        eq(pub.title, 'deep_tenth', 'the nameplate line'); eq(pub.deepMark, 10, 'the depth mark by the name');
        G.w.internals.titles.set(e, null);
        const pub2 = G.w.snapshot().entities.find((x) => x.id === G.heroId);
        assert(!pub2.title && pub2.deepMark == null, 'hidden with the same setting that hides titles');
        // never mirrored to the account's other heroes
        G.saveProgress();
        const other = createCharStore(fakeStorage(S.dump())).get(r2.char.id);
        assert(!(other.state && (other.state.titles || []).includes('deep_tenth')), 'the other hero does not get it');
        const data = { chars: [{ id: 1, state: { titles: ['deep_tenth', 'the_unsold'] } }, { id: 2, state: { titles: [] } }] };
        mirrorTitles(data);
        eq(data.chars[1].state.titles.join(), 'the_unsold', 'mirrorTitles passes an account title on and keeps a depth title home');
      } finally { cleanup(); }
    },
  },
  {
    name: 'descent drop: keepsakes: 15 run-only finds, a power record each; taking one works at once; never two of the same in a run',
    fn() {
      try {
        eq(KEEPSAKE_IDS.length, 15, 'about 15 keepsakes');
        const STATS = new Set(['maxHp', 'crit', 'speed', 'damageDone', 'damageTaken', 'healingDone', 'dodge', 'autoSpeed', 'castTime']);
        for (const k of Object.values(KEEPSAKES)) {
          assert(k.name && k.text && !k.name.includes(EM) && !k.text.includes(EM), `${k.id}: words, no dashes`);
          assert((k.mods && k.mods.length) || (k.procs && k.procs.length), `${k.id}: does something`);
          for (const m of k.mods || []) assert(STATS.has(m.stat), `${k.id}: ${m.stat} is a stat the game reads`);
          for (const p of k.procs || []) assert(['cast', 'kill', 'crit', 'damageTaken'].includes(p.on) && p.effects.length, `${k.id}: a proc the game fires`);
        }
        assert(KEEPSAKES.ks_tolling_bell.text.startsWith('One skill in ten rings a bell'), 'the brief\'s own example');
        // a run hero takes Mudstone Heart: 10% more health at once; Tally Stick: 8% more damage
        const { dump, id } = realHero();
        const G = game(fakeStorage(dump)); G.enter(id);
        G.flow.go(); G.step(2);
        const e = G.me();
        const S = G.w.internals.stats;
        const hp0 = e.hpMax;
        e.descent.keeps = [];
        const take = (kid) => { const c = G.objs('chest').find((o) => o.dsc.find && o.dsc.find.kind === 'keep'); c.dsc.find = { kind: 'keep', id: kid }; e.x = c.x; e.y = c.y + 64; G.w.enqueue(G.heroId, { t: 'interact', id: c.id }); return G.step(1); };
        const ev = take('ks_mudstone_heart');
        assert(ev.some((x) => x.type === 'descent' && x.kind === 'find' && x.find.kind === 'keep' && x.find.keep === 'ks_mudstone_heart'), 'found');
        eq(e.hpMax, Math.round(hp0 * 1.1), '10% more health at once');
        eq(S.mod(e, 'maxHp').mul, 1.1, 'through the power path');
        const h = G.w.descent.hudOf(e);
        eq(h.keeps.map((k) => k.name).join(), 'Mudstone Heart', 'the HUD lists it');
        G.flow.walkOut(); G.step(2);
        assert(!G.me().keepPw, 'gone with the run');
        eq(G.cards[0].keeps, 1, 'the end card counts it');
        // every keepsake once at most in a run (12 seeds, 10 floors)
        for (let s = 1; s <= 12; s++) {
          const ids = [];
          for (let f = 1; f <= 10; f++) for (const x of G.w.descent.findsOf(s * 7919, f, 'mender')) if (x.kind === 'keep') ids.push(x.id);
          eq(ids.length, 10, 'one a floor'); eq(new Set(ids).size, 10, `seed ${s}: never twice`);
        }
      } finally { cleanup(); }
    },
  },
  {
    name: 'descent drop: determinism: the same seed and hero give the same floors, chests, keepsakes and Deepfound drops; another seed differs',
    fn() {
      try {
        const once = (seed) => {
          const { dump, id } = realHero({ name: 'Rowan', level: 20 });
          const G = game(fakeStorage(dump), { seed }); G.enter(id);
          G.flow.go(); G.step(2);
          const floors = [];
          for (let f = 1; f <= 10; f++) { G.w.descent.ensure(C.descent.floorId(seed, f)); floors.push(JSON.stringify(G.w.descent.planOf(seed, 'warden', f))); }
          G.takeKind('keep');
          G.downTo(10);
          const deep = G.events.filter((x) => x.kind === 'deep').map((x) => JSON.stringify(x.award));
          G.flow.walkOut(); G.step(2);
          const out = { floors, deep, stored: JSON.stringify(awardsOf(G.storage.dump(), id).pieces) };
          cleanup();
          return out;
        };
        const a = once(424242), b = once(424242), c = once(13579);
        eq(a.floors.join('|'), b.floors.join('|'), 'the same floors, foes and chests');
        eq(a.deep.length, 2, 'two awards'); eq(a.deep.join('|'), b.deep.join('|'), 'the same Deepfound drops');
        eq(a.stored, b.stored, 'stored the same');
        assert(JSON.parse(a.deep[0]).inst.ilvl === 23 && JSON.parse(a.deep[1]).inst.ilvl === 24, 'made for a level 20 hero');
        for (let f = 0; f < 10; f++) assert(a.floors[f] !== c.floors[f], `floor ${f + 1}: another seed differs`);
        assert(a.deep.join('|') !== c.deep.join('|'), 'and drops differently');
      } finally { cleanup(); }
    },
  },
];
