// Online co-op sessions (docs/NET.md): the host runs the one world; guests send commands and play back frames.
// No DOM here (timers only), so the protocol reads top to bottom.
//
// Guest -> host   { t:'hello', proto, build, hero }    hero: the guest's stored character (name, cls, look, state)
//                 { t:'hello', proto, build, watch:1 }  a watcher (drop-in spectate): no hero, the view follows the host
//                 { t:'play', hero }                    a watcher picks a hero and joins as a player
//                 { t:'cmd', c:[cmd...], s }           the same command objects local input makes; s = sequence number
//                 { t:'chat', text, to? }  { t:'ping', at }  { t:'bye' }   to: a hero id (a whisper; wave 8 talk)
//                 { t:'notes', list }                 wave 9 notes: this hero's own lantern notes (src/net/notes.js)
// Host -> guest   { t:'welcome', id, host, room, party, proto }
//                 { t:'welcome', watch:1, id:null, follow, host, room, party, proto }   a watcher; follow = the host's hero
//                 { t:'nope', reason }                 a watcher's play was refused (full | bad_hero); it keeps watching
//                 { t:'f', ... }                       a frame (src/net/frames.js), every host tick; a = last cmd s applied
//                 { t:'save', hero, final? }           the guest's hero as a save (every 5 s when it changed, and on leave)
//                 { t:'chat', from, text, fid?, w?, to? }  { t:'sys', text }  { t:'pong', at }   fid: the speaker's hero id;
//                                                      w:1 a whisper (to: on the sender's own copy) (wave 8 talk)
//                 { t:'talk', watch }                  wave 8 talk: watchers may talk (1) or only read (0)
//                 { t:'notes', from, list }            wave 9 notes: a friend's own notes (from: their hero name)
//                 { t:'refuse', reason }               full | version | bad_hero | removed | locked (wave 8 talk)
//                 { t:'bye', reason }                  host_left | left | kicked
// netfix (docs/NET.md "Drops, hand-off and desync"):
// Guest -> host   { t:'hello', ..., resume: { id, key } }   back after a drop: the host still holds that hero (or, if
//                                                      not, the hero in the hello joins as new)
//                 { t:'resync', k, ids, fields }       the desync check failed: send me a full frame
// Host -> guest   welcome adds rk (this hero's resume key) and resume:1 when it was a reconnect
//                 { t:'roster', host, list: [{ id, name, order, on }] }   who would host next (successorOf)
//                 { t:'hs', w, keys, names, order, host, party, tick }   to the next host only: the world (packWorld), every 10 s
//                 frames carry ck (the checksum, every 10 s) and r:1 (a full frame: start the view again)
//                 { t:'bye', reason:'host_left', handoff:1 }   the host left on purpose; the game moves to the next host
import { framesFor, createTickCache, createFrameState, applyFrame, viewChecksum, compareChecksum } from './frames.js';
import { createFlood } from './talk.js';   // wave 8 talk: the host's flood guard (docs/NET.md "Talk")
import { RECONNECT_HOLD_MS, HANDOFF_EVERY_TICKS, CHECK_EVERY_TICKS, isDrop, successorOf } from './resilience.js';   // netfix

export const PROTO = 1;
export const MAX_PLAYERS = 4;          // the host plus three friends (DESIGN: "start up to 4")
export const MAX_WATCHERS = 4;         // drop-in watchers (no hero; a frame costs about what a friend's does)
export const WATCHER_NAME = 'A watcher';   // draft: a watcher's chat name (they have no hero yet)
const SAVE_EVERY_TICKS = 100;          // 5 s
const GUEST_SILENT_MS = 45000;         // a guest who sends nothing (not even a ping) this long is dropped
const HOST_SILENT_MS = 8000;           // the host sends a frame every tick; this long without one is a lost host
const CHAT_MAX = 140;
const CMD_MAX = 32;                    // commands per message (input makes a handful per tick)
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export const cleanChat = (t) => String(t == null ? '' : t).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, CHAT_MAX);

/** Commands a guest may send. Everything goes through the sim's own checks; this only keeps a guest out of the host's
 *  device-wide Shared chest tab (chest_move always touches it). */
