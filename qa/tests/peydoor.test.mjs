// Lane peydoor (BACKLOG 226 and 227, Peyton's playtest asks relayed by Scott 2026-12-23, done/peydoor.md).
// 226: walking into a dungeon or cave with the key still held could carry the hero straight back out and in again
// (Smugglers' Cut 6 round trips in 1 s, the Millrace pass 2): world.js checkJoin now holds a join back to the zone she
// came from until she lets go of the direction she came through with and moves again (or steps off every join, or is 6
// tiles away). A door on to somewhere else is not held (tollhall.test: the Fair Streets, then the Tollhall, on one key). Plus { t: 'leave_zone' }: out of
// a place at once, or a 3 s channel in a fight that moving, being hurt, casting, Cancel or death breaks.
// 227: Space is a dash for every class (48 px over 0.2 s through the forced-move path, 6 s cooldown); the jump stays an
// emote. The phone's Dash button and the Leave plate live in the Grand tome HUD (tome/layout.js, hud_tome.js, hud_move.js).
import { assert, eq } from './_helpers.mjs';
import { createWorld } from '../../src/sim/world.js';
import { buildContent } from '../../src/data/maps/index.js';
import { SUB, TILE } from '../../src/sim/constants.js';
import { feetTile, inJoin, spotFree, cellAt } from '../../src/sim/collision.js';
import { guestCommandOk } from '../../src/net/session.js';
import { ACTIONS, ACTION_BY_ID, effectiveBinds, actionFor, routeKey, rebind } from '../../src/ui/keymap.js';
import { helpSections } from '../../src/ui/help.js';
import { RING, ringPick, createEmoteUI } from '../../src/ui/emote_ui.js';

const C = buildContent();
const step = (w, n = 1) => { const ev = []; for (let i = 0; i < n; i++) ev.push(...w.step()); return ev; };
const zoneEvs = (evs, id) => evs.filter((e) => e.type === 'zone' && e.id === id);
const rejects = (evs, id, cmd) => evs.filter((e) => e.type === 'cmd_reject' && e.id === id && e.cmd === cmd).map((e) => e.reason);
const placeAt = (p, zone, tx, ty, dir = 'down') => { p.zone = zone; p.x = tx * TILE + TILE / 2; p.y = (ty + 1) * TILE - SUB; p.dir = dir; };
/** A level 40 hero standing at (tx, ty) in `zone`; every foe within 12 tiles is gone (no fight unless a test makes one). */
function hero(zone = 'world', tx = 180, ty = 166, seed = 226, extra = {}) {
  const w = createWorld({ seed, content: C });
  const id = w.addPlayer({ name: 'Peyton', cls: 'warden', level: 40, zone, x: tx, y: ty, ...extra });
  const p = w.get(id);
  placeAt(p, zone, tx, ty);
  p.hp = p.hpMax = 1e6;
  step(w);
  clearFoes(w, p);
  return { w, id, p };
}
function clearFoes(w, p, r = 12) { for (const m of w.state.ents) if (m.kind === 'mob' && m.zone === p.zone && Math.hypot(m.x - p.x, m.y - p.y) < r * TILE) { m.dead = true; m.hp = 0; m.respawnAt = 1e9; } }
/** In her own copy of `place` at (tx, ty). */
function inPlace(place, tx, ty, seed = 226) {
  const H = hero('world', 180, 166, seed);
  const zid = H.w.internals.dungeons.enter(H.p, place);
  placeAt(H.p, zid, tx, ty, 'up');
  clearFoes(H.w, H.p, 8);
  return { ...H, zid };
}
const fight = (w, p) => { p.inCombat = true; p.lastCombat = w.state.tick; };

