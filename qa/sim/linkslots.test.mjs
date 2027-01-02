// Skill link slots, slice 1 (?links=1; src/data/link_slots.js, src/sim/builds2.js setLink, src/sim/data.js linksSlotted;
// D:/LQOnline/roadmap/done/skilllinks_report.md). The slot rules (20 and 40, a lantern, out of combat, the class's own
// links), the cache-key trap the report names, saves (old ones load unchanged; the flag off keeps a stored list and
// reads nothing), co-op (a host without the flag), and the HUD view the talents window draws.
import { assert, eq, duelWorld, ofType } from './_fixtures.mjs';
import { applyLinkSlots, SUGGESTED_LINKS, LINK_SLOT_LEVELS, linksOfClass, linkStrings, LINK_WORDS } from '../../src/data/link_slots.js';
import { BUILDS2 } from '../../src/data/builds2.js';
import { LINK_ABILITIES } from '../../src/data/builds2_links.js';

const LS = applyLinkSlots({}).linkSlots;
const fails = (ev, reason) => ofType(ev, 'b2_fail', (e) => !reason || e.reason === reason);
const cmd = (w, pid, c) => { w.enqueue(pid, c); return w.step(); };
const atLantern = (p) => { p.x = 5 * 256 + 128; p.y = 26 * 256 - 16; };          // the arena lantern at (5, 25)
function W({ cls = 'warden', level = 45, flag = true, build = null, known = ['warden_strike', 'warden_sweeping_blow', 'warden_slag_brand'] } = {}) {
  const d = duelWorld({ cls, level, x: 10, y: 15, learnAll: false, builds2: true, build, extra: flag ? { linkSlots: LS } : null });
  for (const k of known) if (d.C.data.abilities[k]) d.C.prog.learn(d.p, k);
  d.C.data.forget(d.p.id);
  return { ...d, w: d.world };
}
const schoolOf = (C, p, id) => C.data.ability(p, id).effects.find((f) => f.type === 'damage').school || C.data.ability(p, id).school;

