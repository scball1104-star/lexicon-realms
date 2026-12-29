// Online co-op glue (docs/NET.md): the lobby flows (host, join by room code, join by copy-paste codes), the session
// for this tab, and what main.js asks each tick. main.js stays the only module that wires sim, render, ui and input;
// this one knows the world (host side), the UI's action surface and the transport.
//
//   const coop = createCoop({ world, ui, content, specFor, saveState, heroId, q })
//   coop.role                      null (solo) | 'host' | 'guest'
//   host: coop.beforeStep() before world.step(), coop.afterStep(events, snap) after it
//   guest: coop.sendCmds(cmds), coop.nextFrame() -> { snap, events } | null, coop.guestSave()
//   coop.hostGame(char) / coop.joinGame(char)   from the character select screen
//   coop.takeGuestId()             main.js enterWorld: the id the host gave this hero (once)
//   coop.onLogout(id) -> true when it was a guest hero (main.js must not touch its own world for it)
//   coop.setPump({ loop, tick })   a host in a background tab keeps ticking (Web Worker timer)
//   coop.invite()                  Options: start hosting (solo) or show the host panel with its invite link
//   coop.watchId                   a drop-in watcher: the host hero the camera follows (null otherwise)
import { iceServersFor, signalKinds, signalFor, hostRoom, joinRoom, makeOffer, makeAnswer, encodeCode, decodeCode, newRoomCode, cleanRoomCode, validRoomCode } from './transport.js';
import { createHostSession, createGuestSession, MAX_PLAYERS } from './session.js';
import { createNetUI } from './netui.js';
import { gateSafeSpot } from '../sim/gates.js';   // cap 35: a guest never arrives past a level gate
import { emoteFromChat } from '../sim/emotes.js';   // wave 7 anim: /wave /cheer /sit /dance /jump in party chat
import { readInvite, createDropFlow } from './dropin.js';   // wave 8: drop-in with one link (invite links, watching)
import { createTalk } from './talk_coop.js';   // wave 8 talk: whispers, mute, remove, lock, watchers read only (docs/NET.md "Talk")
import { createSecondFlow } from './second_coop.js';   // wave 9 second: the phone as a second screen (docs/NET.md)
import { GUEST_RETRY_MS, RETRY_EVERY_MS, NO_HOST_TRIES, isDrop, successorOf, handoffCode, packWorld, unpackWorld } from './resilience.js';   // netfix (docs/NET.md "Drops, hand-off and desync")

// cloud_live: the cloud (src/net/cloud.js cloudOn, the same rule): on by default on the live site, ?cloud=0 off there,
// ?cloud=1 on anywhere. A dev server, a test page and Node tests stay off unless they ask, so they never reach the live Worker.
const CLOUD_SITE = 'https://scball1104-star.github.io';
const cloudWanted = (q) => q.get('cloud') === '1' || (q.get('cloud') !== '0' && typeof location !== 'undefined' && location.origin === CLOUD_SITE);

const SUB_TILE = 256;     // sim units per tile (src/sim/constants.js TILE), for placing a guest beside the host

const WHY = {
  no_room: 'No game found with that code. Check the code, and check that your friend is still hosting.',
  broker_unreachable: 'Could not reach the free room-code service. Use join codes instead (below).',
  broker_error: 'The free room-code service said no. Use join codes instead (below).',
  connect_failed: 'Found the game but could not connect. One of your networks blocks direct connections. Try another network (for example a phone hotspot).',
  connect_timeout: 'Found the game but the connection did not finish. Try again, or try another network.',
  full: `That game is full (${MAX_PLAYERS} players).`,
  version: "Your game and your friend's game are different versions. Both of you reload the page, then try again.",
  bad_hero: 'The host could not load your hero.',
  removed: 'The host removed you from this game.',                       // wave 8 talk (draft)
  locked: 'The host has locked this game. Ask them to unlock it.',       // wave 8 talk (draft)
};
const ENDED = {
  host_left: ['The host ended the game.', 'Your hero is saved on this device with everything you earned.'],
  timeout: ['Lost the connection to the host.', 'Your hero is saved as of a few seconds ago.'],
  closed: ['Lost the connection to the host.', 'Your hero is saved as of a few seconds ago.'],
  disconnected: ['Lost the connection to the host.', 'Your hero is saved as of a few seconds ago.'],
  failed: ['Lost the connection to the host.', 'Your hero is saved as of a few seconds ago.'],
  kicked: ['The host removed you from the game.', 'Your hero is saved.'],
};

