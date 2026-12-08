// wfskirmbot (backlog 68): the dungeon bot never offers a Light Foot leap whose line reaches a zone exit. The Grapple
// Skirmisher Wayfinder used to leap out through the Rootcellar door at 5 (builds2's open-field `p.x > 14 * TILE` rule) and
// Mother Mudge reset; she cleared 0 of 15 seeds (done/wayfindermudge.md bug 1).
import { leapReachesExit } from './dungeon_bot.mjs';
import { buildContent } from '../../src/data/maps/index.js';

const TILE = 256;
const at = (tx, ty, extra = {}) => ({ x: Math.round(tx * TILE), y: Math.round(ty * TILE), zone: 'rootcellar', dir: 'up', mx: 0, my: 0, ...extra });
const ZONE = () => buildContent().zones.rootcellar;

export const tests = [
  {
    name: 'wfskirmbot: Light Foot back from Mudge at the cave mouth (the traced cast, 21.7,26.8) reaches the exit',
    fn() {
      const Z = ZONE();
      if (!(Z.joins || []).length) throw new Error('rootcellar has no joins');
      const hero = at(21.7, 26.8), mudge = at(20.5, 21.5);
      if (!leapReachesExit(Z, hero, mudge, 80)) throw new Error('a leap from the cave mouth away from Mudge should reach the door');
    },
  },
  {
    name: 'wfskirmbot: Light Foot in the Den (away from the door) is still allowed',
    fn() {
      const Z = ZONE();
      const hero = at(20.5, 8.5, { dir: 'up' }), mudge = at(20.5, 5.5);
      if (leapReachesExit(Z, hero, mudge, 80)) throw new Error('a leap in the Den should not count as reaching the exit');
      const side = at(12.5, 9.5, { dir: 'right' }), pig = at(14.5, 9.5);
      if (leapReachesExit(Z, side, pig, 80)) throw new Error('a sideways leap in the Den should not count as reaching the exit');
    },
  },
  {
    name: 'wfskirmbot: a zone with no exits never blocks a leap',
    fn() {
      const Z = { ...ZONE(), joins: [] };
      if (leapReachesExit(Z, at(21.7, 26.8), at(20.5, 21.5), 80)) throw new Error('no joins, no block');
    },
  },
];
