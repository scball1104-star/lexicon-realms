// The List-Writer's Scriptorium legendaries (stage 4 brief section 5, lane s4legend 2026-12-01): five class-only skill
// legendaries at ilvl 50 (src/data/legendary_powers.js SKILL_POWERS and SKILL_LEGENDARIES), each a real `modAbility` on
// a signature the first five do not touch: the Margin Door (Gatewheel), the Last Desk Lamp (Kindred Light), the Fair
// Copy (Living Words), the Surveyor's Brim (Storm Quiver), the Penknife (Mirrorshade). Each power is proved in play here,
// and the builds2 band holds with each worn (design gear plus the power, every named build of its class at the cap).
// The looks (src/render3d/margin_legends.js) are tested in the second half: one idle tell each, a flat tint on Low.
import * as THREE from '../../src/vendor/three/three.module.min.js';
import { assert, eq } from './_helpers.mjs';
import { fixtureContent, castNow, stepN, ofType } from '../sim/_fixtures.mjs';
import { createWorld } from '../../src/sim/index.js';
import { buildContent } from '../../src/data/maps/index.js';
import { applyPatch, clone } from '../../src/sim/data.js';
import { SKILL_POWERS, SKILL_LEGENDARIES } from '../../src/data/legendary_powers.js';
import { B2_ABILITIES, BUILDS2 } from '../../src/data/builds2.js';
import { runBuild, NAMED_ALL, setHeroHook, bandOk, targetOk } from '../sim/builds2.mjs';

const CONTENT = buildContent();
const ITEMS = CONTENT.items;
const SUB = 16, TILE = 256;
const MARGIN = { warden: 'margin_door', mender: 'last_desk_lamp', scribe: 'the_fair_copy', wayfinder: 'surveyors_brim', inkblade: 'penknife' };
const SIG = { warden: 'warden_gatewheel', mender: 'mender_kindred_light', scribe: 'scribe_living_words', wayfinder: 'wayfinder_storm_quiver', inkblade: 'inkblade_mirrorshade' };
const FIRST = ['the_tolling_rod', 'errata_quill', 'unwritten_cowl', 'second_fall_sabatons', 'far_tether_bow'];
const rowOf = (id) => SKILL_LEGENDARIES.find((r) => r[0] === id);
const aura = (e, id) => e.auras.find((a) => a.id === id);
const dash = (s) => /[\u2014\u2013]/.test(s || '');

/** A Builds 2 hero of `cls` at `level` (real gear mode when it wears something: design gear never applies a power). */
function H(cls, { wear = [], known = [], mobs = [], x = 10, y = 15, level = 45, friends = [] } = {}) {
  const content = { ...fixtureContent({ builds2: true, items: ITEMS }), classGear: CONTENT.classGear, armorTypes: CONTENT.armorTypes };
  const world = createWorld({ seed: 5, content });
  const pid = world.addPlayer({ name: 'Tester', cls, zone: 'arena', x, y, level, gearMode: 'design' });
  const p = world.get(pid), C = world.internals;
  for (const k of known) C.prog.learn(p, k);
  p.build.firstKill = true;
  if (wear.length) {
    p.gearMode = null; p.equip = {};
    for (const id of wear) { const d = ITEMS[id]; p.equip[d.slot] = { item: id, inst: { ilvl: d.level, rarity: d.rarity, affixes: [] } }; }
  }
  C.data.forget(p.id); C.stats.recalc(p);
  p.hp = p.hpMax; if (p.res.kind !== 'resolve') p.res.cur = p.res.max; else p.res.cur = 100;
  const fr = friends.map(([fc, fx, fy]) => world.get(world.addPlayer({ name: `Friend${fx}`, cls: fc, zone: 'arena', x: fx, y: fy ?? y, level, gearMode: 'design' })));
  const foes = mobs.map(([tpl, mx, my]) => world.get(world.spawnMob({ mob: tpl, zone: 'arena', x: mx, y: my ?? y, wander: 0 })));
  if (foes[0]) world.enqueue(pid, { t: 'target', id: foes[0].id });
  world.step();
  return { world, pid, p, C, foes, fr, m: foes[0] || null };
}
const free = (w, p) => { for (let i = 0; i < 400 && (w.tick < p.gcdUntil || p.cast); i++) w.step(); };
const castDone = (w, pid, ab, target) => { const p = w.get(pid); free(w, p); const ev = castNow(w, pid, ab, target); for (let i = 0; i < 200 && p.cast; i++) ev.push(...w.step()); return ev; };
const objsOf = (w, pid, id) => w.state.ents.filter((o) => o.kind === 'object' && o.obj && o.owner === pid && o.obj.def.id === id);

