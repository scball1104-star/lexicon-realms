# Online co-op (NET)

Built 2026-11-22. Up to 4 friends play together: one hosts in their browser, the others join with a short room code.
No game server of ours. For Scott and his friends, not a public release.

## How friends connect

**Invite link (the quickest way, wave 8)**

1. The host presses **Host a game** (or, already in the world alone, Options then **Invite a friend**), then **Copy
   invite link** (on a phone, **Share** opens the share sheet). The bar's **Invite** button copies or shares it again.
2. They send it by any message. The friend taps it: the game opens on a join screen, already connected and watching
   the host's world behind it. They tap one of their saved heroes, or **Make hero and join** (a class and a name are
   filled in), and their hero stands beside the host's. Or **Just watch**: no hero, the camera follows the host; the
   bar's **Play** picks a hero later.
3. The link is the page address and the room code after a `#` (for example `.../index.html#join=BYV57`), nothing else:
   no name, hero, save or device detail. The part after `#` never reaches the web server. Anyone with the link can join
   while the host is hosting, exactly as with the code; a new Host a game makes a new code, so old links stop working.

**Room code**

1. The host opens Lexicon Realms, picks a hero on Choose your hero and presses **Host a game**. Their hero enters the
   world and a panel shows a 5-letter room code (for example `BYV57`). They press Play and keep the tab open.
2. Each friend opens Lexicon Realms on their own PC or phone, picks their own hero, presses **Join a game**, types the
   code and presses Join. A second or two later they stand beside the host.
3. Everyone plays. Enter (or the Chat button) opens a chat line. Party frames show friends' health; names float over
   their heads; the top bar (on a phone, under the party frames) shows the room, the player count, Chat and Leave.
4. A friend presses **Leave** to go back to their character list. The host presses **Leave game** (twice when friends
   are in) to send everyone home and keep playing alone.

**Join codes (when room codes do not work)**

1. The friend presses Join a game, opens "Use join codes", presses **Make my join code**, copies it and sends it to
   the host by any text message.
2. The host presses the Room button on the bar, opens "A friend sent you a join code", pastes it, presses **Make reply
   code**, copies the reply and sends it back.
3. The friend pastes the reply and presses Connect. Each code is about 570 characters.

Nothing to set up. No accounts, no downloads, nothing for the owner to configure.

## Signalling: how two browsers find each other

WebRTC data channels run browser to browser, but the two sides must first swap one "offer" and one "answer" (SDP text
with ICE candidates, which include IP addresses). Options weighed:

| Option | Verdict |
|---|---|
| a. Copy-paste codes | Built. Zero services, always works when the networks allow a direct connection. Clunky (two texts per friend). |
| b1. PeerJS cloud broker (0.peerjs.com), spoken directly without the PeerJS library | Tried 2026-11-22, not used: it accepts the connection and replies OPEN, then closes the socket as soon as an OFFER is sent (seen from Node and from Chrome, with our own ids and with server-issued ids). |
| b2. Free public MQTT brokers over secure WebSocket (HiveMQ `broker.hivemq.com:8884`, EMQX `broker.emqx.io:8084`) | **Built, the default.** No account, no library: MQTT 3.1.1 is spoken directly (about 60 lines in `src/net/transport.js`). Both brokers are used at once, so one being down does not matter. |
| b3. A Cloudflare Worker / Durable Object of our own | Built and live since 2026-11-28 (server/README.md) for the lobby, ICE and cloud saves. Room-code signalling still goes over the public brokers; the Worker is the fallback if they ever go away. |
| c. STUN | Google's public STUN (`stun.l.google.com:19302`), normal practice, no account. |
| c. TURN (relay for strict networks) | Not used: it costs money or needs an account. Known limit, below. |

**What passes through the MQTT brokers:** only the offer and answer for each join (a few KB), plus random ids. The
topic is a SHA-256 hash of the room code, and every message is AES-GCM encrypted with a key derived from the room code
(PBKDF2, 100,000 rounds), so the broker, or anyone watching its public feed, sees ciphertext on a meaningless topic. No
names, heroes, saves, chat or game data ever go through a broker; all of that goes peer to peer over the WebRTC data
channel, which WebRTC encrypts (DTLS). Google STUN sees each player's public IP address, as any STUN does.

The public brokers are free test services with no promise of uptime. If both are down, the host panel says room codes
are not working and opens the join-code box; the joining side says the same.

