// The debuffs on a foe (or a friend) under the target frame, the boss frame and beside the party frames (BACKLOG 184,
// partyfix). Until now the target frame drew an icon only when the old 8 px art had one named like the effect
// (st8_stun); nothing else on any class's list matches, so burns, bleeds and slows showed nothing.
//
//   debuffList(auras)                           visible debuffs, yours first
//   debuffIcon(g, a) -> frame name              its own ability's icon, else the status icon, else one by what it does
//   debuffText(a) -> 'Moves slower.'            what it does, in plain words (no numbers: talents and ranks change them)
//   debuffStrip(g, ctx, x, y, w, auras, regions, { time, rows })   draws the row; returns its height (0: none)
//   plateDebuffs(auras, isParty, me, tick, out)  foedebuffs: the party's debuffs on a foe, for the icons under its bar in
//                                               the 3D world (renderer3d drawPlates); returns how many did not fit
//   plateIconOf(g, a)  shareIcons(g)  sharedIcons()   the same art as the target frame; ui.js shares its gfx
import * as B2 from '../data/builds2.js';
import * as POWERS from '../data/legendary_powers.js';
import { TALENTS } from '../data/talents.js';
import { rawAbilities } from './gamedata.js';

export const CELL = 18, TIME_H = 10;
export const STRIP_H = CELL + TIME_H;

// every debuff the data defines, by id (read once, on the first debuff shown)
let defs = null;
function defOf(id) {
  if (!defs) {
    defs = new Map();
    const seen = new Set();
    const walk = (o) => { if (!o || typeof o !== 'object' || seen.has(o)) return; seen.add(o); if (o.kind === 'debuff' && o.id && !defs.has(o.id)) defs.set(o.id, o); for (const v of Object.values(o)) walk(v); };
    [...rawAbilities(), TALENTS, { ...B2 }, { ...POWERS }].forEach(walk);
  }
  return defs.get(id) || null;
}

// effects whose rule lives in a script, not in their own data. DRAFT words
const SPECIAL = {
  mender_spoken_for: 'Cannot take another Warding Word yet.',
  scribe_footnote: 'If it dies, a foe near it takes half an Inkbolt.',
  inkblade_marks: 'Ink marks wait here for the next finisher.',
  b2_redacted: 'Its armor plates and toughness do nothing.',
  wayfinder_hunt_mark: 'Hunt it again and a second foe near it is hit for half.',
  scribe_rewritten: 'Fights on the side of the hero who rewrote it.',
  lg_blot: 'Bleeds ink: loses health over time.',
  word_ash_burn: 'Burns: loses health over time.',
  realm_wading: 'Moves slower in the water.',
};
const FLAG_TEXT = [['stun', 'Cannot act.'], ['incap', 'Cannot act until it is hurt.'], ['fear', 'Runs in fear.'], ['root', 'Cannot move.'], ['silence', 'Cannot cast.'],
  ['taunted', 'Must attack the hero who taunted it.']];
const isBleed = (d) => d.dispel === 'bleed', schoolOf = (d) => ((d.tick || []).find((t) => t.type === 'damage') || {}).school;

export function debuffText(a) {
  if (SPECIAL[a.id]) return SPECIAL[a.id];
  const d = defOf(a.id) || {}, flags = a.flags || d.flags || [], out = [];
  for (const [f, t] of FLAG_TEXT) if (flags.includes(f)) out.push(t);
  if ((d.tick || []).some((t) => t.type === 'damage')) {
    out.push(`${schoolOf(d) === 'fire' ? 'Burns' : isBleed(d) ? 'Bleeds' : d.dispel === 'poison' ? 'Poisoned' : 'Hurts'}: loses health over time.`);
  }
  for (const m of d.mods || []) {
    if (m.stat === 'damageDone' && m.mul < 1) out.push('Deals less damage.');
    else if (m.stat === 'damageTaken') out.push(`Takes more damage${m.selfOnly ? ' from the hero who marked it' : m.othersOnly ? ' from everyone else' : ''}.`);
    else if (m.stat === 'armorMul') out.push('Armor down: blows hurt it more.');
    else if (m.stat === 'attackSpeed' && m.mul < 1) out.push('Attacks slower.');
  }
  if (flags.includes('slow') || (d.mods || []).some((m) => m.stat === 'slow' || (m.stat === 'speed' && (m.mul < 1 || m.add < 0)))) out.push('Moves slower.');
  return out.join(' ') || 'A harmful effect.';
}

const CLASS_RE = /^(warden|mender|scribe|wayfinder|inkblade)_/;
/** A frame that exists: the effect's own icon, its class ability's icon, the status icon, else one by what it does. */
export function debuffIcon(g, a) {
  const ic = a.icon || a.id, cls = (CLASS_RE.exec(a.id) || [])[1];
  const own = [ic, cls && `${cls}_${ic}`, cls && `${cls}_${ic.replace(/^talent_/, '')}`, a.id, `icon_${ic}`, /warding_word|footnote/.test(ic) ? 'icon_quill' : null].find((n) => n && g.frame(n));
  if (own) return own;
  const d = defOf(a.id) || {}, flags = a.flags || d.flags || [], mod = (s) => (d.mods || []).some((m) => m.stat === s), s = schoolOf(d);
  return flags.includes('stun') || flags.includes('incap') ? 'icon_stun' : flags.includes('root') ? 'icon_key' : flags.includes('silence') ? 'icon_silence'
    : s === 'fire' ? 'icon_burn' : isBleed(d) ? 'icon_combo' : d.tick ? 'icon_poison' : flags.includes('slow') || mod('speed') || /slow/.test(ic) ? 'icon_chill'
      : mod('armorMul') ? 'icon_armor' : mod('damageDone') ? 'icon_blind' : mod('damageTaken') ? 'icon_sigil' : 'icon_nameless';
}

