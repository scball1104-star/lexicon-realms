// Under the Water: the flag-off content digest, computed in a FRESH node process (qa/world/underwater_flag_off.test.mjs
// runs it). qa/run.mjs runs every test in one process and some tests change shared tables on purpose (Builds 2 data), so
// a digest taken there reads their changes, not today's content. Prints { before, after } as JSON: `before` is a plain
// buildContent(); `after` is a second buildContent() made after the underwater content was applied to the first.
import { buildContent } from '../../src/data/maps/index.js';
import { hashString } from '../../src/sim/hash.js';

export function contentDigest(c) {
  const out = {};
  for (const k of Object.keys(c).sort()) {
    const s = JSON.stringify(c[k]);
    out[k] = s === undefined ? 'undefined' : `${hashString(s)}:${s.length}`;
  }
  for (const id of Object.keys(c.zones).sort()) { const s = JSON.stringify(c.zones[id]); out[`zone:${id}`] = `${hashString(s)}:${s.length}`; }
  return out;
}

if (process.argv[2] === '--print') {
  const before = contentDigest(buildContent());
  const m = await import('../../src/data/underwater_content.js');
  const on = m.applyUnderwater(buildContent());
  const after = contentDigest(buildContent());
  process.stdout.write(JSON.stringify({ before, after, onZones: Object.keys(on.zones).filter((k) => k === 'larchwater_pool' || k === 'under_bridge') }));
}
