// Skill link slots (?links=1): the training range's "Works with" line for a link. Here, not in src/ui/range_build.js, because
// it reads the sim's link engine (src/sim/data.js, src/sim/links.js) and the UI never imports the sim
// (qa/tests/architecture.test.mjs): src/range/range_open.js hands it to the range screen.
import { createData } from '../sim/data.js';
import { linkTooltip } from '../sim/links.js';
import { skillTable } from '../ui/range_build.js';

const datas = new WeakMap();
/**
 * Skill link slots (?links=1: content.linkSlots): a link's "Works with" line for this range build (src/sim/links.js
 * linkTooltip on a throwaway hero with the build's skills and talents). '' with the flag off or for a skill that is not a
 * link, so the range reads as before.
 */
export function linkWorksLine(content, b, id) {
  const a = skillTable(content)[id];
  if (!content.linkSlots || !a || !a.linkKind) return '';
  let D = datas.get(content);
  if (!D) datas.set(content, (D = createData(content)));
  const e = { id: `range#${b.cls}`, kind: 'player', cls: b.cls, level: b.level, b2: true, talents: {}, build: { ranks: { ...(b.ranks || {}) } },
    known: [...new Set([...(b.bar || []), ...(b.passives || []).filter((x) => x !== id)])] };
  try { return linkTooltip(D, e, id); } finally { D.forget(e.id); }
}
