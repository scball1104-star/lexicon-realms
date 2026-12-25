// Quest Board (BACKLOG 236, behind ?questboard=1): the one door into the board. src/main.js imports this module only
// with ?questboard=1 (a dynamic import, so the first load never fetches it) and calls applyQuestboard on the content
// buildContent() made.
//
// applyQuestboard(content) returns a NEW content object with one more key, `questBoard`; it never writes into a table
// it was given (qa/world/questboard_flag_off.test.mjs checks a fresh buildContent() is unchanged with it loaded).
// Nothing about a quest changes: rewards, XP, text, objectives and the chain stay as they are.
//
//   content.questBoard = { create, rules: { above, log }, words, hubs: [{ id, zone, x, y, town, offer: [ids], turn: [ids] }] }
//   offer: the quests whose giver stands in the town's area, by level then the quest order (chain, bounties, side quests)
//   turn:  the quests whose hand-in npc stands there (a board takes a hand-in only for its own town's npcs)
import { QB_RULES, QB_HUBS, QB_WORDS } from './questboard.js';
import { createQuestBoard } from '../sim/questboard.js';
import { regionAt } from './maps/compose.js';

/** npc template -> hub id, from the npc spawns (and story npcs) of each hub's zone and area. */
export function npcHubs(content) {
  const out = {};
  const hubOf = (zone, region, x, y) => {
    for (const h of QB_HUBS) {
      if (h.zone !== zone) continue;
      if (!h.regions) return h.id;
      const r = region || regionAt(content.zones[zone], x, y);
      if (h.regions.includes(r)) return h.id;
    }
    return null;
  };
  for (const sp of [...(content.spawns || []), ...(content.storyNpcs || [])]) {
    if (!sp.npc || out[sp.npc] !== undefined) continue;
    out[sp.npc] = hubOf(sp.zone, sp.region || null, sp.x, sp.y);
  }
  return out;
}

export function boardHubs(content) {
  const Q = content.quests || {};
  const order = [...new Set([...(content.questOrder || []), ...Object.keys(Q)])];
  const at = new Map(order.map((id, i) => [id, i]));
  const hubs = npcHubs(content);
  return QB_HUBS.filter((h) => content.zones[h.zone]).map((h) => {
    const mine = (role) => order.filter((id) => Q[id] && hubs[Q[id][role]] === h.id);
    const offer = mine('giver').sort((a, b) => (Q[a].level - Q[b].level) || (at.get(a) - at.get(b)));
    return { id: h.id, zone: h.zone, x: h.x, y: h.y, town: h.town, offer, turn: mine('turnIn') };
  });
}

export function applyQuestboard(content) {
  return { ...content, questBoard: { create: createQuestBoard, rules: { ...QB_RULES }, words: { ...QB_WORDS }, hubs: boardHubs(content) } };
}
