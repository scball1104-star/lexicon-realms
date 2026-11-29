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

**Live since 2026-11-28 4:20 PM ET** at `https://lexicon-realms-backend.lexiconrealms.workers.dev` (Scott deployed it;
`ALLOWED_ORIGINS` is the live game plus the local dev server, now also in `wrangler.toml`). The game's client is
`src/net/cloud.js`: `CLOUD_ON_BY_DEFAULT` says whether the cloud is on without a flag; `?cloud=1` turns it on and
`?cloud=0` turns it off. With it off the game behaves exactly as before. With it on and the backend down, it falls back
to today's STUN-only path and local saves, and nothing breaks. Settings, Cloud saves (default On) stops the save pushes.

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

Any route takes `?soft=1`: an expected "no" (`no_save`, `no_game`, `stale_rev`, `taken`, ...) then comes as 200 with
the same `{ ok: false, why }` body, so a browser does not log a failed load (the game always asks for it; the deployed
Worker gets it on its next deploy, and until then the game reads the 4xx the same way).

The signature covers the text `lr-save-v1|<heroKey>|<rev>|<base64url SHA-256 of blob>`. A refresh or a delete of a
lobby entry needs the token the first register returned (the server keeps only its hash).

## Run it locally

Needs only Node 18 or newer. Nothing to install, no account.

```
node server/local.mjs                      # http://127.0.0.1:8787, STUN only
node server/local.mjs --port 8790          # another port
```

Then open the game with `?cloudurl=http://127.0.0.1:8787` (and `?cloud=1` while the cloud is not on by default). The
game uses the live Worker unless `?cloudurl=` names an address on this machine; an address on any other machine is
ignored.

To try the relay path against a coturn on this machine (the secret is typed on the command line and never saved):

```
node server/local.mjs --turn-secret <any test text> --turn-urls turn:127.0.0.1:3478
```

Tests: `node qa/run.mjs cloud` (they start and stop their own stand-in on a free port; `cloud_live.test.mjs` is the
save path, backup key and lobby pre-check). Against the real Worker: `python qa/integrate/cloud_live.py` (health, ICE,
CORS, a throwaway save, the lobby; cleans up its lobby entry) and `python qa/integrate/coop_cloud.py` (four browsers,
desktop and phone, cloud saves and the lobby; needs the game served on 8853).

If Scott later wants the real Workers runtime on this PC instead of the Node stand-in, `npx wrangler dev` inside
`server/` runs it locally without logging in (it downloads wrangler, so it is his call).

## Deploy (Scott's steps)

These are for Scott (or the Director) to run. Steps 1 to 4 were done on 2026-11-28. A redeploy is only `npx wrangler
deploy` in `server/` (it reads `ALLOWED_ORIGINS` from `wrangler.toml` now, so no `--var` is needed).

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
- The hero's private key lives on the device, and since cloud_live also in its backup code (payload f 2 of the LR1
  code). Losing the device and every backup code loses the right to overwrite that cloud save (it can still be read by
  its hero key). Anyone holding a backup code can write that hero's cloud save, the same as they can restore the hero.
- There is no delete route for a save. The smoke test's throwaway saves stay (a few hundred bytes each).
- Two devices playing the same hero (both restored from one code) take turns overwriting the cloud copy; each device's
  own local save is never changed by the cloud.
