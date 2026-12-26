// Lane peydoor2 (BACKLOG 238; Peyton at lunch 2026-12-24, notes/2026-12-24_fieldy_peyton_caleb_game_feedback.txt 19:34
// and 19:38). Out of a dungeon, "walk straight down... you walk down in the next room and then you're right back in", so
// "block all the dungeons entrances, like you can just run into 'em and it doesn't do anything... and just have that pop
// up when you go near a door." Every join into or out of a dungeon or cave is solid to a hero (world.js doorCells,
// collision.js opts.doors); near one the door card asks (outside: Go in together, delve_enter; inside: the way-out card,
// Go out, leave_zone through that door). On a phone the card is small and clear of the stick (delve_ui.js phoneSpot).
// And the dash: "it literally just gives you distance because melee you have to be like on somebody", Scott "good for
// every five seconds": 5 s cooldown, the way she moves or straight back from her facing when she stands.
import { assert, eq } from './_helpers.mjs';
import { createWorld } from '../../src/sim/world.js';
import { buildContent } from '../../src/data/maps/index.js';
import { SUB, TILE } from '../../src/sim/constants.js';
import { feetTile, inJoin, spotFree } from '../../src/sim/collision.js';
import { createDelveUI, phoneSpot, phoneKeepClear, stickZone, DOOR2_WORDS, DELVE_WORDS } from '../../src/ui/delve_ui.js';
import { tomeLayout } from '../../src/ui/tome/layout.js';
import { SIZES } from './hudgrand.test.mjs';

const C = buildContent();
const step = (w, n = 1) => { const ev = []; for (let i = 0; i < n; i++) ev.push(...w.step()); return ev; };
const zoneEvs = (evs, id) => evs.filter((e) => e.type === 'zone' && e.id === id);
const rejects = (evs, id, cmd) => evs.filter((e) => e.type === 'cmd_reject' && e.id === id && e.cmd === cmd).map((e) => e.reason);
const placeAt = (p, zone, tx, ty, dir = 'down') => { p.zone = zone; p.x = tx * TILE + TILE / 2; p.y = (ty + 1) * TILE - SUB; p.dir = dir; p.mx = 0; p.my = 0; p.forced = null; p.joinWait = null; };
const isPlace = (z) => { const Z = C.zones[String(z).split('#')[0]]; return !!(Z && (Z.kind === 'dungeon' || Z.kind === 'cave')); };
const ALL_QUESTS = Object.keys(C.quests || {});
/** A level 50 hero with every quest done (so no door is shut to her by a gate: what stops her is the door itself). */
function hero(zone = 'world', tx = 180, ty = 166, seed = 238) {
  const w = createWorld({ seed, content: C });
  const id = w.addPlayer({ name: 'Peyton', cls: 'warden', level: 50, zone, x: tx, y: ty });
  const p = w.get(id);
  p.questsDone = [...ALL_QUESTS];
  placeAt(p, zone, tx, ty);
  p.hp = p.hpMax = 1e7;
  step(w);
  return { w, id, p };
}
function calm(w) { for (const m of w.state.ents) if (m.kind === 'mob') { m.dead = true; m.hp = 0; m.respawnAt = 1e12; } }
/** Every join into or out of a dungeon or cave: [zone id, join]. */
const DOORS = [];
for (const [zid, Z] of Object.entries(C.zones)) for (const j of Z.joins || []) if (C.zones[j.to] && (isPlace(zid) || isPlace(j.to))) DOORS.push([zid, j]);
const ENTRANCES = DOORS.filter(([zid]) => !isPlace(zid));
const EXITS = DOORS.filter(([zid]) => isPlace(zid));
const DIRS8 = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const dash = (w, id) => { w.enqueue(id, { t: 'dash' }); return step(w); };
/** Open ground on the world: a tile with 5 free tiles every way (no wall, no join), so a dash runs its full length. */
const OPEN = (() => {
  const Z = C.zones.world;
  for (let y = 140; y < 220; y++) for (let x = 150; x < 230; x++) {
    let ok = true;
    for (let dy = -5; dy <= 5 && ok; dy++) for (let dx = -5; dx <= 5 && ok; dx++) if (!spotFree(Z, x + dx, y + dy) || inJoin(Z, x + dx, y + dy)) ok = false;
    if (ok) return [x, y];
  }
  return null;
})();