const tests = [];
const T = (name, fn) => tests.push({ name: `margin legends: ${name}`, fn });

// ------------------------------------------------------------------------------------------------ data
T('five more skill legendaries, one per class, ilvl 50, class-only, from the scriptorium, no dashes', () => {
  eq(SKILL_LEGENDARIES.length, 10, 'the first five and the scriptorium five');
  for (const [cls, id] of Object.entries(MARGIN)) {
    const row = rowOf(id);
    assert(row, `${id} is a skill legendary row`);
    const pw = SKILL_POWERS[row[7]];
    eq(pw.cls, cls, `${id} is the ${cls}'s`);
    const it = ITEMS[id];
    assert(it && it.rarity === 'legendary' && it.power === pw && it.text === pw.text && it.skillPower, `${id}: a legendary item with its power`);
    eq(JSON.stringify(it.classes), JSON.stringify([cls]), `${id} is ${cls} only`);
    eq(it.level, 50, `${id} item level`); eq(it.dungeon, 'scriptorium', `${id} place`);
    assert(!dash(pw.text + pw.name + it.name), `no dash in ${id}`);
    assert(pw.text.startsWith(`Power, ${pw.name}: `), `${id}: the tooltip line names the power`);
  }
  eq(rowOf('margin_door')[2], 'off'); eq(rowOf('last_desk_lamp')[2], 'off'); eq(rowOf('the_fair_copy')[2], 'off');
  eq(rowOf('surveyors_brim')[2], 'head'); eq(rowOf('penknife')[2], 'main');
  eq(ITEMS.margin_door.weaponType, 'shield'); eq(ITEMS.last_desk_lamp.weaponType, 'bell'); eq(ITEMS.the_fair_copy.weaponType, 'book'); eq(ITEMS.penknife.weaponType, 'dagger');
});

T('each power is a real modAbility on a signature of its class that the first five do not touch, and every patch resolves', () => {
  const firstSkills = new Set(FIRST.flatMap((id) => SKILL_POWERS[rowOf(id)[7]].modAbility.map((p) => p.id)));
  for (const [cls, id] of Object.entries(MARGIN)) {
    const pw = SKILL_POWERS[rowOf(id)[7]];
    assert(pw.modAbility && pw.modAbility.length, `${id}: a modAbility`);
    const skills = new Set(pw.modAbility.map((p) => p.id));
    eq([...skills].join(), SIG[cls], `${id} changes ${SIG[cls]}`);
    assert(BUILDS2[cls].signatures.map((s) => s.id || s).includes(SIG[cls]), `${SIG[cls]} is a ${cls} signature`);
    assert(!firstSkills.has(SIG[cls]), `${SIG[cls]} had no legendary before`);
    for (const pt of pw.modAbility) {
      const base = B2_ABILITIES[pt.id] || CONTENT.abilities[pt.id];
      assert(base && base.cls === cls, `${pw.id}: ${pt.id} is a ${cls} skill`);
      assert(applyPatch(clone(base), pt), `${pw.id}: ${pt.path} resolves`);
    }
  }
  // the Brim's index patch lands on the cleave mod (Storm Quiver's arrow jump), nothing else
  eq(B2_ABILITIES.wayfinder_storm_quiver.effects[0].aura.mods[1].stat, 'cleave', 'Storm Quiver mods[1] is its jump');
});

