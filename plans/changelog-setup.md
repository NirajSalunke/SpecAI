# Changelog setup checklist

Use the dev deployment and database first. Keep dev and prod in separate database targets, and prefix Redis keys with `specai:changelog:v1:dev` or `specai:changelog:v1:prod` plus the repository ID. Use distinct secrets and destinations for each environment.

## Phase 0 and Phase 1

1. Copy the root `.env.example` to root `.env`. Set `CHANGELOG_NAMESPACE=dev` and use `PORT=3200` locally.
2. Generate **secret** `CORE_INTERNAL_API_KEY` with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`. Save it in root `.env` and in the matching Render core service under **Environment → Add Environment Variable**. Set `CHANGELOG_NAMESPACE=dev` on the dev service and `prod` on the production service when it is ready. Render supplies `PORT`. Use a distinct key for prod. [Render environment setup](https://render.com/docs/configure-environment-variables)
3. For the eventual Render core service, use the repo root, build with `pnpm install --frozen-lockfile --prod=false && pnpm --filter "@specai/core..." build`, and start with `pnpm --filter @specai/core start`. Use `/health` for the health check. Locally run `pnpm --filter @specai/core dev` from the root or `pnpm dev` from `services/core`.
4. In the **dev** Supabase project, open **Connect → Direct connection** and put the database owner's TLS URL in `packages/db/.env` as **secret** `DIRECT_DATABASE_URL`. Substitute the database password and percent-encode reserved URL characters. If your machine cannot reach the direct IPv6 endpoint, use the Session pooler URL for the migration. Review the [generated SQL](../packages/db/drizzle/0001_changelog.sql) before any execution. Save the migration credential locally and keep it out of both Render and Vercel. [Supabase connection modes](https://supabase.com/docs/guides/database/connecting-to-postgres)
5. After the migration passes verification on dev, create the dedicated login using the steps below.

## Dedicated core login in Supabase dev

1. Open `psql` using the dev database owner connection. Confirm the project reference and host against the **dev** Supabase dashboard before changing roles.
2. Paste the following in `psql`. `\password` prompts for a unique, generated password without putting it in pasted SQL or shell history. Generate it in your password manager or use the 32-byte generator above and store the result in your password manager.

   ```sql
   CREATE ROLE specai_core_dev LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
   \password specai_core_dev
   GRANT specai_core_writer TO specai_core_dev;
   ```

3. In **Supabase dev → Connect → Transaction pooler**, copy the pooler host. Use port `6543` and username `specai_core_dev.<DEV_PROJECT_REF>`.

   ```text
   postgresql://specai_core_dev.<DEV_PROJECT_REF>:<URL_ENCODED_PASSWORD>@<DEV_POOLER_HOST>:6543/postgres?sslmode=require
   ```

4. Store that URL as **secret** `DATABASE_URL` in `services/core/.env` and in the **dev Render core service → Environment**. Use the exact pooler hostname from the dashboard. Keep the owner URL in `packages/db/.env` under `DIRECT_DATABASE_URL`. The database scaffold uses `bigint` inside Drizzle and decimal strings at the API boundary. Runtime queries will use the shared connector with prepared statements disabled. [Supabase connection modes and custom role usernames](https://supabase.com/docs/guides/database/connecting-to-postgres)

## Values for later phases

| Phase | Variable | Where and how to get it |
|---|---|---|
| 2 | `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BRANCH`, `GITHUB_REPO_ID` | In root `.env` and Render core. Set `NirajSalunke`, `SpecAI`, `main`, and the numeric `id` from the public GitHub repository API. |
| 2 | **Secret** `GITHUB_TOKEN` | Optional. If anonymous requests hit the quota, go to GitHub **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**. Select only SpecAI with Contents read-only and Metadata read-only. Put it in root `.env` and Render core. |
| 3 | `UPSTASH_REDIS_REST_URL` and **secret** `UPSTASH_REDIS_REST_TOKEN` | In Upstash **Redis → your database → REST API**, copy the endpoint and write-enabled token into root `.env` and Render core. Use the environment-specific key prefix. |
| 4 | `CORE_BASE_URL`, `CHANGELOG_SOURCE`, **secret** `CORE_INTERNAL_API_KEY` | In `apps/web/.env.local` and Vercel **Project → Settings → Environment Variables**. Use the matching Render HTTPS base URL and copy that environment's internal key. Use `static` initially, then switch to `core` when cutover is approved. Scope Preview to dev and Production to prod. |
| 5 | **Secret** `GITHUB_WEBHOOK_SECRET` | Generate a fresh 32-byte key with the command above. Store in root `.env` and Render core. In GitHub **Repository Settings → Webhooks → Add webhook**, enter the Render core URL plus `/webhooks/github`, choose `application/json`, paste the same secret, enable SSL verification and subscribe to push only. Start with the dev endpoint. |
| 5 | `QSTASH_URL`, **secrets** `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` | In the Upstash **QStash** console, copy the regional URL, API token, and signing keys from the same region into root `.env` and Render Core. The default is EU. For US East use `https://qstash-us-east-1.upstash.io`. Set `CHANGELOG_WORKER_URL` to the corresponding public Core URL plus `/internal/changelog/worker`. [QStash regions](https://upstash.com/docs/qstash/howto/multi-region) |
| 5 | `CHANGELOG_REVALIDATE_URL`, **secret** `CHANGELOG_REVALIDATE_SECRET` | Generate a fresh key with the command above. Put it in root `.env`, Render core, `apps/web/.env.local` and Vercel for that environment. Set the URL in core to the matching Vercel origin plus `/api/revalidate/changelog`. |
| 6 | Reconciliation schedule | In QStash **Schedules** create an environment-specific schedule using the settings below. Enable dev first and check account-wide capacity before enabling prod. |

