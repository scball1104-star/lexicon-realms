// The Warden's Iron Muster (wardencall, BACKLOG 170, 2026-12-17): the fourth Warden signature calls two Ashsworn that stay
// (src/sim/combat.js `object.stays`) until they fall or are sent away. No Resolve or mana is held back while they are out; a
// press calls back only the fallen (cooldown 20 s). The Iron Marshal is the named build that takes it first.
import { createWorld } from '../../src/sim/world.js';
import { buildContent } from '../../src/data/maps/index.js';
import { B2_ABILITIES, BUILDS2 } from '../../src/data/builds2.js';
import { abilityNumbers, liveAbilityText, setAbilityContent } from '../../src/ui/gamedata.js';
import { pickSlots, talents2Rect, talents2Layout } from '../../src/ui/talents2.js';
import { hitPx } from '../../src/ui/layout.js';
import { assert, eq, duelWorld, addMob, stepN, castNow, ofType } from '../sim/_fixtures.mjs';
import { runBuild, NAMED_ALL, targetOk } from '../sim/builds2.mjs';

const C = buildContent();
const SK = 'warden_iron_muster', ASH = 'warden_ashsworn';
const ash = (w, pid) => w.state.ents.filter((o) => o.kind === 'object' && o.template === ASH && o.owner === pid);
const ROAD = { zone: 'world', x: 160, y: 120 };

/** An arena Warden (level 15) with the skill known; `call` presses it once. */
function arena(mobs = [], { call = true } = {}) {
  const d = duelWorld({ cls: 'warden', level: 15, learnAll: false, builds2: true });
  d.C.prog.learn(d.p, SK);
  const tx = Math.round(d.p.x / 256), ty = Math.round(d.p.y / 256);
  const foes = mobs.map(([t, dx, dy]) => addMob(d.world, t, tx + dx, ty + dy));
  stepN(d.world, 2);
  if (call) castNow(d.world, d.pid, SK);
  return { ...d, w: d.world, foes };
}
const real = () => createWorld({ seed: 5, content: { ...C, spawns: [], nightSpawns: [] } });
const warden = (w, spec = {}) => w.addPlayer({ name: 'Bram', cls: 'warden', level: 20, gearMode: 'design', known: [SK], ...ROAD, ...spec });
const saveOf = (w, pid) => { const e = w.get(pid); return JSON.parse(JSON.stringify({ ...w.saveFields(pid), known: e.known, bar: e.bar })); };