// ------------------------------------------------------------------------------------------------ the five powers in play
T('The Margin Door: Gatewheel bounces between up to 10 foes, and every foe it strikes is Listed (10% more damage from her only) for 6 s', () => {
  const pack = [];
  for (let i = 0; i < 8; i++) pack.push(['dummy_45', 14 + (i % 4), 14 + (i >> 2) * 2]);
  const h = H('warden', { wear: ['margin_door'], known: ['warden_gatewheel'], mobs: pack });
  assert((h.p.powers || []).includes('margin_door'), 'worn');
  eq(h.C.data.ability(h.p, 'warden_gatewheel').bounce.count, 10, 'ten bounces');
  castNow(h.world, h.pid, 'warden_gatewheel', h.m.id); stepN(h.world, 40);
  const listed = h.foes.filter((f) => aura(f, 'lg_margin_listed'));
  assert(listed.length > 5, `more than the bare 5 foes struck and Listed (${listed.length})`);
  const a = aura(h.foes[0], 'lg_margin_listed');
  assert(a && a.src === h.pid, 'Listed by her');
  const left = (a.until - h.world.tick) / 20;
  assert(left > 4 && left <= 6.01, `for 6 s (${left} s left)`);
  const K = h.C.stats;
  eq(K.mod(h.foes[0], 'damageTaken', { attacker: h.p }).mul, 1.1, '10% more from her');
  const other = h.world.get(h.world.addPlayer({ name: 'Other', cls: 'scribe', zone: 'arena', x: 10, y: 20, level: 45, gearMode: 'design' }));
  eq(K.mod(h.foes[0], 'damageTaken', { attacker: other }).mul, 1, 'not from a friend');
  const bare = H('warden', { known: ['warden_gatewheel'], mobs: pack });
  eq(bare.C.data.ability(bare.p, 'warden_gatewheel').bounce.count, 5, 'five without it');
  castNow(bare.world, bare.pid, 'warden_gatewheel', bare.m.id); stepN(bare.world, 40);
  eq(bare.foes.filter((f) => aura(f, 'lg_margin_listed')).length, 0, 'no Listed without it');
  assert(bare.foes.filter((f) => f.hp < f.hpMax).length <= 5, 'and at most 5 struck');
});

T('The Last Desk Lamp: when the spirit tends the Mender it also heals her most hurt friend; without it the friend gets nothing', () => {
  const run = (wear) => {
    const h = H('mender', { wear, known: ['mender_kindred_light'], friends: [['warden', 13], ['scribe', 14]] });
    castDone(h.world, h.pid, 'mender_kindred_light');
    const [tank, other] = h.fr;
    h.p.hp = Math.round(h.p.hpMax * 0.6); tank.hp = Math.round(tank.hpMax * 0.4); other.hp = Math.round(other.hpMax * 0.8);
    const ev = stepN(h.world, 100);
    return { h, ev, tank, other };
  };
  const w = run(['last_desk_lamp']);
  const jumps = ofType(w.ev, 'heal', (e) => e.ability === 'lg_last_desk_lamp');
  assert(jumps.length >= 2, `the light jumps each time the spirit tends her (${jumps.length})`);
  assert(jumps.every((e) => e.dst === w.tank.id), 'to the most hurt friend, never herself');
  assert(ofType(w.ev, 'heal', (e) => e.dst === w.h.pid && e.src === w.h.pid).length >= 2, 'she is still tended');
  const b = run([]);
  eq(ofType(b.ev, 'heal', (e) => e.ability === 'lg_last_desk_lamp' || e.dst === b.tank.id).length, 0, 'without it no jump');
});

T('The Fair Copy: one Living Words writes two Ink Hounds; without it one; the cap stays 2', () => {
  const h = H('scribe', { wear: ['the_fair_copy'], known: ['scribe_living_words'] });
  castDone(h.world, h.pid, 'scribe_living_words'); h.world.step();
  eq(objsOf(h.world, h.pid, 'scribe_ink_hound').length, 2, 'two words from one cast');
  castDone(h.world, h.pid, 'scribe_living_words'); h.world.step();
  eq(objsOf(h.world, h.pid, 'scribe_ink_hound').length, 2, 'still at most two');
  const bare = H('scribe', { known: ['scribe_living_words'] });
  castDone(bare.world, bare.pid, 'scribe_living_words'); bare.world.step();
  eq(objsOf(bare.world, bare.pid, 'scribe_ink_hound').length, 1, 'one without it');
});

