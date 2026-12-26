// Summons that stay (2026-12-17, BACKLOG 169; `object.stays`, src/sim/combat.js keepPet): the Sand Kestrel has no end time. One bird
// at a time, a way to send it away, and every way a hero's world changes: zones, dungeons, death, riding, respec, saves, co-op.
import { createWorld, restoreWorld } from '../../src/sim/world.js';
import { buildContent } from '../../src/data/maps/index.js';
import { B2_ABILITIES } from '../../src/data/builds2.js';
import { MOUNTS } from '../../src/data/mounts.js';
import { SAVE_VERSION } from '../../src/ui/save.js';
import { abilityNumbers, setAbilityContent } from '../../src/ui/gamedata.js';
import { packWorld, unpackWorld } from '../../src/net/resilience.js';
import { assert, eq, duelWorld, addMob, stepN, castNow, ofType } from '../sim/_fixtures.mjs';

const C = buildContent();
const SK = 'wayfinder_sand_kestrel', BIRD = 'wayfinder_kestrel';
const birds = (w, pid) => w.state.ents.filter((o) => o.kind === 'object' && o.template === BIRD && o.owner === pid);
const px = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / 16;
const ROAD = { zone: 'world', x: 160, y: 120 };

/** An arena Wayfinder with her bird out. */
function arena(mobs = [], known = []) {
  const d = duelWorld({ cls: 'wayfinder', level: 15, learnAll: false, builds2: true });
  for (const k of [SK, ...known]) d.C.prog.learn(d.p, k);
  const foes = mobs.map(([t, x, y]) => addMob(d.world, t, x, y));
  stepN(d.world, 2);
  castNow(d.world, d.pid, SK);
  return { ...d, w: d.world, foes, bird: birds(d.world, d.pid)[0] };
}
const real = (extra = {}) => createWorld({ seed: 5, content: { ...C, spawns: [], nightSpawns: [], ...extra } });
const wayfinder = (w, spec = {}) => w.addPlayer({ name: 'Tess', cls: 'wayfinder', level: 20, gearMode: 'design', known: [SK], ...ROAD, ...spec });
function withBird(spec) {
  const w = real(), pid = wayfinder(w, spec);
  stepN(w, 25); castNow(w, pid, SK); stepN(w, 5);
  eq(birds(w, pid).length, 1, 'the bird is out');
  return { w, pid, p: w.get(pid), bird: birds(w, pid)[0] };
}
const saveOf = (w, pid) => { const e = w.get(pid); return JSON.parse(JSON.stringify({ ...w.saveFields(pid), known: e.known, bar: e.bar })); };

