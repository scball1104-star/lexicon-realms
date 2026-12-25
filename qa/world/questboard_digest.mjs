// Quest Board (BACKLOG 236, ?questboard=1): the flag-off digest, computed in a FRESH node process
// (qa/world/questboard_flag_off.test.mjs runs it). qa/run.mjs runs every test in one process and some tests change shared
// tables on purpose (Builds 2 data), so a digest taken there would read their changes, not today's game.
//
// Prints { content, trace, after } as JSON:
//   content  key by key digest of a plain buildContent() (src/data/maps/index.js)
//   trace    a scripted flag-off world: two heroes talk to quest givers, take and hand in quests, take a bounty, walk,
//            and hit the 20-quest log limit; every tick's events, the final snapshot (entities and HUD, npc markers
//            included), each hero's save fields and the world hash, each hashed
//   after    the same two digests again, taken after the quest board content was applied to another content object in
//            this process (only when the board module exists; before the board was built it equals the first run)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildContent } from '../../src/data/maps/index.js';
import { createWorld } from '../../src/sim/world.js';
import { hashString } from '../../src/sim/hash.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SUB = 16, TILE_SUB = 16 * SUB;
const h = (v) => { const s = JSON.stringify(v); return `${hashString(s)}:${s.length}`; };

export function contentDigest(c) {
  const out = {};
  for (const k of Object.keys(c).sort()) {
    const s = JSON.stringify(c[k]);
    out[k] = s === undefined ? 'undefined' : `${hashString(s)}:${s.length}`;
  }
  for (const id of Object.keys(c.zones).sort()) { const s = JSON.stringify(c.zones[id]); out[`zone:${id}`] = `${hashString(s)}:${s.length}`; }
  return out;
}

/** Stand hero `pid` one tile below the first entity of npc template `tpl` (tests may place heroes). */
function standBy(w, pid, tpl) {
  const n = w.state.ents.find((e) => e.kind === 'npc' && e.template === tpl);
  const p = w.get(pid);
  p.zone = n.zone; p.x = n.x; p.y = n.y + TILE_SUB;
  return n;
}

export function flagOffTrace(content = buildContent(), spy = null) {
  const w = createWorld({ seed: 236, content, day: 7 });
  const out = { ticks: [] };
  const a = w.addPlayer({ name: 'Ann', cls: 'warden', level: 1 });
  const b = w.addPlayer({ name: 'Bo', cls: 'scribe', level: 9, questsDone: ['wm_name_twice', 'wm_yard_slimes', 'wm_cobbs_hens', 'wm_pells_crate'] });
  const step = (n = 1) => { for (let i = 0; i < n; i++) { const ev = w.step(); if (spy) spy(ev); out.ticks.push(h(ev)); } };
  step(2);
  // Ann: Hob's first quest, talk to Mael, hand it in
  const hob = standBy(w, a, 'hob');
  w.enqueue(a, { t: 'interact', id: hob.id }); step();
  w.enqueue(a, { t: 'quest_accept', quest: 'wm_name_twice', npc: hob.id }); step();
  const mael = standBy(w, a, 'mael');
  w.enqueue(a, { t: 'interact', id: mael.id }); step();
  w.enqueue(a, { t: 'quest_turnin', quest: 'wm_name_twice', npc: mael.id }); step();
  // a quest taken out of reach is refused (range)
  w.enqueue(a, { t: 'quest_accept', quest: 'wm_yard_slimes', npc: hob.id }); step();
  // Bo: the Willowmere bounty keeper and every offer in Willowmere, then a walk
  for (const tpl of ['pip', 'oren', 'garrick', 'mira', 'nella', 'pell', 'bram', 'holt']) {
    const n = standBy(w, b, tpl);
    w.enqueue(b, { t: 'interact', id: n.id }); step();
    const offers = w.quests.offersAt(w.get(b), tpl).offers;
    for (const q of offers) w.enqueue(b, { t: 'quest_accept', quest: q, npc: n.id });
    step();
  }
  w.enqueue(b, { t: 'move', dx: 1, dy: 0 }); step(40);
  w.enqueue(b, { t: 'stop' }); step(5);
  // the 20-quest log: fill Bo's log with made-up entries of real quests, then one more accept is refused (log_full)
  const B = w.get(b);
  const keep = Object.keys(content.quests).find((id) => w.quests.status(B, id) === 'available' && !content.quests[id].bounty);
  const spare = Object.keys(content.quests).filter((id) => id !== keep && !B.quests[id] && !(B.questsDone || []).includes(id) && !content.quests[id].bounty);
  for (const id of spare) { if (Object.keys(B.quests).length >= 20) break; B.quests[id] = { state: 'active', counts: content.quests[id].objectives.map(() => 0), at: 0 }; }
  const giver = standBy(w, b, content.quests[keep].giver);
  w.enqueue(b, { t: 'quest_accept', quest: keep, npc: giver.id }); step();
  out.logFullReject = out.ticks[out.ticks.length - 1];
  const snap = w.snapshot();
  out.snapEntities = h(snap.entities);
  out.snapHud = h(snap.hud);
  out.markersA = h(snap.hud[a].npcMarkers); out.markersB = h(snap.hud[b].npcMarkers);
  out.saveA = h(w.saveFields(a)); out.saveB = h(w.saveFields(b));
  out.questsB = h(w.get(b).quests); out.statusB = h(Object.keys(content.quests).map((id) => w.quests.status(w.get(b), id)));
  out.ents = w.state.ents.length; out.objects = w.state.ents.filter((e) => e.kind === 'object').length;
  out.hash = w.hash();
  out.ticks = h(out.ticks);
  return out;
}

if (process.argv[2] === '--print') {
  const content = contentDigest(buildContent());
  const trace = flagOffTrace();
  let after = { content, trace, board: false };
  const mod = path.join(here, '..', '..', 'src', 'data', 'questboard_content.js');
  if (fs.existsSync(mod)) {
    const m = await import(pathToFileURL(mod).href);
    const on = m.applyQuestboard(buildContent());
    after = { content: contentDigest(buildContent()), trace: flagOffTrace(), board: !!on.questBoard };
  }
  process.stdout.write(JSON.stringify({ content, trace, after }));
}
