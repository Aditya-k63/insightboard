# InsightBoard — design notes

This document explains _why_ the system is shaped the way it is. The README describes what it does;
this one is about the decisions behind it, the alternatives that were rejected and the trade-offs
that were accepted.

---

## 1. Data model

### 1.1 The shape of the tenancy chain

```
User ──< WorkspaceMember >── Workspace ──< Project ──< Event
                                        │              ├──< ApiKey
                                        │              ├──< EventRollup
                                        │              ├──< VisitorRollup
                                        │              └──< RollupState
```

The chain is `Workspace → Project → Event`. A user never owns a project directly — they are a
member of a workspace, and workspaces own projects. That indirection is deliberate:

- **A project belongs to exactly one workspace.** There is no "shared project" edge case, so the
  authorisation question always reduces to one lookup: _is the caller a member of the workspace
  that owns this project?_
- **Membership is a join table, not a column.** `WorkspaceMember` carries a role
  (`OWNER` / `MEMBER`), which leaves room for per-project permissions later without changing the
  project table.
- **Keys hang off the project, not the workspace.** An ingestion key is a _write_ credential for one
  project's event stream. A workspace level key would mean one leaked key can write into every
  project in the workspace — a much larger blast radius.

### 1.2 Why the raw `Event` table is kept at all

