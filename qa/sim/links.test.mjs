// Skill links (BACKLOG 199, src/sim/links.js, src/data/builds2_links.js, docs/design/SKILL_LINKS.md): the tags, the two
// passes, conversions that count, the tooltip line, the training range's breakdown, and that no hero in the game has one.
import { assert, eq, near } from './_fixtures.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { createRange, recompute, LINE_KINDS } from '../../src/sim/range.js';
import { skillTags, applyLinks, linkTooltip } from '../../src/sim/links.js';
import { applyPatch } from '../../src/sim/data.js';
import { LINK_ABILITIES } from '../../src/data/builds2_links.js';

const content = buildContent();
const CLASSES = ['warden', 'mender', 'scribe', 'wayfinder', 'inkblade'];
const links = (cls) => Object.values(LINK_ABILITIES).filter((a) => a.cls === cls).map((a) => a.id);
const range = (cls, passives = [], extra = {}) => createRange({ content, cls, passives, ...extra });
const eff = (R, id) => R.world.internals.data.ability(R.hero, id);
const D = (R) => R.world.internals.data;
const plain = (id) => content.builds2.abilities[id] || content.abilities[id];

export const tests = [
  {
    name: 'links: no pick, signature or trainer offers a link, and no named build has one (no live number moves)',
    fn() {
      const offered = new Set();
      for (const ps of Object.values(content.builds2.skillPicks)) for (const p of ps) for (const o of p.options) offered.add(o);
      for (const c of Object.values(content.builds2.classes)) for (const s of c.signatures) offered.add(s.id);
      for (const id of Object.keys(LINK_ABILITIES)) { assert(!offered.has(id), `${id} is offered`); assert(content.builds2.abilities[id], `${id} joined`); }
      for (const cls of CLASSES) for (const b of content.builds2.classes[cls].builds) {
        const R = range(cls, undefined, { build: b.id });
        const info = D(R).talentInfo(R.hero);
        for (const id of R.skills()) eff(R, id);
        eq(info.links.length, 0, `${b.id} links`);
        eq(Object.keys(info.linked).length, 0, `${b.id} linked`);
      }
    },
  },
  {
    name: 'links: tags read the skill as talents leave it; Pure Light and Storm Arrows count as conversions',
    fn() {
      const t = skillTags(plain('warden_sweeping_blow'));
      for (const x of ['hit', 'area', 'dot', 'school:physical']) assert(t.has(x), x);
      assert(skillTags(plain('mender_kindle')).has('cast'));
      assert(skillTags(plain('inkblade_inkstep')).has('move'));
      assert(skillTags(plain('scribe_full_stop')).has('control'));
      eq(skillTags(plain('warden_slag_brand')).size, 0, 'a passive has no tags');
      assert(skillTags(plain('warden_strike'), { scripts: new Set(['all_light']), mods: [] }).has('school:light'), 'Pure Light');
      const storm = { scripts: new Set(), mods: [{ stat: 'stormShots', add: 1, ability: ['wayfinder_volley'] }], ability: 'wayfinder_volley' };
      assert(skillTags(plain('wayfinder_volley'), storm).has('school:nature'), 'Storm Arrows');
      assert(!skillTags(plain('wayfinder_volley'), { ...storm, ability: 'wayfinder_aimed_shot' }).has('school:nature'), 'only the listed shots');
    },
  },
  {
    name: 'links: two passes: an added effect is seen by the scaling links; a link never sets; a missing mult counts as 1',
    fn() {
      const a = JSON.parse(JSON.stringify(plain('scribe_exclamation')));
      const L = [LINK_ABILITIES.scribe_link_heavy_hand, LINK_ABILITIES.scribe_link_blotting].flatMap((x) => x.passive.links.map((l) => ({ ...l, src: x.id })));
      assert(!skillTags(a).has('control'), 'no slow before');
      const made = applyLinks(a, L, null, applyPatch);
      eq(made.map((p) => p.link).join(','), 'blotting,heavy_hand', 'adds first, then scales');
      assert(made.every((p) => !('set' in p)), 'never a set');
      const hit = a.effects.find((f) => f.type === 'damage');
      near(hit.mult, 1.1, 1e-9, 'Heavy Hand on a hit with no mult');
      assert(a.effects.some((f) => f.aura && f.aura.id === 'link_blotted' && f.to === hit.to), 'the slow is aimed like the hit');
      const b = JSON.parse(JSON.stringify(plain('scribe_exclamation')));
      eq(applyLinks(b, L.filter((l) => l.id === 'heavy_hand'), null, applyPatch).length, 0, 'Heavy Hand alone does not reach Exclamation');
    },
  },
  {
    name: 'links: every link changes at least one skill of its class in the range, and only skills it names',
    fn() {
      const pairs = { wayfinder_link_thornbite: { build: 'stormcaller' }, warden_link_banked_coals: { passives: ['warden_link_forge_temper'] }, warden_link_long_burn: { passives: ['warden_slag_brand'] } };
      for (const cls of CLASSES) for (const id of links(cls)) {
        const ab = LINK_ABILITIES[id];
        const p = pairs[id] || {};
        const R = range(cls, [...(p.passives || []), id], p.build ? { build: p.build, passives: [...(p.passives || []), id] } : {});
        const Rb = range(cls, p.passives || [], p.build ? { build: p.build, passives: p.passives || [] } : {});
        const changed = R.skills().filter((s) => JSON.stringify(eff(R, s)) !== JSON.stringify(eff(Rb, s)));
        assert(changed.length > 0, `${id} changes nothing`);
        if (ab.linkKind === 'link') eq(changed.join(','), D(R).linkTargets(Rb.hero, id).join(','), `${id}: linkTargets names what changes`);
      }
    },
  },
  {
    name: 'links: Warden: Banked Coals needs fire; Forge Temper brings it to Strike; Long Burn lengthens the coals; a real fight shows them',
    fn() {
      const R0 = range('warden', ['warden_link_banked_coals', 'warden_link_long_burn']);
      eq(D(R0).linkTargets(R0.hero, 'warden_link_banked_coals').length, 0, 'no fire hit of his own');
      eq(linkTooltip(D(R0), R0.hero, 'warden_link_banked_coals'), 'Works with none of your skills yet. With Forge Temper: Strike, Sweeping Blow, Anvil Drop, Gatewheel.');
      eq(linkTooltip(D(R0), R0.hero, 'warden_link_forge_temper'), 'Changes: Strike, Sweeping Blow, Anvil Drop, Gatewheel.');
      const R = range('warden', ['warden_link_forge_temper', 'warden_link_banked_coals', 'warden_link_long_burn'], { targets: { kind: 'one' } });
      eq(linkTooltip(D(R), R.hero, 'warden_link_banked_coals'), 'Works with: Strike, Sweeping Blow, Anvil Drop, Gatewheel.');
      const s = eff(R, 'warden_strike');
      eq(s.effects.find((f) => f.key === 'hit').school, 'fire');
      eq(s.effects.find((f) => f.key === 'link_banked_coals').aura.duration, 6, '4 s x 1.5');
      const ev = R.fight(12, ['warden_strike']);
      const fire = ev.filter((e) => e.type === 'damage' && e.ability === 'warden_strike' && e.school === 'fire');
      assert(fire.some((e) => !e.periodic), 'Strike hits with fire');
      assert(fire.some((e) => e.periodic), 'the coals tick');
      assert(!ev.some((e) => e.type === 'damage' && e.ability === 'warden_strike' && e.school === 'physical'), 'no steel Strike left');
    },
  },
  {
    name: 'links: Wayfinder: Thornbite reaches nothing alone and every shot with the Storm Arrows fork',
    fn() {
      const R = range('wayfinder');
      eq(linkTooltip(D(R), R.hero, 'wayfinder_link_thornbite'), 'Works with none of your skills yet. With Storm Arrows: Quick Shot, Pinning Shot, Aimed Shot, Volley, Hush Arrow, Scatter Shot.');
      const S = range('wayfinder', ['wayfinder_link_thornbite'], { build: 'stormcaller', passives: ['wayfinder_link_thornbite'] });
      assert(D(S).linkTargets(S.hero, 'wayfinder_link_thornbite').includes('wayfinder_quick_shot'));
    },
  },
  {
    name: 'links: the training range: every link hit recomputes from its lines, nothing unattributed, a link line names its passive',
    fn() {
      for (const cls of CLASSES) {
        const extra = cls === 'wayfinder' ? { build: 'stormcaller', passives: links(cls) } : {};
        const R = range(cls, links(cls), { targets: { kind: 'pack' }, seed: 5, ...extra });
        const sk = R.skills();
        let k = 0;
        R.fight(25, () => { for (let j = 0; j < sk.length; j++) { const s = sk[k++ % sk.length]; if (R.canUse(s)) return s; } return null; });
        const hits = R.hits();
        assert(hits.length > 10, `${cls}: ${hits.length} hits`);
        for (const h of hits) {
          near(recompute(h.lines), h.dealt, 1e-6, `${cls} ${h.skill}`);
          eq(h.unattributed, 0, `${cls} ${h.skill}: ${JSON.stringify(h.lines.filter((l) => l.kind === 'unattributed'))}`);
          for (const l of h.lines) assert(LINE_KINDS.includes(l.kind), l.kind);
        }
        const named = new Set(hits.flatMap((h) => h.lines.map((l) => l.source && l.source.id)).filter(Boolean));
        if (cls === 'scribe') assert(named.has('scribe_link_heavy_hand'), `scribe: Heavy Hand named in a line (${[...named]})`);
        if (cls === 'mender') assert(named.has('mender_link_searing_word') || !hits.some((h) => h.skill === 'mender_brand'), 'mender: Searing Word named');
      }
    },
  },
];