export const tests = [
  { name: 'staypets data: the Sand Kestrel, Kindred Light, Living Words (stayall) and the Warden Iron Muster (wardencall) stay; the bird has no duration, and its text says so', fn() {
    const stay = [];
    for (const [id, a] of Object.entries({ ...C.abilities, ...B2_ABILITIES })) for (const f of a.effects || []) if (f && f.type === 'summon' && f.object && f.object.stays) stay.push(id);
    eq([...new Set(stay)].sort().join(','), ['mender_kindred_light', 'scribe_living_words', SK, 'warden_iron_muster'].sort().join(','));
    const a = B2_ABILITIES[SK];
    eq(a.effects[0].object.duration, undefined, 'no duration'); eq(a.effects[0].object.max, 1);
    assert(/stays until you send it away/.test(a.text) && !/—/.test(a.text), a.text);
    setAbilityContent(C.abilities, C.mobAbilities);
    const lines = abilityNumbers(SK, { level: 20 });
    assert(lines.some((l) => /Stays until you send it away/.test(l)), lines.join(' | '));
    assert(!/undefined|NaN|null|Infinity/.test(lines.join(' ')), 'no nonsense numbers');
  } },

  { name: 'staypets: it outlives the old 600 s and a 12 hour session, and the snapshot carries no end time', fn() {
    const { w, pid, bird } = arena();
    for (const secs of [601, 12 * 3600]) { w.state.tick += secs * 20; stepN(w, 40); eq(birds(w, pid)[0], bird, `still the same bird after ${secs} s`); }
    const s = w.snapshot().entities.find((e) => e.id === bird.id);
    eq(s.until, null, 'until is null'); eq(s.owner, pid);
    const m = addMob(w, 'dummy_15', 14, 15);
    w.enqueue(pid, { t: 'target', id: m.id });
    assert(ofType(stepN(w, 100), 'damage', (e) => e.src === bird.id && e.dst === m.id).length >= 2, 'and it still hits');
  } },

  { name: 'staypets: calling it again never makes a second bird (Dive on a foe; nothing in a fight with no target)', fn() {
    const { w, pid, p, bird, foes: [m] } = arena([['dummy_15', 14, 15]]);
    w.enqueue(pid, { t: 'target', id: m.id }); stepN(w, 80);
    assert(ofType(castNow(w, pid, SK), 'aura_add', (e) => e.aura === 'wayfinder_kestrel_dive').length, 'Dive');
    stepN(w, 40); castNow(w, pid, SK);
    eq(birds(w, pid).length, 1, 'Dive not ready: one bird, and it did not leave');
    stepN(w, 40);
    p.target = null; p.inCombat = true; p.lastCombat = w.tick;
    castNow(w, pid, SK);
    eq(birds(w, pid)[0], bird, 'in a fight with no target it stays');
  } },

  { name: 'staypets: out of combat with no foe targeted, calling it again sends it away (not in its first 3 s); the next call brings a new one', fn() {
    const { w, pid, bird } = arena();
    stepN(w, 35);
    castNow(w, pid, SK);
    eq(birds(w, pid)[0], bird, 'a double press does not undo the call');
    stepN(w, 60);
    const ev = castNow(w, pid, SK);
    eq(ofType(ev, 'despawn', (e) => e.id === bird.id && e.reason === 'dismissed').length, 1, 'sent away');
    eq(birds(w, pid).length, 0);
    stepN(w, 200); eq(birds(w, pid).length, 0, 'it stays away');
    castNow(w, pid, SK); eq(birds(w, pid).length, 1, 'called again');
  } },

  { name: 'staypets: the general option: a pet with health that stays is gone when killed; one with a duration still ends', fn() {
    const { w, pid, p, C: I } = arena();
    const def = { id: 't_pet', at: 'self', armTime: 0, duration: 5, stays: true, max: 1, hpPct: 0.3, pet: { period: 2, range: 24, effects: [] } };
    const o = I.combat.summon(p, def, {});
    const t = I.combat.summon(p, { ...def, id: 't_timed', stays: undefined }, {});
    const m = addMob(w, 'brute_15', 13, 15);
    stepN(w, 140);
    assert(w.get(o.id), 'stays past its duration'); assert(!w.get(t.id), 'the timed one ended at 5 s');
    I.combat.dealDamage(m, o, 1e6, { ability: 'auto', school: 'physical', canCrit: false });
    assert(!w.get(o.id), 'killed'); stepN(w, 20); assert(!w.get(o.id), 'and it does not come back');
    eq(birds(w, pid).length, 1, 'the bird is not touched');
  } },

  { name: 'staypets: it follows through a dungeon door, out again, and over a long jump in one zone', fn() {
    const { w, pid, p, bird } = withBird({ level: 12 });
    const d = C.zones.world.doors.find((x) => x.id === 'barrow');
    p.x = d.out[0] * 256 + 128; p.y = (d.out[1] + 2) * 256 - 16;
    w.step();
    assert(px(p, bird) < 40, 'a long jump: at her side on the next tick');
    w.enqueue(pid, { t: 'delve_enter', door: 'barrow' }); w.step();
    const zid = p.zone;
    assert(/^barrow#/.test(zid), `inside (${zid})`);
    eq(birds(w, pid)[0], bird, 'the same bird'); eq(bird.zone, zid, 'inside with her, on the same tick'); assert(px(p, bird) < 40, 'beside her');
    stepN(w, 40);
    const j = w.content.zones[zid].joins[0];
    const [jx, jy, jw = 1, jh = 1] = j.rect || [j.x, j.y, j.w, j.h]; void jw; void jh;
    p.x = jx * 256 + 128; p.y = jy * 256 - 16;   // peydoor2 (BACKLOG 238): beside the way out (it is solid now), and Go out
    w.enqueue(pid, { t: 'leave_zone' });
    for (let i = 0; i < 40 && p.zone === zid; i++) w.step();
    eq(p.zone, 'world', 'back outside');
    eq(birds(w, pid).length, 1); eq(bird.zone, 'world', 'and the bird with her');
  } },

  { name: 'staypets: when she falls it waits by her without fighting, and wakes with her at the lantern', fn() {
    const { w, pid, p, bird, foes: [m] } = arena([['dummy_15', 14, 15]]);
    w.enqueue(pid, { t: 'target', id: m.id }); stepN(w, 60);
    w.internals.combat.kill(p, m);
    assert(p.dead, 'she fell');
    eq(ofType(stepN(w, 40), 'damage', (e) => e.src === bird.id).length, 0, 'no blows while she is down');
    for (let i = 0; i < 4000 && p.dead; i++) { if (i === 5) w.enqueue(pid, { t: 'release' }); w.step(); }
    assert(!p.dead, 'awake'); w.step();
    eq(birds(w, pid)[0], bird, 'the same bird'); assert(px(p, bird) < 330, `near her (${px(p, bird)})`);
  } },

  { name: 'staypets: riding keeps it, and it keeps up', fn() {
    const { w, pid, p, bird } = withBird({ known: [SK, MOUNTS.bay_horse.ability] });
    stepN(w, 25); w.enqueue(pid, { t: 'mount' }); const ev = stepN(w, 45);
    assert(p.mount || p.auras.some((a) => /mount/.test(a.id)), `riding ${JSON.stringify(ev.filter((e) => /fail|reject|aura|cast/.test(e.type)))}`);
    w.enqueue(pid, { t: 'move', dx: 1, dy: 0 }); stepN(w, 100);
    eq(birds(w, pid)[0], bird); assert(px(p, bird) <= 330, 'with her');
  } },

  { name: 'staypets: a respec keeps the skill, so the bird stays; a hero who no longer knows the skill loses the bird', fn() {
    const { w, pid, p, C: I } = arena();
    p.build.ranks = { b2_wayfinder_running_loose: 1 }; p.build.freeRespec = true; I.data.forget(p.id);
    assert(ofType((w.enqueue(pid, { t: 'b2_respec' }), w.step()), 'b2_respec').length, 'respec');
    eq(birds(w, pid).length, 1, 'kept');
    p.known = p.known.filter((x) => x !== SK);
    eq(ofType(w.step(), 'despawn', (e) => e.template === BIRD && e.reason === 'unlearned').length, 1);
    eq(birds(w, pid).length, 0);
  } },

  { name: 'staypets: the bird fights with the gear and level she has now, not those of the call', fn() {
    const { w, p, bird, C: I } = arena();
    const real0 = I.data.ability;
    const every = () => bird.obj.def.pet.interrupt.every;
    eq(every(), 10);
    I.data.ability = (e, id) => { const a = real0(e, id); if (id !== SK) return a; const c = JSON.parse(JSON.stringify(a)); c.effects[0].object.pet.interrupt.every = 5; return c; };
    w.step(); eq(every(), 5, 'the set put on after the call counts');
    I.data.ability = real0;
    w.step(); eq(every(), 10, 'and taken off it does not');
    p.level = 16; w.step(); eq(bird.level, 16);
  } },

  { name: 'staypets: save and load: out at the save, out after it; sent away stays away; old saves and bad data load', fn() {
    const { w, pid, bird } = withBird();
    const save = saveOf(w, pid);
    eq(SAVE_VERSION, 2, 'the save version did not move');
    eq(JSON.stringify(save.build.pets), JSON.stringify([SK]));
    eq(w.get(pid).build.pets, undefined, 'only in the save');
    const load = (s) => { const v = real(); const id = wayfinder(v, s); v.step(); return { v, id }; };
    const a = load(save);
    eq(birds(a.v, a.id).length, 1, 'back with her');
    stepN(a.v, 80); castNow(a.v, a.id, SK);
    eq(birds(a.v, a.id).length, 0, 'sent away');
    const gone = saveOf(a.v, a.id); eq(gone.build.pets, undefined, 'no mark in the save');
    eq(birds(...Object.values(load(gone))).length, 0);
    const old = JSON.parse(JSON.stringify(save)); delete old.build.pets;
    const o = load(old); eq(birds(o.v, o.id).length, 0, 'an old save: no bird, no error');
    for (const pets of [[SK, SK], 'x', [null, 'nope', 'wayfinder_briar_trap', SK]]) {
      const b = load({ ...save, build: { ...save.build, pets } });
      eq(birds(b.v, b.id).length, pets === 'x' ? 0 : 1, JSON.stringify(pets));
      eq(b.v.state.ents.filter((e) => e.kind === 'object' && e.owner === b.id).length, pets === 'x' ? 0 : 1, 'nothing else summoned');
    }
    w.removePlayer(pid); w.step();
    assert(!w.get(bird.id), 'it leaves the world with her');
  } },

  { name: 'staypets co-op: each hero has their own bird, a friend leaving takes only theirs, and the world handed to the next host steps the same', async fn() {
    const w = real();
    const h = wayfinder(w, { party: 1 }), g = wayfinder(w, { party: 1, name: 'Bea', x: 162 });
    stepN(w, 25); w.enqueue(h, { t: 'cast', ability: SK }); w.enqueue(g, { t: 'cast', ability: SK }); stepN(w, 30);
    eq(birds(w, h).length, 1); eq(birds(w, g).length, 1);
    const b = restoreWorld(await unpackWorld(await packWorld(w.serialize())), { ...C, spawns: [], nightSpawns: [] });
    eq(b.hash(), w.hash(), 'the same state');
    for (const x of [w, b]) { x.removePlayer(h); x.enqueue(g, { t: 'move', dx: 1, dy: 0 }); stepN(x, 60); }
    eq(b.hash(), w.hash(), 'the same after 60 ticks on the next host');
    eq(birds(b, h).length, 0, "the old host's bird went home"); eq(birds(b, g).length, 1, "the friend's bird is still out");
    stepN(b, 40); castNow(b, g, SK); eq(birds(b, g).length, 0, 'and can be sent away there');
  } },

  { name: 'staypets: deterministic: the same seed and commands give the same hash every time', fn() {
    const go = () => { const { w, pid, foes: [m] } = arena([['brute_15', 14, 15]]); w.enqueue(pid, { t: 'target', id: m.id }); const out = []; for (let i = 0; i < 10; i++) { stepN(w, 40); out.push(w.hash()); } return out.join(); };
    eq(go(), go());
  } },
];
