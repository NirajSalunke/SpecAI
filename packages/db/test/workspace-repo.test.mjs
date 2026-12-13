import assert from "node:assert/strict"
import { test } from "node:test"
import { PgDialect } from "drizzle-orm/pg-core"
import { processWorkspaceChange, resolveWorkspace } from "../dist/workspace.repo.js"
import { workspaceMemberships, workspaces, workspaceWebhookEvents } from "../dist/workspace.schema.js"

const orgId = "org_test_workflow"
const userId = "user_test_workflow"
const workspaceId = "workspace-test"
const dialect = new PgDialect()
const params = predicate => dialect.sqlToQuery(predicate).params

// An in-memory adapter for the repository's Drizzle calls. The separate migration
// and webhook integration tests exercise the generated SQL on Postgres.
function fixture() {
  const orgs = new Map()
  const members = new Map()
  const receipts = new Map()
  let tail = Promise.resolve()
  let transactions = 0
  const db = {
    transaction(run) {
      transactions++
      const result = tail.then(() => run(db))
      tail = result.catch(() => {})
      return result
    },
    async execute() {},
    select() {
      return { from(table) {
        let joined = false
        let result
        const query = {
          innerJoin() {
            joined = true
            return query
          },
          where(predicate) {
            const [a, b, c, d] = params(predicate)
            if (joined) {
              const org = orgs.get(a)
              result = org && !org.deletedAt && [...members.values()].some(
                member => member.workspaceId === org.id && member.clerkUserId === b && !member.deletedAt,
              ) ? [org] : []
            } else if (table === workspaces) {
              const org = orgs.get(a)
              result = org && !org.deletedAt ? [org] : []
            } else if (table === workspaceMemberships) {
              result = [...members.values()].filter(member => member.clerkMembershipId === a ||
                (member.workspaceId === b && member.clerkUserId === c && !member.deletedAt))
            } else {
              assert.equal(table, workspaceWebhookEvents)
              result = [...receipts.values()].filter(row =>
                row.clerkOrgId === a && row.clerkSubjectId === b && row.eventType === c && row.status === d)
            }
            return query
          },
          async limit(count) { return result.slice(0, count) },
          then(resolve, reject) { return Promise.resolve(result).then(resolve, reject) },
        }
        return query
      } }
    },
    insert(table) {
      return { values(row) {
        return {
          onConflictDoUpdate() {
            if (table === workspaceWebhookEvents) {
              return { async returning() {
                if (receipts.has(row.svixId)) return []
                receipts.set(row.svixId, row)
                return [{ id: row.svixId }]
              } }
            }
            if (table === workspaces) {
              if (!orgs.has(row.clerkOrgId)) orgs.set(row.clerkOrgId, { ...row, id: workspaceId })
            } else {
              assert.equal(table, workspaceMemberships)
              assert.ok(![...members.values()].some(member => !member.deletedAt &&
                member.workspaceId === row.workspaceId && member.clerkUserId === row.clerkUserId &&
                member.clerkMembershipId !== row.clerkMembershipId), "partial unique index violated")
              if (!members.has(row.clerkMembershipId)) members.set(row.clerkMembershipId, row)
            }
            return Promise.resolve()
          },
          async onConflictDoNothing() { receipts.set(row.svixId, row) },
        }
      } }
    },
    update(table) {
      return { set(changes) { return { async where(predicate) {
        const [a, b, c] = params(predicate)
        if (table === workspaceWebhookEvents) {
          Object.assign(receipts.get(a), changes)
        } else {
          assert.equal(table, workspaceMemberships)
          // Retirement is scoped by workspace, user and old ID. Deletes are scoped by old ID and org.
          const member = c ? members.get(c) : members.get(a)
          if (member && !member.deletedAt && (c
            ? member.workspaceId === a && member.clerkUserId === b
            : orgs.get(b)?.id === member.workspaceId)) Object.assign(member, changes)
        }
      } } } }
    },
  }
  return { db, orgs, members, receipts, transactionCount: () => transactions }
}

function snapshot(id, ms) {
  const eventAt = new Date(ms)
  return {
    org: { clerkOrgId: orgId, name: "Fixture", clerkUpdatedAt: eventAt, clerkEventAt: eventAt },
    membership: { clerkMembershipId: id, clerkUserId: userId, role: "member", clerkUpdatedAt: eventAt, clerkEventAt: eventAt },
  }
}

function delivery(id, ms, event = "created") {
  return {
    ...snapshot(id, ms), clerkOrgId: orgId, clerkSubjectId: id, eventAt: new Date(ms),
    svixId: `test_${id}_${ms}_${event}`, eventType: `organizationMembership.${event}`,
  }
}

test("a same-org webhook can write while a cold Clerk lookup waits", { timeout: 2000 }, async () => {
  const { db, members, transactionCount } = fixture()
  const started = Promise.withResolvers()
  const upstream = Promise.withResolvers()
  const hydration = resolveWorkspace(db, orgId, userId, () => {
    started.resolve()
    return upstream.promise
  })
  try {
    await started.promise
    assert.equal(transactionCount(), 0)
    await processWorkspaceChange(db, delivery("test_webhook", 20))
    assert.equal(members.size, 1)
  } finally {
    upstream.resolve(snapshot("test_lookup", 10))
    await hydration
  }
  assert.equal(await hydration, workspaceId)
  assert.deepEqual([...members.keys()], ["test_webhook"])
})

test("a failed Clerk lookup opens no transaction, writes nothing and can be retried", async () => {
  const { db, orgs, members, transactionCount } = fixture()
  await assert.rejects(resolveWorkspace(db, orgId, userId, async () => { throw new Error("Clerk down") }), /Clerk down/)
  assert.equal(transactionCount(), 0)
  assert.equal(orgs.size + members.size, 0)
  assert.equal(await resolveWorkspace(db, orgId, userId, async () => snapshot("test_retry", 20)), workspaceId)
})

test("concurrent cold requests for the same org and user share the lookup and commit", async () => {
  const { db, orgs, members, transactionCount } = fixture()
  let lookups = 0
  const lookup = async () => {
    lookups++
    return snapshot("test_shared", 10)
  }
  assert.deepEqual(await Promise.all([
    resolveWorkspace(db, orgId, userId, lookup),
    resolveWorkspace(db, orgId, userId, lookup),
  ]), [workspaceId, workspaceId])
  assert.equal(lookups, 1)
  assert.equal(transactionCount(), 1)
  assert.equal(orgs.size, 1)
  assert.equal(members.size, 1)
})

test("rejoins preserve the current active membership across late deletes, stale events and replay", async () => {
  const { db, members, receipts } = fixture()
  const first = "test_first"
  const second = "test_second"
  const third = "test_third"
  const archived = "test_archived"
  const newest = delivery(third, 40)
  for (const event of [
    delivery(first, 10), delivery(first, 20, "deleted"), delivery(second, 30),
    delivery(archived, 25), newest, newest, delivery(second, 50, "deleted"),
    delivery(first, 60, "updated"), delivery(second, 70, "updated"),
  ]) await processWorkspaceChange(db, event)

  assert.deepEqual([...members.values()].filter(row => !row.deletedAt).map(row => row.clerkMembershipId), [third])
  assert.equal(+members.get(first).deletedAt, 20)
  assert.equal(+members.get(second).deletedAt, 40)
  assert.equal(receipts.size, 8)
  assert.ok([...receipts.values()].every(row => row.status === "processed"))
})
