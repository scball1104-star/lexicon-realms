// Hero code panel (heroes lane, BACKLOG 239 part 2; behind ?accounts=1). An HTML panel over the canvas, like Back up hero
// (src/ui/backup_ui.js): make or use a hero code, see each hero's state under it, choose when a hero changed on two
// devices, and the no-server way: all heroes in one file and back. Every word here is a DRAFT for Scott.
// heroes2 (Scott 2026-12-25): Show my code shows the code again on the device that made it or had it typed in, and
// Forget the code on this device takes it off (the device still uses the code). The code is only ever drawn in the
// panel: never in a toast, a status line, the console or a request.
//
//   const H = createAccountsUI({ store, storage, accounts, toast, playingId, onChanged })
//   H.open()        the panel       H.sync({ quiet })   bring this device and the code together (the Heroes screen at load)
//   H.exportText()  every hero as one file's text     H.importText(text)   the heroes in a file (pure parts tested)
//
// Rules (the brief): a hero that changed on one side only follows the newer side; a hero that changed on both sides waits
// for the player (the conflict card). Whatever is replaced on this device goes to Automatic backups first (takeSnap), and
// so does the code's copy before the player keeps this device's over it. A hero in play here, or away in the Long Descent,
// is never replaced. A hero deleted on this device is not brought back by a sync (it stays under the code: Get it).
import { planSync, showCode, readCode } from '../net/accounts.js';
import { encodeHero, decodeHero, heroSummary, sharedWorth } from './backup.js';
import { takeSnap, loadShared, saveShared, MAX_CHARS } from './save.js';

export const FILE_HEAD = 'Lexicon Realms heroes, file 1. Open it in the game: Hero code, Open a heroes file.';
export const FILE_EXT_ALL = '.lrheroes';

/** Every hero on this device as one file's text: a header line, then one hero code (LR1) a line. The Shared chest tab
 *  rides with the first hero. */
export async function heroesFileText(chars, { shared = null, now = Date.now() } = {}) {
  const lines = [FILE_HEAD];
  let first = true;
  for (const c of chars) { lines.push(await encodeHero(c, { shared: first ? shared : null, now })); first = false; }
  return lines.join('\n') + '\n';
}
/** The heroes in a file's text: { ok, heroes: [{ char, shared, summary }], bad } (bad: codes that would not read). */
export async function readHeroesFile(text) {
  const codes = String(text == null ? '' : text).match(/LR\d+-[a-z][A-Za-z0-9_-]*\.[0-9a-fA-F]{8}/g) || [];
  const heroes = [];
  let bad = 0;
  for (const code of codes) { const d = await decodeHero(code); if (d.ok) heroes.push({ char: d.char, shared: d.shared, summary: d.summary }); else bad++; }
  return heroes.length ? { ok: true, heroes, bad } : { ok: false, bad, reason: codes.length ? 'The heroes in this file could not be read.' : 'This is not a heroes file.' };
}

/**
 * Bring this device and the code together. Pure apart from the store, storage and accounts client passed in.
 * Returns { ok, why?, up, down, added, conflicts: [row], gone: [row], there: [row] }.
 */
export async function syncHeroes({ store, storage, accounts, playingId = () => null }) {
  const out = { ok: false, up: 0, down: 0, added: 0, conflicts: [], gone: [], there: [] };
  if (!accounts.account()) { out.why = 'no_account'; return out; }
  store.sync();
  const idx = await accounts.index();
  if (!idx.ok) { out.why = idx.why; return out; }
  const { rows, deletedHere } = planSync(store.list(), idx.heroes, accounts.account());
  if (deletedHere.length) accounts.drop(deletedHere);
  const busy = (id) => id === playingId() || store.locked(id);
  for (const row of rows) {
    const c = row.c;
    if (row.kind === 'new_here' || row.kind === 'up') {
      if (busy(c.id)) continue;                  // the save path sends a hero in play
      const r = await accounts.push(c.id, c);
      if (r.ok) out.up++; else if (r.why === 'conflict') out.conflicts.push({ ...row, kind: 'conflict' });
    } else if (row.kind === 'down') {
      if (busy(c.id)) continue;
      const p = await accounts.pull(row.r.hid);
      if (!p.ok) continue;
      takeSnap(storage, c, 'replace');           // this device's copy stays in Automatic backups
      const r = store.importChar(p.char, { as: 'replace', id: c.id, name: c.name });
      if (r.ok) { accounts.linked(c.id, p.hid, p.rev, r.char); out.down++; }
    } else if (row.kind === 'only_there') {
      if (row.dropped) { out.there.push(row); continue; }
      if (store.full()) { out.there.push(row); continue; }
      const p = await accounts.pull(row.r.hid);
      if (!p.ok) { out.there.push(row); continue; }
      const r = store.importChar(p.char, { as: 'new' });
      if (r.ok) { accounts.linked(r.char.id, p.hid, p.rev, r.char); out.added++; } else out.there.push({ ...row, reason: r.reason });
    } else if (row.kind === 'conflict') out.conflicts.push(row);
    else if (row.kind === 'gone') out.gone.push(row);
  }
  out.ok = true;
  return out;
}

