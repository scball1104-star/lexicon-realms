// Back up hero, Restore hero and the Home Screen notice: small HTML panels over the canvas (real text fields for a
// paste, a file picker, copy and the share sheet). Everything carries data-overlay, so ui.js ignores keys and clicks
// that start inside it. Player-facing text: plain words, no em dashes.
//
//   const bu = createBackupUI({ store, storage, clsName, toast, onImported, reloadShared, cloud })
//   cloud (cloud_live): () => coop.cloudSave or null. Gives the Cloud line, the hero's key in its code, and a restore that
//   offers a newer cloud save of the same hero. Nothing the cloud says changes a hero here unless the player picks it.
//   bu.backup(charId)   bu.restore()   bu.homeNotice()   bu.isOpen
import { encodeHero, decodeHero, heroSummary, backupFileName, sharedWorth, sharedCount, normalizeHero, FILE_EXT } from './backup.js';
import { loadShared, saveShared, loadSnaps, takeSnap, SHARED_KEY, MAX_CHARS } from './save.js';

export const HOME_NOTICE_KEY = 'lexicon_realms.homeNotice';

const CSS = `
#lr-backup { position: fixed; inset: 0; z-index: 30; font: 15px/1.35 system-ui, -apple-system, "Segoe UI", sans-serif; color: #f6f4ee; }
#lr-backup * { box-sizing: border-box; }
#lr-backup .bu-scrim { position: absolute; inset: 0; background: rgba(8, 6, 14, 0.6); }
#lr-backup .bu-box { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(480px, calc(100vw - 24px));
  max-height: calc(100dvh - 16px); overflow: auto; -webkit-overflow-scrolling: touch; background: #1b1528; border: 2px solid #c9a24a;
  border-radius: 6px; padding: 12px 16px; box-shadow: 0 6px 24px rgba(0,0,0,0.6); touch-action: pan-y; }
#lr-backup h2 { margin: 0 0 6px; font-size: 18px; color: #ffd75a; font-weight: 700; }
#lr-backup h3 { margin: 12px 0 4px; font-size: 15px; color: #ffd75a; }
#lr-backup p { margin: 6px 0; color: #e8e2d4; }
#lr-backup .bu-dim { color: #a79fb8; font-size: 13px; }
#lr-backup textarea, #lr-backup input[type=text] { width: 100%; font: 16px/1.3 ui-monospace, Consolas, monospace; color: #fff7d6; background: #120e1c;
  border: 1px solid #6a5a8e; border-radius: 4px; padding: 8px; margin: 4px 0; }
#lr-backup textarea { height: 84px; resize: vertical; font-size: 12px; word-break: break-all; }
#lr-backup input[type=text] { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
#lr-backup label.bu-check { display: flex; gap: 8px; align-items: center; margin: 6px 0; cursor: pointer; }
#lr-backup label.bu-check input { width: 20px; height: 20px; }
#lr-backup .bu-row { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
#lr-backup button { font: 600 15px system-ui, -apple-system, "Segoe UI", sans-serif; color: #f6f4ee; background: #2b3f6e; border: 1px solid #8fb3e8;
  border-radius: 4px; padding: 8px 14px; min-height: 40px; cursor: pointer; }
#lr-backup button.bu-go { background: #2f5a35; border-color: #8fd39a; }
#lr-backup button.bu-warn { background: #5a2a2a; border-color: #e89a8f; }
#lr-backup button.bu-quiet { background: #2a2338; border-color: #6a5a8e; }
#lr-backup button:disabled { opacity: 0.5; cursor: default; }
#lr-backup .bu-hero { background: #120e1c; border: 1px solid #5a4c7c; border-radius: 4px; padding: 8px 10px; margin: 8px 0; }
#lr-backup .bu-hero b { color: #fff7d6; font-size: 17px; }
#lr-backup .bu-status { min-height: 20px; margin-top: 8px; color: #cfe3ff; }
#lr-backup .bu-status.err { color: #ffb08a; }
#lr-backup .bu-status.ok { color: #a8f0b0; }
#lr-backup .bu-snaps { list-style: none; margin: 4px 0; padding: 0; }
#lr-backup .bu-snaps li { display: flex; gap: 8px; align-items: center; justify-content: space-between; padding: 4px 0; border-bottom: 1px solid #2e2642; }
#lr-backup .bu-snaps li button { min-height: 34px; padding: 4px 12px; }
`;

