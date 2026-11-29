// cloud_live lane: cloud saves on the save path (at most once a minute, at once on logout or a zone change), the hero's
// signing key carried in its backup code (payload f 2; f 1 codes still restore), restore on a new device, the lobby
// pre-check, and the default-on flag. Runs the Worker in the plain Node stand-in (server/local.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { startLocal } from '../../server/local.mjs';
import { createCloud, createSaveSync, createKeyring, checkRec, cloudOn, cloudBase, CLOUD_DEFAULT, CLOUD_ON_BY_DEFAULT, CLOUD_SITE, SAVE_GAP_MS } from '../../src/net/cloud.js';
import { encodeHero, decodeHero, keyWorth, PAYLOAD_FORMAT, CODE_PREFIX, toB64url, crc32 } from '../../src/ui/backup.js';
import { createCharStore, DEFAULT_OPTIONS, SAVE_VERSION } from '../../src/ui/save.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m }; };
async function withServer(fn) {
  const s = await startLocal({ port: 0, env: {} });
  try { return await fn(s); } finally { await s.close(); }
}
/** a fetch that counts its calls (and can be switched off, as a backend that is down) */
function counting() {
  const f = async (...a) => { f.calls++; if (f.down) throw new TypeError('Failed to fetch'); return fetch(...a); };
  f.calls = 0; f.down = false;
  return f;
}
const hero = (name, level, zone = 'willowmere') => ({ id: 1, name, cls: 'warden', look: 0, level, xp: 0, zone, zoneName: 'Willowmere', x: 3, y: 4, createdSeq: 1, lastPlayedSeq: 1,
  state: { v: 2, name, cls: 'warden', look: 0, level, xp: 0, gold: 10 * level, zone, tx: 3, ty: 4, bag: [], equip: {}, quests: {}, questsDone: [] } });
const settle = () => new Promise((ok) => setTimeout(ok, 30));

