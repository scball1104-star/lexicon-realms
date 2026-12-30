// Skill links (?links=1) and Epithets (?calling=1) load only with a flag: no static import chain from src/main.js reaches
// src/data/link_slots.js, src/data/callings.js or src/ui/epithet_ui.js (dynamic import() is how they load). A flag-off
// game therefore never fetches them, and a load error in one cannot break it (verify 12/30). Also: their loader fills
// the holder the UI reads, and the flag-off holder says off.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, eq } from './_helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LAZY = ['src/data/link_slots.js', 'src/data/callings.js', 'src/ui/epithet_ui.js'];

/** Static import / export-from specifiers of a module (comments stripped; `import(` is dynamic and not counted). */
function staticSpecs(src) {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
  const out = [];
  const re = /(?:^|[;\n}])\s*(?:import|export)\s+(?:[^'"`;()]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  for (let m; (m = re.exec(code));) out.push(m[1]);
  return out;
}

function reach(entry) {
  const seen = new Map();   // file -> the file that imported it
  const todo = [[entry, null]];
  while (todo.length) {
    const [f, from] = todo.pop();
    if (seen.has(f)) continue;
    seen.set(f, from);
    const abs = path.join(ROOT, f);
    if (!fs.existsSync(abs)) continue;
    for (const s of staticSpecs(fs.readFileSync(abs, 'utf8'))) {
      if (!s.startsWith('.')) continue;
      todo.push([path.posix.normalize(path.posix.join(path.posix.dirname(f), s)), f]);
    }
  }
  return seen;
}

export const tests = [
  {
    name: 'progression lazy: no static import from src/main.js reaches link_slots.js, callings.js or epithet_ui.js',
    fn() {
      const seen = reach('src/main.js');
      assert(seen.size > 20, `the walk found the game (${seen.size} files)`);
      assert(seen.has('src/ui/ui.js') && seen.has('src/ui/talents2.js'), 'the walk reaches the UI');
      for (const f of LAZY) {
        const chain = [];
        for (let x = f; x && chain.length < 30; x = seen.get(x)) chain.push(x);
        assert(!seen.has(f), `${f} loads with the flags off: ${chain.reverse().join(' -> ')}`);
      }
    },
  },
  {
    name: 'progression lazy: each loader fills its own part of the holder the UI reads',
    async fn() {
      const { PM, loadLinksUI, loadCallingUI } = await import('../../src/ui/progression_lazy.js');
      await loadLinksUI();
      eq(PM.links, true); eq(typeof PM.LINK_WORDS.tab, 'string'); eq(typeof PM.linkLine, 'function');
      await loadCallingUI();
      eq(PM.calling, true);
      for (const k of ['CALLING_WORDS', 'callingById', 'callingOfNode', 'callingTitle', 'epithetLayout', 'epNodeTip', 'drawEpithet']) assert(PM[k], `PM.${k}`);
    },
  },
];