const when = (ms) => {
  if (!ms) return 'an unknown day';
  const d = new Date(ms);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) + ', ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
};
const WHY = { daily: 'daily', update: 'before a game update', replace: 'before a restore replaced it' };

/** Running as an installed Home Screen app (its storage is separate from the browser's). */
export function isStandalone(win = typeof window !== 'undefined' ? window : null) {
  if (!win) return false;
  try { return !!(win.navigator && win.navigator.standalone) || !!(win.matchMedia && win.matchMedia('(display-mode: standalone)').matches); } catch { return false; }
}

export function createBackupUI({ store, storage, clsName = (c) => c, toast = () => {}, onImported = () => {}, reloadShared = () => {}, cloud = () => null, setCloudSaves = null, doc = document }) {
  const cs = () => { try { const c = cloud() || null; return c && c.available !== false ? c : null; } catch { return null; } };
  let root = null, open = null;
  function mount() {
    if (root) return;
    const style = doc.createElement('style'); style.textContent = CSS; doc.head.appendChild(style);
    root = doc.createElement('div'); root.id = 'lr-backup'; root.setAttribute('data-overlay', 'backup'); root.style.display = 'none';
    doc.body.appendChild(root);
    // keys and touches in a panel stay in the panel (src/input and main.js listen on window)
    for (const t of ['keydown', 'keyup', 'keypress']) root.addEventListener(t, (ev) => { ev.stopPropagation(); if (t === 'keydown' && ev.key === 'Escape') close(); });
    for (const t of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'touchmove', 'wheel', 'contextmenu']) root.addEventListener(t, (ev) => ev.stopPropagation(), { passive: true });
  }
  const el = (tag, props = {}, kids = []) => {
    const e = doc.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e[k] = v;
    }
    for (const c of [].concat(kids)) if (c) e.appendChild(typeof c === 'string' ? doc.createTextNode(c) : c);
    return e;
  };
  function close() { if (!root) return; root.innerHTML = ''; root.style.display = 'none'; open = null; }
  function panel(id, title, build) {
    mount();
    close();
    root.style.display = '';
    const body = el('div'), status = el('div', { class: 'bu-status', id: `${id}-status` });
    const box = el('div', { class: 'bu-box', id }, [el('h2', { text: title }), body, status]);
    root.appendChild(el('div', { class: 'bu-scrim' }));   // a stray tap outside never throws away a pasted code
    root.appendChild(box);
    open = id;
    const api = { body, el, status(text, kind = '') { status.textContent = text || ''; status.className = `bu-status${kind ? ` ${kind}` : ''}`; } };
    build(body, api);
    return api;
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* the old way below */ }
    try {
      const ta = el('textarea', { value: text }); ta.style.cssText = 'position:fixed;left:-9999px;top:0'; root.appendChild(ta);
      ta.select(); ta.setSelectionRange(0, text.length);
      const ok = doc.execCommand('copy'); ta.remove(); return !!ok;
    } catch { return false; }
  }
  const heroLine = (s) => `${s.name}, level ${s.level} ${clsName(s.cls)}`;

  // ---------------------------------------------------------------- Back up hero
  function backup(charId, { before = null } = {}) {
    if (before) before();                                  // in the world: save the hero first, so the code is up to date
    const c = store.get(charId);
    if (!c) { toast('Pick a hero first.'); return; }
    const sh = sharedWorth(loadShared(storage));
    return panel('bu-backup', `Back up ${c.name}`, (body, api) => {
      body.appendChild(el('p', { text: 'Keep this code or file somewhere safe, like a note or an email to yourself. Restore hero on any device brings the hero back.' }));
      body.appendChild(el('div', { class: 'bu-hero' }, [el('b', { text: heroLine(heroSummary(c)) }), el('div', { class: 'bu-dim', text: c.zoneName ? `In ${c.zoneName}` : 'Not in the world yet' })]));
      let withShared = null;
      if (sh) {
        withShared = el('input', { type: 'checkbox', id: 'bu-shared' });
        body.appendChild(el('label', { class: 'bu-check' }, [withShared, `Include the shared chest (${sharedCount(sh)} ${sharedCount(sh) === 1 ? 'thing' : 'things'}, every hero on this device sees it)`]));
      }
      const ta = el('textarea', { id: 'bu-code', readOnly: true, spellcheck: false, value: 'Making the code...' });
      const size = el('div', { class: 'bu-dim', id: 'bu-size' });
      body.appendChild(ta); body.appendChild(size);
      // cloud_live: the Cloud line (when this hero last reached the game's server)
      const cl = cs();
      if (cl) {
        const line = el('div', { class: 'bu-dim', id: 'bu-cloud', text: cl.on ? 'Cloud: checking...' : 'Cloud: off. This hero is saved on this device only.' });
        body.appendChild(line);
        // the Cloud saves switch (Settings has it on a PC; a phone's Settings has no room, so it is here for both)
        if (setCloudSaves) body.appendChild(el('div', { class: 'bu-row' }, [el('button', { class: 'bu-quiet', id: 'bu-cloudswitch', text: cl.on ? 'Turn cloud saves off' : 'Turn cloud saves on',
          onclick: () => { setCloudSaves(!cl.on); backup(charId); } })]));
        if (cl.on) cl.status(charId).then((s) => {
          line.textContent = s && s.at ? `Cloud: saved ${when(s.at)}${s.ok === false ? '. The last try did not reach the server; it tries again as you play.' : '.'}`
            : s && s.ok === false ? 'Cloud: not saved yet. The server did not answer; it tries again as you play.' : 'Cloud: not saved yet. It saves within a minute of play.';
        }, () => { line.textContent = 'Cloud: not saved yet.'; });
      }
      let code = '';
      const make = async () => {
        ta.value = 'Making the code...'; code = '';
        let key = null;
        if (cl && cl.on) { try { key = await cl.exportKey(charId); } catch { key = null; } }   // cloud_live: this code also lets the hero keep its cloud save on another device
        try { code = await encodeHero(c, { shared: withShared && withShared.checked ? sh : null, key }); } catch { api.status('The code could not be made.', 'err'); return; }
        ta.value = code; size.textContent = `${code.length.toLocaleString('en-US')} letters. Copy all of it.`;
      };
      if (withShared) withShared.addEventListener('change', make);
      const file = () => new Blob([code + '\n'], { type: 'application/octet-stream' });
      const bCopy = el('button', { class: 'bu-go', id: 'bu-copy', text: 'Copy code', onclick: async () => {
        if (!code) return;
        const ok = await copy(code);
        api.status(ok ? 'Copied. Paste it somewhere safe.' : 'Copy did not work here. Press and hold the code, choose Select All, then Copy.', ok ? 'ok' : 'err');
        if (!ok) { ta.focus(); ta.select(); }
      } });
      const bFile = el('button', { id: 'bu-file', text: 'Save file', onclick: () => {
        if (!code) return;
        const a = el('a', { href: URL.createObjectURL(file()), download: backupFileName(c) });
        root.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
        api.status(`Saved ${backupFileName(c)} to your downloads.`, 'ok');
      } });
      const row = [bCopy, bFile];
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        row.push(el('button', { id: 'bu-share', text: 'Share', onclick: async () => {
          if (!code) return;
          const f = typeof File === 'function' ? new File([file()], backupFileName(c), { type: 'application/octet-stream' }) : null;
          try {
            if (f && navigator.canShare && navigator.canShare({ files: [f] })) await navigator.share({ files: [f], title: `${c.name} backup` });
            else await navigator.share({ title: `${c.name} backup`, text: code });
            api.status('Shared.', 'ok');
          } catch (e) { if (!(e && e.name === 'AbortError')) api.status('Sharing did not work here. Use Copy code instead.', 'err'); }
        } }));
      }
      row.push(el('button', { class: 'bu-quiet', id: 'bu-close', text: 'Close', onclick: () => close() }));
      body.appendChild(el('div', { class: 'bu-row' }, row));
      make();
    });
  }

  // ---------------------------------------------------------------- Restore hero
  function restore() {
    return panel('bu-restore', 'Restore hero', (body, api) => {
      body.appendChild(el('p', { text: 'Paste a hero code, or choose a backup file. You will see the hero before anything changes.' }));
      const ta = el('textarea', { id: 'bu-paste', spellcheck: false, placeholder: 'Paste a hero code here (it starts with LR1-)', autocomplete: 'off' });
      ta.setAttribute('autocapitalize', 'off'); ta.setAttribute('autocorrect', 'off');
      const picker = el('input', { type: 'file', id: 'bu-pick' }); picker.style.display = 'none';
      const preview = el('div', { id: 'bu-preview' });
      const check = async (text) => {
        preview.innerHTML = ''; api.status('Checking...');
        const r = await decodeHero(text);
        if (!r.ok) { api.status(r.reason, 'err'); return; }
        api.status('');
        showFound(preview, api, r.char, { shared: r.shared, at: r.at, from: 'code', key: r.key });
      };
      picker.addEventListener('change', () => {
        const f = picker.files && picker.files[0];
        if (!f) return;
        if (f.size > 4 * 1024 * 1024) { api.status('That file is too big to be a hero backup.', 'err'); return; }
        f.text().then((t) => { ta.value = t.trim(); check(t); }, () => api.status('That file could not be read.', 'err'));
        picker.value = '';
      });
      body.appendChild(ta); body.appendChild(picker);
      const row = [el('button', { class: 'bu-go', id: 'bu-check', text: 'Check code', onclick: () => check(ta.value) }),
        el('button', { id: 'bu-choose', text: 'Choose file', onclick: () => picker.click() })];
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.readText) {
        row.push(el('button', { id: 'bu-pastebtn', text: 'Paste', onclick: async () => { try { ta.value = await navigator.clipboard.readText(); check(ta.value); } catch { api.status('Press and hold in the box, then Paste.', 'err'); ta.focus(); } } }));
      }
      row.push(el('button', { class: 'bu-quiet', id: 'bu-close', text: 'Close', onclick: () => close() }));
      body.appendChild(el('div', { class: 'bu-row' }, row));
      body.appendChild(preview);
      // automatic backups on this device: the last 3 of each hero, newest first
      const snaps = loadSnaps(storage).sort((a, b) => b.at - a.at);
      body.appendChild(el('h3', { text: 'Automatic backups on this device' }));
      if (!snaps.length) body.appendChild(el('p', { class: 'bu-dim', text: 'None yet. The game keeps a copy of each hero once a day you play, and before a game update changes the save.' }));
      else {
        body.appendChild(el('p', { class: 'bu-dim', text: `The last 3 copies of each hero, kept once a day you play and before a game update.` }));
        const ul = el('ul', { class: 'bu-snaps', id: 'bu-snaps' });
        snaps.forEach((s, i) => {
          ul.appendChild(el('li', {}, [
            el('span', {}, [el('b', { text: `${s.name}, level ${s.level} ${clsName(s.cls)}` }), el('br'), el('span', { class: 'bu-dim', text: `${when(s.at)} (${WHY[s.why] || s.why})` })]),
            el('button', { id: `bu-snap-${i}`, text: 'Use', onclick: () => {
              const c = normalizeHero(s.char, s.sv);
              if (!c) { api.status('That copy cannot be read.', 'err'); return; }
              api.status('');
              showFound(preview, api, c, { at: s.at, from: 'snap' });
            } }),
          ]));
        });
        body.appendChild(ul);
      }
      setTimeout(() => { try { ta.focus({ preventScroll: true }); } catch { /* fine */ } }, 0);
    });
  }

  /** The hero found in a code or a copy: who it is, and the safe ways to bring it in. */
  function showFound(box, api, hero, { shared = null, at = 0, from = 'code', key = null, codeHero = null } = {}) {
    box.innerHTML = '';
    const s = heroSummary(hero);
    box.appendChild(el('div', { class: 'bu-hero', id: 'bu-found' }, [el('b', { text: heroLine(s) }),
      el('div', { class: 'bu-dim', text: `${from === 'snap' ? 'Copied' : from === 'cloud' ? 'Saved to the cloud' : 'Backed up'} ${when(at)}${s.zoneName ? `, in ${s.zoneName}` : ''}` })]));
    // cloud_live: a code that carries the hero's cloud key: is there a newer save of this hero on the game's server?
    const cl = cs();
    if (key && from === 'code' && cl && cl.on) {
      const note = el('div', { id: 'bu-cloudcheck', class: 'bu-dim', text: 'Looking for a newer cloud save of this hero...' });
      box.appendChild(note);
      cl.pull(key).then((p) => {
        if (!note.isConnected) return;
        const c2 = p && p.ok ? normalizeHero(p.char, p.sv) : null;
        if (!c2 || c2.name.toLowerCase() !== hero.name.toLowerCase() || c2.cls !== hero.cls || !(p.at > at)) { note.textContent = p && p.ok ? 'This code is as new as its cloud save.' : 'No newer cloud save found.'; return; }
        const s2 = heroSummary(c2);
        note.textContent = '';
        note.className = 'bu-hero';
        note.append(el('b', { text: 'A newer cloud save' }), el('div', { class: 'bu-dim', text: `${heroLine(s2)}, saved ${when(p.at)}${s2.zoneName ? `, in ${s2.zoneName}` : ''}` }),
          el('div', { class: 'bu-row' }, [el('button', { class: 'bu-go', id: 'bu-usecloud', text: 'Use the cloud save', onclick: () => showFound(box, api, c2, { shared, at: p.at, from: 'cloud', key, codeHero: { hero, at } }) })]));
      }, () => { if (note.isConnected) note.textContent = 'No newer cloud save found.'; });
    }
    if (from === 'cloud' && codeHero) box.appendChild(el('div', { class: 'bu-row' }, [el('button', { class: 'bu-quiet', id: 'bu-usecode', text: 'Use the code instead', onclick: () => showFound(box, api, codeHero.hero, { shared, at: codeHero.at, from: 'code', key: null }) })]));
    const list = store.list();
    const same = list.find((o) => o.name.toLowerCase() === s.name.toLowerCase()) || null;
    const idTaken = list.some((o) => o.id === hero.id);
    let withShared = null;
    if (shared) {
      const here = sharedWorth(loadShared(storage));
      withShared = el('input', { type: 'checkbox', id: 'bu-shared-in' });
      box.appendChild(el('label', { class: 'bu-check' }, [withShared, `Also restore the shared chest from this code (${sharedCount(shared)} ${sharedCount(shared) === 1 ? 'thing' : 'things'})`]));
      if (here) box.appendChild(el('p', { class: 'bu-dim', text: `This replaces the shared chest on this device (${sharedCount(here)} ${sharedCount(here) === 1 ? 'thing' : 'things'} now). A copy of the current one is kept.` }));
    }
    const doShared = () => {
      if (!withShared || !withShared.checked) return;
      try { const cur = storage.getItem(SHARED_KEY); if (cur != null) storage.setItem(SHARED_KEY + '.before_restore', cur); } catch { /* full or blocked */ }
      saveShared(storage, shared);
      reloadShared();
    };
    // cloud_live: the restored hero signs its cloud saves with its own key (not for a renamed copy: that is another hero)
    const takeKey = (r, copy) => { if (key && !copy && r.ok && cl) cl.importKey(r.char.id, key).catch(() => false); };
    const done = (r, what, copy = false) => {
      if (!r.ok) { api.status(r.reason, 'err'); return; }
      takeKey(r, copy);
      doShared();
      toast(`${r.char.name} ${what}.`, 3);
      close();
      onImported(r.char);
    };
    const row = [];
    if (!same) {
      const full = list.length >= MAX_CHARS;
      box.appendChild(el('p', { text: full ? `This device already has ${MAX_CHARS} heroes. Delete one first, then restore.` : idTaken ? 'It will take a new slot on this device. No hero here is changed.' : 'No hero on this device is changed.' }));
      row.push(el('button', { class: 'bu-go', id: 'bu-import', text: 'Restore hero', disabled: full, onclick: () => done(store.importChar(hero, { as: 'new' }), 'is back') }));
    } else {
      const ss = heroSummary(same);
      box.appendChild(el('p', { text: `A hero named ${same.name} is already on this device (level ${ss.level} ${clsName(same.cls)}). Nothing is overwritten unless you choose Replace.` }));
      const nameIn = el('input', { type: 'text', id: 'bu-newname', maxLength: 12, value: '', placeholder: 'A new name for the copy (letters only)', autocomplete: 'off' });
      nameIn.setAttribute('autocapitalize', 'words');
      box.appendChild(nameIn);
      const full = list.length >= MAX_CHARS;
      row.push(el('button', { class: 'bu-go', id: 'bu-copyin', text: 'Restore as a copy', disabled: full, onclick: () => {
        if (!nameIn.value.trim()) { api.status('Give the copy a new name first.', 'err'); nameIn.focus(); return; }
        done(store.importChar(hero, { as: 'new', name: nameIn.value }), 'is here as a copy', true);
      } }));
      let armed = false;
      const rep = el('button', { class: 'bu-warn', id: 'bu-replace', text: `Replace ${same.name}`, onclick: () => {
        if (!armed) { armed = true; rep.textContent = `Press again to replace ${same.name}`; return; }
        takeSnap(storage, same, 'replace');          // the one being replaced stays in Automatic backups
        done(store.importChar(hero, { as: 'replace', id: same.id }), 'is restored');
      } });
      row.push(rep);
      if (full) box.appendChild(el('p', { class: 'bu-dim', text: `This device has ${MAX_CHARS} heroes, so a copy needs a free slot.` }));
    }
    const btns = el('div', { class: 'bu-row' }, row);
    box.appendChild(btns);
    try { btns.scrollIntoView({ block: 'nearest' }); } catch { /* old browser */ }   // a phone: the choice in view, not under the edge
  }

  // ---------------------------------------------------------------- the Home Screen app notice (once)
  function homeNotice({ force = false } = {}) {
    if (!force) {
      if (!isStandalone()) return false;
      try { if (storage && storage.getItem(HOME_NOTICE_KEY)) return false; } catch { return false; }
    }
    const seen = () => { try { storage.setItem(HOME_NOTICE_KEY, '1'); } catch { /* blocked */ } };
    panel('bu-home', 'Your heroes on the Home Screen app', (body) => {
      body.appendChild(el('p', { text: 'The Home Screen app keeps its own heroes, apart from the browser. A hero made in the browser does not show up here, and one made here does not show up in the browser.' }));
      body.appendChild(el('p', { text: 'To move a hero: open the game where the hero is, go to Heroes, pick the hero and choose Back up. Copy the code, then come here and choose Restore hero and paste it.' }));
      body.appendChild(el('div', { class: 'bu-row' }, [
        el('button', { class: 'bu-go', id: 'bu-home-restore', text: 'Restore a hero', onclick: () => { seen(); restore(); } }),
        el('button', { class: 'bu-quiet', id: 'bu-home-ok', text: 'Got it', onclick: () => { seen(); close(); } }),
      ]));
    });
    return true;
  }

  return { backup, restore, homeNotice, close, get isOpen() { return open; } };
}

export { FILE_EXT };
