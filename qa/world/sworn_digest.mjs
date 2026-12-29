// wardencall2 (?sworn=1, Sworn Company): the flag-off state, computed in a FRESH node process (qa/world/sworn_flag_off.test.mjs
// runs it; qa/run.mjs runs every test in one process and some tests change shared tables on purpose). Prints JSON:
//   content  buildContent() hashed key by key (builds2 split by class, so the Warden's data shows on its own)
//   trace    a flag-off world: an Iron Marshal (level 25, the named build spent through the sim's own rules) calls his
//            Ashsworn, taunts and fights a foe; the state hash every 50 ticks, his HUD block and his save at the end
//   after    the same two after applySworn() ran on one content object (nothing shared may change)
// The golden (sworn_flag_off.golden.json) was taken from live main 0b1754c (before any wardencall2 code) with this script:
//   node qa/world/sworn_digest.mjs --print --root <a git archive of 0b1754c>
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL, fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ai = process.argv.indexOf('--root');
const ROOT = ai > 0 ? path.resolve(process.argv[ai + 1]) : path.join(here, '..', '..');
const imp = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);
const { buildContent } = await imp('src/data/maps/index.js');
const { createWorld } = await imp('src/sim/world.js');
const h = (v) => crypto.createHash('sha1').update(JSON.stringify(v, (k, x) => (typeof x === 'function' ? `fn:${x.toString().length}` : x))).digest('hex').slice(0, 16);

function contentDigest(C) {
  const out = {};
  for (const [k, v] of Object.entries(C)) {
    if (k === 'builds2' && v && v.classes) { for (const [c, d] of Object.entries(v.classes)) out[`builds2.classes.${c}`] = h(d); out['builds2.rest'] = h({ ...v, classes: Object.keys(v.classes) }); }
    else out[k] = h(v);
  }
  return out;
}

function trace(C) {
  const w = createWorld({ seed: 4321, content: { ...C, spawns: [], nightSpawns: [] }, day: 1 });
  const pid = w.addPlayer({ name: 'Bram', cls: 'warden', level: 25, gearMode: 'design', newHero: true });
  const e = w.get(pid), I = w.internals;
  const cd = I.content.builds2.classes.warden, b = cd.builds.find((x) => x.id === 'iron_marshal');
  e.build.ranks = {}; e.build.undo = []; e.build.firstKill = true; e.build.freeRespec = false; e.build.auto = false; e.build.leaning = b.id;
  for (const lv of Object.keys(b.picks).map(Number).sort((x, y) => x - y)) if (lv <= 25 && !e.build.picks[lv]) I.b2.pick(e, { level: lv, ability: b.picks[lv] });
  for (const s of (b.signatures || [b.signature])) if (!e.build.sigs.includes(s)) I.b2.pick(e, { level: e.build.sigs.length ? 20 : 10, ability: s });
  for (const id of b.path.slice(0, 25)) I.b2.learn(e, { node: id });
  I.data.forget(e.id); I.stats.recalc(e); e.hp = e.hpMax;
  const out = {};
  const run = (n) => { for (let i = 0; i < n; i++) { w.step(); if (w.tick % 50 === 0) out[`t${w.tick}`] = w.hash(); } };
  run(5);
  w.enqueue(pid, { t: 'cast', ability: 'warden_iron_muster' }); run(80);
  const top = (m) => Math.max(...[].concat(C.mobs[m].level || 0));
  const mobId = Object.keys(C.mobs).sort().find((m) => top(m) >= 18 && !C.mobs[m].elite && C.mobs[m].faction === 'hostile');
  const m = w.get(w.spawnMob({ mob: mobId, zone: e.zone, x: Math.floor(e.x / 256) + 3, y: Math.floor((e.y - 1) / 256), wander: 0 }));
  w.enqueue(pid, { t: 'target', id: m.id }); w.enqueue(pid, { t: 'attack', id: m.id }); run(40);
  w.enqueue(pid, { t: 'cast', ability: 'warden_taunt', target: m.id }); run(600);
  out.mob = mobId; out.hud = h(w.snapshot().hud[pid]); out.save = h(w.saveFields(pid)); out.hash = w.hash();
  return out;
}

if (process.argv.includes('--print')) {
  const C = buildContent();
  const res = { content: contentDigest(C), trace: trace(C) };
  let after = null;
  try {
    const { applySworn } = await imp('src/data/sworn_content.js');
    const C2 = buildContent(); applySworn(C2);
    after = { sworn: true, content: contentDigest(C2), trace: trace(C2), fresh: contentDigest(buildContent()) };
  } catch (err) { after = { sworn: false, why: String(err && err.code || err) }; }
  process.stdout.write(JSON.stringify({ ...res, after }));
}
