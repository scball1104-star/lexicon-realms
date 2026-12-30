// Sim events -> chat / combat log lines { ch, text } for the player's own view. Pure (tests run it).
// Channels: system, combat, damage_out, damage_in, heal, xp, loot, error, party, say.
import { abilityName, questInfo, itemInfo, resourceWord } from './gamedata.js';
import { mistLines } from './mist_cue.js';
import { petsAwayLine } from './send_away.js';   // wardencall2: the send-away button's words

// 'gcd' is never logged (CRITIQUE_1 item 19: the input queues a press made near the end of the global cooldown).
// Resource and cooldown failures are `quiet`: the UI shows at most one of them every few seconds.
const FAIL = {
  cooldown: 'That is not ready yet.', range: 'Out of range.', los: 'You cannot see your target.',
  requires: 'You cannot do that now.', silenced: 'You cannot speak right now.', moving: 'You must stand still for that.',
  target: 'You need a target for that.', combo: 'Not enough Ink Marks on that target.', stunned: 'You are stunned.', busy: 'Wait for your cast to finish.',
  combat: 'Not while in combat.', locked: 'That school of magic is locked out for now.', indoors: 'You cannot ride here.',
  water: 'You can only ride that in deep water.',      // Under the Water (?underwater=1 only): a water mount's summon on land
  mist: mistLines.failLine,   // mistcue: a boss in the mist for its packs (src/sim/combat.js resolveTarget), not "need a target"
};
// taming slice 1 (?tame=1): Beast Bond's refusals (src/data/taming.js TAME_STRINGS.fail), set by ui.js only with the flag.
// 'bond_ask' logs nothing: the HUD asks "Send Fern home and bond with this one?" instead.
let EXTRA_FAIL = null;
export function setFailText(map) { EXTRA_FAIL = map ? { ...map, bond_ask: null } : null; }
const SCHOOL_WORD = { ink: 'ink', light: 'light', shadow: 'shadow', fire: 'fire', nature: 'nature', spell: 'spell' };

