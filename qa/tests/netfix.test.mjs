// netfix (docs/NET.md "Drops, hand-off and desync"): the desync checksum, a dropped guest's hero held and resumed, the
// next host (successorOf, handoffCode), the world handed to it, and the restored world running on exactly as before.
// Sessions run over in-memory links (no WebRTC) and a small fake world; the hand-off round trip uses the real sim.
import { assert, eq } from './_helpers.mjs';
import { framesFor, createFrameState, applyFrame, viewChecksum, compareChecksum } from '../../src/net/frames.js';
import { createHostSession, createGuestSession } from '../../src/net/session.js';
import { successorOf, handoffCode, packWorld, unpackWorld, swappableWorld, isDrop, RECONNECT_HOLD_MS, GUEST_RETRY_MS } from '../../src/net/resilience.js';
import { createWorld, restoreWorld } from '../../src/sim/world.js';
import { buildContent } from '../../src/data/maps/index.js';
import { signalFor, registerSignal, signalKinds, setExtraIce, iceServersFor, ICE_DEFAULT } from '../../src/net/transport.js';

const flush = (n = 4) => new Promise((r) => { const go = (k) => (k ? setTimeout(() => go(k - 1), 0) : r()); go(n); });

/** Two ends of a reliable ordered pipe (messages arrive on the next macrotask, as JSON copies). */
function pipe() {
  const mk = () => ({ h: { message: [], close: [] }, open: true, stats: { out: 0, in: 0, msgsOut: 0, msgsIn: 0 }, buffered: 0, sent: [] });
  const a = mk(), b = mk();
  const shut = (x, why) => { if (!x.open) return; x.open = false; for (const f of x.h.close) f(why); };
  const end = (me, other) => ({
    get open() { return me.open; }, stats: me.stats, get buffered() { return 0; }, sent: me.sent,
    send(o) { if (!me.open) return false; const s = JSON.stringify(o); me.sent.push(o); me.stats.out += s.length; setTimeout(() => { if (other.open) for (const f of other.h.message) f(JSON.parse(s)); }, 0); return true; },
    on(ev, fn) { (me.h[ev] || (me.h[ev] = [])).push(fn); },
    close(why = 'closed') { const was = me.open; shut(me, why); if (was) setTimeout(() => shut(other, 'closed'), 0); },
  });
  return [end(a, b), end(b, a)];
}

/** Just enough world for a host session: players with ids, a command queue, a snapshot. */
function fakeWorld() {
  const ents = [{ id: 1, kind: 'player', name: 'Hosta', zone: 'w', x: 100, y: 100, hp: 10 }, { id: 2, kind: 'npc', name: 'Ferrick', zone: 'w', x: 120, y: 90 }];
  let next = 10, tick = 0;
  const cmds = [];
  return {
    ents, cmds,
    get tick() { return tick; },
    addPlayer(spec) { const id = next++; ents.push({ id, kind: 'player', name: spec.name, zone: 'w', x: spec.x || 110, y: 100, hp: 10, party: spec.party }); return id; },
    removePlayer(id) { const i = ents.findIndex((e) => e.id === id); if (i >= 0) ents.splice(i, 1); },
    get(id) { return ents.find((e) => e.id === id) || null; },
    enqueue(id, c) { cmds.push([id, c]); },
    serialize() { return JSON.stringify({ v: 2, tick, ents }); },
    step() { tick++; return []; },
    snapshot() { return { tick, dayTime: 0, entities: ents.map((e) => ({ ...e })), projectiles: [], hud: {} }; },
  };
}
function rig(opts = {}) {
  const w = fakeWorld();
  const log = [];
  const host = createHostSession({ world: w, hostId: 1, hostName: 'Hosta', party: 1, room: null,
    spawnGuest: (h) => ({ name: h.name, cls: h.cls }), saveOf: (id) => ({ id, name: (w.get(id) || {}).name }),
    on: { drop: (g, why) => log.push(['drop', g.name, why]), resume: (g) => log.push(['resume', g.name]), leave: (g, why) => log.push(['leave', g.name, why]),
      commandLogged: (id, c) => log.push(['cmd', id, c.t]) }, ...opts });
  const tick = () => { host.beforeStep(); w.step(); host.afterStep([], w.snapshot()); };
  const guests = [];
  function join(name, resume = null) {
    const [hl, gl] = pipe();
    host.addLink(hl);
    const ev = { welcome: null, end: null, checks: [] };
    const g = createGuestSession({ link: gl, hero: { name, cls: 'warden' }, resume,
      on: { welcome: (m) => { ev.welcome = m; }, end: (r) => { ev.end = r; }, check: (ok, info) => ev.checks.push([ok, info]) } });
    const o = { g, gl, hl, ev };
    guests.push(o);
    return o;
  }
  const done = () => { for (const o of guests) o.g.close('left'); host.close('host_left'); };
  return { w, host, log, tick, join, done };
}

