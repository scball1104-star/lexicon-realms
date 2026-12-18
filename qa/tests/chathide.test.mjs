// Hide chat (backlog 177, src/ui/chat_ui.js): one button and one key for the bottom left panel, solo log and co-op chat
// alike; the way back, the unread mark and the game's notices while it is hidden; the choice is kept with the options.
import { assert, eq } from './_helpers.mjs';
import { createChatUI, NOTICE_SECS, PEEK_SECS } from '../../src/ui/chat_ui.js';
import { ACTIONS, effectiveBinds, actionFor, routeKey } from '../../src/ui/keymap.js';
import { hudLayout, hitPx } from '../../src/ui/layout.js';
import { DEFAULT_OPTIONS, loadOptions, saveOptions } from '../../src/ui/save.js';
import { readFileSync } from 'node:fs';

function rig({ saved = {}, coop = true } = {}) {
  const st = { mode: 'game', now: 0 }, log = [], texts = [];
  let options = { ...DEFAULT_OPTIONS, ...saved };
  const g = { lh: 11, big: false, ls: (n) => n, mid: (n) => n, textW: (s) => String(s).length * 5, clip: (s) => s, wrap: (s) => [s], window() {}, text: (c, s) => { texts.push(String(s)); return String(s).length * 5; }, rect() {}, outline() {}, scrim() {}, textScope: (fn) => fn() };
  const C = createChatUI({ g, st, log, options: () => options, setShown: (v) => { options = { ...options, chat: v }; }, keyName: () => 'V' });
  let typing = false;
  C.setActions({ typing: () => typing, isMuted: (n) => n === 'Pest' });
  if (coop) C.setActive(true, { host: true });
  const frame = (L = hudLayout({ W: 640, H: 360 })) => { texts.length = 0; const R = []; C.drawToggle({}, L, R); C.draw({}, L, R, { party: [] }); return { R, texts: [...texts], btn: R.find((r) => r.label === 'chat_toggle') }; };
  return { st, log, C, frame, get options() { return options; }, type: (v) => { typing = v; },
    say: (ch, text) => log.push({ ch, text }), talk: (from, body, o = {}) => log.push({ ch: 'party', text: `${from}: ${body}`, talk: { kind: 'party', from, body, at: '4:10 PM', ...o } }) };
}

