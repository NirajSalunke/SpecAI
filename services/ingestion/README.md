# Ingestion service

The initial service exposes `GET /health`. It returns HTTP 200 and `{"status":"ok"}` when the process can serve requests. The scaffold starts without credentials.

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
3. Create a dedicated inheriting Postgres login for ingestion with a generated password, no schema ownership, no elevated attributes, and no `BYPASSRLS`. Grant it only `specai_ingestion_writer`. Keep its TLS transaction-pooler URL and the direct migration credential separate. The login can execute the exact-address lookup and capture routines and has no direct access to the intake tables. The health-only web service does not consume the database credentials yet.

The repository claims a delivery before uploads, returning a stable email ID and object prefix. Once the original email and all parts are uploaded, its completion routine saves the metadata and attachment pointers in one transaction.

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

Use the migration integration test to verify lifecycle behavior on a disposable PostgreSQL database. A primary alias is a database routing record. Receiving mail at `@ingest.spec-ai.runs-on.dev` also requires the inbound provider and MX setup.