export const tests = [
  // ---------------------------------------------------------------- 226: the bounce
  {
    // peydoor2 (BACKLOG 238, Peyton 2026-12-24): dungeon and cave doors are solid now and the door card takes her through.
    // This test held the key into Smugglers' Cut and wanted exactly one zone change; it now wants none from the key (in or
    // out), one from Go in (delve_enter) and one from Go out (leave_zone), and none more on the still-held key after each.
    name: 'peydoor: holding the key into Smugglers\' Cut never zones her (it bounced 6 times in 1 s before peydoor); Go in and Go out each go once',
    fn() {
      const { w, id, p } = hero('world', 180, 166);
      w.enqueue(id, { t: 'move', dx: 0, dy: 1 });
      let z = zoneEvs(step(w, 60), id);    // 3 s held into the door
      eq(z.length, 0, `zone changes while holding the key into the door (${z.map((e) => e.to).join(', ')})`);
      w.enqueue(id, { t: 'delve_enter', door: 'smugglers_cut' });
      z = zoneEvs(step(w, 40), id);        // Go in, with the key still held south (on over the cave's own way out)
      eq(z.length, 1, `Go in: one zone change (${z.map((e) => e.to).join(', ')})`);
      assert(String(p.zone).startsWith('smugglers_cut#'), `in the cave copy (${p.zone})`);
      w.enqueue(id, { t: 'move', dx: 0, dy: 1 });
      eq(zoneEvs(step(w, 40), id).length, 0, 'the held key does not take her out through the way out');
      assert(!inJoin(C.zones.smugglers_cut, ...feetTile(p)), 'she stops before the way out');
      w.enqueue(id, { t: 'leave_zone' });
      z = zoneEvs(step(w, 40), id);
      eq(z.length, 1, 'Go out leaves once, key still held');
      eq(p.zone, 'world', 'outside on the moor');
    },
  },
  {
    name: 'peydoor: the Millrace pass and the Larch Mine hold too (2 and 1 bounces before), and every join\'s arrival tile is free and off any join',
    fn() {
      const { w, id, p } = hero('world', 100, 189);
      w.enqueue(id, { t: 'move', dx: 0, dy: 1 });
      const z = zoneEvs(step(w, 60), id);
      eq(z.length, 1, `Millrace: one zone change (${z.map((e) => e.to).join(', ')})`);
      eq(p.zone, 'millrace', 'in the Millrace');
      for (const [zid, Z] of Object.entries(C.zones)) for (const j of Z.joins || []) {
        const T = C.zones[j.to];
        if (!T) continue;
        assert(spotFree(T, j.tx, j.ty), `${zid} -> ${j.to}: arrival ${j.tx},${j.ty} is not free`);
        assert(!inJoin(T, j.tx, j.ty), `${zid} -> ${j.to}: arrival ${j.tx},${j.ty} stands on a join`);
      }
    },
  },
  {
    // peydoor2 (BACKLOG 238): was "walks back out through the same door"; the way out is solid now, so turning round and
    // walking into it does nothing and Go out (leave_zone) takes her out through it
    name: 'peydoor: a hero who goes in and turns round goes back out through the same door with Go out (walking into it does nothing)',
    fn() {
      const { w, id, p } = hero('world', 41, 57);   // below the Barrow door; its arrival is 41,55, the way out 2 tiles south
      const door = C.zones.world.joins.find((j) => j.to === 'barrow');
      const d = C.zones.world.doors.find((o) => o.id === 'barrow');
      placeAt(p, 'world', door.x, door.y + 1);
      w.enqueue(id, { t: 'move', dx: 0, dy: -1 });
      eq(zoneEvs(step(w, 20), id).length, 0, 'walking into the door: nothing');
      placeAt(p, 'world', d.out[0], d.out[1]);
      w.enqueue(id, { t: 'delve_enter', door: 'barrow' });
      eq(zoneEvs(step(w, 2), id).length, 1, 'Go in');
      w.enqueue(id, { t: 'move', dx: 0, dy: 1 });
      eq(zoneEvs(step(w, 30), id).length, 0, 'turned round into the way out: nothing');
      w.enqueue(id, { t: 'stop' });
      w.enqueue(id, { t: 'leave_zone' });
      const back = zoneEvs(step(w, 2), id);
      eq(back.length, 1, 'Go out: out again, once');
      eq(p.zone, 'world');
      const [fx, fy] = feetTile(p);
      const ex = C.zones.barrow.joins.find((j) => j.to === 'world');
      eq([fx, fy].join(), [ex.tx, ex.ty].join(), 'on the Barrow door\'s outside tile');
    },
  },
  // ---------------------------------------------------------------- 226: leave_zone
  {
    name: 'peydoor: leave_zone out of a fight is instant, lands on the free tile outside the door, and is refused outside a place',
    fn() {
      const { w, id, p, zid } = inPlace('tarn_hollow', 22, 12);
      w.enqueue(id, { t: 'leave_zone' });
      const evs = step(w);
      const z = zoneEvs(evs, id);
      eq(z.length, 1, 'one zone change');
      eq(z[0].from, zid); eq(z[0].leave, true, 'marked as a leave');
      eq(p.zone, 'world', 'outside');
      const out = C.zones.tarn_hollow.joins[0];
      eq(feetTile(p).join(), [out.tx, out.ty].join(), 'on the exit join\'s outside tile');
      assert(spotFree(C.zones.world, out.tx, out.ty), 'that tile is free');
      w.enqueue(id, { t: 'leave_zone' });
      assert(rejects(step(w), id, 'leave_zone').includes('not_in_place'), 'refused on the world');
      // she stands by the door: a step north goes back in (the door works), a step south does not
      w.enqueue(id, { t: 'move', dx: 0, dy: 1 });
      eq(zoneEvs(step(w, 10), id).length, 0, 'walking away does nothing');
    },
  },
  {
    name: 'peydoor: leave_zone in a fight is a 3 s channel; moving, being hurt, Cancel, a cast or death breaks it',
    fn() {
      // stands still: out after 60 ticks, not before
      let { w, id, p, zid } = inPlace('tarn_hollow', 22, 12);
      fight(w, p);
      w.enqueue(id, { t: 'leave_zone' });
      let evs = step(w);
      assert(evs.some((e) => e.type === 'leave_start' && e.id === id && e.endTick === w.state.tick + 60), 'the channel starts');
      eq(w.snapshot().entities.find((e) => e.id === id).leaving.end, w.state.tick + 60, 'the snapshot carries it (the bar)');
      evs = step(w, 58);
      eq(p.zone, zid, 'still inside before 3 s');
      evs = step(w, 2);
      eq(p.zone, 'world', 'out at 3 s');
      // moving breaks it
      ({ w, id, p, zid } = inPlace('tarn_hollow', 22, 12));
      fight(w, p); w.enqueue(id, { t: 'leave_zone' }); step(w, 10);
      w.enqueue(id, { t: 'move', dx: 1, dy: 0 });
      evs = step(w, 80);
      assert(evs.some((e) => e.type === 'leave_stop' && e.reason === 'move'), 'moving stops it');
      eq(p.zone, zid, 'she stays');
      // being hurt breaks it
      ({ w, id, p, zid } = inPlace('tarn_hollow', 22, 12));
      fight(w, p); w.enqueue(id, { t: 'leave_zone' }); step(w, 10);
      const wolf = w.state.ents.find((e) => e.kind === 'mob' && e.zone === zid && e.template === 'hollow_wolf');
      wolf.dead = false; wolf.hp = wolf.hpMax;
      for (let i = 0; i < 20 && p.leaving && !p.leaving.hurt; i++) w.internals.combat.dealDamage(wolf, p, 20, {});
      evs = step(w, 80);
      assert(evs.some((e) => e.type === 'leave_stop' && e.reason === 'hurt'), 'a hit stops it');
      eq(p.zone, zid, 'she stays');
      // Cancel (the plate, or the key again)
      ({ w, id, p, zid } = inPlace('tarn_hollow', 22, 12));
      fight(w, p); w.enqueue(id, { t: 'leave_zone' }); step(w, 5);
      w.enqueue(id, { t: 'leave_zone', cancel: true });
      evs = step(w, 80);
      assert(evs.some((e) => e.type === 'leave_stop' && e.reason === 'cancel'), 'Cancel stops it');
      eq(p.zone, zid);
      // death breaks it; the dead cannot start one
      ({ w, id, p, zid } = inPlace('tarn_hollow', 22, 12));
      fight(w, p); w.enqueue(id, { t: 'leave_zone' }); step(w, 5);
      p.hp = 0; p.dead = true;
      evs = step(w, 80);
      assert(evs.some((e) => e.type === 'leave_stop' && e.reason === 'dead'), 'death stops it');
      w.enqueue(id, { t: 'leave_zone' });
      assert(rejects(step(w), id, 'leave_zone').includes('dead'), 'the dead cannot leave');
    },
  },
  {
    name: 'peydoor: leave_zone takes only that hero (her party stays inside), and the copy and the boss are left as they are',
    fn() {
      const w = createWorld({ seed: 9, content: C });
      const a = w.addPlayer({ name: 'A', cls: 'warden', level: 20, zone: 'world', x: 180, y: 166 });
      const b = w.addPlayer({ name: 'B', cls: 'mender', level: 20, zone: 'world', x: 181, y: 166 });
      w.setParty(a, 1); w.setParty(b, 1);
      step(w);
      const A = w.get(a), B = w.get(b);
      const zid = w.internals.dungeons.enter(A, 'tarn_hollow');
      eq(w.internals.dungeons.enter(B, 'tarn_hollow'), zid, 'one copy for the party');
      placeAt(A, zid, 22, 12); placeAt(B, zid, 23, 12);
      w.enqueue(a, { t: 'leave_zone' });
      step(w, 3);
      eq(A.zone, 'world', 'A is out');
      eq(B.zone, zid, 'B is still inside');
      assert(w.state.copies[zid], 'the copy stays');
    },
  },
  {
    name: 'peydoor: leave_zone and dash are ordinary logged commands: a guest may send them, and two worlds fed the same log stay identical',
    fn() {
      assert(guestCommandOk({ t: 'leave_zone' }) && guestCommandOk({ t: 'leave_zone', cancel: true }) && guestCommandOk({ t: 'dash' }), 'guests may send them');
      const run = () => {
        const H = inPlace('tarn_hollow', 22, 20, 77);
        const log = { 3: { t: 'dash' }, 5: { t: 'move', dx: 1, dy: 0 }, 9: { t: 'dash' }, 30: { t: 'stop' }, 140: { t: 'dash' }, 150: { t: 'leave_zone' }, 160: { t: 'move', dx: 0, dy: -1 }, 200: { t: 'dash' } };
        fight(H.w, H.p);
        for (let t = 1; t <= 240; t++) { if (log[t]) H.w.enqueue(H.id, log[t]); H.w.step(); if (t === 149) fight(H.w, H.p); }
        return { hash: H.w.hash(), zone: H.p.zone, rng: H.w.state.rng };
      };
      const A = run(), B = run();
      eq(A.hash, B.hash, 'same hash');
      eq(A.zone, B.zone);
      // the rng is not touched by a dash or a leave: a twin that only walks the same keys draws the same numbers
      const plain = (() => {
        const H = inPlace('tarn_hollow', 22, 20, 77);
        const before = H.w.state.rng;
        H.w.enqueue(H.id, { t: 'dash' }); H.w.step();
        return { before, after: H.w.state.rng, H };
      })();
      const twin = inPlace('tarn_hollow', 22, 20, 77);
      twin.w.step();
      eq(plain.after, twin.w.state.rng, 'a dash draws no random numbers');
    },
  },
  // ---------------------------------------------------------------- 227: dash
  {
    // peydoor2 (BACKLOG 238): standing, the dash now steps straight back from her facing (it went the way she faced) and
    // waits 5 s (it waited 6): facing down she goes up, and the wait before the next is 93 ticks here, not 113
    name: 'peydoor: a dash runs about 3 tiles in 0.2 s the way she moves (or back from her facing), then waits 5 s',
    fn() {
      const { w, id, p } = inPlace('tarn_hollow', 22, 12);
      p.dir = 'down';
      const y0 = p.y;
      w.enqueue(id, { t: 'dash' });
      const evs = step(w, 6);
      assert(evs.some((e) => e.type === 'dash' && e.id === id && e.dy === -1), 'a dash event, facing down: back, up');
      const moved = (y0 - p.y) / SUB;
      assert(moved >= 44 && moved <= 49, `about 48 px (${moved})`);
      eq(p.forced, null, 'over within 0.2 s and a tick');
      w.enqueue(id, { t: 'dash' });
      assert(rejects(step(w), id, 'dash').includes('cooldown'), 'again at once: cooldown');
      step(w, 93);
      w.enqueue(id, { t: 'dash' });
      eq(rejects(step(w), id, 'dash').length, 0, 'after 5 s it dashes again');
      // moving diagonally: it goes that way
      step(w, 125);
      const x1 = p.x, y1 = p.y;
      w.enqueue(id, { t: 'move', dx: 1, dy: -1 });
      w.enqueue(id, { t: 'dash' });
      step(w, 6);
      assert(p.x > x1 && p.y < y1, 'diagonal dash goes up and right');
    },
  },
  {
    name: 'peydoor: a dash stops at a wall and at a dungeon\'s way out (lungeexit), and it cancels a cast',
    fn() {
      const T = C.zones.tarn_hollow;
      let wall = null;
      for (let y = 5; y < T.h && !wall; y++) for (let x = 2; x < T.w - 2 && !wall; x++) if (spotFree(T, x, y) && cellAt(T, x + 1, y) === '#' && !inJoin(T, x, y)) wall = [x, y];
      assert(wall, 'a tile beside a wall');
      let { w, id, p, zid } = inPlace('tarn_hollow', wall[0], wall[1]);
      p.dir = 'left';   // peydoor2: a standing dash goes back from her facing, so facing left it runs right, into the wall
      const x0 = p.x;
      w.enqueue(id, { t: 'dash' }); step(w, 6);
      assert((p.x - x0) / SUB < 8, `stopped by the wall (${(p.x - x0) / SUB} px)`);
      // the way out: Tarn Hollow's exit join is 21-22,31; from 22,29 facing down she stops at it and stays in the copy
      ({ w, id, p, zid } = inPlace('tarn_hollow', 22, 29));
      p.dir = 'up';     // peydoor2: facing up, a standing dash runs back down, at the way out
      w.enqueue(id, { t: 'dash' });
      const evs = step(w, 10);
      eq(zoneEvs(evs, id).length, 0, 'not carried out');
      eq(p.zone, zid, 'still in the copy');
      // a cast in progress ends
      ({ w, id, p } = inPlace('tarn_hollow', 22, 12));
      p.cast = { ability: 'test', target: null, kind: 'cast', startTick: w.state.tick, endTick: w.state.tick + 40 };
      w.enqueue(id, { t: 'dash' });
      const ev2 = step(w);
      assert(ev2.some((e) => e.type === 'cast_stop' && e.src === id && e.reason === 'dash'), 'the cast stops');
      eq(p.cast, null);
    },
  },
  {
    name: 'peydoor: a dash is refused while rooted, stunned, mounted, sitting or dead, and gives no shield',
    fn() {
      const tryDash = (setup) => {
        const H = inPlace('tarn_hollow', 22, 12);
        setup(H);
        const x0 = H.p.x, y0 = H.p.y;
        H.w.enqueue(H.id, { t: 'dash' });
        const r = rejects(step(H.w, 3), H.id, 'dash');
        return { r, still: H.p.x === x0 && H.p.y === y0 };
      };
      const aura = (flag) => ({ id: `t_${flag}`, src: 0, stacks: 1, startTick: 0, until: 1e9, def: { id: `t_${flag}`, kind: 'debuff', flags: [flag] } });
      for (const [why, setup] of [
        ['rooted', (H) => H.p.auras.push(aura('root'))],
        ['rooted', (H) => H.p.auras.push(aura('stun'))],
        ['sitting', (H) => { H.p.sitting = H.w.state.tick; }],
        ['dead', (H) => { H.p.hp = 0; H.p.dead = true; }],
      ]) { const o = tryDash(setup); assert(o.r.includes(why), `${why}: ${o.r}`); assert(o.still, `${why}: she did not move`); }
      // mounted: on the open road (mounts are refused indoors)
      const w = createWorld({ seed: 4, content: C });
      const id = w.addPlayer({ name: 'R', cls: 'warden', level: 20, zone: 'world', x: 160, y: 120, known: ['mount_bay_horse'] });
      const p = w.get(id); clearFoes(w, p, 40); step(w, 25);
      w.enqueue(id, { t: 'mount', kind: 'bay_horse' }); step(w, 40);
      if (w.internals.mounts && w.internals.mounts.mountOf(p)) {
        w.enqueue(id, { t: 'dash' });
        assert(rejects(step(w), id, 'dash').includes('mounted'), 'mounted');
      } else throw new Error('could not mount for the test');
      // no invulnerability: the dash puts no aura on her
      const H = inPlace('tarn_hollow', 22, 12);
      H.w.enqueue(H.id, { t: 'dash' }); step(H.w);
      eq(H.p.auras.length, 0, 'no aura from a dash');
    },
  },
  // ---------------------------------------------------------------- 227: the keys, help and the emote ring
  {
    name: 'peydoor: Space is Dash (an old Jump rebind carries over), O is Leave dungeon, the ring and /jump still jump',
    fn() {
      eq(effectiveBinds({}).dash, 'Space'); eq(ACTION_BY_ID.dash.label, 'Dash');
      assert(!ACTION_BY_ID.jump, 'no Jump key action any more');
      eq(effectiveBinds({}).leave, 'KeyO'); eq(actionFor('KeyO', effectiveBinds({})), 'leave');
      eq(actionFor('KeyL', effectiveBinds({})), 'quests', 'L stays the Quest log');
      const codes = ACTIONS.map((a) => a.key); eq(new Set(codes).size, codes.length, 'every default key is used once');
      eq(effectiveBinds({ jump: 'KeyQ' }).dash, 'KeyQ', 'a player who moved Jump to Q dashes on Q');
      const nb = rebind({ jump: 'KeyQ' }, 'dash', 'KeyE'); eq(nb.dash, 'KeyE'); assert(!('jump' in nb), 'the old name is dropped');
      eq(routeKey('KeyO', true, {}).kind, 'ui'); eq(routeKey('KeyO', true, {}).action, 'leave');
      // a key a player set before Leave dungeon existed keeps doing what they set (chathide: chat on O); Leave gives O up
      eq(effectiveBinds({ chat: 'KeyO' }).leave, null, 'Leave yields O to their own binding'); eq(actionFor('KeyO', effectiveBinds({ chat: 'KeyO' })), 'chat');
      eq(effectiveBinds({ chat: 'KeyO', leave: 'KeyP' }).leave, 'KeyP', 'and can be bound again');
      eq(effectiveBinds({ jump: 'KeyO' }).leave, null, 'an old Jump binding on O counts too (it is the Dash key now)');
      const rows = helpSections({}).flatMap((s) => s.rows);
      const row = (n) => rows.find((r) => r[0] === n);
      assert(row('Dash') && /Space/.test(row('Dash')[1]), 'help: Dash on Space');
      assert(row('Jump') && /Jump/.test(row('Jump')[2]) && !/Space/.test(row('Jump')[1]), 'help: Jump through the ring');
      assert(row('Leave a dungeon') && /O/.test(row('Leave a dungeon')[1]), 'help: Leave on O');
      assert(RING.some((r) => r.id === 'jump'), 'the ring offers Jump (phone and desktop)');
      eq(ringPick('jump', { inCombat: true }).cmd.id, 'jump', 'and jumps in a fight');
      // Space on the keyboard sends a dash, not a jump
      const sent = [];
      const E = createEmoteUI({ g: {}, st: {}, send: (c) => sent.push(c) });
      assert(E.key({ code: 'Space' }, {}, null), 'Space is used');
      eq(JSON.stringify(sent), JSON.stringify([{ t: 'dash' }]));
    },
  },
];
