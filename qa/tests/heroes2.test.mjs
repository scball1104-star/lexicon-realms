// heroes2 lane (Scott's two changes before hero codes are deployed, 2026-12-25; behind ?accounts=1):
// 1. Show my code: the device that made the code, or had it typed in, keeps it (CODE_KEY) and shows it again in the
//    panel; Forget the code on this device takes it off. The code is never logged and never in any request.
// 2. A limit on making codes in the Worker: ACCT_NEW_PER_DAY new codes in any 24 hours an address (CF-Connecting-IP,
//    IPv6 by its /64), counted in the CodeLimit Durable Object; over it, 429 too_many_codes and a short line in the panel.
// The Worker runs in the plain Node stand-in (server/local.mjs), the same as qa/tests/heroes.test.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { startLocal } from '../../server/local.mjs';
import { ACCT_NEW_PER_DAY, DAY_MS, ipBucket } from '../../server/src/accounts.js';
import { createCharStore } from '../../src/ui/save.js';
import { createAccounts, makeCode, showCode, accountIds, ACCOUNT_KEY, CODE_KEY } from '../../src/net/accounts.js';
import { createAccountsUI, WHY } from '../../src/ui/accounts_ui.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m }; };
async function withServer(fn, opts = {}) {
  const s = await startLocal({ port: 0, ...opts });
  try { return await fn(s); } finally { await s.close(); }
}
/** POST /acct/:id for a fresh code, as the address `ip` (the stand-in keeps the header only with trustClientIp). */
async function make(s, ip, { soft = false } = {}) {
  const { id, key } = await accountIds(makeCode());
  const r = await fetch(`${s.url}/acct/${id}${soft ? '?soft=1' : ''}`, { method: 'POST', headers: { 'X-Hero-Auth': key, 'Content-Type': 'application/json', ...(ip ? { 'CF-Connecting-IP': ip } : {}) }, body: '{}' });
  return { status: r.status, body: await r.json().catch(() => null), id, key };
}
const b64u = (bytes) => Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const limitName = async (ip) => b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('lr-acct-ip-v1|' + ipBucket(ip))));

// ---------------------------------------------------------------- a small DOM, enough for the panel
function fakeDoc() {
  const mk = (tag) => {
    const e = { tagName: tag, children: [], parent: null, style: {}, listeners: {}, className: '', _text: '', disabled: false,
      appendChild(c) { c.parent = e; e.children.push(c); return c; },
      append(...cs) { for (const c of cs) e.appendChild(c); },
      remove() { if (e.parent) e.parent.children = e.parent.children.filter((x) => x !== e); },
      addEventListener(t, fn) { (e.listeners[t] = e.listeners[t] || []).push(fn); },
      setAttribute(k, v) { e[k] = v; }, focus() {}, click() { for (const fn of e.listeners.click || []) fn({ stopPropagation() {} }); },
      get textContent() { return e._text + e.children.map((c) => c.textContent).join(''); },
      set textContent(v) { e._text = String(v); e.children = []; } };
    return e;
  };
  const doc = { createElement: mk, createTextNode: (t) => { const n = mk('#text'); n._text = String(t); return n; }, head: mk('head'), body: mk('body') };
  const all = (e = doc.body, out = []) => { out.push(e); for (const c of e.children) all(c, out); return out; };
  doc.find = (id) => all().find((e) => e.id === id) || null;
  doc.text = () => doc.body.textContent;
  doc.waitFor = async (id, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const e = doc.find(id); if (e) return e; await new Promise((r) => setTimeout(r, 10)); } throw new Error(`no #${id} in the panel: ${doc.text().slice(0, 200)}`); };
  doc.waitGone = async (id, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (!doc.find(id)) return; await new Promise((r) => setTimeout(r, 10)); } throw new Error(`#${id} still there`); };
  return doc;
}
/** A fetch that records every request (url, headers, body) and passes it on. */
function spyFetch() {
  const seen = [];
  const f = async (url, init = {}) => { seen.push(JSON.stringify({ url: String(url), headers: init.headers || {}, body: init.body || '' })); return fetch(url, init); };
  f.seen = seen;
  return f;
}
/** Every console line while fn runs. */
async function spyConsole(fn) {
  const lines = [], keep = {};
  for (const k of ['log', 'info', 'warn', 'error', 'debug']) { keep[k] = console[k]; console[k] = (...a) => { lines.push(a.map(String).join(' ')); }; }
  try { await fn(); } finally { Object.assign(console, keep); }
  return lines;
}
const hasCode = (text, code) => { const t = String(text).toUpperCase(); return t.includes(code) || t.includes(showCode(code)); };

