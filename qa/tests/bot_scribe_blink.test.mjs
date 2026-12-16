// duelistdeaths (backlog 77): on open land the Scribe Duelist's bot blinks (Ellipsis) to a spot no idle foe would notice her
// from, the farthest such spot from the foes on her, and keeps the blink when there is none. Before, she always blinked
// 7 tiles west, often into the next pack, and died to both. In a dungeon the old spot stays (the dungeon bot aims its own).
import { assert, eq } from './_helpers.mjs';
import { makeHero, botView, BOTS2, NAMED_ALL } from '../sim/builds2.mjs';
import { addMob } from '../sim/_fixtures.mjs';

const SUB = 16, BLINK = 'scribe_ellipsis';
const DUELIST = NAMED_ALL.scribe.find((b) => b.id === 'ellipsis_duelist');

/** A hurt level 44 Duelist at tile [40,15], a brute at her side to the east, and idle brutes at the given px offsets from her. */
function scene(idle = []) {
  const { world, pid, p } = makeHero(DUELIST, 44, 1);
  world.step();
  p.hp = Math.floor(p.hpMax * 0.5);
  const put = (dx, dy) => { const m = addMob(world, 'brute_44', 41, 15); m.x = p.x + dx * SUB; m.y = p.y + dy * SUB; return m; };
  const foe = put(20, 0);
  foe.threat[pid] = 1; foe.ai.mode = 'combat'; foe.ai.target = pid; foe.target = pid;
  const others = idle.map(([dx, dy]) => put(dx, dy));
  const ask = (w = world) => { const v = botView(world, p, [foe]); return BOTS2.scribe(w, p, foe, { ...v, can: (id, m) => id === BLINK && v.can(id, m) }, DUELIST); };
  const off = (k) => [k.at.x - p.x / SUB, k.at.y - p.y / SUB].map(Math.round);
  const seen = (k) => others.filter((m) => Math.hypot(m.x / SUB - k.at.x, m.y / SUB - k.at.y) <= world.internals.ai.aggroRadius(m, { ...p, x: k.at.x * SUB, y: k.at.y * SUB })).length;
  return { world, p, ask, off, seen };
}

export const tests = [
  { name: 'scribe blink: with no idle foe about she blinks 7 tiles straight away from the foe on her', fn() {
    const s = scene(), k = s.ask();
    eq(k && k.ab, BLINK);
    eq(s.off(k).join(), '-112,0');
  } },
  { name: 'scribe blink: an idle foe behind her and she blinks another way, out of its notice', fn() {
    const s = scene([[-170, 0]]), k = s.ask();
    eq(k && k.ab, BLINK);
    assert(s.off(k).join() !== '-112,0', 'blinked at the idle foe');
    eq(s.seen(k), 0, 'idle foes that notice her where she lands');
    assert(s.seen({ at: { x: s.p.x / SUB - 112, y: s.p.y / SUB } }) === 1, 'the old spot was safe, so the test proves nothing');
  } },
  { name: 'scribe blink: idle foes on every side and she keeps the blink; in a dungeon the spot is the old one', fn() {
    const ring = Array.from({ length: 8 }, (_, i) => [Math.round(Math.cos(i * Math.PI / 4) * 130), Math.round(Math.sin(i * Math.PI / 4) * 130)]);
    const s = scene(ring);
    eq(s.ask(), null);
    const zones = { ...s.world.content.zones, [s.p.zone]: { ...s.world.content.zones[s.p.zone], dungeon: { id: 'x' } } };
    const cave = Object.create(s.world, { content: { value: { ...s.world.content, zones } } });
    eq(s.off(s.ask(cave)).join(), '-112,0');
  } },
];