T('The Surveyor\'s Brim: a storm arrow jumps to two more foes, not one', () => {
  const run = (wear) => {
    const h = H('wayfinder', { wear, known: ['wayfinder_storm_quiver', 'wayfinder_quick_shot'], mobs: [['dummy_45', 18, 15], ['dummy_45', 19, 15], ['dummy_45', 18, 16], ['dummy_45', 25, 22]] });
    castDone(h.world, h.pid, 'wayfinder_storm_quiver');
    assert(aura(h.p, 'wayfinder_storm_quiver'), 'the storm is on');
    const ev = castDone(h.world, h.pid, 'wayfinder_quick_shot', h.m.id); ev.push(...stepN(h.world, 40));
    const hit = new Set(ofType(ev, 'damage', (e) => e.src === h.pid && e.amount > 0).map((e) => e.dst));
    return { h, hit };
  };
  const w = run(['surveyors_brim']);
  eq(w.h.C.stats.mod(w.h.p, 'cleave', { ability: 'wayfinder_quick_shot' }).add, 2, 'two jumps');
  eq(w.hit.size, 3, 'the target and two more');
  assert(!w.hit.has(w.h.foes[3].id), 'never the far foe');
  const b = run([]);
  eq(b.h.C.stats.mod(b.h.p, 'cleave', { ability: 'wayfinder_quick_shot' }).add, 1, 'one jump without it');
  eq(b.hit.size, 2, 'the target and one more without it');
});

T('The Penknife: calling Mirrorshade gives 10 s of finishers (Spill, Bleed Line) at 30% more; other skills unchanged; Spill hits harder in play', () => {
  const spill = (wear) => {
    const h = H('inkblade', { wear, known: ['inkblade_mirrorshade', 'inkblade_spill', 'inkblade_nick'], mobs: [['dummy_45', 11, 15]] });
    castDone(h.world, h.pid, 'inkblade_mirrorshade');
    h.p.combo = { target: h.m.id, n: 3, until: h.world.tick + 400 };
    h.p.res.cur = h.p.res.max;
    const ev = castDone(h.world, h.pid, 'inkblade_spill', h.m.id);
    const d = ofType(ev, 'damage', (e) => e.src === h.pid && e.ability === 'inkblade_spill' && e.dst === h.m.id)[0];
    return { h, d };
  };
  const w = spill(['penknife']);
  const a = aura(w.h.p, 'lg_penknife');
  assert(a, 'the finisher aura is on');
  const left = (a.until - w.h.world.tick) / 20;
  assert(left > 8 && left <= 10.01, `about 10 s (${left})`);
  const K = w.h.C.stats;
  eq(K.mod(w.h.p, 'damageDone', { ability: 'inkblade_spill' }).mul, 1.3, 'Spill');
  eq(K.mod(w.h.p, 'damageDone', { ability: 'inkblade_bleed_line' }).mul, 1.3, 'Bleed Line');
  eq(K.mod(w.h.p, 'damageDone', { ability: 'inkblade_nick' }).mul, 1, 'not Nick');
  assert(objsOf(w.h.world, w.h.pid, 'inkblade_mirrorshade').length === 1, 'the double still stands');
  const b = spill([]);
  assert(!aura(b.h.p, 'lg_penknife'), 'no aura without it');
  assert(w.d && b.d && !w.d.crit && !b.d.crit ? w.d.amount > b.d.amount * 1.15 : true, `Spill hits harder (${w.d && w.d.amount} vs ${b.d && b.d.amount})`);
});

// ------------------------------------------------------------------------------------------------ the band, each worn
// The gate's own fight (qa/sim/builds2.mjs) with the class's scriptorium legendary's power on the hero over her design
// gear (the gate's gear; design mode never lists powers, so the hook puts the item on e.powers after every recalc).
// At the cap (50, stage 4 integration): the items need level 48.
const wornHook = (d) => {
  const p = d.p, id = MARGIN[p.cls], S = d.C.stats, orig = S.recalc;
  if (!S.__margin) { S.recalc = (e) => { orig(e); if (e.__margin) e.powers = [...new Set([...(e.powers || []), e.__margin])]; }; S.__margin = true; }
  p.__margin = id; d.C.data.forget(p.id); S.recalc(p); p.hp = p.hpMax;
  p.res.cur = p.res.kind === 'resolve' ? 0 : p.res.max;
};
for (const cls of Object.keys(MARGIN)) {
  T(`the band with ${MARGIN[cls]} worn: every ${cls} build at 50 wins, never dies, one plain foe in 9 to 14 s (the gate's 20 runs), the slowest within 25% of the fastest`, () => {
    const t = [];
    try {
      setHeroHook(wornHook, { items: ITEMS });
      for (const b of NAMED_ALL[cls]) {
        const r = runBuild(b, 50, 20);
        t.push(r.ttk);
        assert(bandOk(r) && targetOk(r), `${b.id} at 50 wearing ${MARGIN[cls]}: ${JSON.stringify({ ttk: r.ttk, deaths: r.deaths, wins: r.wins })}`);
      }
    } finally { setHeroHook(null); }
    eq(t.length, NAMED_ALL[cls].length, 'every named build of the class (the Warden has four since the Iron Marshal)');
    assert(Math.max(...t) <= 1.25 * Math.min(...t), `spread ${t.map((x) => x.toFixed(2)).join(', ')}`);
  });
}