export function guestCommandOk(c) {
  if (!c || typeof c !== 'object' || typeof c.t !== 'string') return false;
  if (c.t === 'chest_move') return false;
  if (c.t === 'riddle_add' || c.t === 'riddle_remove') return false;   // wave 9 riddles: only the host puts trails out (a guest offers)
  if (c.t.startsWith('chest_') && c.tab === 'shared') return false;
  return true;
}

/**
 * The host side. world: the sim. hostId: the host's hero. party: the room's party id.
 * spawnGuest(hero) -> addPlayer spec (sanitised, placed beside the host) or null. saveOf(id) -> the hero as a save.
 * on: { join(g), leave(g, reason), chat(from, text, meta), commandLogged(id, cmd), joinLogged(tick, spec) }
 * meta (wave 8 talk): { fid, w }. The host's game shows party lines and whispers to the host; a whisper between two
 * guests passes through the host's tab, but on.chat is not called for it.
 */
export function createHostSession({ world, hostId, hostName, party, room, build = null, spawnGuest, saveOf, on = {}, packWorld = null, holdMs = RECONNECT_HOLD_MS, roomInfo = null }) {
  const guests = new Set();              // every link, joined or not: { link, pid, name, frames, cmds, seen, ack, saveStr }
  let closed = false;
  // netfix: a dropped friend's hero stays in the world (g.link null, g.dropped set) for holdMs, waiting for a resume hello
  let joinSeq = 0, lastHsTick = -1, hsBusy = false, lastSucc = null;
  const newKey = () => { const a = new Uint32Array(3); crypto.getRandomValues(a); return Array.from(a, (v) => v.toString(36)).join(''); };
  // wave 8 talk: watchers read only until the host lets them talk; a locked game takes no one new; a removed hero's name
  // is refused until the host ends the game; at most FLOOD_LINES lines per FLOOD_MS from each guest
  let watchTalk = false, locked = false;
  const banned = new Set(), flood = createFlood();
  const byPid = () => [...guests].filter((g) => g.pid != null);
  const watchers = () => [...guests].filter((g) => g.watch && g.link);
  const live = () => [...guests].filter((g) => g.link && (g.pid != null || g.watch));   // everyone who gets frames, chat and sys lines (not a held, dropped hero)
  const sendAll = (msg, except = null) => { for (const g of live()) if (g !== except) g.link.send(msg); };

  function sendSave(g, final = false) {
    if (g.pid == null || !g.link) return;
    const hero = saveOf(g.pid);
    if (!hero) return;
    const s = JSON.stringify(hero);
    if (!final && s === g.saveStr) return;
    g.saveStr = s;
    g.link.send({ t: 'save', hero, ...(final ? { final: true } : {}) });
  }
  function removeGuest(g, reason) {
    if (!guests.has(g)) return;
    guests.delete(g);
    if (g.watch && on.unwatch) on.unwatch(g, reason);
    if (g.pid != null) {
      world.removePlayer(g.pid);
      sendAll({ t: 'sys', text: reason === 'kicked' ? `${g.name} was removed by the host.` : `${g.name} left.` });   // drafts
      if (on.leave) on.leave(g, reason);
      roster();
    }
  }
  /** netfix: a player's link dropped (not a goodbye): keep the hero standing where it was, wait holdMs for them. */
  function hold(g, reason) {
    if (!guests.has(g) || g.pid == null || closed) return false;
    g.link = null; g.dropped = now(); g.dropWhy = reason; g.cmds = [];
    world.enqueue(g.pid, { t: 'stop' });
    if (on.commandLogged) on.commandLogged(g.pid, { t: 'stop' });
    sendAll({ t: 'sys', text: `${g.name} lost the connection. Their hero waits here for them.` });   // draft
    if (on.drop) on.drop(g, reason);
    roster();
    return true;
  }
  /** netfix: a resume hello on a new link (temp g) for a held hero (old). The old link, if the host had not noticed yet, is let go. */
  function resume(temp, old) {
    const prevLink = old.link;
    old.link = temp.link; temp.fwd = old; guests.delete(temp);
    if (prevLink && prevLink !== old.link) { try { prevLink.close('replaced'); } catch { /* closed */ } }
    old.dropped = null; old.seen = now(); old.cmds = []; old.watch = false;
    old.frames.reset();
    old.link.send({ t: 'welcome', id: old.pid, host: hostName, room, party, proto: PROTO, rk: old.key, resume: 1 });
    old.saveStr = null; sendSave(old);
    sendAll({ t: 'sys', text: `${old.name} is back.` }, old);   // draft
    if (on.resume) on.resume(old);
    roster();
    lastHsTick = -1;                    // a new next host may need the world now
  }
  /** netfix: who hosts next, to everyone (each works it out with successorOf). */
  function rosterList() {
    return byPid().map((g) => ({ id: g.pid, name: g.name, order: g.order, on: g.link ? 1 : 0 }));
  }
  function roster() {
    if (closed) return;
    const list = rosterList();
    sendAll({ t: 'roster', host: hostId, list, ...(roomInfo ? roomInfo() : {}) });   // roomInfo: { base, epoch } (the room code chain)
    const s = successorOf(list);
    if ((s && s.id) !== lastSucc) { lastSucc = s && s.id; lastHsTick = -1; }   // a new next host gets the world at once
  }
  /** netfix: the world to the next host (every HANDOFF_EVERY_TICKS, and at once when the next host changes). */
  function handoffMsg(w) {
    const keys = {}, names = {}, order = {};
    for (const g of byPid()) { keys[g.pid] = g.key; names[g.pid] = g.name; order[g.pid] = g.order; }
    return { t: 'hs', w, keys, names, order, host: hostId, party, tick: world.tick };
  }
  function sendHandoff(sync = false) {
    const s = successorOf(rosterList());
    const g = s ? byPid().find((x) => x.pid === s.id) : null;
    if (!g || !g.link || typeof world.serialize !== 'function') return false;
    const json = world.serialize();
    if (sync || !packWorld) { g.link.send(handoffMsg({ z: 0, s: json })); return true; }
    if (hsBusy) return false;
    hsBusy = true;
    const msg = handoffMsg(null);       // the keys and names as of now (the world is packed off the tick)
    packWorld(json).then((w) => { hsBusy = false; if (!closed && g.link) g.link.send({ ...msg, w }); }, () => { hsBusy = false; });
    return true;
  }
  /** A hero into the world beside the host: { pid } or { reason } (full | bad_hero). */
  function spawn(g, hero) {
    if (byPid().length >= MAX_PLAYERS - 1) return { reason: 'full' };
    if (locked) return { reason: 'locked' };                                                       // wave 8 talk
    if (hero && banned.has(String(hero.name || '').trim().toLowerCase())) return { reason: 'removed' };
    let pid = null;
    let spec = null;
    try { spec = spawnGuest(hero); if (spec) { spec = { ...spec, party }; pid = world.addPlayer(spec); } } catch (e) { pid = null; }
    if (pid == null) return { reason: 'bad_hero' };
    if (on.joinLogged) on.joinLogged(world.tick, spec);      // the replay log's addPlayer call (CONTRACTS 2.3)
    g.pid = pid;
    g.watch = false;
    g.name = (world.get(pid) || {}).name || 'Friend';
    g.frames = framesFor(pid);
    g.key = newKey(); g.order = ++joinSeq;                   // netfix: the resume key and the join order (the next host)
    g.link.send({ t: 'welcome', id: pid, host: hostName, room, party, proto: PROTO, rk: g.key });
    sendSave(g);
    sendAll({ t: 'sys', text: `${g.name} joined.` }, g);
    notesWelcome(g);   // wave 9 notes
    if (on.join) on.join(g);
    roster();          // netfix
    return { pid };
  }
  function onMessage(g, m) {
    if (g.fwd) g = g.fwd;                // netfix: a resumed link speaks for the held hero
    if (closed || !m || typeof m.t !== 'string' || !g.link) return;
    g.seen = now();
    if (m.t === 'ping') { g.link.send({ t: 'pong', at: m.at }); return; }
    if (m.t === 'resync') {              // netfix: the guest's desync check failed: a full frame next tick
      if (g.frames && now() - (g.resyncAt || -1e9) > 1000) { g.resyncAt = now(); g.frames.reset(); if (on.resync) on.resync(g, m); }
      return;
    }
    if (m.t === 'hello') {
      if (g.pid != null) return;
      const refuse = (reason) => { g.link.send({ t: 'refuse', reason }); setTimeout(() => g.link.close('refused'), 500); guests.delete(g); };
      if (m.proto !== PROTO || (build && m.build && m.build !== build)) return refuse('version');
      if (g.watch) return;
      // netfix: back after a drop: the hero this key holds (still in the world), else it joins as new below
      if (m.resume && typeof m.resume === 'object') {
        const old = byPid().find((x) => x.pid === m.resume.id && x.key && x.key === m.resume.key);
        if (old) { resume(g, old); return; }
      }
      if (locked) return refuse('locked');   // wave 8 talk: a locked game takes no one new
      if (m.watch) {
        // drop-in: watch first (no hero), pick a hero later with { t:'play' }
        if (watchers().length >= MAX_WATCHERS) return refuse('full');
        g.watch = true; g.name = WATCHER_NAME;
        g.frames = framesFor(null, { follow: hostId });
        g.link.send({ t: 'welcome', watch: 1, id: null, follow: hostId, host: hostName, room, party, proto: PROTO, talk: watchTalk ? 1 : 0 });
        if (on.watch) on.watch(g);
        return;
      }
      const r = spawn(g, m.hero);
      if (r.reason) return refuse(r.reason);
      return;
    }
    if (g.watch) {
      // a watcher: may pick a hero, chat, or leave; nothing else (it has no hero for commands to move)
      if (m.t === 'play') {
        const r = spawn(g, m.hero);
        if (r.reason) g.link.send({ t: 'nope', reason: r.reason });
        else if (on.unwatch) on.unwatch(g, 'play');
      } else if (m.t === 'chat') {
        if (watchTalk) heard(g, m, null);      // wave 8 talk: read only until the host lets watchers talk (dropped)
      } else if (m.t === 'bye') {
        g.link.send({ t: 'bye', reason: 'left' });
        removeGuest(g, 'left');
        setTimeout(() => g.link.close('left'), 1500);
      }
      return;
    }
    if (g.pid == null) return;
    if (m.t === 'cmd') {
      const list = Array.isArray(m.c) ? m.c.slice(0, CMD_MAX) : [];
      for (const c of list) if (guestCommandOk(c)) g.cmds.push(c);
      if (Number.isFinite(m.s)) g.ack = m.s;
    } else if (m.t === 'chat') {
      heard(g, m, g.pid);
    } else if (m.t === 'notes') { notesIn(g, m);   // wave 9 notes

    } else if (m.t === 'riddle_offer') {   // wave 9 riddles: a guest offers a trail; the host's card decides
      if (on.riddleOffer && typeof m.code === 'string' && m.code.length <= 4000) on.riddleOffer(g.name, m.code);
    } else if (m.t === 'bye') {
      sendSave(g, true);
      g.link.send({ t: 'bye', reason: 'left' });
      removeGuest(g, 'left');
      setTimeout(() => g.link.close('left'), 1500);
    }
  }

  /** wave 8 talk: a guest's line: party to everyone, or a whisper to one hero (plus its echo to the sender). */
  function heard(g, m, fid) {
    const text = cleanChat(m.text);
    if (!text) return;
    const f = flood.ok(g, now());
    if (f === 'warn') { g.link.send({ t: 'sys', text: 'Slow down: wait a moment before your next line.' }); return; }   // draft
    if (!f) return;
    if (m.to != null && fid != null) {
      if (m.to === hostId) {
        g.link.send({ t: 'chat', from: g.name, text, fid, w: 1, to: hostName });
        if (on.chat) on.chat(g.name, text, { fid, w: 1 });
        return;
      }
      const t = byPid().find((x) => x.pid === m.to);
      if (!t || t === g) return;
      if (t.link) t.link.send({ t: 'chat', from: g.name, text, fid, w: 1 });
      g.link.send({ t: 'chat', from: g.name, text, fid, w: 1, to: t.name });
      return;
    }
    sendAll({ t: 'chat', from: g.name, text, ...(fid != null ? { fid } : {}) });
    if (on.chat) on.chat(g.name, text, { fid });
  }

  // wave 9 notes: the swap when friends play together (src/ui/notes_wire.js). A player's game sends its own hero's notes;
  // the host keeps the newest list per guest, passes it on to the other players and its own game (on.notes), and gives
  // a newcomer its own (on.notesMine) and everyone's. Watchers get none. Each side checks every word on arrival.
  function notesIn(g, m) {
    if (!Array.isArray(m.list) || (g.notesN = (g.notesN || 0) + 1) > 10) return;
    g.notes = m.list.slice(0, 20);
    for (const o of byPid()) if (o !== g && o.link) o.link.send({ t: 'notes', from: g.name, list: g.notes });
    if (on.notes) on.notes(g.name, g.notes);
  }
  function notesWelcome(g) {
    if (on.notesMet) on.notesMet(g.name);
    const mine = on.notesMine ? on.notesMine() : [];
    if (mine.length) g.link.send({ t: 'notes', from: hostName, list: mine.slice(0, 20) });
    for (const o of byPid()) if (o !== g && o.notes && o.notes.length) g.link.send({ t: 'notes', from: o.name, list: o.notes });
  }
  return {
    get guests() { return byPid().map((g) => ({ id: g.pid, name: g.name, stats: g.link ? g.link.stats : { out: 0, in: 0, msgsOut: 0, msgsIn: 0 }, buffered: g.link ? g.link.buffered : 0, held: !g.link })); },
    get count() { return 1 + byPid().length; },
    notes(list) { if (Array.isArray(list)) for (const g of byPid()) if (g.link) g.link.send({ t: 'notes', from: hostName, list: list.slice(0, 20) }); },   // wave 9 notes: the host's own notes
    /** Drop-in watchers (no hero). */
    get watching() { return watchers().length; },
    get watcherStats() { return watchers().map((g) => ({ stats: g.link.stats, buffered: g.link.buffered })); },
    get room() { return room; },
    /** A friend's data channel opened (by room code or by copy-paste). They have 10 s to say hello. */
    addLink(link) {
      if (closed) { link.close('closed'); return; }
      const g = { link, pid: null, watch: false, name: 'Friend', frames: null, cmds: [], seen: now(), ack: 0, saveStr: null };
      guests.add(g);
      link.on('message', (m) => onMessage(g, m));
      link.on('close', (why) => {
        const o = g.fwd || g;
        if (o.link !== link) return;            // netfix: an old link let go after a resume
        if (o.pid != null && isDrop(why) && hold(o, why || 'closed')) return;   // netfix: keep the hero, wait for them
        removeGuest(o, why || 'closed');
      });
      setTimeout(() => { if (g.pid == null && !g.watch && !g.fwd && guests.has(g)) { guests.delete(g); link.close('no_hello'); } }, 10000);
    },
    /**
     * netfix, the next host: friends who were in the old host's game, already in the adopted world. Each is held as if it
     * had just dropped, so its resume hello (the old host's key) finds it. list: [{ id, key, name, order }].
     */
    expect(list) {
      for (const x of list || []) {
        if (x.id == null || !x.key || !world.get(x.id)) continue;
        const g = { link: null, pid: x.id, watch: false, name: x.name || (world.get(x.id) || {}).name || 'Friend', frames: framesFor(x.id),
          cmds: [], seen: now(), ack: 0, saveStr: null, key: x.key, order: x.order != null ? x.order : joinSeq + 1, dropped: now(), dropWhy: 'handoff' };
        joinSeq = Math.max(joinSeq, g.order);
        guests.add(g);
      }
    },
    /** netfix: the heroes held for a friend who dropped: [{ id, name, ms }] (ms since the drop). */
    get held() { const t = now(); return byPid().filter((g) => !g.link).map((g) => ({ id: g.pid, name: g.name, ms: Math.round(t - g.dropped) })); },
    get roster() { return rosterList(); },
    /** netfix: send the roster again (the room code chain changed: a room opened after friends came in by copy-paste). */
    announce() { roster(); },
    /** netfix: the world to the next host now (tests; close() does it too). */
    handoffNow(sync = false) { return sendHandoff(sync); },
    /** Before world.step(): every guest's commands into the sim's queue (and the command log). */
    beforeStep() {
      const t = now();
      for (const g of byPid()) if (!g.link && t - g.dropped > holdMs) removeGuest(g, 'timeout');   // netfix: they did not come back
      for (const g of byPid()) {
        if (!g.cmds.length) continue;
        for (const c of g.cmds) { world.enqueue(g.pid, c); if (on.commandLogged) on.commandLogged(g.pid, c); }
        g.cmds = [];
      }
    },
    /** After world.step(): one frame per guest; saves every 5 s; drop the silent. */
    afterStep(events, snap) {
      if (closed) return;
      const cache = createTickCache();
      const t = now();
      for (const g of live()) {
        if (t - g.seen > GUEST_SILENT_MS) { const l = g.link; l.close('timeout'); if (guests.has(g) && g.link === l) removeGuest(g, 'timeout'); continue; }   // netfix: the close holds a player
        const msg = g.frames.frame(snap, events, cache);
        msg.a = g.ack;
        if (snap.tick % CHECK_EVERY_TICKS === 0) msg.ck = g.frames.checksum(snap.tick);   // netfix: the desync check
        g.link.send(msg);
        if (g.pid != null && snap.tick % SAVE_EVERY_TICKS === 0) sendSave(g);
      }
      if (lastHsTick < 0 || snap.tick - lastHsTick >= HANDOFF_EVERY_TICKS) { if (sendHandoff()) lastHsTick = snap.tick; }   // netfix
    },
    /** The host's own line: to everyone, or a whisper to one guest (to: their hero id). The cleaned text, or null. */
    chat(text, to = null) {
      const t = cleanChat(text);
      if (!t) return null;
      if (to != null) {
        const g = byPid().find((x) => x.pid === to);
        if (!g || !g.link) return null;
        g.link.send({ t: 'chat', from: hostName, text: t, fid: hostId, w: 1 });
        return t;
      }
      sendAll({ t: 'chat', from: hostName, text: t, fid: hostId });
      return t;
    },
    /** wave 8 talk: may watchers talk? Every watcher is told, so its Chat button can say so. */
    get watchersTalk() { return watchTalk; },
    setWatchersTalk(on) { watchTalk = !!on; for (const g of watchers()) g.link.send({ t: 'talk', watch: watchTalk ? 1 : 0 }); },
    /** wave 8 talk: a locked game refuses new players and watchers (those already in stay). */
    get locked() { return locked; },
    setLocked(on) { locked = !!on; },
    /** wave 8 talk: remove a friend: their hero goes home saved, and that hero name is refused until the game ends. */
    kick(pid) {
      const g = byPid().find((x) => x.pid === pid);
      if (!g) return false;
      banned.add(String(g.name || '').trim().toLowerCase());
      sendSave(g, true);
      const l = g.link;
      if (l) l.send({ t: 'bye', reason: 'kicked' });
      removeGuest(g, 'kicked');
      if (l) setTimeout(() => l.close('kicked'), 800);
      return true;
    },
    /**
     * The host ends the game: every guest gets their hero as a final save, then a goodbye. netfix: with handoff (the host
     * leaves, friends play on), the next host first gets the world as it is now, and the goodbye says the game moves on.
     */
    close(reason = 'host_left', { handoff = false, fresh = true } = {}) {
      if (closed) return;
      // fresh: the world as it is now goes first (Leave game; the tab stays open while it sends). A closing tab cannot wait
      // for about a megabyte to leave, so it sends only the goodbye and the next host uses the last 10 s world.
      const succ = handoff && reason === 'host_left' ? successorOf(rosterList()) : null;
      const moved = !!succ && (!fresh || sendHandoff(true));
      for (const g of live()) { sendSave(g, true); g.link.send({ t: 'bye', reason, ...(moved && g.pid != null ? { handoff: 1 } : {}) }); }
      closed = true;
      for (const g of [...guests]) {
        const pid = g.pid;
        guests.delete(g);
        if (pid != null) world.removePlayer(pid);
        if (g.link) { const l = g.link; setTimeout(() => l.close(reason), moved ? 3000 : 800); }
      }
    },
    get closed() { return closed; },
  };
}