/** The player chose in the conflict card. keep: 'here' (this device's goes under the code) or 'there' (the code's comes here). */
export async function settleConflict({ store, storage, accounts, c, hid, keep }) {
  const p = await accounts.pull(hid);
  if (keep === 'here') {
    if (p.ok) takeSnap(storage, { ...p.char, id: c.id, name: c.name }, 'replace');   // the code's copy stays in Automatic backups
    const r = await accounts.push(c.id, c, { force: true });
    return r.ok ? { ok: true } : { ok: false, why: r.why };
  }
  if (!p.ok) return { ok: false, why: p.why };
  takeSnap(storage, c, 'replace');
  const r = store.importChar(p.char, { as: 'replace', id: c.id, name: c.name });
  if (!r.ok) return { ok: false, why: r.reason };
  accounts.linked(c.id, p.hid, p.rev, r.char);
  return { ok: true, char: r.char };
}

const CSS = `
#lr-acct { position: fixed; inset: 0; z-index: 31; font: 15px/1.35 system-ui, -apple-system, "Segoe UI", sans-serif; color: #f6f4ee; }
#lr-acct * { box-sizing: border-box; }
#lr-acct .ac-scrim { position: absolute; inset: 0; background: rgba(8, 6, 14, 0.6); }
#lr-acct .ac-box { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(500px, calc(100vw - 24px));
  max-height: calc(100dvh - 16px); overflow: auto; -webkit-overflow-scrolling: touch; background: #1b1528; border: 2px solid #c9a24a;
  border-radius: 6px; padding: 12px 16px; box-shadow: 0 6px 24px rgba(0,0,0,0.6); touch-action: pan-y; }
#lr-acct h2 { margin: 0 0 6px; font-size: 18px; color: #ffd75a; }
#lr-acct h3 { margin: 12px 0 4px; font-size: 15px; color: #ffd75a; }
#lr-acct p { margin: 6px 0; color: #e8e2d4; }
#lr-acct .ac-dim { color: #a79fb8; font-size: 13px; }
#lr-acct .ac-code { font: 700 26px/1.2 ui-monospace, Consolas, monospace; letter-spacing: 2px; color: #fff7d6; background: #120e1c;
  border: 1px dashed #c9a24a; border-radius: 4px; padding: 10px; text-align: center; margin: 8px 0; user-select: all; }
#lr-acct input[type=text] { width: 100%; font: 18px/1.3 ui-monospace, Consolas, monospace; color: #fff7d6; background: #120e1c;
  border: 1px solid #6a5a8e; border-radius: 4px; padding: 8px; margin: 4px 0; text-transform: uppercase; }
#lr-acct .ac-row { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
#lr-acct button { font: 600 15px system-ui, -apple-system, "Segoe UI", sans-serif; color: #f6f4ee; background: #2b3f6e; border: 1px solid #8fb3e8;
  border-radius: 4px; padding: 8px 14px; min-height: 40px; cursor: pointer; }
#lr-acct button.ac-go { background: #2f5a35; border-color: #8fd39a; }
#lr-acct button.ac-warn { background: #5a2a2a; border-color: #e89a8f; }
#lr-acct button.ac-quiet { background: #2a2338; border-color: #6a5a8e; }
#lr-acct button:disabled { opacity: 0.5; cursor: default; }
#lr-acct ul { list-style: none; margin: 4px 0; padding: 0; }
#lr-acct li { display: flex; gap: 8px; align-items: center; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid #2e2642; }
#lr-acct li button { min-height: 34px; padding: 4px 12px; }
#lr-acct .ac-two { display: flex; gap: 8px; flex-wrap: wrap; }
#lr-acct .ac-side { flex: 1 1 180px; background: #120e1c; border: 1px solid #5a4c7c; border-radius: 4px; padding: 8px 10px; }
#lr-acct .ac-status { min-height: 20px; margin-top: 8px; color: #cfe3ff; }
#lr-acct .ac-status.err { color: #ffb08a; }
#lr-acct .ac-status.ok { color: #a8f0b0; }
`;

