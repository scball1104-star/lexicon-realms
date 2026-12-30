// RC measure (road to 1.0, Phase 5 step 1): one questing-bot run over one level band, with the per-level tallies the
// bots report needs (gold in and out by source, kills by foe kind, gear drops by rarity, glyphs, deaths with zone and
// tile). The bot is qa/bot/lib/bot.mjs unchanged: only commands a player could send.
//
//   node qa/rc/bandrun.mjs --cls warden --build shieldwheel --from 1 --to 20 --cap 450 --seed 1 --out D:/LQOnline/rc/runs
//
// --from 1: a new hero in its class's start realm, the real path (questbot.mjs runOne), its own gear (items mode).
// --from L > 1: a BAND START. A level L hero at the band's hub lantern, in DESIGN GEAR at its level (the builds2 gate's
//   gear: src/sim/stats.js gearMode 'design', designGear null = the hero's level, so the gear follows each level-up),
//   every non-bounty quest below level L marked done (the band's own quests, level L and up, stay open), two bags, and
//   50 x L gold. Builds 2 points and picks are spent by the bot itself through b2_pick / b2_suggest. No mount (the bot
//   never rides). The partial report is rewritten every 20 sim minutes so a killed run leaves its data.
// Prints BANDRUN_DONE: cls=<c> build=<b> from=<L> to=<L> reached=<L> min=<m> reason=<r> (machine-read sentinel).
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildContent } from '../../src/data/maps/index.js';
import { createWorld } from '../../src/sim/index.js';
import { createBot } from '../bot/lib/bot.mjs';
import { RB_QUEST_ORDER } from '../../src/data/rootbound.js';
import { SH_QUEST_ORDER } from '../../src/data/saffron.js';
import { NH_QUEST_ORDER } from '../../src/data/hollow.js';
import { REALMS2_ORDER } from '../../src/data/start_realms2.js';
import { ktQuestXp } from '../../src/data/terrace_quests.js';
import { questGold } from '../../src/data/band20.js';
const REALM_ORDER = { rootbound: RB_QUEST_ORDER, saffron: SH_QUEST_ORDER, hollow: NH_QUEST_ORDER, ...REALMS2_ORDER };

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i >= 0 ? process.argv[i + 1] : d; };
// the band hubs: the lantern beside the givers of the band's first quests (the quest table by level, 2026-12-01)
export const HUBS = {
  20: { zone: 'larchhill', lantern: 'lh_cross' },
  30: { zone: 'millrace', lantern: 'mr_mill' },
  35: { zone: 'keepers_terrace', lantern: 'kt_cloister' },
  40: { zone: 'lampfall', lantern: 'lf_last_lamp' },
};
const hubFor = (L) => HUBS[Object.keys(HUBS).map(Number).filter((k) => k <= L).sort((a, b) => b - a)[0]];

// tune1 2026-12-02: a candidate tuning without editing the data, so a "before" and an "after" run can share the PC.
// xpRate: a PROGRESSION.xpRate array that replaces the live rows for this run. qlevel: [[questId, level, size]] re-levels a
// Keepers' Terrace quest the way src/data/terrace_quests.js ktQ would (level, minLevel, XP and gold at the new level).
export function applyTuning(base, { xpRate = null, qlevel = [] } = {}) {
  if (xpRate) base.progression = { ...base.progression, xpRate };
  for (const [id, L, size] of qlevel) {
    const q = base.quests[id];
    if (!q) throw new Error('qlevel: no quest ' + id);
    base.quests[id] = { ...q, level: L, minLevel: Math.max(1, L - 1), rewards: { ...q.rewards, xp: ktQuestXp(L, size), gold: questGold(L, size) } };
  }
  return base;
}

