// Hero backup (saves lane, 2026-11-28): copy codes and .lrhero files (src/ui/backup.js), import without overwriting
// (save.js importChar), automatic copies before a format change and once a day (save.js takeSnap / snapDaily).
import { assert, eq } from './_helpers.mjs';
import { encodeHero, decodeHero, crc32, toB64url, fromB64url, CODE_PREFIX, backupFileName, heroSummary } from '../../src/ui/backup.js';
import { createCharStore, migrate, CHAR_KEY, SAVE_VERSION, STATE_VERSION, CLASS_IDS, SHARED_KEY, loadShared, saveShared, SNAP_KEY, SNAP_KEEP, loadSnaps, takeSnap, snapDaily, padBar, MAX_CHARS } from '../../src/ui/save.js';
import { createWorld } from '../../src/sim/index.js';
import { buildContent } from '../../src/data/maps/index.js';
import { bagAdd, bagCapacity, rollGear } from '../../src/sim/loot.js';
import { createRng } from '../../src/sim/rng.js';

function fakeStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
}
const J = (v) => JSON.stringify(v);
const deepEq = (a, b, msg) => eq(J(a), J(b), msg);

let CONTENT = null;
const content = () => (CONTENT || (CONTENT = buildContent()));
const TILE_SUB = 256 * 16;

/** A hero played in the real world at `level`, saved the way main.js saveState saves it. full: four Loom Bags filled
 *  with rolled epic gear, every slot worn, the hero's own chest tab full, lots of quests done. */
function playedHero(cls, level, { full = false, seed = 3, name = 'Hero' } = {}) {
  const C = content();
  const world = createWorld({ seed, content: C });
  const pid = world.addPlayer({ name, cls, level, lanternStone: true });
  const e = world.get(pid);
  if (full) {
    const ctx = { content: C, rng: createRng(seed * 7 + level) };
    e.bags = ['loom_bag', 'loom_bag', 'loom_bag', 'loom_bag'];
    e.bag = [];
    const cap = bagCapacity(e, C);
    for (let i = 0; i < cap; i++) { const g = rollGear(ctx, { ilvl: level, cls, rarity: i % 3 ? 'rare' : 'epic' }); bagAdd(e, g.item, 1, g.inst, C); }
    eq(e.bag.length, cap, 'every bag slot is full');
    for (const slot of Object.keys(e.equip || {})) { const g = rollGear(ctx, { ilvl: level, cls, rarity: 'epic' }); e.equip[slot] = { item: g.item, inst: g.inst }; }
    e.gold = 123456;
    e.questsDone = Object.keys(C.quests || {}).slice(0, 400);
  }
  const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
  const state = { v: 2, name: e.name, cls: e.cls, look: e.look, level: e.level, xp: e.xp, gold: e.gold || 0, zone: e.zone, tx: Math.floor(e.x / TILE_SUB), ty: Math.floor((e.y - 1) / TILE_SUB),
    bag: clone(e.bag), bags: clone(e.bags), equip: clone(e.equip), known: clone(e.known), bar: padBar(e.bar), talents: clone(e.talents),
    quests: clone(e.quests), questsDone: clone(e.questsDone), nodesUsed: clone(e.nodesUsed), respecs: e.respecs || 0, lantern: clone(e.lantern),
    ...(clone(world.saveFields(pid)) || {}), savedAt: 1764300000000 };
  if (full) {
    // the hero's own Lantern Chest tab, full of gear as well (4 rows of 10)
    const ctx = { content: C, rng: createRng(99) };
    state.chest = { ...(state.chest || {}), rows: 4, items: Array.from({ length: 40 }, () => rollGear(ctx, { ilvl: level, cls, rarity: 'rare' })) };
  }
  return { id: 7, name, cls, look: 1, level: e.level, xp: e.xp || 0, zone: e.zone, zoneName: 'Willowmere', x: state.tx, y: state.ty, createdSeq: 3, lastPlayedSeq: 9, hinted: true, state };
}
/** A restored hero goes back into a world (main.js specFor, the fields that matter for the check). */
function intoWorld(c) {
  const s = c.state, world = createWorld({ seed: 5, content: content() });
  const pid = world.addPlayer({ name: c.name, cls: c.cls, look: c.look, level: s.level, xp: s.xp, gold: s.gold, bag: s.bag, bags: s.bags, equip: s.equip,
    known: s.known, bar: s.bar, talents: s.talents, quests: s.quests, questsDone: s.questsDone, build: s.build, chest: s.chest, gbag: s.gbag, lanternStone: true });
  return world.get(pid);
}

