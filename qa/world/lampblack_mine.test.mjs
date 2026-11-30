// The Lampblack Mine (cap 45, stage 3, 2026-11-29; D:/LQOnline/stage3/BRIEF_cap45_lampfall.md section 2, decision 11):
// the cave's map and door, its look data (oil pools near black, not violet; a light that lets the back wall read), the
// Wick-Eater's fight played in the sim (it drinks a cage every 20 s and mends; a broken cage stays lit and cannot be
// drunk; snuff rings cleared by lamplight, else a modest burst, lighter alone; a reset fills the cages again), the
// soot-blots' split, the drops, and the bots: a party of four at the cap keeps the boss over the 60 s floor, every class
// alone clears it (a time tax, not a wall). Sim only, on a cap 45 copy (qa/world/_cap45.mjs; the cap itself is s3sys's).
import { assert, eq, content } from './_harness.mjs';
import { content45, run, noDash } from './_cap45.mjs';
import { createWorld } from '../../src/sim/index.js';
import { ZONES } from '../../src/data/maps/index.js';
import { LB_LAMP_BOSSES, LB_NAMED_BAND, WICK } from '../../src/data/lampblack_mine.js';
import { ROOMS, CAGES, BOSS_AT, ARRIVAL } from '../../tools/maps/zone_lampblack_mine.mjs';
import { MINE_DOOR } from '../../tools/maps/zone_lampfall.mjs';
import { clearRun } from '../sim/dungeon_bot.mjs';
import { partyRun, partyOk, PARTY4, BOSS_SEC } from '../sim/party_bot.mjs';

const BOT = () => ({ ...content45(), spawns: [], nightSpawns: [] });
let botC = null;
const botContent = () => botC || (botC = BOT());

function inMine(seed = 5, cls = 'warden', level = 44, n = 1) {
  const w = createWorld({ seed, content: botContent(), day: 1 });
  const ids = [];
  for (let i = 0; i < n; i++) ids.push(w.addPlayer({ name: `H${i}`, cls: i ? 'mender' : cls, level }));
  const p = w.get(ids[0]);
  const zid = w.internals.dungeons.enter(p, 'lampblack_mine');
  for (const id of ids) { const h = w.get(id); h.zone = zid; h.x = BOSS_AT[0] * 256 + 128; h.y = (BOSS_AT[1] + 4) * 256; }
  run(w, 3);
  const boss = w.state.ents.find((m) => m.zone === zid && m.template === 'lb_wick_eater');
  const cages = w.state.ents.filter((m) => m.zone === zid && m.template === 'lb_lamp_cage');
  return { w, ids, p, zid, boss, cages, LP: w.internals.lamps };
}

