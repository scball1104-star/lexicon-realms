// The UI controller: title -> character select / creation -> game; the HUD; menu windows; mouse, keyboard and
// touch routing in front of src/input/ (UI events are handled first and stopped, everything else reaches input).
//
//   const ui = await createUI({ canvas, font, zones, zoneNames, storage, touch, hooks })
//   hooks: { enterWorld(char) -> playerId, command(cmd), input (createInput object), setZoom(z), logout(), getLayout(),
//            hostGame(char), joinGame(char), namePlates() -> [{ x, y, name, dead }] (online co-op, docs/NET.md) }
//   ui.draw(ctx, vm, snap, timeSec)   once per frame, inside renderer.drawHud (the HUD layer)
//   ui.handleEvents(events)           sim events -> chat / combat log
//   ui.mode                           'title' | 'select' | 'create' | 'game'
//
// The HUD layer has the same pixel density as the world (CONTRACTS section 10, decided 2026-11-19): 640x360, or in 3D the
// whole window at that scale with the HUD at its edges and the 640x360 window designs centred (2026-11-21).
import { loadUiArt } from './uiassets.js';
import { createGfx } from './gfx.js';
import { shareIcons } from './debuffs.js';
import { createCharArt } from './charsprite.js';
import { createMinimapBook, createMapPass } from './minimap.js';
import { cleanZoom, stepZoom, canStep, createZoomWheel } from './minizoom.js';   // minizoom (row 230): the minimap's zoom, saved on the device
import { createHud, drawTooltip, drawQuestMark, drawGoalArrow } from './hud.js';
import { arrowMode } from './questnav.js';
import { hudLayout, hitPx, inRect, menuRect, designOrigin, cascadePlace, W, H, BAR, safeInsetHud } from './layout.js';
import { tomeLayout } from './tome/layout.js';   // hudgrand: the Grand tome HUD's boxes (Settings: Interface style)
import { applyHud, cleanLayouts, profileKey } from './hud_move.js';   // hudmove: the player's own HUD layout
import { createPieceLayer } from './hud_layer.js';
import { createHudEdit } from './hud_edit.js';
import { buildHudModel } from './uivm.js';
import { createMapMove } from './mapmove.js';   // drag and zoom the world map
import { drawCharacter, drawBags, drawQuestLog, drawMap, drawOptions, itemCard, itemTooltip } from './menus.js';
import { drawHelp } from './help.js';
import { drawTalents } from './talents.js';
import { drawTalents2, isBuilds2, b2Class, b2FailText, keystoneSlots, talentsBadge } from './talents2.js';
import { PM, loadLinksUI, loadCallingUI } from './progression_lazy.js';   // skill links and Epithets: toasts (loaded with a flag)
import { B2_ABILITIES } from '../data/builds2.js';
import { drawTitle, drawSelect } from './title.js';
import { createLookUI } from './create_screen.js';   // wave 6: the new creation screen and the mirror (customization kit)
import { createCharStore, loadOptions, saveOptions, validateName, snapDaily, CHAR_KEY, askPersist } from './save.js';
import { createBackupUI } from './backup_ui.js';   // saves lane: Back up hero, Restore hero, automatic copies, the Home Screen notice
import { createPlaytest } from './playtest.js';   // playtest lane: Scott's playtest card after 20 min of play, Options: Playtest notes
import { routeKey, rebind, effectiveBinds, keyLabel } from './keymap.js';
import { eventLines } from './eventlog.js';
import { drawDialog, dialogFromInteract, dialogRectFor } from './dialog.js';
import { drawChest, drawPouch } from './chest.js';
import { drawStoryCard } from './worldlife_ui.js';
import { deathPanel, readyCheck, shareOffers, tradeWindow, groupEvent } from './group_ui.js';
import { createProfUI } from './prof_ui.js';
import { createGlyphUI } from './glyph_ui.js';
import { createWordDoorUI } from './worddoor_ui.js';   // word doors (wave 8 glyphdoor)
import { createRiddleUI } from './riddle_ui.js';   // wave 9 riddles
import { setQuests, npcInfo, questInfo as questInfoById, setGameData, setItems, setSets, setWornEquip, abilityInfo, abilityTooltip, classInfo, classOrder, itemInfo, talentTree, talentState, canUnlearn, talentPointsAt, xpToNext, setAbilityContent, liveStats, resourceWord } from './gamedata.js';
import { demoState, demoLog } from './demo.js';
import { placeAt } from '../data/maps/compose.js';
import { START_REALMS } from '../data/rootbound.js';   // big world: the welcome line of a hero who starts in a realm
import { createUiSounds } from '../audio/ui_sounds.js';   // menu sounds (pure observer; hooks.sound plays them)
import { applySkin, skinFromOptions, textSizeFrom } from './skin.js';   // wave 6 uiskin: Lantern and Vellum, text size
import { createTome } from './tome/tome.js';   // wintome: the Grand tome windows on a hi-res layer (options.hudStyle)
import { createTalkUI } from './talk_ui.js';   // wave 6 quest scenes: the talk panel and flourishes (view.talk)
import { createOnboard } from './onboard.js';   // wave 7 onboarding: by-doing hints for a new hero (Help turns them off)
import { createEmoteUI } from './emote_ui.js';   // wave 7 anim: Space jumps, the G emote ring, the portrait long press
import { createPhotoUI } from './photo_ui.js';   // wave 8 photo: photo mode and postcards (main.js lends it the camera)
import { createRiftUI } from './rift_ui.js';   // wave 10 drift: the Rift Stone card and the chip in a rift
import { createDescentUI } from './descent_ui.js';
import { setFailText } from './eventlog.js';   // BACKLOG 219: the Long Descent's door, chest, landing and end cards
import { createDelveUI } from './delve_ui.js';   // wave 10 dflow: the door card, Call the party, the run summary
import { createDepthUI } from './depth_ui.js';   // wave 10 dtiers: the depth rows, the run strip, the friends' board, the coffer
import { createChatUI } from './chat_ui.js';   // wave 8 talk: chat window, bubbles, Say sheet, a friend's card (co-op only)
import { createNotesUI } from './notes_ui.js';   // wave 9 notes: lantern notes (the seals, the writer, the reader)

import { createSecondUI } from './second_ui.js';   // wave 9 second: the phone screen's tabs, the PC's Phone chip
import { markPage } from './page_marks.js';   // wave 9 fixes: the co-op bar steps aside for a phone's open window
import { createDlootUI } from './dloot_ui.js';   // wave 10 dloot: the drop's columns, tags, banner and card
import { createBossHud, bossFrameRect } from './boss_hud.js';   // wave 10 dbosses: the boss fight call-out
import { NEWS } from '../data/news.js';   // the welcome screen's New this week card (title.js)
import { createDoorHint, doorHintLine } from './wdoor_marks.js';   // wdoorux: a line at a shut word door
import { createMistCue, mistLines } from './mist_cue.js';   // mistcue: a boss in the mist for its packs, the lines that say so
import { marginRuns } from './margin_marks.js';   // cap 50: the Far Margin's drafted ground shows blank on the minimap

const SIDE = ['character', 'bags'];
const CENTER = ['talents', 'quests', 'map', 'menu', 'help', 'prof', 'glyphs'];
// a phone draws its (one) window in this order, as before the desktop cascade (uiwin)
// uiwin: on a phone Talents is in the menu tray (the button with three bars), so the words say both steps
const TOUCH_TALENTS = 'menu, then the star';
const PHONE_ORDER = ['quests', 'map', 'talents', 'menu', 'help', 'prof', 'glyphs'];

