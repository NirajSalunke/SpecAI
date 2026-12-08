# SpecAI changelog master plan

## Executive summary

Use **GitHub main → Express core → Supabase Postgres** for ingestion and **Next.js → core → Redis → Postgres** for reads. Publish only curated, sanitized entries. Keep the existing changelog available behind a reversible feature flag throughout rollout. Supabase owns published content and its revision. Both caches are disposable.

Recommend a signed push webhook for prompt updates, a durable receipt before acknowledgement, QStash for bounded background work, and a six-hour reconciliation against GitHub. Render can take about a minute to wake. A missed webhook therefore delays freshness until the next successful sync. The owner confirmed that the source repository is public. Eligible commits on main can supply a short SHA linked to GitHub and public author attribution after curation.

## Checkout audit

| Area | Observed on dev | Consequence |
|---|---|---|
| Core | No services/core folder, manifest, router, middleware, env loader, logger, error handler or health route. Workspace globs include apps/*, packages/* and services/auth only. | Core is a new deployable. Confirm its package and dependencies before scaffolding. A running Render core service is unverified. |
| Service precedent | services/auth/src/app.ts has public health, a raw-body Clerk webhook and hashed constant-time X-Internal-Key checks under /internal. index.ts binds PORT and handles shutdown. env.ts validates process.env. Logs are console events. | Mirror the boundary in core. GET /changelog needs an explicit auth guard because its path is outside /internal. Keep Clerk verification specific to auth. |
| Database | packages/db uses Drizzle and postgres.js, transaction pooler with prepare:false, direct connection for migrations, root pnpm db:migrate. SQL and journal for 0000_clerk_users exist. | Add a second migration here. Use a distinct restricted core login and policies. Never give core the auth writer's permissions. |
| Local configuration | Auth README uses services/auth/.env and packages/db/.env. Web uses apps/web/.env.local. | Root-env loading for core is a requested convention that needs an explicit script tested from the repository root and service directory. |
| Web | apps/web/app/changelog/page.tsx renders three local entries from apps/web/src/content/changelog.ts with UTC dates and shared navigation. No core fetch, query filters or pagination there. | Preserve the visual language and public route. No docs/changelog-github-plan.md was found. Use the requested search, filters, pagination, URL and states as the UI contract. |
| Operations | No tracked per-service GitHub Actions workflows, core deploy-hook config, Redis/QStash integration, scheduler service or shared API types package found. Render setup is documented for auth. | Dashboard-only deployment settings are unknown. Inspect them before enabling hooks to avoid duplicate builds. |
| Plan location | Internal plans live in `plans/`, outside Mintlify. | Keep planning files outside the public documentation tree. |

## Decisions

| Choice | Recommendation and tradeoff |
|---|---|
| Read path | A centralizes redaction, facets and cache ownership and keeps DB credentials off Vercel. B removes a network hop and core cold starts, but needs a narrow RLS-protected published view and a second query implementation. C, reading Supabase from web only during failures, creates two public-data contracts during outages. Choose A, measure first uncached reads, revisit B only if availability targets are missed. |
| Webhook vs Actions | Inline ingestion puts GitHub API calls and cache refresh inside a roughly 10-second delivery window. Queue verified hints. An Actions job posting an authenticated sync trigger with bounded retries handles Render wake-up better but depends on runners, workflow secrets and budgets. Use native webhook plus reconciliation first. Use Actions as a replacement trigger if missed deliveries become frequent. |
| Reconciliation | One QStash schedule at 03:17, 09:17, 15:17 and 21:17 UTC. One scheduler, shared worker. An Actions cron on the default branch is a fallback and may be delayed. Building the planned jobs service for this one schedule adds another sleeping process. |
| Ingestion fields | The push webhook supports **up to 2,048 commit objects**, subject also to the 25 MB payload cap. Twenty is not its limit. A normal 25-commit test must succeed. Commit records include message, ID, timestamp and author details, but login can be absent and a trustworthy linked avatar and parent count may need REST. Use payload metadata as a hint, then list commits pinned to a head SHA for the canonical projection. Never fetch patches or single-commit file details for enrichment. [GitHub push schema](https://docs.github.com/en/webhooks/webhook-events-and-payloads#push) · [REST commits](https://docs.github.com/en/rest/commits/commits#list-commits) |
| History | A revert is a new historical event. On a non-fast-forward, enumerate the full reachable history from the current main head and atomically hide rows no longer reachable. Initial backfill is capped at the 2,000 most recent commits. |
| Squash merges | Use the squash commit message. PR body enrichment introduces extra reads, private references and editorial ambiguity. Defer unless maintainers routinely leave squash titles empty of useful detail. |

## Data contract and curation

Store a full SHA privately for uniqueness and pagination, derive a short display SHA. Treat date as the Git committer timestamp in UTC. Use the linked GitHub account for login and avatar when available. Use a sanitized display name or “Contributor” when linking fails. Never infer login or avatar from email. Co-author trailers may supply sanitized names or independently verified logins. Drop the entire address before persistence. Omit unavailable values.

Process raw bytes in memory for verification only. Do not retain commit arrays, filenames, stats, email addresses, diffs, raw messages, request bodies or API responses in DB, Redis, queues, traces, fixtures containing real user data, or failure logs. GitHub sends some of these fields even when the application discards them. Queue only a delivery ID and a fixed sync operation. Hide messages with obvious sensitive patterns such as email addresses, token-like strings, or internal or credential-bearing URLs. Store a neutral title and a reason for sensitive rows.

Version curation rules in core. Parse type(scope)! and BREAKING CHANGE trailers before stripping trailers. Hide actual multi-parent merges, verified bots and conventional bot logins, wip/fixup!/squash! prefixes, empty summaries and obvious sensitive patterns. For other messages use type “other”, summary line as title and bounded plain-text paragraphs as description. Strip trailing (#123), sign-offs, attribution trailers and diff/code blocks. Cap title at 160 and description at 1,200 characters. Public projection uses an allowlist; validate GitHub commit hosts/repo paths and HTTPS avatar hosts. If the source becomes private, suspend publication and remove previously cached entries pending review. Apply these curation rules automatically on main. All remaining commits publish. A change to public visibility requires purge, including stale copies and rendered caches.

### Migration and access

The [Phase 1 migration](../packages/db/drizzle/0001_changelog.sql) defines this schema. Use separate dev and prod namespaces, credentials and database targets. The restricted core login inherits only changelog permissions. Apply the SQL to dev after owner approval.

Use parameterized `websearch_to_tsquery` for lexeme search. Purge completed receipts after 30 days and keep pending or failed receipts until resolved.

## Write path, concurrency and reconciliation

```mermaid
sequenceDiagram
  participant G as GitHub
  participant C as Core
  participant D as Postgres
  participant Q as QStash
  participant R as Redis
  participant N as Next.js
  G->>C: Signed push to main
  C->>D: Insert pending delivery or read existing status
  C->>Q: Publish delivery ID
  C-->>G: 202 after durable acceptance
  Q->>C: Signed worker request
  C->>G: Read authoritative main and bounded commit pages
  C->>D: Commit sanitized rows, progress and revision
  C->>R: Advance version and warm default list and facets
  C->>N: Authenticated tag invalidation
  C->>D: Mark cache revision delivered
```

Verify HMAC-SHA256 on the original bytes with a known-length digest, reject missing/malformed headers, compare in constant time, then parse JSON. Mount express.raw before JSON parsing, disable inflation, cap at 1 MiB for this free deployment. A legitimate larger payload can get 413; reconciliation still covers it. Check repository ID/owner/name, exact refs/heads/main and event type after signature verification. Answer signed ping 200, irrelevant events 204, bad signature 401. Deduplicate X-GitHub-Delivery with a unique insert. A processed duplicate returns 200. A pending duplicate must still be dispatchable. On publish failure return 503 and leave the durable pending receipt for the schedule. Do not acknowledge work held only in process memory. Rate-limit at ingress where possible and bound concurrent raw-body buffers before parsing. An in-memory limiter alone cannot promise distributed protection.

Use `pg_try_advisory_xact_lock` inside the same transaction that applies rows and advances the revision. Lock by namespace because entries are shared within it. The checkpoint binds each namespace to one repository and branch. A second caller returns busy before fetching GitHub. Test this with two concurrent connections. After acquiring the lock, read the current GitHub head, collect changes in memory and apply them together. A timed-out or failed attempt leaves the checkpoint unchanged. On retry, read main again. Retry cache delivery separately whenever cache_revision lags revision.

```mermaid
sequenceDiagram
  participant S as Schedule or operator
  participant C as Core worker
  participant G as GitHub
  participant D as Postgres
  S->>C: Request reconciliation
  C->>D: Acquire advisory lock and read last successful head
  C->>G: Conditional request for current main head
  alt Unchanged and no pending work
    C->>D: Record successful check
  else Changed or initial load
    C->>G: Page reachable history at fixed SHA
    C->>D: Apply curated rows and hide unreachable entries on rewrite
    C->>D: Complete snapshot and advance revision
  end
```

Use the ETag only for the same authenticated URL, representation and branch query. A 304 skips fetching history only when the prior sync finished and no publication work is pending. For multi-parent merges use the commits/compare endpoints with pagination to establish ancestry and enumerate the introduced range. Do not stop a traversal simply because a familiar SHA appeared on one parent. Page the full reachable set on divergence or an inconclusive comparison. Recheck head before final publish; if it moved, queue another sync. Main deletion freezes the last published snapshot and alerts the owner. Respect Retry-After, reset headers, 403/429 and jittered backoff. Manual GitHub redelivery is available for recent deliveries. [Webhook failures](https://docs.github.com/en/webhooks/using-webhooks/handling-failed-webhook-deliveries) · [Conditional requests](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api)

## Read contract and caches

- **GET /changelog** is server-to-server and requires X-Internal-Key. Validate q (100 characters), type, scope, author, from/to UTC dates, cursor and limit (default 20, maximum 50). Return 400 on unknown/invalid combinations or cursor/filter mismatch. Select visible rows first. Sort by committed_at DESC, sha DESC. Query the tuple strictly below the last tuple, fetch limit + 1 and emit hasMore and nextCursor. Bind opaque authenticated cursors to the filter hash and exact keyset values. New revisions leave issued cursors valid.
- **Public DTO**: ChangelogPage contains items, hasMore, nextCursor, facets, revision, asOf and freshness. Each item carries title, description, date, type, scope, breaking flag, sanitized author/co-authors and policy-permitted short SHA/URL. Return counts grouped by type, scope and author over the entire visible filtered result, independent of cursor; specify whether a facet excludes its own filter (recommend yes). Omit total. Test every outward field against the allowlist.
- **Write and health APIs**: POST /webhooks/github as above. POST /internal/changelog/sync with internal key accepts bounded backfill/reconcile requests and returns 202 plus run ID. QStash POST /internal/changelog/worker verifies its signed JWT with current/next keys, body and expected public destination; mount separately from the internal-key middleware or require both explicitly. GET /health returns liveness; expose last-success age and revision lag on authenticated GET /internal/changelog/status, optionally cached/coarsened age in health so a liveness probe never needs a working DB.
- **Contract location**. Import types from `@workspace/db/contracts/changelog`. Validate JSON at the web server boundary.

```mermaid
sequenceDiagram
  participant V as Visitor
  participant N as Next.js
  participant C as Core
  participant R as Redis
  participant D as Postgres
  V->>N: Open changelog URL
  alt Warm Next cache
    N-->>V: Cached published page data
  else Miss or background revalidation
    N->>C: Internal GET, bounded timeout
    C->>R: Version and query lookup
    alt Fresh hit
      R-->>C: Published result
    else Miss
      C->>D: Indexed visible rows and facets
      C->>R: Cache successful response
    end
    C-->>N: Page or retryable error
    N-->>V: Fresh page, matching stale result, or explicit fallback
  end
```

**Revision and keys.** Namespace by environment and repo. Use a schema prefix such as v1, global changelog:version within that namespace, and revision-specific list/facet/filter keys. SHA-256 a stable serialization of normalized q, lowercase login, validated enums, UTC bounds, limit and cursor. Normalize equivalent URL ordering/defaults. Advance the version to at least the committed DB revision atomically; blind INCR on a retry can diverge. Old revisions expire with no scans. Missing version keys recover from Postgres. After commit: advance version, warm default first page and facets, then call Next and acknowledge publication. Use an idempotent monotonic revision and retry failed stages.

**TTLs.** Next tagged fetch revalidates in 5 minutes; Redis list 5 minutes, facets 15 minutes, filter options 1 hour, with small expiry jitter. Keep the last sanitized successful result for the same normalized query for up to 24 hours. Version/scope stale copies as well. Core can serve stale Redis if DB fails; a dead core cannot serve Redis. Next can use its own previously cached successful response during failed revalidation. Do not cache failures or stale responses as fresh. Enforce the 24-hour policy using response asOf on reads. Expose a last-updated label. For a cold isolated cache with core unavailable, offer a retry and a clearly labeled historical snapshot on the unfiltered first page only. Never answer a filtered query with unfiltered seeds.

**Load and privacy.** Use SET NX with a 10-second lease and owner token, release by compare-and-delete. Other requests serve qualifying stale data or retry briefly with jitter. PG query timeout must be shorter than lock TTL. Bypass both caches for free-text search and deep cursors. Rate-limit free-text search and cap DB execution time. Cache only an allowlisted bounded set of common filter combinations. For a visibility withdrawal, skip stale serving, hard-expire the Next tag, remove approved fallback entries and verify disappearance. If Vercel cannot purge, disable the affected public read path until confirmed. Never put private data in the public cache in the first place.

**Next.js.** Implement one server-only client using native fetch, validated internal origin, X-Internal-Key, AbortSignal timeout (propose 3 seconds interactive; longer for background warming). Tag cacheable successful reads changelog, use stale-while-revalidate via revalidateTag(tag, 'max') for ordinary changes. Protect POST /api/revalidate/changelog with a dedicated secret, constant-time comparison, fixed tag and allowlisted operation. Use immediate expiry for removals. Test actual deployed Next cache behavior, including failed background fetches; an uncached request needs its own explicit fallback. SSR reads searchParams. Search submission/filter edits reset the cursor; URL encodes filters and pagination, Back/Forward restores them. Provide loading, empty, no-match/reset, stale, error/retry and populated states with accessible controls in both themes. Keep the static route as a switchable rollback source, retire seeds after a successful real-data trial. Never assign invented Git SHAs to them. [Next.js tag revalidation](https://nextjs.org/docs/app/api-reference/functions/revalidateTag)

## Free-tier envelope

Estimates are planning assumptions. Before enabling sync record existing account-wide consumption and the region/plan shown in each dashboard. Use separate namespaces for dev, one active schedule initially, no keep-alive pings. Alert at 70%, pause nonessential jobs at 85%, and use a static rollback before exhaustion. Free-tier eligibility and capacity are release gates.

| Provider | Published allowance | Example use and gate |
|---|---|---|
| Supabase | Free 500 MB database, 5 GB monthly uncached egress, 2 active projects. | 2,000 commits at an estimated 3 KiB each including indexes ≈ 6 MiB. 2,000 DB reads × 20 KiB ≈ 39 MiB/month. Measure pg_total_relation_size after backfill and include existing auth data. [Supabase pricing](https://supabase.com/pricing) |
| Upstash Redis | 500,000 commands/month, 250 MB, 10 GB monthly bandwidth. | Assume 10,000 visits, 90% Next hits. Redis hit ≈2 commands (version + GET), fill budget ≤10 (lock, list/facet reads and writes, stale copy and unlock); 900 hits ×2 + 100 fills ×10 = 2,800. At 10 pushes/day ×31 ×10 commands for revision/warming add 3,100. Budget 5,900/month plus retries and instrumentation. A pipeline saves round trips; count every command. Cap cached keys at the input allowlist and measure payload size. [Redis pricing](https://upstash.com/pricing/redis) |
| QStash | 1,000 delivery attempts/day, 1 MB/message, 10 active schedules. Retries count. | 10 push hints + 4 ticks = 14/day, ×3 attempts = 42/day. Check burst limits. [QStash pricing](https://upstash.com/pricing/qstash) |
| Render | 750 free running hours/workspace/month, sleeps after 15 idle minutes, wake about one minute. | 14 isolated daily wakes × 16 min ×31 ≈ 116 hours for core before read traffic. One continuously warm service consumes 744 hours in a 31-day month. Count both existing auth environments; if quota lacks headroom, reduce schedules or keep static delivery. Review bandwidth/build quotas too. [Render Free](https://render.com/docs/free) |
| Vercel Hobby | 1M function invocations, 1M CDN requests, 100 GB fast transfer, 10 GB fast origin transfer, 4 active CPU hours/month. Personal noncommercial eligibility matters for SpecAI. | 10,000 renders + 310 invalidations ≈ 10,310 invocations before other site traffic. At 50 KiB/visit ≈ 0.5 GB plus assets. Measure CPU, cache reads/writes and full-site bandwidth on dev. A commercial launch needs a separate hosting decision. [Hobby limits](https://vercel.com/docs/plans/hobby) |
| GitHub | REST typically 60 unauthenticated requests/hour or 5,000 authenticated. Standard hosted runners are free for this public repository. | At 100 commits/page a 2,000-commit backfill takes about 20 list calls plus head/ancestry checks. Throttle anonymous backfill or use a repo-scoped read token. QStash scheduling uses zero Actions runner minutes. Count existing CI and cap retry jobs. [REST limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) · [Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions) |

## Configuration and operator setup

See the [operator checklist](changelog-setup.md) for variables, credentials and setup order.

## Reliability and verification

Log structured events with correlation ID, delivery/run ID, operation, duration, count, revision, cache result and sanitized error code. Keep last successful *check* separate from last published *change*. Inspect authenticated status for age, pending deliveries, checkpoint, failed cache notification and quota counters. Alert if two scheduled checks are missed.

| Failure | User-visible behavior | Recovery |
|---|---|---|
| GitHub down or rate limited | Existing published snapshot | Preserve cursor; retry at reset with bounded jitter |
| Missed webhook, oversize push, cold Render | Cached page or labeled fallback | Six-hour head check; operator can redeliver or trigger sync |
| Core down on a cache miss | Bounded wait then matched stale/error state | Restore core, warm, invalidate; Redis stale is inaccessible to web |
| Redis down or quota reached | Core reads DB with concurrency/time limits | Recover revision from DB and warm; avoid unlimited DB fallback |
| Supabase down | Eligible stale data or temporary unavailable | Retry durable work; no head advancement or false acknowledgements |
| Duplicate/out-of-order delivery | One published revision per actual change | Unique receipt, fixed-head reconciliation and advisory lock |
| 25 commits, payload truncated or over byte cap | Complete batch eventually appears | Paginated list at fixed SHA; no assumption of 20 or complete payload |
| Force-push or revert | Consistent last completed snapshot during reconciliation | Recompute reachability; tombstone orphans, preserve revert history |
| Queue dispatch, warm or tag notification fails after DB commit | Pending receipt or revision lag is observable | Scheduled repair retries missing stage; visibility withdrawals fail closed |
| Empty result or invalid cursor | Explicit empty/no-match or refresh action | Reset pagination, retain valid filters; never mix unrelated snapshots |

Unit-test raw signature handling and modified bytes, parser/trailers, privacy redaction, automatic visibility rules, canonical keys, URL normalization and exact cursor boundaries. Integration-test realistic synthetic ping, normal, merge, bot, 25-commit, truncated, duplicate, reordered and force-push deliveries, under fake GitHub/queue and disposable migrated Postgres. Verify RLS denial for anon and authenticated, restricted core grants and exclusion of forbidden fields in logs/DTO/cache. Simulate crashes between receipt, queue publish, DB commit, version advance and tag notification. Test retry after a failed backfill and a main advance during pagination. Contract-test malformed filters, limits, cursor hash, facet counts, equal timestamps and the public field allowlist. Playwright against stubbed core covers light/dark, keyboard, SSR/deep links, Back/Forward, search, filters, pagination, empty, timeout/stale, hard withdrawal and static rollback. Rehearse a cold wake and compare real command counts against estimates before cutover.

## Independently shippable phases

| Phase | Likely files and dependency approvals | Estimate | Risk and done check |
|---|---|---|---|
| 0 Decisions and setup | Placeholder env examples, core Turbo env inputs and operator checklist | 0.5 day | Verify examples are trackable, runtime secrets are ignored and dev and prod have separate settings. |
| 1 Core and schema | Core scaffold, pnpm workspace and lockfile, Drizzle schema and SQL, shared type-only contract and tests | 1–2 days | Health, auth guard and env tests pass. Review the generated SQL, then run the disposable migration and RLS tests before applying to dev. |
| 2 Ingestion and backfill | services/core/src/changelog/{github,parse,curate,sync}.ts, DB repo; native fetch and crypto | 2–3 days | Backfill and replay on dev produce identical rows. |
| 3 Read API and Redis | Core read/cache modules and approved Upstash Redis REST client | 1–2 days | Stable pagination, correct facets and measured hit/miss budgets with Redis disabled/enabled. |
| 4 Web read path | apps/web/app/changelog/page.tsx, server client, controls, static adapter, tests. Approve Playwright only if no existing harness suffices. | 2–3 days | Flag off matches existing route. Flag on passes filtered SSR, URL navigation and outage checks. |
| 5 Live events and invalidation | Core webhook/worker, Next revalidation handler; add the approved official QStash verification SDK | 2 days | Signed dev push reaches visible page; retry, tampering and partial failure tests pass. |
| 6 Operations and cutover | Schedule setup, status endpoint, operator runbook, optional .github/workflows; no new service | 1–2 days | Missed push repaired, quotas measured, dev and production rollback rehearsed, readiness approved. |

| Prioritized item | Impact | Effort | Phase |
|---|---|---|---|
| Confirm publication/privacy and shared free capacity | Critical | Small | 0 |
| Restricted DB access, safe projection, durable checkpoint | Critical | Medium | 1–2 |
| Idempotent backfill and history rewrite recovery | Critical | Large | 2 |
| Canonical read API, auth and cache revision | High | Medium | 3 |
| URL-driven UI, flag and truthful fallback | High | Medium | 4 |
| HMAC, signed queue and recoverable invalidation | High | Medium | 5 |
| Schedule, alerting and cold-start drill | High | Medium | 6 |
| PR enrichment or fuzzy search | Optional | Medium | Revisit after actual use |

## Owner decisions

- Public SpecAI repository. Publish curated commits when they reach `main`. Label them as merged changes.
- Read path A, restricted Drizzle access, the proposed TTLs and six-hour reconciliation are approved.
- Backfill up to the 2,000 most recent commits. Use separate dev and prod namespaces, prefixes and credentials.
- The owner will check free-tier headroom. Vercel Hobby is approved for now and will be revisited at commercial launch.
- Core, Express and Zod are approved. Add Upstash Redis in Phase 3 and QStash in Phase 5. Database execution requires SQL approval and targets dev first.

## Hardening later

- Editorial review and manual wording overrides if automatic curation proves insufficient.
- Staged membership, resumable rewrites and fenced leases if full rewrites outgrow a single run and the advisory lock design changes.
- Revision-bound cursors if a later view requires strict snapshot consistency.
- Search caching if measured traffic and reuse justify it.