// ------------------------------------------------------------------------------------------------ the looks
// (qa/tests/legend_looks.test.mjs runs its every-legendary checks over these five too: only worn, one idle tell of at
// most 3 particles that moves on High, a flat orange tint with nothing moving on Low.)
function stubDocument() {
  if (globalThis.document) return;
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => grad : () => {})), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) };
}
stubDocument();
const { heroSpec, dress, seatStow } = await import('../../src/render3d/gear.js');
const { MARGIN_LEGENDS } = await import('../../src/render3d/margin_legends.js');
const { LEGEND_ITEMS } = await import('../../src/render3d/legend_kit.js');

/** A bare skeleton with the bones the gear sockets use (as legend_looks.test.mjs), standing in for an assembled hero. */
function fakeHero() {
  const o = new THREE.Group(), bones = {};
  const mk = (n, parent, p = [0, 0.1, 0]) => { const b = new THREE.Bone(); b.name = n; b.position.set(...p); (parent ? bones[parent] : o).add(b); bones[n] = b; return b; };
  mk('root', null, [0, 0, 0]); mk('pelvis', 'root', [0, 0.95, 0]); mk('spine_01', 'pelvis'); mk('spine_02', 'spine_01'); mk('spine_03', 'spine_02'); mk('neck_01', 'spine_03'); mk('Head', 'neck_01');
  for (const s of ['l', 'r']) { const x = s === 'l' ? 0.2 : -0.2; mk('upperarm_' + s, 'spine_03', [x, 0, 0]); mk('lowerarm_' + s, 'upperarm_' + s, [x, 0, 0]); mk('hand_' + s, 'lowerarm_' + s, [x, 0, 0]); mk('thigh_' + s, 'pelvis', [x / 2, 0, 0]); mk('calf_' + s, 'thigh_' + s, [0, -0.43, 0]); mk('foot_' + s, 'calf_' + s, [0, -0.45, 0]); }
  const ch = { o, bones, mats: [], post: [], fx: [], live: { speed: 0, res: { cur: 50, max: 100 } } };
  ch.socket = (b, { pos = [0, 0, 0], rot = [0, 0, 0], scale = 1 } = {}) => { const h = new THREE.Group(); h.position.set(...pos); h.rotation.set(...rot); h.scale.setScalar(scale); bones[b].add(h); return h; };
  return ch;
}
const PROPS = [];
const L = { gltf: async (name) => { const g = new THREE.Group(); g.name = 'prop'; PROPS.push(name); return { scene: g, animations: [] }; } };
const wear = (id) => ({ [ITEMS[id].slot]: { item: id, inst: { ilvl: 50, rarity: 'legendary', affixes: [] } } });
const pieceOf = (o, id) => { let p = null; o.traverse((m) => { if (m.userData && m.userData.legend === id) p = m; }); return p; };
async function dressed(cls, equip, opts) {
  const spec = heroSpec(cls, 0, equip, ITEMS);
  const ch = fakeHero(), layer = new THREE.Group();
  const out = await dress(L, ch, spec, layer, opts);
  for (const f of ch.post) f();
  for (let f = 0; f < 30; f++) for (const fn of ch.fx) fn(1 / 30, ch, f / 30);
  ch.o.updateMatrixWorld(true);
  return { spec, ch, layer, out };
}
const worldSize = (o) => new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3());

T('looks: the five ids are the scriptorium rows, each has a look, and only the worn one is drawn', async () => {
  eq([...MARGIN_LEGENDS].sort().join(), Object.values(MARGIN).sort().join(), 'margin_legends.js draws exactly these five');
  for (const [cls, id] of Object.entries(MARGIN)) {
    eq(LEGEND_ITEMS[id].slot, ITEMS[id].slot, `${id} is a skill legend look in its slot`);
    const w = await dressed(cls, wear(id));
    assert(pieceOf(w.ch.o, id), `${id}: its piece is on the body`);
    for (const other of MARGIN_LEGENDS) if (other !== id) assert(!pieceOf(w.ch.o, other), `${id}: no ${other}`);
  }
});

