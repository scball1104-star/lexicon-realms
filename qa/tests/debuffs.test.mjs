// BACKLOG 184 (partyfix): every debuff the game can put on a foe shows an icon that exists and says what it does.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { buildViewModel } from '../../src/core/viewmodel.js';
import { setAbilityContent } from '../../src/ui/gamedata.js';
import { debuffIcon, debuffText, debuffList, debuffStrip, CELL } from '../../src/ui/debuffs.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const C = buildContent(); setAbilityContent(C.abilities, C.mobAbilities);
const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')).frames;
const frames = new Set(['assets/ui/ui.json', ...['abilities16', 'abilities24', 'talents16', 'items16', 'prof16', 'mounts16', 'mounts24'].map((n) => `assets/icons/${n}.json`)].flatMap((f) => Object.keys(read(f))));
const g = { frame: (n) => (frames.has(n) ? [0, 0, 16, 16] : null), scrim() {}, iconIn() {}, outline() {}, num() {}, text() {}, rect() {} };

/** Every debuff in the content, plus the ones the sim's scripts make (read from their source). */
function all() {
  const out = new Map(), seen = new Set();
  (function walk(o) { if (!o || typeof o !== 'object' || seen.has(o)) return; seen.add(o); if (o.kind === 'debuff' && o.id) out.set(o.id, { id: o.id, icon: o.icon || o.id, name: o.name, kind: 'debuff', flags: o.flags }); Object.values(o).forEach(walk); })(C);
  for (const f of fs.readdirSync(path.join(ROOT, 'src/sim'))) for (const m of fs.readFileSync(path.join(ROOT, 'src/sim', f), 'utf8').matchAll(/id: '(\w+)', name: ['`]([^'`]+)['`], icon: '(\w+)', kind: 'debuff'[^\n]*?(?:flags: \[([^\]]*)\]|\n)/g))
    if (!out.has(m[1])) out.set(m[1], { id: m[1], icon: m[3], name: m[2], kind: 'debuff', flags: (m[4] || '').match(/\w+/g) || [] });
  return [...out.values()];
}

export const tests = [
  { name: 'debuffs: every one has an icon in the art and a plain effect line', fn() {
    const list = all(); assert(list.length > 90, `${list.length} debuffs found`);
    for (const a of list) { assert(frames.has(debuffIcon(g, a)), `${a.id}: no icon`); assert(debuffText(a).length > 8 && !/undefined|NaN/.test(debuffText(a)), `${a.id}: ${debuffText(a)}`); }
    const t = (id) => debuffText(list.find((a) => a.id === id));
    eq(t('warden_ember_sweep'), 'Burns: loses health over time.'); eq(t('boar_stun'), 'Cannot act.'); eq(t('chilled'), 'Moves slower.');
  } },
  { name: 'debuffs: yours first, buffs and hidden ones left out, the rest behind +n with their names', fn() {
    const mk = (i, o) => ({ id: `x${i}`, name: `N${i}`, kind: 'debuff', left: 5, stacks: 1, ...o });
    const auras = [mk(1), mk(2, { mine: true }), mk(3, { kind: 'buff' }), mk(4, { flags: ['hidden'] }), mk(5), mk(6), mk(7)];
    eq(debuffList(auras).map((a) => a.id).join(), 'x2,x1,x5,x6,x7');
    const R = []; debuffStrip(g, null, 0, 0, CELL * 3, auras, R);
    eq(R.length, 3, 'two icons and the rest'); eq(R[2].tip.body, 'N5, N6, N7'); assert(R.every((r) => r.rect.x + r.rect.w <= CELL * 3), 'inside its width');
    eq(debuffStrip(g, null, 0, 0, 90, [], []), 0, 'none: nothing drawn');
    const e = (id, auras) => ({ id, name: `P${id}`, kind: 'player', party: 1, hp: 1, hpMax: 1, auras, cd: {}, gcdUntil: 0, zone: 'z' });
    const a = buildViewModel({ tick: 100, entities: [e(3, []), e(4, [{ id: 'chilled', src: 3, until: 140 }])] }, 3).party[0].auras[0];
    eq(a.left, 2, 'a friend: seconds left'); eq(a.mine, true, 'and whose');
  } },
];
