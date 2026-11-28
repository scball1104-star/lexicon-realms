// Combat feel pass 2 (feel2 lane, 2026-11-28): the crit kick and stop, foe tells, death moments, the loot moment and
// their synth sounds. src/render3d/feel_recipes.js (the rules and MOMENTS), fx3d.js (when each plays), renderer3d.js (the
// camera), actors.js (the heavy glint), src/audio/synth_table.js + synth/render.js (the sounds). Render and sound only.
import { assert, eq } from './_helpers.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MOMENTS, FEEL, kickFor, motionScale, PHONE_KICK, KICK, KILL, tellName, deathName, lootLook, LOOT_ORDER, LOOT_COLOR, SNAP_LEAD, HEAVY_WINDUP, STOP, hitStopFor } from '../../src/render3d/feel_recipes.js';
import { RECIPES } from '../../src/render3d/fx_recipes.js';
import { TILE, SCHOOL_COLORS } from '../../src/render3d/fx_kit.js';
import { DROP_LOOK } from '../../src/data/dloot.js';
import { RARITY } from '../../src/data/items.js';
import { MOB_RULES } from '../../src/sim/mob_rules.js';
import { synthSoundsFor } from '../../src/audio/synth_table.js';
import { BANK_NAMES } from '../../src/audio/synth/render.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const TYPES = new Set(['burst', 'flash', 'ring', 'decal', 'stream', 'arc', 'beam', 'shield', 'projectile', 'light', 'screen', 'hitflash', 'spawn']);