T('looks: an off-hand legendary replaces the plain shield, bell or book, and stows in the chair sit', async () => {
  for (const [cls, id] of [['warden', 'margin_door'], ['mender', 'last_desk_lamp'], ['scribe', 'the_fair_copy']]) {
    PROPS.length = 0;
    const w = await dressed(cls, wear(id));
    eq(PROPS.filter((n) => /Shield|Book/.test(n)).length, 0, `${id}: no plain off-hand prop loaded`);
    const offs = w.ch.offHand || [];
    eq(offs.length, 1, `${id}: one off-hand socket`);
    assert(pieceOf(offs[0], id), `${id}: it holds the legendary`);
    assert(seatStow(w.ch, true) && !pieceOf(w.ch.o, id).visible, `${id}: hidden in the chair sit`);
    seatStow(w.ch, false); assert(pieceOf(w.ch.o, id).visible, `${id}: back when she stands`);
    // the plain one still draws when the legendary is not worn
    const plain = await dressed(cls, { off: { item: { warden: 'plank_shield', mender: 'tin_hand_bell', scribe: 'blank_daybook' }[cls], inst: { rarity: 'common' } } });
    eq((plain.ch.offHand || []).length, 1, `${cls}: the plain off-hand is still drawn`);
    assert(!pieceOf(plain.ch.o, id), `${cls}: and no legendary`);
  }
});

T('looks: the Surveyor\'s Brim is its own hat: no helm, no CC0 hood, no hair, the outfit\'s head piece worn close, no shoulder embers', async () => {
  const w = await dressed('wayfinder', wear('surveyors_brim'));
  eq(w.spec.helm, null, 'no helm'); eq(w.spec.parts.head, null, 'no CC0 hood'); eq(w.spec.hair, null, 'no hair through the crown');
  if (w.spec.outfit) {
    assert(!w.spec.outfit.fx, 'no legendary shoulder embers: the hat is the one tell');
    for (const pc of w.spec.outfit.pieces) if (pc.shape === 'hood') assert(pc.coif && !pc.peak, 'a hood under it is worn close, as a coif');
  }
  const hat = pieceOf(w.ch.o, 'surveyors_brim');
  eq(hat.parent.parent.name, 'Head', 'on the head');
  assert(worldSize(hat).x >= 0.5, `a wide brim (${worldSize(hat).x.toFixed(2)} m)`);
  // a plain mail coif (not the Brim) still gets its helm
  const plain = await dressed('wayfinder', { head: { item: 'gear_mail_head', inst: { ilvl: 45, rarity: 'rare', affixes: [] } } });
  assert(plain.spec.helm, 'a mail head piece is still a helm');
});

T('looks: the Mender\'s lamp and the Fair Copy read at game zoom (about twice a hand prop, the lamp lights a pool on the ground; none on Low)', async () => {
  const lamp = await dressed('mender', wear('last_desk_lamp'));
  const ls = worldSize(pieceOf(lamp.ch.o, 'last_desk_lamp'));
  assert(ls.y >= 0.6 && ls.x >= 0.4, `the lamp is big enough (${ls.x.toFixed(2)} x ${ls.y.toFixed(2)} m)`);
  let poolMesh = null; lamp.ch.o.traverse((m) => { if (m.userData.legendPool) poolMesh = m; });
  assert(poolMesh && poolMesh.parent === lamp.ch.o && poolMesh.position.y < 0.1, 'a pool of light on the ground round her');
  assert(lamp.out.lights.some((l) => l.lantern && l.k >= 3), 'the bulb is a lantern light');
  const book = await dressed('scribe', wear('the_fair_copy'));
  const bs = worldSize(pieceOf(book.ch.o, 'the_fair_copy'));
  assert(bs.x >= 0.6, `the book is wide enough (${bs.x.toFixed(2)} m)`);
  const lowLamp = await dressed('mender', wear('last_desk_lamp'), { low: true });
  let lowPool = null; lowLamp.ch.o.traverse((m) => { if (m.userData.legendPool) lowPool = m; });
  eq(lowPool, null, 'no pool on Low');
});

export { tests };