A common instinct is to only keep aggregates. That is the wrong trade for an analytics product:
the event stream is the product. Users want to inspect the individual events behind a spike ("what
exactly happened at 14:05?"), to filter by arbitrary properties and to build new metrics without a
migration. So the raw rows are the source of truth, and the rollups are a derived cache of them.

The consequences are:

- The `Event` table is append-only and wide (it grows forever).
- The rollup tables can be dropped and rebuilt from scratch at any time — which is exactly what
  `npm run rollup` and the seed do.
- Storage is dominated by raw events, so the raw table is the thing that eventually gets
  partitioned and expired.

### 1.3 `Event` column decisions

| Column       | Decision                                                | Reason                                                                                                                                                                                                        |
| ------------ | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `visitorId`  | Required, a **pseudonymous** id supplied by the client. | A stable id is the only way to compute unique visitors. It is the client's responsibility to hash it — the server never sees an IP or an email.                                                               |
| `sessionId`  | Optional.                                               | Sessions are useful for funnels later, but not every client can produce one, so it must not be required.                                                                                                      |
| `isError`    | **Computed at ingest** and stored as a boolean.         | Deciding what an "error" is once, at the boundary, turns the aggregate query into a trivial `SUM(isError)` instead of a JSON inspection per row. It also makes the classification rule testable in isolation. |
| `properties` | `Jsonb`, nullable.                                      | Arbitrary event metadata without a schema migration per new property.                                                                                                                                         |
| `timestamp`  | Client supplied, **UTC**.                               | Backdated events (a device that was offline) must land in the bucket they happened in, not the bucket they arrived in.                                                                                        |
| `receivedAt` | Server default.                                         | Lets the rollup distinguish "when it happened" from "when we heard about it", which is what the late-arrival handling relies on.                                                                              |

Indexes are deliberate and narrow:

```prisma
@@index([projectId, timestamp(sort: Desc)])  // the raw feed
@@index([projectId, name, timestamp])        // "all signups in March"
@@index([projectId, visitorId])              // COUNT(DISTINCT visitor_id)
```

Every index starts with `projectId`. There is no query in the application that filters by anything
else first, so a project-scoped index is also a tenant-scoped index.

### 1.4 The rollup tables

```prisma
model EventRollup {
  projectId      String
  granularity    Granularity   // HOUR | DAY
  bucket         DateTime      // UTC bucket start
  eventName      String
  count          Int
  errorCount     Int
  uniqueVisitors Int
  @@unique([projectId, granularity, bucket, eventName])
}

model VisitorRollup {
  projectId      String
  granularity    Granularity
  bucket         DateTime
  uniqueVisitors Int
  @@unique([projectId, granularity, bucket])
}
```

Two tables rather than one, because the two metrics have different shapes:

- `EventRollup` is keyed by **(bucket, event name)**. It answers "how many `page_view` events in
  this hour" and "which event names are the most frequent".
- `VisitorRollup` is keyed by **(bucket)** only. It answers "how many distinct visitors were active
  in this hour".

Collapsing them into one table would force the visitor count to be stored per event name, and then
the project level unique visitor count would have to be _summed_ over event names — which
double-counts every visitor that did more than one thing. Keeping them separate is the only way the
per-bucket visitor trend is exact rather than an approximation.

`granularity` is a column rather than a table because the same project needs both an hourly series
(intraday debugging) and a daily series (a month view). Storing both costs storage but avoids
re-aggregating the raw table at a different resolution on every query.

### 1.5 `RollupState` — the watermark

```prisma
model RollupState {
  projectId     String
  granularity   Granularity
  lastBucket    DateTime?     // newest bucket that has been folded
  reprocessFrom DateTime?     // set when a late event lands in a folded bucket
}
```

The watermark is what makes the rollup incremental. Without it, every rollup pass would re-read
the whole raw table. With it, a pass reads only the buckets that have not been folded yet.

`reprocessFrom` solves the problem that a watermark alone cannot: an event that arrives _after_ its
bucket was folded would otherwise be silently lost. The ingestion service compares the event's
bucket against the watermark and, if it is already covered, records the earliest affected bucket so
the next pass rebuilds that range.

---

## 2. The aggregation strategy

### 2.1 The problem

A month of traffic for a small product is ~30,000 events. A busy product is 30 million. The
dashboard asks for a daily series over 30 days, the top 10 event names and the recent event feed.

Without rollups, the daily series is `GROUP BY date_trunc('day', timestamp)` over every raw row in
the range. That is O(events in range) on every page load, and the number of rows grows with the
customer.

With rollups, it is `SELECT ... FROM EventRollup WHERE projectId = ? AND bucket BETWEEN ? AND ?`
— at most a few hundred rows regardless of traffic.

### 2.2 The pipeline

```
raw events ──fold──> EventRollup    (project, bucket, event name) → count, errorCount, uniqueVisitors
               └─fold──> VisitorRollup (project, bucket)           → uniqueVisitors
```

The folding is a pure function:

```ts
computeEventRollups(events, granularity); // → EventRollupDraft[]
computeVisitorRollups(events, granularity); // → VisitorRollupDraft[]
```

Both live in `src/lib/aggregation.ts` and take plain data — no database, no clock, no randomness.
That is deliberate: the aggregation maths is the part of an analytics system most likely to be
subtly wrong, so it is the part that gets the most unit tests.

### 2.3 Why the fold is a delete + recreate, not an upsert

A rollup pass covers a _range_ of buckets. The implementation deletes the rollup rows in that range
and re-inserts the recomputed ones in a single transaction:

```ts
await prisma.$transaction([
  eventRollup.deleteMany({ where: { projectId, granularity, bucket: { gte: from, lt: until } } }),
  visitorRollup.deleteMany({ where: { ... } }),
  eventRollup.createMany({ data: [...] }),
  visitorRollup.createMany({ data: [...] }),
]);
```

Compared to one `upsert` per (bucket, event name) pair this is:

- **One round trip per statement instead of N.** Seeding 30 days of hourly data is 4 statements
  instead of ~3,700.
- **Idempotent.** Re-running a pass over the same range produces exactly the same rows, so a failed
  or retried job cannot double count.
- **Slightly more write amplification.** The rows are rewritten even when nothing changed. For a
  range of a few hundred buckets that is irrelevant; for a full rebuild of a huge project it would
  matter, and the fix would be a `WHERE` clause that compares the computed values.

### 2.4 When does a rollup run?

Two mechanisms, on purpose:

1. **A watermark-driven job** (`npm run rollup`) — the production path. A cron job or a Kubernetes
   CronJob folds the newest buckets on a schedule.
2. **A lazy refresh on read** — the developer path. `getProjectStats()` calls `rollupProject()`
   before reading the tables, so a fresh clone with 30 days of seeded events renders immediately and
   a newly ingested event shows up without waiting for a cron.

The lazy refresh is bounded by the watermark: it only touches buckets that are not folded yet, plus
a small **look-back window** (2 hours for the hourly granularity, 1 day for the daily one) to absorb
events that arrive slightly late.

The look-back is the cheapest possible approximation of "late data" handling. A production system
would use an explicit ingestion lag metric and a configurable window; the constant is documented in
`src/lib/rollup.ts` as `LOOKBACK_BUCKETS`.

### 2.5 The distinct-visitor problem, and how it is actually solved

This is the part where most analytics implementations cheat, so it is worth being explicit.

**The problem.** A distinct count over a range cannot be derived from per-bucket distinct counts.
If a visitor is active in three hourly buckets, the buckets hold `1, 1, 1` and the range total is
`1`, not `3`. Summing over-counts; taking the max under-counts.

**The decision.** Different metrics get different treatment, and each is exact for what it claims:

| Metric                                         | Source                                                                          | Exact?             | Cost                      |
| ---------------------------------------------- | ------------------------------------------------------------------------------- | ------------------ | ------------------------- |
| Unique visitors per bucket (the chart)         | `VisitorRollup`                                                                 | Yes, per bucket    | O(buckets)                |
| Unique visitors over the whole range (the KPI) | `COUNT(DISTINCT visitor_id)` on `Event`                                         | Yes, for the range | One grouped scan          |
| Unique visitors per event name (the table)     | `COUNT(DISTINCT visitor_id)` grouped by name, **restricted to the top-N names** | Yes                | One grouped scan, bounded |

The two raw scans are the price of an honest number. They are bounded in two ways:

- They use the `(projectId, visitorId)` index, so Postgres scans only the project's rows in the
  range.
- The per-event scan is restricted to the top 10 event names, so a project with 2,000 event names
  does not run 2,000 groups.

**The alternative that was rejected.** Storing a separate "unique visitors per event name per
period" rollup would make the table look tidy, but the period would have to be fixed (a day, a
week) and the range would still not line up with it. A query for "last 3 hours" or "last 45 days"
would still need a raw distinct count. The rollup would only be exact for ranges that happen to
align with the stored periods, which is a much weaker guarantee than "the number is exact".