export function createCoop({ world, ui, content, specFor, saveState, heroId, barSpot = null, q = new URLSearchParams(), second: secondHooks = {}, adoptWorld = null, cloudSavesOn = () => true }) {
  // the room-code service: free public MQTT brokers (src/net/transport.js mqttSignal); ?net=local|relay for dev and tests
  const kind = signalKinds().includes(q.get('net')) ? q.get('net') : 'mqtt';   // netfix: a registered signal (cloud.js) too
  const iceServers = q.get('stun') === '0' ? [] : iceServersFor().map((s) => ({ ...s }));             // netfix: plus any extra (TURN) servers
  const cloudMod = cloudWanted(q) ? import('./cloud.js').catch(() => null) : null;   // backend lane (server/README.md); cloud_live: on by default on the live site
  const cloud = cloudMod ? cloudMod.then((m) => (m ? m.startCloud({ q, iceServers }) : null)).catch(() => null) : null;
  // cloud_live: cloud saves (the save path calls coop.cloudSave; Settings, Cloud saves turns pushes off)
  const cloudSync = cloudMod ? cloudMod.then((m) => (m ? m.createSaveSync({ cloud, enabled: () => cloudSavesOn() !== false }) : null)).catch(() => null) : null;
  let lobbyStop = null;                  // cloud_live: takes this host's code out of the lobby at once when hosting ends
  const nui = createNetUI();
  nui.setBarSpot(barSpot);
  const compact = () => !!(ui.layout && ui.layout().touch);   // a phone: short labels on the bar
  let role = null, build = null;
  // host
  let hostSess = null, room = null, roomCode = null, roomState = 'off', hostId = null, party = null, hostName = '';
  // guest
  let guestSess = null, pendingId = null, guestCharId = null, endedGuestId = null, guestHost = '';
  let guestPid = null, guestLast = null;  // the hero id the host gave us and its latest save (kept until logout is done)
  // netfix: the room code chain of this game (host n of it opens handoffCode(base, n)), the code this guest is in, and a
  // guest reconnecting after a drop (rc: { id, key, until, noHost, ... }; role stays 'guest', the view holds its last frame)
  let gameRoom = { base: null, epoch: 0 }, guestCode = null, rc = null, rcGen = 0;
  const netLog = [];                    // what the dev panel shows (and drivers read): { at, kind, text, data }
  const devOn = q.get('dev') === '1';
  const devNet = { offlineUntil: 0 };   // drivers: a guest whose network is gone (every try fails as unreachable)
  function netNote(kind, text, data = null) {
    netLog.push({ at: Date.now(), kind, text, data });
    if (netLog.length > 80) netLog.shift();
    (kind === 'desync' ? console.warn : console.info)(`[net] ${text}`, data ? JSON.stringify(data) : '');
    if (devOn) nui.devLine(`${kind}: ${text}`, kind === 'desync');
  }
  const sysLog = [];                    // system actions besides joins: { tick, sys: 'party', id, party }
  // drop-in (src/net/dropin.js): invite links, and watchers (no hero; the camera follows the host's)
  let invited = typeof window !== 'undefined' ? readInvite(window.location) : null;
  const drop = createDropFlow({ nui, ui, kind, iceServers, WHY, heroBlob: (c) => heroBlob(freshHero(c)), startGuest: (...a) => startGuest(...a),
    hostGame: (c) => hostGame(c), hostPanel: () => hostPanel(), openChat: () => openChat(), heroId,
    st: { get role() { return role; }, set role(v) { role = v; }, get sess() { return guestSess; }, set sess(v) { guestSess = v; },
      get host() { return guestHost; }, set host(v) { guestHost = v; }, set charId(v) { guestCharId = v; }, get roomCode() { return roomCode; } } });
  const say = (text) => ui.say('party', text);
  // wave 8 talk (src/net/talk_coop.js): what a typed line means, who hears it, mute, remove, lock, watchers read only
  const talk = createTalk({ ui, nui, compact, st: { get role() { return role; }, get host() { return hostSess; }, get guest() { return guestSess; },
    get hostName() { return hostName; }, get hostId() { return hostId; }, get myId() { return guestPid; }, get snap() { return lastSnap; }, refresh: () => hostBar() } });
  let lastSnap = null;                   // a guest's newest frame (the names a whisper can go to)
  let notesNet = null;                   // wave 9 notes (src/ui/notes_wire.js; main.js useNotes): the swap when friends play

  // wave 9 second: a phone paired to this PC's hero (its own small room), or this tab is that phone (#pair link)
  const second = createSecondFlow({ ui, nui, kind, iceServers, build: () => build, coopOn: () => role === 'host' || role === 'guest', talkSend: (t) => talk.send(t),
    hero: () => { const id = heroId(); const e = id == null || ui.mode !== 'game' ? null : role === 'guest' ? (lastSnap || { entities: [] }).entities.find((x) => x.id === id) : world.get(id); return e ? { id, name: e.name } : null; },
    setHero: secondHooks.setHero, quiet: secondHooks.quiet });   // wave 9 second
  ui.act.usePhone = () => { ui.act.close('menu'); second.open(); };   // wave 9 second: Options, Use my phone
  ui.act.canPhone = () => second.canOpen;                            // wave 9 second

  // ---------------------------------------------------------------- host
  function spawnGuest(hero) {
    if (!hero || typeof hero !== 'object') return null;
    const name = String(hero.name || '').replace(/[^\p{L}\p{N} '-]/gu, '').trim().slice(0, 16);
    if (!name || !content.classes[hero.cls]) return null;
    const c = { name, cls: hero.cls, look: Math.max(0, Math.min(7, Number(hero.look) | 0)),
      state: hero.state && typeof hero.state === 'object' ? hero.state : null, build: hero.build || undefined,
      app: hero.app && typeof hero.app === 'object' && !Array.isArray(hero.app) ? hero.app : null,   // wave 6: the friend's own look (the sim clamps it)
      ...(typeof hero.species === 'string' ? { species: hero.species } : {}) };   // species slice 1 (the sim keeps a clean id; traits only if this host has ?species=1)
    const spec = specFor(c);
    // a friend arrives beside the host (they came to play together); their quests, bags and lantern are their own
    const h = world.get(hostId);
    if (h) { spec.zone = h.zone; spec.x = Math.floor(h.x / SUB_TILE) + 1; spec.y = Math.floor((h.y - 1) / SUB_TILE); }
    // cap 35: a host past a level gate the friend cannot pass (Ferrick's chain): the friend arrives on the gate's far side
    if (h) { const at = gateSafeSpot(content.zones, spec.zone, spec.x, spec.y, spec.level || 1); if (at.zone !== spec.zone) Object.assign(spec, at); }
    return spec;
  }
  /** opts (netfix, the next host): { party, expect: [{ id, key, name, order }], base, epoch, quiet } */
  function hostGame(c, opts = {}) {
    if (role) return;
    hostId = heroId();
    if (hostId == null) return;
    role = 'host'; hostName = c.name; party = opts.party != null ? opts.party : hostId;
    world.setParty(hostId, party);
    sysLog.push({ tick: world.tick, sys: 'party', id: hostId, party });
    gameRoom = { base: opts.base || null, epoch: opts.epoch | 0 };
    hostSess = createHostSession({ world, hostId, hostName, party, room: null, build, spawnGuest, saveOf: (id) => saveState(id), packWorld,
      roomInfo: () => ({ base: gameRoom.base, epoch: gameRoom.epoch }), on: {
      join: (g) => { say(`${g.name} joined the party.`); ui.notify(`${g.name} joined.`, 3); hostBar(); netNote('join', `${g.name} joined (hero ${g.pid}, order ${g.order})`); },
      drop: (g, why) => { say(`${g.name} lost the connection. Their hero waits here for them.`); hostBar(); netNote('drop', `${g.name} dropped (${why}); hero ${g.pid} held`); },   // netfix (draft)
      resume: (g) => { say(`${g.name} is back.`); ui.notify(`${g.name} is back.`, 3); hostBar(); netNote('resume', `${g.name} reconnected (hero ${g.pid})`); },   // netfix (draft)
      resync: (g, m) => netNote('resync', `${g.name} asked for a full frame (desync at tick ${m.k}: ${(m.fields || []).join(',')})`, m),   // netfix
      notesMet: (name) => { if (notesNet) notesNet.met(name); },   // wave 9 notes: a friend in this game (Friends words, For...)
      leave: (g, why) => { if (why !== 'kicked') say(`${g.name} ${why === 'left' ? 'left' : 'dropped out'}.`); hostBar(); },   // kicked: talk_coop says it
      watch: () => { ui.notify('A friend is watching your game.', 3); hostBar(); }, unwatch: () => hostBar(),   // drop-in (draft)
      chat: (from, text, meta) => talk.heard(from, text, meta),
      notes: (from, list) => { if (notesNet) notesNet.take(list, from); }, notesMine: () => (notesNet ? notesNet.offer() : []),   // wave 9 notes

      riddleOffer: (from, code) => { if (ui.riddles) ui.riddles.offered(from, code); },   // wave 9 riddles: a guest offers a trail
      commandLogged: (id, cmd) => { if (onCommand) onCommand(id, cmd); },
      joinLogged: (tick, spec) => { if (onJoin) onJoin(tick, spec); },
    } });
    if (opts.expect) hostSess.expect(opts.expect);   // netfix: the friends from the old host's game, held for their resume
    talk.start(true);
    openRoom(gameRoom.base ? handoffCode(gameRoom.base, gameRoom.epoch) : null);   // sets 'opening' at once, so the panel never flashes the failure text
    hostBar();
    if (!opts.quiet) hostPanel();
  }
  async function openRoom(fixed = null) {
    roomState = 'opening'; refreshHostPanel();
    const code = fixed || (gameRoom.epoch > 0 && gameRoom.base ? handoffCode(gameRoom.base, gameRoom.epoch) : newRoomCode());
    try {
      room = await hostRoom({ signal: signalFor(kind, code), code, iceServers, onLink: (l) => { if (hostSess) hostSess.addLink(l); else l.close(); } });
      if (role !== 'host') { room.close(); room = null; return; }
      roomCode = code; roomState = 'open';
      if (!gameRoom.base) gameRoom = { base: code, epoch: 0 };   // netfix: the first room of this game
      if (hostSess) hostSess.announce();
      netNote('room', `room ${code} open (hand-off ${gameRoom.epoch})`);
      if (cloud) cloud.then((c) => { if (c && role === 'host' && roomCode === code) { if (lobbyStop) lobbyStop(); lobbyStop = c.lobbyHost(code, () => (role === 'host' && roomCode === code ? { name: hostName, version: String(build || ''), players: hostSess ? hostSess.count : 1 } : null)); } });   // the lobby
    } catch (e) {
      roomState = 'failed';
    }
    hostBar(); refreshHostPanel();
  }
  let hostPanelApi = null;
  function hostPanel() {
    hostPanelApi = nui.panel({ title: 'Hosting a game', id: 'net-host', build: (body, api) => {
      const { el } = nui;
      const codeBox = el('div', { id: 'net-room' });
      body.appendChild(codeBox);
      body.appendChild(el('p', { class: 'net-dim', text: `Up to ${MAX_PLAYERS} players. Friends play their own heroes in your world. Keep this tab open while you play.` }));
      talk.hostBlock(body);               // wave 8 talk: lock the game, watchers talk, the whisper note
      // copy-paste: a friend's join code in, a reply code out
      const det = el('details', { id: 'net-manual-host' });
      det.appendChild(el('summary', { text: 'A friend sent you a join code' }));
      const inp = el('textarea', { id: 'net-joincode-in', placeholder: 'Paste their join code here' });
      const out = el('textarea', { id: 'net-reply-out', readOnly: true, placeholder: 'Your reply code shows here' });
      const copyBtn = el('button', { text: 'Copy reply code', id: 'net-reply-copy', disabled: true, onclick: () => nui.copy(out.value, copyBtn) });
      const make = el('button', { text: 'Make reply code', id: 'net-reply-make', class: 'net-go', onclick: async () => {
        const d = await decodeCode(inp.value);
        if (!d || d.kind !== 'J') { api.status('That is not a join code. Ask your friend to copy all of it.', 'err'); return; }
        api.status('Making a reply code...');
        try {
          const a = await makeAnswer(d.sdp, { iceServers });
          out.value = await encodeCode('R', a.sdp);
          copyBtn.disabled = false;
          api.status('Send this reply code to your friend. They paste it, then they are in.', 'ok');
          a.link.then((l) => { if (hostSess) hostSess.addLink(l); else l.close(); }, () => { if (api.open) api.status('That friend did not connect. Make a new reply code from a new join code.', 'err'); });
        } catch { api.status('Could not use that join code. Ask for a new one.', 'err'); }
      } });
      det.append(el('p', { class: 'net-dim', text: 'No room code? Your friend taps Join a game, then Use join codes, and sends you their join code.' }), inp,
        el('div', { class: 'net-row' }, [make]), out, el('div', { class: 'net-row' }, [copyBtn]));
      body.appendChild(det);
      body.appendChild(el('div', { class: 'net-row' }, [el('button', { text: 'Play', class: 'net-go', id: 'net-host-close', onclick: () => api.close() })]));
    } });
    refreshHostPanel();
  }
  function refreshHostPanel() {
    const api = hostPanelApi;
    if (!api || !api.open) return;
    const box = api.root.querySelector('#net-room');
    if (!box) return;
    box.textContent = '';
    const { el } = nui;
    if (roomState === 'open') {
      box.append(el('p', { text: 'Your room code:' }), el('div', { class: 'net-code', id: 'net-room-code', text: roomCode }));
      drop.inviteBlock(box, api);         // drop-in: the invite link (src/net/dropin.js)
    } else if (roomState === 'opening') box.append(el('p', { text: 'Opening a room...' }));
    else {
      box.append(el('p', { text: 'Room codes are not working right now (the free room-code service did not answer).' }),
        el('p', { text: 'You can still play together with join codes, below.' }),
        el('button', { text: 'Try room codes again', class: 'net-quiet', onclick: () => openRoom() }));
      const d = api.root.querySelector('#net-manual-host');
      if (d) d.open = true;
    }
  }
  function hostBar() {
    if (role !== 'host') return;
    const n = hostSess ? hostSess.count : 1;
    nui.setBar([
      { label: roomState === 'open' ? `Room ${roomCode}` : roomState === 'opening' ? 'Opening room' : 'Room: join codes', id: 'net-bar-room', on: () => hostPanel() },
      roomState === 'open' ? { label: 'Invite', id: 'net-bar-invite', on: () => drop.shareInvite(null) } : null,
      { label: `${n} of ${MAX_PLAYERS}${hostSess && hostSess.watching ? (compact() ? ` +${hostSess.watching}` : `, ${hostSess.watching} watching`) : ''}`, id: 'net-bar-count' },
      talk.watchButton(),                 // wave 8 talk: only while someone watches (null otherwise)
      { label: 'Chat', id: 'net-bar-chat', on: () => talk.openTalk() },
      { label: compact() ? 'Leave' : 'Leave game', id: 'net-bar-leave', cls: 'net-quiet', on: () => { if (confirmEnd()) endHosting('host_left'); } },
    ]);
  }
  let endArmed = 0;
  function confirmEnd() {
    const n = hostSess ? hostSess.count - 1 : 0;
    if (!n) return true;
    const t = typeof performance !== 'undefined' ? performance.now() : 0;
    if (t - endArmed < 4000) return true;
    endArmed = t;
    ui.notify(`Press Leave game again to go. ${n === 1 ? 'Your friend plays' : `Your ${n} friends play`} on, and the game moves to ${n === 1 ? 'them' : 'one of them'}.`, 4);   // netfix (draft)
    return false;
  }
  function endHosting(reason, quiet = false) {
    if (role !== 'host') return;
    const next = hostSess ? successorOf(hostSess.roster) : null;
    if (hostSess) hostSess.close(reason, { handoff: reason === 'host_left', fresh: !quiet });   // netfix: the friends play on with the next host (quiet: the tab is closing)
    if (next) netNote('handoff', `left; the game moves to ${next.name} (hero ${next.id})`);
    if (room) room.close();
    if (lobbyStop) { lobbyStop(); lobbyStop = null; }   // cloud_live: the code leaves the lobby now, not at the next beat
    if (hostId != null && world.get(hostId)) { world.setParty(hostId, null); sysLog.push({ tick: world.tick, sys: 'party', id: hostId, party: null }); }
    role = null; hostSess = null; room = null; roomCode = null; roomState = 'off'; talk.stop();
    gameRoom = { base: null, epoch: 0 };
    nui.setBar(null); nui.close(); stopPump();
    if (!quiet) say(next ? `You left the game. ${next.name} hosts it now.` : 'You ended the game. Your friends kept everything they earned.');   // netfix (draft)
  }

  // ---------------------------------------------------------------- guest
  // heroes lane (BACKLOG 239): the hero as stored now, not as this tab first read it (another tab may have played it since):
  // the host builds the hero from this blob and its saves come back over the stored one
  const freshHero = (c0) => {
    try { if (ui.store && ui.store.sync && c0 && c0.id != null) { ui.store.sync(); return ui.store.get(c0.id) || c0; } } catch { /* the copy we have */ }
    return c0;
  };
  const heroBlob = (c) => ({ name: c.name, cls: c.cls, look: c.look, state: c.state || null, build: c.build || null, app: c.app || null, ...(c.species ? { species: c.species } : {}) });   // species slice 1: optional
  let joinApi = null;
  function joinGame(c) {
    if (role) return;
    joinApi = nui.panel({ title: `Join a game as ${c.name}`, id: 'net-join', build: (body, api) => {
      const { el } = nui;
      const inp = el('input', { class: 'net-codein', id: 'net-code-in', maxLength: 8, placeholder: 'CODE', autocomplete: 'off', autocapitalize: 'characters', spellcheck: false });
      const go = el('button', { text: 'Join', class: 'net-go', id: 'net-join-go', onclick: () => {
        const code = cleanRoomCode(inp.value);
        if (!validRoomCode(code)) { api.status('A room code is 5 letters and numbers. Ask the host for theirs.', 'err'); return; }
        go.disabled = true;
        api.status('Looking for the game...');
        // cloud_live: the lobby answers first. "No game" there is said at once, but the room-code service is still asked
        // (a host with the cloud off never lists its code), so a game that is there still connects.
        let listed = null;
        if (cloud) cloud.then((cl) => (cl ? cl.lobbyLookup(code) : null)).then((r) => {
          listed = r;
          if (r && !r.ok && r.why === 'no_room' && go.disabled && api.open) api.status(`${WHY.no_room} Still checking for a moment...`, 'err');
        }, () => {});
        joinRoom({ signal: signalFor(kind, code), code, iceServers })
          .then((link) => startGuest(link, c, api, false, code), (e) => { go.disabled = false; api.status(WHY[e && e.message] || WHY.no_room, 'err'); if (e && /broker/.test(e.message)) det.open = true; netNote('join', `join ${code} failed (${(e && e.message) || 'no_room'}; lobby ${listed ? (listed.ok ? 'listed' : listed.why) : 'not asked'})`); });
      } });
      inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') go.click(); });
      body.append(el('p', { text: 'Type the room code your friend sees on their screen.' }), inp,
        el('div', { class: 'net-row' }, [go, el('button', { text: 'Cancel', class: 'net-quiet', id: 'net-join-cancel', onclick: () => api.close() })]));
      // copy-paste fallback
      const det = el('details', { id: 'net-manual-join' });
      det.appendChild(el('summary', { text: 'Use join codes (no room code needed)' }));
      const mine = el('textarea', { id: 'net-joincode-out', readOnly: true, placeholder: 'Your join code shows here' });
      const copyBtn = el('button', { text: 'Copy join code', id: 'net-joincode-copy', disabled: true, onclick: () => nui.copy(mine.value, copyBtn) });
      const reply = el('textarea', { id: 'net-reply-in', placeholder: "Paste the host's reply code here" });
      let offer = null;
      const make = el('button', { text: 'Make my join code', id: 'net-joincode-make', onclick: async () => {
        make.disabled = true;
        api.status('Making a join code...');
        try {
          if (offer) offer.close();
          offer = await makeOffer({ iceServers, openMs: 30000 });
          mine.value = await encodeCode('J', offer.sdp);
          copyBtn.disabled = false; connect.disabled = false;
          api.status('Send this join code to the host (a text message is fine). Then paste their reply code below.', 'ok');
        } catch { api.status('Could not make a join code on this device.', 'err'); }
        make.disabled = false;
      } });
      const connect = el('button', { text: 'Connect', class: 'net-go', id: 'net-reply-go', disabled: true, onclick: async () => {
        const d = await decodeCode(reply.value);
        if (!d || d.kind !== 'R') { api.status("That is not a reply code. Ask the host to copy all of it.", 'err'); return; }
        connect.disabled = true;
        api.status('Connecting...');
        try { startGuest(await offer.accept(d.sdp), c, api); } catch (e) { connect.disabled = false; api.status(WHY[e && e.message] || WHY.connect_timeout, 'err'); }
      } });
      det.append(el('p', { class: 'net-dim', text: 'For when room codes do not work. You and the host swap two codes by text message.' }),
        el('div', { class: 'net-row' }, [make]), mine, el('div', { class: 'net-row' }, [copyBtn]), reply, el('div', { class: 'net-row' }, [connect]));
      body.appendChild(det);
      setTimeout(() => inp.focus(), 0);
    } });
  }
  function guestBar() {
    nui.setBar([
      compact() ? null : { label: `In ${guestHost}'s game`, id: 'net-bar-room' },
      { label: 'Chat', id: 'net-bar-chat', on: () => talk.openTalk() },
      { label: 'Leave', id: 'net-bar-leave', cls: 'net-quiet', on: () => ui.act.logout() },
    ]);
  }
  /** code: the room code this link came by (null: copy-paste codes, no reconnect). resume: { id, key } after a drop (netfix). */
  function startGuest(link, c, api, watch = false, code = null, resume = null) {
    api.status(watch ? 'Connected. Watching while you choose.' : 'Connected. Joining...', 'ok');
    let sess = null;
    sess = createGuestSession({ link, hero: c ? heroBlob(freshHero(c)) : null, build, watch, resume, on: {
      welcome: (w) => {
        if (w.watch) { drop.startWatching(sess, w); talk.start(false); return; }      // drop-in: a watcher first (no hero)
        if (rc && resume) { reconnected(sess, w, code); return; }   // netfix: back in after a drop (same game, or the next host's)
        c = drop.playerWelcome() || c;                             // a watcher picked a hero: now a player
        guestSess = sess; role = 'guest'; pendingId = w.id; guestPid = w.id; guestLast = sess.lastSave; guestCharId = c.id; guestHost = w.host || 'your friend';
        guestCode = code;
        api.close();
        ui.act.enter(c.id);
        say(`You joined ${guestHost}'s game.`);
        talk.start(false); talk.setMyName(c && c.name);
        if (notesNet) { notesNet.met(guestHost, c && c.name); sess.notes(notesNet.offer(c && c.name)); }   // wave 9 notes: this hero's own notes to the friends here
        guestBar();
      },
      check: (ok, info) => {             // netfix: the desync detector (src/net/frames.js viewChecksum)
        if (!ok) { netNote('desync', `desync at tick ${info.tick}: fields ${info.fields.join(',') || '-'}; ids ${info.ids.join(',') || '-'}${info.hud ? '; hud' : ''}${info.proj ? '; projectiles' : ''}; asked for a full frame`, info); sess.lastBad = true; }
        else if (sess.lastBad) { sess.lastBad = false; netNote('check', 'resynced: the next check matches the host'); }
      },
      roster: (r) => { if (r.base) gameRoom = { base: r.base, epoch: r.epoch | 0 }; },   // netfix
      save: (hero) => { if (guestPid === sess.id) guestLast = hero; if (c) ui.saveHero(c.id, hero); },
      nope: (why) => drop.refused(why),
      chat: (from, text, meta) => talk.heard(from, text, meta),
      notes: (from, list) => { if (notesNet) { notesNet.met(from); notesNet.take(list, from); } },   // wave 9 notes
      talk: (on) => talk.watchTalkChanged(on),
      sys: (text) => { say(text); ui.notify(text, 3); },
      end: (reason) => guestEnded(sess, reason, api),
    } });
    return sess;
  }
  function guestEnded(sess, reason, api) {
    if (guestSess !== sess) {
      if (rc && rc.trying === sess) { rc.trying = null; reconnectFailed(reason); return; }   // netfix: a reconnect try that did not get in
      // never got in: say why in the join panel
      if (api && api.open) api.status(WHY[reason] || WHY.connect_timeout, 'err');
      return;
    }
    const wasPlaying = role === 'guest';
    guestSess = null;
    if (!wasPlaying) return;        // left on purpose (onLogout already went back to the select screen)
    if (!drop.watching && (reason === 'handoff' || isDrop(reason)) && startReconnect(sess, reason)) return;   // netfix
    sentHome(reason);
  }
  /** The game is over for this guest: back to the hero list with the reason (and, netfix, Play on solo). */
  function sentHome(reason) {
    role = null;
    nui.setBar(null); nui.banner(null);
    if (drop.ended((ENDED[reason] || ENDED.closed).slice(0, 1))) return;   // a watcher: no hero to log out
    endedGuestId = ui.playerId;
    const cid = guestCharId;
    ui.act.logout();
    const m = ENDED[reason] || ENDED.closed;
    nui.message('The game ended', m, cid != null && ui.store.get(cid) ? { label: 'Play on solo', id: 'net-msg-solo', on: () => ui.act.enter(cid) } : null);   // netfix (draft)
  }

  // ---------------------------------------------------------------- netfix: a guest's reconnect, and the hand-off
  // A dropped guest keeps its hero on screen (the last frame) with a "Reconnecting..." banner and tries the same room code
  // with its resume key every RETRY_EVERY_MS for GUEST_RETRY_MS. The host holds the hero (RECONNECT_HOLD_MS). When the
  // host itself is gone (it said so: a handoff goodbye; or NO_HOST_TRIES "no game found" in a row while the room-code
  // service works), every friend works out the same next host (successorOf: the lowest join order still connected). That
  // friend adopts the world the old host sent it (hs, every 10 s and at a planned leave) and opens handoffCode(base,
  // epoch + 1); the others try that code with the same key. No world for the next host: it plays on in its own world
  // from its saved hero, and the others join it as new arrivals (their saved heroes).
  function startReconnect(sess, reason) {
    const key = sess.resumeKey, id = guestPid;
    const r = sess.roster || { host: null, list: [], base: null, epoch: 0 };
    if (!key || id == null) return false;
    if (!guestCode && !r.base && reason !== 'handoff') return false;   // copy-paste codes: nothing to dial again
    rc = { id, key, reason, gen: ++rcGen, t0: performance.now(), until: performance.now() + GUEST_RETRY_MS, tries: 0,
      noHost: reason === 'handoff' ? NO_HOST_TRIES : 0, roster: r.list, oldHost: r.host, hs: sess.handoff, trying: null,
      base: r.base || guestCode, epoch: r.epoch | 0, host: guestHost };
    netNote('drop', `lost the host (${reason}); reconnecting as hero ${id}`);
    nui.banner(reason === 'handoff' ? `${guestHost} left. Moving the game...` : 'Reconnecting...');   // drafts
    nui.setBar([{ label: 'Reconnecting', id: 'net-bar-room' }, { label: 'Leave', id: 'net-bar-leave', cls: 'net-quiet', on: () => ui.act.logout() }]);
    setTimeout(() => reconnectTry(rc && rc.gen), reason === 'handoff' ? 0 : 400);
    return true;
  }
  function reconnectFailed(why) {
    if (!rc) return;
    if (['full', 'locked', 'removed', 'version', 'bad_hero', 'kicked', 'host_left'].includes(why)) { giveUp(why); return; }
    const g = rc.gen;
    setTimeout(() => reconnectTry(g), RETRY_EVERY_MS);
  }
  function giveUp(why) {
    if (!rc) return;
    const r = rc;
    rc = null;
    netNote('drop', `gave up reconnecting after ${Math.round((performance.now() - r.t0) / 1000)} s (${why})`);
    sentHome(why === 'timeout' || isDrop(why) ? 'timeout' : why);
  }
  function reconnectTry(gen) {
    if (!rc || rc.gen !== gen || role !== 'guest' || guestSess) return;
    const t = performance.now();
    if (t > rc.until) { giveUp('timeout'); return; }
    const hostGone = rc.noHost >= NO_HOST_TRIES;
    if (hostGone) {
      const next = successorOf(rc.roster, [rc.oldHost]);
      if (!next || next.id === rc.id) { becomeHost(); return; }
      rc.nextName = next.name;
      nui.banner(`Moving the game to ${next.name}...`);   // draft
    }
    const code = hostGone ? (rc.base ? handoffCode(rc.base, rc.epoch + 1) : null) : (guestCode || (rc.base ? (rc.epoch ? handoffCode(rc.base, rc.epoch) : rc.base) : null));
    if (!code) { giveUp('timeout'); return; }
    rc.tries++;
    const c = guestCharId != null ? ui.store.get(guestCharId) : null;
    const again = (why) => { if (rc && rc.gen === gen) { if (why === 'no_room') rc.noHost++; netNote('retry', `try ${rc.tries} to ${code}: ${why}`); reconnectFailed(why); } };
    if (devNet.offlineUntil > t) { setTimeout(() => again('broker_unreachable'), 600); return; }
    const api = { status: () => {}, close: () => {}, get open() { return false; } };
    joinRoom({ signal: signalFor(kind, code), code, iceServers, timeoutMs: 6000 }).then((link) => {
      if (!rc || rc.gen !== gen || guestSess) { link.close('left'); return; }
      rc.trying = startGuest(link, c, api, false, code, { id: rc.id, key: rc.key });
    }, (e) => again((e && e.message) || 'no_room'));
  }
  /** A reconnect try got in: the same hero (resume) or, with a next host that had no world, a new one. */
  function reconnected(sess, w, code) {
    const r = rc;
    rc = null;
    guestSess = sess; role = 'guest'; guestPid = w.id; guestLast = sess.lastSave; guestHost = w.host || guestHost; guestCode = code;
    if (w.id !== r.id) { ui.attach(w.id); if (secondHooks.setHero) secondHooks.setHero(w.id); }
    nui.banner(null); guestBar();
    const secs = Math.round((performance.now() - r.t0) / 1000);
    netNote('resume', `${w.resume ? 'reconnected' : 'rejoined as new'} to ${code} after ${secs} s (hero ${w.id}${w.id !== r.id ? `, was ${r.id}` : ''})`);
    say(r.noHost >= NO_HOST_TRIES ? `You are in ${guestHost}'s game now.` : 'Reconnected.');   // drafts
  }
  /** This tab is the next host: adopt the old host's world (or play on in this tab's own world), then host the next room. */
  async function becomeHost() {
    const r = rc;
    if (!r) return;
    r.gen = ++rcGen;                     // no more tries
    const c = guestCharId != null ? ui.store.get(guestCharId) : null;
    if (!c) { rc = null; giveUp('timeout'); return; }
    let adopted = false;
    const hs = r.hs;
    if (hs && adoptWorld) {
      try {
        const json = await unpackWorld(hs.w);
        adopted = !!(json && adoptWorld(json, hs.host));
      } catch (e) { console.warn('[net] adopt failed', e); adopted = false; }
    }
    rc = null;
    nui.banner(null);
    if (guestSess) { const s = guestSess; guestSess = null; s.close('left'); }
    role = null;
    talk.stop();
    const expect = [];
    if (adopted) for (const [id, key] of Object.entries(hs.keys || {})) {
      const pid = Number(id);
      if (pid === r.id || pid === hs.host) continue;
      expect.push({ id: pid, key, name: (hs.names || {})[id], order: (hs.order || {})[id] });
    }
    if (!adopted) {
      // no world from the old host: this tab's own world, the hero from its save (where it last stood)
      endedGuestId = ui.playerId; guestPid = null; guestLast = null;
      ui.act.logout();
      ui.act.enter(c.id);
    }
    guestCode = null;
    hostGame(c, { party: adopted ? hs.party : null, expect, base: r.base, epoch: (r.epoch | 0) + 1, quiet: true });
    netNote('handoff', `now hosting (${adopted ? `adopted the world from tick ${hs.tick}` : 'no world from the old host: own world'}; ${expect.length} friends expected)`);
    say(adopted ? `${r.host} left. You are hosting now; your friends are coming back in.` : `${r.host} left. You play on in your own world; your friends are coming back in.`);   // drafts
    ui.notify('You are the host now.', 4);   // draft
  }

  // ---------------------------------------------------------------- chat (both sides)
  function openChat(prefill = '') {
    if (!role) return;
    talk.openChat(prefill);              // wave 8 talk: /w, /r, /mute, the emotes and plain party lines (src/net/talk_coop.js)
  }
  window.addEventListener('keydown', (ev) => {
    if (!role || (ui.mode !== 'game' && ui.mode !== 'watch') || nui.chatOpen || nui.panelOpen) return;
    if (ev.code === 'Enter' || ev.code === 'NumpadEnter') { ev.preventDefault(); openChat(); }
  }, true);

  // ---------------------------------------------------------------- a host in a background tab
  let pump = null, worker = null;
  function startPump() {
    if (!pump || worker || role !== 'host') return;
    pump.loop.stop();
    let last = performance.now(), acc = 0;
    try {
      worker = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 50);'], { type: 'text/javascript' })));
    } catch { worker = null; pump.loop.start(); return; }
    worker.onmessage = () => {
      const t = performance.now();
      acc += Math.min(1000, t - last); last = t;
      let n = 0;
      while (acc >= 50 && n < 10) { pump.tick(); acc -= 50; n++; }
      if (acc >= 50) acc = 0;
    };
  }
  function stopPump() {
    if (!worker) return;
    worker.terminate(); worker = null;
    if (pump) pump.loop.start();
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') startPump(); else stopPump(); });

  let onCommand = null, onJoin = null;
  return {
    get role() { return role; },
    get isGuest() { return role === 'guest' || second.isPhone; },   // wave 9 second: the phone plays back like a guest
    get isHost() { return role === 'host'; },
    riddleOffer(code) { if (role === 'guest' && guestSess && guestSess.riddleOffer) guestSess.riddleOffer(code); },   // wave 9 riddles
    get roomCode() { return roomCode; },
    get roomState() { return roomState; },
    get kind() { return kind; },
    get watchId() { return drop.follow; },
    talk,                               // wave 8 talk (drivers and tests)
    get watching() { return drop.watching; },
    sysLog,
    ui: nui,
    setBuild(v) {
      build = v || null;
      if (invited) { const c = invited; invited = null; drop.dropIn(c); }   // a #join link: after the build is known
      else second.boot();                // wave 9 second: a #pair link makes this tab the phone screen
      // a link opened in a tab that already has the game (the page does not reload): the same, from the title or hero list
      window.addEventListener('hashchange', () => { const c = readInvite(window.location); if (c && !role && ui.mode !== 'game') drop.dropIn(c); });
    },
    invite: () => drop.invite(),
    onCommandLogged(fn) { onCommand = fn; },
    onJoinLogged(fn) { onJoin = fn; },
    setPump(p) { pump = p; },
    useNotes(n) { notesNet = n; n.onLeave = (list) => { if (hostSess) hostSess.notes(list); else if (guestSess) guestSess.notes(list); }; },   // wave 9 notes
    hostGame, joinGame, endHosting, openChat,
    takeGuestId() { const id = pendingId; pendingId = null; return id; },
    /** The save of a hero this tab plays in a friend's game (main.js saveState hook), or undefined for a local hero. */
    guestSave(id) { return guestPid != null && id === guestPid ? guestLast : undefined; },
    beforeStep() { if (hostSess) hostSess.beforeStep(); },
    afterStep(events, snap) { if (hostSess) hostSess.afterStep(events, snap); second.frame(snap, events); },   // wave 9 second: frames to a paired phone
    sendCmds(cmds) { if (second.isPhone) second.sendCmds(cmds); else if (guestSess) guestSess.sendCmds(cmds); },   // wave 9 second
    nextFrame() {
      if (second.isPhone) return second.nextFrame();   // wave 9 second: the phone plays back its PC's frames
      const f = guestSess ? guestSess.nextFrame() : null; if (f) { lastSnap = f.snap; second.frame(f.snap, f.events); } return f;   // wave 9 second: a guest PC's phone
    },
    second,                             // wave 9 second (drivers)
    onLogout(id) {
      // (ui.saveProgress ran just before this with the guest save; from here on that id means nothing on this tab)
      if (role === 'guest') {
        const s = guestSess; role = null; guestPid = null; guestLast = null; nui.setBar(null); nui.close(); nui.banner(null);
        if (rc) { rc = null; rcGen++; }   // netfix: Leave while reconnecting
        if (s) s.leave(); return true;
      }
      if (endedGuestId != null && id === endedGuestId) { endedGuestId = null; guestPid = null; guestLast = null; return true; }
      if (role === 'host') endHosting('host_left');
      return false;
    },
    /** The tab is closing: a host sends every friend their hero; a guest says goodbye (its last 5 s save stands). */
    shutdown() {
      if (role === 'host') endHosting('host_left', true);
      else if (role === 'guest' && guestSess) guestSess.close('left');
      second.shutdown();                 // wave 9 second
    },
    /** Drivers and the bandwidth check. */
    stats() {
      return {
        role, roomCode, roomState, kind,
        guests: hostSess ? hostSess.guests : [],
        guest: guestSess ? guestSess.stats : null,
        guestHost,
        guestCharId,
        watching: drop.watching, watchId: drop.follow,
        watchers: hostSess ? hostSess.watching : 0,
        canTalk: guestSess ? guestSess.canTalk : null,   // wave 8 talk
        // netfix
        reconnecting: rc ? { id: rc.id, tries: rc.tries, secs: Math.round((performance.now() - rc.t0) / 1000), hostGone: rc.noHost >= NO_HOST_TRIES, next: rc.nextName || null } : null,
        held: hostSess ? hostSess.held : [],
        roster: hostSess ? hostSess.roster : guestSess && guestSess.roster ? guestSess.roster.list : null,
        room: { ...gameRoom }, guestCode, myId: guestPid,
        hasHandoff: !!(guestSess && guestSess.handoff),
        banner: nui.bannerText,
      };
    },
    netLog,
    /** cloud_live: cloud saves for the save path (main.js wires them to ui.js). All quiet no-ops with the cloud off. */
    cloudSave: {
      get available() { return !!cloudSync; },   // the cloud is on for this page (live site, or ?cloud=1)
      get on() { return !!cloudSync && cloudSavesOn() !== false; },
      saved(charId, char, opts) { if (cloudSync) cloudSync.then((s) => s && s.saved(charId, char, opts)); },
      flush(charId) { if (cloudSync) cloudSync.then((s) => s && s.flush(charId)); },
      status: async (charId) => { const s = cloudSync && (await cloudSync); return s ? s.status(charId) : null; },
      /** this hero's signing key for its backup code (made first if it has none), or null with the cloud off */
      exportKey: async (charId) => { const c = cloud && (await cloud); return c ? c.keys.exportRec(charId) : null; },
      importKey: async (charId, rec) => { const c = cloud && (await cloud); return c ? c.keys.importRec(charId, rec) : false; },
      pull: async (rec) => { const s = cloudSync && (await cloudSync); return s ? s.pull(rec) : { ok: false, why: 'no_cloud' }; },
      get pushes() { return cloudSync ? cloudSync.then((s) => (s ? s.pushes : 0)) : Promise.resolve(0); },
    },
    /** netfix, drivers only (?dev=1): drop this guest's link, freeze it silently, cut its network, corrupt its view. */
    dev: devOn ? {
      dropLink() { if (guestSess) { guestSess.close('disconnected'); return true; } return false; },
      freeze() { if (guestSess) { guestSess.devFreeze(); return true; } return false; },
      offline(ms) { devNet.offlineUntil = performance.now() + ms; },
      corrupt() { return guestSess ? guestSess.devCorrupt() : null; },
      handoffNow() { return hostSess ? hostSess.handoffNow() : false; },
    } : null,
  };
}
