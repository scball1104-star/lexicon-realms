// chestsync: a guest's open-cache flag must never reach its frame state. src/main.js marks the secret caches (dungeon
// chests, landscape caches) the hero has opened with `opened` every render; on a guest the snapshot's entities are the
// frame state itself (src/net/frames.js applyFrame), so writing it in place made viewChecksum differ from the host's on
// field `opened` and the host resent a full frame every check (every 10 s) at every chest.
import fs from 'node:fs';
import { assert, eq } from './_helpers.mjs';
import * as F from '../../src/net/frames.js';

const { framesFor, createFrameState, applyFrame, viewChecksum, compareChecksum } = F;
const ME = 5;
const chest = (id, openedBy) => ({ id, kind: 'object', zone: 'a', x: 40, y: 40, name: 'The Reeve\'s Strongbox', template: 'barrow_cache',
  node: { item: null, respawn: 0, channel: 0, perPlayer: true, readyAt: 0, secret: true, openedBy } });

/** host world -> frame -> guest, `ticks` times; `render(snap)` runs on the guest's snapshot after each frame (main.js's render). */
function session(render, ticks = 12) {
  const tx = framesFor(ME), rx = createFrameState(ME);
  const ents = [{ id: ME, kind: 'player', zone: 'a', x: 10, y: 10, hp: 9, name: 'Me' }, chest(40, []), chest(41, [ME]),
    { id: 7, kind: 'npc', zone: 'a', x: 50, y: 50, name: 'Ferrick' }];
  const checks = [];
  let last = null;
  for (let k = 1; k <= ticks; k++) {
    ents[0].x += 0.5;
    if (k === 6) ents[1].node.openedBy = [ME];          // the hero opens the first chest: a patch to the guest
    const snap = { tick: k, dayTime: 0.5, entities: ents.map((e) => JSON.parse(JSON.stringify(e))), projectiles: [], hud: { [ME]: { hp: k } } };
    const m = JSON.parse(JSON.stringify(tx.frame(snap, [])));
    last = applyFrame(rx, m);
    render(last); render(last);                          // two render frames per tick
    checks.push(compareChecksum(tx.checksum(k), viewChecksum(rx)));
  }
  return { rx, checks, last };
}

export const tests = [
  {
    name: 'chestsync: the old in-place write on a guest snapshot makes the desync check fail on field opened (the bug)',
    fn() {
      const old = (snap) => { for (const e of snap.entities) if (e.node && e.node.secret) e.opened = (e.node.openedBy || []).includes(ME); };
      const { checks } = session(old);
      const bad = checks.find((c) => !c.ok);
      assert(bad, 'the old write is caught by the checksum');
      eq(JSON.stringify(bad.fields), '["opened"]', 'the differing field');
    },
  },
  {
    name: 'chestsync: markOpenedCaches flags opened caches for the renderer and the guest view still matches the host',
    fn() {
      assert(typeof F.markOpenedCaches === 'function', 'src/net/frames.js exports markOpenedCaches');
      const { rx, checks, last } = session((snap) => F.markOpenedCaches(snap, ME));
      checks.forEach((c, i) => assert(c.ok, `tick ${i + 1}: the guest view matches the host (${JSON.stringify(c)})`));
      const byId = (id) => last.entities.find((e) => e.id === id);
      eq(byId(40).opened, true, 'the chest opened at tick 6 draws open');
      eq(byId(41).opened, true, 'the chest opened before draws open');
      eq(byId(7).opened, undefined, 'an npc is not touched');
      for (const [id, e] of rx.ents) assert(!('opened' in e), `frame state entity ${id} has no opened field`);
      // an unopened cache draws shut, and a second pass makes no new copy (the renderer keeps the same object)
      const snap = { entities: [chest(50, [9])] };
      F.markOpenedCaches(snap, ME);
      eq(snap.entities[0].opened, false, 'not opened by this hero');
      const keep = snap.entities[0];
      F.markOpenedCaches(snap, ME);
      assert(snap.entities[0] === keep, 'no copy when the flag is already right');
    },
  },
  {
    name: 'chestsync: src/main.js sets the open-cache flag through markOpenedCaches, never on the snapshot entities in place',
    fn() {
      const src = fs.readFileSync(new URL('../../src/main.js', import.meta.url), 'utf8');
      assert(!/\be\.opened\s*=/.test(src), 'no in-place e.opened write in main.js');
      assert(/markOpenedCaches\(snap,\s*playerId\)/.test(src), 'render() calls markOpenedCaches(snap, playerId)');
    },
  },
];