export async function createUI({ canvas, font, zones, zoneNames = {}, storage = null, touch = false, hooks = {}, demo = null }) {
  const art = await loadUiArt({ font });
  const g = createGfx(art);
  shareIcons(g);   // foedebuffs: the 3D renderer draws party debuffs under a foe's bar with this same icon art
  // window style and text size (wave 6 uiskin, src/ui/skin.js): Settings rows; ?skin= and ?text= in the link override them
  const skinQ = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
  const charArt = createCharArt(art);
  // map art (D:\LQOnline\mapart\BRIEF.md look A): the vellum minimap and world map, drawn at screen resolution by the
  // map pass (main.js runs it under the HUD layer). ?mapart=0 keeps today's maps (review and comparison).
  const mapBook = createMinimapBook(zones, null, skinQ && skinQ.get('mapart') === '0' ? { art: false } : {});
  const mapPass = mapBook.art ? createMapPass(mapBook, (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }) : null;
  const hud = createHud({ g, charArt, mapBook, mapPass });
  // heroes lane (BACKLOG 239): a hero another tab entered since this one is not saved over (a line that stays while it
  // lasts, drawn below), the tab takes the hero back once the other tab lets go (a notice), a refused write says so (at
  // most every 2 minutes), and the list follows another tab's changes (the 'storage' event below)
  let saveFailAt = -1e9;
  const store = createCharStore(storage, {
    onResume: (id, c) => toast(`This tab is saving ${c.name} again.`, 5),   // DRAFT (Scott)
    onWriteFail: () => { const t = Date.now(); if (t - saveFailAt > 120000) { saveFailAt = t; toast('Could not save: this device\'s storage is full or blocked. Back up your hero (Options).', 8); } },   // DRAFT (Scott)
  });
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('storage', (ev) => { if (ev.key === CHAR_KEY || ev.key === null) store.sync(); });
  // heroes lane: a tab that closes lets go of its hero, so a tab still holding it takes it back at once (store.release)
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('pagehide', () => { if (st.charId != null) store.release(st.charId); });
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('pageshow', (ev) => { if (ev.persisted && st.charId != null) store.reclaim(st.charId); });   // back from the back-forward cache
  /** heroes lane: the line shown while this tab is not saving its hero (another tab entered it). DRAFT (Scott) */
  const staleLine = (name) => `This tab is not saving ${name}: ${name} was opened in another tab. Pick ${name} on Heroes to play here.`;
  const lastKept = new Map();          // heroes lane: hero id -> when the last good copy was last kept for it (once a minute)
  let options = loadOptions(storage);
  const hudQ = skinQ && ['classic', 'tome'].includes(skinQ.get('hud')) ? skinQ.get('hud') : null;   // hudgrand: ?hud=classic|tome (QA, the shots)
  applySkin(g, art, skinFromOptions(options, skinQ));
  const tome = createTome(g);   // wintome: dispatchers on g; the HUD layer and Classic draw exactly as before
  let bossCardDraw = null;     // wave 6: the boss intro card (main.js sets ui.bossCard)
  const scratchC = document.createElement('canvas');
  const scratch = (w, h) => { if (scratchC.width < w || scratchC.height < h) { scratchC.width = w; scratchC.height = h; } return scratchC; };
  const zoneList = Object.keys(zones).map((id) => ({ id, name: zoneNames[id] || id }));

  // ---- state
  const st = {
    mode: 'title', open: new Set(), hover: null, regions: [], toast: null, chatScroll: 0, trackerCollapsed: false,
    confirm: null, rebinding: null, talentSel: null, questSel: null, navQuest: null, mapZone: null, joystick: null, pressed: null,
    name: '', nameFocus: false, cls: null, look: 0, err: null, selId: null, charId: null, longTip: null, itemPick: null,
    drag: null, metrics: { cssPerHud: 1, touch }, now: 0,
    dialog: null, untracked: new Set(), trained: new Set(), hint: null, levelUp: null, quiet: { text: null, t: -99 }, chatFade: 0,
    // uiwin: the phone's menu tray (closed: one button on the top edge), and each open desktop window's cascade offset
    // from its own spot (design px; set when it first draws, dropped when it closes) with its last drawn footprint
    trayOpen: false, winOff: {}, winBox: {},
  };
  // PLACEHOLDER state for SPEC fields the sim does not send yet (quests, bag, equip, gold, talents). See uivm.js.
  const local = { quests: [], bag: { size: 16, items: [] }, equip: {}, gold: 0, talents: {} };
  let demoExtra = null;
  if (demo) {
    demoExtra = demoState(demo);
    Object.assign(local, { quests: demoExtra.quests, bag: demoExtra.bag, equip: demoExtra.equip, gold: demoExtra.gold, talents: demoExtra.talents || {} });
  }
  const log = demo ? demoLog(demo === 'worst') : [];
  let lastModel = null, playerId = null, lastSnap = null;
  let dollReq = null;   // this frame's Character window turntable request (inset over the world), or null

  // hidden text field: brings up the phone keyboard and handles IME / paste on desktop
  const nameInput = document.createElement('input');
  Object.assign(nameInput, { type: 'text', maxLength: 16, autocomplete: 'off', spellcheck: false });
  nameInput.setAttribute('autocapitalize', 'words');
  nameInput.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;border:0;padding:0;pointer-events:none;';
  document.body.appendChild(nameInput);
  nameInput.addEventListener('input', () => { st.name = nameInput.value; st.err = null; });
  nameInput.addEventListener('blur', () => { st.nameFocus = false; });

  const toast = (text, secs = 2.5) => { st.toast = { text, until: st.now + secs }; };
  const mistCue = createMistCue();   // mistcue: the first blocked blow or spell, and the mist lifting (src/ui/mist_cue.js)
  const doorHint = createDoorHint({ every: 60000 });   // wdoorux: once per door per copy, again after 60 s
  // an HTML panel over the canvas (src/net/netui.js, data-overlay) owns its own keys and clicks
  const overlayEv = (ev) => !!(ev && ev.target && ev.target.closest && ev.target.closest('[data-overlay]'));
  const say = (ch, text, extra = null) => { log.push(extra ? { ch, text, ...extra } : { ch, text }); if (log.length > 200) log.splice(0, log.length - 200); st.chatScroll = 0; };
  const localOnly = () => !!demoExtra || !(lastSnap && playerId != null && (lastSnap.entities.find((e) => e.id === playerId) || {}).talents);
  const send = (cmd) => { if (hooks.command) hooks.command(cmd); };
  const uiSnd = createUiSounds((k) => { if (hooks.sound) hooks.sound(k); });
  const talkUi = createTalkUI({ g, zones, zoneNames, hooks, options: () => options });
  const onb = createOnboard({ g, store, options: () => options, hooks });   // wave 7 onboarding (src/ui/onboard.js)
  const emoteUi = createEmoteUI({ g, st, send, say: (ch, t) => say(ch, t), photo: (p) => photoUi.open(p) });
  const photoHooks = { releaseMove: (codes) => { if (hooks.input) for (const c of codes) hooks.input.release(c); } };
  const photoUi = createPhotoUI({ g, st, send, say: (ch, t) => { say(ch, t); toast(t); }, hooks: photoHooks });   // wave 8 photo
  const delveUi = createDelveUI({ g, st, send, toast, act: new Proxy({}, { get: (_, k) => (typeof act !== 'undefined' ? act[k] : undefined) }) });   // wave 10 dflow
  const delveItems = { items: new Proxy({}, { get: (_, id) => (typeof id === 'string' ? itemInfo(id) : undefined) }), mobs: {} };
  const bossHud = createBossHud({ g });   // wave 10 dbosses
  const riftUi = createRiftUI({ g, send, toast });   // wave 10 drift
  const descentUi = createDescentUI({ g, send, toast });   // BACKLOG 219 (hooks from main.js: ui.setDescent)
  // taming slice 1 (?tame=1): the ask, the name card, the friend line; null with the flag off (nothing drawn, no new words)
  const TMD = hooks.taming || null;
  const tameUi = TMD ? TMD.createTameUI({ g, send, toast, say, words: TMD.TAME_STRINGS, names: TMD.BEAST_NAMES, skill: TMD.TAME_ID }) : null;
  if (TMD) setFailText(TMD.TAME_STRINGS.fail);
  // Under the Water (?underwater=1): the breath bar, ring and Rise button load the first time a snapshot has a `swim` HUD
  // block (src/ui/breath.js, a dynamic import: never on the first load, never without the flag)
  const breath = { ui: null, loading: false, held: [] };
  function breathFor(h) {
    if (!h || !h.swim || breath.ui || breath.loading) return;
    breath.loading = true;
    import('./breath.js').then((mod) => {
      breath.ui = mod.createBreathUI({ g, send, say, toast });
      for (const [ev, me] of breath.held.splice(0)) breath.ui.onEvent(ev, me);
    }).catch((err) => { breath.loading = false; console.warn('Lexicon Realms: the breath bar did not load', err); });
  }

  // Quest Board (?questboard=1): the board window loads the first time a snapshot's HUD block carries the longer quest log
  // (src/ui/questboard_ui.js, a dynamic import: never on the first load, never without the flag)
  const qboard = { ui: null, loading: false };
  function boardFor(h) {
    if (!h || !h.questMax || qboard.ui || qboard.loading) return;
    qboard.loading = true;
    import('./questboard_ui.js').then((mod) => { qboard.ui = mod.createBoardUI({ g, toast, say }); })
      .catch((err) => { qboard.loading = false; console.warn('Lexicon Realms: the quest board window did not load', err); });
  }

  const depthUi = createDepthUI({ g, send, toast });   // wave 10 dtiers (after delveUi: its rows go on dflow's door card)
  const chatUi = createChatUI({ g, st, log, options: () => options, setShown: (v) => act.setOption('chat', v), keyName: () => keyLabel(effectiveBinds(options.binds).chat),
    tomeLabel: (r, label, n) => hud.tome.chatToggle(r, label, n) });   // hudgrand: the Grand tome letters the toggle   // wave 8 talk (coop.js turns it on and feeds it)
  const notesUi = createNotesUI({ g, st });   // wave 9 notes (main.js wires it: src/ui/notes_wire.js)

  const secondUi = createSecondUI({ g, st, log });   // wave 9 second (src/net/second_coop.js drives it)

  const dlootUi = createDlootUI({ g, st, act: { useItem: (i) => act.useItem(i) } });   // wave 10 dloot (act is made below)

  // hudmove (2026-12-21): Settings, Edit HUD: every piece can be dragged and resized (hud_edit.js); hud_move.js puts the
  // saved places on the layout and hud_layer.js draws the moved pieces
  const pieceLayer = createPieceLayer();
  let hudRaw, hudClean = null;
  const hudSaved = () => { if (options.hudLayout !== hudRaw || !hudClean) { hudRaw = options.hudLayout; hudClean = cleanLayouts(hudRaw); } return hudClean; };
  const hudEdit = createHudEdit({ g, toast, opts: () => ({ chatBig: chatUi.active }), key: () => profileKey(st.metrics.touch, tomeStyle()), saved: hudSaved,
    save: (all) => act.setOption('hudLayout', all) });

  // ---- the action surface menus and screens call
  const act = {
    store, toast,
    go(mode) {
      st.mode = mode; st.confirm = null; st.err = null;
      if (mode === 'create') { st.name = ''; nameInput.value = ''; st.cls = null; st.look = 0; st.start = null; st.app = null; st.lookTab = null; st.yaw = 0.5; if (!st.metrics.touch) act.focusName(); }
      else { nameInput.blur(); st.nameFocus = false; }
    },
    /** Phone full screen: the Fullscreen API where the browser has it (Android, iPad); an iPhone browser has none, so
     *  the title shows how to add the game to the home screen, which opens it with no browser bars. */
    canFullscreen() {
      if (typeof document === 'undefined' || typeof window === 'undefined') return false;
      const standalone = window.navigator.standalone || (window.matchMedia && window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches);
      return !standalone && !(document.fullscreenElement || document.webkitFullscreenElement);
    },
    fullscreen() {
      const d = document, el = d.documentElement;
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (req && (d.fullscreenEnabled || d.webkitFullscreenEnabled)) {
        try {
          const p = req.call(el, { navigationUI: 'hide' });
          const lock = () => { try { const o = screen.orientation; if (o && o.lock) o.lock('landscape').catch(() => {}); } catch { /* not offered */ } };
          if (p && p.then) p.then(lock, () => { st.fsHelp = true; }); else lock();
        } catch { st.fsHelp = true; }
      } else st.fsHelp = true;
    },
    focusName() { nameInput.value = st.name || ''; nameInput.focus({ preventScroll: true }); st.nameFocus = true; },
    create() {
      const r = store.add({ name: st.name, cls: st.cls, look: st.look, start: st.start === 'willowmere' ? 'willowmere' : 'realm', app: st.app || null,
        ...(hooks.species ? { species: st.species || hooks.species.DEFAULT_SPECIES } : {}) });   // species slice 1 (?species=1): Hearthkin unless picked
      if (!r.ok) { st.err = r.reason; return; }
      nameInput.blur();
      act.enter(r.char.id);
    },
    /** Online co-op (character select): host a game with this hero (it enters the world first), or join a friend's. */
    host(id) {
      const c = store.get(id);
      if (!c) return;
      act.enter(id);
      if (hooks.hostGame) hooks.hostGame(store.get(id));
    },
    join(id) { const c = store.get(id); if (c && hooks.joinGame) hooks.joinGame(c); },
    /** Options: Invite a friend (drop-in, src/net/dropin.js); canInvite false for a hero in a friend's game. */
    invite() { act.close('menu'); if (hooks.invite) hooks.invite(); },
    canInvite: () => !!hooks.invite && !(hooks.canInvite && !hooks.canInvite()),
    enter(id) {
      store.sync();            // heroes lane: the hero as stored now (another tab may have played it since this tab loaded)
      const c = store.get(id);
      if (!c) return;
      snapDaily(storage, c);   // the day's automatic copy, as the hero was before this play (Restore hero lists them)
      store.touch(id);
      store.keepLast(); lastKept.set(id, Date.now());   // heroes lane: the last good copy (save.js LAST_KEY)
      if ((c.played || 0) >= 600) askPersist(undefined, storage);   // heroes lane: ask the browser to keep the saves (once a device, never Firefox)
      st.charId = id; st.playMark = Date.now(); st.friendsOpen = false; st.open.delete('menu');
      playerId = hooks.enterWorld ? hooks.enterWorld(c) : null;
      st.mode = 'game'; st.open.clear(); st.dialog = null; st.trained = new Set();
      if (tameUi) tameUi.reset();   // taming slice 1: no card carried in from another hero
      // species slice 1 (?species=1): a hero with no species yet gets the one-time card (Hearthkin picked first)
      st.speciesCard = hooks.species && !c.species && !(c.state && c.state.species) && playerId != null ? { char: id, pick: hooks.species.DEFAULT_SPECIES } : null;
      st.navQuest = c.navQuest || null; st.questSel = null; st.mapZone = null;
      log.length = 0;
      if (!c.state) {
        // a brand-new hero: a short welcome and, once per hero, the controls card
        if (c.start === 'realm' && START_REALMS[c.cls]) say('system', `Welcome to ${START_REALMS[c.cls].name}, ${c.name}. ${START_REALMS[c.cls].welcome || 'Ottilie the Head Archivist has a word for you: look for the gold ! over her head.'}`);
        else say('system', `Welcome to Willowmere, ${c.name}. Hob the innkeeper has a word for you: look for the gold ! over his head.`);
      } else say('system', `Welcome back, ${c.name}.`);
      onb.start(c);   // wave 7: by-doing hints stand in for the controls card while they are on (Help turns them off)
      if (!c.hinted) { if (!onb.live) st.hint = { t0: st.now }; store.update(id, { hinted: true }); }
    },
    /** species slice 1: the one-time card's choice, on the stored hero too (the sim's copy rides in state). */
    setSpecies(id, sp) { if (store.get(id)) store.update(id, { species: sp }); },
    /** Back up hero (Heroes card, Options in the world): the copy code and file. In the world it saves the hero first. */
    backupHero(id = st.charId) { if (id == null) return; backupUi.backup(id, { before: st.mode === 'game' && id === st.charId ? () => saveProgress() : null }); },
    /** Restore hero (welcome screen with no hero, Heroes screen): paste a code, choose a file, or an automatic copy. */
    restoreHero() { backupUi.restore(); },
    close(id) { if (id === 'dialog') { act.closeDialog(); return; } st.open.delete(id); st.confirm = null; st.rebinding = null; st.talentSel = null; },
    send,
    closeDialog() { if (st.dialog && st.dialog.page === 'vendor') st.open.delete('bags'); st.dialog = null; st.confirm = null; },
    // ---- the Lantern Chest (chest.js; src/sim/storage.js): every move is a sim command naming the chest it is at
    closeChest() { if (st.chest) st.open.delete('bags'); st.chest = null; st.confirm = null; st.itemPick = null; },
    /** Store bag slot i in a tab ('hero' | 'shared'). */
    chestStore(i, tab = 'hero') {
      const it = lastModel && lastModel.bag.items[i];
      if (!st.chest || !it) return;
      if (it.kind === 'quest') { toast('Quest items stay in the quest bag.'); return; }
      send({ t: 'chest_store', chest: st.chest.ent, tab, bag: i, item: it.item, ...(it.uid != null ? { uid: it.uid } : {}) });
    },
    chestTake(tab, index, item) { if (st.chest) send({ t: 'chest_take', chest: st.chest.ent, tab, index, item }); },
    chestMove(tab, index, item) { if (st.chest) send({ t: 'chest_move', chest: st.chest.ent, tab, index, item }); },
    /** A glyph stack: kind 'store' (pouch -> tab), 'take' (tab -> pouch) or 'move' (to the other tab); one = a single stone. */
    chestGlyph(kind, tab, glyph, one = false) { if (st.chest) send({ t: `chest_${kind}`, chest: st.chest.ent, tab, glyph, ...(one ? { qty: 1 } : {}) }); },
    chestRow(tab) { if (st.chest) send({ t: 'chest_row', chest: st.chest.ent, tab }); },
    chestSort(tab) { if (st.chest) send({ t: 'chest_sort', chest: st.chest.ent, tab }); },
    /** Ask the npc again (fresh quest lists after accept / turn-in), staying on the main page. */
    refreshDialog() { if (st.dialog) { const ent = st.dialog.ent; st.dialog.page = 'main'; st.dialog.quest = null; send({ t: 'interact', id: ent }); } },
    /** Quest Board (?questboard=1): the board window (src/ui/questboard_ui.js) once loaded, else null. */
    get board() { return qboard.ui; },
    /** Mounts: Z or the horseshoe. On a mount: get off. Else summon (the sim says no in a fight or indoors). */
    mount() {
      const p = lastModel && lastModel.player;
      if (p && !p.mount && p.inCombat) { quietSay("You can't summon a mount in combat."); return; }
      send({ t: 'mount' });
    },
    /** peydoor (BACKLOG 226): leave a dungeon or cave (the sim says no elsewhere); cancel: stop the 3 s channel. */
    leaveZone(cancel = false) {
      const p = lastModel && lastModel.player, z = lastModel && lastModel.zone;
      if (!cancel && !(z && (z.kind === 'dungeon' || z.kind === 'cave'))) { quietSay('You are not in a dungeon or cave.'); return; }
      send(cancel || (p && p.leaving) ? { t: 'leave_zone', cancel: true } : { t: 'leave_zone' });
    },
    /** peydoor (BACKLOG 227): Space, or the phone's Dash button. */
    dash() { send({ t: 'dash' }); },
    openVendor() { if (!st.dialog) return; st.dialog.page = 'vendor'; st.dialog.scroll = 0; st.open.add('bags'); },
    sellJunk() {
      if (!st.dialog || !lastModel) return;
      // highest index first so the earlier indexes stay valid while the sim applies them in order
      lastModel.bag.items.map((it, i) => [it, i]).filter(([it]) => it && it.kind === 'junk').reverse()
        .forEach(([it, i]) => send({ t: 'sell', npc: st.dialog.ent, bag: i, item: it.item, ...(it.uid != null ? { uid: it.uid } : {}) }));
    },
    dismissHint() { st.hint = null; },
    /** The skill bar: `bar_set { slot, entry }` (entry `item:<id>`, an ability id, or null: clears an item, takes a skill
     *  off the bar). */
    barSet(slot, entry) { send({ t: 'bar_set', slot, entry: entry ?? null }); },
    /** Move what is on slot `from` to slot `to` (`bar_set { slot: to, from }`); an occupied slot swaps. */
    barMove(from, to) { send({ t: 'bar_set', slot: to, from }); },
    /** Take a skill or item off the bar; a skill goes to the Character window's spare skills. */
    barTakeOff(slot) {
      const s = lastModel && (lastModel.bar || [])[slot - 1];
      act.barSet(slot, null);
      if (s && s.ability) toast(`${s.name || 'The skill'} is off the bar. Find it in Character, Spare skills.`, 3);
    },
    /** Phone: Put on bar for a spare skill, or Move for a bar slot (from): the bar slots light up until one is tapped. */
    barPickEntry({ entry, name, from = null }) {
      st.barPick = { entry, name, from };
      st.itemPick = null; st.slotCard = null;
      if (st.metrics.touch) st.open.clear();
    },
    /** Phone (the bag card): "Put on bar" asks which slot next; the bar slots light up until one is tapped. */
    barPickStart(itemId) {
      st.barPick = { entry: `item:${itemId}`, name: (itemInfo(itemId) || { name: itemId }).name };
      st.itemPick = null; st.slotCard = null;
      if (st.metrics.touch) st.open.clear();          // the phone's bar is under the windows: show it
    },
    barPickCancel() { st.barPick = null; },
    /** Settings: Edit HUD. Not in a fight; the world goes on, so it closes by itself when one starts (hudEdit.frame). */
    editHud() {
      const p = lastModel && lastModel.player;
      if (st.mode !== 'game' || !p) return;
      if (p.inCombat || p.dead) { toast("You can't edit the HUD in a fight."); return; }
      if (st.dialog) act.closeDialog();
      if (st.chest) act.closeChest();
      st.open.clear(); st.confirm = null; st.itemPick = null; st.trayOpen = false; st.barPick = null; st.slotCard = null; st.hint = null; st.joystick = null; st.pressed = null;
      if (hooks.input) for (const c of ['KeyW', 'KeyA', 'KeyS', 'KeyD']) hooks.input.release(c);
      hudEdit.open();
    },
    toggle(id) {
      if (st.open.has(id)) { act.close(id); st.itemPick = null; return; }
      if (CENTER.includes(id)) for (const c of CENTER) st.open.delete(c);
      if (st.metrics.touch) st.open.clear();         // one window at a time on a phone
      st.open.add(id); st.confirm = null; st.itemPick = null;
      if (id === 'map') { st.mapZone = null; st.mapWhole = false; st.mapCenter = null; }   // map art: opens zoomed on your area
    },
    /** The selected quest (questnav.js): the map, the minimap arrow and the gold arrow in the world follow it. Saved
     *  with the character. */
    selectQuest(id) {
      st.navQuest = id || null; st.questSel = id || st.questSel;
      if (st.charId != null) store.update(st.charId, { navQuest: st.navQuest });
    },
    /** Select a quest and open the map on the zone of its goal (quest log "Show on map", tracker rows, the map list). */
    showOnMap(id) {
      act.selectQuest(id);
      if (!st.open.has('map')) act.toggle('map');
      st.mapZone = null; st.mapWhole = false; st.mapCenter = 'goal';   // the map opens on the selected quest's goal, zoomed
    },
    learnTalent(id) {
      send({ t: 'learn_talent', talent: id });
      if (localOnly()) { local.talents = { ...local.talents, [id]: (local.talents[id] || 0) + 1 }; }
    },
    unlearnTalent(id) {
      send({ t: 'unlearn_talent', talent: id });
      if (localOnly()) { const n = (local.talents[id] || 0) - 1; const nt = { ...local.talents }; if (n > 0) nt[id] = n; else delete nt[id]; local.talents = nt; }
    },
    respec() { send({ t: 'respec' }); if (localOnly()) local.talents = {}; toast('Talents reset.'); },
    /** Builds 2 commands (talents2.js): remembered so a refusal can be worded ("Nothing to undo." vs "Nothing to reset."). */
    b2(cmd) { st.b2Last = cmd.t.replace(/^b2_/, ''); send(cmd); },
    abandonQuest(id) {
      send({ t: 'quest_abandon', quest: id });
      if (lastModel && lastModel.live) return;        // the sim's quest event writes the log line
      const q = local.quests.find((o) => o.id === id);
      local.quests = local.quests.filter((o) => o.id !== id);
      if (q) say('system', `Quest abandoned: ${q.name}`);
    },
    trackQuest(id, on) {
      if (lastModel && lastModel.live) {
        const tracked = lastModel.quests.filter((q) => q.tracked).length;
        if (on && tracked >= 5) { toast('You can track 5 quests at once.'); return; }
        if (on) st.untracked.delete(id); else st.untracked.add(id);
        return;
      }
      const tracked = local.quests.filter((q) => q.tracked !== false).length;
      if (on && tracked >= 5) { toast('You can track 5 quests at once.'); return; }
      local.quests = local.quests.map((q) => (q.id === id ? { ...q, tracked: on } : q));
    },
    useItem(i, hand = null) {
      if (lastModel && lastModel.live) {
        const it = lastModel.bag.items[i];
        if (!it) return;
        const ref = { bag: i, item: it.item, ...(it.uid != null ? { uid: it.uid } : {}) };   // uid: fix pass 1
        if (st.chest && lastModel.storage) { act.chestStore(i, st.mods && st.mods.shift ? 'shared' : st.chest.tab || 'hero'); return; }
        if (st.dialog && st.dialog.page === 'vendor') {
          if (it.kind === 'quest' || !it.value) { toast('The vendor will not buy that.'); return; }
          send({ t: 'sell', npc: st.dialog.ent, bag: i, item: it.item, ...(it.uid != null ? { uid: it.uid } : {}) });
          return;
        }
        // a dagger for a two-dagger class: ask which hand (the bags window shows Main hand / Off hand)
        if (!hand && act.twoHandPick(it)) { st.handPick = i; return; }
        st.handPick = null;
        // greatbag: all four bag places taken: the card asks which worn bag this one replaces
        if (it.kind === 'bag' && (lastModel.bag.bags || []).length >= (lastModel.bag.maxBags || 4)) { st.itemPick = { kind: 'bagswap', key: i, id: it.uid != null ? it.uid : it.item }; return; }
        if (it.slot || it.kind === 'bag') send({ t: 'equip', ...ref, ...(hand ? { slot: hand } : {}) });
        else if (it.use) send({ t: 'use_item', ...ref });
        else toast(`${it.name} cannot be used.`);
        return;
      }
      const it = local.bag.items[i];
      if (!it) return;
      const info = itemInfo(it);
      if (info.slot) {
        send({ t: 'equip', bagSlot: i, item: info.id });
        const prev = local.equip[info.slot] || null;
        local.equip = { ...local.equip, [info.slot]: { ...it, qty: 1 } };
        local.bag.items[i] = prev;
        toast(`Equipped ${info.name}.`);
      } else if (info.use) { send({ t: 'use_item', bagSlot: i, item: info.id }); toast(`Used ${info.name}.`); }
      else toast(`${info.name} cannot be used.`);
    },
    /** Can this bag item go in either hand (daggers for the Inkblade)? */
    twoHandPick(it) {
      const p = lastModel && lastModel.player;
      return !!(it && p && (it.weaponType === 'dagger' || it.weaponType === 'daggers') && p.cls === 'inkblade');
    },
    /** greatbag: worn bag `k` off, or the bag in slot `i` on over it (sim: refused when what you carry would not fit). */
    bagOff(k) { const id = lastModel && (lastModel.bag.bags || [])[k]; if (id) send({ t: 'unequip', slot: 'bag', index: k, item: id }); },
    bagSwap(i, k) {
      const it = lastModel && lastModel.bag.items[i], worn = (lastModel && lastModel.bag.bags) || [];
      if (it) send({ t: 'equip', bag: i, item: it.item, ...(it.uid != null ? { uid: it.uid } : {}), ...(worn[k] ? { over: k, overItem: worn[k] } : {}) });
    },
    unequip(slot) {
      if (lastModel && lastModel.live) { if (lastModel.equip[slot]) send({ t: 'unequip', slot }); return; }
      const it = local.equip[slot];
      if (!it) return;
      const free = local.bag.items.findIndex((x, k) => !x && k < local.bag.size);
      const idx = free >= 0 ? free : local.bag.items.length < local.bag.size ? local.bag.items.length : -1;
      if (idx < 0) { toast('Your bags are full.'); say('error', 'Your bags are full.'); return; }
      send({ t: 'unequip', slot });
      local.bag.items[idx] = it;
      const e = { ...local.equip }; delete e[slot]; local.equip = e;
    },
    setOption(key, v) {
      options = { ...options, [key]: v };
      // hudgrand: Interface style is one row of three looks: Grand tome (its windows are the Lantern ones), or a window
      // skin with the pixel HUD
      if (key === 'skin') options.hudStyle = 'classic';
      if (key === 'hudStyle' && v === 'tome' && options.skin === 'classic') { options.skin = 'lantern'; applySkin(g, art, skinFromOptions(options, skinQ)); }
      saveOptions(storage, options);
      if (key === 'zoom') { options.zoomSet = true; saveOptions(storage, options); if (hooks.setZoom) hooks.setZoom(v); }
      if (hooks.optionsChanged) hooks.optionsChanged(options);
      if (key === 'r3d' && hooks.setGraphics) hooks.setGraphics(v);
      if (key === 'skin') applySkin(g, art, skinFromOptions(options, skinQ));
    },
    logout() {
      saveProgress();
      if (st.charId != null) store.release(st.charId);   // heroes lane: another tab holding this hero takes it back
      if (hooks.heroLeft && st.charId != null) hooks.heroLeft(st.charId);   // cloud_live: the cloud save goes now, not in a minute
      if (hooks.logout) hooks.logout(playerId);
      playerId = null; st.charId = null; st.dialog = null; st.hint = null; st.mirror = null; st.open.clear(); lastModel = null; onb.stop();
      if (tameUi) tameUi.reset();   // taming slice 1: a card never outlives the hero it was for
      act.go(store.list().length ? 'select' : 'title');
    },
  };

  const backupUi = createBackupUI({ store, storage, toast, clsName: (id) => (classInfo(id) || {}).name || id,
    onImported: (c) => { if (st.mode === 'title' || st.mode === 'select') { st.selId = c.id; st.rosterOff = 0; act.go('select'); } },
    reloadShared: () => { if (hooks.reloadShared) hooks.reloadShared(); },
    cloud: () => (hooks.cloud ? hooks.cloud() : null), setCloudSaves: (v) => act.setOption('cloud', !!v) });   // cloud_live: the Cloud line, the hero's key in its code, a newer cloud save
  let homeChecked = false;   // the Home Screen notice: looked for once, on the first welcome screen
  // playtest lane (src/ui/playtest.js): the card's own key in localStorage, never the hero save; no network
  const playtest = createPlaytest({ storage, metrics: () => ({ touch: !!st.metrics.touch, big: textSizeFrom(options, st.metrics.touch, skinQ) === 'large' }),
    hero: () => { const m = lastModel; return m && m.player ? { level: m.player.level, cls: m.player.clsName, zone: m.zone && m.zone.name } : {}; } });
  act.playtestNotes = () => { act.close('menu'); playtest.openNotes(); };

  // professions (src/ui/prof_ui.js): the window (K), the trainer page, the gather / craft bar, node card and tracking
  const prof = createProfUI({ st, act, send, toast, say, storage, hero: () => (lastSnap && playerId != null ? { snap: lastSnap, id: playerId } : null) });
  // Inscriptions (src/ui/glyph_ui.js): the Margins window (J), its minimap button, a smith's "take a glyph out"
  const glyphs = createGlyphUI({ st, act, send, toast, say, hero: () => (lastSnap && playerId != null ? { snap: lastSnap, id: playerId } : null) });
  act.profOptions = (d) => [...prof.dialogOptions(d), ...glyphs.dialogOptions(d)];
  const wdoor = createWordDoorUI({ st, send, toast, say, hero: () => (lastSnap && playerId != null ? { snap: lastSnap, id: playerId } : null) });
  const riddleUI = createRiddleUI({ st, send, toast, say, storage, hero: () => (lastSnap && playerId != null ? { snap: lastSnap, id: playerId } : null),   // wave 9 riddles
    placeName: (z, tx, ty) => { const p = zones[z] ? placeAt(zones[z], tx, ty) : null; return (p && p.name) || zoneNames[z] || z; } });   // wave 9 riddles
  act.profOpen = (o) => prof.open(o);
  // the creation screen and the free mirror (src/ui/create_screen.js); the turntable request goes to main.js view.stage
  const looks = createLookUI({ st, act, send, toast, say, has3d: () => !!(hooks.has3d && hooks.has3d()), startGear: (cls) => (hooks.startGear ? hooks.startGear(cls) : {}), species: hooks.species || null,
    hero: () => (lastSnap && playerId != null ? lastSnap.entities.find((e) => e.id === playerId) || null : null), snap: () => lastSnap });

  /** Save the hero: the select-screen summary plus the full character (hooks.saveState: CONTRACTS 2.4 addPlayer restore). */
  function saveProgress() {
    if (st.charId == null || playerId == null) return;
    const nowMs = Date.now(), c0 = store.get(st.charId);
    const shown = typeof document === 'undefined' || document.visibilityState !== 'hidden';   // a tab in the background is not play
    if (c0 && st.mode === 'game' && shown) { const d = st.playMark ? Math.min(30, Math.max(0, (nowMs - st.playMark) / 1000)) : 0; if (d) c0.played = Math.round(((c0.played || 0) + d) * 10) / 10; }
    st.playMark = nowMs;
    const full = hooks.saveState ? hooks.saveState(playerId) : null;
    const e = full || (lastSnap && lastSnap.entities.find((o) => o.id === playerId));
    if (!e) return;
    saveHero(st.charId, e, !!full);
  }
  /** Store a hero's save (or its snapshot entity, full = false) under a stored character: the select-screen summary and
   *  the full restore. Online co-op calls it with the save a friend's game sent back (src/net/coop.js). */
  function saveHero(charId, e, full = true) {
    if (charId == null || !e || !store.get(charId)) return;
    const zoneWas = store.get(charId).zone;
    const tx = e.tx ?? Math.floor(e.x / 16), ty = e.ty ?? Math.floor(e.y / 16);
    const where = zones[e.zone] ? placeAt(zones[e.zone], tx, ty) : null;   // the select screen names the area, not the world
    // BACKLOG 219: a hero put away for a Long Descent run is locked: the store refuses, and nothing more happens here
    if (!store.update(charId, { level: e.level, xp: e.xp || 0, zone: e.zone, zoneName: (where && where.name) || zoneNames[e.zone] || e.zone, x: tx, y: ty,
      ...(full ? { state: e } : {}) })) return;
    if (full) snapDaily(storage, store.get(charId));   // a hero played past midnight gets the new day's copy too
    if (full && !(Date.now() - (lastKept.get(charId) || 0) < 60000)) { store.keepLast(); lastKept.set(charId, Date.now()); }   // heroes lane: once a minute
    // cloud_live: after the local save, the cloud copy (no wait; at most once a minute, at once on a zone change)
    if (full && hooks.heroSaved) { try { hooks.heroSaved(charId, store.get(charId), { zoneChanged: zoneWas != null && zoneWas !== e.zone }); } catch { /* the local save stands */ } }
  }

  // ---------------------------------------------------------------- drawing
  // ---- the welcome screen (title.js) and its 3D square (main.js titleView)
  const NEWS_KEY = 'lexiconRealms.newsSeen';
  let newsSeen = null;
  try { newsSeen = storage ? storage.getItem(NEWS_KEY) : null; } catch { newsSeen = null; }
  let buildTag = null;
  function titleEnv() {
    return {
      scene: hooks.titleLoad ? hooks.titleLoad() : null,   // { is3d, ready, k }: the square is drawn (ready) or loading (k)
      build: buildTag, news: NEWS, newsSeen: !!NEWS && newsSeen === NEWS.id,
      markNews: (id) => { newsSeen = id; try { if (storage) storage.setItem(NEWS_KEY, id); } catch { /* private mode */ } },
      itemInfo: (id) => itemInfo(id), questName: (id) => questInfoName(id),
    };
  }
  /** What main.js should stage in the square: the last hero (welcome) or the chosen one (Heroes); null = no scene. */
  function titleScene() {
    if (st.mode !== 'title' && st.mode !== 'select') return null;
    const list = store.list();
    const hero = st.mode === 'select' ? (list.find((c) => c.id === st.selId) || list[0] || null) : (list[0] || null);
    return { hero, frame: st.mode };
  }
  /** The layout with the player's own places and sizes on it (hud_move.js); with none, exactly the designed one. */
  function layoutNow() {
    if (st.mode !== 'game') return plainLayout(1);
    const P = hudEdit.on ? hudEdit.draft : hudSaved()[profileKey(st.metrics.touch, tomeStyle())];
    return applyHud(plainLayout(P.all), P, { chatBig: chatUi.active });
  }
  function plainLayout(all) {
    const l = hooks.getLayout ? hooks.getLayout() : null;
    const o = { touch: st.metrics.touch, minHit: st.metrics.touch ? hitPx(st.metrics.cssPerHud) : 15, W: (l && l.hudW) || W, H: (l && l.hudH) || H };
    // hudgrand: the Grand tome (the default) in play; the title screens and Classic keep today's layout
    if (st.mode === 'game' && tomeStyle()) return tomeLayout({ ...o, cssPerHud: st.metrics.cssPerHud, scale: o.touch ? Math.max(1, all) : all });
    return hudLayout(o);
  }
  /** hudgrand: Settings "Interface style": 'tome' (Grand tome, the default) or 'classic'; ?hud=classic|tome in the link wins. */
  function tomeStyle() { return (hudQ || options.hudStyle) !== 'classic'; }
  /** Phone: menu windows and the title screens are 640x360 designs; they open on the larger layer ('win'), play and
   *  the npc window use the big legible one ('big'). Desktop has one layer: 640x360, or in 3D the whole window at the
   *  same scale (camera.js `fill`), with the windows centred on it. */
  function hudMode() {
    if (!st.metrics.touch) return 'big';
    if (secondUi.on) return 'win';               // wave 9 second: the phone screen is all windows
    if (st.mode !== 'game') return 'win';
    if (st.chest) return 'win';
    if (st.mirror) return 'win';                 // the mirror screen is a creation-screen layout
    if (lastModel && lastModel.group && lastModel.group.trade) return 'win';     // the trade window is a 640x360 design
    for (const id of st.open) if (CENTER.includes(id) || SIDE.includes(id)) return 'win';
    return 'big';
  }
  /** Draw a 640x360 window design centred on a larger layer; its regions are shifted to layer px (a slider's drag gets
   *  design px back). On desktop the design also sees a 640x360 layer and the pointer in design px, so a window on the
   *  wide 3D layer looks and clamps its tooltips exactly as on a 640x360 one. */
  function centred(ctx, L, regions, fn, env) {
    const { x: ox, y: oy } = designOrigin(L.W, L.H);
    if (!ox && !oy) { fn(); return; }
    const n0 = regions.length;
    const swap = env && !L.touch ? { L: env.L, hover: env.hover } : null;
    if (swap) { env.L = { ...L, W, H }; env.hover = env.hover ? { ...env.hover, x: env.hover.x - ox, y: env.hover.y - oy } : null; }
    ctx.save(); ctx.translate(ox, oy);
    try { fn(); } finally { ctx.restore(); if (swap) { env.L = swap.L; env.hover = swap.hover; } }
    for (let i = n0; i < regions.length; i++) {
      const r = regions[i];
      regions[i] = { ...r, rect: { ...r.rect, x: r.rect.x + ox, y: r.rect.y + oy }, ...(r.drag ? { drag: (hx) => r.drag(hx - ox) } : {}) };
    }
  }
  /**
   * Desktop menu windows (uiwin), inside `centred` (design px): each draws at its cascade offset, in the order opened
   * (the newest on top). The first frame a window is open, a measuring pass draws it clipped to nothing to learn its
   * footprint (every region it pushes: the frame, the quest strip over the bags, the hand buttons under them); then
   * layout.js cascadePlace picks its spot clear of the windows already open and may slide an older one aside. Regions
   * move by the offset and carry `win: id` (a press on one brings it forward).
   */
  function placedWindows(ctx, env, L, regions, order, win) {
    if (!st.winLayer || st.winLayer.w !== L.W || st.winLayer.h !== L.H) { st.winOff = {}; st.winBox = {}; st.winLayer = { w: L.W, h: L.H }; }
    const o = designOrigin(L.W, L.H), bounds = { x: 2 - o.x, y: 2 - o.y, w: L.W - 4, h: L.H - 4 };
    // your frame, the minimap and the skill bar (layer px to design px): a window keeps off them where that is cheap
    const bar = L.bar && L.bar.length ? { x: L.bar[0].x, y: L.bar[0].y, w: L.bar[L.bar.length - 1].x + L.bar[L.bar.length - 1].w - L.bar[0].x, h: L.bar[0].h } : null;
    const hudSoft = [L.player, L.zoneLabel && L.minimap ? { x: L.minimap.x, y: L.zoneLabel.y, w: L.minimap.w, h: L.minimap.y + L.minimap.h - L.zoneLabel.y } : null, bar]
      .filter(Boolean).map((r) => ({ x: r.x - o.x, y: r.y - o.y, w: r.w, h: r.h }));
    for (const id of order) {
      if (st.winOff[id]) continue;
      const n0 = regions.length;
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, 0, 0); ctx.clip();
      try { win[id](); } finally { ctx.restore(); }
      const box = boxOf(regions, n0);
      regions.length = n0;
      const olders = order.filter((k) => k !== id && st.winOff[k] && st.winBox[k]).map((k) => ({ id: k, rect: st.winBox[k] }));
      const { spot, moves } = box ? cascadePlace(box, olders, bounds, hudSoft) : { spot: { x: 0, y: 0 }, moves: {} };
      st.winOff[id] = spot;
      st.winBox[id] = box ? { ...box, x: box.x + spot.x, y: box.y + spot.y } : null;
      for (const [k, d] of Object.entries(moves)) {
        const p = st.winOff[k], b = st.winBox[k];
        st.winOff[k] = { x: p.x + d.x, y: p.y + d.y };
        st.winBox[k] = { ...b, x: b.x + d.x, y: b.y + d.y };
      }
    }
    for (const id of order) {
      const off = st.winOff[id], fn = win[id];
      const n0 = regions.length, hv = env.hover;
      if (hv) env.hover = { ...hv, x: hv.x - off.x, y: hv.y - off.y };
      ctx.save(); ctx.translate(off.x, off.y);
      try { fn(); } finally { ctx.restore(); env.hover = hv; }
      for (let i = n0; i < regions.length; i++) {
        const r = regions[i];
        regions[i] = { ...r, win: id, rect: { ...r.rect, x: r.rect.x + off.x, y: r.rect.y + off.y }, ...(r.drag ? { drag: (hx) => r.drag(hx - off.x) } : {}) };
      }
      st.winBox[id] = boxOf(regions, n0);
    }
  }
  /** wintome: clear the windows' rects (regions[a..b), layer px) out of the HUD layer, so the hi-res layer under it shows.
   *  A region the size of the whole layer (a click blocker) is skipped. */
  function punchWindows(ctx, regions, a, b, L) {
    if (!tome.on || a < 0) return;
    for (let i = a; i < b; i++) {
      const r = regions[i] && regions[i].rect;
      if (!r || (r.w >= L.W - 1 && r.h >= L.H - 1)) continue;
      ctx.clearRect(r.x, r.y, r.w, r.h);
    }
  }
  function punchRects(ctx, rects, L) {
    for (const r of rects) if (!(r.w >= L.W - 1 && r.h >= L.H - 1)) ctx.clearRect(Math.floor(r.x), Math.floor(r.y), Math.ceil(r.w + 1), Math.ceil(r.h + 1));
  }
  /** The bounding box of regions[n0..]. */
  function boxOf(regions, n0) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = n0; i < regions.length; i++) {
      const r = regions[i].rect;
      if (!r) continue;
      x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h);
    }
    return x0 < x1 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  }
  /** Where the 640x360 design sits on this layer (0, 0 on a 640x360 one): desktop prompts keep their design spots. */
  const dOrg = (L) => (L.touch ? { x: 0, y: 0 } : designOrigin(L.W, L.H));

  /** Text size scope for cards and prompts: everywhere but a phone's play layer, which is already the big legible scale. */
  const sizeScope = (fn) => (st.metrics.touch && hudMode() === 'big' ? fn() : g.textScope(fn));
  function draw(ctx, vm, snap, t) {
    st.now = t;
    uiSnd.frame(st);
    looks.frame();
    dollReq = null;
    lastSnap = snap;
    // mistcue: the mist lifted off a boss in my place (his packs are down): a banner and a line, once
    if (snap && playerId != null && st.mode === 'game') for (const o of mistCue.snap(snap, playerId)) {
      st.banner = { title: mistLines.liftTitle, sub: mistLines.liftSub(o), until: t + 4 };
      if (st.toast && st.toast.text && /^The mist /.test(st.toast.text)) st.toast = null;   // the lift banner replaces a mist toast still up
      say('system', mistLines.liftLine(o));
    }
    const L = layoutNow();
    st.layer = { W: L.W, H: L.H };
    // wintome (src/ui/tome/): in play, with Grand tome on, the windows draw on the hi-res layer `wc` (screen pixels, the
    // same HUD px); each drawn window's rect is then cleared out of this HUD layer so it shows through (tome/hires.js)
    const devL = hooks.getLayout ? hooks.getLayout() : null;
    const wc = tome.begin(devL, canvas ? canvas.width : 0, canvas ? canvas.height : 0, st.mode === 'game' && !secondUi.on && tomeStyle(), L.minHit) || ctx;
    let winN0 = -1, winN1 = -1, winS0 = 0;
    pieceLayer.begin(L, devL, canvas ? canvas.width : 0, canvas ? canvas.height : 0);
    /** hudmove: draw one HUD piece where the player put it: fn(ctx, layout) (hud_layer.js). */
    const piece = L.custom ? pieceLayer.piece : (id, c, rg, fn) => fn(c, L);
    /** wintome: draw a card or panel on the hi-res layer (its own frame kind `id`), then clear what it drew out of the
     *  HUD layer, so it keeps its place in the drawing order. Off (Classic, title screens): fn(ctx) as before. */
    const onTome = (id, fn) => {
      if (!tome.on) return fn(ctx);
      const n0 = regions.length, s0 = tome.mark();
      try { return tome.as(id, () => fn(wc)); } finally { punchWindows(ctx, regions, n0, regions.length, L); punchRects(ctx, tome.rectsSince(s0), L); }
    };
    g.setTextSize(textSizeFrom(options, st.metrics.touch, skinQ));   // Large by default on a phone, Normal on PC
    // big world: the hero's known flight points (the world map lights them, menus.js drawMap)
    const meS = snap && playerId != null ? snap.entities.find((e) => e.id === playerId) : null;
    if (mapPass) mapPass.begin();
    const env = { g, charArt, mapBook, mapPass, art, L, hover: st.hover, scratch, zoneList, zoneKind: (id) => (zones[id] || {}).kind, flights: (meS && meS.flights) || [],
      // the Character window's 3D doll (skin_windows.js): my body, and where the window wants the turntable drawn
      has3d: () => !!(hooks.has3d && hooks.has3d()), me: meS, doll: (req) => { dollReq = req; } };
    if (L.custom) env.piece = piece;
    // ccphone: the notch and rounded corners the layer still covers (title screens), in HUD px (create_screen.js)
    env.safe = st.metrics.touch ? safeInsetHud(devL, hooks.safeInset ? hooks.safeInset() : null, canvas ? canvas.width : 0, canvas ? canvas.height : 0) : null;
    const regions = [];
    ctx.imageSmoothingEnabled = false;
    markPage('lr-window', st.mode === 'game' && !!L.touch && (st.open.size > 0 || !!chatUi.sheetOpen || !!chatUi.cardOpen || !!chatUi.state.full));   // wave 9 fixes: the bar hid talents nodes and Say phrases
    if (st.mode !== 'game' && st.mode !== 'watch' && st.mode !== 'title' && st.mode !== 'select' && (L.W > W || L.H > H)) { ctx.fillStyle = '#0b0a12'; ctx.fillRect(0, 0, L.W, L.H); }   // the welcome and Heroes screens paint the whole layer
    if (secondUi.on) { const m2 = playerId != null && snap ? buildHudModel(vm, snap, { state: { ...local, untracked: st.untracked, navQuest: st.navQuest }, tickHz: 20, zoneNames, zones }) : null; if (m2) { lastModel = m2; setWornEquip(m2.equip); } secondUi.draw(ctx, env, m2, L, regions, (id) => g.textScope(() => { if (id === 'map') drawMap(ctx, env, m2, st, regions, act); if (id === 'quests') ((g.skin && g.skin.drawQuestLog) || drawQuestLog)(ctx, env, m2, st, regions, act); if (id === 'bags') { ((g.skin && g.skin.drawCharacter) || drawCharacter)(ctx, env, m2, st, regions, act); drawBags(ctx, env, m2, st, regions, act); } })); }   // wave 9 second: the phone screen
    else if (st.mode === 'title' || st.mode === 'select') {
      // the welcome screen and Heroes, on the whole layer over the live square (title.js; main.js titleView)
      env.title = titleEnv();
      if (!homeChecked && st.mode === 'title') {
        homeChecked = true;
        if (store.restored) toast('Your hero list was damaged, so the game brought back its last good copy.', 8);   // heroes lane: DRAFT (Scott)
        try { backupUi.homeNotice(); } catch { /* no DOM */ }
      }
      if (st.mode === 'title') drawTitle(ctx, env, st, regions, act, t); else drawSelect(ctx, env, st, regions, act, t);
      if (st.mode === 'title' && st.open.has('menu')) {
        regions.push({ rect: { x: 0, y: 0, w: L.W, h: L.H }, kind: 'window', id: 'scrim' });   // the screen under Options takes no presses
        g.scrim(ctx, 0, 0, L.W, L.H, 110);
        centred(ctx, L, regions, () => drawOptions(ctx, { ...env, preplay: true }, null, st, regions, act, options), env);
      }
    }
    else if (st.mode === 'create') looks.drawCreate(ctx, env, regions, t, centred, L);
    else if (st.mode === 'watch') chatUi.drawWatch(ctx, L, regions, hooks.talkHeads ? hooks.talkHeads() : []);   // drop-in watcher: the world and the chat (wave 8 talk)
    else {
      let m = buildHudModel(vm, snap, { state: { ...local, untracked: st.untracked, navQuest: st.navQuest }, tickHz: 20, zoneNames, zones });
      if (demoExtra) m = applyDemo(m);
      lastModel = m;
      setWornEquip(m.equip);
      if (m.minimap) m.minimap.zoom = cleanZoom(options.miniZoom);   // minizoom (row 230): the player's zoom stop, saved on the device
      // cap 50: the Far Margin's drafted ground (the mark areas this hero has not inked) is blank paper on the minimap
      if (m.minimap && zones[m.minimap.zone] && zones[m.minimap.zone].marks) { const meI = snap.entities.find((e) => e.id === playerId); m.minimap.margin = marginRuns(zones[m.minimap.zone], (meI && meI.margin) || []); }
      // wdoorux: walking up to a shut word door says what it is and how to use it (the map draws it shut too)
      if (m.minimap && m.minimap.wdoors && m.minimap.wdoors.length && !st.wdoor) {
        const meE = snap.entities.find((e) => e.id === playerId);
        if (meE && !meE.dead && doorHint.check(meE, m.minimap.wdoors, t * 1000)) toast(doorHintLine(!!st.metrics.touch, keyLabel(effectiveBinds(options.binds).interact)), 5);
      }
      st.openMenu = [...st.open].pop() || null;
      playtest.frame(t * 1000, { playing: playerId != null && !!m.player, inCombat: !!(m.player && (m.player.inCombat || m.player.dead)), busy: st.open.size > 0 || !!st.dialog || !!backupUi.isOpen || photoUi.on });   // playtest lane
      if (photoUi.on && photoUi.draw(ctx, L, regions, m)) { st.regions = regions; return; }   // wave 8 photo: the HUD steps aside
      talkUi.frame(st, snap, playerId, act);   // quest scenes: a move, a hit or walking off ends the talk
      talkUi.drawUnder(ctx, L, t);
      if (m.player && !m.player.dead) drawGoalPointer(ctx, m, L, t);
      if (m.player && hooks.namePlates) drawNamePlates(ctx, hooks.namePlates());
      if (m.player) chatUi.drawUnder(ctx, L, hooks.talkHeads ? hooks.talkHeads() : []);   // wave 8 talk: speech bubbles, under the HUD
      if (m.player) notesUi.drawUnder(ctx, L, regions, t);   // wave 9 notes: the seals over lantern posts, under the HUD
      if (m.player && !m.player.dead && hooks.toHud) drawNodeNames(ctx, m, L);   // questfix
      if (m.player && hooks.worldMarks) drawWorldMarks(ctx, hooks.worldMarks().filter((k) => k.id !== talkUi.hiddenMark(st)), t, regions, L);
      if (m.player && hooks.toHud) dlootUi.drawUnder(ctx, env, hooks.toHud, t, !!(hooks.scenes && hooks.scenes()), snap.entities.find((e) => e.id === playerId), regions, L);   // wave 10 dloot
      env.mapByPass = hud.mapByPass(L, m.minimap);
      const fade = m.player && hooks.unitRects ? hooks.unitRects() : [];
      st.hudFrom = regions.length;   // descentfix1: the HUD's own regions start here (the Descent cards keep clear of them)
      regions.push(...hud.draw(ctx, m, L, st, { log: chatUi.active || !chatUi.shown ? [] : log, fade, act, layer: L.custom ? pieceLayer : null, keyLabels: Array.from({ length: BAR.n }, (_, i) => keyLabel(effectiveBinds(options.binds)[`slot${i + 1}`])),
        // hudgrand (Grand tome only): chat shown or not, its button, item cards for new loot, the menu keys
        chatShown: !chatUi.active && chatUi.shown, chatToggle: () => chatUi.toggle(), itemTip: (it) => itemTooltip(it, null),
        leaveKey: keyLabel(effectiveBinds(options.binds).leave), menuKeys: L.tome ? Object.fromEntries(['character', 'bags', 'quests', 'talents', 'map'].map((k) => [k, keyLabel(effectiveBinds(options.binds)[k])]).concat([['menu', 'Esc']])) : null }));
      st.bossUp = !!(m.player && bossCardDraw && bossCardDraw(ctx, g, L, t));   // wave 6: the boss intro card (boss_card.js, set by main.js); toasts wait under it
      if (m.player) prof.drawHud(ctx, env, m, L, regions);     // professions: the gather / craft bar, the node card, tracking
      if (m.player) glyphs.drawHud(ctx, env, m, L, regions);   // Inscriptions: the Margins button
      if (m.player) bossHud.draw(ctx, L, m);   // wave 10 dbosses: the call-out for the mechanic happening now
      if (m.player) piece('chat', ctx, regions, (c, L0) => chatUi.drawToggle(c, L0, regions));        // backlog 177: Hide chat / Show chat, under the chat
      if (m.player) chatUi.draw(ctx, L, regions, m, piece);           // wave 8 talk: the chat window (in co-op), Say sheet, card
      if (m.player) secondUi.pcChip(ctx, L, regions);           // wave 9 second: a phone is paired (click twice: unpair)

      if (m.player) onTome('dloot', (c) => dlootUi.draw(c, env, m, L, regions));   // wave 10 dloot
      if (m.player && st.dialog) {
        // walk away (or change zone, or die) and the npc window closes
        const me = snap.entities.find((e) => e.id === playerId), n = snap.entities.find((e) => e.id === st.dialog.ent);
        if (!me || !n || me.zone !== n.zone || me.dead || Math.hypot(me.x - n.x, me.y - n.y) > 64) act.closeDialog();
      }
      // the Lantern Chest closes when the hero walks off (the sim stops sending its contents), dies or changes zone
      if (st.chest && (!m.player || m.player.dead || (!m.storage && st.now - st.chest.t0 > 0.5))) act.closeChest();
      if (m.player) {
        // a level from a hand-in: the banner waits until the "Quest complete" card is done (they drew over each other)
        if (st.levelUp) { if (talkUi.turnInUp && talkUi.turnInUp(st)) st.levelUp.t0 = t; else drawLevelUp(ctx, L, t); }
        // the npc window is a 640x360 design on desktop (centred on a wide layer), the phone's own on a phone
        // Text size: the desktop npc window; a phone's npc window is on the big legible play layer already
        winN0 = regions.length; winS0 = tome.mark();   // wintome: the windows' regions and surfaces, cleared out of the HUD layer below
        if (st.dialog && talkUi.panel(st)) tome.as('talk', () => talkUi.drawPanel(wc, env, m, st, regions, act));   // quest scenes: the talk panel
        else if (st.dialog) tome.as('dialog', () => { if (L.touch) drawDialog(wc, env, m, st, regions, act); else centred(wc, L, regions, () => g.textScope(() => drawDialog(wc, env, m, st, regions, act)), env); });
        // the menu windows (uiwin): a phone shows one at a time in a fixed order; on desktop they draw in the order they
        // were opened (the newest on top) and each new one cascades clear of the ones already open (layout.js cascadeSpot)
        const b2 = isBuilds2(m);
        const win = {
          character: () => tome.as('character', () => g.textScope(() => ((tome.on && tome.drawCharacter) || (g.skin && g.skin.drawCharacter) || drawCharacter)(wc, env, m, st, regions, act))),
          bags: () => tome.as('bags', () => g.textScope(() => {
            drawBags(wc, env, m, st, regions, act);
            // the glyph pouch strip over the bags (and over the quest strip when there is one)
            // on a phone a pinned chest card covers the strip: hide the strip while the card is up (it overlapped, 2026-11-21)
            if (!(L.touch && st.chest && st.chest.cardFn && m.storage)) {
              const tops = regions.filter((o) => o.kind === 'window' && (o.id === 'bags' || o.id === 'bags_extra'));
              const b = tops.find((o) => o.id === 'bags');
              if (b) drawPouch(wc, env, m, st, regions, act, b.rect.x, Math.min(...tops.map((o) => o.rect.y)) - 2, b.rect.w);
            }
          })),
          quests: () => tome.as('quests', () => g.textScope(() => {
            ((tome.on && tome.drawQuestLog) || (g.skin && g.skin.drawQuestLog) || drawQuestLog)(wc, env, m, st, regions, act);
            riddleUI.questButton(wc, env, regions);   // wave 9 riddles: the Riddles button
          })),
          map: () => tome.as('map', () => g.textScope(() => drawMap(wc, env, m, st, regions, act))),
          // Builds 2 (talents2.js): the 640x360 window on desktop, outside the text scope as before
          talents: () => tome.as('talents', () => (b2 ? drawTalents2(wc, env, m, st, regions, act) : g.textScope(() => g.smallScope(() => drawTalents(wc, env, m, st, regions, act))))),   // the old tree is a fixed small-text grid
          menu: () => tome.as('menu', () => g.textScope(() => drawOptions(wc, env, m, st, regions, act, options))),
          help: () => tome.as('help', () => g.textScope(() => drawHelp(wc, env, st, regions, act, options.binds, options))),   // options: the hints switch (wave 7)
          prof: () => tome.as('prof', () => g.textScope(() => prof.drawWindow(wc, env, m, regions))),   // professions (prof_ui.js)
          glyphs: () => tome.as('glyphs', () => g.textScope(() => glyphs.drawWindow(wc, env, m, regions))),   // Inscriptions (glyph_ui.js)
        };
        if (L.touch) {
          centred(wc, L, regions, () => {
            if (st.chest && m.storage) tome.as('chest', () => g.textScope(() => drawChest(wc, env, m, st, regions, act)));
            for (const id of SIDE) if (st.open.has(id)) win[id]();
            if (st.chest && st.chest.cardFn && m.storage) g.textScope(() => st.chest.cardFn(regions));
            for (const id of PHONE_ORDER) if (st.open.has(id) && !(id === 'talents' && b2)) win[id]();
          }, env);
          // Builds 2 on a phone: the whole layer (six columns)
          if (st.open.has('talents') && b2) tome.as('talents', () => drawTalents2(wc, env, m, st, regions, act));
        } else {
          for (const k of Object.keys(st.winOff)) if (!st.open.has(k)) { delete st.winOff[k]; delete st.winBox[k]; }
          centred(wc, L, regions, () => {
            if (st.chest && m.storage) tome.as('chest', () => g.textScope(() => drawChest(wc, env, m, st, regions, act)));
            if (st.chest && st.chest.cardFn && m.storage) g.textScope(() => st.chest.cardFn(regions));
            placedWindows(wc, env, L, regions, [...st.open].filter((id) => win[id]), win);
          }, env);
        }
        winN1 = regions.length;
        punchWindows(ctx, regions, winN0, winN1, L); punchRects(ctx, tome.rectsSince(winS0), L);
        if (st.wdoor) onTome('wdoor', (c) => wdoor.draw(c, env, m, L, regions));   // word doors: the word panel (worddoor_ui.js)
        if (m.group) onTome('group', (c) => sizeScope(() => drawGroup(c, env, m, L, regions)));       // group play: trade, ready check, a shared quest, death (group_ui.js)
        if (!(L.touch && (delveUi.covers() || depthUi.covers()))) hud.menuBar(ctx, L, st, regions);   // wave 10 dflow: a phone card hides the top bar; wave 10 dtiers: the board and coffer too
        onTome('riddle', (c) => riddleUI.draw(c, env, m, L, regions));   // wave 9 riddles: the book, the maker, a stone, a link card (riddle_ui.js), over the phone's menu buttons
        if (st.barPick) onTome('prompt', (c) => sizeScope(() => drawBarPick(c, L, regions)));
        if (st.slotCard) onTome('prompt', (c) => sizeScope(() => drawSlotCard(c, env, m, L, regions)));
        if (isBuilds2(m) && !(L.touch && (delveUi.covers() || depthUi.covers()))) builds2Prompts(ctx, L, m);   // wave 10 dflow: its badge sits on the top bar
        if (st.hint) drawHint(ctx, L, regions);
        // wave 7 onboarding: one by-doing hint, never over a window, the npc window, the boss card or a banner
        onb.frame(st, m, snap, playerId, t, L, !!(st.open.size || st.trayOpen || st.dialog || st.bossUp || st.levelUp || st.chest || st.mirror || st.barPick || st.emoteRing || st.slotCard || st.hint || st.story || m.player.dead || (m.group && (m.group.trade || m.group.ready))));
        sizeScope(() => onb.draw(ctx, L, regions, t));
        if (st.emoteRing) sizeScope(() => emoteUi.draw(ctx, L, regions, m));   // wave 7 anim: the emote ring
        if (!st.mirror && !st.emoteRing && !st.speciesCard) onTome('notes', (c) => notesUi.draw(c, L, regions));   // wave 9 notes: over the phone top bar
        if (st.mirror) looks.drawMirror(ctx, env, regions, t, centred, L);   // the free mirror covers the HUD
        else if (st.speciesCard) looks.drawSpeciesCard(ctx, env, regions, t, centred, L);   // species slice 1: the one-time card
        // wave 10 dflow (delve_ui.js): drawn last so nothing on the bar or a badge sits over its cards
        if (m.player && !st.mirror) onTome('delve', (c) => sizeScope(() => { st.delveUp = delveUi.draw(c, L, regions, snap.hud && snap.hud[playerId], snap.entities.find((e) => e.id === playerId), delveItems,
          !!(st.open.size || st.dialog || st.chest || st.wdoor || st.barPick || st.slotCard || st.emoteRing),
          // wave 10 integrate: the summary waits for dloot's banner and drop card; the chip steps aside for a target or boss frame and the card
          { summary: !!(dlootUi.S.card || (dlootUi.S.banner && t - dlootUi.S.banner.t0 < 5)), chip: !(m.target || dlootUi.S.card) }); }));

        if (m.player && !st.mirror && !st.delveUp) onTome('descent', (c) => sizeScope(() => { st.descentUp = descentUi.draw(c, L, regions, snap.hud && snap.hud[playerId], snap.entities.find((e) => e.id === playerId), !!(st.open.size || st.dialog || st.chest || st.wdoor || st.barPick || st.slotCard || st.emoteRing), t, st.hudFrom); }));   // BACKLOG 219
        if (tameUi && m.player && !st.mirror && !st.delveUp) onTome('prompt', (c) => sizeScope(() => { st.tameUp = tameUi.draw(c, L, regions, snap.entities.find((e) => e.id === playerId), !!(st.open.size || st.dialog || st.chest || st.wdoor || st.barPick || st.slotCard || st.emoteRing)); }));   // taming slice 1
        if (m.player && !st.mirror && !st.delveUp) onTome('rift', (c) => sizeScope(() => { st.riftUp = riftUi.draw(c, L, regions, snap.hud && snap.hud[playerId], !!(st.open.size || st.dialog || st.chest || st.wdoor || st.barPick || st.slotCard || st.emoteRing)); }));   // wave 10 drift
        if (m.player && snap.hud && snap.hud[playerId] && snap.hud[playerId].questMax) boardFor(snap.hud[playerId]);   // Quest Board (?questboard=1)
        {   // skill links / Epithets: a host's snapshot carries them (a guest without the flag): load their words and window once
          const b2h = snap.hud && snap.hud[playerId] && snap.hud[playerId].builds2;
          if (b2h && b2h.links && !PM.links) loadLinksUI().catch((e) => console.warn('Lexicon Realms: the link slots did not load', e));
          if (b2h && b2h.calling && !PM.calling) loadCallingUI().catch((e) => console.warn('Lexicon Realms: the Epithets did not load', e));
        }
        if (m.player && !st.mirror && snap.hud && snap.hud[playerId] && snap.hud[playerId].swim) {   // Under the Water: breath, Rise
          const sw = snap.hud[playerId].swim;
          breathFor(snap.hud[playerId]);
          const a = hooks.heroAnchor && hooks.heroAnchor(), hp = a && hooks.toHud ? hooks.toHud(a.x, a.y) : null;
          if (breath.ui) sizeScope(() => breath.ui.draw(ctx, L, regions, sw, hp ? { x: hp[0], y: hp[1] } : null, st.now));
        }
        if (m.player && !st.mirror) onTome('depth', (c) => sizeScope(() => { st.depthUp = depthUi.draw(c, L, regions, snap.hud && snap.hud[playerId], snap.entities.find((e) => e.id === playerId), !!(st.open.size || st.dialog || st.chest || st.wdoor || st.barPick || st.slotCard || st.emoteRing)); }));   // wave 10 dtiers: drawn over the door card (the board opens from its row)
      }
      if (hudEdit.on) hudEdit.frame({ L, busy: !m.player || m.player.dead ? 'dead' : m.player.inCombat ? 'fight' : st.open.size || st.dialog || st.chest || st.mirror || (m.group && (m.group.trade || m.group.ready)) ? 'window' : null });
      if (hudEdit.on) { regions.length = 0; hudEdit.drawPieces(ctx); onTome('prompt', (c) => sizeScope(() => hudEdit.drawPanel(c, regions))); }   // nothing else takes a press meanwhile
    }
    if (hudEdit.on && st.mode !== 'game') hudEdit.close(true);
    st.regions = regions;
    // tooltip (hover on desktop, long-press on touch)
    const tipAt = st.metrics.touch ? (st.slotCard ? null : st.longTip) : (st.itemDrag && st.itemDrag.active ? null : st.hover);
    if (tipAt) {
      const r = topRegion(tipAt.x, tipAt.y);
      let tip = r && r.tip ? r.tip : null;
      if (!tip && r && r.kind === 'slot' && r.item && lastModel && st.mode === 'game') tip = barItemTip(r.slot, r.item);
      if (!tip && r && r.tipAbility) tip = abilityTooltip(abilityInfo(r.tipAbility), 1, (classInfo(st.cls) || {}).resource);
      if (!tip && r && lastModel && st.mode === 'game') tip = hud.tooltipFor(r, lastModel);
      if (tip && !(r.kind === 'talent')) {
        // wintome: a window's tooltip is a vellum card on the hi-res layer, over everything (cleared out of the HUD layer)
        const ri = tome.on ? regions.indexOf(r) : -1;
        if (ri >= winN0 && ri < winN1 && winN0 >= 0) { const tr = tome.as('tip', () => sizeScope(() => drawTooltip(g, wc, tip, tipAt.x + 12, tipAt.y - 8, { W: L.W, H: L.H }))); if (tr) ctx.clearRect(tr.x, tr.y, tr.w, tr.h); }
        // hudgrand: in the Grand tome every other tooltip here is a parchment card at device resolution (painted over the layer)
        else if (L.tome) hud.tome.tooltip(tip, tipAt.x, tipAt.y, L);
        else sizeScope(() => drawTooltip(g, ctx, tip, tipAt.x + 12, tipAt.y - 8, { W: L.W, H: L.H }));
      }
    }
    if (st.itemDrag && st.itemDrag.active) g.iconIn(ctx, st.itemDrag.icon || 'icon_book', Math.round(st.itemDrag.x) - 11, Math.round(st.itemDrag.y) - 11, 22, 22);
    if (st.hint && t - st.hint.t0 > 30) st.hint = null;
    if (st.levelUp && t - st.levelUp.t0 > 6) st.levelUp = null;
    if (st.story && st.mode === 'game') onTome('story', (c) => sizeScope(() => drawStoryCard(c, g, L, st, regions)));   // the end of a story chain (worldlife_ui.js)
    if (st.banner && st.banner.until > t && st.mode === 'game') {
      const bw = Math.min(L.W - 8, Math.max(g.textW(st.banner.title), g.textW(st.banner.sub || '')) + 28), bh = st.banner.sub ? 32 : 20;
      const bx = Math.floor((L.W - bw) / 2), by = L.touch ? Math.floor(L.H * 0.3) : dOrg(L).y + 70;
      g.window(ctx, bx, by, bw, bh, 'thin', 'ember', 0.97);
      g.text(ctx, g.clip(st.banner.title, bw - 12), L.W / 2, by + 3, 'gold', { align: 'center' });
      if (st.banner.sub) g.text(ctx, st.banner.sub, L.W / 2, by + 16, 'cream', { align: 'center' });
    }
    if (st.mode === 'game') talkUi.drawOver(ctx, env, L, st, regions);   // quest scenes: accept and turn-in flourishes
    // heroes lane (verify fix, Medium 1): while this tab is not saving its hero, a line that stays (under the toast's place)
    if (st.mode === 'game' && st.charId != null && store.conflicted(st.charId)) {
      const c = store.get(st.charId), text = g.clip(staleLine(c ? c.name : 'this hero'), L.W - 16), w = g.textW(text) + 16;
      const ty = (L.touch ? L.minHit + 8 : dOrg(L).y + 44) + 20, tx = Math.max(2, Math.floor((L.W - w) / 2));
      g.window(ctx, tx, ty, w, 18, 'thin', 'ember', 0.95);
      g.text(ctx, text, tx + Math.floor(w / 2), ty + 3, 'gold', { align: 'center' });
    }
    if (st.toast && st.toast.until > t && !((st.bossUp || st.delveUp || st.depthUp) && st.mode === 'game')) {   // wave 10 dflow: toasts wait under the run summary
      // above everything, clear of the npc window (CRITIQUE_1 item 20)
      const w = g.textW(st.toast.text) + 16;
      let cx = Math.floor(L.W / 2), ty = L.touch ? L.minHit + 8 : dOrg(L).y + 44;
      if (L.touch && lastModel && lastModel.target && lastModel.target.bossFight) { const bf = bossFrameRect(L); ty = Math.max(ty, bf.y + bf.h + 4); }   // wave 10 integrate: under the boss frame
      if (L.touch && st.trayOpen && L.menuBar && L.menuBar.length) ty = Math.max(ty, Math.max(...L.menuBar.map((b) => b.y + b.h)) + 4);   // uiwin: under the open menu tray
      if (st.dialog) { const dr = dialogRect(L); cx = Math.floor((dr.x + dr.w + L.W) / 2); ty = L.touch ? Math.floor(L.H / 2) - 30 : dOrg(L).y + 92; }
      // descentfix1: a Descent chest card stays readable: a toast that would cross it goes just under it (or over it, near the bottom)
      const dc = st.mode === 'game' ? descentUi.cardRect() : null;
      if (dc) { const tx0 = Math.max(2, Math.min(L.W - w - 2, cx - Math.floor(w / 2))); if (tx0 < dc.x + dc.w && dc.x < tx0 + w && ty < dc.y + dc.h && dc.y < ty + 18) ty = dc.y + dc.h + 22 <= L.H ? dc.y + dc.h + 4 : Math.max(2, dc.y - 22); }
      const tx = Math.max(2, Math.min(L.W - w - 2, cx - Math.floor(w / 2)));
      g.window(ctx, tx, ty, w, 18, 'thin', 'slate', 0.95);
      g.text(ctx, st.toast.text, tx + Math.floor(w / 2), ty + 3, 'cream', { align: 'center' });
    }
  }

  // group play (src/ui/group_ui.js): names for its words, and its windows over the HUD
  const nameOf = {
    unit: (id) => { const e = lastSnap && lastSnap.entities.find((x) => x.id === id); return e ? e.name : 'Someone'; },
    item: (id) => (itemInfo(id) || { name: id }).name, quest: (id) => questInfoName(id),
  };
  function drawGroup(ctx, env, m, L, regions) {
    const grp = m.group;
    if (grp.trade) centred(ctx, L, regions, () => tradeWindow(g, ctx, { ...env, nameOf }, m, grp, st, regions, act), env);
    if (grp.death) deathPanel(g, ctx, L, grp, regions, act);
    else if (grp.ready) readyCheck(g, ctx, L, grp, regions, act);
    else if (grp.shares && grp.shares.length) shareOffers(g, ctx, L, grp, regions, act);
  }

  /** The item tooltip for an item on the bar: how many are in the bags, its cooldown, and how to take it off. */
  function barItemTip(slotN, itemId) {
    const tip = itemTooltip(itemId, null);
    if (!tip) return null;
    const s = (lastModel.bar || [])[slotN - 1] || {};
    const n = s.count || 0;
    const lines = [n ? `${n} in your bags` : 'None left in your bags'];
    if (s.cdLeft > 0.05) lines.push(`Ready in ${Math.ceil(s.cdLeft)} sec`);
    if (!st.metrics.touch) lines.push('Right-click to take it off the bar');
    tip.foot = lines.join('. ') + '.';
    tip.footColor = n ? 'gray' : 'red';
    return tip;
  }
  /** "Put on bar" (phone bag card) or Move (the slot card): a prompt over the play area with Cancel; the bar slots are
   *  outlined in gold. */
  function drawBarPick(ctx, L, regions) {
    const text = st.barPick.from ? `Tap a slot to move ${st.barPick.name}` : `Tap a bar slot for ${st.barPick.name}`;
    const bh = Math.max(20, L.minHit || 0), bw = Math.max(60, L.minHit || 0);
    const w = Math.min(L.W - 8, g.textW(text) + bw + 30), h = bh + 10;
    const x = Math.floor((L.W - w) / 2), y = L.touch ? Math.floor(L.H * 0.3) : L.H - 100;
    g.window(ctx, x, y, w, h, 'thin', 'ember', 0.97);
    regions.push({ rect: { x, y, w, h }, kind: 'window', id: 'bar_pick' });
    g.text(ctx, g.clip(text, w - bw - 22), x + 8, y + Math.floor(h / 2) - 6, 'cream');
    const bx = x + w - bw - 5, by = y + 5;
    g.window(ctx, bx, by, bw, bh, 'thin', 'slate', 0.97);
    g.text(ctx, 'Cancel', bx + bw / 2, by + Math.floor(bh / 2) - 6, 'cream', { align: 'center' });
    regions.push({ rect: { x: bx, y: by, w: bw, h: bh }, kind: 'button', label: 'bar_pick:cancel', on: () => act.barPickCancel() });
  }
  /** Phone: a long press on a bar slot (an item, or a skill out of a fight) pins its card: Move, Close, Take off bar. */
  function drawSlotCard(ctx, env, m, L, regions) {
    const sc = st.slotCard, s = (m.bar || [])[sc.slot - 1];
    if (!s || (s.item || null) !== (sc.item || null) || (s.ability || null) !== (sc.ability || null)) { st.slotCard = null; return; }
    let tip = sc.item ? barItemTip(sc.slot, sc.item) : hud.tooltipFor({ kind: 'slot', slot: sc.slot, ability: sc.ability }, m);
    if (!tip) { st.slotCard = null; return; }
    if (sc.ability) tip = { ...tip, foot: `Slot ${sc.slot}. Move it, or take it off: it waits in Character, Spare skills.`, footColor: 'gray' };
    const left = L.cluster && L.cluster.length ? Math.min(...L.cluster.map((b) => b.x)) : L.W;
    const name = s.name || (sc.item ? sc.item : sc.ability);
    itemCard(ctx, env, st, regions, tip, Math.max(4, left - 210), Math.max((L.minHit || 0) + 6, Math.floor(L.H / 2) - 90), 'Move',
      () => { st.slotCard = null; act.barPickEntry({ entry: sc.item ? `item:${sc.item}` : sc.ability, name, from: sc.slot }); },
      { onClose: () => { st.slotCard = null; }, more: [['Take off bar', 'crimson', () => { st.slotCard = null; act.barTakeOff(sc.slot); }]] });
  }

  /** The npc window's rect on this layer (dialog.js draws it; the toast and the quest marks keep clear of it). */
  function dialogRect(L) {
    const r = dialogRectFor(L, g.textSize === 'large'), o = dOrg(L);
    return { ...r, x: r.x + o.x, y: r.y + o.y };
  }

  /** Builds 2 prompts: a gold count on the phone's talents button while points or a skill pick wait, and once per visit
   *  the free-respec line for a hero whose old talents were retired. */
  function builds2Prompts(ctx, L, m) {
    const B = m.builds2;
    // skill link slots: this game (?links=1) joined a host without them, and the hero has links slotted: say so once
    if (hooks.links && PM.links && !B.links && st.b2LinksTold !== st.charId && B.build && Array.isArray(B.build.links) && B.build.links.some(Boolean)) {
      st.b2LinksTold = st.charId;
      toast(PM.LINK_WORDS.hostOff, 5); say('system', PM.LINK_WORDS.hostOff);
    }
    // Epithets: the same, for a hero with an Epithet in a host's game without them
    if (hooks.calling && PM.calling && !B.calling && st.b2CallingTold !== st.charId && B.build && typeof B.build.calling === 'string') {
      st.b2CallingTold = st.charId;
      toast(PM.CALLING_WORDS.hostOff, 5); say('system', PM.CALLING_WORDS.hostOff);
    }
    if (st.b2Told !== st.charId && B.freeRespec && B.freeRespecWhy === 'builds2') {
      st.b2Told = st.charId;
      say('system', `New talents: your points came back and one respec is free. Open Talents (${L.touch ? TOUCH_TALENTS : 'N'}).`);
    }
    // rcfirst 2026-12-01: a new hero starts with a talent point (and a skill to pick) and no event says so (the level
    // event brings the next ones), so a PC player (no badge) never learned it was there. Once a session, 20 s after it is
    // seen and out of a fight or a window, one line and a toast point at Talents. DRAFT words for Scott.
    const badge = st.b2PickTold !== st.charId && !st.open.has('talents') ? talentsBadge(m) : null;
    if (badge) {
      if (st.b2PickSeenChar !== st.charId) { st.b2PickSeenChar = st.charId; st.b2PickSeen = st.now; }
      else if (st.now - st.b2PickSeen > 20 && !st.dialog && !st.open.size && !(m.player && (m.player.inCombat || m.player.dead))) {
        st.b2PickTold = st.charId;
        const key = L.touch ? TOUCH_TALENTS : 'N';
        const what = badge === '!' ? 'A new skill is waiting for you to choose it' : `You have ${badge === '1' ? 'a talent point' : `${badge} talent points`} to spend`;
        say('system', `${what}. Open Talents (${key}).`);
        toast(`${badge === '!' ? 'A skill to choose' : 'A talent point to spend'} (${key})`, 4);
      }
    }
    if (!L.touch || !L.menuBar || st.open.has('talents')) return;
    // uiwin: with the phone tray folded the badge sits on the tray button (the star is inside it)
    const b = !st.trayOpen && L.menuTray ? L.menuTray : L.menuBar.find((x) => x.id === 'talents');
    // talentsfit (Scott 2026-11-29): only while there is something to do in the window now (talents2.js talentsBadge)
    const label = b ? talentsBadge(m) : null;
    if (!label) return;
    const w = Math.max(11, g.textW(label) + 6), x = b.x + b.w - w - 1, y = b.y + 1;
    g.rect(ctx, x, y, w, 11, '#14101e');
    g.rect(ctx, x + 1, y + 1, w - 2, 9, '#b8862b');
    g.text(ctx, label, x + Math.floor(w / 2), y + 1, 'cream', { align: 'center' });
  }

  /** The level-up flourish (CRITIQUE_1 item 16): a gold flash across the screen, a banner, and what you unlocked. */
  function drawLevelUp(ctx, L, t) {
    const lu = st.levelUp;
    const age = t - lu.t0;
    if (age < 0.5) { ctx.fillStyle = `rgba(255,214,90,${(0.35 * (1 - age / 0.5)).toFixed(3)})`; ctx.fillRect(0, 0, L.W, L.H); }
    const out = age > 5.4 ? Math.max(0, 1 - (age - 5.4) / 0.6) : 1;
    if (out <= 0) return;
    ctx.globalAlpha = Math.round(out * 10) / 10;
    const lines = lu.lines.slice(0, 3);
    const h = 30 + lines.length * 11 + 4;
    const y = L.touch ? Math.floor(L.H * 0.32) : dOrg(L).y + 96;
    const grow = Math.min(1, age / 0.25);
    const bw = Math.round(L.W * grow);
    const x = Math.floor((L.W - bw) / 2);
    ctx.fillStyle = 'rgba(20,16,30,0.82)'; ctx.fillRect(x, y, bw, h);
    ctx.fillStyle = '#ffd23a'; ctx.fillRect(x, y, bw, 1); ctx.fillRect(x, y + h - 1, bw, 1);
    ctx.fillStyle = '#8a6a1a'; ctx.fillRect(x, y + 1, bw, 1); ctx.fillRect(x, y + h - 2, bw, 1);
    if (grow >= 1) {
      g.text(ctx, `Level ${lu.level}`, Math.floor(L.W / 2), y + 5, 'gold', { large: true, align: 'center' });
      lines.forEach((ln, i) => g.text(ctx, g.clip(ln, L.W - 20), Math.floor(L.W / 2), y + 24 + i * 11, i === 0 ? 'cream' : 'white', { align: 'center' }));
    }
    ctx.globalAlpha = 1;
  }

  /** Friends' names over their heads (online co-op): blue like the party frames, dim when they are down. */
  function drawNamePlates(ctx, plates) {
    for (const p of plates || []) {
      const name = g.clip(p.name, 90), w = g.textW(name);
      const x = Math.round(p.x - w / 2), y = Math.round(p.y - 13);
      g.scrim(ctx, x - 2, y, w + 4, 11, 120);
      g.text(ctx, name, x, y - 1, p.dead ? 'dim' : 'blue');
    }
  }

  /** questfix: the names of the quest things this hero still needs, over them, when near; the nearest in reach says how. */
  function drawNodeNames(ctx, m, L) {
    const me = { x: m.minimap.x, y: m.minimap.y };
    const near = (m.questNodes || []).map((n) => ({ ...n, d: Math.hypot(n.x - me.x, n.y - me.y) })).filter((n) => n.d < 16 * 14).sort((a, b) => a.d - b.d).slice(0, 6);
    near.forEach((n, i) => {
      const a = hooks.anchorOf ? hooks.anchorOf(n.id) : null;
      const [hx, hy] = a ? hooks.toHud(a.x, a.y - a.h) : hooks.toHud(n.x, n.y - 20);
      const use = i === 0 && n.d <= 40 && !m.castBar;
      const s = use ? `${n.name} (${L.touch ? 'tap' : keyLabel(effectiveBinds(options.binds).interact)})` : n.name;
      const w = g.textW(s), x = Math.round(hx - w / 2), y = Math.round(hy - 14);
      if (x < 0 || y < 0 || x + w > L.W || y > L.H - 20) return;
      g.scrim(ctx, x - 2, y, w + 4, 11, 140);
      g.text(ctx, s, x, y - 1, use ? 'gold' : 'cream');
    });
  }

  /** Quest marks on npc heads (CRITIQUE_1 item 1): gold ! (a quest to take), gold ? (ready to hand in), grey ! (too
   *  low for you) and grey ? (in progress). marks: [{ x, y (the head, HUD px), mark, id }]. Clicking or tapping a mark
   *  talks to the npc under it (walking there first when it is out of reach). */
  function drawWorldMarks(ctx, marks, t, regions, L) {
    const bob = Math.floor(t * 2) % 2;
    for (const mk of marks || []) {
      if (mk.mark === '!soon') continue;
      const grey = mk.mark === '!grey' || mk.mark === '?grey';
      const box = drawQuestMark(ctx, mk.mark[0] === '?' ? '?' : '!', mk.x, mk.y - 3 - bob, grey);
      if (mk.id != null) {
        const s = Math.max(14, Math.round((L.minHit || 15) * 0.8));
        regions.push({ rect: { x: Math.round(mk.x - s / 2), y: Math.round(box.y + box.h / 2 - s / 2), w: s, h: s }, kind: 'mark', id: mk.id });
      }
    }
  }

  /** The gold arrow in the world (questnav.js arrowMode): at the hero's feet, pointing at the selected quest's goal in
   *  this zone (or the exit toward its zone) while that is off screen or far; a small bobbing pin over it when it is
   *  near and on screen; nothing inside the circle. A HUD overlay, so the 2D and 3D renderers both get it: the direction
   *  is the screen direction of a short step toward the goal from the hero's feet (worldToHud), right under a tilted
   *  3D camera too. */
  function drawGoalPointer(ctx, m, L, t) {
    const goal = m.minimap && m.minimap.goal;
    if (!goal || goal.zone !== m.minimap.zone || !hooks.toHud) return;
    const a = (hooks.heroAnchor && hooks.heroAnchor()) || { x: m.minimap.x, y: m.minimap.y };
    const gx = goal.x * 16, gy = goal.y * 16;
    const dist = Math.hypot(gx - a.x, gy - a.y) / 16;
    const [px, py] = hooks.toHud(gx, gy);
    // "on screen" means well inside it: a goal at the edge sits under the chat, the bars or the tracker
    const padX = Math.round(L.W * 0.18), padY = Math.round(L.H * 0.2);
    const onScreen = px >= padX && py >= padY && px <= L.W - padX && py <= L.H - padY;
    const mode = arrowMode(dist, goal.r, onScreen);
    st.goalArrow = { mode, dist: Math.round(dist * 10) / 10 };
    if (mode === 'none') return;
    const s = L.touch ? 1.4 : 1.35;
    const pulse = 0.8 + 0.2 * Math.sin(t * 4);
    ctx.save();
    ctx.globalAlpha = pulse;
    if (mode === 'pin') {
      const bob = Math.round(Math.sin(t * 3) * 2);
      drawGoalArrow(ctx, px, py - 10 * s + bob, Math.PI / 2, s);
      st.goalArrow.at = [px, py];
    } else {
      const [hx, hy] = hooks.toHud(a.x, a.y);
      const k = 32 / Math.max(1e-6, dist * 16);
      const [sx, sy] = hooks.toHud(a.x + (gx - a.x) * k, a.y + (gy - a.y) * k);
      const ang = Math.atan2(sy - hy, sx - hx);
      const R = 18 * s;
      const ax = Math.round(hx + Math.cos(ang) * R), ay = Math.round(hy - 4 + Math.sin(ang) * R * 0.7);
      drawGoalArrow(ctx, ax, ay, ang, s);
      st.goalArrow.at = [ax, ay];
      st.goalArrow.ang = Math.round(ang * 100) / 100;
    }
    ctx.restore();
  }

  /** The one-time controls card for a new hero (desktop and phone versions). */
  function drawHint(ctx, L, regions) {
    const lines = L.touch
      ? ['Left thumb: drag to walk, or tap the ground.', 'Tap a foe to target it. Tap a person or a ! to talk.', 'Right thumb: skills, sword (attack), Talk, Next.', 'Top buttons: character, bags, quests, talents, map.', 'The ? button lists every control.']
      : ['WASD to walk. Tab or click to target a foe.', '1 to 8 to use skills. Right-click a foe to attack.', 'F or right-click to talk. X to sit and rest.', 'C B L N M: character, bags, quests, talents, map.', 'H lists every control.'];
    const bh = Math.max(14, L.minHit || 0);
    const w = 250, h = 22 + lines.length * 11 + 6 + bh + 6;      // the button has its own row (CRITIQUE_1 item 20)
    const x = Math.floor((L.W - w) / 2), y = L.touch ? Math.max(L.minHit + 6, Math.floor((L.H - h) / 2) - 10) : dOrg(L).y + 96;
    g.window(ctx, x, y, w, h, 'std', 'blue', 0.96);
    g.text(ctx, 'How to play', x + 9, y + 5, 'gold', { large: true });
    lines.forEach((l, i) => g.text(ctx, l, x + 9, y + 22 + i * 11, 'cream'));
    const bw = 60, bx = x + w - bw - 8, by = y + h - bh - 6;
    g.window(ctx, bx, by, bw, bh, 'thin', 'forest', 0.95);
    g.text(ctx, 'Got it', bx + bw / 2, by + Math.floor(bh / 2) - 6, 'cream', { align: 'center' });
    regions.push({ rect: { x, y, w, h }, kind: 'window', id: 'hint', on: () => act.dismissHint() });
  }

  function applyDemo(m) {
    const d = demoExtra;
    const p = m.player ? { ...m.player } : null;
    if (p && d.level) { p.level = d.level; p.xp = 8450; p.xpToLevel = 12000; p.hp = 1066; p.hpMax = 1480; p.hpFrac = 1066 / 1480; if (p.res) p.res = { ...p.res, cur: 41, max: 100, frac: 0.41 }; }
    const total = talentPointsAt(p ? p.level : 1);
    const spent = Object.values(local.talents).reduce((s, r) => s + r, 0);
    let bar = m.bar;
    if (p && d.level) {
      const ci = classInfo(p.cls);
      bar = ci.abilities.map((id, i) => { const a = abilityInfo(id); return { slot: i + 1, ability: id, name: a.name, icon: a.icon, key: String(i + 1),
        cdLeft: i === 1 ? 6 : i === 3 ? 14 : 0, cdTotal: i === 1 ? 6 : i === 3 ? 45 : 0, usable: i !== 4, inRange: i !== 2, gcdLeft: i === 0 ? 0.6 : 0, gcdTotal: 1 }; });
    }
    const castBar = d.level && !m.castBar ? { ability: 'demo', name: (abilityInfo(classInfo(p.cls).abilities[5]) || { name: 'Casting' }).name, frac: 0.62, left: 0.7 } : m.castBar;
    // the demo's placeholder bags, gear, gold and quests replace the live ones (screenshots of full windows); live: false
    // sends the menu actions down the local path
    const quests = local.quests || [];
    return { ...m, live: false, player: p, bar, castBar, talents: local.talents, party: d.party.length ? d.party : m.party, talentPoints: { total, spent, free: Math.max(0, total - spent) },
      bag: local.bag, equip: local.equip, gold: local.gold, quests, tracked: quests.filter((q) => q.tracked !== false).slice(0, 5) };
  }

  function topRegion(x, y) {
    // scroll areas take the wheel only; a `through` region (peydoor2: a phone's small door card) is seen, not touched: a thumb
    // on it starts the stick or reaches what is under it, and only its buttons take a tap
    for (let i = st.regions.length - 1; i >= 0; i--) if (st.regions[i].kind !== 'scroll' && !st.regions[i].through && inRect(st.regions[i].rect, x, y)) return st.regions[i];
    return null;
  }

  // ---------------------------------------------------------------- pointer
  function toHud(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    const dx = (clientX - r.left) * (canvas.width / r.width), dy = (clientY - r.top) * (canvas.height / r.height);
    const l = hooks.getLayout ? hooks.getLayout() : { ox: 0, oy: 0, base: 1 };
    return { x: (dx - l.ox) / l.base, y: (dy - l.oy) / l.base };
  }

  /** A press at HUD (x, y) with button 0 (primary) or 2. Returns true when the UI took it. */
  function press(x, y, button = 0) {
    if (st.mode !== 'game') {
      const r = topRegion(x, y);
      if (r && r.drag) { st.drag = r; r.drag(x); }   // the welcome screen's Options: the volume sliders
      else if (r && r.on) { r.on(button); uiSnd.press(r.label); }
      else if (st.mode === 'title' && !r && !st.fsHelp && !store.list().length) act.go('create');   // no heroes yet: a tap anywhere begins (with heroes, only the buttons act)
      if (st.mode === 'create' && (!r || r.kind !== 'name_field')) { nameInput.blur(); st.nameFocus = false; }
      return true;
    }
    if (st.rebinding) { st.rebinding = null; }
    const r = topRegion(x, y);
    // uiwin: a press anywhere but the tray folds the open phone tray (the press still does what it does); a press on an
    // open desktop window brings it to the front
    if (st.trayOpen && !(r && (r.kind === 'menu_tray' || r.kind === 'menu_button'))) st.trayOpen = false;
    if (r && r.win && st.open.has(r.win) && [...st.open].pop() !== r.win) { st.open.delete(r.win); st.open.add(r.win); }
    // "Put on bar": the next slot pressed takes the item; Cancel (or a press on anything else) leaves the bar as it was
    // Move (the slot card): the next slot pressed takes it, an occupied one swaps
    if (st.barPick && r && r.kind === 'slot' && r.slot) {
      if (st.barPick.from) act.barMove(st.barPick.from, r.slot); else act.barSet(r.slot, st.barPick.entry);
      toast(`${st.barPick.name} is on slot ${r.slot}.`); st.barPick = null; return true;
    }
    if (st.barPick && r && !(r.on && r.label === 'bar_pick:cancel')) { st.barPick = null; return true; }
    if (!r) {
      // a click outside the open windows closes the touch window; on desktop windows stay
      return false;
    }
    if (r.drag) { st.drag = r; r.drag(x); return true; }
    if (button === 2 && chatUi.rightClick(r)) return true;   // wave 8 talk: right click a friend's party frame: their card
    if (r.on) { r.on(button); uiSnd.press(r.label); return true; }
    switch (r.kind) {
      case 'slot':
        if (button === 2 && r.item) { act.barSet(r.slot, null); return true; }      // right-click takes an item off the bar
        if (r.ability || r.slot) hooks.input && hooks.input.inject({ k: 'cast', slot: r.slot }); st.pressed = `slot${r.slot}`; return true;
      case 'interact': hooks.input && hooks.input.inject({ k: 'interact' }); st.pressed = 'interact'; return true;
      case 'mark': hooks.input && hooks.input.inject({ k: 'talk', id: r.id }); return true;
      case 'next_target': hooks.input && hooks.input.inject({ k: 'tab', back: false }); st.pressed = 'next_target'; return true;
      case 'attack': hooks.input && hooks.input.inject({ k: 'attack' }); st.pressed = 'attack'; return true;
      case 'mount': act.mount(); st.pressed = 'mount'; return true;     // mounts: the phone's horseshoe
      case 'dash': act.dash(); st.pressed = 'dash'; return true;        // peydoor: the phone's Dash
      case 'menu_button': st.trayOpen = false; act.toggle(r.id); return true;
      case 'menu_tray': st.trayOpen = !st.trayOpen; return true;
      case 'minimap': act.toggle('map'); return true;
      case 'tracker_head': st.trackerCollapsed = !st.trackerCollapsed; return true;
      // a tracker row selects its quest and opens the map on it (the question it answers is "where do I go?"; the quest
      // log is one key or button away); the same row again closes the map
      case 'tracker_quest':
        if (st.open.has('map') && st.navQuest === r.id) { act.close('map'); return true; }
        act.showOnMap(r.id); return true;
      case 'chat': case 'window': case 'xp': return true;
      case 'player': case 'target': case 'party': return true;
      default: return true;
    }
  }

  const mapMove = createMapMove({ st, toHud, topRegion, size: () => st.layer || { W, H } });
  const miniWheel = createZoomWheel();   // minizoom: the wheel over the minimap
  const onMouseMove = (ev) => {
    if (overlayEv(ev)) { st.hover = null; return; }
    const p = toHud(ev.clientX, ev.clientY);
    if (hudEdit.on) { st.hover = null; if (ev.buttons & 1) hudEdit.move(p); return; }
    mapMove.move(p, ev.buttons);
    const lw = (st.layer && st.layer.W) || W, lh = (st.layer && st.layer.H) || H;
    st.hover = p.x >= 0 && p.y >= 0 && p.x < lw && p.y < lh ? p : null;
    if (st.drag && st.drag.drag && (ev.buttons & 1)) st.drag.drag(p.x);
    const d = st.itemDrag;
    if (d) { d.x = p.x; d.y = p.y; if (!d.active && Math.hypot(p.x - d.x0, p.y - d.y0) > 3) d.active = true; }
  };
  const onMouseDown = (ev) => {
    if (overlayEv(ev)) return;
    if (ev.pointerType === 'touch' || ev.sourceCapabilities && ev.sourceCapabilities.firesTouchEvents) return;
    const p = toHud(ev.clientX, ev.clientY);
    if (hudEdit.on) { if (ev.button === 0) hudEdit.down(p); ev.stopPropagation(); ev.preventDefault(); return; }   // hudmove: the world takes no presses
    st.hover = p;
    st.mods = { shift: !!ev.shiftKey, ctrl: !!(ev.ctrlKey || ev.metaKey) };
    // PC: an item in the bags (potion, ether, food, antidote) can be dragged onto a bar slot
    const r0 = st.mode === 'game' && ev.button === 0 ? topRegion(p.x, p.y) : null;
    mapMove.down(p, r0);
    st.itemDrag = r0 && r0.kind === 'bag' && r0.barItem
      ? { entry: `item:${r0.barItem}`, icon: (itemInfo(r0.barItem) || {}).icon || r0.barItem, x0: p.x, y0: p.y, x: p.x, y: p.y, active: false } : null;
    if (r0 && r0.kind === 'bag' && r0.isBag) st.itemDrag = { bagOver: r0.i, icon: r0.icon, x0: p.x, y0: p.y, x: p.x, y: p.y, active: false };   // greatbag: onto a worn bag
    // at the Lantern Chest: a bag item drags into the chest, a chest item drags onto the bags
    const chestUp = !!(st.chest && lastModel && lastModel.storage);
    if (chestUp && r0 && r0.kind === 'bag') st.itemDrag = { ...(st.itemDrag || { x0: p.x, y0: p.y, x: p.x, y: p.y, active: false }), icon: r0.icon || (st.itemDrag && st.itemDrag.icon), bagFrom: r0.i };
    if (chestUp && r0 && r0.kind === 'chest_item') st.itemDrag = { chestFrom: { tab: r0.tab, index: r0.index, item: r0.item }, icon: r0.icon, x0: p.x, y0: p.y, x: p.x, y: p.y, active: false };
    // a spare skill (Character window) drags onto a slot the same way
    if (r0 && r0.kind === 'spare' && r0.ability) st.itemDrag = { entry: r0.ability, icon: r0.icon || (abilityInfo(r0.ability) || {}).icon, x0: p.x, y0: p.y, x: p.x, y: p.y, active: false };
    // a bar slot (skill or item): held and moved a few pixels it drags to another slot (swap) or off the bar; a plain
    // click still casts, on release (the drag has to be ruled out first), as an action button does in the classic MMOs
    if (r0 && r0.kind === 'slot' && r0.slot && !st.barPick && (r0.ability || r0.item)) {
      const s = lastModel && (lastModel.bar || [])[r0.slot - 1];
      st.itemDrag = { from: r0.slot, entry: r0.item ? `item:${r0.item}` : r0.ability, name: (s && s.name) || '', icon: (s && s.icon) || null,
        x0: p.x, y0: p.y, x: p.x, y: p.y, active: false };
      st.pressed = `slot${r0.slot}`;
      ev.stopPropagation(); ev.preventDefault();
      return;
    }
    if (press(p.x, p.y, ev.button)) { ev.stopPropagation(); ev.preventDefault(); }
  };
  const onMouseUp = (ev) => {
    mapMove.up();
    hudEdit.up();
    if (overlayEv(ev)) { st.drag = null; st.itemDrag = null; return; }
    st.drag = null; st.pressed = null;
    const d = st.itemDrag;
    st.itemDrag = null;
    if (!d || !ev) return;
    if (!d.active) { if (d.from) press(d.x0, d.y0, 0); return; }   // a bar slot clicked, not dragged: cast it
    const p = toHud(ev.clientX, ev.clientY);
    if (d.bagOver != null) {
      const w = [...st.regions].reverse().find((o) => o.kind === 'wornbag' && inRect(o.rect, p.x, p.y));
      if (w) { act.bagSwap(d.bagOver, w.k); return; }
      if (d.bagFrom == null) return;
    }
    // the Lantern Chest: dropped on the bags takes it, dropped on the chest stores it
    if (d.chestFrom || d.bagFrom != null) {
      const under = [...st.regions].reverse().filter((o) => inRect(o.rect, p.x, p.y));
      const onWin = (id) => under.some((o) => o.kind === 'window' && o.id === id);
      if (d.chestFrom && (onWin('bags') || under.some((o) => o.kind === 'bag'))) { act.chestTake(d.chestFrom.tab, d.chestFrom.index, d.chestFrom.item); return; }
      if (d.bagFrom != null && onWin('chest')) {
        const tb = under.find((o) => o.label === 'chest_tab:shared') ? 'shared' : under.find((o) => o.label === 'chest_tab:hero') ? 'hero' : (st.chest && st.chest.tab) || 'hero';
        act.chestStore(d.bagFrom, tb); return;
      }
      if (!d.entry) return;
    }
    // the slot under the pointer, even where a window edge overlaps the bar
    const r = [...st.regions].reverse().find((o) => o.kind === 'slot' && o.slot && inRect(o.rect, p.x, p.y));
    if (d.from) {
      if (r && r.slot !== d.from) act.barMove(d.from, r.slot);
      else if (!r && !nearBar(p)) act.barTakeOff(d.from);            // dropped off the bar (not in a gap between slots): taken off
      return;
    }
    if (r) act.barSet(r.slot, d.entry);
  };
  /** Is a HUD point on the desktop bar's row (a slot or the gap between two)? A drag let go there is not "off the bar". */
  const nearBar = (p) => {
    const bar = (layoutNow().bar || []);
    if (!bar.length) return false;
    const x0 = bar[0].x - 4, x1 = bar[bar.length - 1].x + bar[bar.length - 1].w + 4, y0 = bar[0].y - 4, y1 = bar[0].y + bar[0].h + 4;
    return p.x >= x0 && p.x < x1 && p.y >= y0 && p.y < y1;
  };
  const onWheel = (ev) => {
    if (overlayEv(ev)) return;
    if (hudEdit.on) { ev.preventDefault(); ev.stopPropagation(); return; }
    const p = toHud(ev.clientX, ev.clientY);
    const r = topRegion(p.x, p.y);
    if (mapMove.wheel(p, r, ev)) { ev.preventDefault(); return; }
    // minizoom: the wheel over the minimap (or its + and -) zooms it, one stop a notch
    if (st.mode === 'game' && r && (r.kind === 'minimap' || r.miniZoom)) {
      const n = miniWheel(ev, st.now || 0);
      if (n && canStep(options.miniZoom, n)) act.setOption('miniZoom', stepZoom(options.miniZoom, n));
      ev.preventDefault(); return;
    }
    if (r && r.kind === 'chat') { st.chatScroll += ev.deltaY < 0 ? 1 : -1; ev.preventDefault(); return; }
    const sr = [...st.regions].reverse().find((o) => o.scroll && inRect(o.rect, p.x, p.y));
    if (sr) { sr.scroll(ev.deltaY < 0 ? -1 : 1); ev.preventDefault(); return; }
    // BACKLOG 194: nothing under the pointer took it, so over the world in play the wheel zooms the camera (main.js wheelZoom;
    // the Horizon camera's own wheel listener on the canvas handles it when that camera is on). A pinch on a trackpad
    // arrives as a wheel with ctrlKey: never let it zoom the page itself while the game is up
    if (st.mode === 'game' && !r && ev.target === canvas && hooks.wheelZoom && hooks.wheelZoom(ev)) { ev.preventDefault(); return; }
    if (ev.ctrlKey && st.mode === 'game') ev.preventDefault();
  };
  window.addEventListener('mousemove', onMouseMove, true);
  window.addEventListener('mousedown', onMouseDown, true);
  window.addEventListener('mouseup', onMouseUp, true);
  window.addEventListener('wheel', onWheel, { capture: true, passive: false });
  window.addEventListener('blur', () => mapMove.cancel());
  for (const k of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) window.addEventListener(k, (ev) => mapMove.touch(ev), { capture: true, passive: true });
  window.addEventListener('contextmenu', (ev) => { if (!overlayEv(ev)) ev.preventDefault(); }, true);

  // ---------------------------------------------------------------- keyboard
  const onKey = (down) => (ev) => {
    if (overlayEv(ev)) return;
    if (st.mode !== 'game') {
      if (!down) return;
      if (st.mode === 'title' && st.rebinding) {   // Options on the welcome screen: the key list works there too
        ev.stopPropagation(); ev.preventDefault();
        if (ev.code !== 'Escape') act.setOption('binds', rebind(options.binds, st.rebinding, ev.code));
        st.rebinding = null;
        return;
      }
      if (st.mode === 'create' && st.nameFocus && ev.code !== 'Enter' && ev.code !== 'Escape' && ev.code !== 'Tab') { ev.stopPropagation(); return; }
      ev.stopPropagation();
      if (ev.code === 'Enter' || ev.code === 'NumpadEnter') {
        ev.preventDefault();
        if (st.mode === 'title' && !st.open.has('menu')) { const last = store.list()[0]; if (last) act.enter(last.id); else act.go('create'); }   // Enter: Continue
        else if (st.mode === 'select' && st.selId != null) act.enter(st.selId);
        else if (st.mode === 'create') act.create();
      } else if (ev.code === 'Escape') {
        if (st.mode === 'title') { st.open.delete('menu'); st.friendsOpen = false; st.fsHelp = false; }
        else if (st.mode === 'create') act.go(store.list().length ? 'select' : 'title'); else if (st.mode === 'select') act.go('title');
      } else if (st.mode === 'select' && (ev.code === 'ArrowDown' || ev.code === 'ArrowUp')) {
        const list = store.list(); const i = list.findIndex((c) => c.id === st.selId);
        const n = list[(i + (ev.code === 'ArrowDown' ? 1 : list.length - 1)) % list.length]; if (n) st.selId = n.id; st.confirm = null;
      } else if (st.mode === 'create' && (ev.code === 'ArrowLeft' || ev.code === 'ArrowRight' || ev.code === 'Tab')) {
        ev.preventDefault();
        const order = classOrder();
        const i = order.indexOf(st.cls || order[0]);
        st.cls = order[(i + (ev.code === 'ArrowLeft' || ev.shiftKey ? order.length - 1 : 1)) % order.length];
      } else if (st.mode === 'create' && !st.nameFocus && /^Key[A-Z]$/.test(ev.code)) { act.focusName(); }
      return;
    }
    // game
    if (down && hudEdit.on) {                    // hudmove: Esc is Done; no other key reaches the world
      ev.stopImmediatePropagation(); ev.preventDefault();
      if (ev.code === 'Escape' && !ev.repeat) hudEdit.close(true);
      return;
    }
    if (!down) photoUi.keyUp(ev);                // wave 8 photo: lets go of a held camera key (the event goes on as before)
    if (st.rebinding) {
      if (!down) return;
      ev.stopPropagation(); ev.preventDefault();
      if (ev.code !== 'Escape') act.setOption('binds', rebind(options.binds, st.rebinding, ev.code));
      st.rebinding = null;
      return;
    }
    if (ev.repeat && down) { if (ev.code === 'Tab') ev.preventDefault(); }
    if (down && !ev.repeat && talkUi.key(ev, st, options.binds, act)) { ev.stopPropagation(); ev.preventDefault(); return; }   // quest scenes
    if (down && photoUi.key(ev, lastModel, options.binds)) { ev.stopPropagation(); ev.preventDefault(); return; }   // wave 8 photo: P, and every key while open
    if (down && emoteUi.key(ev, options.binds, lastModel)) { ev.stopPropagation(); ev.preventDefault(); return; }   // wave 7 anim: Space, G, the ring
    const route = routeKey(ev.code, down, options.binds);
    if (route.kind === 'pass') return;
    ev.stopPropagation();
    if (route.kind === 'swallow') { ev.preventDefault(); return; }
    if (route.kind === 'drive') {
      ev.preventDefault();
      if (ev.repeat) return;
      for (const [op, arg] of route.ops) if (hooks.input) hooks.input[op](arg);
      return;
    }
    // ui actions
    if (!down || ev.repeat) return;
    ev.preventDefault();
    if (route.action === 'menu') {
      const open = [...st.open];
      if (st.mirror) looks.close();
      else if (st.speciesCard) st.speciesCard = null;   // species slice 1: asked again next time (it plays as Hearthkin meanwhile)
      else if (dlootUi.close()) { /* wave 10 dloot: Esc closes the drop card */ }
      else if (chatUi.escape()) { /* wave 9 fixes: Esc closes the Say sheet, a friend's card or the chat log */ }
      else if (notesUi.escape()) { /* wave 9 notes: Esc closes the writer, the reader or a card */ }
      else if (depthUi.escape()) { /* wave 10 dtiers: Esc closes the board or the coffer */ }
      else if (st.barPick || st.slotCard) { st.barPick = null; st.slotCard = null; }
      else if (st.hint) act.dismissHint();
      else if (st.dialog) act.closeDialog();
      else if (st.chest) act.closeChest();
      else if (open.length) act.close(open[open.length - 1]);
      else if (lastModel && lastModel.target) hooks.input && hooks.input.inject({ k: 'clear' });
      else act.toggle('menu');
      return;
    }
    if (route.action === 'interact') { hooks.input && hooks.input.inject({ k: 'interact' }); return; }
    if (route.action === 'mount') { act.mount(); return; }      // mounts: summon, or get off (src/sim/mounts.js)
    if (route.action === 'leave') { act.leaveZone(); return; }  // peydoor: leave a dungeon or cave (a second press cancels the channel)
    if (route.action === 'sit') {
      // the sim ignores sit in combat: say so instead of failing silently (CRITIQUE_1 item 18)
      if (lastModel && lastModel.player && lastModel.player.inCombat) quietSay("You can't rest in combat.");
      else send({ t: 'sit' });
      return;
    }
    if (route.action === 'chat') { chatUi.toggle(); return; }     // backlog 177
    act.toggle(route.action);
  };
  window.addEventListener('keydown', onKey(true), true);
  window.addEventListener('keyup', onKey(false), true);

  // ---------------------------------------------------------------- sim events that drive windows and prompts
  const FAIL_TEXT = { gold: 'Not enough gold.', bag_full: 'Your bags are full.', range: 'Too far away.', level: 'You are not high enough level.',
    class: 'Your class cannot use that.', weapon: 'You cannot use that weapon.', armor: 'You cannot wear that armor.', combat: 'Not while in combat.',
    no_value: 'The vendor will not buy that.', chest_full: 'The chest is full. Buy a row or take something out.', max: 'That tab is as big as it gets.',
    quest: 'Quest items stay in the quest bag.', dead: 'Not while dead.', bags_full: 'You can wear 4 bags.', satchel: 'Your satchel stays on. It grows as you level.',
    two_hands: 'Greatblade puts your sword in both hands, so you cannot use a shield. Reset that talent to use one.', cooldown: 'Not ready yet.', full: 'You are already at full health.',
    known: 'You already know that.', points: 'No talent points left.', tier: 'That tier is not open yet.', dependency: 'A deeper talent needs that one.', empty: 'Nothing to reset.' };
  const QUEST_FAIL_TEXT = { bag_full: 'Your bags are full. Sell or drop an item, then try again.', range: 'Too far away. Walk closer and talk again.',
    not_ready: 'That quest is not finished yet.', not_active: 'You do not have that quest.' };
  function onOwnEvent(ev) {
    const me = playerId;
    if (talkUi.onEvent(ev, me, st)) return;     // quest scenes: the turn-in flourish stands in for the banner
    if (emoteUi.onEvent(ev, me)) return;         // wave 7 anim: an emote the sim refused (combat, riding, working)
    const gl = groupEvent(ev, me, nameOf);
    if (gl) { if (gl.toast) toast(gl.toast, 3); if (gl.say) say(gl.say[0], gl.say[1]); return; }
    if (prof.onEvent(ev, me)) return;            // professions (prof_ui.js)
    if (glyphs.onEvent(ev, me)) return;          // Inscriptions (glyph_ui.js)
    if (wdoor.onEvent(ev, me)) return;           // word doors (worddoor_ui.js)
    if (riddleUI.onEvent(ev, me)) return;        // wave 9 riddles (riddle_ui.js)
    if (looks.onEvent(ev, me)) return;           // the free mirror (create_screen.js)
    switch (ev.type) {
      case 'interact':
        if (ev.src !== me) return;
        if (st.dialog && st.dialog.ent === ev.id) Object.assign(st.dialog, { trainer: ev.trainer || null, vendor: ev.vendor || null, inn: ev.inn || null, flight: ev.flight || null, ride: ev.ride || null, line: st.dialog.line + 1 });
        else { st.dialog = dialogFromInteract(ev); st.dialog.line = Math.floor(st.now * 7); if (st.metrics.touch) st.open.clear(); }
        return;
      case 'chest_open':
        if (ev.src !== me) return;
        st.dialog = null; st.confirm = null; st.itemPick = null;
        if (st.metrics.touch) st.open.clear();
        st.chest = { ent: ev.id, tab: (st.chest && st.chest.tab) || 'hero', place: ev.place || null, pick: null, scroll: 0, t0: st.now };
        st.open.add('bags');
        return;
      case 'chest': {
        if (ev.id !== me) return;
        const nm = ev.item ? (itemInfo(ev.item) || { name: ev.item }).name : '';
        const qty = ev.qty > 1 ? ` x${ev.qty}` : '';
        const heroName = (lastModel && lastModel.player && lastModel.player.name) || 'your hero';
        if (ev.kind === 'store') say('loot', `Stored ${nm}${qty}${ev.tab === 'shared' ? ' in Shared' : ''}.`);
        else if (ev.kind === 'take') say('loot', `Took ${nm}${qty} from the chest.`);
        else if (ev.kind === 'move') say('loot', `Moved ${nm}${qty} to ${ev.to === 'shared' ? 'Shared' : heroName}.`);
        else if (ev.kind === 'row') { toast(`+10 slots: ${ev.size} in ${ev.tab === 'shared' ? 'Shared' : heroName}.`, 3); say('loot', `You buy a chest row for ${ev.cost} gold.`); }
        return;
      }
      case 'quest_dialog':
        if (ev.id !== me || !st.dialog || st.dialog.ent !== ev.ent) return;
        Object.assign(st.dialog, { offers: ev.offers || [], turnins: ev.turnins || [], progress: ev.progress || [], soon: ev.soon || [], rewards: ev.rewards || st.dialog.rewards || null });
        if (ev.board) Object.assign(st.dialog, { board: ev.board, above: ev.above || [], log: ev.log || null });   // Quest Board (?questboard=1): the list stays up
        // one thing to say and nothing else: open it directly (the first quest, a single turn-in)
        if (st.dialog.page === 'main' && !st.dialog.board && !st.dialog.trainer && !st.dialog.vendor && st.dialog.turnins.length + st.dialog.offers.length === 1) {
          st.dialog.page = 'quest'; st.dialog.quest = st.dialog.turnins[0] || st.dialog.offers[0]; st.dialog.choice = 0;
        }
        return;
      case 'qboard':   // Quest Board (?questboard=1): one line for a Take all
        if (ev.id === me && qboard.ui) qboard.ui.onTook(ev);
        return;
      case 'train':
        if (ev.id !== me) return;
        st.trained.add(ev.ability);
        if (st.trainerMark && st.trainerMark.abilities.every((a) => st.trained.has(a))) st.trainerMark = null;
        toast(`You learn ${(abilityInfo(ev.ability) || { name: ev.ability }).name}.`);
        say('system', `You learn ${(abilityInfo(ev.ability) || { name: ev.ability }).name}. It is on your bar.`);
        return;
      case 'cmd_reject': {
        // a refused quest turn-in or accept used to fail with no word (Scott 2026-11-20: "Complete (pick one)" did nothing)
        const onBoard = !!(st.dialog && st.dialog.board && qboard.ui);   // Quest Board (?questboard=1): its own refusals (log full, not posted here)
        if (ev.id !== me || (ev.cmd !== 'quest_turnin' && ev.cmd !== 'quest_accept' && !(onBoard && ev.cmd === 'qboard_take'))) return;
        const t = QUEST_FAIL_TEXT[ev.reason] || (onBoard ? qboard.ui.failText(ev.reason, st.dialog) : null);
        if (t) { toast(t); say('error', t); }
        return;
      }
      case 'train_fail': case 'inventory_fail': case 'talent_fail':
        if (ev.id !== me) return;
        if (ev.type === 'inventory_fail' && ev.cmd === 'use_item' && ev.reason === 'no_item') { const t = `No ${(itemInfo(ev.item) || { name: ev.item }).name} left.`; toast(t); say('error', t); return; }
        if (ev.reason === 'bag_short') { const t = `Your things would not fit. Clear ${ev.short} more bag slot${ev.short === 1 ? '' : 's'} first.`; toast(t); say('error', t); return; }   // greatbag
        if (FAIL_TEXT[ev.reason]) { toast(FAIL_TEXT[ev.reason]); say('error', FAIL_TEXT[ev.reason]); }
        return;
      case 'inventory':
        if (ev.id !== me) return;
        if (ev.kind === 'buy') say('loot', `You buy ${(itemInfo(ev.item) || { name: ev.item }).name}${ev.qty > 1 ? ` x${ev.qty}` : ''} for ${ev.cost} gold.`);
        else if (ev.kind === 'sell') say('loot', `You sell ${(itemInfo(ev.item) || { name: ev.item }).name}${ev.qty > 1 ? ` x${ev.qty}` : ''} for ${ev.gold} gold.`);
        else if (ev.kind === 'buyback') say('loot', `You buy back ${(itemInfo(ev.item) || { name: ev.item }).name}.`);
        else if (ev.why === 'two_hands') {   // greatbag: Greatblade taken or given up
          const nm = (itemInfo(ev.item) || { name: ev.item }).name;
          const t = ev.kind === 'equip' ? `Your hand is free: ${nm} is back on.` : ev.waiting ? `Greatblade needs both hands. Your bags are full, so ${nm} waits in the bags window (Take).` : `Greatblade needs both hands: ${nm} is in your bags.`;
          toast(t, 3); say('system', t);
        } else if (ev.kind === 'unequip' && ev.slot === 'bag') say('system', `You take off ${(itemInfo(ev.item) || { name: ev.item }).name}. It is in your bags.`);
        else if (ev.kind === 'equip' && ev.off) say('system', `${(itemInfo(ev.item) || { name: ev.item }).name} replaces ${(itemInfo(ev.off) || { name: ev.off }).name}.`);
        else if (ev.kind === 'equip') say('system', `Equipped ${(itemInfo(ev.item) || { name: ev.item }).name}.`);
        return;
      case 'level': {
        if (ev.id !== me) return;
        // the flourish (gold flash, banner) and the log say what is new and where to get it (CRITIQUE_1 item 16)
        const lines = [];
        const names = (ev.trainable || []).map((id) => (abilityInfo(id) || { name: id }).name);
        const where = ev.trainer ? ` (${ev.trainer.name}${ev.trainer.zone ? `, ${zoneNames[ev.trainer.zone] || ev.trainer.zone}` : ''})` : ' (your class trainer in Willowmere)';
        if (names.length) { const l = `New ability at your trainer: ${names.join(', ')}${where}`; lines.push(l); say('system', `${l}.`); }
        if (ev.b2) {
          // Builds 2: a point every level; auto-spend (to level 5) may take it at once (b2_talent kind 'auto' rewrites this line)
          if (ev.b2Free > 0) { const l = `${ev.b2Free} talent point${ev.b2Free > 1 ? 's' : ''} to spend (${st.metrics.touch ? TOUCH_TALENTS : 'N'})`; lines.push(l); say('system', `You have ${l}.`); }
          // cap 40 (stage 2): the third keystone slot opens at 40 (RULES.keystoneSlots). DRAFT words, Scott to approve.
          const ks = keystoneSlots(ev.level);
          if (ks === 3 && keystoneSlots(ev.level - 1) < 3) { const l = 'A third keystone slot is open.'; lines.push(l); say('system', l); toast(l, 3); }
        } else if (ev.talentPoints > 0) { const l = `${ev.talentPoints} talent point${ev.talentPoints > 1 ? 's' : ''} to spend (${st.metrics.touch ? TOUCH_TALENTS : 'N'})`; lines.push(l); say('system', `You have ${l}.`); }
        else if (ev.firstTalentAt) lines.push(`Your first talent point comes at level ${ev.firstTalentAt}`);
        if (ev.bagGrew > 0) { const l = `Your satchel stretches: +${ev.bagGrew} bag slots`; lines.push(l); say('loot', `${l}.`); }
        lines.push('Health and power grow stronger');
        st.levelUp = { t0: st.now, level: ev.level, lines };
        // the trainer's mark turns gold until you train (or for two minutes)
        if (names.length && ev.trainer && ev.trainer.npc) st.trainerMark = { npc: ev.trainer.npc, until: st.now + 120, abilities: ev.trainable.slice() };
        return;
      }
      case 'b2_talent': {
        if (ev.id !== me) return;
        const cd = b2Class(lastModel && lastModel.player && lastModel.player.cls);
        const n = cd && cd.nodes[ev.node];
        const name = n ? n.name : ev.node;
        if (ev.kind === 'auto') {
          // BUILDS_2 3.4: "+1 Bulwark: Iron Skin. Change?"
          const t = n && cd.tracks.find((x) => x.id === n.track);
          const key = st.metrics.touch ? TOUCH_TALENTS : 'N';
          const l = `+1 ${t ? `${t.name}: ` : ''}${name} (auto-spent; change it in Talents)`;
          say('system', `Auto-spend: +1 ${t ? `${t.name}: ` : ''}${name}. Change it in Talents (${key}).`);
          if (st.levelUp && st.now - st.levelUp.t0 < 1) {
            const i = st.levelUp.lines.findIndex((x) => x.includes(' to spend ('));
            if (i >= 0) { if (ev.free > 0) st.levelUp.lines[i] = `${ev.free} talent point${ev.free > 1 ? 's' : ''} to spend (${key})`; else st.levelUp.lines.splice(i, 1); }
            if (!st.levelUp.lines.includes(l)) st.levelUp.lines.unshift(l);
          } else toast(`+1 ${name}`);
        } else if (ev.kind === 'undo') toast(`Undone: ${name} (${ev.ranks}/${n ? n.maxRanks : '?'})`);
        return;
      }
      case 'b2_fail': {
        if (ev.id !== me) return;
        const t = b2FailText(ev.reason, st.b2Last);
        if (t) { toast(t); say('error', t); }
        return;
      }
      case 'b2_respec':
        if (ev.id !== me) return;
        toast(ev.cost ? `Talents reset for ${ev.cost} gold. Your points are back.` : 'Talents reset. Your points are back.', 3);
        say('system', ev.cost ? `Your talents are reset (${ev.cost} gold). Your points are back to spend.` : 'Your talents are reset. Your points are back to spend.');
        return;
      case 'b2_pick': {
        if (ev.id !== me) return;
        const nm = (abilityInfo(ev.ability) || { name: null }).name || ev.ability;
        toast(`You learn ${nm}.`);
        say('system', ev.passive ? `You learn ${nm}. It works on its own and takes no bar slot.` : `You learn ${nm}. It is on your bar.`);
        return;
      }
      case 'b2_link': {   // skill link slots
        if (ev.id !== me || !PM.links) return;
        const nm = ev.link ? (abilityInfo(ev.link) || B2_ABILITIES[ev.link] || { name: ev.link }).name : null;
        const lv = ((lastModel && lastModel.builds2 && lastModel.builds2.links) || { levels: [20, 40] }).levels[ev.slot];
        const t = nm ? PM.LINK_WORDS.slotted.replace('{name}', nm).replace('{n}', String(lv)) : PM.LINK_WORDS.emptied;
        toast(t); say('system', t);
        return;
      }
      case 'b2_calling': {   // Epithets
        if (ev.id !== me || !PM.calling) return;
        const c = PM.callingById(ev.calling), title = PM.callingTitle((lastModel && lastModel.player && lastModel.player.clsName) || 'Warden', c);
        const t = (ev.was ? PM.CALLING_WORDS.changed : PM.CALLING_WORDS.chosen).replace('{title}', title);
        toast(t, 4); say('system', t);
        return;
      }
      case 'b2_pick_ready': {
        if (ev.id !== me) return;
        const key = st.metrics.touch ? TOUCH_TALENTS : 'N';
        const nms = (ev.options || []).map((id) => (abilityInfo(id) || { name: id }).name);
        const l = `New skill: choose ${nms.join(' or ')} (Talents)`;
        say('system', `Choose a new skill: ${nms.join(' or ')}. Open Talents (${key}).`);
        if (st.levelUp && st.now - st.levelUp.t0 < 1) { if (!st.levelUp.lines.includes(l)) st.levelUp.lines.splice(1, 0, l); } else toast(`New skill to choose (${key})`, 3);
        return;
      }
      case 'b2_leaning':
        if (ev.id === me) {
          const cd = b2Class(lastModel && lastModel.player && lastModel.player.cls);
          const b = cd && cd.builds.find((x) => x.id === ev.build);
          toast(`Leaning: ${b ? b.name : "your trainer's choice"}`);
        }
        return;
      case 'b2_auto':
        if (ev.id === me) toast(`Auto-spend ${ev.on ? 'on' : 'off'}`);
        return;
      case 'area':
        if (ev.id === me && ev.name) toast(ev.name, 2);
        return;
      case 'bar_fail':
        if (ev.id === me) toast(ev.reason === 'empty' ? 'That slot is empty.' : ev.reason === 'not_usable' ? 'Only items you can use go on the bar.' : 'That cannot go there.');
        return;
      case 'secret_found':
        if (ev.id === me) toast(`Secret found: ${ev.name || 'a hidden cache'}!`, 3);
        return;
      case 'quest':
        if (ev.id === me && ev.kind === 'complete') toast(`${(questInfoName(ev.quest))}: complete`, 2.5);
        // turned in: a banner drawn above every window, the npc's included (it used to land behind the dialog)
        if (ev.id === me && ev.kind === 'turnin') {
          const bits = [ev.xp ? `+${ev.xp} XP` : '', ev.gold ? `+${ev.gold} gold` : ''].filter(Boolean);
          st.banner = { title: `Quest complete: ${questInfoName(ev.quest)}`, sub: bits.join('   '), until: st.now + 3.5 };
        }
        return;
      case 'lantern':
        if (ev.id === me) toast(`Lantern bound: ${ev.name || 'this lantern'}`, 3);
        return;
      case 'loot_pending':
        if (ev.id === me) toast(`Bags full: ${ev.total || ''} waiting (Bags, Take)`.replace('  ', ' '), 3);
        return;
      case 'respawn':
        if (ev.id === me) say('system', 'You wake at the lantern.');
        return;
      case 'quest_hook':
        if (ev.id === me) for (const l of ev.lines || []) say('say', l);
        if (ev.id === me && ev.hint) toast((ev.lines || []).join(' '), 8);   // questfix: what counts for the quest
        return;
      // world life (src/sim/worldlife.js): the story card, coming back rested, Night at the Stones
      case 'story':
        if (ev.id === me) st.story = { title: ev.title, lines: ev.lines || [], until: st.now + 40 };
        return;
      case 'rest':
        if (ev.id === me && ev.gained > 0) toast('Rested: your kills give double experience for a while', 4);
        return;
      case 'world_event':
        if (ev.text) toast(ev.text, 5);
        return;
      default:
    }
  }
  const questInfoName = (id) => { const q = id && questInfoById(id); return q ? q.name : id; };
  /** The player's resource kind now (Resolve / Focus / Mana in the log). */
  function resKindNow() {
    const p = lastModel && lastModel.player;
    return (p && p.res && p.res.kind) || (p && (classInfo(p.cls) || {}).resource) || 'mana';
  }
  /** "Not enough Resolve." and friends: one quiet line at most every few seconds, never the same one twice in a row
   *  within 6 s (CRITIQUE_1 items 6 and 19). */
  function quietSay(text) {
    const q = st.quiet;
    if (st.now - q.t < 2.5 || (q.text === text && st.now - q.t < 6)) return;
    st.quiet = { text, t: st.now };
    say('error', text);
  }

  /** hudmove: the resized pixel pieces, under every window. On the pixel HUD the windows are on the HUD layer, some with a
   *  hole for the map or the 3D hero, so the pieces keep out of them. */
  function composePieces(ctx) {
    if (!pieceLayer.used) return;
    const W1 = (st.layer && st.layer.W) || W;
    pieceLayer.compose(ctx, tomeStyle() ? [] : (st.regions || []).filter((r) => r.kind === 'window' && r.rect && r.rect.w < W1 - 1).map((r) => r.rect));
  }

  // ---------------------------------------------------------------- the object
  const ui = {
    get mode() { return st.mode; },
    titleScene,                         // main.js titleView: the hero for the welcome screen's square
    setBuild(v) { buildTag = v ? String(v).slice(0, 7) : null; },   // the welcome screen's build tag (version.json)
    get state() { return st; },
    get options() { return options; },
    /** Drivers (qa/render/stage2_shots.py): empty the chat log so a still is photo-clean. */
    clearLog() { log.length = 0; },
    /** wave 6: main.js hands in the boss intro card's draw (src/ui/boss_card.js); drawn after the HUD, under the windows */
    set bossCard(fn) { bossCardDraw = fn; },
    photo: photoUi, setPhotoHooks(h) { Object.assign(photoHooks, h); },   // wave 8 photo: main.js hands in the capture and the camera
    notify(text, secs = 4) { toast(text, secs); },
    get model() { return lastModel; },
    get regions() { return st.regions; },
    store, act, local, log,
    draw,
    /** Map art: the screen-resolution map pass, on the game canvas, before the HUD layer goes over it (main.js). */
    drawMapPass(ctx, layout) { if (mapPass && ctx) mapPass.draw(ctx, layout); },
    /** hudgrand: the Grand tome at device resolution: under the pixel layer (after the map pass), then over it.
     *  wintome: the windows' hi-res layer goes over the HUD's frames, under the HUD pixel layer. */
    drawTomeUnder(ctx, layout) {
      const holes = ctx ? tome.holes : [];
      if (!holes.length) { hud.tome.paintUnder(ctx, layout); composePieces(ctx); }
      else {
        // a window hole (world map art, the Character doll) shows what is under the windows: keep the HUD frames out of it
        ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.beginPath(); ctx.rect(0, 0, ctx.canvas.width, ctx.canvas.height);
        for (const h of holes) ctx.rect(h.x, h.y, h.w, h.h);
        ctx.clip('evenodd');
        try { hud.tome.paintUnder(ctx, layout); composePieces(ctx); } finally { ctx.restore(); }
      }
      if (ctx) tome.composite(ctx);
    },
    drawTomeOver(ctx, layout) { hud.tome.paintOver(ctx, layout); },
    get hudStyle() { return tomeStyle() ? 'tome' : 'classic'; },
    get tomeCost() { return hud.tome.cost; },
    get tome() { return hud.tome; },   // hudgrand: QA (profile, skip)
    mapPass,
    setMetrics({ cssPerHud, touch: t }) { st.metrics.cssPerHud = cssPerHud; if (t != null) st.metrics.touch = t; },
    layout: layoutNow,
    /** Touch / driver entry points (src/input/touch.js). */
    press, topRegion,
    hudEdit,   // hudmove (src/ui/hud_edit.js): touch.js hands it the finger; drivers
    hudPoint: toHud,
    setJoystick(j) { st.joystick = j; },
    setLongTip(p) {
      st.longTip = p;
      // a long press on an item on the bar pins its card (Take off bar); it stays after the finger lifts
      const r = p && st.mode === 'game' ? topRegion(p.x, p.y) : null;
      if (r && r.kind === 'slot' && r.item) st.slotCard = { slot: r.slot, item: r.item };
      // a skill out of a fight (its slot fires on release then, so this hold cast nothing): Move, Take off bar
      else if (r && r.kind === 'slot' && r.ability && r.tapOnly) st.slotCard = { slot: r.slot, ability: r.ability };
      else if (emoteUi.longPress(r)) st.longTip = null;   // wave 7 anim: a long press on your own portrait opens the emote ring
      else if (chatUi.longPress(r)) st.longTip = null;    // wave 8 talk: a long press on a friend's party frame opens their card
    },
    setPressed(id) { st.pressed = id; },
    /** Quest scenes: view.talk for the 3D renderer (talk_ui.js view), and the talk state for drivers. */
    talkView: (snap) => (st.mode === 'game' ? talkUi.view(st, snap, playerId, st.metrics.touch) : null),
    talk: talkUi,
    delve: delveUi,   // wave 10 dflow (src/ui/delve_ui.js)
    tame: tameUi,   // taming slice 1 (src/ui/tame_ui.js; null with the flag off): drivers
    rift: riftUi,   // wave 10 drift (src/ui/rift_ui.js): main.js passes #rift= links
    descent: descentUi,   // BACKLOG 219 (src/ui/descent_ui.js): drivers
    /** BACKLOG 219: the Long Descent's hooks (main.js; src/descent/flow.js). */
    setDescent(h) { descentUi.setHooks(h); },
    /** The stored hero being played (the Heroes list id), or null. */
    get charId() { return st.charId; },

    depths: depthUi,   // wave 10 dtiers (src/ui/depth_ui.js): drivers
    chat: chatUi,   // wave 8 talk (src/ui/chat_ui.js): coop.js feeds it
    notes: notesUi,   // wave 9 notes (src/ui/notes_ui.js): main.js wires it

    second: secondUi,   // wave 9 second (src/ui/second_ui.js): second_coop.js drives it

    dloot: dlootUi,   // wave 10 dloot (src/ui/dloot_ui.js): drivers and the 3D columns read dloot.S.drops
    openEmotes: () => emoteUi.open(true),   // wave 8 talk: the Say sheet's Emotes button
    onboard: onb,   // wave 7 onboarding hints (drivers and tests)
    /** True when a HUD point belongs to the UI (a region, an open window, or a non-game screen). */
    owns(x, y, who) { if (hudEdit.on) return true; const r = st.mode === 'game' ? topRegion(x, y) : null; return st.mode !== 'game' || (!!r && !(who === 'cam' && r.camThrough)); },   // 'cam': horizon_input.js (wave 8 photo)
    handleEvents(events, ctx) {
      for (const ev of events) {
        for (const l of eventLines(ev, { me: playerId, resourceKind: resKindNow(), isMist: (id) => mistCue.isMist(id, lastSnap), ...ctx })) (l.quiet ? quietSay(l.text) : say(l.ch, l.text));
        // mistcue: the first blow or spell the mist turns away says why, once per boss per copy (src/ui/mist_cue.js)
        const mc = playerId != null ? mistCue.event(ev, playerId, lastSnap) : null;
        if (mc) { const line = mistLines.first(mc); toast(line, 3); say('system', line); }   // 3 s, not 6: it sat over the boss name and mist mark (verify_mistcue Low); the chat keeps the line
        if (playerId != null) { onb.onEvent(ev, playerId); onOwnEvent(ev); dlootUi.onEvent(ev, playerId, lastSnap, zoneNames); }   // wave 7 onboarding sees what the hero did; wave 10 dloot: drops
        if (playerId != null) riftUi.onEvent(ev, playerId);   // wave 10 drift: rift toasts
        if (tameUi && playerId != null) tameUi.onEvent(ev, playerId, lastSnap && lastSnap.entities ? lastSnap.entities.find((x) => x.id === playerId) : null);   // taming slice 1
        if (playerId != null) descentUi.onEvent(ev, playerId);   // BACKLOG 219: a new floor, the landing
        if (playerId != null && (/^swim_/.test(ev.type || '') || (ev.type === 'dismount' && (ev.reason === 'water' || ev.reason === 'land')))) {   // Under the Water (land: a water mount off at the shore, slice 2)
          if (breath.ui) breath.ui.onEvent(ev, playerId); else { if (breath.held.length < 20) breath.held.push([ev, playerId]); breathFor({ swim: true }); }
        }
      }
    },
    /** The npc template whose mark is gold after a level-up with new abilities (main.js adds it to the quest marks). */
    get trainerMark() { return st.trainerMark && st.trainerMark.until > st.now ? st.trainerMark.npc : null; },
    /** Phone layer mode for the renderer: 'big' (play) or 'win' (a 640x360 menu window is open). */
    get hudMode() { return hudMode(); },
    /** The creation screen's or the mirror's turntable request (main.js view.stage; renderer3d draws the 3D hero), or null. */
    get stage() { return looks.stage() || (dollReq && st.mode === 'game' && st.open.has('character') ? dollReq : null); },
    setAbilityContent,
    say,
    logText: () => log.map((l) => l.text),
    saveProgress,
    saveHero,
    backup: backupUi,   // saves lane (src/ui/backup_ui.js): drivers and main.js
    playtest,           // playtest lane (src/ui/playtest.js): drivers
    get playerId() { return playerId; },
    /** Dev start / drivers: play an already-added entity (no saved character). */
    riddles: riddleUI,   // wave 9 riddles: main.js passes links and the co-op hooks
    attach(id) { playerId = id; st.mode = 'game'; st.open.clear(); nameInput.blur(); if (tameUi) tameUi.reset(); },
    validateName: (n) => validateName(n, store.list()),
    talentInfo(cls = 'warden') { return talentTree(cls); },
    _talentState: talentState, _canUnlearn: canUnlearn, _xpToNext: xpToNext,
    isOpen: (id) => st.open.has(id),
    /** The data hook: real content over the design text (see gamedata.js). */
    setGameData(d) { return setGameData({ ...d, hasIcon: (n) => !!g.frame(n) }); },
    setItems,
    setSets,
    setQuests,
    rect: menuRect,
  };
  return ui;
}