Swappable: `src/net/transport.js` defines a Signal (`open(id)`, `send(dst, msg)`, `on('message')`, `close()`).
`signalFor(kind, code)` picks MQTT (default), `local` (BroadcastChannel, two tabs on one PC) or `relay` (the test
driver carries messages). `?net=local` or `?net=relay` in the link selects them; `?stun=0` turns STUN off.

No library was added. Everything is browser-native (RTCPeerConnection, WebSocket, WebCrypto, CompressionStream).

## Game model

- **Host-authoritative.** The host's tab runs the one sim (`src/sim/`), at 20 Hz as always. Guests do not run the sim.
- **Guests send commands**: the same command objects local input and menus make (`{ t: 'move' }`, `cast`, `equip`,
  `quest_accept`, ...), batched per tick with a sequence number. The host queues them into the world like its own.
  The only command a guest may not send is one that touches the host's device-wide Shared chest tab.
- **Host sends frames** every tick (20 Hz) to each guest (`src/net/frames.js`): entities new to the guest's view in
  full, then only the changed fields of the ones it has; the guest's own HUD block when it changes; projectiles; and
  this tick's events the guest may see. Positions travel as whole sixteenths of a pixel. The guest's own hero is sent in
  full; friends are trimmed (no bags, quests, talents); foes only within 60 tiles; another hero's private lines (their
  XP, loot, vendor, quest log) never reach other guests.
- **Guest playback**: frames rebuild a normal snapshot, so the renderer, HUD and menus run unchanged. The game loop takes
  one frame per tick and the renderer interpolates as it does solo. Two or more frames behind, it jumps to the newest
  and keeps every event.
- **Heroes**: a guest sends its stored hero (the same save the select screen keeps) on join. The host checks the name
  and class, places it beside the host's hero and adds it with the existing `addPlayer` path (logged in `joins`, with
  `party`). Every 5 s, and on leaving, the host sends back the guest's hero as a save; the guest stores it on its own
  device. So progress is kept even if the host drops (at most 5 s lost), and the host's world stays the host's.
- **Party**: everyone in the room is one party: `e.party` on each player, set by `addPlayer({ party })` and
  `world.setParty(id, party)` (a logged system action). The party id is the host's hero id. A kill is shared with every
  party member who is alive and anywhere in the foe's zone (BACKLOG 200 and 201; until 2026-12-17 only within 40 tiles,
  `PARTY_SHARE_PX`): each gets their own kill XP (for their level, cut by the party split 2 = 60%, 3 = 45%, 4 = 35%) and
  their own loot roll (personal loot: nothing split). A dead member gets neither. Quest kill credit (partyfix): every
  party member with that quest anywhere in the foe's zone, alive or dead; their chat says whose kill counted. Quest
  USE goals (partyuse, BACKLOG 187: a quest node, a relit lamp, an inked survey mark) count the same way: every member
  in the user's zone whose quest still needs it gets the item, with a line naming the user. The tagger rule is
  unchanged.
- **Dungeons** (being built on main with "own copy per party"): key the copy on `e.party`. Solo heroes have no `party`
  field at all, so solo state, hashes and saves are unchanged; a dungeon can treat a hero without a party as a party
  of one.
- **Chat**: Enter (or Chat) opens a text line; the host relays each line to everyone. "<name> joined the party." and
  "<name> left." lines appear for everyone. Wave 8 added whispers, bubbles, the Say sheet, mute, remove and lock: see "Talk" below.
- **Version check**: host and guests must run the same build (`version.json`); a guest on another build is told to
  reload. The game does not auto-reload mid co-op game.

## Measured (qa/integrate/coop.py, localhost, 4 players, 2026-11-22)