/**
 * The guest side. hero: the stored character sent in hello. on: { welcome(w), save(hero, final), chat(from, text),
 * sys(text), end(reason) }. Frames queue up as they arrive; the game loop takes one per tick (nextFrame).
 */
export function createGuestSession({ link, hero, build = null, watch: asWatcher = false, resume = null, on = {} }) {
  const fs = createFrameState(null);
  const queue = [];
  const sentAt = new Map();               // cmd sequence -> when it was sent (input-to-ack timing)
  // netfix: checks / desyncs (the desync detector), the roster (who hosts next), the world for a hand-off (this tab is next)
  const stats = { rttMs: null, ackMs: [], frames: 0, dropped: 0, checks: 0, checksOk: 0, desyncs: [], resyncs: 0 };
  let seq = 0, lastMsg = now(), welcome = null, lastSave = null, ended = false, leaving = null;
  let roster = null, handoff = null, frozen = false;
  const end = (reason) => {
    if (ended) return;
    ended = true;
    clearInterval(watch);
    if (leaving) { clearTimeout(leaving); leaving = null; }
    if (!frozen) link.close(reason);        // netfix dev freeze: a silent drop (the host has not noticed; a resume replaces it)
    if (on.end) on.end(reason);
  };
  link.on('message', (m) => {
    if (ended || !m || frozen) return;
    lastMsg = now();
    switch (m.t) {
      case 'welcome':
        // a watcher who picks a hero gets a second welcome: start the view again from the host's next (full) frame
        if (welcome) { fs.ents.clear(); fs.hud = null; fs.proj = []; queue.length = 0; }
        welcome = m; fs.me = m.id == null ? null : m.id; if (on.welcome) on.welcome(m); break;
      case 'nope': if (on.nope) on.nope(m.reason || 'full'); break;
      case 'roster': roster = { host: m.host, list: Array.isArray(m.list) ? m.list : [], base: typeof m.base === 'string' ? m.base : null, epoch: m.epoch | 0 }; if (on.roster) on.roster(roster); break;   // netfix
      case 'hs': if (m.w && m.keys) { handoff = m; if (on.handoff) on.handoff(m); } break;   // netfix: this tab hosts next
      case 'f': {
        if (!welcome) break;
        const snap = applyFrame(fs, m);
        stats.frames++;
        if (m.r) stats.resyncs++;
        if (m.ck) check(m.ck);              // netfix: the desync detector
        if (m.a && sentAt.has(m.a)) { const t0 = sentAt.get(m.a); for (const k of [...sentAt.keys()]) if (k <= m.a) sentAt.delete(k); stats.ackMs.push(lastMsg - t0); if (stats.ackMs.length > 200) stats.ackMs.shift(); }
        queue.push({ snap, events: m.e || [] });
        // a tab in the background plays nothing back: fold the oldest frames together (their events stay)
        if (queue.length > 200) { const old = queue.shift(); queue[0].events = old.events.concat(queue[0].events).slice(-300); }
        break;
      }
      case 'save': lastSave = m.hero; if (on.save) on.save(m.hero, !!m.final); if (m.final && leaving) end('left'); break;
      case 'chat': if (on.chat) on.chat(m.from, m.text, { fid: m.fid, w: m.w, to: m.to }); break;
      case 'talk': if (welcome) welcome.talk = m.watch ? 1 : 0; if (on.talk) on.talk(!!m.watch); break;   // wave 8 talk
      case 'notes': if (on.notes) on.notes(m.from, m.list); break;   // wave 9 notes: a friend's own notes (src/ui/notes_wire.js checks every word)
      case 'sys': if (on.sys) on.sys(m.text); break;
      case 'pong': stats.rttMs = Math.round(now() - m.at); break;
      case 'refuse': end(m.reason || 'refused'); break;
      case 'bye': if (m.reason !== 'left') end(m.reason === 'host_left' && m.handoff ? 'handoff' : m.reason || 'host_left'); break;   // netfix: handoff
      default: break;
    }
  });
  /** netfix: the host's checksum against this tab's frame state; a mismatch is logged and a full frame asked for. */
  function check(ck) {
    stats.checks++;
    const c = compareChecksum(ck, viewChecksum(fs));
    if (c.ok) { stats.checksOk++; if (on.check) on.check(true, null); return; }
    const info = { tick: ck.k, at: Date.now(), ids: c.ids.slice(0, 12), fields: c.fields.slice(0, 16), hud: c.hud, proj: c.proj, n: [ck.n, fs.ents.size] };
    stats.desyncs.push(info);
    if (stats.desyncs.length > 20) stats.desyncs.shift();
    if (on.check) on.check(false, info);
    link.send({ t: 'resync', k: ck.k, ids: info.ids, fields: info.fields });
  }
  link.on('close', (why) => end(leaving ? 'left' : why === 'timeout' ? 'timeout' : 'closed'));
  const watch = setInterval(() => {
    if (ended) return;
    if (now() - lastMsg > HOST_SILENT_MS) { end('timeout'); return; }
    if (!frozen) link.send({ t: 'ping', at: now() });
  }, 2000);
  link.send(asWatcher ? { t: 'hello', proto: PROTO, build, watch: 1 } : { t: 'hello', proto: PROTO, build, hero, ...(resume ? { resume } : {}) });

  return {
    get welcome() { return welcome; },
    get id() { return welcome ? welcome.id : null; },
    /** A watcher (no hero yet): the host hero id the view follows. */
    get watching() { return !!(welcome && welcome.watch); },
    get follow() { return welcome && welcome.watch ? welcome.follow : null; },
    /** A watcher picks a hero: the host answers with a welcome (in) or a nope (full, bad hero; still watching). */
    play(h) { if (!ended && welcome && welcome.watch) link.send({ t: 'play', hero: h }); },
    get lastSave() { return lastSave; },
    get ended() { return ended; },
    /** netfix: this hero's resume key (from the welcome), the newest roster, the newest world for a hand-off. */
    get resumeKey() { return welcome && welcome.rk ? welcome.rk : null; },
    get roster() { return roster; },
    get handoff() { return handoff; },
    /** netfix, drivers only (?dev=1): change one field of the frame state (the next check must find it). */
    devCorrupt() {
      const e = [...fs.ents.values()].find((x) => x.kind === 'npc') || [...fs.ents.values()][0];
      if (!e) return null;
      fs.ents.set(e.id, { ...e, name: `${e.name || ''} (corrupted)` });
      return { id: e.id, field: 'name' };
    },
    /** netfix, drivers only: a silent drop (tab asleep): nothing in or out on this link from now on. */
    devFreeze() { frozen = true; },
    get stats() { return { ...stats, link: link.stats, queued: queue.length }; },
    sendCmds(cmds) {
      if (ended || frozen || !welcome || !cmds.length) return;
      seq++;
      sentAt.set(seq, now());
      link.send({ t: 'cmd', c: cmds, s: seq });
    },
    /** A line to the party, or a whisper (to: a hero id; the host passes it on). */
    chat(text, to = null) { const t = cleanChat(text); if (t && !ended) link.send(to != null ? { t: 'chat', text: t, to } : { t: 'chat', text: t }); return t; },
    notes(list) { if (!ended && welcome && !welcome.watch && Array.isArray(list)) link.send({ t: 'notes', list: list.slice(0, 20) }); },   // wave 9 notes: this hero's own notes

    riddleOffer(code) { if (!ended && typeof code === 'string' && code.length <= 4000) link.send({ t: 'riddle_offer', code }); },   // wave 9 riddles
    /** wave 8 talk: may this tab talk? (players always; a watcher once the host lets watchers talk) */
    get canTalk() { return !!(welcome && (!welcome.watch || welcome.talk)); },
    /**
     * The next frame for the game loop's tick, or null (hold the last one). Normally one per tick; two or more behind (a
     * slow frame, a tab that was in the background) it jumps to the newest and keeps every event on the way, so the
     * delay from a key press to the hero moving stays near one round trip.
     */
    nextFrame() {
      if (!queue.length) return null;
      const n = queue.length > 2 ? queue.length : 1;
      const taken = queue.splice(0, n);
      if (n > 1) stats.dropped += n - 1;
      const events = taken.length === 1 ? taken[0].events : taken.flatMap((f) => f.events).slice(-300);
      return { snap: taken[taken.length - 1].snap, events };
    },
    /** Leave: ask the host for the hero's final save; give up waiting after 3 s (the last 5 s save stands). */
    leave() {
      if (ended || leaving) return;
      link.send({ t: 'bye' });
      leaving = setTimeout(() => end('left'), 3000);
    },
    close(reason = 'left') { end(reason); },
  };
}