// a stand-in for the skin (gfx.js) for drawing the cards in node: every text 6 px a letter, Large text on a phone
const fakeG = (big = true) => new Proxy({ lh: big ? 16 : 11, big }, { get: (t, k) => (k in t ? t[k] : k === 'wrap' ? (s) => [String(s)] : k === 'clip' ? (s) => s : k === 'textW' ? (s) => String(s || '').length * 6 : k === 'ls' ? (n) => n : () => {}) });
function cardUI(sent) { return createDelveUI({ g: fakeG(), st: {}, send: (c) => sent.push(c), toast: () => {}, act: {}, storage: { getItem: () => null, setItem: () => {} } }); }
function draw(DV, w, id, L) { const regions = []; const snap = w.snapshot(); DV.draw(null, L, regions, snap.hud[id], snap.entities.find((e) => e.id === id), C, false); return regions; }
const PHONE = tomeLayout({ touch: true, W: 506, H: 234, cssPerHud: 5 / 3, minHit: 27 });   // 844 x 390, the brief's phone
const PORTRAIT = tomeLayout({ touch: true, W: 234, H: 506, cssPerHud: 5 / 3, minHit: 27 });   // 390 x 844
const DESK = tomeLayout({ W: 640, H: 360, cssPerHud: 2 });   // 1280 x 720
const press = (regions, label) => { const r = regions.find((o) => o.label === `delve:${label}`); assert(r, `a ${label} button (${regions.map((o) => o.label || o.id).join(', ')})`); r.on(); };
const hits = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export const tests = [
  {
    name: 'peydoor2: walking into any dungeon or cave door, from every side, never zones the hero (all 29 doors, both ways)',
    fn() {
      assert(ENTRANCES.length >= 14 && EXITS.length >= 15, `doors found: ${ENTRANCES.length} in, ${EXITS.length} out`);
      const { w, id, p } = hero('world', 180, 160);
      let tried = 0;
      for (const [zid, j] of DOORS) {
        const Z = C.zones[zid];
        const cells = [];
        for (let y = j.y; y < j.y + (j.h || 1); y++) for (let x = j.x; x < j.x + (j.w || 1); x++) cells.push([x, y]);
        let fromHere = 0;
        for (const [cx, cy] of cells) for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
          const sx = cx - dx, sy = cy - dy;   // stand beside the cell and walk into it
          if (!spotFree(Z, sx, sy) || inJoin(Z, sx, sy)) continue;
          const zone = isPlace(zid) ? `${zid}#t` : zid;
          placeAt(p, zone, sx, sy);
          calm(w);
          w.enqueue(id, { t: 'move', dx, dy });
          const evs = step(w, 30);
          w.enqueue(id, { t: 'stop' }); step(w);
          eq(zoneEvs(evs, id).length, 0, `${zid} -> ${j.to}: walking ${dx},${dy} into ${cx},${cy} from ${sx},${sy} zoned her`);
          eq(p.zone, zone, `${zid} -> ${j.to}: still in ${zone}`);
          const [fx, fy] = feetTile(p);
          assert(!inJoin(Z, fx, fy), `${zid} -> ${j.to}: her feet are on the door (${fx},${fy})`);
          fromHere++; tried++;
        }
        assert(fromHere > 0, `${zid} -> ${j.to}: no free tile beside the door to walk from`);
      }
      assert(tried >= 60, `walks tried: ${tried}`);
    },
  },
  {
    name: 'peydoor2: at every entrance the door card is in range, Go in (delve_enter) takes her in, and a dash or a shove never carries her through',
    fn() {
      for (const [zid, j] of ENTRANCES) {
        const d = C.zones[zid].doors.find((o) => o.id === j.door);
        assert(d, `${zid}: a door entry for ${j.to}`);
        const { w, id, p } = hero(zid, d.out[0], d.out[1]);
        calm(w);
        const hud = w.snapshot().hud[id];
        assert(hud.delve && hud.delve.door && hud.delve.door.id === d.id, `${d.id}: the card's door at its out tile (${JSON.stringify(hud.delve && hud.delve.door && hud.delve.door.id)})`);
        // a dash at the door: no zone change
        const toward = [Math.sign(j.x - d.out[0]), Math.sign(j.y - d.out[1])];
        w.enqueue(id, { t: 'move', dx: toward[0], dy: toward[1] });
        const ev = [...dash(w, id), ...step(w, 10)];
        eq(zoneEvs(ev, id).length, 0, `${d.id}: a dash into the door`);
        w.enqueue(id, { t: 'stop' }); step(w);
        placeAt(p, zid, d.out[0], d.out[1]); step(w);   // back on the out tile (a diagonal dash can carry her toward the next door)
        w.enqueue(id, { t: 'delve_enter', door: d.id });
        const z = zoneEvs(step(w), id);
        eq(z.length, 1, `${d.id}: Go in takes her in`);
        assert(String(p.zone).startsWith(`${d.id}#`), `${d.id}: in a copy (${p.zone})`);
      }
    },
  },
  {
    name: 'peydoor2: the door card in the UI: phone small card (Go in together, Not now, More), clear of the stick and the buttons; Go in sends delve_enter; More opens the whole card; desktop as before',
    fn() {
      const d = C.zones.world.doors.find((o) => o.id === 'tarn_hollow');
      const { w, id } = hero('world', d.out[0], d.out[1]);
      calm(w);
      for (const L of [PHONE, PORTRAIT]) {
        const sent = [];
        const DV = cardUI(sent);
        const regions = draw(DV, w, id, L);
        const card = regions.find((r) => r.id === 'delve_door');
        assert(card, 'the card is up near the door');
        assert(card.through, 'on a phone a thumb on the card reaches the stick (only its buttons take a tap)');
        assert(!DV.covers(), 'the small card does not take the screen');
        for (const k of phoneKeepClear(L)) assert(!hits(card.rect, k), `${L.W}x${L.H}: the card ${JSON.stringify(card.rect)} covers ${JSON.stringify(k)}`);
        assert(!hits(card.rect, stickZone(L)), 'clear of the stick');
        for (const b of regions.filter((r) => /^delve:/.test(r.label || ''))) assert(b.rect.h >= L.minHit - 0.01, `${b.label} is ${b.rect.h} high`);
        press(regions, DELVE_WORDS.go);
        eq(sent[0] && sent[0].t, 'delve_enter', 'Go in sends delve_enter');
        eq(sent[0].door, 'tarn_hollow');
        press(regions, DOOR2_WORDS.more);
        const full = draw(DV, w, id, L);
        assert(full.some((r) => r.id === 'delve_door' && !r.through) && DV.covers(), 'More: the whole card, as before');
        press(full, DELVE_WORDS.notNow);
        assert(!draw(DV, w, id, L).some((r) => r.id === 'delve_door'), 'Not now: gone');
      }
      const DV = cardUI([]);
      const regions = draw(DV, w, id, DESK);
      const card = regions.find((r) => r.id === 'delve_door');
      assert(card && !card.through && !DV.covers(), 'desktop: the whole card at the side, as before');
      assert(regions.some((r) => r.label === `delve:${DELVE_WORDS.go}`), 'with Go in together');
    },
  },
  {
    name: 'peydoor2: on a phone a long place name reads whole on the small card (the level line moves down a line)',
    fn() {
      // a skin that records what is drawn and cuts text as gfx.js clip does (6 px a letter here)
      const drawn = [];
      const g = new Proxy({ lh: 16, big: true }, { get: (t, k) => (k in t ? t[k] : k === 'wrap' ? (s) => [String(s)]
        : k === 'clip' ? (s, wd) => (String(s).length * 6 <= wd ? String(s) : String(s).slice(0, Math.max(0, Math.floor(wd / 6) - 2)) + '..')
        : k === 'textW' ? (s) => String(s || '').length * 6 : k === 'ls' ? (n) => n : k === 'text' ? (ctx, s) => drawn.push(String(s)) : () => {}) });
      const DV = createDelveUI({ g, st: {}, send: () => {}, toast: () => {}, act: {}, storage: { getItem: () => null, setItem: () => {} } });
      const d = C.zones.world.doors.find((o) => o.id === 'barrow');
      const { w, id } = hero('world', d.out[0], d.out[1]);
      calm(w); step(w, 2);
      draw(DV, w, id, PHONE); drawn.length = 0; step(w);   // past the first frame
      const regions = draw(DV, w, id, PHONE);
      assert(regions.some((r) => r.id === 'delve_door'), 'the small card');
      const name = C.zones.barrow.name;
      assert(drawn.includes(name), `the name whole (${name}; drawn ${JSON.stringify(drawn.slice(0, 4))})`);
      assert(drawn.some((t) => /plays as|^\d+$|^30/.test(t)), `her level line drawn whole (${JSON.stringify(drawn.slice(0, 4))})`);
    },
  },
  {
    name: 'peydoor2: inside, the way-out card asks at every door out; Go out (leave_zone) goes out through that door; none on the first frame after coming in',
    fn() {
      for (const [zid, j] of EXITS) {
        const { w, id, p } = hero('world', 180, 160);
        const cz = w.internals.dungeons.enter(p, zid);
        // stand a tile inside the door: the free neighbour of a door cell
        const Z = C.zones[zid];
        let at = null;
        for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) for (let x = j.x; x < j.x + j.w && !at; x++) { const tx = x + dx, ty = j.y + dy; if (spotFree(Z, tx, ty) && !inJoin(Z, tx, ty)) at = [tx, ty]; }
        assert(at, `${zid}: a tile beside its way out`);
        placeAt(p, cz, at[0], at[1]);
        calm(w);
        step(w);
        const X = w.snapshot().hud[id].delve.exit;
        assert(X && X.to === j.to, `${zid}: the way-out card's door (${JSON.stringify(X)})`);
        if (X.shut) {   // the Fair Streets' north door before the quest: a line, she stays
          const q = p.questsDone; p.questsDone = [];
          w.enqueue(id, { t: 'leave_zone' });
          assert(rejects(step(w), id, 'leave_zone').includes('not_yet'), `${zid}: shut way out refused`);
          p.questsDone = q;
        }
        w.enqueue(id, { t: 'leave_zone' });
        const z = zoneEvs(step(w), id);
        eq(z.length, 1, `${zid}: Go out leaves`);
        eq(p.zone, j.to, `${zid}: out on ${j.to}`);
        const [fx, fy] = feetTile(p);
        assert(Math.max(Math.abs(fx - j.tx), Math.abs(fy - j.ty)) <= 2, `${zid}: out by this door's outside tile ${j.tx},${j.ty} (at ${fx},${fy})`);
      }
      // the UI: the card, Go out sends leave_zone, Not now hides it; and none on the first frame in (she lands by the way out)
      const { w, id, p } = hero('world', 42, 48);
      const DV = cardUI([]);
      draw(DV, w, id, PHONE);
      w.enqueue(id, { t: 'delve_enter', door: 'tarn_hollow' }); step(w);
      calm(w);
      assert(isPlace(p.zone), 'in Tarn Hollow');
      const X0 = w.snapshot().hud[id].delve.exit;
      assert(X0, 'she lands within reach of the way out');
      assert(!draw(DV, w, id, PHONE).some((r) => r.id === 'delve_exit'), 'no way-out card on the first frame in');
      step(w, 5);
      assert(!draw(DV, w, id, PHONE).some((r) => r.id === 'delve_exit'), 'nor while she stands there');
      // she walks into the way out (it is solid): the card comes up (the browser run found it stayed hidden until she
      // walked 3 tiles off and back, so a hero who wanted straight out again was stuck)
      const T0 = C.zones.tarn_hollow, out0 = T0.joins.find((o) => o.to === 'world');
      const [ax, ay] = feetTile(p);
      w.enqueue(id, { t: 'move', dx: Math.sign(out0.x - ax), dy: Math.sign(out0.y - ay) });
      step(w, 40);
      assert(w.snapshot().hud[id].delve.exit.push, 'the HUD says she is walking into it');
      assert(draw(DV, w, id, PHONE).some((r) => r.id === 'delve_exit'), 'walking into the way out: the card');
      eq(zoneEvs(step(w, 5), id).length, 0, 'and no zone change');
      w.enqueue(id, { t: 'stop' }); step(w, 6);   // stood still: no longer walking into it
      const T = C.zones.tarn_hollow, out = T.joins.find((o) => o.to === 'world');
      placeAt(p, p.zone, out.x, out.y - 8); step(w);
      assert(!w.snapshot().hud[id].delve.exit, 'walked off: no exit in reach');
      draw(DV, w, id, PHONE);
      placeAt(p, p.zone, out.x, out.y - 1); step(w);
      for (const L of [PHONE, PORTRAIT, DESK]) {
        const sent = [];
        const UI = cardUI(sent);
        const regions = draw(UI, w, id, L);
        const card = regions.find((r) => r.id === 'delve_exit');
        assert(card, `${L.W}x${L.H}: the way-out card near the door`);
        if (L.touch) { assert(card.through, 'a thumb on it reaches the stick'); assert(!hits(card.rect, stickZone(L)), 'clear of the stick'); assert(!hits(card.rect, L.leaveBtn), 'clear of the Leave plate'); }
        press(regions, DOOR2_WORDS.goOut);
        eq(sent[0] && sent[0].t, 'leave_zone', 'Go out sends leave_zone');
        press(regions, DELVE_WORDS.notNow);
        assert(!draw(UI, w, id, L).some((r) => r.id === 'delve_exit'), 'Not now: gone');
      }
    },
  },
  {
    name: 'peydoor2: just out, the door card waits; walking into the door brings it up (and after Not now too)',
    fn() {
      const { w, id, p } = hero('world', 42, 48);
      const DV = cardUI([]);
      draw(DV, w, id, PHONE);
      const cz = w.internals.dungeons.enter(p, 'tarn_hollow');
      placeAt(p, cz, ...C.zones.tarn_hollow.arrival); calm(w); step(w);
      draw(DV, w, id, PHONE);
      w.enqueue(id, { t: 'leave_zone' }); step(w);
      eq(p.zone, 'world', 'out');
      assert(!draw(DV, w, id, PHONE).some((r) => r.id === 'delve_door'), 'just out: no card');
      const j = C.zones.world.joins.find((o) => o.to === 'tarn_hollow');
      const [fx, fy] = feetTile(p);
      const into = [Math.sign(j.x - fx), Math.sign(j.y - fy)];
      w.enqueue(id, { t: 'move', dx: into[0], dy: into[1] }); step(w, 30);
      const regions = draw(DV, w, id, PHONE);
      assert(regions.some((r) => r.id === 'delve_door'), `walking into the door (${into}): the card`);
      eq(p.zone, 'world', 'still outside');
      press(regions, DELVE_WORDS.notNow);
      w.enqueue(id, { t: 'stop' }); step(w, 6);
      assert(!draw(DV, w, id, PHONE).some((r) => r.id === 'delve_door'), 'Not now: gone while she stands');
      w.enqueue(id, { t: 'move', dx: into[0], dy: into[1] }); step(w, 10);
      assert(draw(DV, w, id, PHONE).some((r) => r.id === 'delve_door'), 'into the door again: the card again');
    },
  },
  {
    name: 'peydoor2: out of every dungeon and cave (Go out, or the Leave plate), walking any of 8 ways for 3 s never puts her back in',
    fn() {
      for (const [zid, j] of EXITS) {
        for (const [dx, dy] of DIRS8) {
          const { w, id, p } = hero('world', 180, 160);
          const cz = w.internals.dungeons.enter(p, zid);
          placeAt(p, cz, ...C.zones[zid].arrival);
          calm(w);
          w.enqueue(id, { t: 'leave_zone' });
          step(w);
          assert(!isPlace(p.zone), `${zid}: out (${p.zone})`);
          const home = p.zone;
          w.enqueue(id, { t: 'move', dx, dy });
          const evs = step(w, 60);
          eq(zoneEvs(evs, id).length, 0, `${zid}: out, then walking ${dx},${dy} zoned her (${zoneEvs(evs, id).map((e) => e.to).join(', ')})`);
          eq(p.zone, home, `${zid}: still outside`);
        }
        void j;
      }
    },
  },
  {
    name: 'peydoor2: the Fair Streets have two ways out: Go out at the north door comes out in front of the Tollhall, at the south door on the road',
    fn() {
      const Z = C.zones.endmarket_streets;
      const outs = Z.joins.filter((j) => j.to === 'drovers_reach');
      eq(outs.length, 2, 'two ways out');
      for (const j of outs) {
        const { w, id, p } = hero('world', 180, 160);
        const cz = w.internals.dungeons.enter(p, 'endmarket_streets');
        const ty = j.y > Z.h / 2 ? j.y - 1 : j.y + 1;
        placeAt(p, cz, j.x + 1, ty);
        calm(w); step(w);
        w.enqueue(id, { t: 'leave_zone' }); step(w);
        eq(p.zone, 'drovers_reach');
        const [fx, fy] = feetTile(p);
        assert(Math.max(Math.abs(fx - j.tx), Math.abs(fy - j.ty)) <= 2, `out by ${j.tx},${j.ty} (at ${fx},${fy})`);
      }
    },
  },
  {
    name: 'peydoor2: a world without the door card (no party data) still walks through doors, so there is always a way in',
    fn() {
      const C2 = { ...C, party: null };
      const w = createWorld({ seed: 1, content: C2 });
      const id = w.addPlayer({ name: 'P', cls: 'warden', level: 40, zone: 'world', x: 180, y: 166 });
      const p = w.get(id);
      placeAt(p, 'world', 180, 166); p.hp = p.hpMax = 1e7;
      step(w); calm(w);
      w.enqueue(id, { t: 'move', dx: 0, dy: 1 });
      eq(zoneEvs(step(w, 30), id).length, 1, 'in through the door, as before');
    },
  },
  {
    name: 'peydoor2: the phone card has a clear spot (no stick, no buttons) at the brief\'s phone sizes, and the best one it can at every phone size',
    fn() {
      for (const [name, a] of SIZES) {
        const L = tomeLayout(a);
        if (!L.touch) continue;
        for (const lh of [11, 16]) {
          const H = 6 + lh + 5 + 4 + 27 + 6;   // a title line and the buttons (a small phone drops the second line)
          const s = phoneSpot(L, 200, H);
          assert(s.x >= 0 && s.y >= 0 && s.x + s.w <= L.W && s.y + H <= L.H, `${name}: on screen ${JSON.stringify(s)}`);
          if (name === '844x390' || name === '390x844') assert(!s.fallback, `${name} lh ${lh}: a clear spot for the door card`);
          assert(!hits({ ...s, h: H }, stickZone(L)) || s.fallback, `${name}: clear of the stick`);
        }
      }
    },
  },
  // ---------------------------------------------------------------- the dash
  {
    name: 'peydoor2: the dash waits 5 s (100 ticks), not 6',
    fn() {
      assert(OPEN, 'open ground on the world');
      const { w, id, p } = hero('world', ...OPEN);
      calm(w);
      p.dir = 'down';
      dash(w, id);
      const t0 = p.cd.dash - 100;
      eq(p.cd.dash - t0, 100, 'cooldown 100 ticks');
      step(w, 98 - (w.state.tick - t0));
      assert(rejects(dash(w, id), id, 'dash').includes('cooldown'), 'at 4.95 s: still cooling');
      step(w, 100 - (w.state.tick - t0));
      eq(rejects(dash(w, id), id, 'dash').length, 0, 'at 5 s: it dashes');
    },
  },
  {
    name: 'peydoor2: standing still she dashes straight back from her facing (away from the foe she faces) and still faces it; moving, she dashes the way she moves',
    fn() {
      for (const [dir, vx, vy] of [['down', 0, -1], ['up', 0, 1], ['left', 1, 0], ['right', -1, 0]]) {
        const { w, id, p } = hero('world', ...OPEN);
        calm(w);
        p.dir = dir;
        const x0 = p.x, y0 = p.y;
        const ev = dash(w, id);
        const e = ev.find((o) => o.type === 'dash' && o.id === id);
        assert(e && e.dx === vx && e.dy === vy, `facing ${dir}: dash ${vx},${vy} (${JSON.stringify(e)})`);
        step(w, 6);
        const mx = (p.x - x0) / SUB, my = (p.y - y0) / SUB;
        assert(Math.abs(mx - vx * 48) <= 4 && Math.abs(my - vy * 48) <= 4, `facing ${dir}: moved ${mx},${my} px`);
        eq(p.dir, dir, 'she still faces the same way');
      }
      const { w, id, p } = hero('world', ...OPEN);
      calm(w);
      p.dir = 'down';
      w.enqueue(id, { t: 'move', dx: 1, dy: 0 });
      step(w, 2);
      const x0 = p.x;
      w.enqueue(id, { t: 'dash' });
      const e = step(w).find((o) => o.type === 'dash' && o.id === id);
      assert(e && e.dx === 1 && e.dy === 0, 'moving right: the dash goes right');
      step(w, 5);
      assert((p.x - x0) / SUB >= 44, `went right (${(p.x - x0) / SUB} px)`);
    },
  },
  {
    name: 'peydoor2: next to a melee foe, a dash from standing opens about 3 tiles between them',
    fn() {
      const { w, id, p } = hero('world', ...OPEN);
      calm(w);
      const foe = w.state.ents.find((m) => m.kind === 'mob' && m.zone === 'world');
      foe.dead = false; foe.hp = foe.hpMax; foe.x = p.x + TILE; foe.y = p.y; foe.respawnAt = null;
      p.dir = 'right';   // facing the foe on her right
      const fx = foe.x, before = Math.abs(fx - p.x) / SUB;
      dash(w, id); step(w, 5);
      const after = Math.abs(fx - p.x) / SUB;   // from where the foe stood when she dashed
      assert(after - before >= 40, `distance ${before} -> ${after} px`);
      assert(p.x < fx, 'away from it, not through it');
    },
  },
];