export const tests = [
  {
    name: 'cloud_live: the save path pushes at most once a minute, the newest save goes next; force and flush send at once',
    async fn() {
      await withServer(async (s) => {
        let t = 1_000_000;
        const f = counting();
        const storage = mem();
        const cloud = createCloud({ base: s.url, storage, fetchFn: f });
        const sync = createSaveSync({ cloud, storage, now: () => t });
        const r1 = await sync.saved(7, hero('Wren', 3), { sv: SAVE_VERSION });
        assert(r1 && r1.ok, `first save pushes at once (${r1 && r1.why})`);
        eq(f.calls, 1, 'one request');
        // saves every 5 s for 55 s: nothing sent
        for (let i = 1; i <= 11; i++) { t += 5000; eq(sync.saved(7, hero('Wren', 3 + i), { sv: SAVE_VERSION }), null, `save ${i} waits`); }
        await settle();
        eq(f.calls, 1, 'still one request inside the minute');
        t += 5000;   // 60 s after the first push: the next save sends the newest hero
        const r2 = await sync.saved(7, hero('Wren', 15), { sv: SAVE_VERSION });
        assert(r2 && r2.ok && r2.rev === 2, `second push ${JSON.stringify(r2)}`);
        eq(f.calls, 2, 'two requests in 60 s of play');
        let p = await sync.pull({ heroKey: r2.heroKey });
        eq(p.char.state.level, 15, 'the cloud has the newest save');
        eq(p.sv, SAVE_VERSION, 'save version carried');
        // a zone change (force) goes at once
        t += 1000;
        const r3 = await sync.saved(7, hero('Wren', 15, 'millrace'), { sv: SAVE_VERSION, force: true });
        assert(r3 && r3.ok, 'force pushes inside the minute');
        // logout: flush sends what is waiting, and nothing when nothing is
        t += 1000;
        eq(sync.saved(7, hero('Wren', 16, 'millrace'), { sv: SAVE_VERSION }), null, 'waits');
        const r4 = await sync.flush(7);
        assert(r4 && r4.ok, 'flush sent the waiting save');
        eq(sync.flush(7), null, 'nothing waiting, nothing sent');
        p = await sync.pull({ heroKey: r2.heroKey });
        eq(p.char.state.level, 16, 'logout save is in the cloud');
        const st = sync.status(7);
        assert(st && st.ok && st.at === t && st.heroKey === r2.heroKey, `status ${JSON.stringify(st)}`);
        // the status is kept in storage: a new session reads it
        eq(createSaveSync({ cloud, storage }).status(7).rev, st.rev, 'status survives a reload');
        eq(f.calls, 6, 'request count: 4 pushes and 2 pulls');
      });
    },
  },
  {
    name: 'cloud_live: Cloud saves off pushes nothing; a backend that is down never touches the local hero',
    async fn() {
      await withServer(async (s) => {
        const f = counting(), storage = mem();
        let on = false;
        const sync = createSaveSync({ cloud: createCloud({ base: s.url, storage, fetchFn: f }), storage, enabled: () => on });
        eq(sync.saved(1, hero('Ash', 2)), null, 'off: nothing');
        eq(sync.flush(1), null, 'off: flush nothing');
        await settle();
        eq(f.calls, 0, 'no request with Cloud saves off');
        on = true;
        // the backend goes down: the push fails quietly and is noted; the store's hero is the local one throughout
        const chars = createCharStore(storage);
        const c = chars.add({ name: 'Ash', cls: 'warden', look: 0 }).char;
        chars.update(c.id, { level: 9, state: hero('Ash', 9).state });
        const before = JSON.stringify(chars.get(c.id));
        f.down = true;
        const r = await sync.saved(c.id, chars.get(c.id), { force: true });
        eq(r.ok, false, 'push failed'); eq(r.why, 'unreachable', 'why');
        const st = sync.status(c.id);
        eq(st.ok, false, 'status says the last try failed');
        eq(JSON.stringify(createCharStore(storage).get(c.id)), before, 'the local hero is unchanged');
        // a slow or missing cloud module (the Promise rejects): still quiet
        const dead = createSaveSync({ cloud: Promise.reject(new Error('no module')), storage: mem() });
        const r2 = await dead.saved(1, hero('Ash', 1));
        eq(r2.ok, false, 'no cloud'); eq(r2.why, 'no_cloud', 'why');
        eq((await dead.pull({ heroKey: 'x' })).why, 'no_cloud', 'pull with no cloud');
      });
    },
  },
  {
    name: 'cloud_live: the backup code carries the hero key (f 2); a new device restores it and keeps cloud-saving',
    async fn() {
      await withServer(async (s) => {
        // device A: plays, saves to the cloud, backs up with its key
        const stA = mem();
        const cloudA = createCloud({ base: s.url, storage: stA });
        const syncA = createSaveSync({ cloud: cloudA, storage: stA });
        const h = hero('Mira', 20);
        const pa = await syncA.saved(4, h, { sv: SAVE_VERSION, force: true });
        assert(pa.ok, 'A pushed');
        const rec = await cloudA.keys.exportRec(4);
        eq(rec.heroKey, pa.heroKey, 'exported key is the hero key');
        const code = await encodeHero(h, { key: rec });
        assert(code.startsWith(CODE_PREFIX), 'still an LR1 code');
        const d = await decodeHero(code);
        assert(d.ok, d.reason);
        eq(d.key.heroKey, rec.heroKey, 'the key comes back');
        // A plays on after the backup: the cloud is newer than the code
        await syncA.saved(4, hero('Mira', 22), { sv: SAVE_VERSION, force: true });
        // device B: restores the code under another id, finds the newer cloud save, keeps saving with the same key
        const stB = mem();
        const cloudB = createCloud({ base: s.url, storage: stB });
        const syncB = createSaveSync({ cloud: cloudB, storage: stB });
        const newer = await syncB.pull(d.key);
        assert(newer.ok && newer.char.state.level === 22, `B sees the newer cloud save ${JSON.stringify(newer).slice(0, 80)}`);
        const store = createCharStore(stB);
        const imp = store.importChar(d.char, { as: 'new' });
        assert(imp.ok, imp.reason);
        assert(await cloudB.keys.importRec(imp.char.id, d.key), 'key taken');
        eq(await cloudB.heroKeyOf(imp.char.id), rec.heroKey, 'B signs as the same hero');
        const pb = await syncB.saved(imp.char.id, hero('Mira', 23), { sv: SAVE_VERSION, force: true });
        assert(pb.ok, `B keeps cloud-saving (${pb.why})`);   // B's rev was behind A's: the client steps past it once
        eq((await syncA.pull(rec)).char.state.level, 23, 'A reads what B saved');
        // a key that does not check out is refused, and nothing changes
        const other = await createKeyring(mem()).exportRec('z');
        const bad = { ...rec, pub: other.pub };
        eq(await checkRec(bad), false, 'a pub that does not hash to the hero key');
        eq(await checkRec({ ...rec, priv: other.priv }), false, 'a private key from another hero');
        eq(await cloudB.keys.importRec(imp.char.id, bad), false, 'import refused');
        eq(await cloudB.heroKeyOf(imp.char.id), rec.heroKey, 'the good key stays');
      });
    },
  },
  {
    name: 'cloud_live: old f 1 codes still restore (no key); an f 2 code still reads as a plain LR1 code to an older game',
    async fn() {
      const h = hero('Oak', 5);
      const old = await encodeHero(h);
      const d = await decodeHero(old);
      assert(d.ok, d.reason); eq(d.key, null, 'an f 1 code has no key');
      // an f 1 code made by hand the way the saves lane made them (before this lane), plain JSON flag
      const payload = { k: 'lrhero', f: 1, sv: SAVE_VERSION, at: 5, char: h };
      const json = new TextEncoder().encode(JSON.stringify(payload));
      const hand = `LR1-j${toB64url(json)}.${crc32(json)}`;
      const d1 = await decodeHero(hand);
      assert(d1.ok && d1.key === null && d1.char.name === 'Oak', 'hand-made f 1 code');
      // an f 2 code: same prefix and same shape, so the saves lane's decoder (which ignores f and unknown fields) reads it
      const rec = await createKeyring(mem()).exportRec('k');
      const code = await encodeHero(h, { key: rec, zip: false });
      const m = /LR1-j([A-Za-z0-9_-]*)\.([0-9a-f]{8})/.exec(code);
      assert(m, 'LR1 prefix and plain flag');
      const p = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8'));
      eq(p.f, PAYLOAD_FORMAT, 'payload f 2'); eq(p.k, 'lrhero', 'kind'); eq(p.char.name, 'Oak', 'hero where it was');
      assert(p.ck && p.ck.priv && p.ck.priv.d, 'key in the payload');
      // the saves lane's own decoder, from git HEAD, if git is here (the lane's live code)
      const headSrc = (() => { try { return require_git_show('src/ui/backup.js'); } catch { return null; } })();
      if (headSrc) {
        const tmp = path.join(ROOT, 'src', 'ui', `_cloud_live_head_backup_${process.pid}.mjs`);
        fs.writeFileSync(tmp, headSrc);
        try {
          const oldMod = await import(`file:///${tmp.replace(/\\/g, '/')}`);
          const r = await oldMod.decodeHero(code);
          assert(r.ok && r.char.name === 'Oak', `the pre-lane decoder reads an f 2 code (${r.reason})`);
        } finally { fs.rmSync(tmp, { force: true }); }
      }
      // keyWorth drops anything that is not a key
      eq(keyWorth({ pub: 'x', heroKey: 'short', priv: { d: 'x' } }), null, 'bad hero key');
      eq(keyWorth(null), null, 'none');
      // a code with a damaged key still restores the hero (the key is just not used)
      const broken = { ...payload, f: 2, ck: { pub: 'nope' } };
      const bj = new TextEncoder().encode(JSON.stringify(broken));
      const db = await decodeHero(`LR1-j${toB64url(bj)}.${crc32(bj)}`);
      assert(db.ok && db.key === null, 'hero restores without a bad key');
    },
  },
  {
    name: 'cloud_live: lobby pre-check says no_room fast for an unknown code and finds a hosted one',
    async fn() {
      await withServer(async (s) => {
        const host = createCloud({ base: s.url, storage: mem() }), guest = createCloud({ base: s.url, storage: mem() });
        const t0 = Date.now();
        eq((await guest.lobbyLookup('QWERT')).why, 'no_room', 'unknown code');
        assert(Date.now() - t0 < 1000, 'answered fast');
        const stop = host.lobbyHost('ABCDE', () => ({ name: 'Scott', version: 'v1', players: 2 }), 60000);
        await settle(); await settle();
        const r = await guest.lobbyLookup('abcde');
        assert(r.ok && r.name === 'Scott' && r.players === 2, `listed ${JSON.stringify(r)}`);
        stop();
        await settle(); await settle();
        eq((await guest.lobbyLookup('ABCDE')).why, 'no_room', 'gone once the host stops');
      });
    },
  },
  {
    name: 'cloud_live: soft answers (?soft=1): an expected no is 200 { ok: false } so the browser logs nothing; an older Worker still works',
    async fn() {
      await withServer(async (s) => {
        const seen = [];
        const spy = async (url, o) => { const r = await fetch(url, o); seen.push([String(url), r.status]); return r; };
        const c = createCloud({ base: s.url, storage: mem(), fetchFn: spy });
        eq((await c.lobbyLookup('QWERT')).why, 'no_room', 'unknown code, soft');
        eq((await c.pullHero('A'.repeat(43))).why, 'no_save', 'no save, soft');
        assert(seen.every(([u, st]) => u.includes('soft=1') && st === 200), `soft 200s ${JSON.stringify(seen)}`);
        // a stale write: the client steps past it (soft 200 { ok: false, why: stale_rev, rev })
        const ring = mem();
        const a = createCloud({ base: s.url, storage: ring, fetchFn: spy });
        await a.pushHero('h', { n: 1 }); await a.pushHero('h', { n: 2 });
        const rec = await a.keys.exportRec('h');
        const b = createCloud({ base: s.url, storage: mem(), fetchFn: spy });
        await b.keys.importRec('h2', { ...rec, rev: 0 });
        const r = await b.pushHero('h2', { n: 3 });
        assert(r.ok && r.rev === 3, `stepped past a stale rev ${JSON.stringify(r)}`);
        assert(seen.every(([, st]) => st === 200), 'no 4xx seen by the browser');
        // an older Worker that ignores ?soft=1 (the 4xx comes as before): same answers
        const old = async (url, o) => fetch(String(url).replace(/[?&]soft=1/, ''), o);
        const c2 = createCloud({ base: s.url, storage: mem(), fetchFn: old });
        eq((await c2.lobbyLookup('QWERT')).why, 'no_room', 'unknown code, old Worker');
        eq((await c2.pullHero('A'.repeat(43))).why, 'no_save', 'no save, old Worker');
      });
    },
  },
  {
    name: 'cloud_live: the flag, the live address, the Settings default, and ALLOWED_ORIGINS in wrangler.toml',
    fn() {
      eq(CLOUD_DEFAULT, 'https://lexicon-realms-backend.lexiconrealms.workers.dev', 'live Worker address');
      eq(cloudBase(new URLSearchParams('cloudurl=http://127.0.0.1:8787')), 'http://127.0.0.1:8787', 'local override kept');
      eq(cloudBase(new URLSearchParams('cloudurl=https://evil.example')), CLOUD_DEFAULT, 'remote override ignored');
      eq(cloudOn(new URLSearchParams('cloud=0')), false, '?cloud=0 off');
      eq(cloudOn(new URLSearchParams('cloud=1')), true, '?cloud=1 on');
      eq(CLOUD_ON_BY_DEFAULT, true, 'on by default after the soak');
      eq(cloudOn(new URLSearchParams(''), CLOUD_SITE), true, 'on by default on the live site');
      eq(cloudOn(new URLSearchParams('cloud=0'), CLOUD_SITE), false, '?cloud=0 turns it off on the live site');
      eq(cloudOn(new URLSearchParams(''), 'http://127.0.0.1:8853'), false, 'a dev server stays off');
      eq(cloudOn(new URLSearchParams('cloud=1'), 'http://127.0.0.1:8853'), true, '?cloud=1 on a dev server');
      eq(DEFAULT_OPTIONS.cloud, true, 'Settings, Cloud saves defaults on');
      eq(SAVE_GAP_MS, 60000, 'once a minute');
      // coop.js imports cloud.js under the same rule cloudOn has (no static import, so the flag can keep it out)
      const src = fs.readFileSync(path.join(ROOT, 'src/net/coop.js'), 'utf8');
      const line = src.split('\n').find((l) => l.includes("import('./cloud.js')"));
      assert(line && line.includes('cloudWanted(q)'), 'dynamic import behind cloudWanted');
      const rule = src.split(String.fromCharCode(10)).find((l) => l.startsWith('const cloudWanted'));
      assert(rule && rule.includes("q.get('cloud') === '1'") && rule.includes("q.get('cloud') !== '0'") && rule.includes('CLOUD_SITE'), 'coop.js rule matches cloudOn');
      assert(src.includes(`const CLOUD_SITE = '${CLOUD_SITE}';`), 'coop.js names the same live site');
      // in Node (no page) coop's rule is off without ?cloud=1, so unit tests never reach the live Worker
      const cw = new Function('q', 'location', rule.replace('const cloudWanted = (q) =>', 'const CLOUD_SITE = ' + JSON.stringify(CLOUD_SITE) + '; return'));
      eq(cw(new URLSearchParams(''), undefined), false, 'coop rule: Node, off');
      eq(cw(new URLSearchParams(''), { origin: CLOUD_SITE }), true, 'coop rule: live site, on');
      eq(cw(new URLSearchParams('cloud=0'), { origin: CLOUD_SITE }), false, 'coop rule: live site ?cloud=0, off');
      const toml = fs.readFileSync(path.join(ROOT, 'server/wrangler.toml'), 'utf8');
      const m = /^ALLOWED_ORIGINS\s*=\s*"([^"]*)"/m.exec(toml);
      eq(m && m[1], 'https://scball1104-star.github.io,http://127.0.0.1:8834,http://localhost:8834', 'the deployed value');
      for (const f of ['src/net/cloud.js', 'src/net/coop.js', 'src/ui/backup.js', 'src/ui/backup_ui.js', 'server/README.md', 'docs/NET.md']) assert(!fs.readFileSync(path.join(ROOT, f), 'utf8').includes('\u2014'), `${f} has an em dash`);
    },
  },
];

// git show HEAD:<file>, or throw (no git, or not a work tree)
import { execFileSync } from 'node:child_process';
function require_git_show(file) {
  return execFileSync('git', ['show', `HEAD:${file}`], { cwd: ROOT, encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'] });
}
