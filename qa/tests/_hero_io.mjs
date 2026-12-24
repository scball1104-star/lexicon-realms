// The game's own hero save and load, in node (BACKLOG 219): main.js specFor / startSpot / stripEscorts / saveState are
// read from src/main.js as they are and run here, so the Descent's save tests save and load a hero exactly as the game
// does (main.js itself needs a browser). Not a test file (no .test.mjs). If main.js moves those functions, this throws.
import fs from 'node:fs';
import { padBar } from '../../src/ui/save.js';

const SRC = fs.readFileSync(new URL('../../src/main.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const FROM = '  /** addPlayer spec for a stored character: a new hero, or the full restore (CONTRACTS 2.4). */\n  function specFor(c) {';
const TO = '  function addHero(spec) {';
const a = SRC.indexOf(FROM), b = SRC.indexOf(TO, a);
if (a < 0 || b < 0) throw new Error('_hero_io: main.js specFor ... saveState block not found');
export const HERO_IO_SOURCE = SRC.slice(a, b);
const TILE = Number((/^const TILE = (\d+);/m.exec(SRC) || [])[1]);
if (!TILE) throw new Error('_hero_io: main.js TILE not found');

/** { specFor(c), saveState(id, { run }) } bound to a world and content, with a fixed clock (`now`, ms). */
export function heroIO(world, content, now) {
  const clock = { now: () => now };
  // eslint-disable-next-line no-new-func
  // UNDERWATER: main.js's ?underwater=1 flag, read by the save block (Under the Water keeps a flag-off hero's swim record); off here
  const make = new Function('world', 'content', 'padBar', 'TILE', 'Date', 'UNDERWATER', `${HERO_IO_SOURCE}\nreturn { specFor, saveState };`);
  return make(world, content, padBar, TILE, clock, false);
}
