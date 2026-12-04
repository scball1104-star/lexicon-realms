// What is new, newest first. The welcome screen's "New this week" card (src/ui/title.js, through src/data/news.js)
// shows the FIRST entry; the rest are the record. A new `id` shows the card again to everyone who closed the last one.
// Words are drafts until Scott changes them. Plain words, no em dashes (qa/tests/whatsnew.test.mjs checks).
//
//   id     'YYYY-MM-DD-name', the date it went on the card (the list stays newest first by this date)
//   title  the card's big line (desktop), short enough for one line
//   short  the phone's one-line chip, after "New: "
//   lines  one to three short gray lines under the title (desktop)
//
// To add the next update, put a new entry at the TOP of the list (only once it is live), for example:
//   { id: '2026-12-05-keepers-terrace', title: "Keepers' Terrace", short: "Keepers' Terrace",
//     lines: ['...', '...'] },
export const WHATSNEW = Object.freeze([
  {
    id: '2026-12-02-far-margin',
    title: 'The Far Margin, level cap 50',
    short: 'the Far Margin, level cap 50',
    lines: ['Ink the map, the Scriptorium dungeon,', 'Tollhall raid wing 3, the Vellum Grey.'],
  },
  {
    id: '2026-12-01-lampfall',
    title: 'Lampfall, level cap 45',
    short: 'Lampfall, level cap 45',
    lines: ['A dusk field, the Lampblack Mine,', 'and the Lampfall Elk at level 45.'],
  },
  {
    id: '2026-11-29-keepers-terrace',
    title: "Keepers' Terrace, level cap 40",
    short: "Keepers' Terrace, level cap 40",
    lines: ["A new zone and the Sealed Stacks", 'dungeon, levels 37 to 40.'],
  },
  {
    id: '2026-11-28-millrace',
    title: 'The Millrace, level cap 35',
    short: 'the Millrace, level cap 35',
    lines: ['A new zone, the Weir Works cave,', 'and legendaries get their own looks.'],
  },
  {
    id: '2026-11-28-steadier-play',
    title: 'Steadier play',
    short: 'auto quality, hero backup, co-op reconnect',
    lines: ['Settings, Quality: Auto sets 3D detail.', 'Back up hero and Restore hero.', 'Co-op reconnects and hands off the host.'],
  },
  {
    id: '2026-11-27-fair-streets',
    title: 'The Fair Streets, raid wing 2',
    short: 'the Fair Streets, raid wing 2',
    lines: ['Three bosses behind one door on', "Drovers' Reach. Level 30, party of 4."],
  },
].map((e) => Object.freeze({ ...e, lines: Object.freeze([...e.lines]) })));