export const tests = [
  {
    name: 'feel2: every moment recipe is well formed and none shadows an existing recipe name',
    fn() {
      const tiles = (t) => (Array.isArray(t) ? t : t ? [t] : []);
      const want = ['tell_heavy', 'tell_cast_elite', 'tell_cast_boss', 'tell_snap', 'death_foe', 'death_elite', 'death_boss',
        'loot_pop', 'loot_magic', 'loot_rare', 'loot_epic', 'loot_set', 'loot_legendary'];
      for (const k of want) assert(MOMENTS[k], `${k} exists`);
      eq(Object.keys(MOMENTS).length, want.length, 'no stray moments');
      for (const [name, r] of Object.entries(MOMENTS)) {
        assert(!RECIPES[name] && !FEEL[name], `${name} is a new name (the fx3d merge never overrides a recipe)`);
        assert(Array.isArray(r.layers) && r.layers.length >= 2, `${name} has layers`);
        for (const L of r.layers) {
          assert(TYPES.has(L.type), `${name}: layer type ${L.type}`);
          for (const t of tiles(L.tile)) assert(TILE[t] != null, `${name}: tile ${t}`);
          if (typeof L.color === 'string' && !L.color.startsWith('#')) assert(SCHOOL_COLORS.ink[L.color], `${name}: colour key ${L.color}`);
          if (L.type === 'hitflash') assert(L.mul <= 0.6, `${name}: a death flash never blows a body out to white`);
        }
      }
      // the old death puff stays for heroes and ?feel=0
      assert(RECIPES.death_burst && RECIPES.loot_sparkle, 'death_burst and loot_sparkle kept');
    },
  },
  {
    name: 'feel2: crits stop longer and kick harder than heavy blows; phones half, reduce motion and Off none',
    fn() {
      assert(STOP.crit > 0.09 && STOP.crit <= 0.12, 'a crit stops 90 to 120 ms');
      assert(hitStopFor(1, { crit: true }) > hitStopFor(2.2), 'a crit stops longer than the heaviest plain hit');
      const c = kickFor({ crit: true }), h = kickFor({ heavy: true }), n = kickFor({});
      assert(c.shake > h.shake && c.punch > h.punch, 'crit over heavy');
      eq(n.shake, 0); eq(n.punch, 0);
      assert(Math.abs(kickFor({ crit: true, size: 1.7 }).punch - KICK.punchCrit * 1.7) < 1e-9, 'bigger foes kick more');
      eq(kickFor({ crit: true, size: 9 }).punch, kickFor({ crit: true, size: 1.7 }).punch, 'clamped');
      eq(motionScale(false, false, false), 1, 'desktop: all of it');
      eq(motionScale(false, false, true), PHONE_KICK, 'phone: gentler');
      assert(PHONE_KICK > 0 && PHONE_KICK < 1, 'gentler, not off');
      eq(motionScale(true, false, false), 0, 'Settings Off');
      eq(motionScale(false, true, false), 0, 'reduce motion');
      eq(motionScale(false, true, true), 0, 'reduce motion on a phone');
      assert(KILL.stop > 0 && KILL.stop <= 0.08, 'a short kill stop');
      assert(KILL.shake.boss > KILL.shake.elite && KILL.shake.normal === 0, 'only elites and bosses kick on the kill');
    },
  },
  {
    name: 'feel2: tells (heavy for any foe, the big cast tell for elites and bosses only), fitted to the sim',
    fn() {
      eq(tellName('heavy', 'normal'), 'tell_heavy'); eq(tellName('heavy', 'boss'), 'tell_heavy');
      eq(tellName('cast', 'normal'), null, 'a plain caster keeps its charge glow'); eq(tellName('cast', 'weak'), null);
      eq(tellName('cast', 'elite'), 'tell_cast_elite'); eq(tellName('cast', 'boss'), 'tell_cast_boss');
      eq(tellName('swing', 'boss'), null, 'a plain swing keeps the gold glint only');
      eq(HEAVY_WINDUP, MOB_RULES.windup.heavy, 'the heavy tell lasts as long as the sim\'s heavy wind-up');
      assert(SNAP_LEAD > 0.15 && SNAP_LEAD < 0.5, 'the snap comes just before the cast lands');
      const fx = read('src', 'render3d', 'fx3d.js');
      assert(/ev\.type === 'windup' && ev\.kind === 'heavy'/.test(fx), 'fx3d plays the heavy tell on the sim windup event');
      assert(/windup_break' \|\| ev\.type === 'windup_miss'\) stopTell/.test(fx), 'and ends it when the blow is broken or misses');
      assert(/stopCast = \(id\) => \{[^\n]*stopTell\(id\)/.test(fx), 'a stopped cast (or a death) ends its tell');
      assert(/tells\.get\(id\) !== T/.test(fx), 'a cut cast never snaps');
      const act = read('src', 'render3d', 'actors.js');
      assert(/GLINT\.heavy/.test(act), 'a heavy blow\'s glint has its own warning colour');
    },
  },
  {
    name: 'feel2: death moments by rank, the loot look by the best piece (no second column), colours match the drop columns',
    fn() {
      eq(deathName('player', 'normal'), 'death_burst', 'a hero keeps the old puff');
      eq(deathName('mob', 'normal'), 'death_foe'); eq(deathName('mob', 'weak'), 'death_foe');
      eq(deathName('mob', 'elite'), 'death_elite'); eq(deathName('mob', 'normal', true), 'death_elite', 'a rare dies like an elite');
      eq(deathName('mob', 'boss'), 'death_boss');
      eq(lootLook([], 0), null, 'nothing dropped: nothing plays');
      eq(lootLook([], 12).name, 'loot_pop', 'coins only: the pop');
      eq(lootLook([{ item: 'boar_hide', qty: 1 }]).name, 'loot_pop', 'a plain item: the pop');
      eq(lootLook([{ item: 'a', inst: { rarity: 'magic' } }, { item: 'b' }]).name, 'loot_magic');
      eq(lootLook([{ item: 'a', inst: { rarity: 'magic' } }, { item: 'b', inst: { rarity: 'epic' } }, { item: 'c', inst: { rarity: 'rare' } }]).name, 'loot_epic', 'the best piece wins');
      eq(lootLook([{ item: 'a', inst: { rarity: 'mystery' } }]).name, 'loot_pop', 'an unknown rarity falls back to the pop');
      for (const r of LOOT_ORDER) assert(RARITY[r], `${r} is a real rarity`);
      for (const r of ['magic', 'rare', 'epic', 'set', 'legendary']) eq(LOOT_COLOR[r], DROP_LOOK.colors[r], `${r}: same colour as the delve column`);
      // the standing column is the drop list's (dloot3d.js): the moment adds none, and grows with the rarity
      for (const n of Object.keys(MOMENTS).filter((k) => k.startsWith('loot_'))) assert(!MOMENTS[n].layers.some((L) => L.type === 'beam'), `${n}: no second column`);
      const glintOf = (n) => MOMENTS[n].layers.filter((L) => L.tile === 'star').reduce((m, L) => Math.max(m, L.size), 0);
      const sparksOf = (n) => MOMENTS[n].layers.filter((L) => L.type === 'burst').reduce((m, L) => m + L.n, 0);
      assert(glintOf('loot_pop') <= glintOf('loot_magic'), 'pop <= magic glint');
      assert(glintOf('loot_magic') < glintOf('loot_rare') && glintOf('loot_rare') < glintOf('loot_epic') && glintOf('loot_epic') < glintOf('loot_legendary'), 'magic < rare < epic < legendary glint');
      assert(sparksOf('loot_pop') < sparksOf('loot_rare') && sparksOf('loot_rare') < sparksOf('loot_legendary'), 'more sparks for better pieces');
      const fx = read('src', 'render3d', 'fx3d.js');
      assert(/feel && ev\.from != null \? lootLook/.test(fx), 'only loot from a fallen foe gets the new look (crafts and catches keep the sparkle)');
      assert(/s\.killer === pid\) K\.kick\(KILL\.shake/.test(fx), 'the killing blow stops and kicks');
    },
  },
  {
    name: 'feel2: the camera kick goes through motionScale, without allocating in the frame',
    fn() {
      const r3 = read('src', 'render3d', 'renderer3d.js');
      assert(/prefers-reduced-motion: reduce/.test(r3), 'the system\'s reduce motion setting is read');
      assert(/motionScale\(view\.shake === false, motionQ \|\| !!\(rmq && rmq\.matches\), touchDev\)/.test(r3), 'Settings, reduce motion and phones scale the kick');
      assert(/const pu = mk \* fx3\.screen\.punch/.test(r3), 'the crit push is scaled too');
      const block = r3.slice(r3.indexOf('const mk = motionScale'), r3.indexOf('camera.updateMatrixWorld', r3.indexOf('const mk = motionScale')));
      assert(block.length > 0 && !/new |\{ [a-z]+:|\[[^\]]*\]\s*[;,)]/.test(block.replace(/\/\/[^\n]*/g, '')), 'no objects or arrays made in the kick block');
      const kit = read('src', 'render3d', 'fx_kit.js');
      assert(/screen\.punch \*= Math\.exp/.test(kit), 'the push decays in the kit');
    },
  },
  {
    name: 'feel2 sounds: a crit punch, tells at you, big kills, good drops; every name is in the bank; plain fights unchanged',
    fn() {
      const ME = 1;
      const ents = { 5: { kind: 'mob', template: 'gorse_boar', rank: 'normal' }, 6: { kind: 'mob', template: 'ink_wraith', rank: 'elite' },
        7: { kind: 'mob', template: 'x_boss', rank: 'boss' }, 8: { kind: 'mob', template: 'rare_old_greybark', rank: 'normal', rare: true } };
      const ctx = { me: ME, isPlayer: (id) => id === ME, ent: (id) => ents[id] || null, family: () => '' };
      const names = (ev) => synthSoundsFor(ev, ctx).map((s) => s.name);
      assert(names({ type: 'damage', src: ME, dst: 5, amount: 40, crit: true }).includes('feel:crit'), 'my crit punches');
      assert(!names({ type: 'damage', src: ME, dst: 5, amount: 40 }).includes('feel:crit'), 'a plain hit does not');
      assert(!names({ type: 'damage', src: 5, dst: ME, amount: 40, crit: true }).includes('feel:crit'), 'a foe\'s crit on me does not');
      eq(names({ type: 'windup', id: 5, target: ME, kind: 'heavy' }).join(), 'feel:tell', 'a heavy blow at me');
      eq(names({ type: 'windup', id: 5, target: ME, kind: 'swing' }).length, 0, 'a plain swing stays quiet');
      eq(names({ type: 'windup', id: 5, target: 99, kind: 'heavy' }).length, 0, 'at someone else: quiet');
      eq(names({ type: 'cast_start', src: 6, castTicks: 40 }).join(), 'feel:tell', 'an elite cast');
      eq(names({ type: 'cast_start', src: 7, castTicks: 40 }).join(), 'feel:tell_big', 'a boss cast');
      eq(names({ type: 'cast_start', src: 5, castTicks: 40 }).length, 0, 'a plain foe\'s cast stays quiet');
      eq(names({ type: 'cast_start', src: 7, castTicks: 0 }).length, 0, 'an instant stays quiet');
      eq(names({ type: 'death', id: 5, kind: 'mob', killer: ME }).join(), 'voice:boar:death', 'a plain kill: just its voice (as before)');
      assert(names({ type: 'death', id: 7, kind: 'mob', killer: ME }).includes('feel:kill_big'), 'a boss kill');
      assert(names({ type: 'death', id: 8, kind: 'mob', killer: ME }).includes('feel:kill'), 'a rare kill');
      assert(!names({ type: 'death', id: 6, kind: 'mob', killer: 99 }).includes('feel:kill'), 'someone else\'s kill');
      eq(names({ type: 'loot', id: ME, from: 5, gold: 3, items: [] }).length, 0, 'coins: the table\'s coin sound only');
      eq(names({ type: 'loot', id: ME, from: 5, items: [{ item: 'a', inst: { rarity: 'rare' } }] }).join(), 'feel:loot');
      eq(names({ type: 'loot', id: ME, from: 5, items: [{ item: 'a', inst: { rarity: 'legendary' } }] }).join(), 'feel:loot_best');
      eq(names({ type: 'loot', id: ME, from: null, items: [{ item: 'a', inst: { rarity: 'rare' } }] }).length, 0, 'a craft: quiet here');
      for (const ev of [{ type: 'damage', src: ME, dst: 5, amount: 4, crit: true }, { type: 'windup', id: 5, target: ME, kind: 'heavy' }, { type: 'cast_start', src: 7, castTicks: 40 },
        { type: 'death', id: 7, kind: 'mob', killer: ME }, { type: 'death', id: 6, kind: 'mob', killer: ME }, { type: 'loot', id: ME, from: 5, items: [{ item: 'a', inst: { rarity: 'set' } }] },
        { type: 'loot', id: ME, from: 5, items: [{ item: 'a', inst: { rarity: 'magic' } }] }]) {
        for (const s of synthSoundsFor(ev, ctx)) assert(BANK_NAMES.includes(s.name) || s.name.startsWith('voice:'), `${s.name} in the bank`);
      }
    },
  },
  {
    name: 'feel2: render and sound only (no sim file reads the pass)',
    fn() {
      const simDir = path.join(ROOT, 'src', 'sim');
      for (const f of fs.readdirSync(simDir).filter((n) => n.endsWith('.js'))) {
        const s = fs.readFileSync(path.join(simDir, f), 'utf8');
        assert(!/feel_recipes|fx3d|MOMENTS|motionScale/.test(s), `${f} does not touch feel2`);
      }
    },
  },
];
