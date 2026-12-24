// Playtest 12/22 (Peyton, co-op): professions set aside with their skill kept, and any class waking a fallen friend.
// Sim, HUD and input side, for the host and for a guest (whose view comes through src/net/frames.js), old saves, the
// backup code and the cloud blob. The two-browser run is qa/integrate/coop_profrez.py.
import { assert, eq } from './_helpers.mjs';
import { createWorld } from '../../src/sim/world.js';
import { buildContent } from '../../src/data/maps/index.js';
import { framesFor, createFrameState, applyFrame, createTickCache } from '../../src/net/frames.js';
import { encodeHero, decodeHero } from '../../src/ui/backup.js';
import { SAVE_VERSION } from '../../src/ui/save.js';
import { createProfUI } from '../../src/ui/prof_ui.js';
import { rezButton, fallenText, groupEvent } from '../../src/ui/group_ui.js';
import { createInput } from '../../src/input/input.js';

const C = buildContent();
const T = (s) => Math.round(s * 20);
const run = (w, n) => { const all = []; for (let i = 0; i < n; i++) all.push(...w.step()); return all; };
const J = (v) => JSON.stringify(v);
const MINE = { v: 87, rank: 3 };
const SMITH = ['smelt_tin', ...Object.values(C.professions.recipes).filter((r) => r.prof === 'smithing' && r.skill > 1 && r.skill < 40).slice(0, 4).map((r) => r.id)];
const PROF = () => ({ skills: { mining: { ...MINE }, smithing: { v: 41, rank: 2 }, cooking: { v: 12, rank: 1 } }, recipes: [...SMITH] });

function party(cls = ['warden', 'scribe'], spec = {}) {
  const w = createWorld({ seed: 12, content: C });
  const P = cls.map((c, i) => w.get(w.addPlayer({ name: `H${i}`, cls: c, party: 1, x: C.start.x + i, y: C.start.y, level: 10, gold: 50, ...spec })));
  w.step();
  return { w, P };
}
const send = (w, p, cmd) => { w.enqueue(p.id, cmd); return w.step(); };
const kill = (w, p) => { w.internals.combat.kill(p, null); return w.step(); };
/** What a guest sees: the host's snapshot and events through the wire. */
function guestOf(w, id) {
  const tx = framesFor(id), rx = createFrameState(id);
  return (evs = []) => { const m = JSON.parse(J(tx.frame(w.snapshot(), evs, createTickCache()))); return { snap: applyFrame(rx, m), ev: m.e || [] }; };
}
const nameOf = { unit: (id) => `U${id}`, item: (id) => id, quest: (id) => id };

/** The professions window drawn on a fake canvas: the labelled buttons, as the player has them. */
function bookFor(w, id, { touch = false, big = false } = {}) {
  const sent = [], texts = [];
  const st = { open: new Set(['prof']), mode: 'game', now: 0 };
  const lh = big ? 16 : 11;
  const g = { big, lh, ls: (n) => Math.round(n * (big ? 1.4 : 1)), mid: () => 5, window() {}, text(_c, t) { texts.push(String(t)); }, num() {}, iconIn() {}, icon() {}, gauge() {}, rect() {}, outline() {}, scrim() {}, frame: () => null,
    textW: (t, large) => String(t).length * (big ? 8 : 6) * (large ? 1.4 : 1), clip: (t) => String(t), wrap: (t) => [String(t)] };
  const ui = createProfUI({ st, act: { toggle() {}, close() {} }, send: (c) => sent.push(c), toast() {}, say() {}, hero: () => ({ snap: w.snapshot(), id }) });
  ui.open({ mode: 'book' });
  const draw = () => { const R = []; texts.length = 0; ui.drawWindow(new Proxy({}, { get: () => () => {}, set: () => true }), { g, L: { touch, minHit: touch ? 26 : 0, W: 640, H: 360 } }, {}, R); return R; };
  return { draw, sent, texts, st, press(label) { const r = draw().find((x) => x.label === label); assert(r, `no "${label}" button; have ${draw().map((x) => x.label).filter(Boolean)}`); r.on(); } };
}

