// heroes lane (BACKLOG 239): "Jordan's character got reset" (2026-12-24 lunch).
// Part 1: a second tab no longer writes its old hero list over the newer one (sync on every write, the per-tab stamp), a
// refused write is no longer silent, the last good copy brings back a list that is missing or unreadable, and the game
// asks the browser to keep its storage. Part 2 (behind ?accounts=1): hero codes on the Worker (server/src/accounts.js,
// run in the plain Node stand-in) and the client (src/net/accounts.js, src/ui/accounts_ui.js), plus the heroes file.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { startLocal } from '../../server/local.mjs';
import { createCharStore, CHAR_KEY, LAST_KEY, SAVE_VERSION, SNAP_KEY, loadSnaps, keepLast, loadLast, askPersist, _resetPersistAsk } from '../../src/ui/save.js';
import { ACCT_HEROES, ACCT_BLOB, ACCT_WRITES } from '../../server/src/accounts.js';
import { createAccounts, makeCode, readCode, showCode, accountIds, planSync, fpOf, heroBlob, readBlob, accountsOn, accountsBase, ACCOUNTS_DEFAULT, CODE_ABC, CODE_LEN, ACCOUNT_KEY } from '../../src/net/accounts.js';
import { createAccountsUI, syncHeroes, settleConflict, heroesFileText, readHeroesFile, FILE_HEAD } from '../../src/ui/accounts_ui.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const mem = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m }; };
const stateOf = (name, cls, level, extra = {}) => ({ v: 2, name, cls, look: 0, level, xp: level * 10, gold: level * 5, zone: 'willowmere', tx: 3, ty: 4, bag: [], equip: {}, quests: {}, questsDone: [], savedAt: 1000 + level, ...extra });
/** what ui.js saveHero writes for a hero at `level` */
const save = (store, id, level) => { const c = store.get(id); return store.update(id, { level, xp: level * 10, zone: 'willowmere', zoneName: 'Willowmere', x: 3, y: 4, state: stateOf(c.name, c.cls, level) }); };
const levelIn = (storage, name) => { const c = JSON.parse(storage.getItem(CHAR_KEY)).chars.find((o) => o.name === name); return c ? c.state && c.state.level : null; };
async function withServer(fn, env = {}) {
  const s = await startLocal({ port: 0, env });
  try { return await fn(s); } finally { await s.close(); }
}
const req = (s, p, { method = 'GET', key, body, soft = false } = {}) => fetch(`${s.url}${p}${soft ? '?soft=1' : ''}`, { method, headers: { ...(key ? { 'X-Hero-Auth': key } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  .then(async (r) => ({ status: r.status, body: await r.json().catch(() => null), headers: r.headers }));

export const tests = [
  // ---------------------------------------------------------------- part 1
  {
    name: 'heroes part 1: a second tab no longer writes its old list over a hero made or saved in another tab (the reset)',
    fn() {
      const st = mem();
      const A = createCharStore(st);                           // tab A: loaded first, plays Ada
      const ada = A.add({ name: 'Ada', cls: 'warden', look: 0 }).char;
      A.touch(ada.id); save(A, ada.id, 4);
      const B = createCharStore(st);                           // tab B: an invite link opened in a new tab
      const jo = B.add({ name: 'Jordan', cls: 'mender', look: 0 }).char;
      B.touch(jo.id); save(B, jo.id, 9);
      // tab A's next autosave (every 5 s) used to write [Ada] alone: Jordan went missing
      save(A, ada.id, 5);
      const names = JSON.parse(st.getItem(CHAR_KEY)).chars.map((c) => c.name).sort().join();
      eq(names, 'Ada,Jordan', 'both heroes are stored');
      eq(levelIn(st, 'Jordan'), 9, 'Jordan keeps the level made in the other tab');
      eq(levelIn(st, 'Ada'), 5, 'Ada keeps tab A\'s save');
      // the first tab's in-memory list follows too
      assert(A.get(jo.id) && A.get(jo.id).state.level === 9, 'tab A now lists Jordan');
    },
  },
  {
    name: 'heroes part 1: the same hero in two tabs: the newest tab to enter owns it; the old tab stops saving it and says so once',
    fn() {
      const st = mem();
      const A = createCharStore(st);
      const id = A.add({ name: 'Jordan', cls: 'mender', look: 0 }).char.id;
      A.touch(id); save(A, id, 3);
      const told = [];
      const A2 = createCharStore(st, { onConflict: (hid, c) => told.push([hid, c.name]) });   // the old tab, still in the world
      A2.touch(id); save(A2, id, 3);
      const B = createCharStore(st);                           // a new tab enters Jordan and plays to level 8
      B.sync(); B.touch(id); save(B, id, 8);
      eq(save(A2, id, 4), null, 'the old tab\'s save of Jordan is refused');
      eq(save(A2, id, 4), null, 'and the next one');
      eq(levelIn(st, 'Jordan'), 8, 'the stored hero is the newest, level 8 (it used to go back to the old tab\'s level)');
      eq(told.length, 1, 'one notice'); eq(told[0][1], 'Jordan');
      assert(A2.conflicted(id), 'the old tab knows');
      // going back to Heroes in the old tab and picking the hero again makes it the owner, from the stored level 8
      A2.sync(); A2.touch(id);
      eq(A2.get(id).state.level, 8, 'it picks up the newest save');
      assert(save(A2, id, 9), 'and saves again'); eq(levelIn(st, 'Jordan'), 9);
      eq(save(B, id, 10), null, 'now the other tab is the old one');
      // a hero saved without entering (co-op guest saves, tests) is not refused: nothing claimed it in this tab
      const C = createCharStore(st);
      assert(save(C, id, 11), 'a tab that never entered the hero saves as before');
      eq(SAVE_VERSION, 2, 'SAVE_VERSION unchanged');
    },
  },
  {
    name: 'heroes part 1: a stale tab sitting on the Heroes screen enters the hero as stored now, not as it was at its load',
    fn() {
      const st = mem();
      const A = createCharStore(st);
      const id = A.add({ name: 'Rowan', cls: 'scribe', look: 0 }).char.id;
      A.touch(id); save(A, id, 2);
      const B = createCharStore(st);
      B.touch(id); save(B, id, 12);
      const c = (A.sync(), A.get(id));                         // ui.js enter: store.sync() then store.get(id)
      eq(c.state.level, 12, 'level 12, not the 2 tab A loaded');
      A.touch(id);
      eq(levelIn(st, 'Rowan'), 12, 'touching it wrote nothing older');
    },
  },
  {
    name: 'heroes part 1: a write the browser refuses is no longer silent; a torn or newer stored list is never taken by a sync',
    fn() {
      const st = mem();
      let fails = 0, full = false;
      const real = st.setItem;
      st.setItem = (k, v) => { if (full) throw new Error('QuotaExceededError'); real(k, v); };
      const A = createCharStore(st, { onWriteFail: () => fails++ });
      const id = A.add({ name: 'Wren', cls: 'wayfinder', look: 0 }).char.id;
      full = true;
      save(A, id, 3);
      eq(fails, 1, 'the game is told the save did not happen');
      full = false;
      st.setItem(CHAR_KEY, '{"v":2,"chars":[{"name":"Wr');          // torn by something else
      save(A, id, 4);
      eq(levelIn(st, 'Wren'), 4, 'a torn list is mended from memory, as before');
      st.setItem(CHAR_KEY, JSON.stringify({ v: 3, chars: [] }));     // a newer game's list
      eq(A.sync(), false, 'a newer version is not taken');
    },
  },
  {
    name: 'heroes part 1: the last good copy brings back a missing or unreadable list (the bad one kept); a newer version list is left alone; a deleted hero leaves it',
    fn() {
      const st = mem();
      const A = createCharStore(st);
      const ada = A.add({ name: 'Ada', cls: 'warden', look: 0 }).char.id;
      const bo = A.add({ name: 'Bo', cls: 'inkblade', look: 0 }).char.id;
      A.touch(ada); save(A, ada, 7); save(A, bo, 3);
      assert(A.keepLast(5000), 'kept');
      eq(loadLast(st).data.chars.length, 2, 'two heroes in the last good copy');
      // unreadable
      const torn = st.getItem(CHAR_KEY).slice(0, 40);
      st.setItem(CHAR_KEY, torn);
      const B = createCharStore(st);
      eq(B.list().length, 2, 'both heroes back');
      eq(B.restored && B.restored.why, 'unreadable'); eq(B.restored.n, 2);
      eq(st.getItem(CHAR_KEY + '.bad'), torn, 'the torn list is kept aside');
      eq(levelIn(st, 'Ada'), 7, 'stored again, whole');
      // missing
      st.removeItem(CHAR_KEY);
      const C = createCharStore(st);
      eq(C.list().length, 2, 'back from missing'); eq(C.restored.why, 'missing');
      // a newer game's list is a newer save, not a broken one
      const newer = JSON.stringify({ v: 3, chars: [] });
      st.setItem(CHAR_KEY, newer);
      const D = createCharStore(st);
      eq(D.list().length, 0, 'a newer list loads empty, as before'); eq(D.restored, null, 'not replaced');
      eq(st.getItem(CHAR_KEY), newer, 'left as it is');
      // a delete leaves the last good copy, so a restore never brings it back
      st.setItem(CHAR_KEY, JSON.stringify(loadLast(st).data));
      const E = createCharStore(st);
      assert(E.remove(bo), 'deleted');
      eq(loadLast(st).data.chars.map((c) => c.name).join(), 'Ada', 'the copy follows the delete');
      st.removeItem(CHAR_KEY);
      eq(createCharStore(st).list().map((c) => c.name).join(), 'Ada', 'Bo stays deleted');
      // no copy, no list: a new player
      const F = createCharStore(mem());
      eq(F.list().length, 0); eq(F.restored, null);
      assert(!keepLast(st, { v: 2, chars: [{ name: 'X' }] }), 'a list that is not whole is never kept');
    },
  },
  {
    name: 'heroes part 1: a hero never entered carries no stamp (Descent byte-identical saves untouched); entering stamps it; a restore stamps it so an old tab stops',
    fn() {
      const st = mem();
      const A = createCharStore(st);
      const id = A.add({ name: 'Rowan', cls: 'warden', look: 0 }).char.id;
      save(A, id, 5);
      const raw = st.getItem(CHAR_KEY);
      assert(!JSON.parse(raw).chars[0].ws, 'no stamp from add or update');
      save(A, id, 5);
      eq(st.getItem(CHAR_KEY), raw, 'the same save again is byte-identical');
      A.touch(id);
      assert(typeof A.get(id).ws === 'string', 'entering stamps the hero');
      const B = createCharStore(st);
      const r = B.importChar({ ...JSON.parse(raw).chars[0], state: stateOf('Rowan', 'warden', 20) }, { as: 'replace', id });
      assert(r.ok, r.reason);
      eq(save(A, id, 6), null, 'the tab that was playing Rowan does not save over the restored hero');
      eq(levelIn(st, 'Rowan'), 20);
    },
  },
  {
    name: 'heroes part 1: the game asks the browser to keep its storage once a page; no storage manager, no ask; it never throws',
    async fn() {
      _resetPersistAsk();
      let asked = 0;
      const nav = { storage: { persisted: async () => false, persist: async () => { asked++; return true; } } };
      eq(await askPersist(nav), true); eq(await askPersist(nav), true); eq(asked, 1, 'asked once');
      _resetPersistAsk();
      const kept = { storage: { persisted: async () => true, persist: async () => { asked++; return true; } } };
      eq(await askPersist(kept), true); eq(asked, 1, 'already kept: not asked again');
      _resetPersistAsk();
      eq(await askPersist({}), null, 'no storage manager');
      _resetPersistAsk();
      eq(await askPersist({ storage: { persist: () => { throw new Error('no'); } } }), false, 'a throw is a no');
      _resetPersistAsk();
      const ui = fs.readFileSync(path.join(ROOT, 'src/ui/ui.js'), 'utf8');
      assert(/enter\(id\) \{\s*store\.sync\(\);/.test(ui), 'ui.js enter reads the list as stored first');
      assert(ui.includes('askPersist(undefined, storage);') && ui.includes("ev.key === CHAR_KEY"), 'ui.js asks persist (once a device: heroes_fix.test.mjs) and follows other tabs');
      // co-op: the hero a guest sends the host is the stored one now (the host's saves of it come back over the stored hero)
      const coop = fs.readFileSync(path.join(ROOT, 'src/net/coop.js'), 'utf8');
      assert(/const freshHero = \(c0\) => \{[\s\S]{0,200}ui\.store\.sync\(\); return ui\.store\.get\(c0\.id\) \|\| c0;/.test(coop), 'coop.js freshHero reads the hero as stored');
      eq((coop.match(/heroBlob\(freshHero\(c\)\)/g) || []).length, 2, 'coop.js: both places a guest sends its hero send the stored copy');
    },
  },

  // ---------------------------------------------------------------- part 2: the Worker
  {
    name: 'heroes part 2 server: an account is made with a key only its code knows; reads and writes need that key; the server never holds the key itself',
    async fn() {
      await withServer(async (s) => {
        const { id, key } = await accountIds(makeCode());
        const other = (await accountIds(makeCode())).key;
        eq((await req(s, `/acct/${id}`, { key })).body.why, 'no_account', 'nothing yet');
        eq((await req(s, `/acct/${id}`, { method: 'POST', key, body: {} })).body.ok, true, 'made');
        eq((await req(s, `/acct/${id}`, { method: 'POST', key, body: {} })).body.existed, true, 'made again with the same key: fine');
        eq((await req(s, `/acct/${id}`, { method: 'POST', key: other, body: {} })).status, 403, 'another key cannot take it');
        eq((await req(s, `/acct/${id}`, { key: other })).body.why, 'not_yours');
        eq((await req(s, `/acct/${id}`)).status, 401, 'no key: no answer');
        const ok = await req(s, `/acct/${id}`, { key });
        eq(ok.body.heroes.length, 0); eq(ok.body.max, ACCT_HEROES);
        eq((await req(s, '/acct/short', { key })).body.why, 'bad_account');
        eq((await req(s, `/acct/${id}/hero/x`, { key })).body.why, 'bad_path');
        eq((await req(s, `/acct/${id}`, { key: other, soft: true })).status, 200, '?soft=1 answers 200');
        const pre = await fetch(`${s.url}/acct/${id}`, { method: 'OPTIONS', headers: { Origin: 'http://127.0.0.1:9312' } });
        assert(/X-Hero-Auth/.test(pre.headers.get('Access-Control-Allow-Headers') || ''), 'CORS lets the key header through');
      });
    },
  },
  {
    name: 'heroes part 2 server: last write wins only on purpose: a write from an old rev is a conflict; force is the player\'s choice; delete; limits; rate',
    async fn() {
      await withServer(async (s) => {
        const { id, key } = await accountIds(makeCode());
        await req(s, `/acct/${id}`, { method: 'POST', key, body: {} });
        const put = (hid, body) => req(s, `/acct/${id}/hero/${hid}`, { method: 'PUT', key, body });
        const r1 = await put('hero0001', { base: 0, blob: 'one', name: 'Ada', cls: 'warden', level: 3 });
        eq(r1.body.rev, 1, 'rev 1');
        eq((await put('hero0001', { base: 1, blob: 'two', name: 'Ada', cls: 'warden', level: 4 })).body.rev, 2, 'rev 2 from rev 1');
        const clash = await put('hero0001', { base: 1, blob: 'old device', name: 'Ada', cls: 'warden', level: 9 });
        eq(clash.status, 409); eq(clash.body.why, 'conflict'); eq(clash.body.rev, 2); eq(clash.body.level, 4, 'says what is there');
        eq((await req(s, `/acct/${id}/hero/hero0001`, { key })).body.blob, 'two', 'nothing written by the conflict');
        eq((await put('hero0001', { base: 1, blob: 'kept', name: 'Ada', cls: 'warden', level: 9, force: true })).body.rev, 3, 'force writes');
        const idx = (await req(s, `/acct/${id}`, { key })).body;
        eq(idx.heroes.length, 1); eq(idx.heroes[0].level, 9); eq(idx.heroes[0].name, 'Ada'); eq(idx.bytes, 4);
        eq((await put('hero0001', { base: 3, blob: 'x'.repeat(ACCT_BLOB + 1), name: 'Ada', cls: 'warden', level: 9 })).status, 413, 'too big');
        // delete, then an old device writing it again is told it is gone
        eq((await req(s, `/acct/${id}/hero/hero0001`, { method: 'DELETE', key, body: { base: 1 } })).body.why, 'conflict', 'delete from an old rev is a conflict');
        eq((await req(s, `/acct/${id}/hero/hero0001`, { method: 'DELETE', key, body: { base: 3 } })).body.ok, true, 'deleted');
        const gone = await put('hero0001', { base: 3, blob: 'again', name: 'Ada', cls: 'warden', level: 9 });
        eq(gone.body.why, 'conflict'); eq(gone.body.gone, true, 'taken out on another device');
        // twelve heroes, not thirteen
        for (let i = 0; i < ACCT_HEROES; i++) eq((await put(`slot${String(i).padStart(4, '0')}`, { base: 0, blob: 'h', name: 'H', cls: 'scribe', level: 1 })).body.ok, true);
        eq((await put('slot9999', { base: 0, blob: 'h', name: 'H', cls: 'scribe', level: 1 })).body.why, 'full');
      });
      // the rate: a small allowance makes the point (the real one is ACCT_WRITES a minute)
      let t = 1_000_000;
      await withServer(async (s) => {
        const { id, key } = await accountIds(makeCode());
        await req(s, `/acct/${id}`, { method: 'POST', key, body: {} });
        let last = null;
        for (let i = 0; i < 3; i++) last = await req(s, `/acct/${id}/hero/heroabcd`, { method: 'PUT', key, body: { base: i, blob: 'b', name: 'A', cls: 'warden', level: 1 } });
        eq(last.status, 429, 'past the allowance (the make counts as one write) a write is refused'); eq(last.body.why, 'slow_down');
        t += 61000;
        eq((await req(s, `/acct/${id}/hero/heroabcd`, { method: 'PUT', key, body: { base: 1, blob: 'b', name: 'A', cls: 'warden', level: 1 } })).body.rev, 2, 'a minute later it goes');
      }, { ACCT_WRITES: 2, clock: () => t });
      assert(ACCT_WRITES >= 2, 'the real allowance');
      const toml = fs.readFileSync(path.join(ROOT, 'server/wrangler.toml'), 'utf8');
      assert(/name = "ACCOUNTS"\s*\nclass_name = "HeroAccount"/.test(toml) && /tag = "v2"\s*\nnew_sqlite_classes = \["HeroAccount"\]/.test(toml), 'wrangler.toml: the binding and the v2 migration');
    },
  },

  // ---------------------------------------------------------------- part 2: the client
  {
    name: 'heroes part 2 client: a hero code is 16 characters with a check that catches every single typo and swap; the code never leaves the device',
    async fn() {
      const seen = new Set();
      for (let i = 0; i < 50; i++) {
        const c = makeCode();
        eq(c.length, CODE_LEN); assert([...c].every((x) => CODE_ABC.includes(x)), c);
        assert(readCode(c).ok, 'its own check'); seen.add(c);
        eq(readCode(showCode(c).toLowerCase()).code, c, 'dashes and case do not matter');
        eq(readCode(` ${showCode(c).replace(/-/g, ' ')} `).code, c, 'spaces');
      }
      eq(seen.size, 50, 'random');
      const c = makeCode();
      for (let i = 0; i < CODE_LEN; i++) for (const x of CODE_ABC) {
        if (x === c[i]) continue;
        assert(!readCode(c.slice(0, i) + x + c.slice(i + 1)).ok, `typo at ${i}`);
      }
      for (let i = 0; i < CODE_LEN - 1; i++) if (c[i] !== c[i + 1]) assert(!readCode(c.slice(0, i) + c[i + 1] + c[i] + c.slice(i + 2)).ok, `swap at ${i}`);
      eq(readCode('').why, 'empty'); eq(readCode('ABCD').why, 'length'); eq(readCode('0000-0000-0000-0000').why, 'letters');
      const ids = await accountIds(c);
      assert(/^[A-Za-z0-9_-]{43}$/.test(ids.id) && /^[A-Za-z0-9_-]{43}$/.test(ids.key) && ids.id !== ids.key, 'two different hashes');
      eq((await accountIds(c)).id, ids.id, 'the same code, the same account');
      assert(!ids.id.includes(c) && !ids.key.includes(c), 'not the code');
      eq(ACCOUNTS_DEFAULT, 'https://lexicon-realms-backend.lexiconrealms.workers.dev', 'the deployed Worker (src/net/cloud.js CLOUD_DEFAULT)');
      const cloud = fs.readFileSync(path.join(ROOT, 'src/net/cloud.js'), 'utf8');
      assert(cloud.includes(`CLOUD_DEFAULT = '${ACCOUNTS_DEFAULT}'`), 'the same address as the cloud saves');
      eq(accountsOn(new URLSearchParams('accounts=1')), true); eq(accountsOn(new URLSearchParams('')), false);
      eq(accountsBase(new URLSearchParams('cloudurl=http://127.0.0.1:9431')), 'http://127.0.0.1:9431');
      eq(accountsBase(new URLSearchParams('cloudurl=https://evil.example')), ACCOUNTS_DEFAULT, 'only this machine');
    },
  },
  {
    name: 'heroes part 2 client: planSync: one side changed follows it; both changed is a conflict; new here goes up; only there comes down; deleted here stays deleted',
    fn() {
      const h = (id, name, level) => ({ id, name, cls: 'warden', level, xp: 0, state: stateOf(name, 'warden', level) });
      const a = h(1, 'Ada', 5), b = h(2, 'Bo', 6), c = h(3, 'Cy', 7), d = h(4, 'Di', 1);
      const rec = { links: { 1: { hid: 'hA', rev: 2, fp: fpOf(a) }, 2: { hid: 'hB', rev: 4, fp: fpOf(h(2, 'Bo', 5)) }, 3: { hid: 'hC', rev: 1, fp: fpOf(h(3, 'Cy', 2)) }, 9: { hid: 'hZ', rev: 1, fp: 'x' } }, dropped: [] };
      const remote = [{ hid: 'hA', rev: 3 }, { hid: 'hB', rev: 4 }, { hid: 'hC', rev: 2 }, { hid: 'hE', rev: 1, name: 'Ed' }, { hid: 'hZ', rev: 1 }];
      const { rows, deletedHere } = planSync([a, b, c, d], remote, rec);
      const k = (x) => rows.find((r) => (r.c ? r.c.name : r.r.name || r.r.hid) === x).kind;
      eq(k('Ada'), 'down', 'changed there only'); eq(k('Bo'), 'up', 'changed here only'); eq(k('Cy'), 'conflict', 'both');
      eq(k('Di'), 'new_here'); eq(k('Ed'), 'only_there');
      eq(deletedHere.join(), 'hZ', 'hero 9 is gone from this device'); assert(rows.find((r) => r.r && r.r.hid === 'hZ').dropped, 'so it is not brought back');
      eq(fpOf({ ...a, ws: 'x', lastPlayedSeq: 99, state: { ...a.state, savedAt: 5, hp: 1 } }), fpOf(a), 'the clock and the stamp do not count as a change');
      const blob = readBlob(heroBlob({ ...a, ws: 't.1' }));
      eq(blob.char.name, 'Ada'); assert(blob.char.id === undefined && blob.char.ws === undefined, 'no device id or stamp under the code');
    },
  },
  {
    name: 'heroes part 2 client: two devices under one code: make, keep, the other device uses it and gets the hero; play there comes back here; both played is a choice; nothing is lost',
    async fn() {
      await withServer(async (s) => {
        let t = 2_000_000;
        const now = () => t;
        const s1 = mem(), s2 = mem();
        const P1 = createCharStore(s1), P2 = createCharStore(s2);
        const A1 = createAccounts({ storage: s1, base: s.url, now }), A2 = createAccounts({ storage: s2, base: s.url, now });
        const jo = P1.add({ name: 'Jordan', cls: 'mender', look: 0 }).char.id;
        P1.touch(jo); save(P1, jo, 6);
        const made = await A1.make();
        assert(made.ok, made.why);
        eq(A1.account(), null, 'not kept until the player wrote it down');
        A1.keep(made.rec);
        assert(!s1.getItem(ACCOUNT_KEY).includes(made.code), 'the device does not keep the code');
        let r = await syncHeroes({ store: P1, storage: s1, accounts: A1 });
        eq(r.up, 1, 'Jordan goes under the code');
        // the phone
        const wrong = await A2.use(made.code.slice(0, -1) + (made.code.slice(-1) === 'A' ? 'B' : 'A'));
        eq(wrong.ok, false); eq(wrong.why, 'check', 'a typo is caught on the device');
        const used = await A2.use(showCode(made.code));
        assert(used.ok, used.why); eq(used.heroes.length, 1);
        r = await syncHeroes({ store: P2, storage: s2, accounts: A2 });
        eq(r.added, 1, 'Jordan comes to the phone');
        const jo2 = P2.list()[0];
        eq(jo2.name, 'Jordan'); eq(jo2.state.level, 6);
        // played on the phone to 9; the PC syncs: Jordan comes back at 9, the PC's copy kept in Automatic backups
        P2.touch(jo2.id); save(P2, jo2.id, 9);
        t += 61000;
        const pushed = await A2.saved(jo2.id, P2.get(jo2.id));
        assert(pushed && pushed.ok, 'the save path sends it');
        eq(A2.saved(jo2.id, P2.get(jo2.id)), null, 'nothing new: nothing sent');
        r = await syncHeroes({ store: P1, storage: s1, accounts: A1 });
        eq(r.down, 1); eq(levelIn(s1, 'Jordan'), 9, 'the PC has the phone\'s Jordan');
        assert(loadSnaps(s1).some((x) => x.name === 'Jordan' && x.level === 6 && x.why === 'replace'), 'the PC\'s level 6 copy is in Automatic backups');
        // both play: the PC to 10, the phone to 12
        P1.touch(jo); save(P1, jo, 10); save(P2, jo2.id, 12);   // (a sync's replace re-stamps the hero: the PC enters it again)
        t += 61000;
        let told = 0;
        A1.onConflict = () => told++;
        assert((await A2.saved(jo2.id, P2.get(jo2.id))).ok, 'the phone sends first');
        const late = await A1.saved(jo, P1.get(jo), { force: true });
        eq(late.ok, false); eq(late.why, 'conflict'); eq(told, 1, 'the PC is told');
        t += 61000;
        eq(A1.saved(jo, P1.get(jo), { force: true }), null, 'a hero waiting on the choice is not sent');
        r = await syncHeroes({ store: P1, storage: s1, accounts: A1 });
        eq(r.conflicts.length, 1, 'the conflict card'); eq(levelIn(s1, 'Jordan'), 10, 'nothing changed before the choice');
        const pick = await settleConflict({ store: P1, storage: s1, accounts: A1, c: P1.get(jo), hid: r.conflicts[0].r.hid, keep: 'there' });
        assert(pick.ok, pick.why);
        eq(levelIn(s1, 'Jordan'), 12, 'took the phone\'s');
        assert(loadSnaps(s1).some((x) => x.level === 10 && x.why === 'replace'), 'the PC\'s level 10 kept');
        r = await syncHeroes({ store: P1, storage: s1, accounts: A1 });
        eq(r.conflicts.length + r.up + r.down, 0, 'settled');
        // keep this device's: the code's copy is kept on this device first
        P1.touch(jo); save(P1, jo, 13); save(P2, jo2.id, 14);
        assert((await A2.push(jo2.id, P2.get(jo2.id))).ok);
        r = await syncHeroes({ store: P1, storage: s1, accounts: A1 });
        eq(r.conflicts.length, 1);
        assert((await settleConflict({ store: P1, storage: s1, accounts: A1, c: P1.get(jo), hid: r.conflicts[0].r.hid, keep: 'here' })).ok);
        assert(loadSnaps(s1).some((x) => x.level === 14), 'the code\'s level 14 kept in Automatic backups here');
        r = await syncHeroes({ store: P2, storage: s2, accounts: A2 });
        eq(r.down, 1); eq(levelIn(s2, 'Jordan'), 13, 'the phone follows the choice');
        // a hero deleted on the PC is not brought back by its next sync; it stays under the code
        assert(P1.remove(jo));
        r = await syncHeroes({ store: P1, storage: s1, accounts: A1 });
        eq(r.added, 0, 'not brought back'); eq(r.there.length, 1, 'listed: only under your code');
        eq(P2.list().length, 1, 'still on the phone');
        // a hero in play is never replaced by a sync (the phone is in the world with Jordan; the code has a newer one)
        const P4 = createCharStore(s1);
        const again = P4.importChar({ ...P2.get(jo2.id) }, { as: 'new' });
        assert(again.ok, again.reason);
        A1.linked(again.char.id, A2.account().links[jo2.id].hid, A2.account().links[jo2.id].rev, again.char);
        P4.touch(again.char.id); save(P4, again.char.id, 16);
        assert((await A1.push(again.char.id, P4.get(again.char.id))).ok, 'the PC sends level 16');
        r = await syncHeroes({ store: P2, storage: s2, accounts: A2, playingId: () => jo2.id });
        eq(r.down, 0, 'not while playing'); eq(levelIn(s2, 'Jordan'), 13);
        r = await syncHeroes({ store: P2, storage: s2, accounts: A2 });
        eq(r.down, 1, 'back on the Heroes screen it comes'); eq(levelIn(s2, 'Jordan'), 16);
      });
    },
  },
  {
    name: 'heroes part 2: the heroes file (no server): every hero in one file, back on another device; same names are left alone; the Shared tab only to an empty one',
    async fn() {
      const s1 = mem(), s2 = mem();
      const P1 = createCharStore(s1);
      for (const [n, cls, lv] of [['Ada', 'warden', 5], ['Bo', 'scribe', 7]]) { const id = P1.add({ name: n, cls, look: 0 }).char.id; save(P1, id, lv); }
      const text = await heroesFileText(P1.list(), { shared: { rows: 1, items: [{ item: 'minor_potion', qty: 2 }], glyphs: [] } });
      assert(text.startsWith(FILE_HEAD), 'a header line a person can read');
      eq(text.trim().split('\n').length, 3, 'one line a hero');
      const f = await readHeroesFile(text);
      eq(f.heroes.length, 2); eq(f.bad, 0);
      eq((await readHeroesFile('hello')).ok, false);
      const P2 = createCharStore(s2);
      P2.add({ name: 'Bo', cls: 'mender', look: 0 });
      const ui = createAccountsUI({ store: P2, storage: s2, accounts: createAccounts({ storage: s2, base: 'http://127.0.0.1:1' }), doc: null });
      const r = await ui.importText(text);
      eq(r.added.join(), 'Ada'); eq(r.same.join(), 'Bo', 'the Bo already here is not changed');
      eq(levelIn(s2, 'Ada'), 5);
      eq(JSON.parse(s2.getItem('lexicon_realms.shared')).items.length, 1, 'the Shared tab came to an empty one');
      const back = await ui.exportText();
      eq((await readHeroesFile(back)).heroes.length, 2, 'and out again');
    },
  },
  {
    name: 'heroes part 2: the flag: nothing of it loads without ?accounts=1; the button appears only when it is loaded; no em dash in the new files',
    fn() {
      const main = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
      assert(!/^import[^\n]*accounts/m.test(main), 'no static import');
      const at = main.indexOf("import('./net/accounts.js')");
      assert(at > 0 && main.lastIndexOf("if (q.get('accounts') === '1')", at) > main.lastIndexOf('\n  }\n', at), 'the dynamic import sits under the flag');
      const title = fs.readFileSync(path.join(ROOT, 'src/ui/title.js'), 'utf8');
      assert(title.includes("if (act.heroCode) items.push(['Hero code'"), 'the Hero code button only when act.heroCode is set (main.js, flag on)');
      for (const f of ['src/net/accounts.js', 'src/ui/accounts_ui.js', 'server/src/accounts.js', 'src/ui/save.js', 'qa/tests/heroes.test.mjs']) assert(!fs.readFileSync(path.join(ROOT, f), 'utf8').includes('\u2014'), `${f} has an em dash`);
      for (const f of ['src/net/accounts.js', 'src/ui/accounts_ui.js']) assert(!fs.readFileSync(path.join(ROOT, f), 'utf8').includes('cloud.js'), `${f} names cloud.js`);
      assert(!fs.readFileSync(path.join(ROOT, 'src/ui/save.js'), 'utf8').includes(SNAP_KEY + '.last'), 'the last good copy has its own key');
      eq(LAST_KEY, 'lexicon_realms.chars.last');
    },
  },
];