### 2.6 Dense time series

`buildTimeSeries()` always emits one point per bucket in the requested range, filling the gaps with
zeros:

```
buckets:      00h  01h  02h  03h
counts:        12    -    30    0
→ points:     12    0   30    0
```

A sparse series would make a chart draw a line straight across a gap, implying traffic that never
happened. Filling with zeros keeps the chart honest.

### 2.7 UTC buckets

Bucketing is always done in UTC (`setUTCHours(0,0,0,0)` / `setUTCMinutes(0,0,0)`). Local time zones
would make the bucket boundaries depend on the viewer, which means the same event lands in a
different bucket for two users of the same project — and it makes the rollup non-deterministic.
The UI renders the UTC bucket and labels it as such.

---

## 3. Tenancy isolation

### 3.1 The rule

> A project may only be read or written by a member of the workspace that owns it.

That is the whole model. Everything else follows from it.

### 3.2 Where it is enforced

`src/lib/tenancy.ts` exposes `assertProjectAccess(repository, userId, projectId)`. Every path that
reaches a project's data goes through it:

| Path                          | Enforcement point                                                                         |
| ----------------------------- | ----------------------------------------------------------------------------------------- |
| Dashboard pages               | `getProjectStatsForUser()` → `assertProjectAccess()`                                      |
| `GET /api/v1/stats` (session) | `getProjectStatsForUser()` → `assertProjectAccess()`                                      |
| `GET /api/v1/stats` (API key) | `getProjectStatsForApiKey()` → compares the key's project with the requested one          |
| `GET /api/v1/keys`            | `listApiKeys()` → `assertProjectAccess()`                                                 |
| `POST /api/v1/keys`           | `createApiKey()` → `assertProjectAccess()`                                                |
| `DELETE /api/v1/keys/:id`     | `revokeApiKey()` → `assertProjectAccess()` + `projectId` in the `where` clause            |
| `POST /api/v1/events`         | The API key is bound to a project, so the project comes from the key, never from the body |

The ingestion path is the interesting one: **there is no `projectId` in the request**. The key
determines the project. A client physically cannot write into another tenant's stream, because
there is no parameter to tamper with.

### 3.3 Why a repository interface

```ts
export interface TenancyRepository {
  findProjectAccess(projectId: string): Promise<ProjectAccessRecord | null>;
  findWorkspaceAccess(workspaceId: string): Promise<WorkspaceAccessRecord | null>;
  listWorkspaceAccessForUser(userId: string): Promise<WorkspaceAccessRecord[]>;
  listProjectAccessForUser(userId: string): Promise<ProjectAccessRecord[]>;
}
```