export const tests = [
  // ---------------------------------------------------------------- 2. the Worker's limit on making codes
  {
    name: 'heroes2 server: an address makes at most ACCT_NEW_PER_DAY new codes in 24 hours; then 429 too_many_codes with a retry; another address is not held up',
    async fn() {
      eq(ACCT_NEW_PER_DAY, 5, 'Scott\'s example: 5 a day');
      let t = 5_000_000;
      await withServer(async (s) => {
        const first = [];
        for (let i = 0; i < ACCT_NEW_PER_DAY; i++) { const r = await make(s, '203.0.113.7'); eq(r.body.ok, true, `code ${i + 1} is made`); first.push(r); t += 1000; }
        const over = await make(s, '203.0.113.7');
        eq(over.status, 429, 'the sixth is refused'); eq(over.body.why, 'too_many_codes', 'with a clear reason');
        assert(over.body.retry > 0 && over.body.retry <= DAY_MS / 1000, `retry in seconds: ${over.body.retry}`);
        const gone = await fetch(`${s.url}/acct/${over.id}`, { headers: { 'X-Hero-Auth': over.key } }).then((r) => r.json());
        eq(gone.why, 'no_account', 'nothing was made');
        const soft = await make(s, '203.0.113.7', { soft: true });
        eq(soft.status, 200, '?soft=1 answers 200 like every other no'); eq(soft.body.why, 'too_many_codes');
        // an existing code is never counted: made again with its key, read, written
        const again = await fetch(`${s.url}/acct/${first[0].id}`, { method: 'POST', headers: { 'X-Hero-Auth': first[0].key, 'CF-Connecting-IP': '203.0.113.7' }, body: '{}' }).then((r) => r.json());
        eq(again.ok, true, 'the same code again is fine'); eq(again.existed, true);
        const put = await fetch(`${s.url}/acct/${first[0].id}/hero/heroabcd`, { method: 'PUT', headers: { 'X-Hero-Auth': first[0].key, 'CF-Connecting-IP': '203.0.113.7', 'Content-Type': 'application/json' }, body: JSON.stringify({ base: 0, blob: 'b', name: 'Ada', cls: 'warden', level: 2 }) }).then((r) => r.json());
        eq(put.ok, true, 'a code already made keeps working at the limit');
        eq((await make(s, '198.51.100.20')).body.ok, true, 'another address makes its own');
        // the window rolls: the first make leaves 24 hours after it was made, and then one more goes
        t = 5_000_000 + DAY_MS - 1;
        eq((await make(s, '203.0.113.7')).body.why, 'too_many_codes', 'not a moment early');
        t = 5_000_000 + DAY_MS;
        eq((await make(s, '203.0.113.7')).body.ok, true, 'a day after the first, one more');
        eq((await make(s, '203.0.113.7')).body.why, 'too_many_codes', 'only one: the other four are still inside the day');
        // the count keeps no address, and clears itself a day after the last make
        const name = await limitName('203.0.113.7');
        assert(s.env.CODE_LIMIT.sizeOf(name) === 1, 'one key: the times of the last makes');
        t += 2 * DAY_MS;
        await s.env.CODE_LIMIT.runAlarms(t);
        eq(s.env.CODE_LIMIT.sizeOf(name), 0, 'the alarm cleared it');
        eq((await make(s, '203.0.113.7')).body.ok, true, 'a new day, a new allowance');
      }, { trustClientIp: true, env: { clock: () => t } });
    },
  },
  {
    name: 'heroes2 server: IPv6 counts by its /64 (one home); an IPv4 address written as IPv6 is the same address; no binding means no codes',
    async fn() {
      eq(ipBucket('2001:db8:abcd:12::1'), ipBucket('2001:0db8:abcd:0012:ffff:1:2:3'), 'the same /64');
      assert(ipBucket('2001:db8:abcd:12::1') !== ipBucket('2001:db8:abcd:13::1'), 'another /64');
      eq(ipBucket('::ffff:203.0.113.7'), ipBucket('203.0.113.7'), 'mapped IPv4');
      eq(ipBucket(''), 'none'); eq(ipBucket(null), 'none');
      await withServer(async (s) => {
        for (let i = 0; i < ACCT_NEW_PER_DAY; i++) eq((await make(s, `2001:db8:abcd:12::${i + 1}`)).body.ok, true);
        eq((await make(s, '2001:db8:abcd:12:9999:1:2:3')).body.why, 'too_many_codes', 'a new suffix in the same /64 is the same home');
        eq((await make(s, '2001:db8:abcd:99::1')).body.ok, true, 'another /64 is another address');
        const keep = s.env.CODE_LIMIT;
        delete s.env.CODE_LIMIT;
        const r = await make(s, '192.0.2.1');
        eq(r.status, 503, 'with no counter, no code is made'); eq(r.body.why, 'no_limit');
        s.env.CODE_LIMIT = keep;
        eq((await make(s, '192.0.2.1')).body.ok, true);
      }, { trustClientIp: true });
    },
  },
  {
    name: 'heroes2 server: the stand-in sets CF-Connecting-IP itself, as Cloudflare does: a header the caller sends is not believed; wrangler.toml has the class and a v3 migration',
    async fn() {
      await withServer(async (s) => {
        for (let i = 0; i < ACCT_NEW_PER_DAY; i++) eq((await make(s, `10.0.0.${i + 1}`)).body.ok, true);
        eq((await make(s, '10.9.9.9')).body.why, 'too_many_codes', 'all from this machine, whatever the header said');
      });
      const toml = fs.readFileSync(path.join(ROOT, 'server/wrangler.toml'), 'utf8');
      assert(/name = "CODE_LIMIT"\s*\nclass_name = "CodeLimit"/.test(toml), 'the binding');
      assert(/tag = "v3"\s*\nnew_sqlite_classes = \["CodeLimit"\]/.test(toml), 'a new migration, SQLite-backed (the Free plan kind)');
      assert(/tag = "v1"[\s\S]*tag = "v2"[\s\S]*tag = "v3"/.test(toml), 'after v1 and v2, which stay as they were');
      assert(!/\[\[(unsafe|ratelimits|kv_namespaces|d1_databases)/.test(toml), 'nothing that needs a dashboard step or a paid plan');
      const worker = fs.readFileSync(path.join(ROOT, 'server/src/worker.js'), 'utf8');
      assert(/export \{ CodeLimit \}/.test(worker), 'worker.js exports the class (wrangler needs it in main)');
      const src = fs.readFileSync(path.join(ROOT, 'server/src/accounts.js'), 'utf8');
      assert(!/console\./.test(src), 'the Worker logs nothing about accounts or addresses');
    },
  },

  // ---------------------------------------------------------------- 1. Show my code (the client)
  {
    name: 'heroes2 client: the device that made the code, or had it typed in, keeps it and gives it back; forget takes it off; it is never in a request or the console',
    async fn() {
      await withServer(async (s) => {
        const f1 = spyFetch(), f2 = spyFetch();
        const s1 = mem(), s2 = mem();
        const A1 = createAccounts({ storage: s1, base: s.url, fetchFn: f1 }), A2 = createAccounts({ storage: s2, base: s.url, fetchFn: f2 });
        let code = null;
        const lines = await spyConsole(async () => {
          const made = await A1.make();
          assert(made.ok, made.why);
          code = made.code;
          eq(await A1.myCode(), null, 'nothing kept before the player wrote it down');
          eq(s1.getItem(CODE_KEY), null);
          A1.keep(made.rec, made.code);
          eq(await A1.myCode(), code, 'the maker keeps it');
          assert(!hasCode(s1.getItem(ACCOUNT_KEY), code), 'the account record still holds no code');
          // the other device types it in
          const used = await A2.use(showCode(code).toLowerCase());
          assert(used.ok, used.why);
          eq(await A2.myCode(), code, 'a device that had it typed in keeps it too');
          const bad = await A2.use('AAAA-AAAA-AAAA-AAAB');
          eq(bad.ok, false); eq(await A2.myCode(), code, 'a typo changes nothing');
          // forget the code here: the device still uses the account
          A2.forgetCode();
          eq(await A2.myCode(), null, 'forgotten');
          eq(s2.getItem(CODE_KEY), null);
          assert(A2.account(), 'still uses the code'); eq((await A2.index()).ok, true, 'and still syncs');
          // a code kept for another account is not shown (only the code that opens this device's account)
          s1.setItem(CODE_KEY, JSON.stringify({ v: 1, code: makeCode() }));
          eq(await A1.myCode(), null, 'a code that does not open this account is not shown');
          s1.setItem(CODE_KEY, 'not json');
          eq(await A1.myCode(), null);
          A1.keep(A1.account(), code);
          eq(await A1.myCode(), code);
          // stop using the code here: both go
          A1.forget();
          eq(A1.account(), null); eq(s1.getItem(CODE_KEY), null); eq(await A1.myCode(), null);
          // an old device (made before heroes2: keep with no code) shows none
          const A3 = createAccounts({ storage: mem(), base: s.url });
          const m3 = await A3.make();
          A3.keep(m3.rec);
          eq(await A3.myCode(), null, 'no code kept: none shown');
        });
        assert(f1.seen.length >= 1 && f2.seen.length >= 2, `requests were made (${f1.seen.length}, ${f2.seen.length})`);
        for (const r of [...f1.seen, ...f2.seen]) assert(!hasCode(r, code), `a request carried the code: ${r.slice(0, 120)}`);
        for (const l of lines) assert(!hasCode(l, code), 'the console saw the code');
      }, { trustClientIp: true });
    },
  },
  {
    name: 'heroes2 panel: Make, I wrote it down, then Show my code shows it again; Forget the code on this device takes two presses; over the limit the panel says why in one short line',
    async fn() {
      await withServer(async (s) => {
        const st = mem(), doc = fakeDoc(), toasts = [], f = spyFetch();
        const store = createCharStore(st);
        store.add({ name: 'Jordan', cls: 'mender', look: 0 });
        const accounts = createAccounts({ storage: st, base: s.url, fetchFn: f });
        const ui = createAccountsUI({ store, storage: st, accounts, toast: (t) => toasts.push(t), doc });
        let code = null;
        const lines = await spyConsole(async () => {
          ui.open();
          (await doc.waitFor('ac-make')).click();
          const box = await doc.waitFor('ac-code');
          code = box.textContent.replace(/-/g, '');
          assert(/^[A-Z2-9]{16}$/.test(code), `the new code is shown: ${box.textContent}`);
          assert(doc.text().includes('This device can show it again'), 'the words say it can be shown again');
          assert(!doc.text().includes('only this once'), 'the old once-only words are gone');
          doc.find('ac-wrote').click();
          (await doc.waitFor('ac-show')).click();
          eq((await doc.waitFor('ac-code')).textContent, showCode(code), 'Show my code: the same code');
          // forget: the first press only arms it
          const off = doc.find('ac-forget-code');
          off.click();
          assert(/Press again/.test(off.textContent), 'the first press asks again');
          eq(await accounts.myCode(), code, 'not forgotten yet');
          off.click();
          await doc.waitFor('ac-no-code');
          eq(await accounts.myCode(), null, 'forgotten on this device');
          assert(doc.find('ac-show') === null, 'no Show my code once forgotten');
          assert(accounts.account(), 'the device still uses the code');
        });
        for (const t of toasts) assert(!hasCode(t, code), 'a toast showed the code');
        for (const l of lines) assert(!hasCode(l, code), 'the console saw the code');
        for (const r of f.seen) assert(!hasCode(r, code), 'a request carried the code');
        // over the limit: a sixth code from this address today
        accounts.forget();
        for (let i = 0; i < ACCT_NEW_PER_DAY - 1; i++) eq((await make(s, '127.0.0.1')).body.ok, true);
        ui.open();
        (await doc.waitFor('ac-make')).click();
        const t0 = Date.now();
        while (!/too many/i.test(doc.find('ac-status').textContent) && Date.now() - t0 < 4000) await new Promise((r) => setTimeout(r, 10));
        eq(doc.find('ac-status').textContent, WHY.too_many_codes, 'the panel says why');
        assert(WHY.too_many_codes.length <= 100, 'one short line');
        eq(doc.find('ac-code'), null, 'no code shown'); eq(accounts.account(), null, 'nothing kept');
      }, { trustClientIp: true });
    },
  },
  {
    name: 'heroes2: everything stays behind ?accounts=1; no em dash in the changed files; the code is only drawn in the panel',
    fn() {
      const main = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
      assert(!/^import[^\n]*accounts/m.test(main), 'no static import of the hero code files');
      for (const f of ['src/net/accounts.js', 'src/ui/accounts_ui.js', 'server/src/accounts.js', 'server/src/worker.js', 'server/local.mjs', 'server/wrangler.toml', 'qa/tests/heroes2.test.mjs']) {
        const t = fs.readFileSync(path.join(ROOT, f), 'utf8');
        assert(!t.includes('\u2014'), `${f} has an em dash`);
        assert(!t.includes('\r'), `${f} has a CR`);
      }
      const ui = fs.readFileSync(path.join(ROOT, 'src/ui/accounts_ui.js'), 'utf8');
      assert(!/console\./.test(ui), 'the panel logs nothing');
      eq((ui.match(/showCode\(code\)/g) || []).length, 2, 'the code is drawn twice: the new code card and Show my code');
      assert(!/(toast|status)\([^\n]*\$\{code/.test(ui), 'no toast or status line is given the code');
      const net = fs.readFileSync(path.join(ROOT, 'src/net/accounts.js'), 'utf8');
      assert(!/console\./.test(net), 'the client logs nothing');
    },
  },
];