export function debuffList(auras) {
  const l = (auras || []).filter((a) => a.kind === 'debuff' && !(a.flags || []).includes('hidden') && (a.left == null || a.left > 0));
  return [...l.filter((a) => a.mine), ...l.filter((a) => !a.mine)];
}
const clock = (s) => (s >= 60 ? `${Math.ceil(s / 60)}m` : String(Math.ceil(s)));

/** A row of 16 px icons in dark boxes (gold edge: yours; red: a friend's or a foe's), stacks in the corner, seconds under. */
export function debuffStrip(g, ctx, x, y, w, auras, regions, { time = true } = {}) {
  const list = debuffList(auras), fit = Math.max(1, Math.floor(w / CELL));
  if (!list.length) return 0;
  const show = list.length > fit ? list.slice(0, fit - 1) : list, rest = list.slice(show.length);
  const n = show.length + (rest.length ? 1 : 0), h = time ? STRIP_H : CELL;
  g.scrim(ctx, x, y, n * CELL, h, 190);
  show.forEach((a, i) => {
    const cx = x + i * CELL;
    g.iconIn(ctx, debuffIcon(g, a), cx + 1, y + 1, 16, 16);
    g.outline(ctx, cx, y, cx + CELL - 1, y + CELL - 1, a.mine ? '#f9d77a' : '#c0453a');
    if (a.stacks > 1) { g.num(ctx, String(a.stacks), cx + CELL - 1, y + CELL - 13, 'white', false, 'right'); }
    if (time && a.left != null) g.text(ctx, clock(a.left), cx + CELL / 2, y + CELL - 1, a.left <= 3 ? 'orange' : 'white', { align: 'center' });
    regions.push({ rect: { x: cx, y, w: CELL, h }, kind: 'aura', id: a.id,
      tip: { title: a.name || 'Debuff', titleColor: 'red', sub: `Debuff${a.mine ? ', yours' : ''}${a.stacks > 1 ? `, ${a.stacks} stacks` : ''}`, body: `${debuffText(a)}${a.left != null ? ` ${Math.ceil(a.left)} sec left.` : ''}` } });
  });
  if (rest.length) {
    const cx = x + show.length * CELL;
    g.text(ctx, `+${rest.length}`, cx + CELL / 2, y + 3, 'cream', { align: 'center' });
    regions.push({ rect: { x: cx, y, w: CELL, h }, kind: 'aura', id: 'more', tip: { title: `${rest.length} more`, titleColor: 'red', body: rest.map((a) => a.name).join(', ') } });
  }
  return h;
}

// ---- foedebuffs (2026-12-18): the debuffs you and your party put on a foe, small under its overhead bar in the 3D world.
// Only the party's own (not the foe's buffs, not a debuff another foe put on it), yours first, then in the order they
// went on; at most PLATE_MAX icons and a "+N". The renderer calls this every frame per plate: no allocation here.
export const PLATE_MAX = 3, PLATE_ICON = 10;
let sharedG = null;
/** ui.js hands over its gfx (the icon atlases) so the 3D renderer draws the same art as the target frame. */
export function shareIcons(g) { sharedG = g; }
export const sharedIcons = () => sharedG;

const plateShows = (a, tick) => a.kind === 'debuff' && !(a.flags && a.flags.includes('hidden')) && (a.until == null || a.until > tick);
/** Fills out (a reused array) with the debuffs to draw; isParty(id): you, a party mate or one of your party's pets. */
export function plateDebuffs(auras, isParty, me, tick, out, max = PLATE_MAX) {
  out.length = 0;
  let more = 0;
  if (!auras || !auras.length) return 0;
  for (let pass = 0; pass < 2; pass++) {
    for (const a of auras) {
      if (!plateShows(a, tick) || a.src == null) continue;
      if (pass === 0 ? a.src !== me : a.src === me || !isParty(a.src)) continue;
      if (out.length < max) out.push(a); else more++;
    }
  }
  return more;
}
/** 0..1 of its time left (1: no end). */
export const plateLeft = (a, tick) => (a.until == null || a.startTick == null || a.until <= a.startTick ? 1 : Math.max(0, Math.min(1, (a.until - tick) / (a.until - a.startTick))));
const plateIcons = new Map();
/** debuffIcon, remembered per effect (the plates ask every frame). */
export function plateIconOf(g, a) {
  const k = a.id + '|' + (a.icon || '');
  let n = plateIcons.get(k);
  if (n === undefined) { n = debuffIcon(g, a); plateIcons.set(k, n); }
  return n;
}
