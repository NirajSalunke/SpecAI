# SpecAI auth service

Clerk sends user events directly to this Express service. The existing Next.js sign-up and sign-in pages continue to use Clerk sessions independently of database sync.

## Prepare the development database

1. Install workspace dependencies with the pinned pnpm version. Use Node 24 LTS.
2. Copy `packages/db/.env.example` to `packages/db/.env`. Set `DIRECT_DATABASE_URL` to the development project's direct TLS Postgres URL. Use a migration account authorized to create the tables, policies and writer role. Check the target database before running the migration.
3. Run `pnpm db:migrate` at the repository root. It builds the typed schema package and applies pending SQL migrations. The runtime server never runs migrations on startup.
4. Provision a dedicated Postgres login for Render with an independently generated password. Use an ordinary inheriting login without schema ownership, elevated privileges or BYPASSRLS. Grant it membership with `GRANT specai_auth_writer TO your_service_login;` after substituting the actual login name. Keep the migration credential in the migration environment.
5. Copy `services/auth/.env.example` to `services/auth/.env`. Set `DATABASE_URL` to the TLS transaction-pooler URI for that login, `CLERK_WEBHOOK_SIGNING_SECRET` to the endpoint secret, and `INTERNAL_API_KEY` to a random secret of at least 32 characters. The runtime disables prepared statements for the pooler.

The migration enables RLS on both tables. The service role group can select, insert and update them. Public and Supabase API roles receive no table privileges. Keep the service login and webhook signing secret server-side.

## Run locally

From the repository root, run `pnpm --filter "@specai/auth..." build`. From `services/auth`, run `node --env-file=.env dist/index.js`. The default local port is 3100. A GET to `http://localhost:3100/health` returns `{"status":"ok"}` without contacting Postgres.

1. Forward a development tunnel to the auth port, for example with `ngrok http 3100`.
2. In the Clerk development instance, open **Webhooks**, add an endpoint using the tunnel HTTPS URL followed by `/webhooks/clerk`, and subscribe to `user.created`, `user.updated` and `user.deleted`. Copy this endpoint's signing secret to the service environment and restart the service.
3. Sign up through the existing web app using that Clerk instance. In the development database, check the user's Clerk ID, primary email and available profile fields. Edit the profile, replay a delivery from Clerk and delete the test account. Check the updated fields, the stable user UUID, the delivery status and the soft deletion timestamp.

## Render

Use the native Node runtime with root directory `services/auth`. Set the build command to `pnpm install --frozen-lockfile --prod=false && pnpm --filter "@specai/auth..." build`, the start command to `node dist/index.js`, and the health path to `/health`. The server listens on `0.0.0.0` and Render's `PORT`. Include `services/auth/**`, `packages/db/**`, shared build configs and workspace manifests in build filters to redeploy when shared code changes. [Render monorepo configuration](https://render.com/docs/monorepo-support)

Register `https://<your-render-service>/webhooks/clerk` in the matching Clerk instance and set the Render endpoint's signing secret. Configure the runtime database and internal credentials in Render. The Vercel app needs no webhook or database configuration.

## Route protection and retries

- `GET /health` is public and checks process availability.
- `POST /webhooks/clerk` is deliberately exempt from `X-Internal-Key`. The service verifies the original request body with the endpoint secret, signed timestamp and delivery ID before reading any fields. Bad signatures return 400. Verified unsupported events, completed writes and processed duplicates return 200. Processing failures return 500 so Clerk can retry.
- Only the `/internal` namespace checks `X-Internal-Key`. Core sends the same Auth internal key plus the caller’s Clerk session bearer token to `POST /internal/authorize`. The verified active org and token role scope the response.

Each successful user change and its delivery receipt commit together. Older snapshots cannot overwrite newer profile data. A processed deletion receipt also protects an account whose deletion arrived before its first profile. Retain those receipts. A failed database transaction records a sanitized error when the database is reachable. Signed payloads lacking a valid primary email or timestamp return 500 and log the delivery ID for inspection in Clerk.

## Workspace authorization

Set these in `services/auth/.env` locally and in the matching Render Auth service environment.
Use keys from the same Clerk instance as the caller.

| Variable | Purpose |
| --- | --- |
| CLERK_PUBLISHABLE_KEY | Clerk instance publishable key for the Backend SDK. |
| CLERK_SECRET_KEY | Server secret for cold workspace and membership lookups. |
| CLERK_JWT_KEY | Clerk JWT public key in PEM format for offline session verification. |
| CLERK_AUTHORIZED_PARTIES | Comma-separated exact browser origins issuing the sessions. Include the port for localhost. |

Core will send its `AUTH_INTERNAL_API_KEY` as the Auth service’s `X-Internal-Key`. The Web-to-Core credential is separate.
The endpoint accepts `project:read` and `project:create`. Inactive orgs and pending sessions cannot authorize.
A cold membership lookup has a 3.5-second HTTP timeout and runs before the transaction starts. Concurrent requests for the same org and user share one lookup in each Auth process. After lookup, hydration takes the same org lock as webhooks and rechecks the database before writing.
On an upstream outage Core receives 503 and can retry.

## Regression checks

Build the packages, then run `pnpm --filter @specai/auth test`. The DB tests opt in through `AUTH_TEST_DATABASE_URL`. Use the restricted Auth writer login on the explicitly selected development database. Each test checks a fresh UUID namespace before writing and prints that UUID for cleanup. No Clerk dashboard or remote Auth endpoint is involved.

After a successful run the workspace test leaves two workspaces (`org_test_<uuid>_primary` soft-deleted and `org_test_<uuid>_rejoin` active), four memberships with prefix `test_<uuid>_` (`primary`, `rejoin` and `rejoin_second` soft-deleted, `rejoin_third` active), and 22 workspace receipts (`test_<uuid>_<number>`). The user test prints a separate UUID and leaves one soft-deleted user (`user_test_<uuid>_primary`) and seven user receipts with its delivery prefix. A failed run may leave a subset. Use exact UUIDs when inspecting or cleaning these fixtures.
