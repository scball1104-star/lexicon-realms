// Netfix (docs/NET.md "Drops, hand-off and desync"): what keeps a co-op game going when a link or the host goes away.
// Pure: no DOM (node tests run it). CompressionStream is used when the runtime has it (browsers, node 18+).
//
//   RECONNECT_HOLD_MS          how long a host keeps a dropped friend's hero in the world, waiting for them
//   GUEST_RETRY_MS             how long a dropped guest keeps trying to get back in (a little under the hold)
//   successorOf(roster, gone)  the next host: the lowest join order still connected (everyone works it out the same way)
//   handoffCode(code, epoch)   the room code the next host opens (a hash of the old code; every friend can work it out)
//   packWorld(json) / unpackWorld(packed)   the host's world for the next host (deflate + base64, or plain JSON)
//   swappableWorld(w)          a world handle whose inner world can be replaced (the next host adopts a restored world)
//   viewChecksum / compareChecksum live in frames.js (they read the frame state).

export const RECONNECT_HOLD_MS = 150000;   // 2.5 min: the brief asks for at least 2 min
export const GUEST_RETRY_MS = 140000;      // the guest gives up a little before the host lets go
export const RETRY_EVERY_MS = 2500;        // between reconnect tries
export const NO_HOST_TRIES = 2;            // "no game found" this many times in a row (the signal works, no host answers): the host is gone
export const HANDOFF_EVERY_TICKS = 200;    // 10 s: the world snapshot to the next host
export const CHECK_EVERY_TICKS = 200;      // 10 s: the desync checksum in a frame
export const DELIBERATE = new Set(['left', 'kicked', 'refused', 'no_hello', 'host_left', 'removed', 'locked', 'full', 'version', 'bad_hero']);

/** A link that closed for one of these reasons was not a drop (nobody should wait for it to come back). */
export const isDrop = (reason) => !DELIBERATE.has(String(reason || 'closed'));

/**
 * roster: [{ id, name, order, on }] (on: connected now). gone: hero ids that cannot host (the old host). The lowest
 * order that is connected, or null. Ties never happen (order is a counter on the host).
 */
export function successorOf(roster, gone = []) {
  const skip = new Set(gone);
  const c = (roster || []).filter((r) => r && r.on && !skip.has(r.id)).sort((a, b) => a.order - b.order);
  return c.length ? c[0] : null;
}

const CODE_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // the room code alphabet (transport.js)
function fnv(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
/** The next host's room code: the same 5-letter alphabet, made from the old code and the hand-off count. */
export function handoffCode(code, epoch) {
  let h = fnv(`lexicon-realms-handoff:${String(code).toUpperCase()}:${epoch | 0}`);
  let out = '';
  for (let i = 0; i < 5; i++) { out += CODE_ABC[h % CODE_ABC.length]; h = (Math.floor(h / CODE_ABC.length) ^ fnv(out + i)) >>> 0; }
  return out;
}

const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => { const t = atob(s); const o = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) o[i] = t.charCodeAt(i); return o; };
async function pipe(bytes, Stream) {
  const out = new Blob([bytes]).stream().pipeThrough(new Stream('deflate-raw'));
  return new Uint8Array(await new Response(out).arrayBuffer());
}
/** The world JSON, packed: { z: 1, b: base64 deflate } or { z: 0, s: json } (no CompressionStream). */
export async function packWorld(json) {
  if (typeof CompressionStream !== 'undefined') {
    try { return { z: 1, b: b64(await pipe(new TextEncoder().encode(json), CompressionStream)) }; } catch { /* plain below */ }
  }
  return { z: 0, s: json };
}
export async function unpackWorld(p) {
  if (!p) return null;
  if (p.z === 0) return typeof p.s === 'string' ? p.s : null;
  try { return new TextDecoder().decode(await pipe(unb64(p.b), DecompressionStream)); } catch { return null; }
}

/** A stand-in for the world that forwards everything to the current inner world; $swap(next) replaces it. */
export function swappableWorld(inner) {
  let cur = inner;
  return new Proxy({}, {
    get(_, k) {
      if (k === '$swap') return (next) => { cur = next; };
      if (k === '$inner') return cur;
      const v = cur[k];
      return typeof v === 'function' ? v.bind(cur) : v;
    },
    set(_, k, v) { cur[k] = v; return true; },
    has(_, k) { return k in cur; },
    ownKeys() { return Reflect.ownKeys(cur); },
    getOwnPropertyDescriptor(_, k) { const d = Reflect.getOwnPropertyDescriptor(cur, k); if (d) d.configurable = true; return d; },
  });
}