export const tests = [
  {
    name: 'link slots: data: two slots at 20 and 40; every named build suggests one of its own class\'s links, or none (the Shieldwheel, the Spellbreaker and the Falconer: no link changes their skills within the gate); every word is a draft',
    fn() {
      eq(LINK_SLOT_LEVELS.join(','), '20,40');
      let n = 0;
      for (const [cls, cd] of Object.entries(BUILDS2)) for (const b of cd.builds) {
        const id = SUGGESTED_LINKS[b.id];
        assert(b.id in SUGGESTED_LINKS, `${b.id}: listed`);
        if (['shieldwheel', 'spellbreaker', 'falconer'].includes(b.id)) eq(id, null, `${b.id}: none`);
        else assert(id && LINK_ABILITIES[id] && LINK_ABILITIES[id].cls === cls, `${b.id}: suggested ${id}`);
        n++;
      }
      eq(n, 16, 'sixteen named builds');
      eq(Object.values(LS.byClass).reduce((k, a) => k + a.length, 0), Object.keys(LINK_ABILITIES).length, 'every link of the 12/17 data (13: three a class, two for the Wayfinder and the Inkblade)');
      eq(linksOfClass('warden').length, 3);
      assert(LINK_WORDS.draft === true, 'marked draft');
      for (const [k, v] of linkStrings()) { assert(typeof v === 'string' && v.length, k); assert(!v.includes('\u2014'), `${k}: no em dash`); }
    },
  },
  {
    name: 'link slots: the cache key covers build.links (the report\'s trap): a slot changed with no forget() shows the new skill at once',
    fn() {
      const { w, p, C } = W();
      eq(schoolOf(C, p, 'warden_strike'), 'physical', 'steel before');
      p.build.links = ['warden_link_forge_temper', null];        // straight onto the build: no command, no forget()
      eq(schoolOf(C, p, 'warden_strike'), 'fire', 'Forge Temper turns Strike to fire at once');
      p.build.links = [null, null];
      eq(schoolOf(C, p, 'warden_strike'), 'physical', 'and back');
      p.build.links = [null, 'warden_link_forge_temper'];        // the level 40 slot holds it too
      eq(schoolOf(C, p, 'warden_strike'), 'fire');
      p.level = 39;
      eq(schoolOf(C, p, 'warden_strike'), 'physical', 'a slot under its level does nothing');
      void w;
    },
  },
  {
    name: 'link slots: b2_link rules: the level gates, a lantern, out of combat, the class\'s own links, a link moves between slots, Remove',
    fn() {
      const { w, p, pid, C } = W({ level: 19 });
      atLantern(p);
      eq(fails(cmd(w, pid, { t: 'b2_link', slot: 0, link: 'warden_link_banked_coals' }), 'level').length, 1, 'level 19: slot 1 shut');
      p.level = 20; C.data.forget(p.id);
      eq(fails(cmd(w, pid, { t: 'b2_link', slot: 1, link: 'warden_link_banked_coals' }), 'level').length, 1, 'level 20: slot 2 shut');
      eq(fails(cmd(w, pid, { t: 'b2_link', slot: 0, link: 'mender_link_quickened_verse' }), 'unknown').length, 1, 'another class\'s link');
      eq(fails(cmd(w, pid, { t: 'b2_link', slot: 0, link: 'warden_strike' }), 'unknown').length, 1, 'not a link');
      eq(fails(cmd(w, pid, { t: 'b2_link', slot: 2, link: 'warden_link_banked_coals' }), 'unknown').length, 1, 'no third slot');
      p.x = 10 * 256; p.y = 16 * 256 - 16;
      eq(fails(cmd(w, pid, { t: 'b2_link', slot: 0, link: 'warden_link_banked_coals' }), 'lantern').length, 1, 'away from a lantern');
      atLantern(p); p.inCombat = true;
      eq(fails(cmd(w, pid, { t: 'b2_link', slot: 0, link: 'warden_link_banked_coals' }), 'combat').length, 1, 'in combat');
      p.inCombat = false;
      const ev = cmd(w, pid, { t: 'b2_link', slot: 0, link: 'warden_link_banked_coals' });
      eq(ofType(ev, 'b2_link', (e) => e.slot === 0 && e.link === 'warden_link_banked_coals').length, 1, 'slotted');
      eq(JSON.stringify(p.build.links), JSON.stringify(['warden_link_banked_coals', null]));
      eq(fails(cmd(w, pid, { t: 'b2_link', slot: 0, link: 'warden_link_banked_coals' }), 'same').length, 1, 'already there');
      p.level = 40;
      cmd(w, pid, { t: 'b2_link', slot: 1, link: 'warden_link_banked_coals' });
      eq(JSON.stringify(p.build.links), JSON.stringify([null, 'warden_link_banked_coals']), 'moved to slot 2');
      cmd(w, pid, { t: 'b2_link', slot: 0, link: 'warden_link_forge_temper' });
      eq(C.data.linksSlotted(p).join(','), 'warden_link_forge_temper,warden_link_banked_coals', 'both in force');
      cmd(w, pid, { t: 'b2_link', slot: 1, link: null });
      eq(JSON.stringify(p.build.links), JSON.stringify(['warden_link_forge_temper', null]), 'Remove empties the slot');
    },
  },
  {
    name: 'link slots: the flag off: b2_link refused, a stored list kept byte for byte and never read; a hero who never slots one saves no field',
    fn() {
      const stored = ['warden_link_forge_temper', 'not_a_link'];
      const { w, p, pid, C } = W({ flag: false, build: { links: stored } });
      atLantern(p);
      eq(fails(cmd(w, pid, { t: 'b2_link', slot: 0, link: 'warden_link_banked_coals' }), 'off').length, 1, 'off');
      eq(schoolOf(C, p, 'warden_strike'), 'physical', 'not read');
      eq(C.data.talentInfo(p).links.length, 0);
      eq(JSON.stringify(C.b2.saveOf(p).links), JSON.stringify(stored), 'kept as stored, even an unknown id');
      const fresh = W({ flag: true });
      assert(!('links' in fresh.C.b2.saveOf(fresh.p)), 'flag on, nothing slotted: no field (an old save loads and saves unchanged)');
      const old = W({ flag: false });
      assert(!('links' in old.C.b2.saveOf(old.p)), 'flag off: no field');
    },
  },
  {
    name: 'link slots: save round trip; an unknown or another class\'s id from a save is dropped on load with the flag on',
    fn() {
      const a = W();
      atLantern(a.p);
      cmd(a.w, a.pid, { t: 'b2_link', slot: 0, link: 'warden_link_forge_temper' });
      const save = a.C.b2.saveOf(a.p);
      const b = W({ build: save });
      eq(JSON.stringify(b.p.build.links), JSON.stringify(['warden_link_forge_temper', null]));
      eq(schoolOf(b.C, b.p, 'warden_strike'), 'fire', 'in force after the load');
      const c = W({ build: { links: ['mender_link_quickened_verse', 'warden_link_long_burn', 'x'] } });
      eq(JSON.stringify(c.p.build.links), JSON.stringify([null, 'warden_link_long_burn']), 'cleaned');
    },
  },
  {
    name: 'link slots: co-op: a host without the flag spawns a guest with links cleanly (plays without, keeps them); a host with the flag runs them',
    fn() {
      const guest = { name: 'Gus', cls: 'warden', level: 45, zone: 'arena', x: 12, y: 15, gearMode: 'design', build: { links: ['warden_link_forge_temper', null] } };
      for (const flag of [false, true]) {
        const host = W({ flag });
        const gid = host.w.addPlayer(JSON.parse(JSON.stringify(guest)));
        const g = host.w.get(gid);
        host.C.prog.learn(g, 'warden_strike');
        for (let i = 0; i < 5; i++) host.w.step();
        eq(schoolOf(host.C, g, 'warden_strike'), flag ? 'fire' : 'physical', `host flag ${flag}`);
        eq(JSON.stringify(host.C.b2.saveOf(g).links), JSON.stringify(['warden_link_forge_temper', null]), 'the guest\'s save keeps them');
        const hud = host.w.snapshot().hud[gid];
        eq('links' in hud.builds2, flag, 'the HUD carries the slots only when the host has the flag');
      }
    },
  },
  {
    name: 'link slots: the HUD view: slots, open, the class\'s links, a "Works with" line per link and which skills each changed',
    fn() {
      const { w, p, pid, C } = W({ level: 45 });
      atLantern(p);
      cmd(w, pid, { t: 'b2_link', slot: 0, link: 'warden_link_forge_temper' });
      cmd(w, pid, { t: 'b2_link', slot: 1, link: 'warden_link_banked_coals' });
      const v = C.b2.linkView(p);
      eq(v.levels.join(','), '20,40'); eq(v.open.join(','), 'true,true');
      eq(v.options.join(','), linksOfClass('warden').join(','));
      assert(/^Changes: Strike, Sweeping Blow\.$/.test(v.lines.warden_link_forge_temper), v.lines.warden_link_forge_temper);
      assert(/^Works with: /.test(v.lines.warden_link_banked_coals), v.lines.warden_link_banked_coals);
      assert(v.works.warden_link_banked_coals.includes('warden_strike'), 'Banked Coals reaches Strike through Forge Temper');
      assert((v.changed.warden_strike || []).includes('warden_link_banked_coals'), 'Strike: changed by Banked Coals');
      eq(v.atLantern, true);
      const off = W({ flag: false });
      eq(off.C.b2.linkView(off.p), null, 'flag off: no view');
    },
  },
];
