// First hour clarity and text (lane rcfirst, 2026-12-01; Phase 5 step 4 polish punch list). What a new hero sees in
// the first ten minutes: the first hint is not covered by "Leave a note", a quest's every objective shows when it is
// offered, the level-up banner waits for the "Quest complete" card, the lava reads as the lava, a new hero is told the
// level 1 skill waits, the quest log's Riddles button is big enough to tap, and class text never picks the hero's gender.
// Pure: no browser.
import { assert, eq } from './_helpers.mjs';
import { createOnboard } from '../../src/ui/onboard.js';
import { createCharStore, DEFAULT_OPTIONS } from '../../src/ui/save.js';
import { hudLayout } from '../../src/ui/layout.js';
import { createNotesUI } from '../../src/ui/notes_ui.js';
import { createTalkUI, TURNIN_SECS } from '../../src/ui/talk_ui.js';
import { setQuests, setItems } from '../../src/ui/gamedata.js';
import { eventLines } from '../../src/ui/eventlog.js';
import { helpSections } from '../../src/ui/help.js';
import { buildContent } from '../../src/data/maps/index.js';
import { BUILDS2 } from '../../src/data/builds2.js';
import { START_REALMS } from '../../src/data/rootbound.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const content = buildContent();
const memStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
// a fake gfx: drawing is a no-op, text is 5 px a letter, the words drawn are kept
function fakeG() {
  const words = [];
  const o = { words, lh: 11, textW: (s) => String(s).length * 5, clip: (s) => s, ls: (n) => n, textScope: (fn) => fn(), portrait: () => false,
    text(ctx, s) { words.push(String(s)); return String(s).length * 5; },
    wrap: (s, w) => { const out = []; let ln = ''; for (const word of String(s).split(' ')) { const t = ln ? `${ln} ${word}` : word; if (t.length * 5 > w && ln) { out.push(ln); ln = word; } else ln = t; } if (ln) out.push(ln); return out; } };
  return new Proxy(o, { get: (x, k) => (k in x ? x[k] : () => 0) });
}
const ctx = new Proxy({}, { get: () => () => 0, set: () => true });
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const HERO_GENDER = /\b(he|she|him|her|his|hers|himself|herself)\b/i;