const when = (ms) => {
  if (!ms) return 'an unknown time';
  const d = new Date(ms);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ', ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
};
// DRAFTS (Scott): what each "no" says
export const WHY = {
  empty: 'Type your hero code first.',
  letters: 'A hero code has only the letters and numbers the game showed you. Check it and try again.',
  length: 'A hero code has 16 letters and numbers. Check it and try again.',
  check: 'That code has a mistake in it. Check each letter and try again.',
  no_account: 'No heroes are saved under that code. Check it and try again.',
  not_yours: 'That code does not open these heroes.',
  timeout: 'The game server did not answer. Try again in a minute.',
  unreachable: 'The game server cannot be reached. Check the internet and try again.',
  slow_down: 'Too many tries. Wait a minute and try again.',
  full: 'Your hero code is full (12 heroes). Take one out first.',
  account_full: 'Your hero code is full. Take a hero out first.',
  too_big: 'This hero is too big to save under the code.',
  too_many_codes: 'Too many new hero codes were made here today. Try again tomorrow, or choose I have a hero code.',
};
const why = (w) => WHY[w] || 'Something went wrong. Try again in a minute.';

export function createAccountsUI({ store, storage, accounts, toast = () => {}, playingId = () => null, onChanged = () => {}, clsName = (c) => c, reloadShared = () => {}, doc = document }) {
  let root = null, open = false;
  function mount() {
    if (root) return;
    const style = doc.createElement('style'); style.textContent = CSS; doc.head.appendChild(style);
    root = doc.createElement('div'); root.id = 'lr-acct'; root.setAttribute('data-overlay', 'accounts'); root.style.display = 'none';
    doc.body.appendChild(root);
    for (const t of ['keydown', 'keyup', 'keypress']) root.addEventListener(t, (ev) => { ev.stopPropagation(); if (t === 'keydown' && ev.key === 'Escape') close(); });
    for (const t of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'touchmove', 'wheel', 'contextmenu']) root.addEventListener(t, (ev) => ev.stopPropagation(), { passive: true });
  }
  const el = (tag, props = {}, kids = []) => {
    const e = doc.createElement(tag);
    for (const [k, v] of Object.entries(props)) { if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e[k] = v; }
    for (const c of [].concat(kids)) if (c) e.appendChild(typeof c === 'string' ? doc.createTextNode(c) : c);
    return e;
  };
  function close() { if (root) { root.style.display = 'none'; root.textContent = ''; } open = false; }
  function panel(fill) {
    mount();
    root.textContent = '';
    const box = el('div', { class: 'ac-box', id: 'ac-box' });
    root.append(el('div', { class: 'ac-scrim', onclick: close }), box);
    root.style.display = 'block'; open = true;
    const status = el('div', { class: 'ac-status', id: 'ac-status' });
    const api = { box, status: (t, k = '') => { status.textContent = t || ''; status.className = 'ac-status' + (k ? ' ' + k : ''); } };
    fill(box, api);
    box.appendChild(status);
    box.appendChild(el('div', { class: 'ac-row' }, [el('button', { class: 'ac-quiet', id: 'ac-close', text: 'Close', onclick: close })]));
    return api;
  }
  const line = (c) => { const s = heroSummary(c); return `${s.name}, level ${s.level} ${clsName(c.cls)}`; };

  // ---------------------------------------------------------------- the main panel
  async function main() {
    const rec = accounts.account();
    const mine = rec ? await accounts.myCode() : null;     // heroes2: the code this device keeps, if it does
    panel((box, api) => {
      box.appendChild(el('h2', { text: 'Hero code' }));
      if (!rec) {
        box.appendChild(el('p', { text: 'A hero code keeps your heroes on the game\'s server, so you can play them on your phone, a laptop or any other device.' }));
        box.appendChild(el('p', { class: 'ac-dim', text: 'No email and no password. Anyone who has your code can play your heroes, so keep it to yourself.' }));
        const make = el('button', { class: 'ac-go', id: 'ac-make', text: 'Make a hero code', onclick: async () => {
          make.disabled = true; api.status('Making your code...');
          const r = await accounts.make();
          make.disabled = false;
          if (!r.ok) { api.status(why(r.why), 'err'); return; }
          showNew(r.code, r.rec);
        } });
        box.appendChild(el('div', { class: 'ac-row' }, [make, el('button', { id: 'ac-have', text: 'I have a hero code', onclick: () => useCode() })]));
      } else {
        box.appendChild(el('p', { text: 'This device uses your hero code. Your heroes are saved under it about once a minute while you play.' }));
        const list = el('ul', { id: 'ac-list' });
        box.appendChild(list);
        const go = el('button', { class: 'ac-go', id: 'ac-sync', text: 'Sync now', onclick: async () => { go.disabled = true; await runSync(api, list); go.disabled = false; } });
        let armed = false;
        const stop = el('button', { class: 'ac-quiet', id: 'ac-forget', text: 'Stop using the code here', onclick: () => {
          if (!armed) { armed = true; stop.textContent = mine ? 'Press again: the heroes stay on this device and under the code. This device forgets the code, so keep the one you wrote down.' : 'Press again: the heroes stay on this device and under the code'; return; }
          accounts.forget(); toast('This device no longer uses a hero code.', 4); main();
        } });
        box.appendChild(el('div', { class: 'ac-row' }, [go, stop]));
        if (mine) box.appendChild(el('div', { class: 'ac-row' }, [el('button', { id: 'ac-show', text: 'Show my code', onclick: () => showMine() })]));
        else box.appendChild(el('p', { class: 'ac-dim', id: 'ac-no-code', text: 'This device does not keep your code. Look where you wrote it down.' }));
        runSync(api, list);
      }
      fileSection(box, api);
    });
  }
  async function runSync(api, list) {
    api.status('Syncing...');
    const r = await syncHeroes({ store, storage, accounts, playingId });
    if (!r.ok) { api.status(why(r.why), 'err'); return r; }
    if (r.down || r.added) onChanged();
    list.textContent = '';
    for (const c of store.list()) {
      const row = r.conflicts.find((x) => x.c.id === c.id), gone = r.gone.find((x) => x.c.id === c.id);
      const btn = row ? el('button', { class: 'ac-warn', text: 'Choose', onclick: () => conflictCard(row) })
        : gone ? el('button', { text: 'Save it again', onclick: async () => { const p = await accounts.push(c.id, c, { force: true }); api.status(p.ok ? `${c.name} is under your code again.` : why(p.why), p.ok ? 'ok' : 'err'); } }) : null;
      const word = row ? 'Changed on two devices' : gone ? 'Taken out of the code on another device' : c.id === playingId() ? 'Playing now' : 'Saved under your code';
      list.appendChild(el('li', {}, [el('span', { text: `${line(c)}: ${word}` }), btn]));
    }
    for (const t of r.there) {
      const get = el('button', { text: 'Get it', disabled: store.full(), onclick: async () => {
        get.disabled = true;
        const p = await accounts.pull(t.r.hid);
        const s = p.ok ? store.importChar(p.char, { as: 'new' }) : { ok: false, reason: why(p.why) };
        if (s.ok) { accounts.linked(s.char.id, p.hid, p.rev, s.char); onChanged(); api.status(`${s.char.name} is on this device now.`, 'ok'); runSync(api, list); }
        else { get.disabled = false; api.status(s.reason, 'err'); }
      } });
      list.appendChild(el('li', {}, [el('span', { text: `${t.r.name}, level ${t.r.level}: only under your code` }), get]));
    }
    const bits = [r.up ? `${r.up} sent` : '', r.down ? `${r.down} brought here` : '', r.added ? `${r.added} new here` : ''].filter(Boolean);
    api.status(r.conflicts.length ? 'A hero changed on two devices. Choose which one to keep.' : bits.length ? `Done: ${bits.join(', ')}.` : 'Everything is saved.', r.conflicts.length ? 'err' : 'ok');
    return r;
  }
  function showNew(code, rec) {
    panel((box, api) => {
      box.appendChild(el('h2', { text: 'Your hero code' }));
      box.appendChild(el('div', { class: 'ac-code', id: 'ac-code', text: showCode(code) }));
      box.appendChild(el('p', { text: 'Write this code down now, on paper or in a safe place. You need it on your other devices. This device can show it again: Hero code, Show my code.' }));
      box.appendChild(el('p', { class: 'ac-dim', text: 'On another device, open Hero code, choose I have a hero code, and type it in. Your heroes come with it.' }));
      box.appendChild(el('div', { class: 'ac-row' }, [
        el('button', { class: 'ac-go', id: 'ac-wrote', text: 'I wrote it down', onclick: async () => {
          accounts.keep(rec, code);
          api.status('Saving your heroes under the code...');
          main();
        } }),
        el('button', { class: 'ac-quiet', text: 'Cancel', onclick: () => main() }),
      ]));
    });
  }
  /** heroes2: the code this device keeps, shown again (read fresh, so a code forgotten meanwhile is not shown). */
  async function showMine() {
    const code = await accounts.myCode();
    if (!code) { main(); return; }
    panel((box, api) => {
      box.appendChild(el('h2', { text: 'Your hero code' }));
      box.appendChild(el('div', { class: 'ac-code', id: 'ac-code', text: showCode(code) }));
      box.appendChild(el('p', { text: 'On another device, open Hero code, choose I have a hero code, and type it in. Your heroes come with it.' }));
      box.appendChild(el('p', { class: 'ac-dim', text: 'Anyone who has your code can play your heroes, so keep it to yourself.' }));
      let armed = false;
      const off = el('button', { class: 'ac-quiet', id: 'ac-forget-code', text: 'Forget the code on this device', onclick: () => {
        if (!armed) { armed = true; off.textContent = 'Press again: your heroes stay under the code, but this device cannot show it again'; return; }
        accounts.forgetCode(); toast('This device forgot your code. Keep the one you wrote down.', 4); main();
      } });
      box.appendChild(el('div', { class: 'ac-row' }, [el('button', { class: 'ac-go', id: 'ac-back', text: 'Back', onclick: () => main() }), off]));
      void api;
    });
  }
  function useCode() {
    panel((box, api) => {
      box.appendChild(el('h2', { text: 'Use a hero code' }));
      box.appendChild(el('p', { text: 'Type the hero code from your other device. Your heroes under it come to this device, and the heroes here go under it too.' }));
      const inp = el('input', { type: 'text', id: 'ac-code-in', autocomplete: 'off', spellcheck: false, placeholder: 'XXXX-XXXX-XXXX-XXXX', maxLength: 24 });
      box.appendChild(inp);
      const go = el('button', { class: 'ac-go', id: 'ac-use', text: 'Use this code', onclick: async () => {
        const c = readCode(inp.value);
        if (!c.ok) { api.status(why(c.why), 'err'); return; }
        go.disabled = true; api.status('Looking for your heroes...');
        const r = await accounts.use(c.code);
        go.disabled = false;
        if (!r.ok) { api.status(why(r.why), 'err'); return; }
        toast(r.heroes.length ? `Found ${r.heroes.length} hero${r.heroes.length === 1 ? '' : 'es'} under your code.` : 'Your code works. No heroes are under it yet.', 4);
        main();
      } });
      box.appendChild(el('div', { class: 'ac-row' }, [go, el('button', { class: 'ac-quiet', text: 'Back', onclick: () => main() })]));
      setTimeout(() => inp.focus(), 0);
    });
  }
  function conflictCard(row) {
    const c = store.get(row.c.id) || row.c;
    panel((box, api) => {
      box.appendChild(el('h2', { text: `${c.name} changed on two devices` }));
      box.appendChild(el('p', { text: 'Both copies were played since they last matched. Choose the one to keep. The other one is kept in Automatic backups on this device (Restore hero).' }));
      const here = heroSummary(c);
      box.appendChild(el('div', { class: 'ac-two' }, [
        el('div', { class: 'ac-side', id: 'ac-here' }, [el('b', { text: 'This device' }), el('p', { text: `Level ${here.level}, saved ${when(c.state && c.state.savedAt)}` })]),
        el('div', { class: 'ac-side', id: 'ac-there' }, [el('b', { text: 'Your hero code' }), el('p', { text: `Level ${row.r.level}, saved ${when(row.r.at)}` })]),
      ]));
      const pick = (keep) => async () => {
        api.status('Saving your choice...');
        const r = await settleConflict({ store, storage, accounts, c: store.get(c.id) || c, hid: row.r.hid, keep });
        if (!r.ok) { api.status(why(r.why), 'err'); return; }
        onChanged(); toast(keep === 'here' ? `${c.name} from this device is under your code now.` : `${c.name} from your hero code is on this device now.`, 4); main();
      };
      const busy = c.id === playingId();
      box.appendChild(el('div', { class: 'ac-row' }, [
        el('button', { class: 'ac-go', id: 'ac-keep-here', text: 'Keep this device\'s', onclick: pick('here') }),
        el('button', { id: 'ac-keep-there', text: 'Take the code\'s', disabled: busy, onclick: pick('there') }),
      ]));
      if (busy) box.appendChild(el('p', { class: 'ac-dim', text: 'To take the code\'s copy, go back to Heroes first.' }));
    });
  }

  // ---------------------------------------------------------------- the file (no server)
  function fileSection(box, api) {
    box.appendChild(el('h3', { text: 'No internet?' }));
    box.appendChild(el('p', { class: 'ac-dim', text: 'Save every hero on this device in one file. On the other device, open the file here.' }));
    const pickIn = el('input', { type: 'file', accept: `${FILE_EXT_ALL},.lrhero,.txt`, id: 'ac-file-in' });
    pickIn.style.display = 'none';
    pickIn.addEventListener('change', async () => {
      const f = pickIn.files && pickIn.files[0];
      if (!f) return;
      const r = await importText(await f.text());
      api.status(r.text, r.ok ? 'ok' : 'err');
      pickIn.value = '';
    });
    box.appendChild(pickIn);
    box.appendChild(el('div', { class: 'ac-row' }, [
      el('button', { id: 'ac-file-out', text: 'Save heroes to a file', disabled: !store.list().length, onclick: async () => {
        const text = await exportText();
        const d = new Date(), name = `Heroes_${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}${FILE_EXT_ALL}`;
        const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: name });
        doc.body.appendChild(a); a.click(); a.remove();
        api.status(`Saved ${store.list().length} hero${store.list().length === 1 ? '' : 'es'} to ${name}.`, 'ok');
      } }),
      el('button', { id: 'ac-file-open', text: 'Open a heroes file', onclick: () => pickIn.click() }),
    ]));
  }
  const exportText = () => { store.sync(); return heroesFileText(store.list(), { shared: sharedWorth(loadShared(storage)) }); };
  /** Bring the heroes in a file: a new name comes in as a new hero; a hero with the same name as one here is skipped and
   *  named (open its code with Restore hero to choose). The Shared chest tab comes only to a device whose tab is empty. */
  async function importText(text) {
    const f = await readHeroesFile(text);
    if (!f.ok) return { ok: false, text: f.reason };
    store.sync();
    const added = [], same = [], noRoom = [];
    for (const h of f.heroes) {
      if (store.list().some((c) => c.name.toLowerCase() === h.char.name.toLowerCase())) { same.push(h.char.name); continue; }
      if (store.list().length >= MAX_CHARS) { noRoom.push(h.char.name); continue; }
      const r = store.importChar(h.char, { as: 'new' });
      if (r.ok) added.push(r.char.name);
    }
    const sh = f.heroes.find((h) => h.shared);
    const mine = loadShared(storage);
    if (sh && !mine.bad && !sharedWorth(mine) && saveShared(storage, sh.shared)) reloadShared();
    if (added.length) onChanged();
    const parts = [added.length ? `Added ${added.join(', ')}.` : '', same.length ? `Already here, so not changed: ${same.join(', ')}.` : '', noRoom.length ? `No room for: ${noRoom.join(', ')}.` : '', f.bad ? `${f.bad} could not be read.` : ''].filter(Boolean);
    return { ok: added.length > 0, text: parts.join(' ') || 'Nothing new in this file.', added, same, noRoom };
  }

  return {
    open: main, close, exportText, importText,
    sync: async ({ quiet = true } = {}) => {
      const r = await syncHeroes({ store, storage, accounts, playingId });
      if (r.ok && (r.down || r.added)) { onChanged(); if (quiet) toast(`Hero code: ${r.down + r.added} hero${r.down + r.added === 1 ? '' : 'es'} came from your other device.`, 4); }
      if (r.ok && r.conflicts.length && quiet) toast('A hero changed on two devices. Open Hero code to choose.', 5);
      return r;
    },
    get isOpen() { return open; },
  };
}
