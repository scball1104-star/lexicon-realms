// Skill tags (Peyton 2026-12-18): every skill says in brackets whether it is an Attack or a Spell, by the same rule combat
// uses to roll a miss or a resist (src/sim/combat.js attackKind), and the training range says what level each is learned at.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { classSkills, isPassive } from '../../src/ui/range_build.js';
import { skillKind, abilityTooltip, setGameData, resetGameData, setAbilityContent } from '../../src/ui/gamedata.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const content = buildContent();
const CLASSES = Object.keys(content.builds2.classes);

export const tests = [
  {
    name: 'skilltags: every class skill is an Attack, a Spell or a Passive, physical = Attack as in combat',
    fn() {
      for (const cls of CLASSES) {
        const all = classSkills(content, cls);
        assert(all.length > 10, `${cls} has skills`);
        for (const a of all) {
          const k = skillKind(a);
          if (isPassive(a)) eq(k, 'Passive', a.id);
          else eq(k, (a.school || 'physical') === 'physical' ? 'Attack' : 'Spell', a.id);
          assert(Number.isInteger(a.learnLevel) && a.learnLevel >= 1 && a.learnLevel <= 50, `${a.id} has a learn level`);
        }
      }
      eq(skillKind(content.abilities.warden_strike), 'Attack', 'Strike');
      eq(skillKind(content.abilities.mender_kindle), 'Spell', 'Kindle');
    },
  },
  {
    name: 'skilltags: the in-game tooltip title carries the tag in brackets',
    fn() {
      resetGameData(); setGameData({ classes: content.classes, abilities: content.abilities, talents: content.talents }); setAbilityContent(content.abilities, content.mobAbilities);
      const t = abilityTooltip(content.abilities.mender_kindle, 20, 'mana');
      eq(t.title, 'Kindle (Spell)', 'Kindle tooltip');
      eq(abilityTooltip(content.abilities.warden_strike, 20, 'resolve').title, 'Strike (Attack)', 'Strike tooltip');
    },
  },
  {
    name: 'skilltags: the range skill rows show the tag and "Learned at level"',
    fn() {
      const src = fs.readFileSync(path.join(ROOT, 'src/ui/range_ui.js'), 'utf8');
      assert(/skillKind\(a\)/.test(src) && /Learned at level \$\{a\.learnLevel/.test(src), 'range skill row has the tag and the level');
    },
  },
];
