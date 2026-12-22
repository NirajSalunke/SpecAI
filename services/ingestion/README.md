# Ingestion service

`GET /health` returns HTTP 200 and `{"status":"ok"}`. The service starts in health-only mode when `RESEND_WEBHOOK_SECRET` is blank. With capture and Auth settings configured, `POST /webhooks/resend` accepts signed `email.received` events.

## Local check

From the repository root, run the shared dev command.

```sh
pnpm install --frozen-lockfile
pnpm run dev
```

Open `http://localhost:3300/health`. To change the local port, set `PORT_INGESTION` in the root `.env`. Use `pnpm run dev --filter=@specai/ingestion` to start only ingestion. Both commands build the service and logger before startup.

## First Render deployment

After the scaffold is available on GitHub, connect `NirajSalunke/SpecAI` to a free Render Node Web Service. Use the branch containing the reviewed scaffold and these settings. [Render Web Services](https://render.com/docs/web-services)

| Setting | Value |
| --- | --- |
| Root Directory | Repository root (leave blank) |
| Build Command | `corepack pnpm install --frozen-lockfile --prod=false && corepack pnpm --filter @specai/ingestion... build` |
| Start Command | `node services/ingestion/dist/index.js` |
| Health Check Path | `/health` |
| Auto-Deploy | Off |
| Environment | `NODE_VERSION=24.19.0`, `LOG_ENV=preview` for the initial deployment |

The service listens on `0.0.0.0` and uses Render's injected `PORT`. After the first deployment, check that the service URL plus `/health` returns HTTP 200 and `{"status":"ok"}`. [Render monorepo setup](https://render.com/docs/monorepo-support) · [Render health checks](https://render.com/docs/health-checks)

## Supabase foundation

1. Apply the repository migrations to the intended development database using the direct migration account. Migration `0005_email_ingestion` requires PostgreSQL 16 or later and permission to create roles and assign function ownership.
2. In the same project's SQL editor, run [inbound-email-storage.sql](../../packages/db/supabase/inbound-email-storage.sql). It creates the private `inbound-email` bucket and prevents browser API roles from using it even if another bucket has a broad Storage policy. If the bucket already exists as public, the script fails. Make it private before proceeding. Use the Storage API for file uploads, downloads, and deletion. [Supabase bucket setup](https://supabase.com/docs/guides/storage/buckets/creating-buckets) · [Supabase Storage access control](https://supabase.com/docs/guides/storage/security/access-control)
3. Create a dedicated inheriting Postgres login for ingestion with a generated password, no schema ownership, no elevated attributes, and no `BYPASSRLS`. Grant it only `specai_ingestion_writer`. Keep its TLS transaction-pooler URL and the direct migration credential separate. The login can execute the exact-address lookup and capture routines and has no direct access to the intake tables.

   ```sql
   CREATE ROLE specai_ingestion_login LOGIN INHERIT NOBYPASSRLS PASSWORD '<generated password>';
   GRANT specai_ingestion_writer TO specai_ingestion_login;
   ```

   Start from the transaction-pooler connection string in the dev project's **Connect** dialog. Use `specai_ingestion_login.<project-ref>` as the user, the URL-encoded password, and `sslmode=require`. [Supabase connection strings](https://supabase.com/docs/guides/database/connecting-to-postgres)

Ingestion requires Resend's receiver-generated DMARC pass and asks Auth to match the sender to a verified Clerk email and an active live membership. An unknown or unauthorized sender is acknowledged without any Supabase writes. The database checks the sender's Email intake permission under the workspace lock before claiming the delivery and again before completing it. The completion records the authorizing membership with the captured message. [Resend receiving response](https://resend.com/docs/api-reference/emails/retrieve-received-email)

If access changes during upload, the completion check prevents publishing the email and its attachment records. Objects already uploaded during that attempt can remain in the private bucket under the incomplete delivery's prefix.

For database verification, set `CHANGELOG_TEST_DATABASE_URL` to an empty loopback PostgreSQL database named `specai_changelog_test_<suffix>` with a test administrator who can create roles. Run from the repository root.

```sh
pnpm --filter @workspace/db test:changelog-migration
```

For Storage verification in a disposable Supabase project, upload a fixture using a server credential. Confirm the authenticated server download matches the original bytes, and that the public URL and requests with browser credentials cannot read the object. Use the Storage API to remove the fixture.

## Project intake addresses

Apply migration `0006_project_email_lifecycle` in dev before deploying the Core and Auth code for this phase. The migration backfills active projects in active workspaces in the migration transaction. It preserves existing primary aliases, and archived projects and deleted workspaces are excluded. Run the migration while project and workspace write traffic is quiet because the backfill locks each affected workspace.

Core returns `emailAddress` with project data. Workspace admins can rename a project through `PATCH /projects/:id` with a JSON `name`, or archive it through `POST /projects/:id/archive`. Both routes use the existing Core internal key and Auth bearer checks. Workspace changes continue through Clerk synchronization. Renames keep previous aliases eligible until disabled, and archive or workspace soft deletion disables every affected alias.

After applying `0006`, check for eligible projects without a primary alias. The result should be empty.

```sql
SELECT p.id
FROM public.projects p
JOIN public.workspaces w ON w.id = p.workspace_id
WHERE p.archived_at IS NULL AND w.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.project_email_aliases a
    WHERE a.workspace_id = p.workspace_id AND a.project_id = p.id
      AND a.is_primary AND a.disabled_at IS NULL
  );
```

Use the migration integration test to verify lifecycle behavior on a disposable PostgreSQL database. Migration `0007_inbox_email_domain` makes `@inbox-specai.runs-on.dev` the primary domain for new and existing projects. The previous aliases stay in the database for history, and each change has a `domain_changed` audit event. Apply `0007` when project and workspace write traffic is quiet.

## Phase 4 live verification

1. Apply `0011_email_intake_rbac` to dev through the same Drizzle migration command used for `0010`. Confirm the test project has an active, primary `@inbox-specai.runs-on.dev` address.
2. In Resend, create a webhook for `email.received` at `https://ingestion.spec-ai.runs-on.dev/webhooks/resend`. If the custom HTTP hostname is unavailable, use the ingestion service’s Render URL with the same path. Copy the webhook’s signing secret and create a Resend API key with Full Access so the service can read receiving data.
3. Set the values below in the ingestion service’s Render environment. For local work, put them in the repository root `.env`.

   | Variable | Value |
   | --- | --- |
   | `INGESTION_DATABASE_URL` | TLS transaction-pooler URL for the dedicated Postgres login. |
   | `INGESTION_SUPABASE_URL` | Dev Supabase project URL. |
   | `INGESTION_SUPABASE_SECRET_KEY` | Server-only Supabase secret key for Storage uploads. |
   | `RESEND_API_KEY` | Resend API key with receiving read access. |
   | `RESEND_WEBHOOK_SECRET` | Signing secret for the webhook created in step 2. |
   | `AUTH_SERVICE_URL` | Existing Auth service HTTPS origin. For local Auth use `http://127.0.0.1:3100`. |
   | `AUTH_INTERNAL_API_KEY` | The same server-side value Core uses to call Auth. |

4. Deploy Auth, then Core, the web app, and ingestion from the reviewed commit in dev. Keep the production webhook off until these checks pass. Verify `/health`. Open the test project and click **Copy address** under **Project intake email**. Send a small attachment from a verified Clerk address whose member has Email intake on that project. Use the alias as the sole **To** recipient and give the message a unique subject. Check for HTTP 200 on that email's webhook delivery in Resend.
5. Run the query below in the dev SQL editor with that subject. Check the workspace and project IDs, `complete` status, body, attachment name and size. Download both objects from the private `inbound-email` bucket and compare the attachment with the file you sent. Replay the same webhook in Resend and verify the email and attachment still have one row each.

```sql
SELECT e.workspace_id, e.project_id, alias.address, e.status, e.metadata->>'text' AS body,
       e.raw_object_path, a.file_name, a.byte_size, a.object_path
FROM public.inbound_emails e
JOIN public.project_email_aliases alias ON alias.id = e.alias_id
LEFT JOIN public.inbound_email_attachments a ON a.email_id = e.id
WHERE e.metadata->>'subject' = 'SpecAI Phase 4 unique test subject';
```

6. Send separate messages from a non-member, a member with Read only, a member granted Email intake on another project, and a removed member. Verify ingestion logs show `sender_not_allowed` and neither the delivery IDs nor their attachments appear in Supabase. Resend may still list the received messages in its own dashboard.

Capture routes only a single distinct Resend `to` address that matches an active alias on the receiving domain. Unknown, disabled, and ambiguous recipients are acknowledged without saving their contents. The service verifies the raw webhook signature, retrieves the original email and attachment bytes from Resend, and uses deterministic private object paths. It returns a retryable response on upstream failures before completion. Capture currently runs within the webhook request, with a 25-second upstream deadline and a 50 MiB limit per downloaded object.