export const tests = [
  {
    name: 'professions: setting one aside keeps skill, rank and recipes; it cannot be used; two at a time stays the rule; picking up is free and exact',
    fn() {
      const { w, P: [p] } = party(['warden', 'scribe'], { prof: PROF() });
      const gold = p.gold;
      let ev = send(w, p, { t: 'prof_unlearn', prof: 'smithing' });
      assert(ev.some((e) => e.type === 'prof' && e.kind === 'unlearn' && e.v === 41));
      assert(!p.prof.skills.smithing && !p.prof.recipes.length, 'not active');
      eq(J(p.prof.aside), J({ smithing: { v: 41, rank: 2, recipes: SMITH } }), 'kept whole');
      p.bag.push({ item: 'tin_ore', qty: 5, uid: 900 });
      ev = send(w, p, { t: 'prof_craft', recipe: 'smelt_tin', qty: 1 });
      assert(ev.some((e) => e.type === 'prof_fail') && !p.work, 'no crafting while set aside');
      // a new one takes the place; then the old one needs a swap
      p.prof.skills.alchemy = { v: 5, rank: 1 };
      ev = send(w, p, { t: 'prof_pickup', prof: 'smithing' });
      assert(ev.some((e) => e.type === 'prof_fail' && e.reason === 'two_primary') && !p.prof.skills.smithing, 'never three');
      send(w, p, { t: 'prof_pickup', prof: 'smithing', swap: 'cooking' });
      assert(!p.prof.skills.smithing && p.prof.skills.cooking, 'a swap for Cooking does not make room');
      send(w, p, { t: 'prof_pickup', prof: 'smithing', swap: 'alchemy' });
      eq(J(p.prof.skills.smithing), J({ v: 41, rank: 2 })); eq(J(p.prof.recipes), J(SMITH), 'the same recipes, once each');
      eq(Object.keys(p.prof.aside).join(), 'alchemy');
      eq(p.gold, gold, 'no gold either way');
    },
  },
  {
    name: 'professions: switching twenty times gains nothing; not in combat, not dead; a second pick-up or a made-up name does nothing',
    fn() {
      const { w, P: [p] } = party(['warden', 'scribe'], { prof: PROF() });
      const before = J([p.prof.skills.mining, p.prof.skills.smithing, [...p.prof.recipes].sort(), p.gold, p.xp]);
      for (let i = 0; i < 20; i++) for (const k of ['mining', 'smithing']) { send(w, p, { t: 'prof_unlearn', prof: k }); send(w, p, { t: 'prof_pickup', prof: k }); send(w, p, { t: 'prof_pickup', prof: k }); }
      eq(J([p.prof.skills.mining, p.prof.skills.smithing, [...p.prof.recipes].sort(), p.gold, p.xp]), before);
      eq(p.prof.aside, undefined);
      for (const prof of ['__proto__', 'constructor', 'nope', undefined]) send(w, p, { t: 'prof_pickup', prof });
      p.inCombat = true; p.lastCombat = w.tick;
      assert(w.internals.prof.command(p, { t: 'prof_unlearn', prof: 'mining' }) === false && p.prof.skills.mining, 'not in combat');
      p.inCombat = false; w.internals.prof.command(p, { t: 'prof_unlearn', prof: 'mining' });
      p.inCombat = true;
      assert(w.internals.prof.command(p, { t: 'prof_pickup', prof: 'mining' }) === false && !p.prof.skills.mining, 'nor picked up in combat');
      p.inCombat = false; p.dead = true;
      assert(w.internals.prof.command(p, { t: 'prof_pickup', prof: 'mining' }) === false, 'nor dead');
    },
  },
  {
    name: 'professions: the trainer hands a set-aside one back as it was, never as a new Novice and never for gold',
    fn() {
      const { w, P: [p] } = party(['warden', 'scribe'], { prof: PROF() });
      send(w, p, { t: 'prof_unlearn', prof: 'mining' });
      const n = w.state.ents.find((e) => e.kind === 'npc' && e.template === 'garrick');
      p.zone = n.zone; p.x = n.x - 160; p.y = n.y;
      const gold = p.gold;
      send(w, p, { t: 'prof_train', npc: n.id, prof: 'mining' });
      eq(J(p.prof.skills.mining), J(MINE)); eq(p.gold, gold);
    },
  },
  {
    name: 'professions: saves. An old save loads and saves back unchanged; a set-aside one goes through save, backup code and cloud blob; bad data is dropped',
    async fn() {
      const saved = (prof) => { const { w, P: [p] } = party(['warden', 'scribe'], { prof }); return w.saveFields(p.id).prof; };
      eq(J(saved(PROF())), J(PROF()), 'an old save: no new field appears');
      const now = { skills: { mining: MINE }, recipes: [], aside: { smithing: { v: 41, rank: 2, recipes: SMITH } } };
      eq(J(saved(now)), J(now));
      const only = { skills: {}, recipes: [], aside: { mining: { ...MINE, recipes: [] } } };
      eq(J(saved(only)), J(only), 'everything set aside is still saved');
      const char = { id: 'c1', name: 'Pey', cls: 'warden', look: 0, state: { v: 2, name: 'Pey', cls: 'warden', level: 10, xp: 0, gold: 1, bag: [], bags: [], equip: {}, prof: now } };
      const back = await decodeHero(await encodeHero(char));
      const got = back.char || (back.hero && back.hero.char) || back.hero;
      eq(J(got.state.prof), J(now), 'the backup code carries it');
      eq(J(JSON.parse(J({ k: 'lrcloud', f: 1, sv: SAVE_VERSION, char })).char.state.prof), J(now), 'the cloud blob is the whole hero as JSON');
      const bad = saved({ skills: { mining: MINE }, recipes: [], aside: { mining: { v: 9, rank: 1 }, nope: { v: 3, rank: 1 }, alchemy: { v: 9999, rank: 1, recipes: [SMITH[0], 'x'] }, tailoring: null } });
      eq(J(bad.aside), J({ alchemy: { v: C.professions.ranks[0].cap, rank: 1, recipes: [] } }), 'capped, checked');
      for (const junk of ['x', 5, [], null]) saved({ ...PROF(), aside: junk });
    },
  },
  {
    name: 'professions window: Set aside is on every profession page, with 1, 2 and 5 learned, PC, phone and Large text; every tab is reachable; host and guest',
    fn() {
      const list = Object.keys(C.professions.list);
      const sets = [...list.map((p) => [p]), ['mining', 'smithing'], ['leatherwork', 'inscription', 'cooking', 'first_aid', 'fishing'], ['herbalism', 'tailoring', 'cooking', 'first_aid', 'fishing']];
      for (const set of sets) {
        const skills = Object.fromEntries(set.map((p) => [p, { v: 20, rank: 1 }]));
        const { w, P: [, guest] } = party(['warden', 'scribe'], { prof: { skills, recipes: [] } });
        for (const o of [{}, { touch: true }, { big: true }]) {
          const b = bookFor(w, guest.id, o);
          for (const prof of set) {
            const nm = C.professions.list[prof].name;
            b.press(nm);
            const R = b.draw(), r = R.find((x) => x.label === `Set aside ${nm}`);
            assert(r, `${nm} in ${set} ${J(o)}`);
            assert(r.rect.x >= 0 && r.rect.x + r.rect.w <= 640 && r.rect.h >= (o.touch ? 16 : 11), 'on the window');
            assert(!R.slice(R.indexOf(r) + 1).some((q) => q.on && q.rect.x < r.rect.x + r.rect.w && r.rect.x < q.rect.x + q.rect.w && q.rect.y < r.rect.y + r.rect.h && r.rect.y < q.rect.y + q.rect.h), 'nothing over it');
          }
        }
      }
    },
  },
  {
    name: 'professions window: one press sets aside; the page then shows the kept skill and a free pick-up, or a swap when two are active',
    fn() {
      const { w, P: [p] } = party(['warden', 'scribe'], { prof: PROF() });
      const b = bookFor(w, p.id);
      const go = () => { for (const c of b.sent.splice(0)) w.enqueue(p.id, c); w.step(); };
      b.press('Mining'); b.press('Set aside Mining'); go();
      assert(p.prof.aside.mining, 'one press');
      b.draw();
      assert(b.texts.some((t) => t.includes('set aside') && t.includes('87')), 'the kept skill shows');
      b.press('Pick up Mining'); go();
      eq(p.prof.skills.mining.v, 87);
      b.press('Set aside Mining'); go();
      p.prof.skills.alchemy = { v: 3, rank: 1 };
      b.press('Set aside Smithing, pick up Mining'); go();
      eq(Object.keys(p.prof.skills).sort().join(), 'alchemy,cooking,mining');
      assert(!b.texts.some((t) => /loses|forget/.test(t)));
    },
  },
  {
    name: 'rez: every class wakes a friend with nothing (10 s, 35%); lantern-ash makes it 5 s and is used; the Mender takes 5 s for 60% and keeps the ash',
    fn() {
      for (const cls of Object.keys(C.classes)) for (const ash of [0, 2]) {
        const { w, P: [a, b] } = party([cls, 'warden']);
        if (ash) a.bag.push({ item: 'lantern_ash', qty: ash, uid: 901 });
        const men = cls === 'mender', sec = men || ash ? 5 : 10, pct = men ? 0.6 : 0.35;
        kill(w, b);
        send(w, a, { t: 'rez', id: b.id });
        assert(a.rezCast, `${cls} casts`);
        run(w, T(sec) - 2); assert(b.dead, `${cls} ash ${ash}: not before ${sec} s`);
        run(w, 3); assert(!b.dead, `${cls} ash ${ash}: awake at ${sec} s`);
        assert(Math.abs(b.hp / b.hpMax - pct) < 0.02, `${cls}: ${b.hp}/${b.hpMax}`);
        eq((a.bag.find((s) => s.item === 'lantern_ash') || { qty: 0 }).qty, ash && !men ? ash - 1 : ash);
        assert(b.wakeGrace > w.tick, 'foes leave them be a moment');
      }
    },
  },
  {
    name: 'rez: when it is not possible the button is grey with the reason, for host and guest, and the refusal reaches the guest',
    fn() {
      const { w, P: [host, guest, third] } = party(['warden', 'scribe', 'wayfinder']);
      const wire = guestOf(w, guest.id);
      const act = { send() {} };
      const btn = (evs) => { const v = wire(evs); const grp = v.snap.hud[guest.id].group; return { v, b: rezButton(grp, { id: host.id, name: 'H0', dead: host.dead }, act), row: grp.party.find((x) => x.id === host.id) }; };
      const refuse = (reason) => {
        const evs = send(w, guest, { t: 'rez', id: host.id });
        const got = wire(evs).ev.find((e) => e.type === 'group_fail');
        eq(got && got.reason, reason, 'the guest is told');
        const words = groupEvent(got, guest.id, nameOf); assert(words.toast && words.say, 'in words, toast and chat');
        assert(!guest.rezCast);
      };
      eq(btn().b, null, 'nobody is down');
      kill(w, host);
      let r = btn(); assert(r.b.ok && !r.b.why, 'a plain Scribe can wake the host');
      guest.inCombat = true; guest.lastCombat = w.tick; r = btn(); eq(r.b.why, 'in combat'); assert(!r.b.ok); eq(fallenText(r.row, r.b), 'Dead, in combat'); refuse('combat');
      guest.inCombat = false; guest.lastCombat = -99999;
      const x = guest.x; guest.x += 256 * 12; r = btn(); eq(r.b.why, 'too far'); refuse('range'); guest.x = x;
      const z = guest.zone; host.zone = 'elsewhere_test'; r = btn(); eq(r.b.why, 'elsewhere'); refuse('zone'); host.zone = z;
      send(w, third, { t: 'rez', id: host.id }); r = btn(); eq(r.b.why, 'being woken'); assert(/^Rez \d+s$/.test(fallenText(r.row, r.b))); refuse('taken');
      // they release under the cast: the caster is told, and a late press says they are up
      const evs = send(w, host, { t: 'release' }); evs.push(...run(w, 1));
      const stop = evs.find((e) => e.type === 'rez' && e.kind === 'stop'); eq(stop && stop.reason, 'released');
      assert(groupEvent(stop, third.id, nameOf).toast.includes('woke at the lantern'));
      assert(groupEvent(evs.find((e) => e.type === 'death_wait' && e.kind === 'release'), guest.id, nameOf).say[1].includes('woke at the lantern'));
      refuse('not_dead'); eq(btn().b, null);
      // the fallen hero gets no button for another fallen friend
      kill(w, guest); kill(w, host); eq(btn().b, null);
    },
  },
  {
    name: 'rez from the body: right-click, tap and the Interact key start it; a far tap walks there first; never on a stranger or a living friend',
    fn() {
      const tgt = () => ({ addEventListener() {}, removeEventListener() {} });
      const go = (it, { d = 20, dead = true, party: pt = 1, meDead = false } = {}) => {
        const input = createInput(tgt(), tgt(), {});
        const me = { id: 1, kind: 'player', x: 100, y: 100, zone: 'z', party: 1, target: null, dead: meDead, bar: [] };
        const fr = { id: 2, kind: 'player', x: 100 + d, y: 100, zone: 'z', party: pt, dead };
        const npc = { id: 3, kind: 'npc', x: 104, y: 100, zone: 'z' };
        input.inject(it);
        return input.poll({ snap: { tick: 1, entities: [me, fr, npc], hud: {} }, playerId: 1, pick: () => 2, toWorld: null });
      };
      const rez = (out) => out.some((c) => c.t === 'rez' && c.id === 2);
      assert(rez(go({ k: 'rclick', x: 1, y: 1 }))); assert(rez(go({ k: 'tap', x: 1, y: 1 }))); assert(rez(go({ k: 'interact' })));
      assert(!rez(go({ k: 'click', x: 1, y: 1 })), 'a left click only targets');
      const far = go({ k: 'tap', x: 1, y: 1 }, { d: 300 }); assert(!rez(far) && far.some((c) => c.t === 'move'), 'walks there first');
      for (const o of [{ dead: false }, { party: 2 }, { meDead: true }]) assert(!rez(go({ k: 'rclick', x: 1, y: 1 }, o)), J(o));
    },
  },
];