export function bandRun({ cls, build, from = 1, to = 20, capMin = 450, seed = 1, outFile = null, tuning = null }) {
  const base = applyTuning(buildContent(), tuning || {});
  const R = base.startRealms[cls];
  const others = new Set(Object.values(base.startRealms).map((r) => r.zone).filter((z) => !R || z !== R.zone));
  const realmOrder = R ? REALM_ORDER[R.zone] || [] : [];
  const content = { ...base, questOrder: [...realmOrder, ...base.questOrder.filter((id) => !realmOrder.includes(id))],
    sideQuests: base.sideQuests.filter((id) => !others.has((base.quests[id] || {}).zone) && !realmOrder.includes(id)) };
  const world = createWorld({ seed: 1000 + seed, content });
  const name = 'Bot' + cls[0].toUpperCase() + cls.slice(1, 6);
  let spec;
  if (from <= 1) spec = { name, cls, look: seed % 3, zone: R.zone, x: R.x, y: R.y, lantern: { ...R.lantern }, home: { inn: R.home }, lanternStone: true, newHero: true };
  else {
    const hub = hubFor(from);
    const Z = content.zones[hub.zone];
    const l = Z.lanterns.find((x) => x.id === hub.lantern);
    const questsDone = Object.keys(content.quests).filter((q) => !content.quests[q].bounty && (content.quests[q].level || 0) < from);
    spec = { name, cls, look: seed % 3, zone: hub.zone, x: l.x, y: l.y + 2, lantern: { zone: hub.zone, id: l.id, x: l.x, y: l.y }, home: { inn: R.home },
      lanternStone: true, newHero: false, level: from, gearMode: 'design', designGear: null, gold: 50 * from, questsDone,
      bags: from >= 30 ? ['starter_satchel', 'loom_bag'] : ['starter_satchel', 'drovers_pack'] };
  }
  const bot = createBot({ world, content, cls, seed, name, spec, opts: { stopLevel: to, build } });
  const p0 = bot.me();
  const C = content;
  // ---- the extra tallies, read from the same events the bot sees
  const T = { byLevel: {}, kills: {}, lootGear: {}, glyphs: 0, legend: 0, startGold: p0.gold, startLevel: p0.level };
  const lv = () => String(bot.me().level);
  const row = () => T.byLevel[lv()] || (T.byLevel[lv()] = { goldIn: {}, goldOut: {}, kills: { normal: 0, elite: 0, weak: 0, rare: 0 }, gear: { normal: {}, elite: {}, other: {} }, glyphs: 0, deaths: 0, firstMin: +(world.tick / 1200).toFixed(2) });
  const mobKind = (tpl) => { const t = C.mobs[tpl] || {}; const k = Array.isArray(t.kind) ? t.kind : [t.kind || 'normal']; return t.elite || k.includes('elite') ? 'elite' : t.rare ? 'rare' : k.includes('weak') ? 'weak' : 'normal'; };
  const id = bot.id ?? p0.id;
  const killKind = new Map();   // mob id -> kind, for the loot event that follows the death
  let events = [];
  const cap = capMin * 1200;
  const t0 = Date.now();
  let lastWrite = 0;
  const snapshot = (partial) => {
    const rep = bot.report();
    if (!rep.reason) rep.reason = partial ? 'partial' : 'time_cap';
    rep.wallSec = (Date.now() - t0) / 1000; rep.ticks = world.tick; rep.partial = !!partial;
    rep.rc = { cls, build, from, to, capMin, seed, tuning: tuning || null, xpRate: content.progression.xpRate, mode: from <= 1 ? 'scratch' : 'band_start', tallies: T, endLevel: bot.me().level, endXp: bot.me().xp, endGold: bot.me().gold };
    if (outFile) writeFileSync(outFile, JSON.stringify(rep));
    return rep;
  };
  while (!bot.done && world.tick < cap) {
    for (const ev of events) {
      if (ev.type === 'death' && ev.kind === 'mob' && ev.tagger === id) { const k = mobKind(ev.template); killKind.set(ev.id, k); row().kills[k]++; T.kills[ev.template] = (T.kills[ev.template] || 0) + 1; }
      if (ev.type === 'death' && ev.id === id) row().deaths++;
      if (ev.id !== id) continue;
      if (ev.type === 'gold') { const r = row(); const b = ev.amount >= 0 ? r.goldIn : r.goldOut; b[ev.source || '?'] = (b[ev.source || '?'] || 0) + Math.abs(ev.amount); }
      if (ev.type === 'loot') {
        const k = ev.from != null && killKind.has(ev.from) ? killKind.get(ev.from) : null;
        for (const it of ev.items || []) {
          const d = C.items[it.item] || {};
          if (d.kind === 'glyph') { T.glyphs++; row().glyphs++; }
          if (d.kind === 'weapon' || d.kind === 'armor') {
            const rar = (it.inst && it.inst.rarity) || d.rarity || 'common';
            const bucket = k === 'elite' ? 'elite' : k === 'normal' || k === 'rare' || k === 'weak' ? 'normal' : 'other';
            const g = row().gear[bucket]; g[rar] = (g[rar] || 0) + 1;
            if (rar === 'legendary') T.legend++;
          }
        }
      }
    }
    bot.tick(events);
    try { events = world.step(); } catch (err) {
      bot.R.errors.push({ min: +(world.tick / 1200).toFixed(2), error: 'world.step threw: ' + (err.stack || err) });
      bot.R.reason = 'exception';
      break;
    }
    if (world.tick - lastWrite >= 20 * 1200) { lastWrite = world.tick; snapshot(true); }
  }
  return snapshot(false);
}

