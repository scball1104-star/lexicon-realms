// Titles (stage 4, D:/LQOnline/stage4/BRIEF_cap50_far_margin.md section 6.3). Pure. The words are src/data/titles.js.
//
//   const T = createTitles(C)        made by src/sim/renown.js (C.titles), so world.js needs no new line
//   T.grant(e, id)                   own a title (emits title_earned once); unknown ids are refused
//   T.set(e, id)                     show an owned title, or none ('' / null); emits title_set or title_fail
//   T.check(e)                       titles earned by state (by 'cap': reaching its level); runs on load and each tick
//   T.restore(e, spec) / T.saveOf(e) additive save fields `titles` (owned ids) and `title` (the one shown); missing = none
//   T.view(e)                        { list: [{ id, text, how }], title } for the character panel (null when none owned)
//   T.publicOf(e)                    { title } for the snapshot (the nameplate line); {} when none is shown
//
// Account-wide: the save layer (src/ui/save.js) mirrors every hero's owned list into every other hero in the same store,
// so a hero loads with the union. The sim only trusts known ids (a hand-edited save can only cheat a name).
// The sim imports only its siblings (qa/tests/architecture.test.mjs): the titles arrive as content.progression.renown.titles
// (src/data/progression.js copies src/data/titles.js). Without them nothing is a title.
const TITLES_MAX = 64;

/** A clean owned list against a titles table: known ids only, once each, in the table's order. */
export function cleanTitleList(TITLES, list) {
  const set = new Set(Array.isArray(list) ? list.filter((x) => typeof x === 'string' && TITLES[x]) : []);
  return Object.keys(TITLES).filter((id) => set.has(id)).slice(0, TITLES_MAX);
}

export function createTitles(C) {
  const TITLES = (C.P && C.P.renown && C.P.renown.titles) || {};
  const cleanTitles = (list) => cleanTitleList(TITLES, list);
  const emit = (ev) => C.emit(ev);
  const owned = (e) => (Array.isArray(e.titles) ? e.titles : []);

  function grant(e, id) {
    if (!e || e.kind !== 'player' || !TITLES[id]) return false;
    if (owned(e).includes(id)) return false;
    e.titles = cleanTitles([...owned(e), id]);
    emit({ type: 'title_earned', id: e.id, title: id, text: TITLES[id].text });
    return true;
  }

  function set(e, id) {
    if (!e || e.kind !== 'player') return false;
    if (id == null || id === '') {
      e.title = null;
      emit({ type: 'title_set', id: e.id, title: null, text: '' });
      return true;
    }
    if (!TITLES[id] || !owned(e).includes(id)) { emit({ type: 'title_fail', id: e.id, title: String(id), reason: 'not_owned' }); return false; }
    e.title = id;
    emit({ type: 'title_set', id: e.id, title: id, text: TITLES[id].text });
    return true;
  }

  function check(e) {
    if (!e || e.kind !== 'player') return;
    const cap = (C.P && C.P.maxLevel) || 50;
    for (const t of Object.values(TITLES)) {
      if (t.by === 'cap' && (e.level | 0) >= t.level && cap >= t.level && !owned(e).includes(t.id)) grant(e, t.id);
    }
  }

  function restore(e, spec) {
    const list = cleanTitles(spec && spec.titles);
    e.titles = list.length ? list : (Array.isArray(e.titles) ? cleanTitles(e.titles) : []);
    const pick = spec && typeof spec.title === 'string' ? spec.title : null;
    e.title = pick && e.titles.includes(pick) ? pick : null;
  }

  function saveOf(e) {
    const list = cleanTitles(e && e.titles);
    if (!list.length) return {};
    return { titles: list, ...(e.title && list.includes(e.title) ? { title: e.title } : {}) };
  }

  function view(e) {
    const list = cleanTitles(e && e.titles);
    if (!list.length) return null;
    return { list: list.map((id) => ({ id, text: TITLES[id].text, how: TITLES[id].how })), title: e.title && list.includes(e.title) ? e.title : null };
  }

  function publicOf(e) { return e && e.title && TITLES[e.title] ? { title: e.title } : {}; }

  return { grant, set, check, restore, saveOf, view, publicOf, owned };
}
