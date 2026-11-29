# InsightBoard

[![CI](https://github.com/Aditya-k63/insightboard/actions/workflows/ci.yml/badge.svg)](https://github.com/Aditya-k63/insightboard/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node 20+](https://img.shields.io/badge/node-20%2B-brightgreen.svg)](package.json)

**InsightBoard is a multi-tenant product analytics service** — an events ingestion API, a
pre-aggregated read model and an interactive dashboard. It is the kind of backend a Plausible or
Amplitude clone exposes: a tiny SDK endpoint that accepts batches of events, and a dashboard that
answers "how much traffic did we get, who was it, and how much of it broke?"

It is built to be read in a code review: the tenancy rules, the aggregation strategy and the API key
lifecycle are all explicit, tested and documented.

**Live demo:** <https://insightboard-wine.vercel.app> — sign in with `demo@insightboard.dev` /
`demo1234` (seeded data).

---

## Table of contents

- [What it is](#what-it-is)
- [Architecture](#architecture)
- [Features](#features)
- [Tech stack](#tech-stack)
- [Quick start](#quick-start)
- [Deployment](#deployment)
- [Environment variables](#environment-variables)
- [API reference](#api-reference)
- [Testing](#testing)
- [Performance](#performance)
- [Design decisions & trade-offs](#design-decisions--trade-offs)
- [What I'd do next](#what-id-do-next)
- [Project layout](#project-layout)

---

## What it is

A user signs in, lands in a workspace, opens a project and sees:

- **Requests over time** — events per hour or per day.
- **Top events** — the highest volume event names, with their share of the traffic.
- **Error rate** — the share of events that were classified as errors.
- **Unique visitors** — distinct visitors per bucket.
- **Live event stream** — the raw events as they arrive.

Behind the dashboard sits a real product analytics pipeline:

1. A client posts a batch of events to `POST /api/v1/events` with a **project-scoped API key**.
2. The events are validated with Zod (per event, so one bad event does not sink the batch) and
   written to a raw `Event` table.
3. A **rollup** job folds the raw events into hourly and daily aggregate tables.
4. The dashboard reads only the rollup tables, so it never scans millions of raw rows.

Every project belongs to a workspace, and every query is scoped by the caller's workspace
membership — a project id sent by a client is never trusted on its own.

---

## Architecture

```mermaid
flowchart LR
    subgraph Clients
        SDK["Product app / SDK"]
        OPS["Analyst (browser)"]
    end

    subgraph "Next.js 14 (App Router)"
        MW["Middleware<br/>JWT check"]
        PAGES["Server components<br/>/dashboard/*"]
        API1["POST /api/v1/events<br/>(API key)"]
        API2["GET /api/v1/stats<br/>(session or API key)"]
        API3["API key CRUD<br/>/api/v1/keys"]
    end

    subgraph "Domain layer (src/lib)"
        GUARD["tenancy.ts<br/>assertProjectAccess"]
        VAL["validation.ts<br/>Zod schemas"]
        KEY["keys.ts<br/>hash + verify"]
        AGG["aggregation.ts<br/>pure functions"]
        ROLL["rollup.ts<br/>bucket builder"]
    end

    subgraph "PostgreSQL"
        RAW[("Event<br/>(raw rows)")]
        ER[("EventRollup<br/>(project, bucket, name)")]
        VR[("VisitorRollup<br/>(project, bucket)")]
        KEYT[("ApiKey<br/>(prefix + hash)")]
        TEN[("Workspace /<br/>WorkspaceMember /<br/>Project")]
    end

    SDK -->|"POST /api/v1/events<br/>Bearer API key"| API1
    OPS -->|"cookie session"| MW --> PAGES
    PAGES --> GUARD
    PAGES --> AGG
    API1 --> KEY
    API1 --> VAL
    API1 --> RAW
    API2 --> GUARD
    API3 --> GUARD
    API3 --> KEY
    GUARD --> TEN
    KEY --> KEYT
    RAW -.->|"fold into buckets"| ROLL
    ROLL --> ER
    ROLL --> VR
    AGG --> ER
    AGG --> VR
    PAGES --> AGG
```

**Request flow — ingestion**

```
client → POST /api/v1/events (Bearer <api key>)
       → parseApiKey()            split the key into prefix + secret
       → lookup ApiKey by prefix  unique index, O(1)
       → verifyApiKey()           constant-time SHA-256 comparison
       → Zod validation           per event, failures are reported by index
       → INSERT into Event        createMany, chunked at 500 rows
       → markDirtyBuckets()       flag rollups that need a rebuild
       ← 202 { accepted, rejected, errors[] }
```

**Request flow — dashboard**

```
browser → /dashboard/projects/:id
        → middleware               verifies the JWT (edge runtime, no database)
        → getProjectStatsForUser() assertProjectAccess() resolves the workspace
        → rollupProject()          refresh any bucket that is not rolled up yet
        → SELECT from rollups      small, pre-aggregated tables
        → buildTimeSeries()        pure functions produce the read model
        → render server components + Recharts client charts
```

---

## Features

### Authentication

- **NextAuth (Auth.js)** with a **JWT session strategy** so the session can be verified in the edge
  middleware without a database round trip.
- **GitHub OAuth** provider (enabled when `GITHUB_ID` / `GITHUB_SECRET` are set) plus a
  **credentials** provider with **bcrypt** hashed passwords.
- **Protected routes**: `src/middleware.ts` guards `/dashboard/*`; every API route additionally
  resolves the session server-side.
- A dedicated `/login` page with inline validation and a demo account hint.

### Multi-tenancy

- `Workspace → Project → Event` chain, with `WorkspaceMember` as the join table.
- `assertProjectAccess()` is the **only** way to reach a project's data. It resolves the project's
  owning workspace and checks the caller's membership.
- The guard is written against a small repository interface, so the isolation rules are unit tested
  without a database.
- Cross-tenant reads are rejected with `403`; the UI shows "this project is not available" instead
  of leaking the existence of another tenant's project.

### Event ingestion API

- `POST /api/v1/events` authenticated by a **project-scoped API key**.
- Accepts a batch (`{ "events": [...] }` or a bare array) of `{ name, properties, timestamp,
visitorId, sessionId }`.
- **Zod** validation at the boundary, **per event**: valid events are stored, invalid ones are
  reported with their index and reason.
- Returns **202 Accepted** with `{ accepted, rejected, errors[] }`.
- Chunked inserts (500 rows per statement) and a `properties` size cap.

### Query API

- `GET /api/v1/stats?projectId=&metric=&from=&to=` returns the whole read model:
  a dense **time series**, the **top events**, **totals** and the **recent event stream**.
- Authenticates with a session cookie (dashboard) **or** a project-scoped API key (server to server).
- Results are served from the **rollup tables**, not the raw event table.

### Dashboard UI

- **Server components** fetch the read model; **client components** render the Recharts charts.
- Requests over time (area), top events (horizontal bar), error rate (line) and unique visitors
  (area).
- **Project switcher**, **date range filter** (24h / 7d / 30d / 90d) and a **live event stream
  table**.
- The filters are plain query parameters, so a dashboard view can be shared with a link.

### API key management

- Create, list and revoke keys from the UI (`/dashboard/projects/:id/keys`).
- The **plaintext key is shown exactly once** at creation time. The database stores only a lookup
  prefix and the SHA-256 digest of the secret half.
- Revocation is a soft delete (`revokedAt`), so the audit trail is kept.

---

## Tech stack

| Layer            | Choice                                       | Why                                                                                                      |
| ---------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Framework        | **Next.js 14 (App Router)**                  | Server components keep the data fetching close to the database; route handlers give a clean API surface. |
| UI               | **React 18 + TypeScript (strict)**           | `strict`, `noUncheckedIndexedAccess` and `noImplicitOverride` are on. No `any`, no `@ts-ignore`.         |
| Styling          | **Tailwind CSS**                             | A design-token driven dark dashboard without a component library dependency.                             |
| ORM              | **Prisma**                                   | Typed client, checked-in SQL migrations, easy seeding.                                                   |
| Database         | **PostgreSQL 16**                            | `GROUP BY`, `DISTINCT ON` and partial indexes — the aggregation queries need real SQL.                   |
| Validation       | **Zod**                                      | One schema per boundary; the same schema powers the API and the tests.                                   |
| Auth             | **NextAuth (Auth.js)**                       | JWT sessions, Prisma adapter, credentials + GitHub OAuth.                                                |
| Charts           | **Recharts**                                 | Composable React charts; rendered client-side behind a `ClientOnly` guard.                               |
| Password hashing | **bcryptjs**                                 | Pure JavaScript, installs cleanly on Windows without a compiler.                                         |
| Unit tests       | **Vitest + React Testing Library**           | Fast, no browser needed for `npm test`.                                                                  |
| E2E tests        | **Playwright**                               | Real browser flows for login, dashboard and ingestion.                                                   |
| Lint / format    | **ESLint (next/core-web-vitals) + Prettier** | Same rules locally and in CI.                                                                            |
| CI               | **GitHub Actions**                           | `npm ci → migrate → seed → lint → typecheck → test → build`, plus a Playwright E2E job.                  |

---

## Quick start

### Prerequisites

- Node.js **20 or newer**
- A PostgreSQL database (14+)
- npm 10+ (npm 11 also works — see the note about `allowScripts` below)

### 1. Install

```bash
git clone https://github.com/Aditya-k63/insightboard.git
cd insightboard
npm install
```

> **npm 11 note.** npm 11 blocks dependency install scripts by default. The repository already
> lists the trusted packages in the `allowScripts` field of `package.json`, so `npm install` works
> out of the box. npm 10 (bundled with Node 20) ignores that field.

### 2. Configure the environment

```bash
cp .env.example .env
```

Then edit `.env`:

```dotenv
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/insightboard?schema=public"
NEXTAUTH_URL="http://localhost:3000"
NEXTAUTH_SECRET="<openssl rand -base64 32>"
```

Create the database if it does not exist yet:

```bash
createdb insightboard
```

### 3. Create the schema and the demo data

```bash
npx prisma migrate deploy   # apply the checked-in migration
npx prisma db seed          # demo workspace, project, API key and 30 days of events
```

The seed prints the demo credentials:

```
email:     demo@insightboard.dev
password:  demo1234
api key:   ib_live_abcdef012345_fgD93Wj7UpR9Bbykq6QuN8lHNbaUngDvX_RkH0RauwI
```

### 4. Run it

```bash
npm run dev
```

Open <http://localhost:3000/login> and sign in with the demo account.

### 5. Send an event

```bash
curl -X POST http://localhost:3000/api/v1/events \
  -H "Authorization: Bearer ib_live_abcdef012345_fgD93Wj7UpR9Bbykq6QuN8lHNbaUngDvX_RkH0RauwI" \
  -H "Content-Type: application/json" \
  -d '{
    "events": [
      { "name": "page_view", "properties": { "path": "/pricing" }, "visitorId": "v-123" },
      { "name": "signup_completed", "visitorId": "v-123" }
    ]
  }'
```

```json
{ "accepted": 2, "rejected": 0, "errors": [] }
```

### Docker

```bash
docker compose up --build
```

The compose file starts PostgreSQL 16, applies the migrations and serves the app on
<http://localhost:3000>.

### Scripts

| Script                  | What it does                                                       |
| ----------------------- | ------------------------------------------------------------------ |
| `npm run dev`           | Development server with hot reload.                                |
| `npm run build`         | `prisma generate` + production build.                              |
| `npm run start`         | Serve the production build.                                        |
| `npm run lint`          | ESLint via `next lint`.                                            |
| `npm run typecheck`     | `tsc --noEmit`.                                                    |
| `npm test`              | Vitest unit and component tests (no browser, no database).         |
| `npm run test:coverage` | Vitest with a V8 coverage report.                                  |
| `npm run test:e2e`      | Playwright end-to-end suite (needs a browser + seeded database).   |
| `npm run db:migrate`    | Create and apply a development migration.                          |
| `npm run db:deploy`     | Apply the checked-in migrations.                                   |
| `npm run db:seed`       | Reset and reseed the demo data.                                    |
| `npm run db:studio`     | Prisma Studio.                                                     |
| `npm run rollup`        | Rebuild the rollups for every project (what a cron job would run). |
| `npm run benchmark`     | Measure the rollup read path against raw aggregation.              |

---

## Deployment

The live demo runs on **Vercel** with a **Neon** serverless PostgreSQL database:

- **URL:** <https://insightboard-wine.vercel.app>
- **Demo login:** `demo@insightboard.dev` / `demo1234`
- **Database:** Neon Postgres. Migrations are applied with `prisma migrate deploy`; the demo data is
  seeded once with `prisma db seed`. The runtime connection string uses the Neon pooler with
  `pgbouncer=true` and `connection_limit=1`.
- **Build:** Vercel runs `prisma generate && next build`; `postinstall` also regenerates the client.

Environment variables configured on the Vercel project (Production, Preview and Development):

| Variable          | Purpose                                         |
| ----------------- | ----------------------------------------------- |
| `DATABASE_URL`    | Neon pooled PostgreSQL connection string        |
| `NEXTAUTH_URL`    | Public URL used to build OAuth callback URLs    |
| `NEXTAUTH_SECRET` | Signs the JWT session cookies (32 random bytes) |

Pushing to `main` triggers a production deployment; pull requests get preview URLs. The
[GitHub Actions workflow](.github/workflows/ci.yml) runs lint, typecheck, unit tests, the production
build and the Playwright suite before a change is considered good.

---

## Environment variables

| Variable          | Required | Default                                                                    | Description                                                                                                                      |
| ----------------- | -------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`    | **yes**  | `postgresql://postgres:postgres@localhost:5432/insightboard?schema=public` | PostgreSQL connection string used by Prisma. Must start with `postgres`.                                                         |
| `NEXTAUTH_SECRET` | **yes**  | —                                                                          | Secret that signs the JWT session cookies. Minimum 16 characters. Generate with `openssl rand -base64 32`.                       |
| `NEXTAUTH_URL`    | no       | `http://localhost:3000`                                                    | Public URL of the application; used to build the OAuth callback URL.                                                             |
| `GITHUB_ID`       | no       | —                                                                          | OAuth app client id. When both GitHub variables are missing the GitHub button is hidden and only email + password sign-in works. |
| `GITHUB_SECRET`   | no       | —                                                                          | OAuth app client secret.                                                                                                         |
| `NODE_ENV`        | no       | `development`                                                              | Standard Next.js environment flag; also switches the Prisma log level.                                                           |

Every variable is documented in [`.env.example`](.env.example). The repository contains **no real
secrets**: the only credential in the codebase is the seeded demo API key, which is a throw-away
value for a local database.

---

## API reference

### `POST /api/v1/events`

Ingest a batch of events. Authenticated with a project-scoped API key.

**Headers**

| Header          | Required | Description                                                   |
| --------------- | -------- | ------------------------------------------------------------- |
| `Authorization` | yes      | `Bearer <api-key>` (the `X-API-Key` header is also accepted). |
| `Content-Type`  | yes      | `application/json`.                                           |

**Body** — either `{"events": [...]}` or a bare array.

| Field        | Type               | Required | Description                                                                |
| ------------ | ------------------ | -------- | -------------------------------------------------------------------------- |
| `name`       | `string`           | yes      | Event name, 1–120 characters.                                              |
| `properties` | `object`           | no       | Arbitrary JSON properties (≤ 16 KB serialised). Defaults to `{}`.          |
| `timestamp`  | `string \| number` | no       | ISO-8601 string or epoch millis. Defaults to "now".                        |
| `visitorId`  | `string`           | no       | Stable pseudonymous visitor id, ≤ 128 characters. Defaults to `anonymous`. |
| `sessionId`  | `string`           | no       | Session id, ≤ 128 characters.                                              |

**Responses**

| Status | Body                                    | When                                                                                       |
| ------ | --------------------------------------- | ------------------------------------------------------------------------------------------ |
| `202`  | `{ accepted, rejected, errors[] }`      | The batch was processed (possibly partially).                                              |
| `400`  | `{ error: { code, message, details } }` | The body is not valid JSON, or the batch shape is wrong (empty, or more than 1000 events). |
| `401`  | `{ error: { code, message } }`          | The API key is missing, invalid or revoked.                                                |

### `GET /api/v1/stats`

Read the aggregated analytics for a project.

**Query parameters**

| Parameter     | Type                                                  | Required | Description                                                                     |
| ------------- | ----------------------------------------------------- | -------- | ------------------------------------------------------------------------------- |
| `projectId`   | `string`                                              | yes      | The project to read.                                                            |
| `metric`      | `requests \| errors \| unique_visitors \| error_rate` | no       | Defaults to `requests`.                                                         |
| `from`        | `string \| number`                                    | yes      | Start of the range (ISO-8601 or epoch millis).                                  |
| `to`          | `string \| number`                                    | yes      | End of the range. `from` must be ≤ `to`, and the range may not exceed 365 days. |
| `granularity` | `hour \| day`                                         | no       | Bucket size. Derived from the range when omitted.                               |

**Authentication** — a session cookie (dashboard) or `Authorization: Bearer <api-key>`. An API key
can only read the project it is bound to.

**Response (`200`)**

```jsonc
{
  "project": {
    "id": "...",
    "name": "Alpha Web",
    "workspaceId": "...",
    "workspaceName": "Acme Inc",
  },
  "range": {
    "from": "2026-03-01T00:00:00.000Z",
    "to": "2026-03-08T00:00:00.000Z",
    "granularity": "day",
  },
  "totals": { "events": 2819, "errors": 301, "uniqueVisitors": 182, "errorRate": 0.1068 },
  "timeSeries": [
    {
      "bucket": "2026-03-01T00:00:00.000Z",
      "count": 442,
      "errorCount": 53,
      "uniqueVisitors": 154,
      "errorRate": 0.1199,
    },
  ],
  "topEvents": [
    {
      "name": "page_view",
      "count": 1163,
      "errorCount": 0,
      "uniqueVisitors": 160,
      "errorRate": 0,
      "share": 0.4126,
    },
  ],
  "recentEvents": [
    {
      "id": "...",
      "name": "page_view",
      "timestamp": "...",
      "visitorId": "v-0042",
      "sessionId": "s-3-42-1",
      "isError": false,
      "properties": { "path": "/pricing" },
    },
  ],
}
```

| Status | When                                                                                              |
| ------ | ------------------------------------------------------------------------------------------------- |
| `400`  | The query parameters failed validation.                                                           |
| `401`  | No session and no API key.                                                                        |
| `403`  | The caller is not a member of the project's workspace, or the API key belongs to another project. |
| `404`  | The project does not exist.                                                                       |

### `GET /api/v1/keys?projectId=`

List the API keys of a project. Requires a session. The secrets are never returned — only the
masked prefix and the metadata.

### `POST /api/v1/keys`

Create an API key. Requires a session.

**Body**: `{ "projectId": "cmwf...", "name": "Production web app" }`

**Response (`201`)**: `{ "apiKey": { ... }, "plaintext": "ib_live_..." }` — the plaintext key is
returned **once**.

### `DELETE /api/v1/keys/:keyId?projectId=`

Revoke an API key. Requires a session. Soft delete: the key stops working immediately.

### `GET /api/health`

Liveness probe. `200` when the database is reachable, `503` otherwise. Used by the Docker health
check.

### `GET /api/auth/*`

The standard NextAuth endpoints (sign in, sign out, session, providers, CSRF).

---

## Testing

```bash
npm test          # Vitest: unit + component tests. No browser, no database.
npm run test:e2e  # Playwright: real browser flows. Needs a seeded database.
```

`npm test` deliberately needs **nothing** external — no Postgres, no browser. The suite covers:

| Area              | File                                                         | What it pins down                                                          |
| ----------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------- |
| Event validation  | `src/lib/__tests__/validation.test.ts`                       | Zod schemas at the boundary, error classification.                         |
| API key hashing   | `src/lib/__tests__/keys.test.ts`                             | Key generation, SHA-256 hashing, constant-time verification, masking.      |
| Stats aggregation | `src/lib/__tests__/aggregation.test.ts`                      | Bucketing, rollup maths, dense time series, top-event ranking, error rate. |
| Tenancy isolation | `src/lib/__tests__/tenancy.test.ts`                          | A member of another workspace is rejected for every access path.           |
| Date ranges       | `src/lib/__tests__/date-range.test.ts`                       | Preset ranges and granularity selection.                                   |
| Chart panel       | `src/components/__tests__/chart-panel.test.tsx`              | Rendering, empty state, action slot.                                       |
| Chart component   | `src/components/__tests__/requests-over-time-chart.test.tsx` | The data mapping the chart receives.                                       |

The end-to-end suite (`e2e/`) covers sign in, the redirect of anonymous visitors, the dashboard
rendering its panels, the date range filter and the ingestion API (accept, partial reject and
unauthenticated).

```bash
npx playwright install chromium   # one-off browser download
npm run test:e2e
```

---

## Performance

`npm run benchmark` measures the read path instead of asserting it. It picks the busiest seeded
project, then creates a synthetic project (200,000 events by default — override with
`BENCHMARK_SCALE_EVENTS`), builds its rollups and times three queries 25 times each after 5 warmups:

- **Rollup reads** — the two rollup queries `GET /api/v1/stats` issues.
- **Full dashboard path** — the rollups plus the exact distinct-visitor count and the recent-events
  feed.
- **Raw aggregation** — one SQL statement that computes the same per-bucket counts, error counts and
  distinct visitors directly from `Event`, with no rollups.

Measured on a local PostgreSQL 18 instance (Windows, Node 24), median of 25 runs:

| Events              | Rollup reads | Full dashboard | Raw aggregation | Rollup vs raw |
| ------------------- | -----------: | -------------: | --------------: | ------------: |
| 10,592 (seeded)     |      34.8 ms |        40.9 ms |         31.5 ms |          0.9x |
| 200,000 (synthetic) |      43.5 ms |       259.9 ms |        857.7 ms |     **19.7x** |

Two things are worth reading from that table:

- At ~10k events the rollup and the raw scan are equivalent — Postgres is fast enough that
  pre-aggregation is pure overhead. The rollup starts to pay off as the table grows: at 200k events
  the stats query is **19.7x** faster.
- The full dashboard path is slower than the rollup reads alone because it still runs the exact
  `COUNT(DISTINCT visitorId)` over raw events (see [trade-off #2](#design-decisions--trade-offs)).
  That query, not the rollup, is the next bottleneck — which is why an approximate distinct count is
  on the roadmap.

Ingestion (`ingestEvents`, 5,000 events in 500-row chunks) sustains roughly **8,300 events/s** on the
same machine.

> These are single-machine numbers from a seeded dataset, not a load test. They show the shape of the
> curve and keep the README honest; they are not a production capacity claim.

---

## Design decisions & trade-offs

**1. Pre-aggregated rollups instead of scanning raw events.**
The dashboard answers "how many events per hour" over a month. Querying the raw table would mean
aggregating tens of thousands of rows on every page load. Events are therefore folded into
`EventRollup` (project, bucket, event name) and `VisitorRollup` (project, bucket) and the read path
only touches those. _Trade-off:_ the data is only as fresh as the last rollup, so the service
refreshes the affected buckets on read (bounded by a watermark) and a cron job (`npm run rollup`) can
do it ahead of time. The [benchmark](#performance) measures the payoff: at 200k events the rollup read
is **19.7x** faster than the equivalent raw aggregation.

**2. Distinct visitor counts are not additive, so they are not faked.**
A visitor active in three hourly buckets would be counted three times if the buckets were summed.
The per-bucket trend comes from `VisitorRollup` (exact per bucket), while the range total and the
per-event visitor column are computed with an explicit `COUNT(DISTINCT ...)` over the raw events —
bounded to the top-N event names so the query stays small. _Trade-off:_ one query still touches the
raw table. It is honest, and it is the right place to spend the budget.

**3. The tenancy guard is a repository interface, not a Prisma call.**
`assertProjectAccess()` takes a `TenancyRepository`, so the isolation rules are unit tested with an
in-memory fake instead of a database. _Trade-off:_ one extra interface to implement. In exchange the
most security-sensitive rule in the codebase has no test that needs infrastructure.

**4. The API key is split into a public prefix and a secret.**
`ib_live_<12 hex>_<43 char secret>`. The prefix is a unique index and is safe to display; only the
SHA-256 digest of the secret is stored. Verification is constant time. _Trade-off:_ SHA-256 is fast,
so a stolen database is not a defence against an offline brute force of the secret — the 256 bit
entropy of the secret makes that infeasible in practice, but a slow KDF (argon2id) would be the
choice for a human-chosen secret.

**5. Events are validated one by one, not per batch.**
A batch with one malformed event still stores the other 999 and reports the failure with the
event's index. _Trade-off:_ the response is more complex than a single `400`. In exchange a buggy
client on one event type cannot block the rest of the traffic.

**6. Revocation is a soft delete.**
`revokedAt` is set instead of deleting the row. _Trade-off:_ revoked keys stay in the table (they
are already unusable, and the prefix is not a secret). In exchange the audit trail survives.

**7. JWT sessions instead of database sessions.**
The session has to be verifiable in the edge middleware, where a database connection is not
available. _Trade-off:_ revoking a session server-side means rotating `NEXTAUTH_SECRET`. For an
analytics tool with a 7 day session lifetime that is an acceptable trade.

**8. Charts render client-side only.**
Recharts measures the DOM, so the charts are wrapped in a `ClientOnly` guard and the dashboard is a
server component that ships no chart JavaScript until the browser asks for it. _Trade-off:_ the
charts appear one tick after hydration. The data, the layout and the page title are all server
rendered.

**9. One connection pool, one Prisma client.**
`src/lib/db.ts` caches the client on `globalThis` so hot reloads in development do not exhaust
Postgres' connection limit.

---

## What I'd do next

1. **Materialise the read model properly.** Today the rollups are refreshed lazily on read. I would
   move the rollup into a dedicated worker (a queue consumer) and add a `RollupState` per project
   that is advanced by the worker, so the dashboard never pays for a rebuild.
2. **Partition the raw event table by month** and add a retention policy (drop partitions older
   than N days). The rollups stay, the raw rows go.
3. **Add a rate limiter** to the ingestion API (token bucket per API key, stored in Redis) and a
   per-tenant quota. Today the only limit is the 1000 events per batch.
4. **Stream the live event table** with Server-Sent Events instead of the 25 row snapshot, so the
   dashboard updates without a refresh.
5. **Multi-region writes** — accept events at the edge, buffer them in a queue and fold them in
   the home region. The current design assumes a single writer.
6. **Session replay and funnels.** The event schema already carries arbitrary properties, so
   funnel analysis and session replay are mostly UI work on top of the existing pipeline.
7. **SQLite/Turso support.** The Prisma schema is portable except for the `Json` column type and
   the `GROUP BY` queries; a second datasource would let the project run on a serverless database.
8. **OpenTelemetry.** The ingestion and rollup paths should emit traces so a slow dashboard can be
   traced back to the query that caused it.
9. **Approximate distinct visitors (HyperLogLog).** The benchmark shows the exact
   `COUNT(DISTINCT visitorId)` is what dominates the dashboard at scale, not the rollup. A
   per-bucket sketch merged on read would make the range total a rollup query too, at the cost of a
   small error bound.
10. **Upgrade the toolchain majors.** `npm audit` still flags advisories that are only fixed in
    Next 16 and Vitest 5. They are dev-time or image-optimiser issues and this app does not use
    `next/image` remote patterns, but the Next 15/16 migration is the honest fix.

---

## Project layout

```
prisma/
  schema.prisma              data model
  migrations/                checked-in SQL migrations
  seed.ts                    demo workspace, project, API key and 30 days of events
src/
  app/
    api/
      auth/[...nextauth]/    Auth.js route handler
      v1/events/             ingestion API
      v1/stats/              query API
      v1/keys/               API key management
      health/                liveness probe
    dashboard/               protected pages (server components)
    login/                   sign-in page
  components/
    charts/                  Recharts panels and the shared chart chrome
    dashboard/               project switcher, date filter, tables, shell
    keys/                    API key manager (create / reveal once / revoke)
    auth/                    login form, sign-out button
    ui/                      stat card, client-only wrapper
  lib/
    aggregation.ts           pure bucketing and aggregation maths
    api-key-service.ts       create / list / revoke / authenticate
    api-key-types.ts         types shared with the client bundle
    api-response.ts          error mapping and Zod error formatting
    auth.ts                  NextAuth options
    db.ts                    Prisma client singleton
    date-range.ts            dashboard range presets
    env.ts                   lazy, validated server environment
    events.ts                ingestion service
    format.ts                number / date formatting
    keys.ts                  API key generation, hashing, verification
    password.ts              bcrypt helpers
    repositories/            Prisma backed tenancy repository
    rollup.ts                bucket builder and watermark
    session.ts               session helpers
    stats.ts                 the analytics read model
    tenancy.ts               isolation guard
    validation.ts            Zod schemas for every boundary
  middleware.ts              JWT protection for /dashboard/*
  types/next-auth.d.ts       session type augmentation
e2e/                         Playwright specs
scripts/rollup.ts            rollup CLI (cron friendly)
scripts/benchmark.ts         read-path and ingestion benchmark
```

---

## License

[MIT](LICENSE)
