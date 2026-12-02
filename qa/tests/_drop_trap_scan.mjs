// The quest drop trap scan (lane bounty10, bots report punch list item 4). Not a test file; qa/tests/drop_trap.test.mjs
// runs it, and `node qa/tests/_drop_trap_scan.mjs` prints the list.
//
// The trap: a collect objective whose item comes only from foe loot, every source foe stands at a fixed level (its spawn
// level, inside the loot entry's minLevel / maxLevel window), and a foe 5+ levels under the hero used to roll no item
// at all (src/sim/loot.js rollKill). Quests and board bounties have no top level, so a hero who holds one, or takes it,
// at (highest source level + 5) or more could never finish it (bounty_wm_fangs: thornback fangs drop only from
// thornbacks of level 6 or less, so from hero level 11 it was impossible).
//
// The scan asks the real rollKill, not a model of it: for each such objective it takes the highest source foe level and
// rolls kills for a hero at each level from the quest's own minimum up to the level cap, with a quest that needs the
// item. A quest is trapped when some hero level gets no drop in ROLLS kills; `from` is the first such level.
import { buildContent } from '../../src/data/maps/index.js';
import { rollKill } from '../../src/sim/loot.js';
import { createRng } from '../../src/sim/rng.js';

const ROLLS = 400;   // the lowest quest drop chance in the data is far above 1 in 100; 400 misses at 0.05 is 1e-9

/** Every static spawn level of each mob template: the open world (day and night) and every zone's own spawns. */
function spawnLevels(C) {
  const out = new Map();
  const add = (s) => { if (!s || !s.mob || !(s.level > 0)) return; if (!out.has(s.mob)) out.set(s.mob, new Set()); out.get(s.mob).add(s.level); };
  for (const s of C.spawns || []) add(s);
  for (const s of C.nightSpawns || []) add(s);
  for (const z of Object.values(C.zones || {})) for (const s of z.spawns || []) add(s);
  return out;
}

/** Items a zone gather node gives (a node never checks the hero's level, so such an item is never trapped). */
function nodeItems(C) {
  const out = new Set();
  for (const z of Object.values(C.zones || {})) for (const n of z.nodes || []) if (n.item) out.add(n.item);
  return out;
}

/** The scan. Returns { checked, trapped: [{ quest, item, level, bounty, sources, maxSource, from }], skipped }. */
export function scanDropTraps(C = buildContent(), { rolls = ROLLS, seed = 4242 } = {}) {
  const cap = (C.progression && C.progression.maxLevel) || 50;
  const levels = spawnLevels(C);
  const nodes = nodeItems(C);
  const rng = createRng(seed);
  const trapped = [];
  let checked = 0, skipped = 0;
  const dropsAt = (mob, level, item, heroLevel) => {
    const player = { kind: 'player', level: heroLevel, cls: 'warden' };
    const ctx = { content: C, rng, questNeeds: (p, it) => it === item };
    for (let i = 0; i < rolls; i++) if (rollKill(ctx, { template: mob, level }, player).items.some((x) => x.item === item)) return true;
    return false;
  };
  for (const id of Object.keys(C.quests).sort()) {
    const q = C.quests[id];
    for (const o of q.objectives || []) {
      if (o.kind !== 'collect' || !o.item) continue;
      if (nodes.has(o.item)) { skipped++; continue; }
      // every (mob, level) that can drop it: a loot entry for the item, a static spawn level inside the entry's window
      const sources = [];
      for (const [mid, m] of Object.entries(C.mobs)) {
        for (const e of (m.loot && m.loot.table) || []) {
          if (e.item !== o.item) continue;
          for (const L of levels.get(mid) || []) {
            if ((e.minLevel && L < e.minLevel) || (e.maxLevel && L > e.maxLevel)) continue;
            sources.push({ mob: mid, level: L });
          }
        }
      }
      if (!sources.length) { skipped++; continue; }   // given by a script, a chest or a boss fight, not foe loot
      checked++;
      const top = sources.reduce((a, b) => (b.level > a.level ? b : a));
      const lo = Math.max(1, (q.requires && q.requires.level) || q.minLevel || q.level || 1);
      // grey only gets worse with the hero's level: if the cap still gets the drop, no level is trapped
      if (dropsAt(top.mob, top.level, o.item, cap)) continue;
      let from = cap;
      for (let h = lo; h <= cap; h++) if (!dropsAt(top.mob, top.level, o.item, h)) { from = h; break; }
      trapped.push({ quest: id, item: o.item, level: q.level, bounty: !!q.bounty, sources: [...new Set(sources.map((s) => `${s.mob} L${s.level}`))].sort(), maxSource: top.level, from });
    }
  }
  return { checked, trapped, skipped, cap };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/').replace(/^\//, '')}` || process.argv[1].endsWith('_drop_trap_scan.mjs')) {
  const r = scanDropTraps();
  console.log(`checked ${r.checked} foe-loot collect objectives (hero levels to the cap ${r.cap}); skipped ${r.skipped} (node or scripted source)`);
  console.log(`trapped ${r.trapped.length} (bounties ${r.trapped.filter((t) => t.bounty).length})`);
  for (const t of r.trapped) console.log(`  ${t.bounty ? 'BOUNTY ' : ''}${t.quest} (L${t.level}): ${t.item}, top source L${t.maxSource}, impossible from hero level ${t.from} [${t.sources.join(', ')}]`);
  console.log(`DROP_TRAP_SCAN: checked=${r.checked} trapped=${r.trapped.length}`);
}
