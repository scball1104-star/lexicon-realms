# Lexicon Realms backend

A small free-tier backend for Lexicon Realms: a Cloudflare Worker with two Durable Object classes. It does three jobs.

1. **Cloud saves.** A hero is stored under a hero key. Each hero has its own ECDSA P-256 key pair, made on the
   player's device. The hero key is the SHA-256 of the public key, so nobody can claim a key they do not hold, and
   every write must be signed by the private key. A replayed or older write never overwrites a newer one.
2. **Lobby.** A host registers a game code; friends look it up. Entries live 120 seconds unless the host refreshes
   them (the game refreshes every 60 seconds while it hosts). A storage alarm clears entries nobody refreshed.
3. **TURN relay hook.** `GET /ice` hands the game its ICE servers. Today it returns STUN only. Once Scott sets up a
   relay (Cloudflare's TURN, or a coturn), it adds short-lived TURN credentials, so friends behind strict networks can
   connect. The relay cannot go live until Scott's account exists.

The game uses none of this unless the page is opened with `?cloud=1`. Without the flag it behaves exactly as before.
With the flag and the backend down, it falls back to today's STUN-only path and nothing breaks.

## Files

| file | what |
|---|---|
| `server/src/worker.js` | the Worker (`fetch`), `HeroSave` and `LobbyRoom` Durable Objects, the ICE builder |
| `server/local.mjs` | a plain Node stand-in for the Cloudflare runtime (no account, no npm install) |
| `server/wrangler.toml` | the deploy config: bindings, migrations, allowed origins. No account id, no secrets |
| `src/net/cloud.js` | the game's client, loaded only with `?cloud=1` |
| `qa/tests/cloud.test.mjs` | save round trip, signature rejection, lobby expiry, ICE, fallback when the backend is down |

## The API

| route | body | answer |
|---|---|---|
| `GET /health` | | `{ ok, v }` |
| `GET /ice` | | `{ iceServers, relay, ttl, via }` |
| `PUT /save/:heroKey` | `{ pub, rev, blob, sig }` | `{ ok, rev, at }`; 403 `bad_sig` or `key_mismatch`, 409 `stale_rev`, 413 `too_big` |
| `GET /save/:heroKey` | | `{ ok, rev, blob, at }`; 404 `no_save` |
| `POST /lobby/:code` | `{ name, version, players, ttl }` | `{ ok, expiresAt, token }` (token only on the first register); 409 `taken` |
| `GET /lobby/:code` | | `{ ok, name, version, players, expiresAt }`; 404 `no_game` once expired |
| `DELETE /lobby/:code` | header `X-Lobby-Token` | `{ ok }`; 403 `not_yours` |

The signature covers the text `lr-save-v1|<heroKey>|<rev>|<base64url SHA-256 of blob>`. A refresh or a delete of a
lobby entry needs the token the first register returned (the server keeps only its hash).

## Run it locally

Needs only Node 18 or newer. Nothing to install, no account.

```
node server/local.mjs                      # http://127.0.0.1:8787, STUN only
node server/local.mjs --port 8790          # another port
```

Then open the game with the flag, for example `http://127.0.0.1:8834/index.html?cloud=1` (the game looks for the
backend at `http://127.0.0.1:8787` by default; `?cloudurl=http://127.0.0.1:<port>` picks another port on this
machine; an address on any other machine is ignored).

To try the relay path against a coturn on this machine (the secret is typed on the command line and never saved):

```
node server/local.mjs --turn-secret <any test text> --turn-urls turn:127.0.0.1:3478
```

Tests: `node qa/run.mjs cloud` (they start and stop their own stand-in on a free port).

If Scott later wants the real Workers runtime on this PC instead of the Node stand-in, `npx wrangler dev` inside
`server/` runs it locally without logging in (it downloads wrangler, so it is his call).

## Deploy (Scott's steps, once his Cloudflare account exists)

These are for Scott to run himself. Nothing here has been deployed, and no account has been created.

1. Create a free Cloudflare account at dash.cloudflare.com and confirm the email.
2. On this PC, in `D:\LexiconRealms\server` (after this lane merges), run `npx wrangler login` and approve it in the
   browser. This is the one step that links the PC to the account.
3. Open `server/wrangler.toml` and set `ALLOWED_ORIGINS` to the game's live address (the site the game is served
   from, for example `https://<name>.github.io`), keeping the local ones if wanted.
4. Run `npx wrangler deploy`. It prints the Worker's address, for example
   `https://lexicon-realms-backend.<subdomain>.workers.dev`. Open `<that address>/health`; it should say `{"ok":true,"v":1}`.
5. Tell the lane (or edit `CLOUD_DEFAULT` in `src/net/cloud.js`) to point the game at that address. Until then
   `?cloud=1` on the live site finds no backend and quietly stays on STUN.
6. Optional, the relay (choose one):
   - **A. Cloudflare TURN.** In the dashboard, open Realtime, then TURN, and create a TURN key. Then run
     `npx wrangler secret put CF_TURN_KEY_ID` and `npx wrangler secret put CF_TURN_KEY_TOKEN`, pasting the key id and
     its API token when asked. Check `<address>/ice`: it should say `"relay":true,"via":"cloudflare"`.
   - **B. coturn on a server Scott runs.** Configure coturn with `use-auth-secret` and `static-auth-secret=<secret>`,
     set `TURN_URLS` in `wrangler.toml` `[vars]`, run `npx wrangler secret put TURN_SECRET` with the same secret,
     and deploy again. `/ice` should say `"via":"coturn"`.
7. To turn it all off: `npx wrangler delete` removes the Worker. The game falls back to STUN on its own.

Secrets are only ever set with `wrangler secret put`. They never go in this folder or in git.

## Free tier notes

These are from memory of Cloudflare's published limits as of 2026 and should be checked on the pricing page before
relying on them (Reported, not verified here).

- Workers Free: about 100,000 requests a day. The game calls `/ice` once per page load with `?cloud=1`, the lobby
  once a minute while hosting, and saves when it is wired in.
- Durable Objects on the Free plan must be the SQLite-backed kind (the `new_sqlite_classes` migration does that).
- Cloudflare TURN has a free monthly allowance of relayed traffic; past it, it bills. Most friends connect directly,
  so only the few behind strict networks use the relay.

## Known limits

- No rate limiting yet. Anyone who finds the address can make new hero keys or lobby codes. Before the address is
  shared widely, add a Cloudflare rate limiting rule on the Worker route (free plan has one rule).
- Losing the device loses the hero's private key, and with it the right to overwrite that cloud save (the save can
  still be read by its hero key). Exporting the key with the hero backup code is a follow-up for the saves lane.
- The client in `src/net/cloud.js` can push and pull saves, but the game's save path does not call it yet: that hook
  lives outside `src/net`, so it waits for the lane that owns saves.
