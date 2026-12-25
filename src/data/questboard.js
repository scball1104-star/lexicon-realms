// Quest Board (BACKLOG 236, behind ?questboard=1). Plain data: where each town's board stands, the rules, the words.
// Loaded only through src/data/questboard_content.js (a dynamic import from src/main.js with the flag).
//
// A player asked for it at lunch on 2026-12-24 (D:/LQOnline/roadmap/notes/2026-12-24_fieldy_peyton_caleb_game_feedback.txt,
// 19:32 to 19:33): pick up every quest of a town at once from a board, go do them, come back once.
//
// HUBS: one board per town. A quest belongs to the board of the town whose area its giver stands in (src/data/questboard_content.js
// works that out from the spawns): in the one world map the area (region) of the giver's tile picks the town (the valley
// is Willowmere's); in every other outdoor zone the zone's own town. A giver inside a dungeon or cave belongs to no board.
// x, y: the board's tile (free and reachable; qa/world/questboard.test.mjs checks each), a few tiles from a quest giver
// of the town. All words below are DRAFTS for Scott.

export const QB_RULES = Object.freeze({
  above: 3,   // a quest up to 3 levels over the hero shows as "for level N" and can be taken, with a warning
  log: 30,    // the quest log holds 30 with the flag on (20 today): a board can offer about 13 at once on top of a full day
});

export const QB_HUBS = Object.freeze([
  { id: 'willowmere', zone: 'world', regions: ['willowmere', 'valley'], town: 'Willowmere', x: 159, y: 140 },
  { id: 'thornfold', zone: 'world', regions: ['downs'], town: 'Thornfold', x: 77, y: 135 },
  { id: 'tarn_overlook', zone: 'world', regions: ['moor'], town: 'the Tarn Overlook', x: 82, y: 56 },
  { id: 'rootbound', zone: 'rootbound', town: 'the Willow Library', x: 288, y: 56 },
  { id: 'emberpeak', zone: 'emberpeak', town: 'Bellows Square', x: 304, y: 203 },
  { id: 'valewyn', zone: 'valewyn', town: 'Valewyn', x: 290, y: 97 },
  { id: 'saffron', zone: 'saffron', town: 'Saffron Haven', x: 180, y: 200 },
  { id: 'hollow', zone: 'hollow', town: 'the Blank Sign', x: 100, y: 186 },
  { id: 'larchhill', zone: 'larchhill', town: 'Larch Cross', x: 568, y: 178 },
  { id: 'drovers_reach', zone: 'drovers_reach', town: 'Highdrove', x: 856, y: 404 },
  { id: 'millrace', zone: 'millrace', town: "Ferrick's Mill", x: 102, y: 43 },
  { id: 'keepers_terrace', zone: 'keepers_terrace', town: 'the Lower Cloister', x: 70, y: 70 },
  { id: 'lampfall', zone: 'lampfall', town: 'Last Lamp', x: 81, y: 74 },
  { id: 'far_margin', zone: 'far_margin', town: 'Unmarked', x: 81, y: 74 },
]);

// DRAFT words for Scott (BACKLOG 236). {n}, {m}, {town}, {name} are filled in by src/ui/questboard_ui.js.
export const QB_WORDS = Object.freeze({
  name: 'Quest Board',
  title: 'Quest Board, {town}',
  intro: 'Every quest posted in {town} that you can take now.',
  empty: 'Nothing posted for you here right now. Come back after your next level, or when a story moves on.',
  takeAll: 'Take all ({n})',
  takeAllFull: 'Take {n} (log room)',
  aboveNote: '{n} of these are above your level.',
  aboveNoteOne: '1 of these is above your level.',
  room: 'Your log has room for {n} more.',
  logFull: 'Your quest log is full ({m}). Hand some in first.',
  readyHead: 'Ready to hand in',
  offerHead: 'Posted',
  progressHead: 'In your log',
  forLevel: 'for level {n}',
  warn: 'Posted for level {n}. You are level {m}: the foes will hit hard.',
  postedBy: 'Posted by {name}.',
  handInHere: 'You can hand this in here or to {name}.',
  close: 'Leave',
  took: 'You take {n} quests from the board.',
  tookOne: 'You take 1 quest from the board.',
  tookFull: 'Your quest log is full: you took {n}, {m} left on the board.',
  logLine: 'Quest log {n}/{m}',
  notPosted: 'That quest is not posted on this board.',
});