[GitHub repository API](https://docs.github.com/en/rest/repos/repos#get-a-repository) · [GitHub webhook setup](https://docs.github.com/en/webhooks/using-webhooks/creating-webhooks) · [Upstash Redis REST](https://upstash.com/docs/redis/features/restapi) · [QStash security](https://upstash.com/docs/qstash/features/security) · [Vercel environment variables](https://vercel.com/docs/environment-variables)

## Phase 2 manual sync

After confirming the restricted login and target, set `CHANGELOG_NAMESPACE=dev` and `GITHUB_REPO_ID` in the root `.env` and the transaction-pooler URL in `services/core/.env`. Run these from the repository root:

```powershell
pnpm --filter '@specai/core...' build
pnpm --filter @specai/core changelog:sync
```

A successful first run reports `synced`, the revision and the imported row count. Repeat it with the same GitHub head and expect `unchanged` and the same revision. A concurrent invocation returns `busy`. A moved head or upstream failure leaves the last published snapshot and checkpoint intact. The one-shot CLI is limited to the dev namespace. Webhook dispatch, scheduling and the public read path ship in later phases.

## Phase 3 Core reads

For a one-off dev repair, build as above and run `pnpm --filter @specai/core changelog:sync --full-history`. It reimports all reachable `main` commits even when the checkpoint already matches GitHub. After repair, trigger the deployed Core sync against the same namespace to publish the new revision and revalidate Vercel.

Set `CORE_INTERNAL_API_KEY`, `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` in the root `.env`. Keep `GITHUB_REPO_ID` and `CHANGELOG_NAMESPACE` there and keep `DATABASE_URL` in `services/core/.env`. Start with `pnpm --filter @specai/core dev`. Call `GET http://localhost:3200/changelog` with the `X-Internal-Key` header. Supported query parameters are `q`, `type`, `scope`, `author`, `from`, `to`, `limit` and `cursor`. Dates use `YYYY-MM-DD` and both bounds are inclusive in UTC. Pass the same filters with a returned cursor.

Redis caches the default and type-only first pages. The version pointer is checked against Postgres at most every 30 seconds per running Core process under normal operation. This keeps manual Phase 2 syncs visible before webhook-driven invalidation exists. Free-text search bypasses result caching. On a matching cached response during an outage, read `freshness` and `asOf` to identify stale data.

## Phase 4 web preview and rollback

In `apps/web/.env.local`, set `CHANGELOG_SOURCE=core`, `CORE_BASE_URL=http://localhost:3200` and the same `CORE_INTERNAL_API_KEY` as local Core. Restart the web server and open `/changelog`. For Vercel Preview, use the deployed Render HTTPS origin and its matching key. Verify search, filtering, pagination and an unavailable Core before enabling Production. Set `CHANGELOG_SOURCE=static` and restart or redeploy to restore the original static page. The public URL stays `/changelog`.

When the webhook exists, test locally by forwarding port 3200 through an HTTPS development tunnel, then use its URL plus `/webhooks/github` on a temporary GitHub endpoint with its own secret. In GitHub **Webhook → Recent Deliveries**, redeliver a known push and verify a single logical update.

## Disposable database verification

After SQL approval, set **secret** `CHANGELOG_TEST_DATABASE_URL` to a fresh, empty local Postgres database named `specai_changelog_test_…` on a disposable cluster. Use a local admin capable of creating and assuming test roles. Configure loopback password authentication so the test can open a separate connection with the restricted test login. Run `pnpm --filter @workspace/db test:changelog-migration`. The test rejects remote hosts, commits the migrations to allow an independent login and drops the temporary login on exit. Discard the disposable cluster after verification.

## Phase 5 dev rollout

1. Set the Phase 5 variables on the matching Render Core and Vercel Preview deployments. Use two different strong secrets for GitHub signing and Next.js revalidation. Vercel needs only the revalidation secret in addition to the Phase 4 settings. Use a stable Vercel HTTPS origin that the Core server can reach. If Vercel deployment protection intercepts the request, configure authorized machine access for that preview before enabling GitHub delivery.
2. Deploy both services. Confirm Core `/health` responds. An unsigned `POST /api/revalidate/changelog` should return `401` when the Vercel secret is set.
3. In GitHub **Settings → Webhooks → Add webhook**, use `https://<core-host>/webhooks/github`, select `application/json`, paste the GitHub signing secret, and select push events. Test the signed ping. Core only queues pushes for SpecAI `main`.
4. Redeliver an existing `main` push or issue an authenticated `POST /internal/changelog/sync` for a manual test. GitHub should receive `202`, QStash should record a worker `204`, and the delivery row should show `processed`. On a new revision, `cache_revision` should catch up and the next changelog request should show the updated entries. Redelivering an already processed GitHub delivery should return `200`.
5. If queueing fails, use GitHub **Recent Deliveries → Redeliver**. If a worker hits the retry limit, retry it from QStash or redeliver the GitHub event. An incomplete cache publication is retried against the same revision. Phase 6 adds scheduled recovery for missed deliveries.

The callback hard-expires the changelog tag for each unpublished revision. This keeps a retried history rewrite from serving withdrawn entries while the next page is refreshed. Pages already open in a browser pick up the refreshed data on a subsequent request.

## Phase 6 reconciliation and cutover

Deploy Core before creating the schedule. In the same QStash region as Core, configure one schedule for dev:

| Setting | Value |
| --- | --- |
| Schedule ID | `specai-changelog-dev` |
| Cron (UTC) | `17 3,9,15,21 * * *` |
| Destination | Exact configured `CHANGELOG_WORKER_URL` |
| Method | `POST` |
| Content-Type | `application/json` |
| Body | `{"reconcile":true}` |
| Retries | `2` |
| Timeout | `90s`, where supported by the QStash plan |

QStash signs the request automatically. Send a one-off QStash message with the same destination and body for an immediate smoke test. Expect `204` in QStash Logs, `Changelog reconciliation completed` in Render logs, and an updated `lastSuccess` from `GET /internal/changelog/status` with `X-Internal-Key`. On a missed push, the checkpoint should move to the current `main` SHA and `cacheRevision` should catch up to `revision`. Older failed webhook receipts can remain for debugging even after reconciliation repairs the changelog. Investigate if the last successful check is more than 12 hours old or the revision stays ahead of the cache revision.

Before cutover, verify a missed push is recovered in dev, check account quotas, and rehearse the Vercel `CHANGELOG_SOURCE=static` rollback and redeploy in dev. Roll out to production only after review using its own Core endpoint and namespace. Pause the relevant QStash schedule if recurring retries need investigation.

## Dev rollout and recovery

After the disposable checks pass, apply the approved migration with `pnpm --filter @workspace/db db:migrate` after building the DB package and verifying the dev direct connection. Inspect the migration journal and run `\dp public.changelog_entries`, `\dp public.changelog_sync_state` and `\dp public.webhook_deliveries` in dev `psql`. Also inspect `pg_policies` to confirm the RLS policies.

A failed migration transaction rolls back its table changes, grants, policies and journal entry. The migration runner can create its metadata schema and table before the transaction. Inspect the journal and table state before retrying. Keep the static changelog active. If a successfully applied migration ever needs reversing, use a reviewed forward rollback migration and preserve any rows that need to be retained. The cluster-wide writer role can be shared across databases, so leave it in place.
