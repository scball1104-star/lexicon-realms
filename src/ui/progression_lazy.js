// Skill links (?links=1) and Epithets (?calling=1): their words and the Epithet window load only with a flag, the way the
// Quest Board's window does. src/data/link_slots.js, src/data/callings.js and src/ui/epithet_ui.js are reached by dynamic
// import from here and nowhere else in the UI, so a flag-off game never fetches them (qa/tests/progression_lazy.test.mjs
// walks the static imports from src/main.js). main.js loads them when its flag is on; ui.js loads them when a host's
// snapshot carries the feature (a guest without the flag). Until a part is loaded the UI draws as if it were off:
// `PM.links` / `PM.calling` stay false and every reader checks them.
export const PM = { links: false, calling: false };

let linksP = null, callingP = null;

/** Load the skill link words (once). Resolves when PM.links is true; a load error leaves the feature off. */
export function loadLinksUI() {
  if (!linksP) linksP = import('../data/link_slots.js').then((m) => { Object.assign(PM, { LINK_WORDS: m.LINK_WORDS, linkLine: m.linkLine }); PM.links = true; return PM; });
  return linksP;
}

/** Load the Epithet words and window (once). Resolves when PM.calling is true; a load error leaves the feature off. */
export function loadCallingUI() {
  if (!callingP) {
    callingP = Promise.all([import('../data/callings.js'), import('./epithet_ui.js')]).then(([c, e]) => {
      Object.assign(PM, { CALLING_WORDS: c.CALLING_WORDS, callingById: c.callingById, callingOfNode: c.callingOfNode, callingTitle: c.callingTitle,
        epithetLayout: e.epithetLayout, epNodeTip: e.epNodeTip, drawEpithet: e.drawEpithet });
      PM.calling = true;
      return PM;
    });
  }
  return callingP;
}
