// Lexicon Realms: wires sim, render, input, HUD, audio. The only module that knows about all of them.
//
// URL options (dev): ?seed=123  ?zoom=1|1.5|2  ?zone=valley&x=5&y=33 (start spot, tiles)  ?paused=1 (no loop; drivers step)
//   With none of those, the game opens on the title screen (character select / creation). Any of them, or ?skiptitle=1,
//   skips the title and plays a default Warden (qa/shot.py keeps working unchanged).
//   ?name=Ann&cls=scribe&look=1 picks that default hero. ?uidemo=normal|worst fills the HUD's placeholder data
//   (quests, bags, party) for screenshots. ?touch=1|0 forces the phone HUD on or off.
//   View: ?tod=0..1 (freeze the time of day), ?weather=clear|rain|leaves|pollen, ?fx=low|high (overrides the option).
//   DEV ONLY: ?dev=1 adds window.__realms.dev (xp, level, gold) for drivers. Never linked from the game.
//   Online co-op (docs/NET.md): ?net=local|relay picks the signalling (default: the free room-code broker), ?stun=0 no STUN.
//
// Headless drivers (qa/shot.py, qa/ui/ui_shots.py, qa/integrate/) use window.__realms: press/release keys, inject
// intents, step ticks, read snapshots; window.__realms.ui is the UI controller.
import { bagAdd } from './sim/loot.js';
import { heldEquip } from './sim/hands.js';
import { createWorld, restoreWorld, TICK_HZ } from './sim/index.js';
import { swappableWorld } from './net/resilience.js';   // netfix: the next host adopts the old host's world (docs/NET.md)
import { markOpenedCaches } from './net/frames.js';   // chestsync: the open-cache flag on a copy, never the guest's frame state
import { buildContent } from './data/maps/index.js';
import { placeAt } from './data/maps/compose.js';
import { loadAssets, MANIFEST } from './core/assets.js';
import { createLoop } from './core/loop.js';
import { createBus } from './core/bus.js';
import { buildViewModel } from './core/viewmodel.js';
import { BitmapFont } from './core/font.js';
import { createRenderer } from './render/renderer.js';
import { createInput } from './input/input.js';
import { createTouch, isTouchDevice } from './input/touch.js';
import { attachHorizonInput } from './input/horizon_input.js';   // wave 5b: the optional horizon camera
import { createZoomCtl, LEVELS as ZOOMS } from './input/zoom_ctl.js';   // BACKLOG 194: wheel, pinch and +/- zoom, eased
import { attachPinchZoom } from './input/pinch_zoom.js';   // BACKLOG 194: two-finger zoom of the default camera
import { createHorizonCam } from './render3d/horizon_cam.js';
import { dayFraction } from './render/daycycle.js';   // wave 8 photo: the live clock under the Time slider
import { isPlaceZone } from './render/dungeon_plan.js';
import { photoInput } from './ui/photo_rig.js';
import { createUI } from './ui/ui.js';
import { padBar, loadOptions, loadShared, saveShared, SHARED_KEY, SAVE_VERSION } from './ui/save.js';
import { createAudio } from './audio/audio.js';
import { blowDelay, createHeldSounds } from './audio/sfx_table.js';   // hitsound lane: a blow's sound waits for the blade in 3D
import { createLetterNotes } from './ui/letters_ui.js';   // wave 9 music
import { createCoop } from './net/coop.js';
import { createLanternNotes } from './ui/notes_wire.js';   // wave 9 notes: lantern notes
import { createDescentFlow } from './descent/flow.js';   // BACKLOG 219: the Long Descent's run hero and its safe save

import { readRiddle, clearRiddle } from './ui/riddle_book.js';   // wave 9 riddles: a #riddle= link
import { readRiftLink } from './data/rift.js';   // wave 10 drift: a #rift= link
import { createRiddleRules } from './sim/riddle.js';   // wave 9 riddles: the link code's rules for the UI

import { easternDay } from './core/eastern_week.js';   // wave 10 dflow: the one shared Eastern calendar
import { setB2Classes } from './ui/talents2.js';   // wardencall2: ?sworn=1 hands the talents window its class data

const TILE = 16;