export const tests = [
  {
    name: 'rcfirst: at a lantern on a PC, "Leave a note" and its place line sit above the first hint, not on its words',
    fn() {
      const g = fakeG();
      const store = createCharStore(memStorage());
      const c = store.add({ name: 'Nova', cls: 'warden', look: 0 }).char;
      const ob = createOnboard({ g, store, options: () => ({ ...DEFAULT_OPTIONS }), hooks: { worldMarks: () => [] } });
      ob.start(store.get(c.id));
      const L = hudLayout({ touch: false });
      const st = { open: new Set(), goalArrow: null };
      const me = { id: 1, kind: 'player', zone: 'world', x: 1000, y: 1000, dead: false, target: null };
      const m = { player: { level: 1, hp: 100, hpMax: 100, inCombat: false }, bar: [], quests: [], target: null, targetCast: null, party: [], group: null };
      let t = 0;
      for (let k = 0; k < 40; k++) { t += 0.1; ob.frame(st, m, { entities: [me] }, 1, t, L, false); }
      eq(ob.state.show && ob.state.show.id, 'move', 'the walk hint is up');
      const regions = [];
      ob.draw(ctx, L, regions, t);
      const onb = regions.find((o) => o.id === 'onb');
      assert(onb, 'the hint drew its x');
      const N = createNotesUI({ g, st: { open: new Set(), dialog: null, chest: null, wdoor: null } });
      N.setModel({ posts: () => [], near: () => ({ key: 'ep_square', name: 'Bellows Square' }) });
      N.drawUnder(ctx, L, regions, t);
      N.draw(ctx, L, regions);
      const btn = regions.find((o) => o.label === 'notes:Leave a note');
      assert(btn, 'the note button drew');
      const under = { x: btn.rect.x, y: btn.rect.y, w: btn.rect.w, h: btn.rect.h + g.lh + 4 };   // the button and its "at Bellows Square" line
      assert(under.y + under.h <= onb.rect.y, `the button (${JSON.stringify(under)}) ends above the hint box top ${onb.rect.y}`);
      // no hint up: the button keeps its old spot
      const r2 = [];
      N.draw(ctx, L, r2);
      eq(r2.find((o) => o.label === 'notes:Leave a note').rect.y, L.H - 92, 'the old spot when no hint shows');
    },
  },
  {
    name: 'rcfirst: an offered quest shows every objective up to four (the Warden\'s and the Mender\'s first quests have four)',
    fn() {
      setQuests(content.quests, content.npcs);
      setItems(content.items);
      for (const qid of ['ep_bellows_square', 'vw_wet_feet']) {
        const q = content.quests[qid];
        eq(q.objectives.length, 4, `${qid} has four`);
        for (const touch of [false, true]) {
          const g = fakeG();
          const tk = createTalkUI({ g, zones: {}, zoneNames: {}, hooks: { scenes: () => true, talkVoice: () => {} }, options: () => ({ questScenes: true }) });
          const st = { mode: 'game', now: 99, metrics: { touch }, dialog: { ent: 5, npc: q.giver, page: 'quest', quest: qid, offers: [qid], turnins: [], progress: [], soon: [], choice: 0 } };
          const snap = { entities: [{ id: 1, kind: 'player', x: 100, y: 200, zone: 'z', hp: 50 }, { id: 5, kind: 'npc', template: q.giver, x: 100, y: 170, zone: 'z' }] };
          const act = { closeDialog() {}, send() {}, refreshDialog() {} };
          tk.frame(st, snap, 1, act);
          const L = touch ? hudLayout({ touch: true, minHit: 24 }) : { W: 640, H: 360, touch: false, minHit: 0, bar: [{ y: 318 }] };
          tk.drawPanel(ctx, { g, L }, { player: { level: 1 }, equip: {}, bag: { size: 12, items: [] } }, st, [], act);
          for (const o of q.objectives) assert(g.words.some((w) => w.includes(o.label)), `${qid} ${touch ? 'phone' : 'PC'}: "${o.label}" is on the panel`);
        }
      }
    },
  },
  {
    name: 'rcfirst: a level from a hand-in waits for the "Quest complete" card (turnInUp), then the banner shows',
    fn() {
      setQuests(content.quests, content.npcs);
      setItems(content.items);
      const tk = createTalkUI({ g: fakeG(), zones: {}, zoneNames: {}, hooks: { scenes: () => true, talkVoice: () => {} }, options: () => ({ questScenes: true }) });
      const st = { now: 50 };
      eq(tk.turnInUp(st), false, 'no card, no wait');
      assert(tk.onEvent({ type: 'quest', id: 1, kind: 'turnin', quest: 'ep_bellows_square', xp: 100, gold: 5, items: [] }, 1, st), 'the card took the hand-in');
      eq(tk.turnInUp(st), true, 'the card is up');
      st.now = 50 + TURNIN_SECS - 0.3;
      eq(tk.turnInUp(st), false, 'it lets the banner in as it fades');
      const src = fs.readFileSync(path.join(ROOT, 'src', 'ui', 'ui.js'), 'utf8');
      assert(/talkUi\.turnInUp\(st\)\) st\.levelUp\.t0 = t; else drawLevelUp/.test(src), 'ui.js holds the banner while the card is up');
    },
  },
  {
    name: 'rcfirst: Emberpeak\'s lava reads "The lava burns you", not "Your attack burns you"',
    fn() {
      const ev = { type: 'damage', src: 7, dst: 7, ability: 'realm_lava', school: 'fire', amount: 11, crit: false, result: 'hit', absorbed: 0, blocked: 0, overkill: 0, periodic: true };
      const lines = eventLines(ev, { me: 7, nameOf: () => 'Bran' });
      eq(lines.length, 1);
      eq(lines[0].text, 'The lava burns you for 11.');
      eq(lines[0].ch, 'damage_in', 'harm to you, in the harm colour');
      // the hero's own burn on a foe still reads as before
      const own = eventLines({ ...ev, dst: 9, ability: null }, { me: 7, nameOf: () => 'Cinderling' });
      assert(own[0].text.startsWith('Your attack burns Cinderling'), own[0].text);
    },
  },
  {
    name: 'rcfirst: a new hero is told once that a talent point or skill waits (PC has no badge); the words point at Talents',
    fn() {
      const src = fs.readFileSync(path.join(ROOT, 'src', 'ui', 'ui.js'), 'utf8');
      assert(src.includes("st.b2PickTold !== st.charId && !st.open.has('talents') ? talentsBadge(m) : null"), 'the once-a-session check');
      assert(src.includes('A new skill is waiting for you to choose it') && src.includes('to spend`;') && src.includes('Open Talents (${key}).'), 'the line');
      const i = src.indexOf('st.b2PickTold !== st.charId'), j = src.indexOf("if (!L.touch || !L.menuBar || st.open.has('talents')) return;");
      assert(i > 0 && j > i, 'it runs before the phone-only badge returns, so a PC gets it too');
    },
  },
  {
    name: 'rcfirst: the quest log\'s Riddles button is 20 tall on a phone (was 14), 14 on a PC; Help names the camera option and fits Emotes; the phone zone name is whole',
    fn() {
      const src = fs.readFileSync(path.join(ROOT, 'src', 'ui', 'riddle_ui.js'), 'utf8');
      assert(src.includes('bh = touch ? 20 : 14'), 'the phone height');
      const rows = helpSections({}).flatMap((s) => s.rows);
      const cam = rows.find((r) => r[0] === 'Camera');
      assert(cam && /Options: Camera/.test(cam[1]) && /Options: Camera/.test(cam[2]), 'a Camera row on PC and phone');
      for (const r of rows) for (const s of r) assert(!s || !/[‒-―]/.test(s), `no dash in Help: ${s}`);
      const emo = rows.find((r) => r[0] === 'Emotes');
      assert(emo && emo[1].length <= 40, `the Emotes row fits its column: ${emo && emo[1]}`);
      // the phone's zone name grows left past the minimap's width instead of "The Rootbou.."
      const hud = fs.readFileSync(path.join(ROOT, 'src', 'ui', 'hud.js'), 'utf8');
      assert(/if \(L\.touch && want > z\.w\)/.test(hud) && hud.includes('mb.x + mb.w + 4'), 'the phone zone label widens, never past the menu buttons');
    },
  },
  {
    name: 'rcfirst: class and build text never gives the hero a gender (the player picks it): builds, tracks, picks',
    fn() {
      const bad = [];
      for (const [cls, B] of Object.entries(BUILDS2.classes || BUILDS2)) {
        if (!B || typeof B !== 'object') continue;
        for (const b of B.builds || []) for (const k of ['line', 'name']) if (b[k] && HERO_GENDER.test(b[k])) bad.push(`${cls} build ${b.id}.${k}: ${b[k]}`);
        for (const t of B.tracks || []) for (const k of ['purpose', 'name', 'line']) if (t[k] && HERO_GENDER.test(t[k])) bad.push(`${cls} track ${t.id}.${k}: ${t[k]}`);
      }
      for (const [cls, c] of Object.entries(content.classes)) for (const k of ['role', 'line', 'desc', 'blurb']) if (typeof c[k] === 'string' && HERO_GENDER.test(c[k])) bad.push(`class ${cls}.${k}: ${c[k]}`);
      eq(bad.length, 0, bad.join(' | '));
    },
  },
  {
    name: 'rcfirst: the start realms\' first quests and their people: no raw ids, no dashes, every name in place',
    fn() {
      const idish = /\b[a-z]+_[a-z0-9_]+\b/;
      const bad = [];
      for (const [cls, R] of Object.entries(START_REALMS)) {
        for (const s of [R.name, R.line, R.welcome]) if (s && (idish.test(s) || /[‒-―]/.test(s))) bad.push(`${cls}: ${s}`);
        const qs = Object.values(content.quests).filter((q) => q.zone === R.zone);
        assert(qs.length >= 5, `${cls}: the realm has its quests`);
        for (const q of qs) {
          for (const s of [q.name, ...Object.values(q.text || {}), ...q.objectives.map((o) => o.label)]) if (typeof s === 'string' && (idish.test(s) || /[‒-―]/.test(s))) bad.push(`${q.id}: ${s}`);
          for (const k of ['giver', 'turnIn']) if (q[k] && !(content.npcs[q[k]] && content.npcs[q[k]].name)) bad.push(`${q.id} ${k} ${q[k]}`);
          // a "meet" objective names the person over whose head the name shows ("Meet the kitemaster" named no one)
          for (const o of q.objectives) if (o.kind === 'talk') { const nm = String((content.npcs[o.npc] || {}).name || '').replace(/^(Captain|Sister|Old|Mayor)\s+/, '').split(' ')[0]; if (!nm || !o.label.includes(nm)) bad.push(`${q.id} "${o.label}" names not ${nm}`); }
        }
      }
      eq(bad.length, 0, bad.join(' | '));
    },
  },
];
