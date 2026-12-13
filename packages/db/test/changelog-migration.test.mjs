import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { test } from "node:test"
import { drizzle } from "drizzle-orm/postgres-js"
import { migrate } from "drizzle-orm/postgres-js/migrator"
import postgres from "postgres"
import { checkProjectIsolation, scoped } from "./project-isolation.mjs"
import { changelogSyncState } from "../dist/changelog.schema.js"
import { syncChangelog } from "../dist/changelog.repo.js"
import { createChangelogDeliveries } from "../dist/changelog-delivery.repo.js"

const allowedTables = new Set(["changelog_entries", "changelog_sync_state", "webhook_deliveries", "workspaces", "projects"])
const workspaceGrants = {
  workspaces: { auth: ["SELECT", "INSERT", "UPDATE"], core: ["SELECT"] },
  workspace_memberships: { auth: ["SELECT", "INSERT", "UPDATE"], core: [] },
  workspace_webhook_events: { auth: ["SELECT", "INSERT", "UPDATE"], core: [] },
  projects: { auth: [], core: ["SELECT", "INSERT", "UPDATE"] },
}
const protectedTables = new Set([...allowedTables, ...Object.keys(workspaceGrants)])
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

    const migration = await readFile(new URL("../drizzle/0001_changelog.sql", import.meta.url), "utf8")
    const [roleStatement] = migration.split("--> statement-breakpoint")
    await sql.unsafe(roleStatement)
    const migrationsFolder = fileURLToPath(new URL("../drizzle/", import.meta.url))
    await migrate(drizzle(sql), { migrationsFolder })
    await migrate(drizzle(sql), { migrationsFolder })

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
