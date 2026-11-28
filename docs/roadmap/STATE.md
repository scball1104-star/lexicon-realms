# STATE.json: schema

`docs/roadmap/STATE.json` says what is running, done, blocked and waiting on Scott. Every session reads it before
starting, and changes it only through `tools/roadmap/claim.mjs` (which takes a writer lock and stamps the time) or by a
reviewed commit.

**Which copy is the lock.** Every worktree has its own copy of the repo file, so a claim written in one worktree is not
seen from another. Sessions that must see each other's claims point at one shared file with `REALMS_STATE=<path>` (or
`--state <path>`). The Director owns that path; keep it on D:, never G: (Drive sync lag). The repo copy is the record that
gets committed when a lane lands.

## Top level

| Field | Type | Meaning |
|---|---|---|
| `schema` | number | 1 |
| `updated_at` | ISO 8601 with the Eastern offset | last write, e.g. `2026-11-28T08:10:00-05:00` |
| `updated_by` | string | session id of the last writer |
| `live` | object | `{ sha, checked_at, how }`: the commit the live site serves, and how that was read |
| `stale_claim_hours` | number | a claim older than this (default 12) is reported as STALE; it is never taken over automatically |
| `phases` | array | the phases, in order (below) |
| `questions` | array | open and answered questions for Scott (below) |

## Phase

| Field | Type | Meaning |
|---|---|---|
| `id` | string | `phase0` to `phase6` |
| `title` | string | short name |
| `status` | status | see the status list |
| `lanes` | array | the lanes of work in this phase (may be empty until the phase is planned) |
| `notes` | string | optional |

## Lane

| Field | Type | Meaning |
|---|---|---|
| `id` | string | `<phase>.<name>`, e.g. `phase1.speed`; this is what `claim.mjs` takes |
| `title` | string | what it builds |
| `status` | status | see below |
| `approval` | string | `none`, or what has to happen first (Scott's action, a question id) |
| `claim` | object or null | `{ session, claimed_at, worktree, branch }`: who holds the lane. `claimed_at` is ISO with the Eastern offset |
| `scorecard` | object or null | `{ at, result }`: the last scorecard result for this lane's work (a path to `qa/out/scorecard/<stamp>.json` or a one-line verdict) |
| `notes` | string | anything the next session needs |

## Status values

| Status | Meaning |
|---|---|
| `todo` | approved or needing no approval, not started |
| `running` | claimed and being built |
| `verify` | built; waiting for a different agent to run the gates |
| `done` | verified, merged and live |
| `blocked` | cannot go on for a technical reason (say which in `notes`) |
| `waiting_scott` | needs Scott: money, an account, stills for a new place, or a question with no default |

## Question

| Field | Type | Meaning |
|---|---|---|
| `id` | string | `q_<name>` |
| `question` | string | as put to Scott |
| `asked_at` | ISO with Eastern offset, or a date | when it was asked. A date with no hour is counted from midnight Eastern; `asked_at_note` says where the real time can be read |
| `recommended_default` | string or null | what happens at the deadline (rule 3). Null when there is no default |
| `default_after_hours` | number or null | 24 under rule 3; null for money or irreversible items |
| `money_or_irreversible` | bool | true: never defaulted, waits for Scott (rule 3 exception) |
| `status` | string | `open`, `answered` (Scott said), `defaulted` (the default applied; the digest must say so) |
| `answer` | string or null | Scott's words, quoted, or the default that applied and when |
| `blocks` | array of lane ids | optional: lanes that wait on this question |

## Commands

```
node tools/roadmap/claim.mjs status [--json]
node tools/roadmap/claim.mjs claim <lane> --session <id> [--worktree <path>] [--branch <name>]
node tools/roadmap/claim.mjs release <lane> --session <id> [--status todo|verify|done|blocked|waiting_scott] [--force]
node tools/roadmap/claim.mjs set <lane> --status <status> [--scorecard <path or verdict>] [--session <id>]
```

Exit codes: 0 ok; 2 bad usage, unknown lane, or a `done` / `waiting_scott` lane claimed without `--force`; 3 the lane is
held by another session (stale or not); 4 the state file stayed locked by another writer for 10 s. Every run prints
`CLAIM_DONE: action=<a> lane=<id> result=<ok|held|stale|error>`.
