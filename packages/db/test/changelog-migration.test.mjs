import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { test } from "node:test"
import { drizzle } from "drizzle-orm/postgres-js"
import { migrate } from "drizzle-orm/postgres-js/migrator"
import postgres from "postgres"
import { checkProjectIsolation, scoped } from "./project-isolation.mjs"
import { checkOwnerBootstrap } from "./rbac-owner-bootstrap.mjs"
import { checkProjectInbox } from "./project-inbox.mjs"
import { createProjectInboxRepository } from "../dist/project-inbox.repo.js"
import { changelogSyncState } from "../dist/changelog.schema.js"
import { syncChangelog } from "../dist/changelog.repo.js"
import { createChangelogDeliveries } from "../dist/changelog-delivery.repo.js"
import { createEmailIngestionRepository } from "../dist/email-ingestion.repo.js"
import { createProjectsRepository } from "../dist/projects.repo.js"
import { processWorkspaceChange, resolveWorkspace } from "../dist/workspace.repo.js"

const allowedTables = new Set(["changelog_entries", "changelog_sync_state", "webhook_deliveries", "workspaces", "projects"])
const workspaceGrants = {
  workspaces: { auth: ["SELECT", "INSERT", "UPDATE"], core: ["SELECT"] },
  workspace_memberships: { auth: ["SELECT", "INSERT", "UPDATE"], core: [] },
  workspace_webhook_events: { auth: ["SELECT", "INSERT", "UPDATE"], core: [] },
  projects: { auth: [], core: ["SELECT", "INSERT", "UPDATE"] },
}
const emailTables = ["project_email_aliases", "project_email_alias_events", "inbound_emails", "inbound_email_attachments"]
const protectedTables = new Set([...allowedTables, ...Object.keys(workspaceGrants), ...emailTables])
const apiRoles = ["anon", "authenticated", "service_role"]