export const tests = [
  {
    name: 'the Lampblack Mine: a cave of levels 42 to 44, the Adit Foot (no foes), the Scrapings, the Vat Chamber with the Wick-Eater and four cages of stolen lamps; its adit at Scraper`s Cut; black oil, not violet ink',
    fn() {
      const C = content(), D = C.dungeons.lampblack_mine, Z = ZONES.lampblack_mine;
      eq(D.kind, 'cave'); eq(D.levels.join(), '42,44'); eq(D.bosses.join(), 'lb_wick_eater'); eq(D.last, 'lb_wick_eater');
      eq(D.door.zone, 'lampfall'); eq(`${D.door.x},${D.door.y}`, `${MINE_DOOR.x},${MINE_DOOR.y}`); eq(D.door.minLevel, 40); eq(D.door.mouth, false, 'lampfall3d.js draws the adit');
      for (const r of ROOMS) assert(Z.areas.some((a) => a.id === r.id), `room ${r.id}`);
      const foot = ROOMS.find((r) => r.id === 'lb_adit_foot');
      eq(Z.spawns.filter((s) => s.x >= foot.x && s.x < foot.x + foot.w && s.y >= foot.y && s.y < foot.y + foot.h).length, 0, 'no foes at the Adit Foot (the way out is behind it)');
      const vat = ROOMS.find((r) => r.id === 'lb_vat_chamber');
      const b = Z.spawns.find((s) => s.mob === 'lb_wick_eater');
      assert(b.x >= vat.x && b.x < vat.x + vat.w && b.y >= vat.y && b.y < vat.y + vat.h, 'the boss in the Vat Chamber');
      eq(Z.spawns.filter((s) => s.mob === 'lb_lamp_cage').length, 4, 'four cages');
      for (const [x, y] of CAGES) assert(Z.decor.some((d) => d.t === 'lf_cage' && d.x === x && d.y === y && d.fight), `a cage drawn at ${x},${y}`);
      assert(Z.decor.some((d) => d.t === 'lf_vat') && Z.decor.filter((d) => d.t === 'lf_rack').length >= 6, 'the vat and the racks');
      assert(Z.decor.filter((d) => d.t === 'lf_cage_lit' && d.wall).length >= 2, 'lit cages on the back wall (the mock`s dark back wall)');
      eq(Z.legend['~'], 'x1_peat', 'the pools are black ground, not the violet ink nor pale water');
      assert(parseInt(Z.palette.x1_peat.slice(1, 3), 16) < 0x20, 'near black oil');
      assert(Z.collision.some((r) => r.includes('~')), 'the pools still block');
      assert(Z.under3d && Z.under3d.hemiK >= 1, 'a little more fill than a plain cave');
      eq(`${Z.arrival}`, `${ARRIVAL}`);
      assert(noDash(D.flavour) && noDash(C.mobs.lb_wick_eater.card) && noDash(C.mobs.lb_wick_eater.deathLine), 'no dashes');
    },
  },
  {
    name: 'the Wick-Eater: drinks a cage every 20 s and mends 4% (that corner goes dark); a broken cage stays lit and is never drunk; a reset fills them again; frenzy at 300 s',
    fn() {
      const C = content();
      eq(C.mobs.lb_wick_eater.fight.frenzy.after, 300, 'frenzy at 300 s');
      eq(LB_LAMP_BOSSES.lb_wick_eater.drinkEvery, 20); eq(LB_LAMP_BOSSES.lb_wick_eater.mend, 0.04);
      const { w, ids, p, zid, boss, cages, LP } = inMine();
      eq(cages.length, 4);
      // break one cage first: its lamps are freed
      const broken = cages[0];
      broken.tagger = ids[0]; w.internals.combat.kill(broken, p);
      boss.tagger = ids[0]; w.internals.ai.engage(boss, p, false);
      boss.hp = Math.round(boss.hpMax * 0.6);
      const hp0 = boss.hp;
      let drinks = 0;
      for (let i = 0; i < 20 * 21; i++) { for (const ev of w.step()) if (ev.type === 'boss_mech' && ev.kind === 'drink') drinks++; if (p.hp < p.hpMax * 0.5) p.hp = p.hpMax; }
      eq(drinks, 1, 'one drink in 21 s');
      const drunk = cages.filter((c) => c.lampDrunk);
      eq(drunk.length, 1, 'one cage drunk');
      assert(!broken.lampDrunk, 'never the broken one');
      assert(boss.hp > hp0 - boss.hpMax * 0.2, 'it mended (and took little)');
      const v = LP.view(zid);
      eq(v.cages.filter((c) => c.lit).length, 3, 'three corners lit (two full, one freed)');
      eq(v.cages.filter((c) => c.freed).length, 1, 'one freed');
      // a reset: out of the fight, the cages fill again
      w.internals.ai.reset(boss);
      run(w, 5);
      eq(cages.filter((c) => c.lampDrunk).length, 0, 'the reset fills the cages');
    },
  },
  {
    name: 'the Wick-Eater`s snuff: a ring of dark under a hero; lamplight (a lit corner) clears it; in the dark it bursts, lighter for a hero alone (a time tax, never a one-shot)',
    fn() {
      const { w, ids, p, zid, boss, cages } = inMine(6);
      const def = LB_LAMP_BOSSES.lb_wick_eater;
      boss.tagger = ids[0]; w.internals.ai.engage(boss, p, false);
      // step out of the light (far from every cage) and wait for the mark
      p.x = BOSS_AT[0] * 256 + 128; p.y = (BOSS_AT[1] + 1) * 256;
      let marked = false, burst = 0, bursts = [];
      for (let i = 0; i < 20 * (def.snuff.first + def.snuff.burst + 2); i++) {
        for (const ev of w.step()) {
          if (ev.type === 'boss_mech' && ev.kind === 'snuff' && ev.target === ids[0]) marked = true;
          if (ev.type === 'damage' && ev.ability === 'lb_snuff' && ev.dst === ids[0]) { burst += ev.amount; bursts.push(ev.amount); }
        }
        p.hp = p.hpMax;
      }
      assert(marked, 'snuffed');
      const swing = (boss.mob && boss.mob.damage) || content().mobs.lb_wick_eater.damage;
      assert(burst > 0 && Math.max(...bursts) < p.hpMax * 0.35, `it bit, never a one-shot (${Math.max(...bursts)} of ${p.hpMax})`);
      void swing;
      // the light: a hero beside a lit cage is cleared at once
      const { w: w2, ids: i2, p: p2, boss: b2, cages: c2 } = inMine(7);
      b2.tagger = i2[0]; w2.internals.ai.engage(b2, p2, false);
      let cleared = false;
      for (let i = 0; i < 20 * (def.snuff.first + 2); i++) {
        for (const ev of w2.step()) {
          if (ev.type === 'boss_mech' && ev.kind === 'snuff' && ev.target === i2[0]) { p2.x = c2[0].x + 256; p2.y = c2[0].y; }
          if (ev.type === 'boss_mech' && ev.kind === 'snuff_clear' && ev.target === i2[0]) cleared = true;
        }
        p2.hp = p2.hpMax;
      }
      assert(cleared, 'cleared in the light');
      void zid; void cages;
    },
  },
  {
    name: 'soot-blots split once when they die (two soot-drops, a third of the health, they do not split again)',
    fn() {
      const { w, ids, p, zid } = inMine(8);
      const blot = w.state.ents.find((m) => m.zone === zid && m.template === 'lb_soot_blot');
      blot.tagger = ids[0]; w.internals.combat.kill(blot, p); run(w, 3);
      const drops = w.state.ents.filter((m) => m.zone === zid && m.template === 'lb_soot_drop' && !m.dead);
      eq(drops.length, 2, 'two drops');
      assert(drops.every((d) => d.hpMax < blot.hpMax * 0.5), 'small');
      for (const d of drops) { d.tagger = ids[0]; w.internals.combat.kill(d, p); }
      run(w, 3);
      eq(w.state.ents.filter((m) => m.zone === zid && m.template === 'lb_soot_drop' && !m.dead).length, 0, 'no further split');
    },
  },
  {
    name: 'the mine`s drops: six rares at ilvl 44 from the Wick-Eater, a magic chest at 44, a daily chest (55 minutes of XP, ilvl 45), 8% named magic ilvl 43 from the way in; no legendary in this stage',
    fn() {
      const C = content(), D = C.dungeons.lampblack_mine;
      eq(D.drops.lb_wick_eater.length, 6);
      for (const id of D.drops.lb_wick_eater) { const it = C.items[id]; assert(it && it.rarity === 'rare' && it.level === 44 && noDash(it.name), id); }
      eq(D.chest.ilvl, 44); eq(D.daily.xpMinutes, 55); eq(D.daily.ilvl, 45);
      assert(!D.legendary && !D.retold, 'no legendary roll');
      assert(C.dropRules.named.includes(LB_NAMED_BAND) && LB_NAMED_BAND.chance === 0.08 && LB_NAMED_BAND.zone === 'lampblack_mine');
      for (const id of LB_NAMED_BAND.items) eq(C.items[id].level, 43, id);
      eq(WICK.frenzyAfter, 300);
    },
  },
  ...[1, 2, 3].map((seed) => ({
    name: `the Lampblack Mine, party bot seed ${seed}: four heroes at the cap (45) clear it with no deaths and the Wick-Eater lasts ${BOSS_SEC[0]} to ${BOSS_SEC[1]} s`,
    fn() {
      const r = partyRun('lampblack_mine', { party: PARTY4, level: 45, seed, withContent: botContent() });
      assert(partyOk(r) && r.deaths === 0, `cleared=${r.cleared} deaths=${r.deaths} wipes=${r.wipes} bosses=${JSON.stringify(r.bosses)}`);
      const s = r.bosses.lb_wick_eater;
      assert(s >= BOSS_SEC[0] && s <= BOSS_SEC[1], `the Wick-Eater in ${s} s`);
    },
  })),
  ...[['warden', 'mender', 'scribe'], ['wayfinder', 'inkblade']].map((group) => ({
    name: `the Lampblack Mine, dungeon bot alone at 44 (${group.join(', ')}): each clears it with at most 2 deaths; the Wick-Eater 20 to 240 s (a time tax, not a wall)`,
    fn() {
      for (const cls of group) {
        const r = clearRun('lampblack_mine', cls, 44, { seed: 1, withContent: botContent() });
        assert(r.cleared && r.deaths <= 2, `${cls}: cleared=${r.cleared} deaths=${r.deaths} minutes=${r.minutes}`);
        const s = r.bosses.lb_wick_eater;
        assert(s >= 20 && s <= 240, `${cls}: the Wick-Eater in ${s} s`);
      }
    },
  })),
];
