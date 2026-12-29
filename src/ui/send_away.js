// wardencall2 (wardencall_report item 5, Scott 12/28 "go with recs"): the send-away button for every summon that stays
// (the Ashsworn, the Sand Kestrel, the Ink Hounds, Kindred Light). Pure: no canvas, so Node tests check it.
//
//   stayPetsOf(entities, me)   the summons that stay and are out for hero `me`, one row per kind:
//                              [{ objType, n, ability, name, icon }] (the HUD model's player.stayPets, src/ui/uivm.js)
//   sendAwayTip(pets, inCombat)   the button's tooltip { title, body }
//   petsAwayLine(templates, n)    the log line after it (src/ui/eventlog.js)
//   awaySpot(...)                 where the button sits (desktop: on its skill's slot corner; phone: beside Dash)
//
// The command is `{ t: 'send_away' }` (src/sim/combat.js sendAllAway: out of combat only, free, no cooldown).
// Every player-facing word here is a draft for Scott (D:/LQOnline/roadmap/done/wardencall2.md).
import { abilityInfo, abilityName, staySkillOf } from './gamedata.js';

export const STAY_PET_WORDS = {
  warden_ashsworn: { one: 'Ashsworn', many: 'Ashsworn', them: 'them' },
  wayfinder_kestrel: { one: 'Sand Kestrel', many: 'Sand Kestrels', them: 'it' },
  scribe_ink_hound: { one: 'Ink Hound', many: 'Ink Hounds', them: 'them' },
  mender_kindred_light: { one: 'Kindred Light', many: 'Kindred Lights', them: 'it' },
};
const wordOf = (t, n) => (Object.hasOwn(STAY_PET_WORDS, t) ? STAY_PET_WORDS[t][n > 1 ? 'many' : 'one'] : null);

/** The hero's summons that stay, out now, from a snapshot's entities (objects carry owner and objType). */
export function stayPetsOf(entities, me) {
  if (me == null || !Array.isArray(entities)) return [];
  const rows = new Map();
  for (const o of entities) {
    if (!o || o.kind !== 'object' || o.owner !== me || !o.objType) continue;
    const sk = staySkillOf(o.objType);
    if (!sk) continue;
    const r = rows.get(o.objType) || { objType: o.objType, n: 0, ability: sk.ability, name: sk.name, icon: (abilityInfo(sk.ability) || {}).icon || sk.icon || null };
    r.n++; rows.set(o.objType, r);
  }
  return [...rows.values()];
}

/** "Send your Ashsworn away. Iron Muster calls them again." (in a fight: why it is dimmed). */
export function sendAwayTip(pets, inCombat = false) {
  const list = (pets || []).filter(Boolean);
  const names = list.map((p) => wordOf(p.objType, p.n) || 'summons');
  const who = names.length ? names.join(' and your ') : 'summons';
  const first = list[0];
  const skill = first ? abilityName(first.ability) : null;
  const them = first && Object.hasOwn(STAY_PET_WORDS, first.objType) ? (first.n > 1 ? 'them' : STAY_PET_WORDS[first.objType].them) : 'them';
  const back = list.length === 1 && skill ? ` ${skill} calls ${them} again.` : '';
  return { title: 'Send away', body: inCombat ? `Not while in combat. Out of a fight, this sends your ${who} away.` : `Send your ${who} away.${back}` };
}

/** "You send your Ashsworn away." (one line for every pet the button sent; an unknown pet is "your summons"). */
export function petsAwayLine(templates, n = 1) {
  const list = templates || [];
  const names = list.map((t) => wordOf(t, list.length === 1 ? n : 1));
  if (!names.length || names.some((x) => !x)) return 'You send your summons away.';
  return `You send your ${names.join(' and your ')} away.`;
}

/**
 * Where the button sits, in the layout's own units. `slots`: the bar's slot rects in slot order (desktop), `abilities`:
 * the ability on each slot. Desktop: a round button on the top right corner of the first summon's slot (or of the last
 * slot when that skill is off the bar), `size` across, half over the slot. Phone (`beside`): the free spot beside the
 * Dash button, on the side away from the horseshoe (`dir` -1 = left).
 */
export function awaySpot({ slots = [], abilities = [], ability = null, size = 26, beside = null, gap = 4, dir = -1 } = {}) {
  if (beside) return { x: beside.x + dir * (beside.w + gap), y: beside.y, w: beside.w, h: beside.h };
  if (!slots.length) return null;
  const i = abilities.indexOf(ability);
  const r = slots[i >= 0 ? i : slots.length - 1];
  return { x: r.x + r.w - size * 0.7, y: r.y - size * 0.3, w: size, h: size };
}