The guard depends on this interface, not on Prisma. The production implementation
(`src/lib/repositories/tenancy-repository.ts`) runs one joined query; the test implementation is a
few lines of array filtering over two fake tenants.

The consequence is that the most security-sensitive rule in the codebase is covered by tests that
run in milliseconds, need no database, and cannot be skipped because "the database was not
available". A guard that cannot be tested is a guard that will be wrong.

### 3.4 Not leaking existence

A `404` ("no such project") and a `403` ("you are not a member") are different answers, and the
difference is information: a `403` confirms that the project id exists. The dashboard renders both
as "this project is not available", and the API distinguishes them only because an internal
integrator needs to tell "wrong id" from "wrong tenant".

For a public-facing product the strict version would return `404` for both. It is a deliberate
choice here: the API is authenticated, so the caller already knows some project ids exist.

### 3.5 Defence in depth

- The session check (middleware + `requireSession()`) proves _who_ the caller is.
- The tenancy guard proves _what_ the caller may see.
- The query scope proves _which rows_ are read: every Prisma call that touches tenant data
  includes `projectId` in its `where` clause. There is no `findMany()` without a project filter.
- The API key lookup is by prefix, and the key's `projectId` is used as the scope.

Any one of these alone would be a single point of failure; together they make an accidental
cross-tenant read require three independent mistakes.

### 3.6 What is deliberately not done

- **No row-level security.** Postgres RLS would be a strong second line of defence, but it ties the
  application to a session variable convention that is easy to get wrong and hard to test. The
  application-level guard plus scoped queries was chosen as the primary mechanism.
- **No per-project roles.** `WorkspaceMember.role` exists and is used for `OWNER`/`MEMBER`, but the
  current authorisation is membership only. Project level permissions would extend the
  `WorkspaceMember` join into a separate `ProjectMember` table.
- **No cross-workspace sharing.** A project cannot be shared between workspaces. It would need a
  many-to-many edge and a second authorisation path — a meaningful complexity increase for a
  feature most products need exactly once.

---

## 4. API key lifecycle

### 4.1 The format

```
ib_live_<12 hex chars>_<43 base64url chars>
         └── public id ──┘ └────── secret ──────┘
```

- **Public id** — 6 random bytes, hex encoded. It is the lookup key (a unique index) and it is
  safe to display: `ib_live_abcdef012345`.
- **Secret** — 32 random bytes, base64url encoded. It is the credential.

The key is parsed with a regular expression rather than `split('_')`, because base64url can contain
`_` itself. (This was an actual bug caught by the unit tests — the first implementation split on
underscores and rejected roughly one key in 64.)

### 4.2 The states

```
        create                     use                    revoke
  ──────────────►  active  ─────────────────►  active  ──────────────►  revoked
                  │                                    (revokedAt set)   (soft delete)
                  │  rotate: create a new key, revoke the old one
                  ▼
             superseded
```

There is no "un-revoke". A revoked key stays revoked.

### 4.3 What is stored

| Column       | Content                                    | Secret?                   |
| ------------ | ------------------------------------------ | ------------------------- |
| `prefix`     | `ib_live_<public id>`                      | No — it is the lookup key |
| `secretHash` | `sha256(secret)`, hex                      | No — a one-way digest     |
| `name`       | Human label                                | No                        |
| `lastUsedAt` | Updated on every successful authentication | No                        |
| `revokedAt`  | Set on revocation                          | No                        |
| `createdAt`  | Creation timestamp                         | No                        |

The plaintext key exists in exactly two places: the response of the creation call, and the memory
of whoever received it. It is never written to the database, never logged and never returned by a
read endpoint.

### 4.4 Verification

```ts
const parsed = parseApiKey(raw); // regex, cheap
const record = await prisma.apiKey.findUnique({ where: { prefix: parsed.prefix } });
if (!record || record.revokedAt) return null;
return timingSafeEqual(sha256(parsed.secret), record.secretHash);
```

Two properties matter:

1. **The lookup is by prefix, not by secret.** The secret is never used as an index key, so the
   database never has to hash it to find it.