export const tests = [
  { name: 'wardencall data: Iron Muster is the Warden\'s fourth signature; it costs nothing, has no end time, two at most, a health share, and its text says so', fn() {
    const a = B2_ABILITIES[SK];
    assert(a, 'built'); eq(a.cls, 'warden'); eq(a.learnLevel, 10); eq(a.cost, null, 'no Resolve or mana'); eq(a.cooldown, 20);
    const calls = a.effects.filter((f) => f.type === 'summon');
    eq(calls.length, 2, 'two calls'); eq(calls[0], calls[1], 'one fighter, called twice');
    const o = calls[0].object;
    eq(o.id, ASH); eq(o.stays, true); eq(o.duration, undefined, 'no duration'); eq(o.max, 2); eq(o.hpPct, 0.2); eq(o.holdThreat, true);
    eq(BUILDS2.warden.signatures.map((s) => s.id).join(), 'warden_gatewheel,warden_ember_leap,warden_furnace_form,warden_iron_muster');
    assert(BUILDS2.warden.signatures.every((s) => s.ready), 'all ready');
    for (const t of [a.text, a.name, BUILDS2.warden.signatures[3].text]) assert(!/—/.test(t), `no em dash: ${t}`);
    assert(/20% of your health/.test(a.text) && /stay until they fall/.test(a.text) && /they leave/.test(a.text), a.text);
    // the other classes keep three signatures
    for (const cls of ['mender', 'scribe', 'wayfinder', 'inkblade']) eq(BUILDS2[cls].signatures.length, 3, cls);
  } },

  { name: 'wardencall tooltip: the fighter\'s lines show once (called twice), with its health share, its cut and that they stay; {dmg} is filled', fn() {
    setAbilityContent(C.abilities, C.mobAbilities);
    const lines = abilityNumbers(SK, { level: 20, weapon: { min: 30, max: 46, speed: 3.4 }, ap: 40 });
    const j = lines.join(' | ');
    eq(lines.filter((l) => /a sword cut/.test(l)).length, 1, j);
    assert(lines.some((l) => l === 'Calls 2, each with 20% of your health'), j);
    assert(lines.some((l) => l === 'They stay until they fall or you send them away'), j);
    assert(!lines.some((l) => /Stays until you send it away/.test(l)), j);
    assert(!/undefined|NaN|null|Infinity/.test(j), j);
    const txt = liveAbilityText(SK, { level: 20, weapon: { min: 30, max: 46, speed: 3.4 }, ap: 40 });
    assert(txt && !/\{dmg\}|some/.test(txt) && /for \d+ to \d+ every 2 s/.test(txt), txt);
    // the Sand Kestrel's tooltip is unchanged
    const k = abilityNumbers('wayfinder_sand_kestrel', { level: 20 });
    assert(k.some((l) => /\(its bite\)/.test(l)) && k.includes('Stays until you send it away') && !k.some((l) => /^Calls/.test(l)), k.join(' | '));
  } },

  { name: 'wardencall: one press calls two, each with 20% of the hero\'s health; nothing is spent or held back; they outlive a 12 hour session', fn() {
    const { w, pid, p } = arena();
    p.res.cur = 37;
    const out = ash(w, pid);
    eq(out.length, 2);
    for (const o of out) { eq(o.hpMax, Math.round(p.hpMax * 0.2)); eq(o.hp, o.hpMax); eq(o.obj.until, null); }
    eq(p.res.cur, 37, 'Resolve untouched'); eq(p.res.max, 100, 'no Resolve held back');
    assert(p.cd[SK] > w.tick + 19 * 20, 'the 20 s cooldown');
    for (const secs of [601, 12 * 3600]) { w.state.tick += secs * 20; stepN(w, 40); eq(ash(w, pid).map((o) => o.id).join(), out.map((o) => o.id).join(), `the same two after ${secs} s`); }
    const s = w.snapshot().entities.filter((e) => e.template === ASH);
    eq(s.length, 2); for (const e of s) { eq(e.until, null); eq(e.owner, pid); }
  } },

  { name: 'wardencall: they fight the foe and draw its eye; a fallen one stays down until the press calls it back (only it; the other keeps its wounds)', fn() {
    const { w, pid, p, foes: [m] } = arena([['brute_15', 2, 0]]);
    const ids = new Set(ash(w, pid).map((o) => o.id));
    w.enqueue(pid, { t: 'target', id: m.id }); w.enqueue(pid, { t: 'attack', id: m.id });
    const ev = stepN(w, 120);
    assert(ofType(ev, 'damage', (e) => ids.has(e.src) && e.dst === m.id).length >= 3, 'they hit the foe');
    assert(ofType(ev, 'damage', (e) => e.src === m.id && ids.has(e.dst)).length >= 1, 'the foe turns on them');
    if (ash(w, pid).length < 2) { p.cd[SK] = 0; stepN(w, 30); castNow(w, pid, SK); }   // a 20% fighter can fall to a brute in 6 s
    eq(ash(w, pid).length, 2, 'two before the blow');
    const [a, b] = ash(w, pid);
    w.internals.combat.dealDamage(m, a, 1e6, { ability: 'auto', school: 'physical', canCrit: false });
    eq(ash(w, pid).length, 1, 'one fell'); stepN(w, 60); eq(ash(w, pid).length, 1, 'it does not come back by itself');
    b.hp = Math.max(1, b.hp - 10); const hb = b.hp;
    p.cd[SK] = 0; stepN(w, 30);
    const ev2 = castNow(w, pid, SK);
    eq(ash(w, pid).length, 2, 'two again'); assert(ash(w, pid).includes(b), 'the survivor stays'); eq(b.hp, hb, 'with its wounds');
    eq(ofType(ev2, 'b2_proc', (e) => e.what === 'muster_recall' && e.count === 1).length, 1);
    assert(p.cd[SK] > w.tick + 19 * 20, 'the recall starts the cooldown');
  } },

  { name: 'wardencall: with both out a press does nothing and costs no cooldown; out of combat with no foe it sends them away (not in the first 3 s)', fn() {
    const { w, pid, p, foes: [m] } = arena([['dummy_15', 3, 0]]);
    w.enqueue(pid, { t: 'target', id: m.id }); w.enqueue(pid, { t: 'attack', id: m.id }); stepN(w, 30);
    assert(p.inCombat, 'in a fight');
    const two = ash(w, pid).map((o) => o.id).join();
    p.cd[SK] = 0; castNow(w, pid, SK);
    eq(ash(w, pid).map((o) => o.id).join(), two, 'the same two, no third'); assert((p.cd[SK] || 0) <= w.tick, 'no cooldown spent');
    // out of combat, no target, early: kept
    const q = arena(); q.p.cd[SK] = 0; castNow(q.w, q.pid, SK); eq(ash(q.w, q.pid).length, 2, 'a double press keeps them');
    stepN(q.w, 70); q.p.cd[SK] = 0;
    const ev = castNow(q.w, q.pid, SK);
    eq(ash(q.w, q.pid).length, 0, 'sent away'); eq(ofType(ev, 'despawn', (e) => e.reason === 'dismissed' && e.template === ASH).length, 2);
    assert((q.p.cd[SK] || 0) <= q.w.tick, 'sending away costs no cooldown');
    stepN(q.w, 30); castNow(q.w, q.pid, SK); eq(ash(q.w, q.pid).length, 2, 'and the next press calls two new ones');
  } },

  { name: 'wardencall: when the Warden falls they wait without fighting and wake with him; a hero who forgets the skill loses them', fn() {
    const { w, pid, p, foes: [m] } = arena([['dummy_15', 3, 0]]);
    const ids = new Set(ash(w, pid).map((o) => o.id));
    w.enqueue(pid, { t: 'target', id: m.id }); stepN(w, 40);
    w.internals.combat.kill(p, m);
    assert(p.dead, 'he fell');
    eq(ofType(stepN(w, 40), 'damage', (e) => ids.has(e.src)).length, 0, 'no blows while he is down');
    for (let i = 0; i < 4000 && p.dead; i++) { if (i === 5) w.enqueue(pid, { t: 'release' }); w.step(); }
    assert(!p.dead, 'awake'); w.step();
    eq(ash(w, pid).length, 2, 'both still with him');
    p.known = p.known.filter((k) => k !== SK); stepN(w, 2);
    eq(ash(w, pid).length, 0, 'gone with the skill');
  } },

  { name: 'wardencall: save and load: out at the save means two out after it; sent away stays away', fn() {
    const w = real(), pid = warden(w);
    stepN(w, 25); castNow(w, pid, SK); stepN(w, 5);
    eq(ash(w, pid).length, 2);
    const save = saveOf(w, pid);
    assert(Array.isArray(save.build.pets) && save.build.pets.every((x) => x === SK), JSON.stringify(save.build.pets));
    const v = real(), id = warden(v, save); v.step();
    eq(ash(v, id).length, 2, 'both back');
    const u = real(), id2 = warden(u); u.step(); eq(ash(u, id2).length, 0, 'no save mark, none out');
  } },

  { name: 'wardencall picks: the Warden\'s signature pick offers four at 10; a hero takes three by 35 and one is left out; the window lays the four out', fn() {
    const { p, C: I } = duelWorld({ cls: 'warden', level: 35, learnAll: false, builds2: true });
    const sg = I.b2.picksOpen(p).find((x) => x.signature);
    eq(sg.options.length, 4, 'four at 10');
    for (const [lv, id] of [[10, SK], [20, 'warden_furnace_form'], [35, 'warden_ember_leap']]) assert(I.b2.pick(p, { level: lv, ability: id }), `${id} at ${lv}`);
    eq(p.build.sigs.join(), `${SK},warden_furnace_form,warden_ember_leap`);
    assert(!I.b2.picksOpen(p).some((x) => x.signature), 'no fourth pick');
    const slot = pickSlots('warden', 35).find((x) => x.signature);
    eq(slot.options.length, 4); eq(slot.axis, 'Wall vs Leap vs Giant vs Muster');
  } },

  { name: 'wardencall talents window: the four signature icons stay inside their slot (desktop and phones), clear of the next slot, at every level', fn() {
    for (const ly of [{ touch: false, W: 640, H: 360, css: 1 }, { touch: true, W: 844, H: 390, css: 1 }, { touch: true, W: 932, H: 430, css: 1 }, { touch: true, W: 780, H: 360, css: 1 }, { touch: true, W: 844, H: 390, css: 1.5 }]) {
      const L = { touch: ly.touch, W: ly.W, H: ly.H, minHit: ly.touch ? hitPx(ly.css) : 15 };
      for (const level of [10, 20, 35, 50]) {
        const lay = talents2Layout(talents2Rect(L), 'warden', { touch: L.touch, hit: L.minHit, level });
        if (!lay.picks || !lay.picks.slots) continue;                  // narrow phones: the picks are a tab
        const sl = lay.picks.slots, i = sl.findIndex((x) => x.signature);
        eq(sl[i].opts.length, 4, `${ly.W} L${level}: four icons`);
        const right = Math.max(...sl[i].opts.map((o) => o.hit.x + o.hit.w));
        if (!lay.picks.vertical && sl[i + 1]) assert(right <= sl[i + 1].sx - 2, `${ly.W} L${level}: the fourth icon (to ${right}) clear of the next slot at ${sl[i + 1].sx}`);
        assert(right <= lay.picks.x + lay.picks.w, `${ly.W} L${level}: inside the strip (${right} <= ${lay.picks.x + lay.picks.w})`);
        const hits = sl[i].opts.map((o) => o.hit);
        for (let k = 1; k < hits.length; k++) assert(hits[k].x >= hits[k - 1].x + hits[k - 1].w - 4, `${ly.W} L${level}: icons ${k - 1} and ${k} apart`);
      }
    }
  } },

  { name: 'wardencall build: the Iron Marshal is the fourth Warden build, legal level by level to 50, and inside the target band at 10, 20, 35 and 50', fn() {
    const b = BUILDS2.warden.builds.find((x) => x.id === 'iron_marshal');
    assert(b, 'listed'); eq(BUILDS2.warden.builds.map((x) => x.id).join(), 'shieldwheel,forge_reaver,spellbreaker,iron_marshal', 'the other three come first, unchanged');
    eq(b.signature, SK); eq(b.path.length, 50);
    for (const L of [1, 10, 15, 25, 40, 50]) {
      const { p, C: I } = duelWorld({ cls: 'warden', level: L, learnAll: false, builds2: true });
      p.build.firstKill = true;
      for (const id of b.path.slice(0, L)) assert(I.b2.learn(p, { node: id }), `L${L}: ${id} (${I.b2.whyNot(p, id)})`);
    }
    const nb = NAMED_ALL.warden.find((x) => x.id === 'iron_marshal');
    for (const L of [10, 20, 35, 50]) { const r = runBuild(nb, L, 4); assert(targetOk(r) && r.deaths === 0, `L${L}: ${r.ttk.toFixed(1)} s, ${r.deaths} deaths`); }
  } },

  { name: 'wardencall: deterministic: the same seed and commands give the same hash every time', fn() {
    const go = () => { const { w, pid, foes: [m] } = arena([['brute_15', 2, 0]]); w.enqueue(pid, { t: 'target', id: m.id }); w.enqueue(pid, { t: 'attack', id: m.id }); const out = []; for (let i = 0; i < 10; i++) { stepN(w, 40); out.push(w.hash()); } return out.join(); };
    eq(go(), go());
  } },
];