// tune1 2026-12-02: the queue's job list is read once at its start, so the order is re-planned here. When
// D:/LQOnline/rc/tune1/pending.txt exists (or --pending FILE), each start pops the first line of that file (same shape as
// a queue line: tag cls build from to seed cap [--xprate ...] [--qlevel ...]) and runs it instead of its own arguments;
// an empty file means this start does nothing. A mkdir lock keeps two starts from popping the same line.
function popPending(file) {
  const lock = file + '.lock';
  for (let i = 0; i < 600; i++) {
    try { mkdirSync(lock); break; } catch { const t = Date.now(); while (Date.now() - t < 100) { /* wait */ } }
  }
  try {
    const lines = readFileSync(file, 'utf8').split(/\r?\n/);
    const k = lines.findIndex((l) => l.trim() && !l.trim().startsWith('#'));
    if (k < 0) return null;
    const line = lines[k].trim();
    lines.splice(k, 1);
    writeFileSync(file, lines.join('\n'));
    return line;
  } finally { try { rmdirSync(lock); } catch { /* gone */ } }
}
const IS_MAIN = process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('qa/rc/bandrun.mjs');
const PENDING = arg('pending', 'D:/LQOnline/rc/tune1/pending.txt');
if (IS_MAIN && existsSync(PENDING)) {
  const line = popPending(PENDING);
  if (!line) { console.log('BANDRUN_DONE: tag=- skipped (pending list empty)'); process.exit(0); }
  // SUITE / GATE: run the full test suite or the builds2 gate in this slot's one node process (so the 3-process limit holds)
  if (line === 'SUITE' || line === 'GATE') {
    const rel = line === 'SUITE' ? '../run.mjs' : '../sim/builds2.mjs';
    const abs = new URL(rel, import.meta.url);
    // --serial: run.mjs runs test files side by side by default (lane qaspeed); one at a time keeps the slot to one test process
    process.argv = [process.argv[0], fileURLToPath(abs), ...(line === 'SUITE' ? ['--serial'] : [])];
    console.log(`BANDRUN_PENDING: ${line} ${process.argv[1]} at ${new Date().toISOString()}`);
    await import(abs.href);   // run.mjs exits by itself; builds2.mjs sets process.exitCode and returns
    console.log(`BANDRUN_DONE: tag=${line} finished at ${new Date().toISOString()} exitCode=${process.exitCode ?? 0}`);
    process.exit(process.exitCode ?? 0);
  }
  const [tag, cls, build, from, to, seed, cap, ...rest] = line.split(/\s+/);
  process.argv = [process.argv[0], process.argv[1], '--tag', tag, '--cls', cls, '--build', build, '--from', from, '--to', to, '--seed', seed, '--cap', cap, '--out', arg('out', 'D:/LQOnline/rc/tune1/runs'), ...rest];
  console.log('BANDRUN_PENDING: ' + line);
}
if (IS_MAIN) {
  const cls = arg('cls'), build = arg('build'), from = Number(arg('from', 1)), to = Number(arg('to', 20));
  const seed = Number(arg('seed', 1)), capMin = Number(arg('cap', 450));
  const outDir = arg('out', 'D:/LQOnline/rc/runs');
  mkdirSync(outDir, { recursive: true });
  const tag = arg('tag', '');
  const tuning = { xpRate: arg('xprate') ? JSON.parse(arg('xprate')) : null,
    qlevel: arg('qlevel') ? arg('qlevel').split(',').map((x) => { const [id, L, size] = x.split(':'); return [id, Number(L), Number(size)]; }) : [] };
  const outFile = join(outDir, `${tag ? tag + '_' : ''}${cls}_${build}_${from}-${to}_s${seed}.json`);
  const rep = bandRun({ cls, build, from, to, capMin, seed, outFile, tuning });
  console.log(`BANDRUN_DONE: tag=${tag || '-'} cls=${cls} build=${build} from=${from} to=${to} reached=${rep.rc.endLevel} min=${rep.endMin} reason=${rep.reason} deaths=${rep.deaths.length} stuck=${rep.stuck.length} errors=${rep.errors.length} violations=${rep.violations.length} wall=${rep.wallSec}s`);
}