2. **The comparison is constant time.** `timingSafeEqual` compares digests of equal length without
   an early exit, so a wrong secret cannot be brute forced one byte at a time by measuring the
   response time.

### 4.5 Why SHA-256 and not bcrypt/argon2

bcrypt and argon2 are for **low entropy human passwords**: they are deliberately slow so a stolen
hash cannot be brute forced. An API key secret is 256 bits of machine-generated randomness — there
is no dictionary to attack and no need to be slow. A slow KDF would only make every ingestion
request more expensive.

The one caveat: if a _human_ ever picks an API key by hand, a slow KDF would matter. The current
design does not allow that — keys are always generated by the server.

### 4.6 Rotation

Rotation is create-then-revoke: create a new key, deploy it, watch `lastUsedAt` to confirm the new
key is in use, then revoke the old one. The API key page shows the masked prefix and the last used
timestamp for exactly this workflow.

A "grace period" (both keys valid for N hours) would be nicer. It is not implemented because the
`revokedAt` timestamp already contains the information needed to build one, and the rotation
workflow works without it.

### 4.7 Why revocation is a soft delete

`revokedAt` is set instead of deleting the row:

- The audit trail survives — "which key wrote this event" stays answerable.
- The prefix stays unique. A deleted row would free the prefix, and since prefixes are random a
  collision is astronomically unlikely, but keeping the row removes the question entirely.
- The key stops working the moment `revokedAt` is set — the check is in the authentication path, not
  in a cache that could be stale.

---

## 5. Key trade-offs

| Decision                                   | Alternative                          | Why this one                                                             | What it costs                                                  |
| ------------------------------------------ | ------------------------------------ | ------------------------------------------------------------------------ | -------------------------------------------------------------- |
| Rollup tables instead of raw aggregation   | Query the raw events every time      | The read path is O(buckets) instead of O(events)                         | The data is eventually consistent; a rebuild path has to exist |
| Watermark + lazy refresh                   | A background worker only             | A fresh clone renders data immediately, and the demo works with no cron  | The read path can pay for a rebuild (bounded by the watermark) |
| Two rollup tables                          | One table with a nullable event name | The project level unique visitor count stays exact                       | One extra table and one extra write per fold                   |
| Exact distinct counts from the raw table   | Approximate by summing buckets       | The number is honest                                                     | Two bounded scans of the raw table per dashboard load          |
| Repository interface for the tenancy guard | Call Prisma directly                 | The isolation rules are unit tested without infrastructure               | One extra interface to implement                               |
| Membership-only authorisation              | Per-project roles / RLS              | Simple, auditable, one query                                             | Cannot share a project between workspaces                      |
| SHA-256 for API key secrets                | bcrypt / argon2                      | The secret has 256 bits of entropy; slow hashing would only cost latency | A hand-picked secret would be weak (not possible today)        |
| Soft delete on revoke                      | Hard delete                          | Audit trail, no prefix reuse                                             | Revoked rows accumulate (trivially small)                      |
| JWT sessions                               | Database sessions                    | The edge middleware can verify the session without a database            | Revoking a session requires rotating the secret                |
| Per-event validation                       | Per-batch validation                 | One bad event cannot block a whole batch of traffic                      | A more complex response shape                                  |
| Delete + recreate for a rollup pass        | Per-row upsert                       | One statement instead of thousands, and idempotent                       | Rewrites unchanged rows (negligible at this scale)             |
| UTC buckets                                | Viewer-local buckets                 | The same event lands in the same bucket for everyone                     | The UI has to label the times as UTC                           |
| Server components + client charts          | A fully client-rendered SPA          | Less JavaScript, faster first paint, SEO friendly                        | The charts hydrate one tick later                              |

---

## 6. Things that would change at scale

1. **The raw event table needs partitioning** (by month) and a retention job. Everything else
   already scales with the rollup size.
2. **The rollup worker needs to be a queue consumer**, not a request handler, so a dashboard read
   never triggers a rebuild.
3. **The two distinct-count scans need to move to an approximate structure** (HyperLogLog over
   bucketed visitor ids) once the raw table stops fitting in memory.
4. **The ingestion path needs backpressure** — a token bucket per API key, and ideally a queue
   between the API and the database.
5. **The tenancy guard will need a cache** if the workspace membership is read on every request; a
   short TTL (30–60 seconds) would be the natural trade.
