// foedebuffs (2026-12-18): the party's debuffs under a foe's overhead bar in 3D, and floating numbers coloured by school.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { plateDebuffs, plateLeft, plateIconOf, debuffIcon, PLATE_MAX } from '../../src/ui/debuffs.js';
import { numberColor, NUM_TINT, slotAt, placeUnder, keepIn } from '../../src/render3d/numbers3d.js';
import { overlaps } from '../../src/render/feel_numbers.js';
import { SCHOOLS } from '../../src/render/fx_table.js';
import { planEvent } from '../../src/render/fxplan.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ME = 1, MATE = 2, MATE_PET = 7, FOE = 9, STRANGER = 30;
const party = new Set([ME, MATE, MATE_PET]), isParty = (id) => party.has(id);
const deb = (id, src, o = {}) => ({ id, name: id, icon: id, kind: 'debuff', src, stacks: 1, startTick: 100, until: 300, flags: [], ...o });
const lum = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const hue = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (!d) return -1; const v = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return (v * 60 + 360) % 360; };

export const tests = [
  { name: 'foedebuffs: only the party\'s debuffs show, yours first, in the order they went on, the rest counted', fn() {
    const auras = [
      deb('mate_burn', MATE), deb('foe_own_buff', FOE, { kind: 'buff' }), deb('my_poison', ME), deb('stranger_slow', STRANGER),
      deb('self_curse', FOE), deb('hidden_mark', ME, { flags: ['hidden'] }), deb('gone', ME, { until: 150 }), deb('pet_bite', MATE_PET), deb('my_mark', ME, { until: null }),
    ];
    const out = [];
    const more = plateDebuffs(auras, isParty, ME, 200, out);
    eq(out.map((a) => a.id).join(), 'my_poison,my_mark,mate_burn', 'yours first, then the party, cap');
    eq(more, 1, 'the pet\'s bite is the "+1"'); eq(PLATE_MAX, 3);
    eq(plateDebuffs(auras, isParty, ME, 200, out, 10), 0); eq(out.map((a) => a.id).join(), 'my_poison,my_mark,mate_burn,pet_bite', 'no buff, no foe\'s own, no stranger\'s, no hidden, no expired');
    eq(plateDebuffs([deb('foe_own', FOE), deb('b', ME, { kind: 'buff' })], isParty, ME, 200, out), 0); eq(out.length, 0, 'nothing of ours: nothing drawn');
    eq(plateDebuffs(null, isParty, ME, 200, out), 0); eq(out.length, 0, 'no auras at all');
    const again = out; plateDebuffs(auras, isParty, ME, 200, out); assert(out === again, 'the same array, refilled (no allocation per frame)');
  } },
  { name: 'foedebuffs: the time line and the icon are the target frame\'s', fn() {
    eq(plateLeft(deb('x', ME), 200), 0.5); eq(plateLeft(deb('x', ME), 300), 0); eq(plateLeft(deb('x', ME, { until: null }), 200), 1); eq(plateLeft(deb('x', ME), 50), 1);
    const g = { frame: (n) => (n === 'icon_burn' || n === 'icon_poison' ? [0, 0, 16, 16] : null) };
    const a = { id: 'word_ash_burn', icon: 'word_ash_burn', kind: 'debuff', flags: [] };
    eq(plateIconOf(g, a), debuffIcon(g, a), 'same art as the target frame'); eq(plateIconOf(g, a), plateIconOf(g, a), 'remembered');
  } },
  { name: 'foedebuffs: numbers coloured by school, damage over time too; crits yellow, heals their own green, hits on you red', fn() {
    const num = (ev) => planEvent({ type: 'damage', src: ME, dst: FOE, result: 'hit', amount: 5, ...ev }, { playerId: ME }).find((s) => s.kind === 'number');
    const col = (ev, o = { own: true }) => { const n = num(ev); n.school = ev.school; return numberColor(n, o); };
    eq(col({ school: 'fire', ability: 'warden_ember_sweep', periodic: true }), 'fire', 'a burn tick');
    eq(col({ school: 'nature', ability: 'inkblade_nick', periodic: true }), 'nature', 'a poison tick');
    eq(col({ school: 'shadow' }), 'shadow'); eq(col({ school: 'light' }), 'light'); eq(col({ school: 'ink' }), 'ink');
    eq(col({ school: 'physical' }), 'white', 'your own physical hit, as before'); eq(col({ school: 'physical' }, {}), 'gray', 'a friend\'s physical hit, as before');
    eq(col({ school: 'fire', crit: true }), 'crit_y', 'a crit is yellow whatever its school');
    eq(col({ school: 'nature' }, { own: false }), 'nature', 'a mate\'s poison is green too');
    const onMe = planEvent({ type: 'damage', src: FOE, dst: ME, result: 'hit', amount: 5, school: 'fire' }, { playerId: ME }).find((s) => s.kind === 'number');
    eq(numberColor({ ...onMe, school: 'fire' }, { onMe: true }), 'red', 'a hit on you stays red');
    eq(numberColor({ style: 'heal', school: 'heal' }), 'heal'); eq(numberColor({ style: 'healcrit', school: 'heal' }), 'heal');
    eq(numberColor({ style: 'word', word: 'MISS' }), null, 'words keep their art');
    eq(numberColor({ style: 'dmg', school: 'spell' }, { own: true }), 'white', 'an unknown school falls back to white');
  } },
  { name: 'foedebuffs: numbers at the toast line spread out (a line down) instead of piling into one spot', fn() {
    const r = { x: 100, y: 40, w: 20, h: 14 };
    eq(slotAt(0, r, 0).join(), '100,40', 'no ceiling: as drawn'); eq(slotAt(3, r, 0).join(), '100,25', 'a line up');
    eq(slotAt(0, { ...r, y: 10 }, 30).join(), '100,30', 'stops at the ceiling as before'); eq(slotAt(3, { ...r, y: 10 }, 30).join(), '100,45', 'a line up past it goes a line down');
    const placed = [];
    for (let i = 0; i < 5; i++) { const [, x, y] = placeUnder({ x: 100, y: 5, w: 20, h: 14 }, placed, 30); assert(y >= 30, 'never above the ceiling'); placed.push({ x, y, w: 20, h: 14 }); }
    for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) assert(!overlaps(placed[i], placed[j]), `numbers ${i} and ${j} apart`);
  } },
  { name: 'foedebuffs: every school has a tint that reads (ink outline, grass, dirt), and poison never looks like a heal or a crit', fn() {
    for (const s of Object.keys(SCHOOLS)) if (s !== 'physical' && s !== 'heal') assert(NUM_TINT[s], `${s}: a number tint`);
    for (const [s, c] of Object.entries(NUM_TINT)) {
      assert(/^#[0-9a-f]{6}$/.test(c), `${s}: ${c}`);
      // every number has a 1 px ink outline (font_num), so the tint has to stand off the ink; and it must not sink into the ground
      assert(contrast(c, '#14101e') >= 6, `${s} ${c} on the ink outline: ${contrast(c, '#14101e').toFixed(2)}`);
      for (const ground of ['#3f6b2a', '#6b5638', '#4c4c50']) assert(contrast(c, ground) >= 1.8, `${s} ${c} on ${ground}: ${contrast(c, ground).toFixed(2)}`);
    }
    const H = (s) => hue(NUM_TINT[s]);
    assert(Math.abs(H('nature') - hue(SCHOOLS.heal.color)) >= 12, 'poison and heal greens apart'); assert(H('nature') - H('crit') >= 30, 'poison and crit apart');
    assert(H('fire') < 25, 'fire reads red-orange'); assert(H('crit') > 45 && H('crit') < 60, 'crit reads yellow'); assert(H('ink') > 180 && H('ink') < 220, 'ink reads cyan');
    assert(H('shadow') > 260 && H('shadow') < 300, 'shadow reads purple');
  } },
  { name: 'foedebuffs: the 3D renderer draws them (plates and numbers), the frozen 2D renderer is untouched', fn() {
    const r3 = fs.readFileSync(path.join(ROOT, 'src/render3d/renderer3d.js'), 'utf8');
    assert(/if \(e\.kind === 'mob'\) drawPlateDebuffs\(/.test(r3), 'icons under a foe\'s bar');
    assert(/nums3\.draw\(octx, worldToHud, now\)/.test(r3) && /nums3\.feed\(events, now\)/.test(r3), 'the coloured numbers');
    assert(/shareIcons\(g\)/.test(fs.readFileSync(path.join(ROOT, 'src/ui/ui.js'), 'utf8')), 'ui.js shares its icon art');
    assert(!/plateDebuffs|numbers3d/.test(fs.readdirSync(path.join(ROOT, 'src/render')).map((f) => fs.readFileSync(path.join(ROOT, 'src/render', f), 'utf8')).join('\n')), '2D untouched');
  } },
  { name: 'foedebuffs: numbers stay inside the screen left and right (phone edge cut, verify_foedebuffs.md)', fn() {
    eq(keepIn(-20, 40, 390), 4, 'left edge');
    eq(keepIn(370, 40, 390), 346, 'right edge');
    eq(keepIn(100, 40, 390), 100, 'middle unchanged');
    eq(keepIn(-20, 40, 0), -20, 'no width known');
    eq(keepIn(-20, 400, 390), -20, 'wider than the screen');
    assert(/width: \(\) => \(layout \? layout\.hudW/.test(fs.readFileSync(path.join(ROOT, 'src/render3d/renderer3d.js'), 'utf8')), 'renderer passes the screen width');
  } },
];