export const tests = [
  {
    name: 'chathide: shown by default; the button hides the panel, stays put as the way back, and the choice is saved',
    fn() {
      eq(DEFAULT_OPTIONS.chat, true, 'as today');
      const o = rig(); o.talk('Bee', 'hello');
      let f = o.frame(); assert(f.texts.some((t) => /hello/.test(t)) && f.texts.includes('Hide chat (V)'), 'shown');
      const r0 = f.btn.rect; f.btn.on();
      eq(o.options.chat, false); f = o.frame();
      assert(!f.texts.some((t) => /hello/.test(t)) && f.texts.includes('Show chat (V)'), 'hidden'); assert(!f.R.some((r) => r.kind === 'chat'), 'nothing left to block a click');
      eq(`${f.btn.rect.x},${f.btn.rect.y}`, `${r0.x},${r0.y}`, 'the same spot'); f.btn.on(); eq(o.options.chat, true);
      const mem = {}; const store = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = v; } };
      saveOptions(store, { ...DEFAULT_OPTIONS, chat: false }); eq(loadOptions(store).chat, false, 'next session');
      saveOptions(store, { v: 1, binds: {} }); eq(loadOptions(store).chat, true, 'options from before this: shown');
    },
  },
  {
    name: 'chathide: friends\' new lines are counted while hidden (not yours, not a muted one), and reading them clears it',
    fn() {
      const o = rig(); o.talk('Bee', 'old'); o.frame(); o.C.toggle(); o.frame();
      eq(o.C.unread, 0); o.talk('Bee', 'new'); o.talk('Bee', 'psst', { kind: 'whisper' }); o.talk('Ash', 'mine', { me: true }); o.talk('Pest', 'noise'); o.talk('Ash', 'to', { kind: 'whisper', out: true });
      const f = o.frame(); eq(o.C.unread, 2); assert(f.texts.includes('2'), 'the mark on the button');
      o.C.toggle(); assert(o.frame().texts.some((t) => /new/.test(t)), 'all there'); o.C.toggle(); o.frame(); eq(o.C.unread, 0);
    },
  },
  {
    name: 'chathide: typing brings the chat up for a moment and then it hides again; the key hides it at once',
    fn() {
      const o = rig({ saved: { chat: false } }); o.talk('Bee', 'hello'); o.frame(); eq(o.C.shown, false);
      o.type(true); o.frame(); assert(o.C.shown && o.frame().texts.some((t) => /hello/.test(t)), 'open for typing');
      o.type(false); o.st.now += PEEK_SECS - 1; assert(o.C.shown, 'time to read the answer'); o.st.now += 2; o.frame(); eq(o.C.shown, false); eq(o.options.chat, false, 'the choice itself never changed');
      o.type(true); o.frame(); o.type(false); o.C.toggle(); eq(o.C.shown, false, 'the key ends the peek');
    },
  },
  {
    name: 'chathide: game notices still show for a few seconds, loot and combat stay in the log, nothing is dropped (solo too)',
    fn() {
      for (const coop of [true, false]) {
        const o = rig({ coop, saved: { chat: false } }); o.frame();
        o.say('system', 'You learn Aimed Shot.'); o.say('loot', 'You receive a Hat.'); o.say('damage_out', 'You hit the Slime.'); o.say('party', 'Bee joined the party.');
        const f = o.frame(); assert(f.texts.includes('You learn Aimed Shot.') && f.texts.includes('Bee joined the party.'), 'notices');
        assert(!f.texts.some((t) => /Hat|Slime/.test(t)), 'loot and combat wait in the log'); eq(f.R.length, 1, 'only the button can be pressed');
        o.st.now += NOTICE_SECS + 1; eq(o.frame().texts.includes('You learn Aimed Shot.'), false, 'gone after a moment'); eq(o.log.length, 4, 'every line kept');
      }
    },
  },
  {
    name: 'chathide key: V, its own key, rebindable, handled by the UI; a player\'s own binding on V wins',
    fn() {
      const keys = ACTIONS.map((a) => a.key); eq(new Set(keys).size, keys.length, 'no two defaults alike');
      for (const f of ['prof_ui.js', 'glyph_ui.js', 'photo_ui.js', 'emote_ui.js', 'ui.js']) assert(!/'KeyV'/.test(readFileSync(new URL(`../../src/ui/${f}`, import.meta.url), 'utf8')), `${f} has no fixed V`);
      eq(routeKey('KeyV', true, {}).action, 'chat'); eq(routeKey('KeyO', true, { chat: 'KeyO' }).action, 'chat');
      eq(actionFor('KeyV', effectiveBinds({ map: 'KeyV' })), 'map', 'their map key still opens the map');
    },
  },
  {
    name: 'chathide button: on the screen at every size, 44 css px on a phone, clear of the skills, frames and the XP bar',
    fn() {
      const o = rig({ saved: { chat: false } }); for (let i = 0; i < 12; i++) o.talk('Bee', 'x');
      const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      const sizes = [[false, 640, 360], [false, 960, 540], [true, 234, 506], [true, 500, 234], [true, 445, 250]];
      for (const [touch, W, H] of sizes) {
        const L = hudLayout({ touch, W, H, minHit: touch ? hitPx(1.6) : 15 }), r = o.frame(L).btn.rect;
        assert(r.x >= 0 && r.y >= 0 && r.x + r.w <= L.W && r.y + r.h <= L.xp.y, `${W}x${H} on screen ${JSON.stringify(r)}`);
        if (touch) assert(r.w >= L.minHit && r.h >= L.minHit, 'a finger fits');
        for (const b of [...(L.bar || []), ...(L.cluster || []), L.player, L.target, L.minimap, L.mountBtn, L.party(0), L.party(2)].filter(Boolean)) assert(!hit(r, b), `${W}x${H} button over ${b.id || JSON.stringify(b)} ${JSON.stringify(r)}`);
      }
    },
  },
];
