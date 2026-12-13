import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import postgres from "postgres"
import { checkProjectIsolation } from "./project-isolation.mjs"

const coreUrl = process.env.CORE_TEST_DATABASE_URL
const authUrl = process.env.AUTH_TEST_DATABASE_URL

test("restricted Core login enforces project isolation", { skip: !coreUrl || !authUrl }, async t => {
  const core = postgres(coreUrl, { prepare: false, max: 1 })
  const auth = postgres(authUrl, { prepare: false, max: 1 })
  t.after(async () => { await Promise.all([core.end(), auth.end()]) })
  const grants = {
    projects: ["SELECT", "INSERT", "UPDATE"],
    workspaces: ["SELECT"],
    workspace_memberships: [], workspace_webhook_events: [], users: [], webhook_events: [],
    changelog_entries: ["SELECT", "INSERT", "UPDATE"],
    changelog_sync_state: ["SELECT", "INSERT", "UPDATE"],
    webhook_deliveries: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  }
  const privileges = ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]
  const [identity] = await core`select pg_has_role(current_user, 'specai_core_writer', 'USAGE') as writer,
    row_security_active('public.projects') as secured`
  assert.ok(identity.writer && identity.secured, "Use the restricted Core login with RLS enabled")
  const [writer] = await auth`select pg_has_role(current_user, 'specai_auth_writer', 'USAGE') as allowed,
    row_security_active('public.workspaces') as secured`
  assert.ok(writer.allowed && writer.secured, "Use the restricted Auth login")
  const rows = await core`select tablename, permission,
      has_table_privilege(current_user, format('public.%I', tablename), permission) as allowed
    from pg_tables cross join unnest(${core.array(privileges)}::text[]) as perms(permission)
    where schemaname = 'public'`
  for (const row of rows) {
    assert.equal(row.allowed, (grants[row.tablename] ?? []).includes(row.permission),
      row.tablename + " " + row.permission)
  }
  for (const name of Object.keys(grants)) assert.ok(rows.some(row => row.tablename === name))
  const [policy] = await core`select qual, with_check from pg_policies
    where schemaname = 'public' and tablename = 'projects' and policyname = 'core_project_access'`
  assert.ok(policy?.qual?.includes("app.workspace_id") && policy.with_check?.includes("app.workspace_id"),
    "Apply 0004 before running this test")

  const run = randomUUID()
  t.diagnostic("Project fixture UUID: " + run)
  const orgA = "org_test_" + run + "_a"
  const orgB = "org_test_" + run + "_b"
  // One atomic insert. Unique org IDs prevent overwriting an existing workspace.
  const workspaces = await auth`insert into public.workspaces (clerk_org_id, name, clerk_updated_at, clerk_event_at)
    values (${orgA}, 'RLS fixture A', now(), now()), (${orgB}, 'RLS fixture B', now(), now())
    returning id, clerk_org_id`
  const a = workspaces.find(row => row.clerk_org_id === orgA).id
  const b = workspaces.find(row => row.clerk_org_id === orgB).id
  const [match] = await core`select count(*)::int as total from public.workspaces
    where (id = ${a} and clerk_org_id = ${orgA}) or (id = ${b} and clerk_org_id = ${orgB})`
  assert.equal(match.total, 2, "Core and Auth must use the same test database")
  await checkProjectIsolation(core, a, b, "user_test_" + run + "_creator", t)
})