export function eventLines(ev, { me, nameOf = (id) => `#${id}`, zoneNames = {}, resourceKind = 'mana', isMist = () => false }) {
  const resWord = resourceWord(typeof resourceKind === 'function' ? resourceKind() : resourceKind);
  const who = (id) => (id === me ? 'you' : nameOf(id));
  const Who = (id) => (id === me ? 'You' : nameOf(id));
  const abil = (id) => abilityName(id);   // player and mob abilities by name; null ("attack") for auto and unknown ids
  switch (ev.type) {
    case 'zone': return ev.id === me ? [{ ch: 'system', text: `Entered ${zoneNames[ev.to] || ev.to}.` }] : [];
    case 'interact': return ev.src === me && !ev.board ? [{ ch: 'system', text: `You speak with ${nameOf(ev.id)}.` }] : [];   // a Quest Board (?questboard=1) is read, not spoken to
    case 'interact_fail': return ev.src === me ? [{ ch: 'error', text: ev.reason === 'range' ? 'Too far away.' : ev.reason === 'combat' ? 'Not while in combat.' : ev.reason === 'used' ? 'You have already opened that.' : ev.reason === 'empty' ? 'Nothing to do here right now. Try again in a moment.' : ev.reason === 'not_needed' ? 'None of your quests needs that now.' : ev.reason === 'bag_full' ? 'Your bags are full.' : 'You cannot do that.' }] : [];
    case 'cast_fail':
      if (ev.src !== me || ev.reason === 'gcd' || ev.reason === 'dead') return [];
      if (ev.reason === 'resource') return [{ ch: 'error', quiet: true, text: `Not enough ${resWord}.` }];
      if (EXTRA_FAIL && Object.hasOwn(EXTRA_FAIL, ev.reason)) return EXTRA_FAIL[ev.reason] ? [{ ch: 'error', quiet: true, text: EXTRA_FAIL[ev.reason] }] : [];   // taming
      return [{ ch: 'error', quiet: true, text: FAIL[ev.reason] || 'You cannot do that now.' }];
    // mounts (src/sim/mounts.js)
    case 'mount_learn': return ev.id === me ? [{ ch: 'system', text: `You can now ride the ${ev.name}. Press Z (or tap the horseshoe) to ride.` }] : [];
    case 'mount_fail':
      if (ev.id !== me) return [];
      return [{ ch: 'error', quiet: true, text: ev.reason === 'none' ? 'You have no mount. Wynn sells them in Willowmere.' : ev.reason === 'indoors' ? 'You cannot ride here.' : ev.reason === 'combat' ? 'Not while in combat.' : ev.reason === 'needs_water' ? FAIL.water : 'You cannot do that now.' }];
    // wardencall2: the send-away button (src/sim/combat.js sendAllAway); words are drafts for Scott
    case 'pets_away': return ev.id === me ? [{ ch: 'system', text: petsAwayLine(ev.templates || [], ev.n || 1) }] : [];
    case 'pets_away_fail': return ev.id === me && ev.reason !== 'none' ? [{ ch: 'error', quiet: true, text: ev.reason === 'combat' ? 'Not while in combat.' : 'You cannot do that now.' }] : [];
    case 'dismount': return ev.id === me && ev.reason === 'indoors' ? [{ ch: 'system', text: 'You get off at the door.' }] : [];
    case 'cast_stop':
      if (ev.src === me && ev.ability === 'quest_channel') return ev.reason === 'interrupt' ? [{ ch: 'error', text: 'You were interrupted. Stand still and try again.' }] : [];   // questfix
      if (ev.src === me && ev.reason === 'interrupt') return [{ ch: 'error', text: `${abil(ev.ability) || 'Your spell'} was interrupted.` }];
      return [];
    case 'damage': {
      if (ev.src !== me && ev.dst !== me) return [];
      const a = abil(ev.ability);
      const ch = ev.src === me ? 'damage_out' : 'damage_in';
      // results the sim produces (src/sim/combat.js, the hit table src/data/hittable.js): miss, dodge, parry, resist and
      // immune land nothing; block, glancing and a partial resist land part of the blow
      const yours = `Your ${a || 'attack'}`, theirs = `${nameOf(ev.src)}'s ${a || 'attack'}`;
      // mistcue: your blow on a boss in the mist for its packs (src/ui/mist_cue.js) says where it went
      if (ev.result === 'immune' && ev.src === me && isMist(ev.dst)) return [{ ch, text: mistLines.immuneLine(yours, nameOf(ev.dst)) }];
      if (ev.result === 'immune') return [{ ch, text: `${ev.src === me ? yours : theirs} fails against ${who(ev.dst)}.` }];
      if (ev.result === 'miss' || ev.result === 'dodge' || ev.result === 'parry' || ev.result === 'resist') {
        if (ev.src === me) {
          const verb = { miss: 'misses', dodge: 'is dodged by', parry: 'is parried by', resist: 'is resisted by' }[ev.result];
          return [{ ch, text: `${yours} ${verb} ${who(ev.dst)}.` }];
        }
        const text = { miss: `${theirs} misses you.`, dodge: `You dodge ${theirs}.`, parry: `You parry ${theirs}.`, resist: `You resist ${theirs}.` }[ev.result];
        return [{ ch, text }];
      }
      const amount = Math.round(ev.amount).toLocaleString('en-US');
      const bits = [ev.crit ? 'critical' : '', ev.glancing ? 'glancing' : '', ev.result === 'block' && ev.blocked ? `${ev.blocked} blocked` : '',
        ev.resisted ? `${ev.resisted} resisted` : '', ev.absorbed ? `${ev.absorbed} absorbed` : ''].filter(Boolean);
      const tail = `${bits.map((b) => ` (${b})`).join('')}.`;
      // the ground itself (src/sim/realm_mech.js: Emberpeak's lava sends src = dst = the hero): it read "Your attack burns you"
      if (ev.ability === 'realm_lava' && ev.dst === me) return [{ ch: 'damage_in', text: `The lava burns you for ${amount}${tail}` }];
      if (ev.ability === 'swim_drown' && ev.dst === me) return [{ ch: 'damage_in', text: `The water crushes the air out of you for ${amount}${tail}` }];   // Under the Water
      if (ev.src === me) return [{ ch, text: `Your ${a || 'attack'} ${ev.periodic ? 'burns' : 'hits'} ${who(ev.dst)} for ${amount}${tail}` }];
      return [{ ch, text: `${Who(ev.src)}${a ? `'s ${a}` : ''} hits you for ${amount}${tail}` }];
    }
    case 'heal': {
      if (ev.src !== me && ev.dst !== me) return [];
      const a = abil(ev.ability) || 'heal';
      const amount = Math.round(ev.amount).toLocaleString('en-US');
      if (ev.src === me) return [{ ch: 'heal', text: `Your ${a} heals ${ev.dst === me ? 'you' : nameOf(ev.dst)} for ${amount}${ev.crit ? ' (critical)' : ''}.` }];
      return [{ ch: 'heal', text: `${nameOf(ev.src)}'s ${a} heals you for ${amount}.` }];
    }
    // an interrupt locks the whole school of the spell it broke
    case 'school_lock':
      if (ev.id !== me) return [];
      return [{ ch: 'error', text: `Your ${SCHOOL_WORD[ev.school] || ev.school} spells are locked for a moment.` }];
    case 'death': return ev.id === me ? [{ ch: 'error', text: 'You have died. You wake at the last lantern you touched.' }] : (ev.killer === me ? [{ ch: 'combat', text: `${nameOf(ev.id)} dies.` }] : []);
    case 'xp': {
      if (ev.id !== me) return [];
      // world life (src/sim/worldlife.js): the part of a kill's XP from rest and from Night at the Stones
      const bits = [ev.rested ? `${Math.round(ev.rested).toLocaleString('en-US')} rested` : '', ev.event ? `${Math.round(ev.event).toLocaleString('en-US')} night bonus` : ''].filter(Boolean);
      return [{ ch: 'xp', text: `You gain ${Math.round(ev.amount).toLocaleString('en-US')} experience${bits.length ? ` (${bits.join(', ')})` : ''}.` }];
    }
    case 'level': return ev.id === me ? [{ ch: 'system', text: `You reach level ${ev.level}!` }] : [];
    case 'renown': return ev.id === me ? [{ ch: 'system', text: ev.pending
      ? `Renown ${ev.level}. Open Character (C) to choose a reward (${ev.pending} waiting).`
      : `Renown ${ev.level}.` }] : [];
    case 'renown_pick': return ev.id === me ? [{ ch: 'system', text: ev.label ? `Renown: ${ev.label}.` : 'Renown reward taken.' }] : [];
    case 'renown_fail': return ev.id === me ? [{ ch: 'error', text: ev.reason === 'none' ? 'No Renown reward waiting.' : 'That Renown choice is not available.' }] : [];
    // cap 50 (src/sim/renown.js, src/sim/titles.js): Standing, titles, Lantern Recall
    case 'standing': return ev.id === me ? [{ ch: 'system', text: ev.rewards && ev.rewards.length ? `Standing ${ev.q}: ${ev.rewards.join(', ')}.` : `Standing ${ev.q}.` }] : [];
    case 'title_earned': return ev.id === me ? [{ ch: 'system', text: `New title: ${ev.text}. Show it from Character (C).` }] : [];
    case 'title_set': return ev.id === me ? [{ ch: 'system', text: ev.text ? `Title shown: ${ev.text}.` : 'No title shown.' }] : [];
    case 'title_fail': return ev.id === me ? [{ ch: 'error', text: 'You have not earned that title.' }] : [];
    case 'recall_start': return ev.id === me ? [{ ch: 'system', text: 'Lantern Recall: hold still for 10 seconds.' }] : [];
    case 'recall_stop': return ev.id === me ? [{ ch: 'error', text: 'Lantern Recall broken.' }] : [];
    case 'recall': return ev.id === me ? [{ ch: 'system', text: 'You return to your lantern.' }] : [];
    case 'recall_fail': return ev.id === me ? [{ ch: 'error', text: { locked: 'Lantern Recall comes at Standing 5.', used: 'Lantern Recall is used for today.', indoors: 'Lantern Recall works only outdoors.', no_lantern: 'Your lantern is not outdoors.', combat: 'Not in a fight.', busy: 'You are busy.', dead: 'Not while dead.' }[ev.reason] || 'Lantern Recall cannot start now.' }] : [];
    case 'loot': {
      if (ev.id !== me) return [];
      const out = [];
      if (ev.gold) out.push({ ch: 'loot', text: `You loot ${ev.gold} gold.` });
      for (const it of ev.pending || []) out.push({ ch: 'error', text: `No room for ${it.name || (itemInfo(it.item) || {}).name || it.item}${it.qty > 1 ? ` x${it.qty}` : ''}: it waits in your bags window (Take).` });
      for (const it of ev.items || []) out.push({ ch: 'loot', text: `You receive: ${it.name || (itemInfo(it.item) || {}).name || it.item}${it.qty > 1 ? ` x${it.qty}` : ''}.` });
      return out;
    }
    case 'quest': {
      if (ev.id !== me) return [];
      const q = ev.questName || (questInfo(ev.quest) || {}).name || ev.quest;
      if (ev.kind === 'accept') return [{ ch: 'system', text: `Quest accepted: ${q}` }];
      if (ev.kind === 'progress') return [{ ch: 'system', text: `${ev.objectiveText || q}: ${ev.cur}/${ev.need}${ev.by ? ` (${ev.by}'s ${ev.byWhat === 'use' ? 'help' : 'kill'} counts for you)` : ''}` }];
      if (ev.kind === 'complete') return [{ ch: 'system', text: `${q} (Complete)` }];
      if (ev.kind === 'turnin') return [{ ch: 'system', text: `Quest done: ${q}` }];
      if (ev.kind === 'abandon') return [{ ch: 'system', text: `Quest abandoned: ${q}` }];
      return [];
    }
    // a secret cache (landscape pass): its name and its line of story
    case 'secret_found': return ev.id === me ? [{ ch: 'loot', text: `Secret found: ${ev.name || 'a hidden cache'}!` }, ...(ev.text ? [{ ch: 'system', text: ev.text }] : [])] : [];
    case 'lantern': return ev.id === me ? [{ ch: 'system', text: `${ev.name ? `${ev.name}: the` : 'The'} lantern knows your name now. You will wake here.` }] : [];
    // world life: coming back rested, the Downs at night, the end of a story chain
    case 'rest': return ev.id === me && ev.gained > 0 ? [{ ch: 'xp', text: `You feel rested. Your next kills give double experience (${Math.round(ev.banked).toLocaleString('en-US')} bonus banked).` }] : [];
    case 'world_event': return ev.text ? [{ ch: 'system', text: ev.text }] : [];
    // a foe's emote (src/sim/ai.js: a foe that runs away in fear), shown to the heroes it was fighting
    case 'mob_emote': return ev.text && (!ev.to || ev.to.includes(me)) ? [{ ch: 'combat', text: ev.text }] : [];
    case 'story': return ev.id === me ? [{ ch: 'system', text: `Story complete: ${ev.title}.` }] : [];
    case 'loot_lost': return ev.id === me ? [{ ch: 'error', text: `Your waiting loot was full: ${(itemInfo(ev.item) || {}).name || ev.item} was lost.` }] : [];
    // wave 10 draid: the raid's lockout, the Fair Purse, Lot Tickets, the toll and the pen (src/sim/raid.js; words are DRAFTS)
    case 'raid_loot':
      if (ev.id !== me) return [];
      if (ev.kind === 'alone') return [{ ch: 'system', text: 'The fair does not pay a lone bidder: gold only. Bring at least one friend.' }];
      if (ev.kind === 'locked') return [{ ch: 'system', text: 'Already paid this week: gold only. The lots come round again on Monday.' }];
      return [];
    case 'raid_purse': return ev.id === me ? [{ ch: 'loot', text: `The Fair Purse: ${ev.gold} gold, ${ev.glyphs.length} letters and a Lot Ticket. It fills again on Monday.` }] : [];
    case 'raid_ticket': return ev.id === me ? [{ ch: 'loot', text: `Mother Tally would be proud: your ticket is now ${(itemInfo(ev.item) || {}).name || ev.item}.` }] : [];
    case 'raid_toll': return ev.inside > 0 && ev.heroes > 1 ? [{ ch: 'combat', text: `The toll is paid, shared ${ev.inside} ways.` }] : ev.heroes > 1 ? [{ ch: 'combat', text: 'Nobody paid the toll, and everyone pays for it.' }] : [];
    case 'raid_pen': return ev.kind === 'penned' ? [{ ch: 'combat', text: `Old Shep drives ${who(ev.hero)} into the pen. Break the hurdle!` }] : ev.kind === 'broken' ? [{ ch: 'combat', text: 'The hurdle breaks.' }] : [];
    default: return [];
  }
}