| What | Result |
|---|---|
| Host to each guest | about 7.3 KiB/s while the host walks and a guest fights (about 60 kbit/s); idle is less |
| Guest to host | under 0.1 KiB/s (commands and a ping every 2 s) |
| Guest key press to own hero drawn moving | median 95 to 143 ms over runs (host's own: 30 to 47 ms) |
| Guest command to the host's frame confirming it | median 30 to 62 ms |
| Room code to joined, live through the public brokers with STUN | about 2 s (room opens in under 1 s) |
| Wrong room code | "No game found" after 12 s |

The guest's extra delay is one trip to the host and back plus up to one tick on each side. Over the internet add the
real round trip between the two homes (typically 20 to 80 ms in one country).

## Known limits

- **Strict networks.** With STUN only (no TURN relay), two players behind strict NATs (some phone carriers, some
  offices, some campus networks) cannot connect directly. The join then fails with "could not connect"; trying a
  phone hotspot often helps. Fixing this for good needs a TURN service (paid, or an account).
- **Host leaving moves the game** (netfix, 2026-11-28; see "Drops, hand-off and desync" below). If the host ends the
  game or closes the tab, the first friend who joined hosts on in the same world and the others come back in. Only when
  that fails (no friend left, or the next host cannot be reached for 2 minutes) do guests get "Lost the connection to
  the host" with a Play on solo button; their hero keeps everything up to the last 5 s save.
- **Host in a background tab** keeps ticking (a Web Worker timer replaces the paused animation loop). A **phone host**
  is a poor host: iPhone and Android suspend a background browser tab, which freezes the world for everyone.
- **Guest phone in the background**: the phone stops answering; the host holds the hero for 2.5 minutes and the phone,
  once awake, reconnects by itself (netfix). Longer than that, the host removes the hero (saved as of the last 5 s save).
- **The world is the host's.** Night, respawns, the bounty boards' day and the Lantern Chest's Shared tab are the host's.
  Guests cannot use the host's Shared tab; their own hero tab of the chest travels with their hero.
- **Trust.** The host trusts each friend's hero data (no anti-cheat). Fine for friends; not for strangers.
- **Room code clash** on the public brokers is possible in theory (28 million codes); a clash would show as the wrong
  host answering.
- **Wrong-code wait**: there is no "no such room" reply on MQTT, so a wrong code waits 12 s.

## Drops, hand-off and desync (netfix, 2026-11-28)

Code: `src/net/resilience.js` (the numbers, `successorOf`, `handoffCode`, `packWorld`, `swappableWorld`), `session.js`
(hold, resume, roster, the world for the next host, the checksum check), `frames.js` (`checksum`, `viewChecksum`,
`compareChecksum`, full frames), `coop.js` (the guest's reconnect loop, `becomeHost`), `main.js` (`adoptWorld`).

- **Reconnect.** Every player gets a resume key in its welcome (`rk`). A link that closes without a goodbye (a wifi
  blip, a sleeping tab, a phone screen lock, 8 s of silence from the host, 45 s from the guest) is a drop: the host
  keeps the hero in the world, standing still, for `RECONNECT_HOLD_MS` (2.5 min), and tells everyone "<name> lost the
  connection. Their hero waits here for them." The guest keeps its last frame on screen with a "Reconnecting..." banner
  and dials the same room code every 2.5 s for `GUEST_RETRY_MS` (2 min 20 s) with `hello.resume = { id, key }`. The
  host matches the key, swaps the link (an old link it had not noticed die is let go), sends a full frame and says
  "<name> is back." The hero never left, so dungeon copies and the dflow seat rule see it present throughout; after the
  hold runs out the hero is removed and the seat rule's own 5 minutes start then. A wrong or unknown key joins as a new
  hero (the saved one). Copy-paste joins have no code to dial again, so they cannot reconnect by themselves.
- **Host hand-off.** The host sends everyone a roster (hero id, name, join order, connected) and the room code chain
  (`base`, `epoch`). The next host is the lowest join order still connected (`successorOf`), which every friend works
  out the same way. Only that friend gets the world (`world.serialize()`, deflated, about 50 KB for the whole map) every
  10 s and at once when the next host changes, with every friend's resume key. When the host leaves on purpose (End
  game, or closing the tab) its goodbye carries `handoff:1`; Leave game sends the world as it is that moment first (a
  closing tab cannot wait for it, so the 10 s copy is used). When the host just vanishes, a friend counts it gone after
  two "no game found" answers in a row while the room-code service itself answers (about 15 s). The next host restores
  the world (`restoreWorld`, the same path replays use), removes the old host's hero, keeps the party id, uses its own
  device's Shared chest tab, and opens `handoffCode(base, epoch + 1)` holding every friend's hero for their resume. The
  others dial that code with their old key and come back as the same heroes. Hand-off repeats: the new host picks and
  feeds its own next host.
- **Hand-off fallback.** A next host with no world from the old host (it joined in the last moment, or its copy was
  lost) plays on in its own tab's world from its saved hero; the others join it as new arrivals with their saved heroes.
  When nobody can host, each guest gets "Lost the connection to the host" with Play on solo (the hero enters this
  device's own world at once, everything kept up to the last save).
- **What a hand-off loses.** Up to 10 s of world (foes, loot on the ground, positions) when the host vanished or closed
  its tab, plus the seconds of the hand-off itself; nothing of it on Leave game. A friend's own save can be a few seconds
  ahead of the adopted world; the new host's first save brings it back in line. The old host, if its tab actually lived
  on (it lost only its own network) keeps its own world and hosts it alone once its friends are gone: two worlds, each
  with its own copy of the heroes that were in it (the friends' devices keep whichever they play last).
- **Desync detector.** Every 10 s (`CHECK_EVERY_TICKS`) a frame carries `ck`: hashes of what that guest should hold
  (each entity field, each entity, the HUD block, the projectiles). The guest hashes its own frame state the same way
  (field order does not matter). On a mismatch it logs the tick, the entity ids and the field names to the console
  (`[net] desync at tick ...`) and to the dev panel (`?dev=1`, bottom right), and asks for a full frame (`resync`); the
  host forgets what it sent that guest and the next frame (`r:1`) rebuilds the view from scratch. Guests do not run
  the sim, so "desync" here means the guest's rebuilt view drifted from the host's world (a lost or misapplied delta),
  not two sims disagreeing.
- **Hooks for another backend** (`src/net/cloud.js`, the backend lane): `transport.js` `setExtraIce(list)` adds ICE
  servers (a TURN relay) to every connection and `registerSignal(kind, factory)` adds a signal kind (`?net=<kind>`).
  Register both before `createCoop` runs. Reconnect and hand-off only need `signalFor(kind, code)` to reach a room by
  its code, so they work over any signal.
- **Tested** (`qa/tests/netfix.test.mjs`, `qa/integrate/coop_netfix.py`): all on one PC over localhost. Real separate
  networks (two homes, carrier NAT, a phone moving from wifi to mobile data) are not tested; a phone whose new network
  needs TURN cannot get back in with STUN only, the same as joining.

## Invite links and watching (wave 8, 2026-11-24)

No new service: the link carries the room code, and the guest's page uses the same room-code path (the MQTT brokers,
or `?net=local|relay` in tests) to reach the host. Opening a link first joins as a **watcher** (`hello { watch: 1 }`,
no hero): the host sends frames that follow its own hero, with every hero trimmed, no HUD block and only public events
(nothing from the host's bags, quest log, XP or loot). The join screen sits over that live view. Picking a hero sends
`play { hero }` on the same data channel; the host adds the hero beside its own (the normal join path) and sends a
second welcome. A full game answers `nope` and the friend keeps watching. Up to 4 watchers besides the 4 players; a
watcher costs about what a friend does. Watchers can chat (as "A watcher"). The host's bar shows "2 of 4, 1 watching".

Measured with `qa/integrate/dropin.py` (2026-11-24, headless browsers on one PC, relay signalling, real WebRTC; taps are
every click, tap and key from "host on Choose your hero" to "friend's hero beside the host's", plus 1 for opening the
game or the link; seconds are the median of 3 driven runs, page load and connect included, no human reading or typing):

| Path | Room code (before) | Invite link (after) |
|---|---|---|
| Friend with a hero, desktop | 11 taps (host 2, friend 9: 5 of them the code), 3.9 s | 5 taps (host 3, friend 2), 4.1 s |
| Friend with a hero, phone | 12 taps (host 2, friend 10), 4.8 s | 5 taps (host 3, friend 2), 4.1 s |
| New friend, no hero yet | 20 taps (friend 18: make a hero, it walks in alone, Menu, Character select, Join, code), 5.5 s | 5 taps, 3.7 s (phone 3.5 s) |
| Outside the game | host reads out or texts a 5-letter code, friend types it | host pastes the link (or Share), friend taps it |
| Watch on a phone | not possible | 2 taps (open the link, Just watch); 2 more to play |

The machine seconds are about the same both ways: page load and the connection dominate. The saving is the human part,
reading and typing the code and the new friend's detour through the world, which a driven run does not time.

## Talk (wave 8, 2026-11-24)

Scott: "Set up for players to be able to converse with each too." Brief and stills: D:/LQOnline/wave8/talk/BRIEF.md.
Built with Scott's answers: watchers read but do not talk until the host lets them; no voice chat.

- **Chat window** (in a co-op game only; solo keeps today's log): tabs All, Party, Whispers (with an unread count) and
  Combat, a time on every talk line, the mouse wheel scrolls it. A phone shows the newest 3 lines (the left thumb walks
  there, so it lets taps through); the Say sheet's Chat log button opens the whole log.
- **Speech bubbles** over the speaker's head in 2D and 3D, under the HUD, 2 lines at most, 4 to 9 s, stacked so they
  never overlap. A muted friend has none.
- **Typing**: Enter or Chat (desktop). The line shows who it goes to (Party, or To <name>) and a 140 count. `/w Name`
  whispers, `/r` replies, `/p` goes back to party, `/mute Name`, `/unmute Name`, `/help`, and the emotes.
- **Phone**: the bar's Chat button opens the Say sheet: Hello!, Follow me, Wait for me, Ready?, On my way, Thanks!,
  Help!, Good fight, a tap each, no keyboard; then Type, Emotes, Chat log, Close.
- **A friend's card**: long press their party frame (phone) or right click it (desktop): Whisper, Mute, and for the
  host Remove from game (tap twice).
- **Whispers** go only to the two people in them, but a whisper between two guests passes through the host's tab
  (guests connect only to the host). The game says so in plain words the first time you whisper, and on the host panel.
- **Mute** is on this device only (the names are kept in this browser); the other player is not told.
- **Remove from game** (host): the friend goes home with their hero saved; that hero name is refused until the host ends
  the game. **Lock the game** (host panel) refuses anyone new, players and watchers. A new Host a game makes a new code.
- **Watchers** read the chat. The host lets them talk with one tap (the bar's Let watchers talk, shown while someone
  watches, or the host panel).
- **Flood guard**: the host passes on at most 5 lines in 10 s from each guest, then says "Slow down" once.
- **History** is memory only (the last 200 lines); nothing is written anywhere. Chat never goes through a broker.
- **No voice chat** (Scott, 2026-11-24).

## Lantern notes (wave 9, 2026-11-25)
A short note left at a lantern for friends who play later, written only with words from the game's own list (no typing).
There is no server, so a note reaches a friend who was not online in one of two ways: **a link** (`#note=...`, the note's
ids after the #, which never reaches the web server; the friend taps it and the note waits on that lantern in their own
game) or **the swap when friends next play together** (`{ t:'notes' }` over the data channel). A game sends only notes its
own hero wrote and never passes on notes it was given; watchers get none. Each side checks every word on arrival. There is
no host-save route and no file. Model: src/net/notes.js; wiring: src/ui/notes_wire.js; drawing: src/ui/notes_ui.js.

## Phone as a second screen (wave 9, 2026-11-25)

Scott approved the brief (D:/LQOnline/wave9/second/BRIEF.md) with its recommendations. A player pairs their own phone to
their own PC game, solo, hosting or as a guest; the phone shows that hero's Map, Bags (Character and Bags), Quests and
Chat while the PC keeps the whole screen for the world.

- **Pairing**: Options, **Use my phone**. The PC opens a small room of its own (a fresh room code on the same free
  signalling) and shows `<this page>#pair=CODE.KEY` as a QR code (src/net/qr.js, our own encoder, no library) and as
  text with Copy link. KEY is 16 letters from WebCrypto. The phone's camera opens the link; the PC asks **Allow / No**.
- **What the brokers see**: only what any room code sends: the hashed topic and the offer / answer encrypted with the
  room code. The KEY never goes there: it is in the link (after the #, so never sent to the web server either), then
  once over the data channel (DTLS) in the phone's hello. It works once and for 2 minutes. After Allow the phone gets a
  resume token (memory on the PC, the phone's tab only) and comes back by itself after sleeping (three tries) while
  the PC game is open.
- **Who else could pair**: an invite link or room code gives a watcher or a player, never the phone view. Someone who
  sees the QR in its 2 minutes reaches the Allow ask and nothing more. One phone at a time. A guest's phone pairs to the
  guest's own PC (its own room), so the host never sees it.
- **The phone may** equip, unequip, use an item, sort and move bags, share a quest, arrange the bar (the PC applies only
  these, `phoneCommandOk`), pick the quest the PC's arrow points at and hide tracker rows, and chat (in co-op: a party
  line or a whisper said by the PC's hero; no emotes). **Nothing else**: moving, casting, targeting, npcs, buying and
  selling, the Lantern Chest, trade, talents, professions, mounts, word doors, abandoning a quest and Settings stay on
  the PC.
- **The phone** never adds a hero (the world, party, saves and replays are unchanged), steps no world, draws no world
  (2D, covered by the tabs), makes no sound and stores nothing but the resume token in that tab. Frames: 5 a second,
  only foes beside the hero. The PC shows a **Phone** chip left of the minimap (click twice: Unpair phone).
- **Not tested on a real phone camera yet**: Scott's real phone scan is the first test after it ships (the link as text
  always works). `qa/tests/second.test.mjs` checks the QR maths against the standard's known values;
  `qa/integrate/second.py` pairs a PC and phones (844x390 and 667x375) over real WebRTC with the relay signal.

## Cloud backend (cloud_live, 2026-11-28)
- **What.** The small Worker in `server/` (server/README.md), live at
  `https://lexicon-realms-backend.lexiconrealms.workers.dev`. `src/net/cloud.js` is the client; `coop.js` imports it
  on demand while the cloud is on (`CLOUD_ON_BY_DEFAULT`; `?cloud=1` on, `?cloud=0` off; `?cloudurl=` a backend on this
  machine). Off, the game is exactly as before.
- **Cloud saves.** After each local hero save (`ui.saveHero`, the hook `heroSaved` in `main.js`), `coop.cloudSave`
  pushes a signed copy without waiting: at most once a minute per hero, and at once on a zone change and at logout
  (`heroLeft`). Failures are only noted (the Cloud line on Back up hero says when it last reached the server). Settings,
  Cloud saves (default On) stops the pushes. The cloud never changes a hero on this device by itself.
- **Backup codes carry the key.** Back up hero puts the hero's signing key in the code (payload f 2, still an `LR1-`
  code, so an older game reads it and ignores the key; f 1 codes still restore). Restoring such a code on a new device
  looks for a newer cloud save of the same hero and offers "Use the cloud save"; the restored hero then keeps
  cloud-saving under the same hero key. A renamed copy does not take the key (it is another hero).
- **Lobby.** A host's room code is registered while it hosts (refreshed every 60 s) and removed when hosting ends.
  Join asks the lobby first: an unlisted code shows "No game found" at once, but the room-code brokers are still asked,
  so a host with the cloud off (never listed) is still found.
- **TURN.** `/ice` is STUN only until Scott creates a Cloudflare TURN key (server/README.md, Deploy step 6).
- **Tested:** `qa/tests/cloud.test.mjs`, `qa/tests/cloud_live.test.mjs` (Node stand-in), `qa/integrate/cloud_live.py`
  (the real Worker), `qa/integrate/coop_cloud.py` (four browsers against the real Worker, desktop and phone).

## Files

- `src/net/transport.js`: data channel link (chunking, close detection), offer / answer, copy-paste codes, the MQTT,
  local and relay signals, `hostRoom` / `joinRoom`.
- `src/net/session.js`: the protocol (hello, welcome, cmd, f, save, chat, sys, ping, refuse, bye), host and guest.
- `src/net/frames.js`: per-guest delta frames and the guest's rebuild (pure, node-tested).
- `src/net/coop.js`: lobby flows and what `main.js` calls each tick.
- `src/net/cloud.js` (client: ICE, lobby, signed cloud saves, the save path), `server/` (the Worker): cloud_live.
- `src/net/netui.js`: the HTML panels, the in-game bar and the chat line (`data-overlay`; `ui.js` ignores input inside).
- `src/net/talk.js` (the talk model), `src/net/talk_coop.js` (wiring), `src/ui/chat_ui.js` (drawing): talk (wave 8).
- `src/net/second.js` (pairing, the PC and phone ends), `src/net/second_coop.js` (rooms, panels), `src/net/qr.js`,
  `src/ui/second_ui.js` (phone tabs, PC chip and panels): the phone as a second screen (wave 9).
- `src/net/resilience.js`: reconnect and hand-off numbers and helpers (netfix); `qa/tests/netfix.test.mjs`,
  `qa/integrate/coop_netfix.py`.
- `src/net/dropin.js`: invite links (`inviteLink`, `readInvite`), share or copy, the join screen for a link (wave 8).
- `src/sim/world.js`, `src/sim/progression.js`, `src/sim/constants.js`: party id, `setParty`, kill sharing.
- `src/main.js`: guest playback in `tick()`, host hooks around `world.step()`, name plates, save hooks.
- `src/ui/ui.js`, `src/ui/title.js`, `src/ui/uivm.js`, `src/core/viewmodel.js`: Host / Join buttons, party frames,
  name plates, `ui.saveHero`, overlay input guard.
- Tests: `qa/tests/coop.test.mjs` (kill sharing, setParty, frames), `qa/integrate/coop.py` (browsers; `--live` for the
  real brokers), `qa/tests/dropin.test.mjs` and `qa/integrate/dropin.py` (invite links, watching, taps and seconds).