async function boot() {
  const q = new URLSearchParams(location.search);
  let titleKeep = null;                 // the welcome screen's square: the view it borrowed (titleView below)
  const canvas = document.getElementById('game');
  // Size the canvas to the VISIBLE viewport (phones: 100vh runs under the browser's bars, so the bottom of the screen
  // was cut off). Safe-area insets (notch, home bar) are measured from a CSS probe so the HUD stays clear of them.
  const safeProbe = document.getElementById('safe');
  const insets = { l: 0, t: 0, r: 0, b: 0 };
  const fit = () => {
    const dpr = window.devicePixelRatio || 1;
    const vv = window.visualViewport;
    const w = Math.round(vv ? vv.width : window.innerWidth), h = Math.round(vv ? vv.height : window.innerHeight);
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    if (safeProbe) {
      const cs = getComputedStyle(safeProbe), px = (k) => Math.round((parseFloat(cs[k]) || 0) * dpr);
      insets.l = px('paddingLeft'); insets.t = px('paddingTop'); insets.r = px('paddingRight'); insets.b = px('paddingBottom');
    }
    window.scrollTo(0, 0);
  };
  fit();
  window.addEventListener('resize', fit);
  window.addEventListener('orientationchange', () => setTimeout(fit, 250));
  if (window.visualViewport) window.visualViewport.addEventListener('resize', fit);

  // the renderer choice comes first: in 3D the 2D renderer's images wait (assets.rest(), load lane 2026-11-28)
  let savedR3d = false;
  try { savedR3d = !!loadOptions(window.localStorage).r3d; } catch { savedR3d = false; }
  const want3d = (q.get('r') === '3d' || (!q.has('r') && savedR3d)) && !/[#&]pair=/.test(location.hash);   // wave 9 second: a phone screen draws no world
  const assets = await loadAssets(MANIFEST, { only3d: want3d });
  let content = buildContent();
  // Under the Water, slice 1 (?underwater=1): the underwater content, rules and zones load only with the flag, and
  // applyUnderwater returns a new content object (buildContent()'s own tables are never touched). Flag off: today's game.
  const UNDERWATER = q.get('underwater') === '1';
  if (UNDERWATER) {
    try {
      const m = await import('./data/underwater_content.js'); content = m.applyUnderwater(content);
      (await import('./ui/prof_ui.js')).addProfRecipes(m.UW_RECIPES);   // slice 2: the Kelp Draught in the Cooking window
    } catch (e) { console.warn('Lexicon Realms: the underwater content did not load', e); }
  }
  // Species, slice 1 (BACKLOG 249, ?species=1): the five peoples. applySpecies returns a new content object with
  // content.species (buildContent()'s own tables are never touched); flag off: today's game (a stored species rides along).
  let speciesData = null;
  if (q.get('species') === '1') { try { speciesData = await import('./data/species.js'); content = speciesData.applySpecies(content); } catch (e) { speciesData = null; console.warn('Lexicon Realms: the species did not load', e); } }
  // Taming, slice 1 (BACKLOG 171, ?tame=1): the Wayfinder's Beast Bond, the Packfriend, a bonded wolf. applyTaming returns a
  // new content object with content.taming (buildContent()'s own tables are never touched); flag off: today's game (a stored
  // companion rides along in the save).
  let tamingData = null;
  if (q.get('tame') === '1') { try { const [d, u] = await Promise.all([import('./data/taming.js'), import('./ui/tame_ui.js')]); tamingData = { ...d, createTameUI: u.createTameUI }; content = tamingData.applyTaming(content); } catch (e) { tamingData = null; console.warn('Lexicon Realms: taming did not load', e); } }
  // Skill link slots, slice 1 (BACKLOG 199, ?links=1): two link slots at 20 and 40. applyLinkSlots returns a new content
  // object with content.linkSlots (buildContent()'s own tables are never touched); flag off: today's game (a stored
  // build.links rides along, never read). In co-op the host's flag rules: the host runs the sim.
  let linksOn = false;
  if (q.get('links') === '1') { try { content = (await import('./data/link_slots.js')).applyLinkSlots(content); await (await import('./ui/progression_lazy.js')).loadLinksUI(); linksOn = true; } catch (e) { console.warn('Lexicon Realms: the link slots did not load', e); } }
  // Epithets (BACKLOG 172, ?calling=1): the Warden's sub-class tree at 40 (src/data/callings.js); off: content unchanged
  let callingOn = false;
  if (q.get('calling') === '1') { try { content = (await import('./data/callings.js')).applyCalling(content); await (await import('./ui/progression_lazy.js')).loadCallingUI(); callingOn = true; } catch (e) { console.warn('Lexicon Realms: the Epithets did not load', e); } }
  // Quest Board (BACKLOG 236, ?questboard=1): a board in each town that posts all its quests, Take all, hand-ins there.
  // applyQuestboard returns a new content object with content.questBoard; flag off: today's game.
  const QUESTBOARD = q.get('questboard') === '1';
  if (QUESTBOARD) { try { const m = await import('./data/questboard_content.js'); content = m.applyQuestboard(content); } catch (e) { console.warn('Lexicon Realms: the quest board did not load', e); } }
  // Sworn Company (wardencall2, ?sworn=1): a third option on the Warden's Oathkeeper tier 3 fork. applySworn returns a new
  // content object (the Warden's class data copied, nothing shared written); the talents window reads it through
  // setB2Classes. Flag off: today's game, and the module is never fetched.
  if (q.get('sworn') === '1') {
    try { const m = await import('./data/sworn_content.js'); content = m.applySworn(content); setB2Classes(content.builds2 && content.builds2.classes); } catch (e) { console.warn('Lexicon Realms: Sworn Company did not load', e); }
  }
  // DEV ONLY (big world piece 1 measurements): ?dev=1&devzone=<id> adds the QA test zone qa/out/bigworld/<id>.js
  // (qa/integrate/make_bigtest.mjs, never shipped) before any hero is made
  if (q.get('dev') === '1' && /^[a-z0-9_]+$/.test(q.get('devzone') || '')) {
    try { const m = await import(`../qa/out/bigworld/${q.get('devzone')}.js`); content.zones[m.default.id] = m.default; } catch (e) { console.warn('devzone', e); }
  }
  const seed = Number(q.get('seed')) || 20261119;
  // the bounty boards' day (BUILDS_2 5.6): this PC's local calendar day, so the boards repost at local midnight; ?day=n pins it
  const bountyDay = () => (q.has('day') ? Number(q.get('day')) | 0 : easternDay(Date.now()));   // wave 10 dflow: the Eastern day, the same on every device
  const world = swappableWorld(createWorld({ seed, content, day: bountyDay() }));   // netfix: world.$swap(next) on a host hand-off
  let playerId = null;                 // created by the title screen (or at once in dev mode, below)
  let descent = null, descentOn = false;   // BACKLOG 219: the Long Descent's run flow (made once the UI and co-op are up)
  const joins = [];                    // [tick, spec]: addPlayer calls, replayable with commandLog (CONTRACTS 2.3)

  // the 3D renderer (src/render3d/, same contract): ?r=3d or ?r=2d in the link wins, else Settings > Graphics (options.r3d).
  // If WebGL fails it falls back to 2D and says so on screen (Scott 2026-11-19: the silent fallback looked like "no update")
  const rOpts = { zones: content.zones, abilities: { ...content.abilities, ...content.mobAbilities }, items: content.items };
  let fell2d = false;
  const renderer = (want3d && await import('./render3d/renderer3d.js').then((m) => m.createRenderer3D(canvas, assets, rOpts))
    .catch((e) => { console.warn('Lexicon Realms: 3D renderer unavailable, using 2D.', e); fell2d = true; return null; })) || (await assets.rest(), createRenderer(canvas, assets, rOpts));
  const input = createInput(window, canvas, { abilities: content.abilities, classes: content.classes });
  const bus = createBus();
  const font = new BitmapFont(assets.json('font'), assets.img('font'), { id: 'main' });
  const view = { zoom: ZOOMS.includes(Number(q.get('zoom'))) ? Number(q.get('zoom')) : 1, fx: 'high' };
  // BACKLOG 194: view.zoom is the SHOWN zoom, eased each frame toward zoomCtl.target (render below). The + and - keys, the
  // wheel over the world and a pinch move the target; Options and the drivers' setZoom jump (zoomTo). Not saved: only the
  // Options choice is, as before. The special cameras keep their own say: no wheel or pinch zoom while the talk camera or
  // the boss intro push-in is on (both read today's distance as their base), nor with the Horizon camera (its own zoom)
  const zoomCtl = createZoomCtl({ zoom: view.zoom });
  let zoomMs = null;
  const zoomTo = (z) => { zoomCtl.set(z); view.zoom = zoomCtl.zoom; };
  const zoomFree = () => !view.cam && !view.talk && !(view.bossCam && view.bossCam.k > 0) && !view.photo;
  function wheelZoom(ev) {
    if (!zoomFree()) return false;
    zoomCtl.wheel(ev, performance.now() / 1000, { steps: !renderer.is3d });
    return true;
  }
  // view overrides from the URL (CONTRACTS 9: view.tod / view.weather / view.fx)
  if (q.has('tod')) { const v = Number(q.get('tod')); if (Number.isFinite(v)) view.tod = ((v % 1) + 1) % 1; }
  if (q.has('weather')) view.weather = q.get('weather');
  const fxOverride = ['low', 'high'].includes(q.get('fx')) ? q.get('fx') : null;
  const letterNotes = createLetterNotes();   // wave 9 music: a toast when a new letter joins the song
  const synthQ = q.get('synth');      // ?synth=0 / 1: the synth switch for QA and the frame budget (Settings otherwise)

  // ---- audio (CONTRACTS 11): music after the first user input (browser rule), zone themes, event sfx
  const audio = createAudio({ base: 'assets/audio/' });
  // one world: music and the HUD's place name follow the area you stand in (render() below), not zone events
  // hitsound lane (backlog 41): in 3D, fx3d.js lands a hero's own weapon blow MELEE_LEAD s after the sim's hit (the swing
  // clip leads it); that blow's 'damage' event reaches audio.js the same time later, so its sound (crit and heavy too)
  // meets the blade. 2D and every other sound: at once. Held on the render clock (the one fx3d.js uses) and flushed in
  // render(); a pause or hidden tab (no frames), leaving the zone, dying, quitting or a replay drops it (sfx_table.js).
  const heldSounds = createHeldSounds();
  let blowRule = null;                 // { lead: MELEE_LEAD, blow: heroBlow } from feel_recipes.js once 3D is on (2D never loads it)
  if (renderer.is3d) import('./render3d/feel_recipes.js').then((m) => { blowRule = { lead: m.MELEE_LEAD, blow: m.heroBlow }; }).catch(() => { blowRule = null; });
  let renderMs = 0;                    // the last drawn frame's clock (fx3d.js holds its impact on the same one)
  let audioFeed = null;
  const audioBus = { on: (type, fn) => { audioFeed = fn; return bus.on(type, (ev) => {
    const me = blowRule && renderer.is3d && renderer.stageOk !== false ? heroEnt() : null;
    const sec = me ? blowDelay(ev, { me: playerId, cls: me.cls, lead: blowRule.lead, blow: blowRule.blow, abilities: content.abilities }) : 0;
    if (sec > 0) heldSounds.hold(ev, sec, renderMs, me.zone); else fn(ev);
  }); } };
  audio.attach(audioBus, { playerId: () => playerId, cls: () => (heroEnt() || {}).cls, zoneMusic: (z) => (content.zones[z] || {}).music, followPlace: true,
    mobFamily: (tpl) => ((content.mobs || {})[tpl] || {}).family || null });
  // drivers and qa/tests/hitsound.test.mjs: what is held, and the rule in force
  const hitsoundProbe = () => ({ held: heldSounds.size, lead: blowRule ? blowRule.lead : 0, renderMs });
  let place = null;                    // placeAt() of the hero's tile, refreshed each frame (HUD place name)
  let musicArea = null;                // the area whose music is playing; null: pick on the next frame
  const unlockAudio = () => audio.unlock();
  for (const t of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(t, unlockAudio, { once: true, capture: true });

  // ---- UI (HUD, menus, title, character creation, npc windows)
  let heroCodes = null;                // heroes lane (BACKLOG 239 part 2, ?accounts=1): the hero code client, once loaded
  const uiCommands = [];               // menu actions -> sim commands, applied on the next tick like input
  const touch = isTouchDevice(window, q);
  input.setTouch(touch);
  let storage = null;
  try { storage = window.localStorage; } catch { storage = null; }
  const ui = await createUI({
    canvas, font, zones: content.zones, zoneNames: content.zoneNames, storage, touch,
    demo: q.get('uidemo') || null,
    hooks: {
      input,
      species: speciesData,   // species slice 1: the People tab and the one-time card (null: flag off)
      taming: tamingData,     // taming slice 1: the ask and name cards, the friend line (null: flag off)
      links: linksOn,         // skill link slots (?links=1): a guest in a host's game without them is told once
      calling: callingOn,     // Epithets (?calling=1): the same, for a guest's Epithet
      getLayout: () => renderer.layout,
      // ccphone (BACKLOG 233): the safe-area insets (device px) the HUD layer does not already keep clear of: the title
      // screens' layer covers the notch strips (view.inset null, render below), so New Character keeps its controls in
      safeInset: () => (view.inset ? null : insets),
      command: (cmd) => uiCommands.push(cmd),
      setZoom: (z) => { if (ZOOMS.includes(z)) zoomTo(z); },
      // BACKLOG 194: the wheel over the world (ui.js onWheel calls this only when nothing under the pointer took it)
      wheelZoom: (ev) => wheelZoom(ev),
      // Settings > Graphics: save, then reload into the other renderer (a ?r= in the link would override it, so drop it)
      setGraphics: () => { ui.saveProgress(); const u = new URL(window.location.href); u.searchParams.delete('r'); window.location.replace(u.toString()); },
      optionsChanged: (o) => { view.fx = fxOverride || o.fx; view.shake = o.shake !== false; view.quality3d = o.quality3d || 'auto'; view.showFps = !!o.fps; audio.setVolumes({ master: 1, music: o.music, sfx: o.sfx }); setCam(o.cam); audio.setSynth(synthQ === '0' ? false : o.synth !== false); },
      enterWorld: (c) => {
        // a hero joining a friend's game: the friend's world made it (coop.js); this tab plays back their frames
        const gid = coop.takeGuestId();
        if (gid != null) { if (descent) descent.park({ quiet: !descentOn }); playerId = gid; renderer.setPlayer(gid); musicArea = null; return gid; }   // descentfix2: its run waits
        const id = addHero(specFor(c));
        // BACKLOG 219: a live run (a crash, a reload, a quit mid-run) resumes at its landing. descentfix2: with the door shut
        // (no ?descent=1) it waits at its landing instead, so the hero's own play saves (the store refuses a hero away)
        if (descent) { if (descentOn) descent.boot(); else descent.park({ quiet: true }); }
        return id;
      },
      reloadShared: () => world.setShared(loadShared(storage)),   // saves lane: a restore brought the Shared chest tab back
      // cloud_live: cloud saves (src/net/coop.js cloudSave; quiet no-ops with the cloud off)
      heroSaved: (id, c, o) => { coop.cloudSave.saved(id, c, { sv: SAVE_VERSION, force: !!(o && o.zoneChanged) }); if (heroCodes) heroCodes.saved(id, c, { force: !!(o && o.zoneChanged) }); },
      heroLeft: (id) => { coop.cloudSave.flush(id); if (heroCodes) heroCodes.saved(id, ui.store.get(id), { force: true }); },   // heroes lane: the hero code copy goes at once too
      cloud: () => coop.cloudSave,
      saveState: (id) => { const g = coop.guestSave(id); return g !== undefined ? g : saveState(id); },
      hostGame: (c) => coop.hostGame(c),
      joinGame: (c) => coop.joinGame(c),
      invite: () => coop.invite(), canInvite: () => !coop.isGuest && !(descent && descent.active),   // BACKLOG 219: no friends in a run yet   // drop-in with one link (src/net/dropin.js)
      namePlates: () => namePlates(),
      talkHeads: () => talkHeads(),   // wave 8 talk: where each hero's speech bubble sits (src/ui/chat_ui.js)
      logout: (id) => {
        if (descent) descent.onLogout();   // BACKLOG 219: the run record stays live; the next time in, the run resumes at its landing
        const wasGuest = coop.onLogout(id);
        if (id != null && !wasGuest) world.removePlayer(id);
        if (chron) chron.endNight('quit');   // wave 9 chronicle: the night's page at Quit to title (and a guest sent home)
        playerId = null;
        uiCommands.length = 0;
        audio.music('title'); audio.ambience(null);
      },
      sound: (kind) => audio.ui(kind),   // menu sounds (src/audio/ui_sounds.js observes the UI state)
      worldMarks: () => worldMarks(),
      anchorOf: (id) => renderer.anchorOf(id),   // questfix: the name over a quest node
      unitRects: () => unitRects(),
      // the gold quest arrow (ui.js drawGoalPointer): world px -> HUD px, and where the hero was drawn this frame
      toHud: (wx, wy) => renderer.worldToHud(wx, wy),
      heroAnchor: () => (playerId != null ? renderer.anchorOf(playerId) : null),
      // wave 6 (customization kit): can the creation screen show the 3D hero, and a class's starting gear for it
      has3d: () => !!(renderer.is3d && renderer.stageOk),
      // the welcome screen: is the 3D square drawn yet (and how far the 3D load has come)
      titleLoad: () => { if (!renderer.is3d || renderer.stageOk === false) return { is3d: false, ready: false, k: 0 }; const p = renderer.progress || {}; return { is3d: true, ready: !!renderer.ready && !!titleKeep, k: p.total ? p.done / p.total : 0 }; },
      startGear: (cls) => ((content.classes[cls] || {}).startGear || {}),
      scenes: () => !!renderer.is3d, talkVoice: (m) => audio.talk(m),   // wave 6 quest scenes (src/ui/talk_ui.js)
    },
  });
  // online co-op (src/net/): host a game for up to 3 friends, or join one by room code or copy-paste codes
  // heroes lane (BACKLOG 239 part 2): hero codes and the heroes file, only with ?accounts=1 (nothing loads without it)
  if (q.get('accounts') === '1') {
    Promise.all([import('./net/accounts.js'), import('./ui/accounts_ui.js')]).then(([A, U]) => {
      const accounts = A.createAccounts({ storage, base: A.accountsBase(q) });
      const panel = U.createAccountsUI({ store: ui.store, storage, accounts, toast: (t, s) => ui.notify(t, s), playingId: () => (ui.mode === 'game' ? ui.charId : null),
        reloadShared: () => world.setShared(loadShared(storage)), clsName: (id) => (content.classes[id] && content.classes[id].name) || id });
      accounts.onConflict = (id) => { const c = ui.store.get(id); ui.notify(`${c ? c.name : 'A hero'} changed on another device too. Open Hero code to choose.`, 6); };   // DRAFT (Scott)
      heroCodes = accounts;
      ui.act.heroCode = () => panel.open();
      if (accounts.account()) panel.sync({ quiet: true });
    }).catch((e) => console.warn('hero codes', e));
  }
  const coop = createCoop({ world, ui, content, specFor, saveState: (id) => saveState(id), heroId: () => playerId, q,
    cloudSavesOn: () => ui.options.cloud !== false,   // cloud_live: Settings, Cloud saves
    // the phone HUD has its menu buttons along the top: the co-op bar goes under the party frames (HUD px -> css px)
    barSpot: () => { const L = ui.layout(); if (!L.touch) return null; const r = L.party(3), l = renderer.layout, d = window.devicePixelRatio || 1; return { left: (l.ox + r.x * l.base) / d, top: (l.oy + (r.y + 2) * l.base) / d }; },
    second: { setHero: (id) => { playerId = id; if (id != null) renderer.setPlayer(id); }, quiet: () => audio.setVolumes({ master: 0, music: 0, sfx: 0 }) },   // wave 9 second: the phone screen
    // netfix: this tab hosts next. The old host's world (its JSON) replaces this tab's; the old host's hero goes home with
    // it; the Shared chest tab and the bounty day are this device's own. True when adopted.
    adoptWorld: (json, oldHostId) => {
      const next = restoreWorld(json, content);
      if (oldHostId != null && next.get(oldHostId)) next.removePlayer(oldHostId);
      world.$swap(next);
      world.setShared(loadShared(storage));
      world.setDay(bountyDay());
      if (descentOn && world.descent) world.descent.doorLive(true);   // descentfix1: the adopted world's door ring too
      prev = snap = world.snapshot();
      return true;
    } });
  const notes = createLanternNotes({ notesUi: ui.notes, content, storage, bus, hero: () => heroEnt(), heroId: () => playerId,   // wave 9 notes
    toHud: (x, y) => renderer.worldToHud(x, y), is3d: () => !!(renderer.is3d && renderer.stageOk !== false), notify: (s) => ui.notify(s, 4) });   // wave 9 notes
  coop.useNotes(notes);   // wave 9 notes: the swap when friends play together (src/net/session.js { t:'notes' })

  // ---- BACKLOG 219: the Long Descent (src/descent/flow.js, src/sim/descent.js, src/ui/descent_ui.js). Behind ?descent=1 until
  // the first piece is finished: without it the door is hidden and nothing here runs. The flow is the only code that swaps
  // the hero in the world; the real hero is saved at the door, then locked in its slot while the run hero plays.
  descentOn = q.get('descent') === '1' && !!content.descent;
  if (descentOn && world.descent) world.descent.doorLive(true);   // descentfix1: plain foes leave the door spot be (src/sim/descent.js)
  descent = createDescentFlow({ storage, store: ui.act.store, world, door: content.descent && content.descent.door, specFor,
    heroSave: (id, o) => saveState(id, o || {}),
    addHero: (spec) => { const id = addHero(spec); ui.attach(id); return id; },
    removeHero: (id) => world.removePlayer(id),
    heroId: () => playerId, charId: () => ui.charId, saveReal: () => ui.saveProgress(),
    newSeed: () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0]; },   // the run seed: chosen once, here, never inside the sim
    solo: () => !coop.role, toast: (t) => ui.notify(t, 4) });
  bus.on('*', (ev) => descent.onEvent(ev));
  ui.setDescent({ on: () => descentOn, door: content.descent && content.descent.door, tiles: content.descent ? content.descent.rules.doorTiles : 2,
    state: () => descent.state(), go: (o) => descent.go(o), carryOn: () => descent.carryOn(), stop: () => descent.stop(), walkOut: () => descent.walkOut(),
    card: () => descent.card, clearCard: () => descent.clearCard(), active: () => !!descent.active });

  ui.riddles.setNet({ isGuest: () => coop.isGuest, offer: (code) => coop.riddleOffer(code), rules: createRiddleRules(content.riddleRules, content.riddleBlocked) });   // wave 9 riddles
  const riddleHash = () => { const c = readRiddle(window.location); if (c) { ui.riddles.receive(c); clearRiddle(); } };   // wave 9 riddles
  riddleHash(); window.addEventListener('hashchange', riddleHash);   // wave 9 riddles: the card shows once a hero is in the world
  const riftHash = () => { const r = readRiftLink(window.location.hash); if (r && r.word) { ui.rift.receive(r); try { history.replaceState(null, '', window.location.pathname + window.location.search); } catch { /* keep the hash */ } } };   // wave 10 drift
  riftHash(); window.addEventListener('hashchange', riftHash);   // wave 10 drift: a friend's #rift= link
  ui.setGameData({ classes: content.classes, abilities: content.abilities, talents: content.talents });
  ui.setItems(content.items);
  ui.setSets(content.sets);
  ui.setQuests(content.quests, content.npcs);
  ui.setAbilityContent(tamingData ? { ...content.abilities, ...content.taming.abilities } : content.abilities, content.mobAbilities);   // taming: Beast Bond's tooltip
  if (tamingData) setB2Classes(content.builds2.classes, content.taming.abilities);   // taming: the fourth signature, the Packfriend
  if (ui.options.zoom && ZOOMS.includes(ui.options.zoom) && !q.get('zoom')) view.zoom = ui.options.zoom;
  // phones: the world at 1.5x unless the player picked a zoom (CRITIQUE_1 item 8); the canvas fills the screen
  view.touch = touch;
  if (touch && !ui.options.zoomSet && !q.get('zoom')) view.zoom = 1.5;
  zoomCtl.set(view.zoom);
  view.fx = fxOverride || ui.options.fx;
  view.shake = ui.options.shake !== false;   // the 3D effects' camera kick (Options)
  view.quality3d = ui.options.quality3d || 'auto';   // speed lane: 3D Quality (Auto steps to the GPU) and the fps readout
  view.showFps = !!ui.options.fps;
  view.dloot = () => ({ drops: ui.dloot.S.drops, now: ui.dloot.now });   // wave 10 dloot: the 3D light columns (src/render3d/dloot3d.js)
  audio.setVolumes({ master: 1, music: ui.options.music, sfx: ui.options.sfx });
  const touchCtl = touch ? createTouch({ canvas, input, ui }) : null;
  // BACKLOG 194: two fingers on the world zoom the default camera (pinch_zoom.js); the Horizon camera keeps its own pinch
  if (touchCtl) attachPinchZoom({ canvas, ui, touchCtl, active: () => ui.mode === 'game' && zoomFree(),
    onPinch: (r) => zoomCtl.pinch(r, { steps: !renderer.is3d }), onEnd: () => zoomCtl.endPinch() });
  // the horizon camera (wave 5b, 3D only, an option): ?cam=horizon|fixed in the link wins, else Options: Camera.
  // Off (the default) leaves view.cam null and every horizon listener idle, so today's camera and controls are unchanged
  const hcam = renderer.is3d ? createHorizonCam({ touch }) : null;
  const hin = hcam ? attachHorizonInput({ canvas, cam: hcam, input, ui, touchCtl }) : null;
  function setCam(mode) {
    const want = ['horizon', 'fixed'].includes(q.get('cam')) ? q.get('cam') : mode;
    const on = !!hcam && want === 'horizon';
    view.cam = on ? hcam : null;
    if (hin) hin.setOn(on);
    if (titleKeep) titleKeep.cam = view.cam;   // changed in the welcome screen's Options: the world gets this camera, not the one borrowed
  }
  setCam(ui.options.cam);
  // wave 8 photo mode (src/ui/photo_ui.js, photo_rig.js): render-only. While it is open this client draws its own time,
  // weather and camera (the horizon camera, lent); on close the view goes back exactly as it was. Nothing reaches the sim,
  // the save or co-op, and tick() passes the sim no command from the keys, mouse or stick but `stop` (the hero stays put).
  let photoKeep = null;
  const zoneOf = () => { const e = heroEnt(); return e ? content.zones[e.zone] : null; };
  ui.setPhotoHooks({
    capture: () => (renderer.capture ? renderer.capture() : null), is3d: () => !!renderer.is3d && !!hcam, ready: () => !!renderer.ready,
    place: () => (place && place.name) || null, liveTod: () => dayFraction(snap, photoKeep || view), cam: () => hcam,
    zone: () => (heroEnt() || {}).zone || null, flying: () => !!(heroEnt() || {}).flight,
    place3d: () => { const z = zoneOf(); return !!z && isPlaceZone(z); }, under: () => { const z = zoneOf(); return !!z && (isPlaceZone(z) || !!z.cavern || !!z.atmos); },
  });
  function photoView() {
    if (ui.photo.on && ui.mode !== 'game') ui.photo.close('gone');
    const pv = ui.photo.view;
    if (pv && !photoKeep) photoKeep = { tod: view.tod, weather: view.weather, cam: view.cam };
    if (pv) {
      view.tod = pv.tod != null ? pv.tod : photoKeep.tod; view.weather = pv.weather != null ? pv.weather : photoKeep.weather; view.photo = pv.photo;
      if (hcam && view.cam !== hcam) { view.cam = hcam; if (hin) hin.setOn(true); }
    } else if (photoKeep) {
      view.tod = photoKeep.tod; view.weather = photoKeep.weather; view.photo = null;
      if (view.cam !== photoKeep.cam) { view.cam = photoKeep.cam; if (hin) hin.setOn(view.cam === hcam); }
      photoKeep = null;
    }
  }
  // Settings: synth music and sounds (wave 5b); off = today's sounds only. ?synth=0 / 1 overrides it (QA, the frame budget)
  audio.setSynth(synthQ === '0' ? false : synthQ === '1' ? true : ui.options.synth !== false);
  // the Lantern Chest's Shared tab (every hero on this device): its own key, never inside a hero save (src/ui/save.js)
  world.setShared(loadShared(storage));
  window.addEventListener('storage', (ev) => { if (ev.key === SHARED_KEY) world.setShared(loadShared(storage)); });   // another tab wrote it

  /** addPlayer spec for a stored character: a new hero, or the full restore (CONTRACTS 2.4). */
  function specFor(c) {
    const s = c.state;
    if (s && s.swim && !UNDERWATER) swimKept.set(c.name, s.swim);
    // big world: every hero carries a Lantern Stone (a new one also gets it on the bar); travel fields from the save
    if (!s) return { name: c.name, cls: c.cls, look: c.look, ...(c.build ? { build: c.build } : {}), ...(c.app ? { app: c.app } : {}), ...(c.species ? { species: c.species } : {}), lanternStone: true, newHero: true, ...startSpot(c) };   // save v2: a migrated hero not yet played; app: wave 6
    // an old save names its area ('valley') and that area's tiles: addPlayer moves it onto the world map
    const at = s.zone && (content.zones[s.zone] || (content.regionAt || {})[s.zone]) && s.tx != null ? { zone: s.zone, x: s.tx, y: s.ty } : {};
    return { name: c.name, cls: c.cls, look: c.look, ...at, level: s.level, xp: s.xp, gold: s.gold, bag: s.bag, bags: s.bags, equip: s.equip,
      known: s.known, bar: s.bar, talents: s.talents, quests: stripEscorts(s.quests), questsDone: s.questsDone, nodesUsed: s.nodesUsed,
      respecs: s.respecs, lantern: s.lantern, build: s.build || c.build,     // build: Builds 2 (save v2, src/data/builds2.js)
      // fix pass 1: the sim-owned part (health, resource, cooldowns, lasting buffs, quest bag, loot waiting, escorts)
      qbag: s.qbag, pendingLoot: s.pendingLoot, hp: s.hp, res: s.res, cdLeft: s.cdLeft, auras: s.auras, escorts: s.escorts,
      bounties: s.bounties,                                                  // the bounty boards: which were handed in today
      dungeons: s.dungeons,                                                  // dungeons: today's first clears, the legendary bad-luck count
      raid: s.raid,                                                          // wave 10 draid: the raid's weekly lockout (src/sim/raid.js)
      depths: s.depths,                                                      // wave 10 dtiers: Depths opened, this week's runs, the coffer
      glyphSeen: s.glyphSeen,                                                // wave 9 music: letters ever found (optional)
      chest: s.chest, gbag: s.gbag,                                          // the hero's Lantern Chest tab and glyph pouch (missing = empty)
      barOff: s.barOff,                                                      // skills the player took off the bar (save v2)
      // rest XP (src/sim/worldlife.js): the bank, and the real time away since the last save (savedAt, ms; this PC's clock,
      // never inside the sim). A save without them banks nothing new. Optional fields: SAVE_VERSION is unchanged.
      rest: s.rest, offlineSecs: Number.isFinite(s.savedAt) ? Math.max(0, (Date.now() - s.savedAt) / 1000) : 0,
      prof: s.prof,                                                       // professions (optional; src/sim/professions.js)
      home: s.home, flights: s.flights, lanternStone: true,                  // big world travel (src/sim/travel.js); optional fields
      riddles: s.riddles,                                                    // wave 9 riddles: the riddles solved count (optional)
      mounts: s.mounts, mountPick: s.mountPick,                              // mounts owned, the last ridden (src/sim/mounts.js); optional
      lamps: s.lamps,                                                        // cap 45: Lampfall's lamps this hero saw lit (src/sim/lamps.js); optional
      renown: s.renown, titles: s.titles, title: s.title,                    // Renown and Standing (src/sim/renown.js), titles (src/sim/titles.js); optional
      margin: s.margin,                                                      // cap 50: the Far Margin marks this hero inked (src/sim/margin_ink.js); optional
      deep: s.deep,                                                          // BACKLOG 219: the Long Descent record (drops taken, boss floors, best, marks); optional
      swim: s.swim,                                                          // Under the Water: the Dive Kit, pages found (src/sim/swim.js); optional
      noHelm: s.noHelm === true,                                             // peyfix: the helmet hidden on the model; optional
      species: s.species || c.species,                                       // species slice 1 (optional; kept as stored, even with the flag off)
      companion: s.companion,                                                // taming slice 1: the bonded beast (optional; kept with the flag off too)
      app: s.app || c.app || null };                                         // wave 6: the hero's own look (the mirror's last word is in state)
  }
  /** Where a brand-new hero starts: its class's start realm (chosen on creation, the default) or Willowmere ({}). */
  function startSpot(c) {
    const R = (content.startRealms || {})[c.cls];
    if (!R || c.start !== 'realm') return {};       // Willowmere (and every hero made before the choice existed)
    return { zone: R.zone, x: R.x, y: R.y, lantern: { ...R.lantern }, home: { inn: R.home } };
  }
  // an escort in progress cannot be restored (its npc is gone): it restarts as a fresh accept would
  const stripEscorts = (qs) => { if (!qs) return qs; const o = {}; for (const [k, v] of Object.entries(qs)) { const { escort, ...rest } = v; void escort; o[k] = rest; } return o; };
  /** The character as a save (plain JSON; positions in tiles). BACKLOG 219: a Long Descent run hero is NEVER a hero save
   *  (null), so no save path can write it over the real hero; only the run flow asks for its landing copy ({ run: true }). */
  function saveState(id, { run = false } = {}) {
    const e = world.get(id);
    if (!e || e.kind !== 'player') return null;
    if (e.descent && !run) return null;
    const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
    // a dead hero saves at the lantern they will wake at
    // a hero on a Lantern Kite saves where the kite lands (big world, src/sim/travel.js)
    const fl = e.flight && content.travel ? content.travel.flight.points[e.flight.to] || (content.travel.rides || {})[e.flight.to] || null : null;   // a ride (wave 3) saves at its landing too
    const spot = e.dead && e.lantern ? { zone: e.lantern.zone, tx: e.lantern.x, ty: e.lantern.y } : fl ? { zone: fl.zone, tx: fl.land[0], ty: fl.land[1] }
      : { zone: e.zone, tx: Math.floor(e.x / (TILE * 16)), ty: Math.floor((e.y - 1) / (TILE * 16)) };   // SUB -> tiles
    return { v: 2, name: e.name, cls: e.cls, look: e.look, level: e.sync ? e.sync.from : e.level, xp: e.xp, gold: e.gold || 0, ...spot,   // wave 10 dflow: a synced hero saves its own level
      bag: clone(e.bag), bags: clone(e.bags), equip: clone(e.equip), known: clone(e.known), bar: padBar(e.bar), talents: clone(e.talents),
      quests: clone(e.quests), questsDone: clone(e.questsDone), nodesUsed: clone(e.nodesUsed), respecs: e.respecs || 0, lantern: clone(e.lantern),
      ...(world.saveFields ? clone(world.saveFields(id)) || {} : {}), ...keptSwim(e), savedAt: Date.now() };   // savedAt: rest XP's time away (specFor)
  }
  // Under the Water: a hero who learned to swim with ?underwater=1 keeps their `swim` field through a game without the flag
  // (that world has no swim rules, so it would drop the field on the next save)
  const swimKept = new Map();
  function keptSwim(e) { return !UNDERWATER && swimKept.has(e.name) ? { swim: clone0(swimKept.get(e.name)) } : {}; }
  function clone0(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
  function addHero(spec) {
    playerId = world.addPlayer(spec);
    joins.push([world.tick, spec]);
    renderer.setPlayer(playerId);
    musicArea = null;                  // the next frame picks the area's music
    return playerId;
  }
  const devStart = ['paused', 'zone', 'zoom', 'seed', 'skiptitle'].some((k) => q.has(k));
  if (devStart) {
    addHero({
      name: q.get('name') || 'Scott', cls: q.get('cls') || 'warden', look: Number(q.get('look')) || 0, lanternStone: true, newHero: true,
      ...(q.get('zone') ? { zone: q.get('zone'), x: Number(q.get('x')), y: Number(q.get('y')) } : {}),
    });
    ui.attach(playerId);
  } else audio.music('title');
  const nameOf = (id) => { const e = world.get(id); return e ? e.name : `#${id}`; };
  bus.on('*', (ev) => ui.handleEvents([ev], { nameOf, zoneNames: content.zoneNames }));
  // every store / take / move / row at the Lantern Chest saves at once: the Shared tab under its own key when it changed,
  // and the hero (a crash must not duplicate or lose an item)
  bus.on('*', (ev) => {
    if (ev.type !== 'chest' || ev.id !== playerId || coop.isGuest) return;   // a guest's chest lives in the host's world
    if (ev.shared) saveShared(storage, world.shared());
    ui.saveProgress();
  });
  // ---- BEGIN dungeon loading card (render lane, 2026-11-22; src/ui/loading.js) ----
  // The hero's own step into (or, when the renderer must rebuild, out of) a dungeon or cave shows the card on this tick,
  // before the frame that would draw the new place; it is drawn over everything after the HUD until the renderer says
  // the place is ready (3D: built and warmed behind it). Drivers: renderer.loadingCard.
  {
    const { createLoadingCard } = await import('./ui/loading.js');
    const card = createLoadingCard({ font });
    bus.on('zone', (ev) => { if (ev.id === playerId) card.onZone(ev, { zones: content.zones, renderer }); });
    const drawHud0 = renderer.drawHud;
    renderer.drawHud = (fn) => { drawHud0(fn); card.draw(canvas.getContext('2d'), renderer, performance.now()); };
    renderer.loadingCard = card;
  }
  // ---- END dungeon loading card ----
  // ---- big world travel (src/ui/travelui.js): the Lantern Stone's cast bar and the flight bar over the HUD, the toasts
  {
    const { createTravelUi } = await import('./ui/travelui.js');
    const tv = createTravelUi({ font, content });
    bus.on('*', (ev) => { const t = tv.message(ev, playerId); if (t) ui.notify(t, 4); });
    const drawHud1 = renderer.drawHud;
    renderer.drawHud = (fn) => { drawHud1((c, l) => { fn(c, l); }); if (!renderer.loadingCard || !renderer.loadingCard.active) tv.draw(canvas.getContext('2d'), renderer, snap, playerId); };
  }

  // ---- BEGIN boss intro card (wave 6, bosscard lane; src/ui/boss_card.js, src/render3d/boss_cam.js) ----
  // The first pull of each boss per run: a card for about 2.5 s and a short push-in (render and UI only, no input, never
  // pauses). Settings "Quest scenes" Off: no card (read as !== false, so it is on before the option exists).
  {
    const { createBossCard } = await import('./ui/boss_card.js');
    const bc = createBossCard({ content, zoneNames: content.zoneNames });
    bus.on('*', (ev) => bc.onEvent(ev, { snap, playerId, enabled: ui.options.questScenes !== false }));
    const draw0 = renderer.draw;
    renderer.draw = (p, s, a, v) => { v.bossCam = bc.frame(v.time || 0, s, playerId); return draw0(p, s, a, v); };
    ui.bossCard = (ctx, g, L, t) => bc.draw(ctx, g, L, t);
    renderer.bossCard = bc;
  }
  // ---- END boss intro card ----

  /** Quest marks over npc heads, in HUD px (the sim's npcMarkers + where the renderer drew each npc). */
  function worldMarks() {
    const h = snap.hud && playerId != null ? snap.hud[playerId] : null;
    if (!h || !h.npcMarkers) return [];
    const out = [];
    const marks = { ...h.npcMarkers };
    // after a level-up with new abilities, the class trainer wears a gold ! until you train (CRITIQUE_1 item 16)
    const tm = ui.trainerMark;
    if (tm) for (const e of snap.entities) if (e.kind === 'npc' && e.template === tm && !(marks[e.id] === '?' || marks[e.id] === '!')) marks[e.id] = '!';
    for (const [id, mark] of Object.entries(marks)) {
      const a = renderer.anchorOf(Number(id));
      if (!a) continue;
      const [x, y] = renderer.worldToHud(a.x, a.y - a.h);
      const l = renderer.layout;
      if (x < -16 || y < -16 || x > l.hudW + 16 || y > l.hudH + 16) continue;
      out.push({ x, y, mark, id: Number(id) });
    }
    return out;
  }
  /** Friends' names over their heads, in HUD px (online co-op: the other heroes of this hero's party). */
  function namePlates() {
    const me = heroEnt();
    if (!me || me.party == null) return [];
    if (renderer.is3d && renderer.stageOk !== false) return [];   // wave 8 talk: 3D already names every other hero (renderer3d drawPlates)
    const out = [];
    const l = renderer.layout;
    for (const e of snap.entities) {
      if (e.kind !== 'player' || e.id === playerId || e.party !== me.party || e.zone !== me.zone) continue;
      const a = renderer.anchorOf(e.id);
      if (!a) continue;
      const [x, y] = renderer.worldToHud(a.x, a.y - a.h);
      if (x < -40 || y < -16 || x > l.hudW + 40 || y > l.hudH + 16) continue;
      out.push({ x, y, name: e.name, dead: !!e.dead, id: e.id });
    }
    return out;
  }
  /** wave 8 talk: every hero's head in the zone on screen, HUD px (speech bubbles; a watcher's view follows the host). */
  function talkHeads() {
    const zone = view.zone, out = [];
    const l = renderer.layout;
    const is3d = !!(renderer.is3d && renderer.stageOk !== false);
    const me = heroEnt();
    for (const e of snap.entities) {
      if (e.kind !== 'player' || e.zone !== zone) continue;
      const a = renderer.anchorOf(e.id);
      if (!a) continue;
      const [x, y] = renderer.worldToHud(a.x, a.y - a.h);
      if (x < -40 || y < -16 || x > l.hudW + 40 || y > l.hudH + 40) continue;
      out.push({ id: e.id, name: e.name, x, y, me: e.id === playerId, plate: e.id !== playerId && (is3d || (me && me.party != null && e.party === me.party)), is3d });
    }
    return out;
  }
  const heroEnt = () => (playerId != null ? snap.entities.find((e) => e.id === playerId) || null : null);
  /** HUD rects of the player and the target (the chat log and the tracker fade when one is under them). */
  function unitRects() {
    const out = [];
    const me = playerId != null ? snap.entities.find((e) => e.id === playerId) : null;
    for (const id of [playerId, me ? me.target : null]) {
      if (id == null) continue;
      const a = renderer.anchorOf(id);
      if (!a) continue;
      const [x0, y0] = renderer.worldToHud(a.x - 8, a.y - a.h);
      const [x1, y1] = renderer.worldToHud(a.x + 8, a.y + 2);
      out.push({ x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) });
    }
    return out;
  }

  let prev = world.snapshot(), snap = prev;
  let replay = null;                   // wave 8 replays (set below, before the loop starts)
  let chron = null;                    // wave 9 chronicle (set below, after the replays)
  const commandLog = [];   // [tick, entityId, cmd]: replayable (CONTRACTS section 2.3)
  function tick() {
    if (coop.isGuest) {
      // a guest: input goes to the host; the host's frames come back (one per tick, src/net/session.js nextFrame)
      if (playerId != null) {
        const ic = input.poll({ snap, playerId, pick: renderer.pick, toWorld: renderer.devToWorld });
        const cmds = [...(ui.photo.on ? photoInput(ic) : ic), ...uiCommands.splice(0)];   // wave 8 photo: the hero stays put
        coop.sendCmds(cmds);
      } else { input.poll({ snap, playerId: null }); uiCommands.length = 0; }
      const fr = coop.nextFrame();
      prev = snap;
      if (fr) { snap = fr.snap; bus.publish(fr.events); renderer.feed(fr.events); }
      return;
    }
    if (descent && descent.pump()) snap = world.snapshot();   // BACKLOG 219: a queued Descent step (the hero swap) runs between ticks
    if (playerId != null) {
      const ic = input.poll({ snap, playerId, pick: renderer.pick, toWorld: renderer.devToWorld });
      for (const cmd of [...(ui.photo.on ? photoInput(ic) : ic), ...uiCommands.splice(0)]) {   // wave 8 photo: the hero stays put
        world.enqueue(playerId, cmd);
        commandLog.push([world.tick + 1, playerId, cmd]);
      }
    } else { input.poll({ snap, playerId: null }); uiCommands.length = 0; }
    coop.beforeStep();                 // a host: friends' commands join the queue
    const events = world.step();
    prev = snap;
    snap = world.snapshot();
    bus.publish(events);
    renderer.feed(events);
    coop.afterStep(events, snap);      // a host: one frame to each friend
  }
  coop.onCommandLogged((id, cmd) => commandLog.push([world.tick + 1, id, cmd]));
  coop.onJoinLogged((tick, spec) => joins.push([tick, spec]));     // a friend's hero, added by the host (docs/NET.md)
  // frame timing for drivers (60 fps check): a rolling window of rAF deltas
  const frames = { last: 0, dts: [] };
  // ---- the welcome screen's scene (render-only; see render below)
  const TITLE_TILE = [21, 19];          // Willowmere tiles: in front of the well, the inn's lit windows behind
  // titlecam (backlog 15): the welcome screen's camera turns so the menu column no longer sits over the square's props.
  // ONLY the lens moves: the look point (TITLE_TILE plus the photo step, TITLE_FOCUS) and the npc lane filter below are
  // base's, so the bodies the renderer builds round that point, and so the models the first load fetches, are base's
  // (the look1 frame moved the point and pulled extra NPC models: first load 8.36 MB, verify_int22.md). The stand-in
  // hero is the only body that moves (its own models are the same wherever it stands). The tilt stays 11 degrees: the
  // horizon camera's body and scenery reach follow the tilt (horizon_cam.js actorR, cullR). qa/tests/titlecam.test.mjs
  const TITLE_FOCUS = { title: -1.8, select: 0.3 };   // m east of the spot: the look point (unchanged from base)
  // yaw 316: the lens stands south-east of the look point and looks north-west across the well, so the column sits over
  // the cobbles and the low houses' dark fronts (base's yaw 0 put the south lane's lamp post 3 m from the lens, through the
  // column). dist: nearer than base's 5.5, so that post stays left of the column all through the drift (yaw 313 to 319).
  // A phone's own pose (touch): its wider frame and corner column want a shorter dist and a little more yaw
  const TITLE_CAM = { yaw: 316, pitch: 11, dist: 4.8, drift: 3, heroSide: 2.2, heroFwd: 0.6, face: 'down', touch: { yaw: 322, dist: 4 },
    tall: { heroSide: 0.9, heroFwd: 0 } };   // a phone held upright: its narrow frame only holds a hero near the look point
  const TITLE_HERO = -7;                // the stand-in's id: never a sim id
  function titleSpot() {
    const zw = content.zones.willowmere, corner = (content.regionAt || {}).willowmere;
    if (corner) return { zone: content.worldId, x: (corner[0] + TITLE_TILE[0]) * TILE + 8, y: (corner[1] + TITLE_TILE[1]) * TILE + 15 };
    return zw ? { zone: 'willowmere', x: TITLE_TILE[0] * TILE + 8, y: TITLE_TILE[1] * TILE + 15 } : null;
  }
  function titleHero(c, at) {
    const s = c.state || {};
    let equip = s.equip || ((content.classes[c.cls] || {}).startGear || {});
    if (s.noHelm && equip.head) equip = { ...equip, head: { ...(typeof equip.head === 'string' ? { item: equip.head } : equip.head), hidden: true } };   // peyfix
    equip = heldEquip(content, c.cls, equip, ((s.build || c.build || {}).ranks));   // greatbag: Greatblade's sword in both hands
    return { id: TITLE_HERO, kind: 'player', zone: at.zone, x: at.hx ?? at.x, y: at.hy ?? at.y, dir: at.face || 'down', moving: false, name: c.name, level: c.level || 1,
      faction: 'friendly', hp: 1, hpMax: 1, res: null, target: null, cast: null, auras: [], cd: {}, gcdUntil: 0, dead: false,
      cls: c.cls, look: c.look, app: s.app || c.app || null, equip, emote: null, mount: null };
  }
  function titleView(nowMs) {
    const want = ui.titleScene ? ui.titleScene() : null;   // { hero, frame: 'title' | 'select' } or null (no scene: creation, a phone menu)
    if (!want) { if (titleKeep) endTitleView(); return null; }
    const at = titleSpot();
    if (!at) return null;
    if (!titleKeep) titleKeep = { cam: view.cam, tod: view.tod, weather: view.weather, photo: view.photo };
    const t = nowMs / 1000;
    view.zone = at.zone; view.sceneAt = { x: at.x, y: at.y }; view.ownLoadBar = true;
    view.tod = 0.78; view.weather = 'clear';
    // a slow drift of a few degrees so the square never looks frozen; the hero sits right of the menu (title) or centre (select)
    const sel = want.frame === 'select';
    if (sel) view.cam = { mode: 'horizon', yaw: (360 + Math.sin(t / 9) * 4) % 360, pitch: 11, dist: view.touch ? 5.2 : 5.5, minPitch: 5 };
    else {
      const TC = view.touch ? { ...TITLE_CAM, ...TITLE_CAM.touch, ...(canvas.height > canvas.width ? TITLE_CAM.tall : null) } : TITLE_CAM;
      view.cam = { mode: 'horizon', yaw: (360 + TC.yaw + Math.sin(t / 9) * TC.drift) % 360, pitch: TC.pitch, dist: TC.dist, minPitch: 5 };
      // the stand-in stands TC.heroSide m to the lens's right of the look point (the renderer's right: (cos yaw, sin yaw))
      const yr = TC.yaw * Math.PI / 180, fx = at.x + TITLE_FOCUS.title * TILE, fy = at.y;
      const hf = TC.heroFwd || 0;   // and heroFwd m on, away from the lens (the renderer's ahead: (sin yaw, -cos yaw))
      at.hx = fx + (Math.cos(yr) * TC.heroSide + Math.sin(yr) * hf) * TILE; at.hy = fy + (Math.sin(yr) * TC.heroSide - Math.cos(yr) * hf) * TILE; at.face = TC.face;
    }
    // the renderer looks at the followed stand-in plus the photo step (renderer3d.js focus), or at view.sceneAt plus the
    // step with no hero: the step takes back the stand-in's own offset, so the look point is the spot plus TITLE_FOCUS
    const off = !sel && want.hero && at.hx != null ? [(at.hx - at.x) / TILE, (at.hy - at.y) / TILE] : [0, 0];
    view.photo = { dx: (sel ? TITLE_FOCUS.select : TITLE_FOCUS.title) - off[0], dz: -off[1], clean: true };
    // nobody stands between the camera and the hero, or right beside it (the renderer fades a body that close to the hero):
    // npcs and foes in that box, from just behind the spot to the camera, are left out of this frame
    const lane = (e) => !(e.zone === at.zone && (e.kind === 'npc' || e.kind === 'mob') && Math.abs(e.x - at.x) < 5 * TILE && e.y > at.y - 3 * TILE && e.y < at.y + 10 * TILE);
    const hero = want.hero ? titleHero(want.hero, at) : null;
    const dress = (sn) => (sn ? { ...sn, entities: sn.entities.filter(lane).concat(hero ? [hero] : []) } : sn);
    view.followId = hero ? TITLE_HERO : null; view.targetId = null;
    return { snap: dress(snap), prev: dress(prev) };
  }
  function endTitleView() {
    view.cam = titleKeep.cam; view.tod = titleKeep.tod; view.weather = titleKeep.weather; view.photo = titleKeep.photo;
    view.sceneAt = null; view.ownLoadBar = false; titleKeep = null;
  }
  function render(alpha, nowMs) {
    if (replay && replay.render(alpha, nowMs)) { heldSounds.clear(); return; }   // wave 8: the replay viewer draws its own frame (src/replay/)
    if (frames.last) { frames.dts.push(nowMs - frames.last); if (frames.dts.length > 240) frames.dts.shift(); }
    frames.last = nowMs;
    const me = playerId != null ? snap.entities.find((e) => e.id === playerId) : null;
    // hitsound lane: a held blow sound plays in the frame its blade lands (as fx3d.js draws the flash); gone with the hero
    renderMs = nowMs;
    if (me && !me.dead && ui.mode === 'game') { for (const ev of heldSounds.due(nowMs, me.zone)) if (audioFeed) audioFeed(ev); }
    else heldSounds.clear();
    // before a hero exists the world still draws (behind the title art) at the start zone
    const watchE = !me && coop.watchId != null ? snap.entities.find((e) => e.id === coop.watchId) : null;   // a drop-in watcher follows the host
    view.zone = me ? me.zone : watchE ? watchE.zone : content.start.zone; view.followId = watchE ? watchE.id : playerId; view.targetId = me ? me.target : null; view.time = nowMs / 1000;
    view.dpr = window.devicePixelRatio || 1; view.hud = ui.hudMode;
    view.stage = ui.stage;             // wave 6: the creation screen's or the mirror's turntable (renderer3d draws only it)
    view.inset = ui.mode === 'game' ? insets : null;   // title screens: the art covers the notch strips too
    view.talk = ui.talkView(snap);                     // wave 6 quest scenes: the talk camera (null: today's)
    // BACKLOG 194: ease the shown zoom toward its target (2D: the target always rests on one of the three steps)
    if (!renderer.is3d) zoomCtl.snap();
    view.zoom = renderer.is3d ? zoomCtl.frame(zoomMs == null ? 0 : (nowMs - zoomMs) / 1000) : zoomCtl.jump();   // 2D is frozen: it lands on its three steps at once, no easing
    zoomMs = nowMs;
    photoView();                                       // wave 8 photo: this client's own time, weather and camera step
    // secret caches this hero has opened draw open, without their glint (on a copy: a guest's snapshot entities are its
    // frame state, and a flag written there made the co-op desync check fail at every chest, src/net/frames.js)
    markOpenedCaches(snap, playerId);
    // the welcome screen (src/ui/title.js): before a hero is in the world, the 3D view is Willowmere's Lantern Square at
    // dusk with the chosen hero standing in it. Render-only: the hero is a stand-in drawn from the save, never added to the
    // sim, so the title starts nothing and writes nothing (approved by Scott 2026-11-27, docs/handoff/briefs/BRIEF_welcome_screen.md)
    const ts = !me && !watchE && renderer.is3d && renderer.stageOk !== false ? titleView(nowMs) : null;   // not after a fall back to 2D
    if (!ts && titleKeep) endTitleView();
    renderer.draw(ts ? ts.prev : prev, ts ? ts.snap : snap, alpha, view);
    const dpr = window.devicePixelRatio || 1;
    ui.setMetrics({ cssPerHud: renderer.layout.base / dpr });
    if (me) {
      const z = content.zones[me.zone];
      place = placeAt(z, Math.floor(me.x / TILE), Math.floor((me.y - 1) / TILE));   // snapshot positions are pixels
      // an area starts its own music (a new zone or world region; the roads keep the music you came with), its ambience
      // bed, the battle track in a real fight, friends' sounds by distance (src/audio/audio.js frame)
      audio.frame(nowMs, { me, snap, place, zone: z, fresh: musicArea == null });
      letterNotes.frame(snap.hud && snap.hud[playerId], playerId, ui, { synthOn: synthQ === '0' ? false : ui.options.synth !== false });   // wave 9 music
      musicArea = place.region || place.id;
    } else audio.frame(nowMs, { snap });
    const vm = buildViewModel(snap, playerId, { zoneNames: content.zoneNames, log: ui.logText(), tickHz: TICK_HZ, place: me ? place : null });
    // map art: the vellum minimap and world map at device pixels on the game canvas, inside drawHud so it lands under
    // the HUD layer (both renderers composite that layer right after this callback): what the HUD draws over the map
    // box (tooltips, windows, cards) stays on top (src/ui/minimap.js createMapPass)
    // hudgrand: the Grand tome HUD is painted at device resolution on the game canvas: its frames after the map pass (so
    // under the pixel layer and every window on it), its tooltip and the phone's menu tray after the layer is laid over
    const c2d = canvas.getContext('2d');
    renderer.drawHud((ctx, l) => { ui.draw(ctx, vm, snap, nowMs / 1000); ui.drawMapPass(c2d, l || renderer.layout); ui.drawTomeUnder(c2d, l || renderer.layout); });
    ui.drawTomeOver(c2d, renderer.layout);
  }
  window.addEventListener('keydown', (ev) => {
    if (ui.mode !== 'game') return;    // zoom keys only in play (the name field takes '-')
    // the same three steps as always, now eased (zoom_ctl.js); from a wheel zoom between steps, the next step on
    if (ev.code === 'Equal' || ev.code === 'NumpadAdd') zoomCtl.step(1);
    if (ev.code === 'Minus' || ev.code === 'NumpadSubtract') zoomCtl.step(-1);
  });
  // keep the hero on this PC: every 5 s, on hide (phones rarely fire beforeunload) and on unload
  setInterval(() => ui.saveProgress(), 5000);
  // 3D was asked for but could not start: say so once the hero is in the world (a toast on the title would be missed)
  if (fell2d) { const t = setInterval(() => { if (ui.mode === 'game') { clearInterval(t); ui.notify('3D could not start on this device. Showing 2D.', 8); } }, 500); }
  setInterval(() => { if (world.day !== bountyDay()) world.setDay(bountyDay()); }, 60000);
  window.addEventListener('beforeunload', () => { ui.saveProgress(); coop.shutdown(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') ui.saveProgress(); });
  // updates reach a Home Screen copy (Scott 2026-11-19: the Home Screen app stayed on an old build with no Graphics switch).
  // iPhone keeps a Home Screen web app suspended, so opening it again resumes the old page. The deploy writes version.json
  // (the commit); when the game comes back to the front and the site has moved on, save and reload.
  const siteVersion = () => fetch('version.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => (j && j.v) || null).catch(() => null);
  // a local test server has no version.json (the deploy writes it): skip the check there, so drivers see no 404
  const bootVersion = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname) ? null : await siteVersion();
  coop.setBuild(bootVersion);          // host and friends must run the same build (a deploy in between: both reload)
  ui.setBuild(bootVersion || (q.has('build') ? q.get('build') : null));   // the welcome screen's build tag
  if (bootVersion) {
    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState !== 'visible') return;
      const v = await siteVersion();
      if (v && v !== bootVersion && !coop.role) { ui.saveProgress(); window.location.reload(); }   // never mid co-op game
    });
  }

  // ---- wave 8 replays (src/replay/replay_ui.js): boss and rare fights record by themselves, R any fight, the Replays list
  replay = await import('./replay/replay_ui.js').then((m) => m.createReplayUi({ world, content, renderer, view, ui, input, canvas, font, touch,
    heroId: () => playerId, liveHero: () => heroEnt(), isGuest: () => coop.isGuest, build: () => bootVersion, createHorizonCam })).catch((e) => { console.warn('replays', e); return null; });
  if (replay) ui.act.replays = () => replay.openList();
  // wave 9 chronicle (src/chronicle/): the night's story with the stills the game took itself, the picture, the #chron= link
  chron = await import('./chronicle/chronicle.js').then((m) => m.createChronicle({ bus, content, renderer, ui, input, canvas, font, touch,
    heroId: () => playerId, snapshot: () => snap, coop, replay: () => replay, q })).catch((e) => { console.warn('chronicle', e); return null; });
  if (chron) ui.act.chronicle = () => chron.openList();   // wave 9 chronicle: Options: Chronicle
  ui.act.watchFight = async (bossId) => { if (!replay) return false; try { await replay.refresh(); } catch { return false; } const i = replay.list.rows.findIndex((r) => r.bossId === bossId); if (i < 0) return false; replay.watch(i); return true; };   // wave 10 dflow: the run summary's Watch
  // training range (backlog 167, src/range/range_open.js, loaded on the first press): a sealed sandbox over the running
  // game. It gets a copy of the hero's save and two yes or no questions; no store, command or world object goes in
  ui.act.range = ({ cls = null } = {}) => {
    const own = playerId != null, mode = ui.mode, last = own ? null : ui.act.store.list()[0] || null;
    const save = own ? (coop.guestSave(playerId) ?? saveState(playerId)) : last && last.state ? { ...last.state, name: last.name, cls: last.cls, look: last.look } : null;
    for (const id of ['talents', 'help']) if (ui.isOpen(id)) ui.act.close(id);
    for (const c of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) input.release(c);
    // range3d lane: in 3D (and not after a fall back to 2D) the range draws its fight in 3D too, from the renderer's kit
    const kit3d = () => (renderer.is3d && renderer.stageOk !== false && renderer.kit3d) || null;
    return import('./range/range_open.js').then((m) => m.openRange({ content, font, save, cls: cls || (last && last.cls), own, kit3d, toast: (t, s = 4) => ui.notify(t, s), gone: () => ui.mode !== mode,
      fighting: () => { const h = own ? heroEnt() : null; return !!(h && h.inCombat && !h.dead); } })).catch((e) => { console.warn('training range', e); ui.notify('The training range could not load. Try again.', 4); return false; });
  };
  const loop = createLoop({ hz: TICK_HZ, tick, render });
  coop.setPump({ loop, tick });
  if (q.get('paused') !== '1') loop.start();
  else render(0, 0);

  window.__realms = {
    world, get playerId() { return playerId; }, input, renderer, view, commandLog, joins, ui, audio, content, net: coop,
    snapshot: () => snap,
    player: () => snap.entities.find((e) => e.id === playerId),
    hud: () => (snap.hud && playerId != null ? snap.hud[playerId] : null),
    /** Advance n ticks synchronously and redraw (drivers). */
    step(n = 1) { for (let i = 0; i < n; i++) tick(); render(0, performance.now()); return snap.tick; },
    /** Redraw without stepping (drivers: after a UI change in paused mode). */
    redraw(tSec) { render(0, tSec != null ? tSec * 1000 : performance.now()); },
    setZoom(z) { if (ZOOMS.includes(z)) zoomTo(z); },
    /** BACKLOG 194: where the eased zoom is heading (view.zoom is what is on screen now). */
    zoomTarget: () => zoomCtl.target,
    pause() { loop.stop(); }, resume() { loop.start(); },
    /** Frame timing: { fps, p95ms } over the last ~4 s of animation frames. */
    fps() { const d = [...frames.dts].sort((a, b) => a - b); if (!d.length) return null; const avg = d.reduce((s, v) => s + v, 0) / d.length; return { fps: Math.round(10000 / avg) / 10, p95ms: Math.round(d[Math.floor(d.length * 0.95)] * 10) / 10, n: d.length }; },
    ready: true,
    photo: ui.photo,                   // wave 8 photo mode: drivers (open, state, save)
    get descent() { return descent; },   // BACKLOG 219: the Long Descent's run flow (drivers)
    hitsound: hitsoundProbe,           // hitsound lane: { held, lead, renderMs }
  };
  if (q.get('dev') === '1') {
    // DEV ONLY (drivers and testing): never reachable without ?dev=1
    window.__realms.dev = {
      xp(n) { if (playerId != null) world.grantXp(playerId, n, 'quest'); },
      level(L) { if (playerId != null) world.setLevel(playerId, L); },
      gold(n) { const e = world.get(playerId); if (e) e.gold = (e.gold || 0) + n; },
      /** a bag item for drivers (phone item-card check): an item id from content.items */
      item(id, qty = 1) { const e = world.get(playerId); if (e) return bagAdd(e, id, qty, null, content); return 0; },
      /** glyph stones into the pouch (no drops are wired yet): glyphs('AOGS', 2) */
      glyphs(letters = 'ASHVOW', qty = 1) { const e = world.get(playerId); let n = 0; if (e) for (const L of String(letters).toUpperCase()) if (content.items[`glyph_${L.toLowerCase()}`]) n += bagAdd(e, `glyph_${L.toLowerCase()}`, qty, null, content); return n; },
      hp(n) { const e = world.get(playerId); if (e && !e.dead) e.hp = Math.max(1, Math.min(e.hpMax, n)); },
    };
    if (replay) replay.recorder.devTouch(window.__realms.dev);   // a dev write mid-recording drops that recording
    if (replay) window.__realms.replay = replay;                 // drivers
    if (chron) window.__realms.chronicle = chron;                // wave 9 chronicle: drivers
  }
  document.title = 'Lexicon Realms';
}

boot().catch((err) => {
  console.error(err);
  const pre = document.createElement('pre');
  pre.style.cssText = 'color:#f6f4ee;background:#14101e;padding:16px;position:fixed;inset:0;margin:0;white-space:pre-wrap';
  pre.textContent = `Lexicon Realms failed to start:\n${err && err.stack || err}`;
  document.body.appendChild(pre);
  window.__realms = { error: String(err && err.stack || err) };
});