test("migration isolates a real core login and denies the Supabase API roles", async t => {
  assert.ok(process.env.CHANGELOG_TEST_DATABASE_URL, "Set a disposable loopback database URL")
  const url = new URL(process.env.CHANGELOG_TEST_DATABASE_URL)
  assert.ok(["postgres:", "postgresql:"].includes(url.protocol))
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
  assert.match(url.pathname, /^\/specai_changelog_test_[a-z0-9_]+$/)
  const sql = postgres(url.href, { max: 1, prepare: false })
  const login = `specai_test_${randomBytes(8).toString("hex")}`
  let loginCreated = false
  let core

  try {
    const [existing] = await sql`select count(*)::int as count from pg_tables where schemaname = 'public'`
    assert.equal(existing.count, 0, "Use an empty disposable database")
    for (const role of apiRoles) {
      const [existingRole] = await sql`select 1 from pg_roles where rolname = ${role}`
      if (!existingRole) await sql`create role ${sql(role)} nologin`
    }
    await sql`alter default privileges in schema public grant all on tables to anon, authenticated, service_role`
    await sql`alter default privileges grant execute on functions to anon, authenticated, service_role`

    const migration = await readFile(new URL("../drizzle/0001_changelog.sql", import.meta.url), "utf8")
    const [roleStatement] = migration.split("--> statement-breakpoint")
    await sql.unsafe(roleStatement)
    const migrationsFolder = fileURLToPath(new URL("../drizzle/", import.meta.url))
    await migrate(drizzle(sql), { migrationsFolder })
    await migrate(drizzle(sql), { migrationsFolder })

    await t.test("new workspaces bootstrap their exact Clerk creator membership once", async () => {
      const rollback = new Error("Discard Owner bootstrap fixture")
      await assert.rejects(sql.begin(async tx => {
        await checkOwnerBootstrap(tx)
        throw rollback
      }), error => error === rollback)
    })

    await t.test("RBAC roles seed without grants and the legacy backfill stays reviewable", async () => {
      const [tenant] = await sql`insert into public.workspaces
        (clerk_org_id, name, clerk_updated_at, clerk_event_at)
        values ('org_rbac_foundation', 'RBAC', now(), now()) returning id`
      const [otherTenant] = await sql`insert into public.workspaces
        (clerk_org_id, name, clerk_updated_at, clerk_event_at)
        values ('org_rbac_foundation_other', 'Other RBAC', now(), now()) returning id`
      const roles = await sql`select id, kind from rbac.roles where workspace_id = ${tenant.id} order by kind`
      assert.deepEqual(roles.map(({ kind }) => kind), ["owner", "viewer"])
      const [owner, viewer] = roles
      const viewerPermissions = await sql`select permission_key from rbac.role_permissions
        where workspace_id = ${tenant.id} and role_id = ${viewer.id}`
      assert.deepEqual([...viewerPermissions], [{ permission_key: "project:read" }])
      const [otherViewer] = await sql`select id from rbac.roles where workspace_id = ${otherTenant.id} and kind = 'viewer'`
      const addMember = async (workspaceId, name, role, removed = false) => {
        const [membership] = await sql`insert into public.workspace_memberships
          (workspace_id, clerk_membership_id, clerk_user_id, role, clerk_updated_at, clerk_event_at, deleted_at)
          values (${workspaceId}, ${`orgmem_rbac_${name}`}, ${`user_rbac_${name}`}, ${role}, now(), now(),
            case when ${removed} then now() end) returning id`
        return membership.id
      }
      const admin = await addMember(tenant.id, "admin", "admin")
      const member = await addMember(tenant.id, "member", "member")
      const unknown = await addMember(tenant.id, "unknown", "future_role")
      await addMember(tenant.id, "removed", "admin", true)
      const otherMember = await addMember(otherTenant.id, "other", "member")
      const [project] = await sql`insert into public.projects (workspace_id, name, created_by_clerk_user_id)
        values (${otherTenant.id}, 'Other project', 'user_rbac_other') returning id`

      const candidates = await sql`select membership_id, proposed_role_id, scope_type
        from rbac.legacy_backfill_candidates where workspace_id = ${tenant.id}`
      assert.deepEqual(Object.fromEntries(candidates.map(row => [row.membership_id, [row.proposed_role_id, row.scope_type]])), {
        [admin]: [owner.id, "all"], [member]: [viewer.id, "all"], [unknown]: [null, "all"],
      })
      const [unassigned] = await sql`select count(*)::int as count from rbac.assignments`
      assert.equal(unassigned.count, 0, "The migration must leave membership grants to the approved cutover")

      const assign = (workspace, membership, role, kind, scope) => sql`insert into rbac.assignments
        (workspace_id, membership_id, role_id, role_kind, scope_type)
        values (${workspace}, ${membership}, ${role}, ${kind}, ${scope})`
      await assert.rejects(assign(tenant.id, member, otherViewer.id, "viewer", "all"), { code: "23503" })
      await assert.rejects(assign(tenant.id, otherMember, viewer.id, "viewer", "all"), { code: "23503" })
      await assert.rejects(assign(tenant.id, admin, owner.id, "owner", "selected"), { code: "23514" })
      await assert.rejects(sql`insert into rbac.role_permissions (workspace_id, role_id, role_kind, permission_key)
        values (${tenant.id}, ${viewer.id}, 'viewer', 'project:change')`, { code: "23514" })

      const rollback = new Error("Discard fixture grants")
      await assert.rejects(sql.begin(async tx => {
        const apply = () => tx`insert into rbac.assignments (workspace_id, membership_id, role_id, role_kind, scope_type)
          select workspace_id, membership_id, proposed_role_id, proposed_role_kind, scope_type
          from rbac.legacy_backfill_candidates where workspace_id = ${tenant.id} and proposed_role_id is not null
          on conflict (workspace_id, membership_id, role_id, scope_type) do nothing returning id`
        assert.equal((await apply()).length, 2)
        assert.equal((await apply()).length, 0)
        const [selected] = await tx`insert into rbac.assignments (workspace_id, membership_id, role_id, role_kind, scope_type)
          values (${tenant.id}, ${member}, ${viewer.id}, 'viewer', 'selected') returning id`
        const [all] = await tx`select id from rbac.assignments where membership_id = ${member} and scope_type = 'all'`
        assert.equal((await tx`select 1 from rbac.assignment_projects where assignment_id = ${selected.id}`).length, 0)
        await assert.rejects(tx.savepoint(sp => sp`insert into rbac.assignment_projects (workspace_id, assignment_id, project_id)
          values (${tenant.id}, ${selected.id}, ${project.id})`), { code: "23503" })
        const [sameProject] = await tx`insert into public.projects (workspace_id, name, created_by_clerk_user_id)
          values (${tenant.id}, 'Same workspace', 'user_rbac_member') returning id`
        await assert.rejects(tx.savepoint(sp => sp`insert into rbac.assignment_projects (workspace_id, assignment_id, project_id)
          values (${tenant.id}, ${all.id}, ${sameProject.id})`), { code: "23503" })
        await tx`insert into rbac.assignment_projects (workspace_id, assignment_id, project_id)
          values (${tenant.id}, ${selected.id}, ${sameProject.id})`
        throw rollback
      }), error => error === rollback)
      assert.equal((await sql`select 1 from rbac.assignments`).length, 0)
    })

    await t.test("private RBAC grants expose only the required entry points", async () => {
      for (const role of [...apiRoles, "specai_auth_writer", "specai_core_writer", "specai_ingestion_writer"]) {
        const [grants] = await sql`select has_schema_privilege(${role}, 'rbac', 'USAGE') as schema_usage,
          has_table_privilege(${role}, 'rbac.assignments', 'SELECT, INSERT, UPDATE, DELETE') as assignment_access,
          has_function_privilege(${role}, 'rbac.on_workspace_created()', 'EXECUTE') as seed_execute,
          pg_has_role(${role}, 'specai_rbac_seed', 'MEMBER') as inherits_seed,
          pg_has_role(${role}, 'specai_rbac_executor', 'MEMBER') as inherits_executor,
          has_function_privilege(${role}, 'rbac.evaluate_permission(uuid,uuid,uuid,text)', 'EXECUTE') as evaluate,
          has_function_privilege(${role}, 'rbac.manage(uuid,uuid,text,uuid,uuid,jsonb)', 'EXECUTE') as dispatcher,
          has_function_privilege(${role}, 'rbac.create_role(uuid,uuid,uuid,uuid,jsonb)', 'EXECUTE') as manage`
        const auth = role === "specai_auth_writer"
        const core = role === "specai_core_writer"
        assert.deepEqual(grants, { schema_usage: auth || core, assignment_access: false, seed_execute: false,
          inherits_seed: false, inherits_executor: false, evaluate: core, dispatcher: false, manage: auth }, role)
      }
      const [seed] = await sql`select rolcanlogin, rolbypassrls,
        has_schema_privilege(oid, 'rbac', 'CREATE') as schema_create,
        has_table_privilege(oid, 'rbac.assignments', 'SELECT, INSERT, UPDATE, DELETE') as assignment_access
        from pg_roles where rolname = 'specai_rbac_seed'`
      assert.deepEqual(seed, { rolcanlogin: false, rolbypassrls: false, schema_create: false, assignment_access: false })
    })

    await sql`create table public.unrelated_fixture (id integer primary key)`
    const password = randomBytes(32).toString("hex")
    // CREATE ROLE requires a password literal. Both values here are generated hex.
    await sql.unsafe(`create role ${login} login inherit password '${password}'`)
    loginCreated = true
    await sql`grant specai_core_writer to ${sql(login)}`
    const coreUrl = new URL(url)
    coreUrl.username = login
    coreUrl.password = password
    core = postgres(coreUrl.href, { max: 2, prepare: false })

    const [identity] = await core`select current_user, session_user`
    assert.equal(identity.current_user, login)
    assert.equal(identity.session_user, login)

    await t.test("RBAC revocations and Owner demotions serialize with concurrent writes", async () => {
      const [workspace] = await sql`insert into public.workspaces
        (clerk_org_id, name, clerk_updated_at, clerk_event_at)
        values ('org_rbac_concurrency', 'RBAC concurrency', now(), now()) returning id`
      const [owner, secondOwner, developer] = await sql`insert into public.workspace_memberships
        (workspace_id, clerk_membership_id, clerk_user_id, role, clerk_updated_at, clerk_event_at)
        values (${workspace.id}, 'orgmem_rbac_owner_a', 'user_rbac_owner_a', 'admin', now(), now()),
          (${workspace.id}, 'orgmem_rbac_owner_b', 'user_rbac_owner_b', 'admin', now(), now()),
          (${workspace.id}, 'orgmem_rbac_writer', 'user_rbac_writer', 'member', now(), now()) returning id`
      await sql`insert into rbac.assignments (workspace_id, membership_id, role_id, role_kind, scope_type)
        select r.workspace_id, m.id, r.id, r.kind, 'all' from rbac.roles r
        join public.workspace_memberships m on m.workspace_id = r.workspace_id
        where r.workspace_id = ${workspace.id} and r.kind = 'owner' and m.id in (${owner.id}, ${secondOwner.id})`
      const [project] = await sql`insert into public.projects (workspace_id, name, created_by_clerk_user_id)
        values (${workspace.id}, 'Initial project', 'user_rbac_owner_a') returning id`
      const [role] = await sql`insert into rbac.roles (workspace_id, name) values (${workspace.id}, 'Developer')
        returning id`
      await sql`insert into rbac.role_permissions (workspace_id, role_id, role_kind, permission_key)
        values (${workspace.id}, ${role.id}, 'custom', 'project:read'), (${workspace.id}, ${role.id}, 'custom', 'project:change')`
      const [assignment] = await sql`insert into rbac.assignments (workspace_id, membership_id, role_id, role_kind, scope_type)
        values (${workspace.id}, ${developer.id}, ${role.id}, 'custom', 'all') returning id`

      // Separate client connections are required to contend on the same advisory lock.
      await sql`grant specai_auth_writer to current_user with inherit false, set true`
      const contender = postgres(url.href, { max: 1, prepare: false })
      const asAuth = (client, run) => client.begin(async tx => {
        await tx`set local role specai_auth_writer`
        await tx`select set_config('app.workspace_id', ${workspace.id}, true)`
        return run(tx)
      })
      async function waitForContender(observer, holderPid) {
        for (let attempt = 0; attempt < 100; attempt++) {
          const [lock] = await observer`select exists(select from pg_locks blocked
            join pg_locks held using (locktype, database, classid, objid, objsubid)
            where blocked.locktype = 'advisory' and not blocked.granted and held.granted
              and held.pid = ${holderPid}) as waiting`
          if (lock.waiting) return
          await new Promise(resolve => setTimeout(resolve, 10))
        }
        assert.fail("expected a waiter on the workspace lock")
      }
      try {
        const repo = createProjectsRepository(drizzle(core))
        let write
        await asAuth(sql, async tx => {
          await tx`select rbac.revoke_assignment(${workspace.id}, ${owner.id}, ${developer.id}, ${assignment.id}, '{}')`
          // Hold the revocation transaction open until the project mutation waits on its lock.
          write = repo.rename(workspace.id, project.id, "user_rbac_writer", "Denied edit", undefined, developer.id)
          void write.catch(() => undefined)
          const [holder] = await tx`select pg_backend_pid() as pid`
          await waitForContender(contender, holder.pid)
        })
        assert.equal(await write, undefined)
        const [after] = await sql`select name from public.projects where id = ${project.id}`
        assert.equal(after.name, "Initial project")

        await sql`insert into rbac.assignments (id, workspace_id, membership_id, role_id, role_kind, scope_type)
          values (${assignment.id}, ${workspace.id}, ${developer.id}, ${role.id}, 'custom', 'all')`
        let revoke
        await core.begin(async tx => {
          await tx`select set_config('app.workspace_id', ${workspace.id}, true)`
          const [holder] = await tx`select rbac.lock_workspace(${workspace.id}) as locked, pg_backend_pid() as pid`
          assert.ok(holder.locked)
          revoke = asAuth(contender, auth => auth`select rbac.revoke_assignment(
            ${workspace.id}, ${owner.id}, ${developer.id}, ${assignment.id}, '{}')`)
          void revoke.catch(() => undefined)
          await waitForContender(sql, holder.pid)
          const [decision] = await tx`select * from rbac.evaluate_permission(
            ${workspace.id}, ${developer.id}, ${project.id}, 'project:change')`
          assert.ok(decision.allowed, "revocation must wait for the project write")
          await tx`update public.projects set name = 'Allowed edit' where workspace_id = ${workspace.id} and id = ${project.id}`
        })
        await revoke
        const [final] = await sql`select name from public.projects where id = ${project.id}`
        assert.equal(final.name, "Allowed edit")

        const demote = (client, membershipId) => asAuth(client, tx =>
          tx`select rbac.revoke_owner(${workspace.id}, ${membershipId}, ${membershipId}, NULL, '{}')`)
        const results = await Promise.allSettled([demote(sql, owner.id), demote(contender, secondOwner.id)])
        assert.equal(results.filter(result => result.status === "fulfilled").length, 1)
        assert.equal(results.find(result => result.status === "rejected")?.reason.code, "23514")
        const [remaining] = await sql`select count(*)::int as count from rbac.assignments
          where workspace_id = ${workspace.id} and role_kind = 'owner'`
        assert.equal(remaining.count, 1)
      } finally {
        await contender.end()
      }
    })
    const [workspace] = await sql`insert into public.workspaces
      (clerk_org_id, name, clerk_updated_at, clerk_event_at)
      values ('org_fixture', 'Fixture', now(), now()) returning id`
    await sql`insert into public.workspace_memberships
      (workspace_id, clerk_membership_id, clerk_user_id, role, clerk_updated_at, clerk_event_at)
      values (${workspace.id}, 'orgmem_fixture', 'user_fixture', 'future_role', now(), now())`
    const rejoin = () => sql`insert into public.workspace_memberships
      (workspace_id, clerk_membership_id, clerk_user_id, role, clerk_updated_at, clerk_event_at)
      values (${workspace.id}, 'orgmem_rejoin_fixture', 'user_fixture', 'member', now(), now())`
    await assert.rejects(rejoin(), { code: "23505", constraint_name: "workspace_memberships_active_workspace_user" })
    await sql`update public.workspace_memberships set deleted_at = now() where clerk_membership_id = 'orgmem_fixture'`
    await rejoin()
    await sql`insert into public.workspace_webhook_events
      (svix_id, event_type, clerk_org_id, clerk_subject_id, event_at, status)
      values ('msg_fixture', 'organization.created', 'org_fixture', 'org_fixture', now(), 'processed')`
    const [other] = await sql`insert into public.workspaces
      (clerk_org_id, name, clerk_updated_at, clerk_event_at)
      values ('org_fixture_other', 'Other', now(), now()) returning id`
    const project = await checkProjectIsolation(core, workspace.id, other.id, "user_fixture", t)
    await scoped(core, workspace.id, async tx => {
      await tx`update public.projects set description = 'Updated' where id = ${project.id}`
      const [updatedProject] = await tx`select description from public.projects where id = ${project.id}`
      assert.equal(updatedProject.description, "Updated")
    })
    await assert.rejects(sql`insert into public.workspaces (clerk_org_id, name, clerk_updated_at, clerk_event_at)
      values ('orgXinvalid', 'Fixture', now(), now())`,
    { code: "23514", constraint_name: "workspace_clerk_org_id" })
    for (const [name, description, constraint] of [
      ["", null, "project_name_length"],
      ["a".repeat(81), null, "project_name_length"],
      ["Valid", "a".repeat(281), "project_description_length"],
    ]) {
      await assert.rejects(scoped(core, workspace.id, tx => tx`insert into public.projects (workspace_id, name, description, created_by_clerk_user_id)
        values (${workspace.id}, ${name}, ${description}, 'user_fixture')`),
      { code: "23514", constraint_name: constraint })
    }
    for (const [table, grants] of Object.entries(workspaceGrants)) {
      await assert.rejects(core`delete from ${core("public." + table)} where false`, { code: "42501" })
      await assert.rejects(core`truncate table ${core("public." + table)}`, { code: "42501" })
      for (const [service, role] of [["auth", "specai_auth_writer"], ["core", "specai_core_writer"]]) {
        for (const privilege of ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]) {
          const [result] = await sql`select has_table_privilege(${role}, ${"public." + table}, ${privilege}) as allowed`
          assert.equal(result.allowed, grants[service].includes(privilege), `${role}: ${privilege} on ${table}`)
        }
      }
    }
    await core`insert into changelog_entries (namespace, sha, title, type, author_name, committed_at, is_visible)
      values ('dev', repeat('a', 40), 'Fixture', 'other', 'Contributor', now(), true)`
    await core`insert into changelog_sync_state (namespace, source, revision, cache_revision)
      values ('dev', 'fixture', 9007199254740993, 9007199254740992)`
    await core`insert into webhook_deliveries (namespace, delivery_id, event) values ('dev', 'fixture', 'push')`
    for (const [visible, htmlUrl, avatarUrl, constraint] of [
      [false, null, null, "changelog_entry_visibility"],
      [true, "http://example.org/commit", null, "changelog_entry_html_https"],
      [true, null, "http://example.org/avatar", "changelog_entry_avatar_https"],
    ]) {
      await assert.rejects(core`insert into changelog_entries
        (namespace, sha, title, type, author_name, committed_at, is_visible, html_url, author_avatar_url)
        values ('dev', repeat('b', 40), 'Fixture', 'other', 'Contributor', now(),
          ${visible}, ${htmlUrl}, ${avatarUrl})`,
      { code: "23514", constraint_name: constraint })
    }
    for (const table of allowedTables) {
      const expected = table === "projects" ? 0 : table === "workspaces" ? 2 : 1
      assert.equal((await core`select * from ${core("public." + table)}`).length, expected)
    }

    const [raw] = await core`select revision, cache_revision from changelog_sync_state`
    assert.equal(raw.revision, "9007199254740993")
    assert.equal(raw.cache_revision, "9007199254740992")
    const [mapped] = await drizzle(core).select().from(changelogSyncState)
    assert.equal(mapped.revision, 9007199254740993n)
    assert.equal(mapped.cacheRevision, 9007199254740992n)

    const relations = await sql`select schemaname, tablename from pg_tables
      where schemaname !~ '^pg_' and schemaname <> 'information_schema'`
    const forbidden = relations.filter(({ schemaname, tablename }) =>
      schemaname !== "public" || !allowedTables.has(tablename))
    for (const table of ["users", "workspace_memberships", "workspace_webhook_events"]) {
      assert.ok(forbidden.some(({ schemaname, tablename }) =>
        schemaname === "public" && tablename === table))
    }
    for (const { schemaname, tablename } of forbidden) {
      await assert.rejects(
        core`select * from ${core(schemaname + "." + tablename)} limit 1`,
        { code: "42501" },
        `Core login must be denied on ${schemaname}.${tablename}`,
      )
    }
    await t.test("keeps aliases and lifecycle audit attached to their original project", async () => {
      const orgId = "org_email_lifecycle"
      const [tenant] = await sql`insert into public.workspaces (clerk_org_id, name, slug, clerk_updated_at, clerk_event_at)
        values (${orgId}, 'Alpha Team', 'old-clerk-slug', '2025-01-01', '2025-01-01') returning id`
      const repo = createProjectsRepository(drizzle(core))
      const auditId = "fixture-request"
      const initial = await repo.create(tenant.id, "user_admin", { name: "Release Plan", description: null }, auditId)
      assert.match(initial.emailAddress, /^release-plan\.alpha-team\.[0-9a-f]{16}@inbox-specai\.runs-on\.dev$/)
      const renamed = await repo.rename(tenant.id, initial.id, "user_admin", "Roadmap", auditId)
      assert.equal(renamed.emailAddress, initial.emailAddress.replace(/^release-plan\./, "roadmap."))
      const restored = await repo.rename(tenant.id, initial.id, "user_admin", "Release Plan", auditId)
      assert.equal(restored.emailAddress, initial.emailAddress)
      const equivalent = await repo.rename(tenant.id, initial.id, "user_admin", "Roadmap!", auditId)
      assert.equal(equivalent.emailAddress, renamed.emailAddress)
      assert.equal(await repo.rename(other.id, initial.id, "user_admin", "Wrong workspace"), undefined)
      assert.equal(await repo.archive(other.id, initial.id, "user_admin"), false)
      const aliases = await sql`select address, is_primary, disabled_at from public.project_email_aliases
        where project_id = ${initial.id} order by address`
      assert.deepEqual([...aliases], [
        { address: initial.emailAddress, is_primary: false, disabled_at: null },
        { address: renamed.emailAddress, is_primary: true, disabled_at: null },
      ])
      const [creationEvent] = await sql`select source, source_id, actor_id from public.project_email_alias_events
        where project_id = ${initial.id} and action = 'created'`
      assert.deepEqual(creationEvent, { source: "project_api", source_id: auditId, actor_id: "user_admin" })

      const authDb = drizzle(sql)
      function snapshot(name, day) {
        const eventAt = new Date(`2025-01-${day}T00:00:00.000Z`)
        return { clerkOrgId: orgId, name, slug: "old-clerk-slug", clerkUpdatedAt: eventAt, clerkEventAt: eventAt }
      }
      async function checkWorkspaceRename(name, source, sourceId) {
        const current = await repo.get(tenant.id, initial.id)
        assert.ok(current.emailAddress.startsWith("roadmap." + name + "."))
        const [event] = await sql`select ev.source, ev.source_id
          from public.project_email_alias_events ev join public.project_email_aliases a on a.id = ev.next_alias_id
          where ev.action = 'workspace_renamed' and a.address = ${current.emailAddress}`
        assert.deepEqual(event, { source, source_id: sourceId })
      }
      const webhookOrg = snapshot("Beta", "02")
      const change = { eventType: "organization.updated", svixId: "msg_email_org_update", clerkOrgId: orgId,
        clerkSubjectId: orgId, eventAt: webhookOrg.clerkEventAt, org: webhookOrg }
      await processWorkspaceChange(authDb, change)
      await processWorkspaceChange(authDb, change)
      await checkWorkspaceRename("beta", "clerk_webhook", change.svixId)
      const membershipOrg = snapshot("Gamma", "03")
      const membership = { clerkMembershipId: "orgmem_email_lifecycle", clerkUserId: "user_email_webhook",
        role: "member", clerkUpdatedAt: membershipOrg.clerkUpdatedAt, clerkEventAt: membershipOrg.clerkEventAt }
      const membershipEvent = { eventType: "organizationMembership.created", svixId: "msg_email_membership",
        clerkOrgId: orgId, clerkSubjectId: membership.clerkMembershipId,
        eventAt: membershipOrg.clerkEventAt, org: membershipOrg, membership }
      await processWorkspaceChange(authDb, membershipEvent)
      await checkWorkspaceRename("gamma", "clerk_webhook", membershipEvent.svixId)

      const hydrated = snapshot("Delta", "04")
      const member = { ...membership, clerkMembershipId: "orgmem_email_hydration", clerkUserId: "user_email_hydration",
        clerkUpdatedAt: hydrated.clerkUpdatedAt, clerkEventAt: hydrated.clerkEventAt }
      assert.equal(await resolveWorkspace(authDb, orgId, member.clerkUserId,
        async () => ({ org: hydrated, membership: member })), tenant.id)
      await checkWorkspaceRename("delta", "clerk_snapshot", orgId + ":" + hydrated.clerkUpdatedAt.toISOString())

      await sql`update public.workspaces set name = 'Final Team' where id = ${tenant.id}`
      const [operatorEvent] = await sql`select ev.source, ev.source_id, ev.actor_id
        from public.project_email_alias_events ev join public.project_email_aliases a on a.id = ev.next_alias_id
        where ev.action = 'workspace_renamed' and a.address like 'roadmap.final-team.%' and ev.project_id = ${initial.id}`
      assert.equal(operatorEvent.source, "database_write")
      assert.ok(operatorEvent.source_id)
      assert.equal(operatorEvent.actor_id, null)

      assert.equal(await repo.archive(tenant.id, initial.id, "user_admin", auditId), true)
      assert.equal(await repo.archive(tenant.id, initial.id, "user_admin", auditId), true)
      assert.equal(await repo.get(tenant.id, initial.id), undefined)
      const [archival] = await sql`select count(*)::int as total,
        count(*) filter (where a.disabled_at is null)::int as active,
        (select count(*)::int from public.project_email_alias_events
          where project_id = ${initial.id} and action = 'project_archived') as audit_count
        from public.project_email_aliases a where a.project_id = ${initial.id}`
      assert.deepEqual(archival, { total: 6, active: 0, audit_count: 6 })

      const surviving = await repo.create(tenant.id, "user_admin", { name: "Other project", description: null })
      await processWorkspaceChange(authDb, { eventType: "organization.deleted", svixId: "msg_email_workspace_deleted",
        clerkOrgId: orgId, clerkSubjectId: orgId, eventAt: snapshot("Final Team", "05").clerkEventAt })
      const [deletion] = await sql`select a.disabled_at, ev.source_id from public.project_email_aliases a
        join public.project_email_alias_events ev on ev.previous_alias_id = a.id
        where a.project_id = ${surviving.id} and ev.action = 'workspace_deleted'`
      assert.ok(deletion.disabled_at)
      assert.equal(deletion.source_id, "msg_email_workspace_deleted")
      assert.equal(await repo.get(tenant.id, surviving.id), undefined)
    })

    await t.test("serializes project creation with workspace rename and reserves a revoked address", async () => {
      const [tenant] = await sql`insert into public.workspaces (clerk_org_id, name, clerk_updated_at, clerk_event_at)
        values ('org_email_concurrent', 'Alpha', now(), now()) returning id`
      const repo = createProjectsRepository(drizzle(core))
      const [project] = await Promise.all([
        repo.create(tenant.id, "user_admin", { name: "Release", description: null }),
        sql`update public.workspaces set name = 'Beta' where id = ${tenant.id}`,
      ])
      const current = await repo.get(tenant.id, project.id)
      assert.match(current.emailAddress, /^release\.beta\./)
      await repo.rename(tenant.id, project.id, "user_admin", "Notes")
      await sql`update public.project_email_aliases set disabled_at = now()
        where address = ${current.emailAddress} and not is_primary`
      const renamed = await repo.rename(tenant.id, project.id, "user_admin", "Release")
      assert.equal(renamed.emailAddress, current.emailAddress.replace(/^release\./, "release-2."))
      const [revoked] = await sql`select disabled_at, is_primary from public.project_email_aliases
        where address = ${current.emailAddress}`
      assert.ok(revoked.disabled_at)
      assert.equal(revoked.is_primary, false)
    })

    await t.test("moves a legacy primary alias to the verified receiving domain and audits the cutover", async () => {
      const repo = createProjectsRepository(drizzle(core))
      const project = await repo.create(workspace.id, "user_admin", { name: "Domain Cutover", description: null })
      const legacyAddress = project.emailAddress.replace("@inbox-specai.runs-on.dev", "@ingest.spec-ai.runs-on.dev")
      const [current] = await sql`update public.project_email_aliases set is_primary = false
        where project_id = ${project.id} and is_primary returning id`
      const [legacy] = await sql`insert into public.project_email_aliases (workspace_id, project_id, address, is_primary)
        values (${workspace.id}, ${project.id}, ${legacyAddress}, true) returning id`
      const cutover = await readFile(new URL("../drizzle/0007_inbox_email_domain.sql", import.meta.url), "utf8")
      await sql.begin(async tx => {
        for (const statement of cutover.split("--> statement-breakpoint")) await tx.unsafe(statement)
      })
      assert.equal((await repo.get(workspace.id, project.id)).emailAddress, project.emailAddress)
      const [oldAlias] = await sql`select is_primary, disabled_at from public.project_email_aliases where id = ${legacy.id}`
      assert.deepEqual(oldAlias, { is_primary: false, disabled_at: null })
      const [event] = await sql`select previous_alias_id, next_alias_id, source, source_id
        from public.project_email_alias_events where project_id = ${project.id} and action = 'domain_changed'`
      assert.deepEqual(event, { previous_alias_id: legacy.id, next_alias_id: current.id,
        source: "migration", source_id: "0007_inbox_email_domain" })
    })

    await t.test("restricts email capture to the resolved destination", async () => {
      const ingestionLogin = `specai_ingestion_test_${randomBytes(8).toString("hex")}`
      const ingestionPassword = randomBytes(32).toString("hex")
      await sql.unsafe(`create role ${ingestionLogin} login inherit password '${ingestionPassword}'`)
      const ingestionUrl = new URL(url)
      ingestionUrl.username = ingestionLogin
      ingestionUrl.password = ingestionPassword
      const ingestion = postgres(ingestionUrl.href, { max: 1, prepare: false })
      try {
        await sql`grant specai_ingestion_writer to ${sql(ingestionLogin)}`
        const repo = createEmailIngestionRepository(drizzle(ingestion))
        const [otherProject] = await sql`insert into public.projects (workspace_id, name, created_by_clerk_user_id)
          values (${other.id}, 'Other project', 'user_fixture') returning id`
        const address = "example.workspace.code@ingest.example.test"
        const otherAddress = "other.workspace.code@ingest.example.test"
        const [alias] = await sql`insert into public.project_email_aliases (workspace_id, project_id, address)
          values (${workspace.id}, ${project.id}, ${address}) returning id`
        await sql`insert into public.project_email_aliases (workspace_id, project_id, address)
          values (${other.id}, ${otherProject.id}, ${otherAddress})`
        const [sender] = await sql`insert into public.workspace_memberships
          (workspace_id, clerk_membership_id, clerk_user_id, role, clerk_updated_at, clerk_event_at)
          values (${workspace.id}, 'orgmem_email_sender', 'user_email_sender', 'member', now(), now()) returning id`
        const [senderRole] = await sql`insert into rbac.roles (workspace_id, name, kind)
          values (${workspace.id}, 'Intake sender', 'custom') returning id`
        await sql`insert into rbac.role_permissions (workspace_id, role_id, role_kind, permission_key)
          values (${workspace.id}, ${senderRole.id}, 'custom', 'project:read'),
            (${workspace.id}, ${senderRole.id}, 'custom', 'project:email_intake')`
        const [senderGrant] = await sql`insert into rbac.assignments (workspace_id, membership_id, role_id, role_kind, scope_type)
          values (${workspace.id}, ${sender.id}, ${senderRole.id}, 'custom', 'selected') returning id`
        await sql`insert into rbac.assignment_projects (workspace_id, assignment_id, project_id)
          values (${workspace.id}, ${senderGrant.id}, ${project.id})`
        const claim = (recipient, delivery) => repo.claim(recipient, "fixture", delivery, sender.id)
        const complete = (recipient, emailId, metadata, parts) => repo.complete(recipient, emailId, sender.id, metadata, parts)
        await assert.rejects(sql`insert into public.project_email_aliases (workspace_id, project_id, address)
          values (${other.id}, ${project.id}, 'mislinked@example.test')`, { code: "23503" })
        await assert.rejects(sql`insert into public.inbound_emails (workspace_id, project_id, alias_id, provider, delivery_id)
          values (${other.id}, ${otherProject.id}, ${alias.id}, 'fixture', 'mislinked')`, { code: "23503" })

        for (const table of emailTables) {
          await assert.rejects(ingestion`select * from ${ingestion("public." + table)}`, { code: "42501" })
          const [grants] = await sql`select
            has_table_privilege('specai_auth_writer', ${"public." + table}, 'SELECT,INSERT,UPDATE,DELETE') as auth,
            has_table_privilege(${ingestionLogin}, ${"public." + table}, 'SELECT,INSERT,UPDATE,DELETE') as ingestion`
          assert.deepEqual(grants, { auth: false, ingestion: false })
        }
        for (const role of [...apiRoles, "specai_auth_writer", "specai_core_writer"]) {
          for (const routine of ["resolve_intake_alias(text)", "claim_intake_email(text,text,text)",
            "complete_intake_email(text,uuid,jsonb,jsonb)"]) {
            const [result] = await sql`select has_function_privilege(${role}, ${"public." + routine}, 'EXECUTE') as allowed`
            assert.equal(result.allowed, false, `${role} has access to ${routine}`)
          }
          for (const routine of ["claim_intake_email(text,text,text,uuid)", "complete_intake_email(text,uuid,uuid,jsonb,jsonb)"]) {
            const [result] = await sql`select has_function_privilege(${role}, ${"rbac." + routine}, 'EXECUTE') as allowed`
            assert.equal(result.allowed, false, `${role} has access to ${routine}`)
          }
        }
        await assert.rejects(ingestion`select * from public.claim_intake_email(${address}, 'fixture', 'bypass')`, { code: "42501" })
        const [grant] = await sql`select
          has_column_privilege('specai_ingestion_db', 'public.projects', 'id', 'UPDATE') as lock_column,
          has_column_privilege('specai_ingestion_db', 'public.projects', 'name', 'UPDATE') as name_column,
          pg_has_role(${ingestionLogin}, 'specai_ingestion_db', 'MEMBER') as owner_member`
        assert.deepEqual(grant, { lock_column: true, name_column: false, owner_member: false })

        assert.equal(await repo.resolveAlias("missing@example.test"), undefined)
        assert.equal(await claim("missing@example.test", "unknown"), undefined)
        assert.equal(await claim(otherAddress, "wrong-project"), undefined)
        assert.deepEqual(await repo.resolveAlias(address.toUpperCase()), {
          aliasId: alias.id, projectId: project.id, workspaceId: workspace.id,
        })
        const [scope] = await ingestion`select nullif(current_setting('app.workspace_id', true), '') as workspace,
          nullif(current_setting('app.ingest_recipient', true), '') as recipient`
        assert.deepEqual(scope, { workspace: null, recipient: null })
        const capture = await claim(address, "delivery-1")
        assert.equal(capture.workspaceId, workspace.id)
        assert.equal(capture.projectId, project.id)
        assert.deepEqual(await claim(address, "delivery-1"), capture)
        assert.equal(await complete(otherAddress, capture.emailId, {}, []), false)
        await ingestion.begin(async tx => {
          await tx`select set_config('app.ingest_recipient', ${otherAddress}, true),
            set_config('app.workspace_id', ${other.id}, true)`
          const [scopedClaim] = await tx`select email_id from rbac.claim_intake_email(${address}, 'fixture', 'delivery-1', ${sender.id})`
          assert.equal(scopedClaim.email_id, capture.emailId)
          const [restored] = await tx`select current_setting('app.workspace_id', true) as workspace,
            current_setting('app.ingest_recipient', true) as recipient`
          assert.deepEqual(restored, { workspace: other.id, recipient: otherAddress })

          await tx`select set_config('app.workspace_id', ${workspace.id}, true)`
          const [result] = await tx`select rbac.complete_intake_email(${otherAddress}, ${capture.emailId}, ${sender.id},
            '{}'::jsonb, '[]'::jsonb) as completed`
          assert.equal(result.completed, false)
        })

        const attachment = { partIndex: 1, fileName: "fixture.txt", contentType: "text/plain", byteSize: 5 }
        await assert.rejects(complete(address, capture.emailId, {}, [attachment, attachment]), { code: "23505" })
        assert.equal((await claim(address, "delivery-1")).status, "processing")
        assert.equal(await complete(address, capture.emailId, { messageId: "<fixture@example.test>", text: "Fixture" }, [attachment]), true)
        assert.equal(await complete(address, capture.emailId, { text: "Replay" }, []), true)
        const [saved] = await sql`select status, metadata, raw_object_path from public.inbound_emails where id = ${capture.emailId}`
        assert.deepEqual(saved, {
          status: "complete",
          metadata: { messageId: "<fixture@example.test>", text: "Fixture", senderMembershipId: sender.id },
          raw_object_path: capture.objectPrefix + "/original.eml",
        })
        const attachmentRows = await sql`select object_path, file_name, byte_size::int as byte_size
          from public.inbound_email_attachments where email_id = ${capture.emailId}`
        assert.deepEqual([...attachmentRows], [
          { object_path: capture.objectPrefix + "/attachments/1", file_name: "fixture.txt", byte_size: 5 },
        ])

        const pending = await claim(address, "pending")
        await sql`update public.workspace_memberships set deleted_at = now() where id = ${sender.id}`
        assert.equal(await complete(address, pending.emailId, {}, []), false)
        assert.equal(await claim(address, "revoked"), undefined)
        await sql`update public.project_email_aliases set disabled_at = now(), is_primary = false where id = ${alias.id}`
        assert.equal(await repo.resolveAlias(address), undefined)
        assert.equal(await complete(address, pending.emailId, {}, []), false)
        await sql`update public.projects set archived_at = now() where id = ${otherProject.id}`
        assert.equal(await repo.resolveAlias(otherAddress), undefined)
        await sql`update public.projects set archived_at = null where id = ${otherProject.id}`
        await sql`update public.workspaces set deleted_at = now() where id = ${other.id}`
        assert.equal(await repo.resolveAlias(otherAddress), undefined)
      } finally {
        await ingestion.end({ timeout: 5 })
        await sql`drop role ${sql(ingestionLogin)}`
      }
    })

    await t.test("restricts project inbox reads to members with Email Read", async () => {
      await checkProjectInbox(sql, core, createProjectInboxRepository(drizzle(core)))
    })

    const nextHead = "b".repeat(40)
    const db = drizzle(core)
    let signalEntered
    let release
    const entered = new Promise((resolve) => { signalEntered = resolve })
    const hold = new Promise((resolve) => { release = resolve })
    const first = syncChangelog(db, "dev", "fixture", async () => {
      signalEntered()
      await hold
      return { head: nextHead, entries: [{
        sha: nextHead, title: "Replacement", type: "other", authorName: "Contributor",
        committedAt: "2026-12-08T08:00:00Z", isVisible: true,
      }], reachable: new Set([nextHead]) }
    })
    try {
      await Promise.race([entered, first])
      const second = await syncChangelog(db, "dev", "fixture",
        async () => assert.fail("A second transaction entered the sync"))
      assert.deepEqual(second, { status: "busy" })
    } finally {
      release()
      await first
    }
    const [orphan] = await core`select is_visible, hidden_reason from changelog_entries
      where sha = repeat('a', 40)`
    assert.deepEqual({ ...orphan }, { is_visible: false, hidden_reason: "unreachable" })
    const replay = await syncChangelog(db, "dev", "fixture", async (head) => {
      assert.equal(head, nextHead)
      return { head, entries: [] }
    })
    assert.equal(replay.status, "unchanged")
    assert.equal(replay.revision, "9007199254740994")

    const deliveries = createChangelogDeliveries(db, "dev", "fixture")
    assert.equal(await deliveries.record("delivery-1", "push"), "pending")
    await deliveries.fail("delivery-1", "QUEUE_UNAVAILABLE")
    assert.equal(await deliveries.record("delivery-1", "push"), "failed")
    await deliveries.complete("delivery-1", replay.revision)
    await deliveries.fail("delivery-1", "WORKER_FAILED")
    assert.equal(await deliveries.record("delivery-1", "push"), "processed")
    await deliveries.record("older-delivery", "push")
    await deliveries.complete("older-delivery", "9007199254740993")
    const [published] = await core`select cache_revision from changelog_sync_state`
    assert.equal(published.cache_revision, replay.revision)

    for (const role of apiRoles) {
      for (const table of protectedTables) {
        const [privilege] = await sql`select has_table_privilege(
          ${role}, ${"public." + table}, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'
        ) as allowed`
        assert.equal(privilege.allowed, false)
      }
    }
    // Temporarily grant SELECT inside a rollback-only transaction to check RLS independently.
    const rollback = new Error("Roll back temporary SELECT grants")
    await assert.rejects(sql.begin(async (tx) => {
      for (const table of protectedTables) {
        await tx`grant select on ${tx("public." + table)} to anon, authenticated`
      }
      for (const role of ["anon", "authenticated"]) {
        await tx`set local role ${tx(role)}`
        for (const table of protectedTables) {
          assert.equal((await tx`select * from ${tx("public." + table)}`).length, 0)
        }
        await tx`reset role`
      }
      throw rollback
    }), (error) => error === rollback)
  } finally {
    try {
      if (core) await core.end({ timeout: 5 })
      if (loginCreated) await sql`drop role ${sql(login)}`
    } finally {
      await sql.end({ timeout: 5 })
    }
  }
})
