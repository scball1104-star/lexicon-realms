// Titles (stage 4, D:/LQOnline/stage4/BRIEF_cap50_far_margin.md section 6.3, Scott's 24 h default applied 2026-12-01).
// A title is a line of words under a hero's name on the nameplate and in the character panel. Cosmetic only. Titles are
// account-wide: earned on one hero, offered to every hero in the same save store (src/ui/save.js mirrors them; the sim,
// src/sim/titles.js, keeps the hero's owned list and the one shown). Every name here is DRAFT.
//
//   id: { id, text, how (the words in the picker), by (what grants it) }
//   by: 'standing' (src/sim/renown.js, a Standing rank), 'cap' (reaching the level cap, src/sim/titles.js), or 'grant'
//   (a content lane calls C.titles.grant(e, id): the scriptorium's last boss, the Tollhall's last boss, the Far Margin's
//   inked marks).
export const TITLES = Object.freeze({
  of_the_margin: Object.freeze({ id: 'of_the_margin', text: 'of the Margin', how: 'Reach Standing 1.', by: 'standing' }),
  named_twice: Object.freeze({ id: 'named_twice', text: 'Named Twice', how: 'Reach Standing 20.', by: 'standing' }),
  who_read_the_page: Object.freeze({ id: 'who_read_the_page', text: 'Who Read the Page', how: 'Defeat the Hand at the Desk.', by: 'grant' }),
  the_unsold: Object.freeze({ id: 'the_unsold', text: 'the Unsold', how: 'Defeat the Lot-Caller.', by: 'grant' }),
  cartographer: Object.freeze({ id: 'cartographer', text: 'Cartographer', how: 'Ink every mark in the Far Margin.', by: 'grant' }),
  of_the_quiet_month: Object.freeze({ id: 'of_the_quiet_month', text: 'of the Quiet Month', how: 'Reach level 50.', by: 'cap', level: 50 }),
  // BACKLOG 219 (the Long Descent, slice 2): a depth title is the hero's OWN (`hero: true`): it marks the character who went
  // that deep, so the save layer never mirrors it to the account's other heroes. Granted once, with the depth mark, by the
  // Deepfound writer (src/descent/drop_writer.js) on the first clear of floor 10. DRAFT words.
  deep_tenth: Object.freeze({ id: 'deep_tenth', text: 'of the Tenth Floor', how: 'Beat the tenth floor of the Long Descent.', by: 'grant', hero: true, floor: 10 }),
});
export const TITLE_ORDER = Object.freeze(Object.keys(TITLES));
// the most titles a save carries (a hand-edited save cannot grow without bound)
export const TITLES_MAX = 64;

/** The words of a title id, or '' for none or an unknown id. */
export function titleText(id) { return (id && TITLES[id] && TITLES[id].text) || ''; }

/** A clean owned list: known ids only, once each, in TITLE_ORDER. */
export function cleanTitles(list) {
  const set = new Set(Array.isArray(list) ? list.filter((x) => typeof x === 'string' && TITLES[x]) : []);
  return TITLE_ORDER.filter((id) => set.has(id)).slice(0, TITLES_MAX);
}