export const tests = [
  {
    name: 'backup: crc32 and base64url are right (known values, every byte value)',
    fn() {
      eq(crc32(new TextEncoder().encode('123456789')), 'cbf43926', 'the standard CRC-32 check value');
      const all = new Uint8Array(256 * 3).map((_, i) => i & 255);
      deepEq([...fromB64url(toB64url(all))], [...all], 'every byte value round trips');
      assert(!/[+/=]/.test(toB64url(all)), 'url-safe, no padding');
    },
  },
  {
    name: 'backup: every class at levels 1, 12, 24 and 35 round trips through a code, loads back into the world unchanged',
    async fn() {
      for (const cls of CLASS_IDS) {
        for (const level of [1, 12, 24, 35]) {
          const hero = playedHero(cls, level, { full: level === 35, name: `Ada${'abcde'[CLASS_IDS.indexOf(cls)]}` });
          const code = await encodeHero(hero);
          assert(code.startsWith(CODE_PREFIX + 'z'), 'packed code');
          assert(/^LR1-z[A-Za-z0-9_-]+\.[0-9a-f]{8}$/.test(code), 'one line: prefix, body, check');
          const r = await decodeHero(code);
          assert(r.ok, `${cls} ${level}: ${r.reason}`);
          deepEq(r.char, hero, `${cls} L${level}: the hero comes back field for field`);
          eq(r.summary.level, level); eq(r.summary.cls, cls); eq(r.sv, SAVE_VERSION);
          // imported into a fresh device and played: the same hero
          const store = createCharStore(fakeStorage());
          const imp = store.importChar(r.char);
          assert(imp.ok, imp.reason);
          const p = intoWorld(store.get(imp.char.id));
          eq(p.level, level, 'level'); eq(p.gold || 0, hero.state.gold || 0, 'gold');
          eq((p.bag || []).length, hero.state.bag.length, 'bag');
          deepEq((p.bag || []).map((s) => s.item), hero.state.bag.map((s) => s.item), 'bag items');
          deepEq((p.bag || []).map((s) => J(s.inst || null)), hero.state.bag.map((s) => J(s.inst || null)), 'every rolled piece keeps its affixes');
          deepEq(Object.keys(p.equip || {}).sort(), Object.keys(hero.state.equip || {}).sort(), 'equip slots');
        }
      }
    },
  },
  {
    name: 'backup: the shared chest rides along only when asked, and a plain code (no compression) reads too',
    async fn() {
      const hero = playedHero('scribe', 12);
      const tab = { rows: 2, items: [{ item: 'minor_potion', qty: 5 }], glyphs: [] };
      const withTab = await decodeHero(await encodeHero(hero, { shared: tab }));
      deepEq(withTab.shared, tab, 'the shared tab');
      const without = await decodeHero(await encodeHero(hero));
      eq(without.shared, null, 'no tab unless asked');
      eq((await decodeHero(await encodeHero(hero, { shared: { rows: 0, items: [], glyphs: [] } }))).shared, null, 'an empty tab is not carried');
      const plain = await encodeHero(hero, { zip: false });
      assert(plain.startsWith('LR1-j'), 'plain flag');
      deepEq((await decodeHero(plain)).char, hero, 'plain code reads');
      // spaces and line breaks (a code wrapped by a mail app) are ignored; text around it too
      const code = await encodeHero(hero);
      const wrapped = 'My hero:\n' + code.match(/.{1,60}/g).join('\n  ') + '\nthanks';
      assert((await decodeHero(wrapped)).ok, 'wrapped code reads');
      assert(backupFileName(hero, new Date(2026, 10, 28, 12).getTime()) === 'Hero_L12_2026-11-28.lrhero', backupFileName(hero));
    },
  },
  {
    name: 'backup: a damaged, cut, mistyped, foreign or newer code is refused with a plain reason, and nothing is imported',
    async fn() {
      const hero = playedHero('warden', 24);
      const code = await encodeHero(hero);
      const body = code.slice(5, code.lastIndexOf('.'));
      const flip = (s, i) => s.slice(0, i) + (s[i] === 'A' ? 'B' : 'A') + s.slice(i + 1);
      const bad = {
        empty: '',
        words: 'hello there',
        cut: code.slice(0, Math.floor(code.length / 2)),
        cutCheck: code.slice(0, -3),
        oneLetter: `LR1-z${flip(body, Math.floor(body.length / 2))}${code.slice(code.lastIndexOf('.'))}`,
        firstLetter: `LR1-z${flip(body, 0)}${code.slice(code.lastIndexOf('.'))}`,
        check: code.slice(0, -1) + (code.endsWith('0') ? '1' : '0'),
        newerFormat: code.replace('LR1-', 'LR2-'),
        flag: code.replace('LR1-z', 'LR1-q'),
      };
      for (const [k, text] of Object.entries(bad)) {
        const r = await decodeHero(text);
        eq(r.ok, false, `${k} refused`);
        assert(typeof r.reason === 'string' && r.reason.length > 8 && !/—/.test(r.reason), `${k}: a plain reason`);
      }
      // a code that is sound but carries a newer save version, or something that is not a hero
      const enc = new TextEncoder();
      const mk = (p, flag = 'j') => { const j = enc.encode(JSON.stringify(p)); return `LR1-${flag}${toB64url(j)}.${crc32(j)}`; };
      eq((await decodeHero(mk({ k: 'lrhero', f: 1, sv: SAVE_VERSION + 1, at: 1, char: hero }))).ok, false, 'newer save version refused');
      eq((await decodeHero(mk({ k: 'other', f: 1, sv: 2, char: hero }))).ok, false, 'not a hero payload');
      eq((await decodeHero(mk({ k: 'lrhero', f: 1, sv: 2, char: { ...hero, cls: 'pirate' } }))).ok, false, 'unknown class');
      eq((await decodeHero(mk({ k: 'lrhero', f: 1, sv: 2, char: null }))).ok, false, 'no hero');
    },
  },
  {
    name: 'backup: v1 save -> migrate (automatic copy taken first) -> back up -> restore on another device',
    async fn() {
      const v1state = { v: 1, name: 'Bram', cls: 'wayfinder', look: 2, level: 9, xp: 777, gold: 41, zone: 'valley', tx: 30, ty: 20,
        bag: [{ item: 'minor_potion', qty: 3, uid: 2 }], bags: ['starter_satchel'], equip: { main: { item: 'willow_rod', uid: 1 } },
        known: ['wayfinder_quick_shot', 'wayfinder_pinning_shot'], bar: ['wayfinder_quick_shot', 'wayfinder_pinning_shot'], talents: {}, quests: {}, questsDone: ['q01_hob'],
        nodesUsed: {}, respecs: 0, lantern: { zone: 'valley', id: 'stones', x: 30, y: 20 }, qbag: [], pendingLoot: [], hp: 90, res: { kind: 'focus', cur: 50 }, cdLeft: {}, auras: [], escorts: [] };
      const v1 = { v: 1, nextId: 3, seq: 12, chars: [
        { id: 1, name: 'Bram', cls: 'wayfinder', look: 2, level: 9, xp: 777, zone: 'valley', zoneName: 'Willowmere Valley', x: 30, y: 20, createdSeq: 1, lastPlayedSeq: 12, state: v1state },
        { id: 2, name: 'Cora', cls: 'mender', look: 0, level: 1, xp: 0, zone: null, x: null, y: null, createdSeq: 2, lastPlayedSeq: 2 },
      ] };
      const st = fakeStorage({ [CHAR_KEY]: JSON.stringify(v1) });
      const store = createCharStore(st);
      eq(store.data.v, SAVE_VERSION, 'migrated');
      // the automatic copies: one per hero, as they were (v1), taken before the change
      const snaps = loadSnaps(st);
      eq(snaps.length, 2, 'a copy of each hero before the update');
      for (const s of snaps) { eq(s.why, 'update'); eq(s.sv, 1); }
      deepEq(snaps.find((s) => s.name === 'Bram').char.state, v1state, 'the copy is the v1 hero exactly');
      // back up the migrated hero, restore it on a new device
      const bram = store.list().find((c) => c.name === 'Bram');
      eq(bram.state.v, STATE_VERSION);
      const r = await decodeHero(await encodeHero(bram));
      assert(r.ok, r.reason);
      deepEq(r.char, bram, 'the migrated hero round trips');
      const other = createCharStore(fakeStorage());
      const imp = other.importChar(r.char);
      assert(imp.ok, imp.reason);
      const p = intoWorld(imp.char);
      eq(p.level, 9); eq(p.gold, 41); eq(p.cls, 'wayfinder');
      // a v1 copy restores too (decoded through migrateCharV1, the same as a load)
      const { normalizeHero } = await import('../../src/ui/backup.js');
      const fromSnap = normalizeHero(snaps.find((s) => s.name === 'Bram').char, 1);
      deepEq(fromSnap, migrate(JSON.stringify(v1)).data.chars[0], 'a v1 copy migrates the same way as a v1 save');
      // a code made from a v1 hero (sv 1) migrates on restore as well
      const enc = new TextEncoder();
      const j = enc.encode(JSON.stringify({ k: 'lrhero', f: 1, sv: 1, at: 1, char: v1.chars[0] }));
      const r1 = await decodeHero(`LR1-j${toB64url(j)}.${crc32(j)}`);
      assert(r1.ok, r1.reason);
      eq(r1.char.state.v, STATE_VERSION, 'v1 hero in a code comes in as v2');
      eq(r1.char.state.build.freeRespecWhy, 'builds2', 'with the Builds 2 free respec, like a load');
    },
  },
  {
    name: 'backup: import never overwrites unasked: same name needs a new name for a copy, Replace keeps the id, ids never clash, 6 heroes is full',
    async fn() {
      const st = fakeStorage();
      const store = createCharStore(st);
      const a = store.add({ name: 'Ada', cls: 'mender', look: 0 }).char;
      store.update(a.id, { level: 5 });
      const hero = playedHero('scribe', 20, { name: 'Ada' });
      hero.id = a.id;                                   // the same id as the hero already here
      const r = await decodeHero(await encodeHero(hero));
      eq(store.importChar(r.char).ok, false, 'same name: refused without a new name');
      eq(store.get(a.id).cls, 'mender', 'the hero here is untouched');
      const cp = store.importChar(r.char, { as: 'new', name: 'adatwo' });
      assert(cp.ok, cp.reason);
      eq(cp.char.name, 'Adatwo'); eq(cp.char.state.name, 'Adatwo', 'the saved state carries the new name');
      assert(cp.char.id !== a.id, 'a new id'); eq(store.get(a.id).cls, 'mender', 'still untouched');
      assert(store.data.nextId > cp.char.id, 'nextId moves on');
      // Replace: same slot and id, the old one kept in the automatic copies first (as the UI does)
      assert(takeSnap(st, store.get(a.id), 'replace'));
      const rep = store.importChar(r.char, { as: 'replace', id: a.id });
      assert(rep.ok, rep.reason);
      eq(store.get(a.id).cls, 'scribe'); eq(store.get(a.id).id, a.id);
      eq(loadSnaps(st).filter((s) => s.why === 'replace' && s.char.cls === 'mender').length, 1, 'the replaced hero is in the copies');
      eq(store.list().length, 2);
      // persisted: a reload sees the same list
      deepEq(createCharStore(st).list().map((c) => c.name), store.list().map((c) => c.name));
      // full device
      for (const n of ['Bea', 'Cal', 'Dee', 'Eve']) store.add({ name: n, cls: 'warden', look: 0 });
      eq(store.list().length, MAX_CHARS);
      eq(store.importChar({ ...r.char, name: 'Zed' }).ok, false, 'six heroes: a new one is refused');
    },
  },
  {
    name: 'backup: automatic copies: once a day of play, the last 3 per hero, a deleted hero kept, a full storage never breaks the save',
    fn() {
      const st = fakeStorage();
      const store = createCharStore(st);
      const c = store.add({ name: 'Ada', cls: 'warden', look: 0 }).char;
      eq(snapDaily(st, store.get(c.id), Date.UTC(2026, 10, 1, 15)), false, 'a hero never in the world has nothing to copy');
      store.update(c.id, { state: playedHero('warden', 3).state });
      const day = (d, h = 15) => new Date(2026, 10, d, h).getTime();
      eq(snapDaily(st, store.get(c.id), day(1)), true, 'first play of the day');
      eq(snapDaily(st, store.get(c.id), day(1, 20)), false, 'once a day');
      eq(snapDaily(fakeStorage(st._m && Object.fromEntries(st._m)), store.get(c.id), day(1, 21)), false, 'once a day, read back from storage too');
      for (const d of [2, 3, 4, 5]) eq(snapDaily(st, store.get(c.id), day(d)), true, `day ${d}`);
      const mine = loadSnaps(st).filter((s) => s.name === 'Ada');
      eq(mine.length, SNAP_KEEP, 'the last 3');
      deepEq(mine.map((s) => s.day).sort(), ['2026-11-03', '2026-11-04', '2026-11-05'], 'the newest three days');
      store.remove(c.id);
      eq(loadSnaps(st).filter((s) => s.name === 'Ada').length, SNAP_KEEP, 'a deleted hero keeps its copies');
      // a storage that refuses big writes: the oldest copies go first, and the hero list is never touched
      const big = fakeStorage();
      const s2 = createCharStore(big);
      const h = s2.add({ name: 'Bo', cls: 'mender', look: 0 }).char;
      s2.update(h.id, { state: playedHero('mender', 12).state });
      const list0 = big.getItem(CHAR_KEY);
      for (const d of [1, 2, 3]) snapDaily(big, s2.get(h.id), day(d));
      const limit = big.getItem(SNAP_KEY).length - 10;
      const tight = { getItem: big.getItem, setItem: (k, v) => { if (k === SNAP_KEY && String(v).length > limit) throw new Error('QuotaExceeded'); big.setItem(k, v); } };
      takeSnap(tight, s2.get(h.id), 'daily', { now: day(9) });
      const after = loadSnaps(big);
      assert(after.length >= 1 && after.some((s) => s.day === '2026-11-09'), 'the new copy is kept, older ones dropped to fit');
      eq(big.getItem(CHAR_KEY), list0, 'the hero list is never touched');
      const refuse = { getItem: () => null, setItem: () => { throw new Error('blocked'); } };
      eq(takeSnap(refuse, s2.get(h.id)), false, 'blocked storage: false, no throw');
    },
  },
  {
    name: 'backup: the shared chest restored from a code goes under its own key and loads; the current one is not lost',
    async fn() {
      const st = fakeStorage();
      saveShared(st, { rows: 1, items: [{ item: 'hi_ether', qty: 2 }], glyphs: [] });
      const r = await decodeHero(await encodeHero(playedHero('mender', 4), { shared: { rows: 3, items: [{ item: 'minor_potion', qty: 9 }], glyphs: [] } }));
      // what the UI does on "Also restore the shared chest"
      st.setItem(SHARED_KEY + '.before_restore', st.getItem(SHARED_KEY));
      saveShared(st, r.shared);
      deepEq(loadShared(st), { rows: 3, items: [{ item: 'minor_potion', qty: 9 }], glyphs: [] });
      eq(JSON.parse(st.getItem(SHARED_KEY + '.before_restore')).items[0].item, 'hi_ether', 'the old tab kept');
    },
  },
  {
    name: 'backup: size of a code for a level 35 hero with full bags, worn gear and a full chest tab (reported)',
    async fn() {
      const sizes = {};
      for (const cls of CLASS_IDS) {
        const hero = playedHero(cls, 35, { full: true });
        const json = JSON.stringify(hero).length;
        const code = await encodeHero(hero);
        sizes[cls] = { json, code: code.length, bag: hero.state.bag.length, chest: hero.state.chest.items.length, done: hero.state.questsDone.length };
        assert(code.length < 60000, `${cls}: code ${code.length} letters`);
        assert(code.length < json / 2, 'packed to under half the JSON');
      }
      console.log(`       BACKUP_SIZE: ${Object.entries(sizes).map(([k, v]) => `${k} json=${v.json} code=${v.code} bag=${v.bag} chest=${v.chest} questsDone=${v.done}`).join('; ')}`);
      const w = playedHero('warden', 35, { full: true });
      eq(heroSummary(w).level, 35);
    },
  },
];
