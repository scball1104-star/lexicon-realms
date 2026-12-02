// Titles, Standing and Lantern Recall on the character sheet (stage 4, D:/LQOnline/stage4/BRIEF_cap50_far_margin.md
// sections 6.2 and 6.3). The sim sends them on the Renown view (src/sim/renown.js hud: `titles`, `standing`, `recall`);
// src/ui/uivm.js lifts `titles` onto the player model so a hero below the cap with titles still sees them. Commands go
// back through `renown_pick` ({ title } or { recall: true }). Every word here is DRAFT.

/** The title shown, or null. titles: { list: [{ id, text, how }], title }. */
export function shownTitle(titles) {
  if (!titles || !Array.isArray(titles.list)) return null;
  return titles.list.find((t) => t.id === titles.title) || null;
}

/** The id a click moves to: the next owned title in order, then none (''), then the first again. */
export function nextTitle(titles) {
  const list = (titles && Array.isArray(titles.list) ? titles.list : []).map((t) => t.id);
  if (!list.length) return '';
  const i = list.indexOf(titles.title);
  if (i < 0) return list[0];
  return i + 1 < list.length ? list[i + 1] : '';
}

/** "Standing 3. Next: Lantern Recall at 5." */
export function standingText(s) {
  if (!s) return '';
  const head = `Standing ${s.q | 0}.`;
  return s.next ? `${head} Next: ${s.next.label} at ${s.next.rank}.` : `${head} Every reward earned.`;
}

/** The Recall button's words and whether it can be pressed. */
export function recallLabel(rc) {
  if (!rc) return null;
  if (rc.casting) return { text: 'Recalling to your lantern', ok: false };
  if (rc.used) return { text: 'Lantern Recall: used today', ok: false };
  return { text: 'Lantern Recall', ok: !!rc.ready };
}

/** The title row under the hero's name: the title shown (or a dim "No title shown"); a click or tap moves to the next
 *  owned title. Returns the y under the row (unchanged when the hero owns none). */
export function drawTitleRow(ctx, env, titles, regions, act, x, y, w) {
  if (!titles || !Array.isArray(titles.list) || !titles.list.length) return y;
  const { g, L } = env;
  const cur = shownTitle(titles);
  g.text(ctx, g.clip(cur ? cur.text : 'No title shown', w), x, y, cur ? 'gold' : 'dim');
  const h = Math.max(g.lh, (L && L.minHit) || 0);
  regions.push({ rect: { x, y, w, h }, kind: 'button', label: 'title:next',
    tip: { title: 'Title', sub: L && L.touch ? 'Tap to show the next one' : 'Click to show the next one', body: titles.list.map((t) => `${t.text}: ${t.how}`).join(' ') },
    on: () => act.send({ t: 'renown_pick', title: nextTitle(titles) }) });
  return y + g.lh;
}