const C = buildContent();

export const tests = [
  {
    name: 'netfix checksum: the guest view hashes the same as what the host sent, through patches, removals and a full frame',
    fn() {
      const tx = framesFor(5), rx = createFrameState(5);
      const ents = [{ id: 5, kind: 'player', zone: 'a', x: 10, y: 10, hp: 9, name: 'Me' }, { id: 6, kind: 'mob', zone: 'a', x: 30, y: 12.0625, hp: 3, auras: [{ id: 'x' }] },
        { id: 7, kind: 'npc', zone: 'a', x: 50, y: 50, name: 'Ferrick' }];
      for (let k = 1; k <= 30; k++) {
        ents[0].x += 0.5; ents[1].hp = (k % 4) + 1;
        if (k === 10) ents[1].tagger = 5;                 // a field appears (patched entity keys out of order)
        if (k === 20) delete ents[1].tagger;              // and goes ($d)
        if (k === 25) ents.splice(1, 1);                  // an entity leaves the view
        const snap = { tick: k, dayTime: 0.5, entities: ents.map((e) => ({ ...e })), projectiles: [], hud: { 5: { hp: k } } };
        const m = JSON.parse(JSON.stringify(tx.frame(snap, [])));
        applyFrame(rx, m);
        const c = compareChecksum(tx.checksum(k), viewChecksum(rx));
        assert(c.ok, `tick ${k}: views match (${JSON.stringify(c)})`);
      }
      // a corrupted field: the detector names the entity and the field
      rx.ents.set(7, { ...rx.ents.get(7), name: 'Wrong' });
      const bad = compareChecksum(tx.checksum(30), viewChecksum(rx));
      assert(!bad.ok, 'a corrupted view is caught');
      eq(JSON.stringify(bad.ids), '[7]', 'the entity');
      eq(JSON.stringify(bad.fields), '["name"]', 'the field');
      // a lost entity and a stale HUD are caught too
      const lost = createFrameState(5); for (const [id, e] of rx.ents) lost.ents.set(id, e); lost.ents.delete(5); lost.hud = { hp: 0 }; lost.tick = rx.tick; lost.proj = [];
      const c2 = compareChecksum(tx.checksum(30), viewChecksum(lost));
      assert(!c2.ok && c2.ids.includes(5) && c2.hud, 'a missing entity and the HUD');
      // the repair: reset, a full frame (r:1), and the views match again
      tx.reset();
      const m = JSON.parse(JSON.stringify(tx.frame({ tick: 31, dayTime: 0.5, entities: ents.map((e) => ({ ...e })), projectiles: [], hud: { 5: { hp: 31 } } }, [])));
      eq(m.r, 1, 'the next frame is full');
      applyFrame(rx, m);
      assert(compareChecksum(tx.checksum(31), viewChecksum(rx)).ok, 'after the full frame the views match');
      eq(rx.ents.get(7).name, 'Ferrick', 'the corrupted field is repaired');
    },
  },
  {
    name: 'netfix desync over a session: a corrupted guest view is detected at the next check, a full frame comes, the next check matches',
    async fn() {
      const R = rig();
      const a = R.join('Gusta');
      await flush();
      assert(a.ev.welcome && a.ev.welcome.rk, 'welcome with a resume key');
      for (let i = 0; i < 205; i++) { R.tick(); if (i % 20 === 0) await flush(1); }
      await flush();
      assert(a.ev.checks.length >= 1 && a.ev.checks.every(([ok]) => ok), `checks so far match (${a.ev.checks.length})`);
      const hit = a.g.devCorrupt();
      assert(hit && hit.field === 'name', 'corrupted a name');
      for (let i = 0; i < 205; i++) { R.tick(); if (i % 20 === 0) await flush(1); }
      await flush();
      const bad = a.ev.checks.find(([ok]) => !ok);
      assert(bad, 'the detector fired');
      assert(bad[1].ids.includes(hit.id) && bad[1].fields.includes('name'), `it names the entity and field (${JSON.stringify(bad[1])})`);
      for (let i = 0; i < 205; i++) { R.tick(); if (i % 20 === 0) await flush(1); }
      await flush();
      assert(a.g.stats.resyncs >= 1, 'a full frame came');
      const last = a.ev.checks[a.ev.checks.length - 1];
      assert(last[0], 'the check after the resync matches');
      R.done();
    },
  },
  {
    name: 'netfix hold and resume: a dropped guest hero stays in the world, stops, and the same hero comes back with its key',
    async fn() {
      const R = rig();
      const a = R.join('Gusta');
      await flush();
      const pid = a.ev.welcome.id, key = a.ev.welcome.rk;
      R.tick(); await flush();
      a.gl.close('disconnected');                       // wifi blip: the link dies
      await flush();
      assert(R.w.get(pid), 'the hero is still in the world');
      eq(R.host.held.length, 1, 'held');
      assert(R.log.some((l) => l[0] === 'drop' && l[1] === 'Gusta'), 'host told of the drop');
      assert(R.w.cmds.some(([id, c]) => id === pid && c.t === 'stop'), 'the hero stops walking');
      eq(R.host.count, 2, 'still two players');
      const b = R.join('Gusta', { id: pid, key });
      await flush();
      assert(b.ev.welcome && b.ev.welcome.resume === 1, 'welcome back (resume)');
      eq(b.ev.welcome.id, pid, 'the same hero');
      eq(R.host.held.length, 0, 'no longer held');
      R.tick(); await flush();
      const f = b.gl.sent.length >= 0 && b.hl.sent.find((m) => m.t === 'f');
      assert(f && f.r === 1, 'the first frame after a resume is full');
      assert(R.log.some((l) => l[0] === 'resume'), 'host told of the return');
      // a wrong key is not the same hero: it joins as new
      const c = R.join('Gusta', { id: pid, key: 'nope' });
      await flush();
      assert(c.ev.welcome && !c.ev.welcome.resume && c.ev.welcome.id !== pid, 'a wrong key joins as a new hero');
      R.done();
    },
  },
  {
    name: 'netfix silent drop: the host never saw the old link close; a resume replaces it and keeps the hero',
    async fn() {
      const R = rig();
      const a = R.join('Gusta');
      await flush();
      const pid = a.ev.welcome.id, key = a.ev.welcome.rk;
      a.g.devFreeze();                                  // the tab sleeps: nothing in or out, the link still "open"
      const b = R.join('Gusta', { id: pid, key });
      await flush();
      eq(b.ev.welcome.id, pid, 'resumed the same hero');
      assert(!a.hl.open, 'the old link was let go');
      assert(R.w.get(pid), 'the hero never left');
      assert(!R.log.some((l) => l[0] === 'leave'), 'nobody left');
      R.done();
    },
  },
  {
    name: 'netfix hold ends: a guest who never comes back is removed after the hold (and deliberate goodbyes are never held)',
    async fn() {
      const R = rig({ holdMs: 40 });
      const a = R.join('Gusta');
      const b = R.join('Bea');
      await flush();
      const pa = a.ev.welcome.id, pb = b.ev.welcome.id;
      a.gl.close('disconnected');
      b.g.leave();                                       // a goodbye: not a drop
      await flush(8);
      assert(!R.w.get(pb), 'the friend who left is gone at once');
      assert(R.w.get(pa), 'the dropped one is held');
      await new Promise((r) => setTimeout(r, 60));
      R.tick();
      assert(!R.w.get(pa), 'removed after the hold');
      assert(R.log.some((l) => l[0] === 'leave' && l[1] === 'Gusta' && l[2] === 'timeout'), 'left by timeout');
      assert(RECONNECT_HOLD_MS >= 120000 && GUEST_RETRY_MS >= 120000, 'the real hold and retry windows are at least 2 minutes');
      assert(isDrop('disconnected') && isDrop('timeout') && !isDrop('left') && !isDrop('kicked'), 'what counts as a drop');
      R.done();
    },
  },
  {
    name: 'netfix next host: lowest join order still connected; the room code chain is the same for everyone',
    async fn() {
      const roster = [{ id: 12, name: 'C', order: 3, on: 1 }, { id: 10, name: 'A', order: 1, on: 0 }, { id: 11, name: 'B', order: 2, on: 1 }];
      eq(successorOf(roster).id, 11, 'A is offline: B');
      eq(successorOf(roster, [11]).id, 12, 'B excluded: C');
      eq(successorOf([]), null, 'nobody');
      const c1 = handoffCode('ABCDE', 1), c2 = handoffCode('ABCDE', 2);
      assert(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{5}$/.test(c1) && /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{5}$/.test(c2), `valid codes ${c1} ${c2}`);
      assert(c1 !== c2 && c1 === handoffCode('abcde', 1), 'deterministic, case blind, new per hand-off');
      // the host's roster carries the join order and the chain
      const R = rig({ roomInfo: () => ({ base: 'ABCDE', epoch: 0 }) });
      const a = R.join('Gusta'), b = R.join('Bea');
      await flush();
      eq(a.g.roster.base, 'ABCDE', 'the base code');
      eq(a.g.roster.list.length, 2, 'both friends listed');
      eq(successorOf(a.g.roster.list).id, a.ev.welcome.id, 'the first friend in hosts next');
      eq(successorOf(b.g.roster.list).id, a.ev.welcome.id, 'and every friend agrees');
      R.done();
    },
  },
  {
    name: 'netfix hand-off: a leaving host sends the next host the world and keys, then a handoff goodbye; the next host takes the others back',
    async fn() {
      const R = rig();
      const a = R.join('Gusta'), b = R.join('Bea');
      await flush();
      const pa = a.ev.welcome.id, pb = b.ev.welcome.id, kb = b.ev.welcome.rk;
      R.tick(); await flush();
      assert(a.g.handoff && !b.g.handoff, 'only the next host gets the world');
      R.host.close('host_left', { handoff: true });
      await flush(8);
      eq(a.ev.end, 'handoff', 'next host: the game moves');
      eq(b.ev.end, 'handoff', 'the other friend: the game moves');
      const hs = a.g.handoff;
      eq(hs.host, 1, 'the old host id');
      eq(hs.keys[pb], kb, "Bea's key");
      const json = await unpackWorld(hs.w);
      assert(JSON.parse(json).ents.some((e) => e.id === pb), 'the world has Bea');
      // the next host: Gusta's tab adopts the world (here: a fake world from it) and expects Bea
      const w2 = fakeWorld(); w2.ents.splice(0, w2.ents.length, ...JSON.parse(json).ents.filter((e) => e.id !== 1));
      const h2 = createHostSession({ world: w2, hostId: pa, hostName: 'Gusta', party: 1, room: null, spawnGuest: () => null, saveOf: (id) => ({ id }) });
      h2.expect([{ id: pb, key: kb, name: 'Bea', order: hs.order[pb] }]);
      eq(h2.held.length, 1, 'Bea held on the new host');
      const [hl, gl] = pipe();
      h2.addLink(hl);
      let wel = null;
      const g2 = createGuestSession({ link: gl, hero: { name: 'Bea', cls: 'warden' }, resume: { id: pb, key: kb }, on: { welcome: (m) => { wel = m; } } });
      await flush();
      assert(wel && wel.resume === 1 && wel.id === pb, 'Bea is back, same hero, on the new host');
      eq(h2.count, 2, 'two players');
      g2.close('left'); h2.close('host_left');
      R.done();
    },
  },
  {
    name: 'netfix hand-off world: serialize, pack, unpack, restore, drop the old host; the restored world steps exactly like the original',
    async fn() {
      const a = createWorld({ seed: 77, content: C });
      const h = a.addPlayer({ name: 'Hosta', cls: 'warden', party: 1 });
      const g = a.addPlayer({ name: 'Gusta', cls: 'scribe', party: 1, x: C.start.x + 1, y: C.start.y });
      for (let i = 0; i < 20; i++) { if (i === 3) a.enqueue(g, { t: 'move', dx: 1, dy: 0 }); a.step(); }
      const packed = await packWorld(a.serialize());
      const json = await unpackWorld(packed);
      assert(json && json.length > 1000, 'unpacked');
      const b = swappableWorld(createWorld({ seed: 1, content: C }));
      b.$swap(restoreWorld(json, C));
      a.removePlayer(h); b.removePlayer(h);              // the old host's hero goes home with it
      assert(!b.get(h) && b.get(g), 'the old host is gone, the friend is there');
      for (let i = 0; i < 20; i++) { if (i === 5) { a.enqueue(g, { t: 'stop' }); b.enqueue(g, { t: 'stop' }); } a.step(); b.step(); }
      eq(b.tick, a.tick, 'the same tick');
      eq(b.hash(), a.hash(), 'the same state (deterministic after the hand-off)');
      eq(b.get(g).party, 1, 'the party id is kept');
    },
  },
  {
    name: 'netfix hooks for another backend: a registered signal kind and extra ICE servers (cloud.js plugs in here)',
    fn() {
      const made = [];
      registerSignal('cloudtest', ({ code }) => { made.push(code); return { kind: 'cloudtest' }; });
      assert(signalKinds().includes('cloudtest'), 'listed');
      eq(signalFor('cloudtest', 'ABCDE').kind, 'cloudtest', 'signalFor uses it');
      eq(made[0], 'ABCDE', 'with the room code');
      eq(signalFor('relay', 'ABCDE').kind, 'relay', 'the built-in kinds still work');
      setExtraIce([{ urls: 'turn:turn.example.test:3478', username: 'u', credential: 'c' }, null]);
      const ice = iceServersFor();
      eq(ice.length, ICE_DEFAULT.length + 1, 'STUN plus the TURN server');
      setExtraIce([]);
      eq(iceServersFor().length, ICE_DEFAULT.length, 'cleared');
    },
  },
];
