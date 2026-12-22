import { createHash } from "node:crypto"
import { readFile, writeFile } from "node:fs/promises"
import postgres from "postgres"

const [mode, orgId, path, option, compared] = process.argv.slice(2)
if (!["preview", "apply"].includes(mode) || !/^org_[a-zA-Z0-9]+$/.test(orgId ?? "") || !path ||
  (option && (mode === "preview" ? option !== "--compare" : option !== "--approve")) ||
  (option && !compared) || (mode === "apply" && option !== "--approve")) {
  throw new Error("Use preview <Clerk org ID> <output.json> [--compare <reviewed.json>] or apply <Clerk org ID> <reviewed.json> --approve <SHA-256>.")
}
const { DIRECT_DATABASE_URL, CLERK_SECRET_KEY } = process.env
if (!DIRECT_DATABASE_URL || !CLERK_SECRET_KEY) throw new Error("Set DIRECT_DATABASE_URL and the matching CLERK_SECRET_KEY.")
const db = postgres(DIRECT_DATABASE_URL, { prepare: false, max: 1, connect_timeout: 5 })
const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex")
const compareById = (a, b) => a.id.localeCompare(b.id)
const normalizedRole = role => role.replace(/^org:/, "")

async function readMirror(sql) {
  return sql`select w.id, w.clerk_org_id as "orgId", w.name,
    coalesce((select jsonb_agg(jsonb_build_object('id', m.clerk_membership_id, 'membershipId', m.id,
      'userId', m.clerk_user_id, 'role', m.role, 'version', m.clerk_updated_at) order by m.clerk_membership_id)
      from public.workspace_memberships m where m.workspace_id = w.id and m.deleted_at is null), '[]') as members,
    (select id from rbac.roles where workspace_id = w.id and kind = 'owner') as "ownerRoleId",
    (select id from rbac.roles where workspace_id = w.id and kind = 'viewer') as "viewerRoleId"
    from public.workspaces w where w.deleted_at is null and w.clerk_org_id = ${orgId}`
}

async function clerkMemberships(orgId) {
  const members = []
  const seen = new Set()
  for (let offset = 0;;) {
    const url = new URL("/v1/organizations/" + encodeURIComponent(orgId) + "/memberships", "https://api.clerk.com")
    url.search = new URLSearchParams({ limit: "100", offset: String(offset) }).toString()
    const response = await fetch(url, { headers: { Authorization: "Bearer " + CLERK_SECRET_KEY },
      redirect: "error", signal: AbortSignal.timeout(8000) })
    if (!response.ok) throw new Error("Clerk membership lookup failed for " + orgId + " (" + response.status + ").")
    const page = await response.json()
    if (!Array.isArray(page.data) || !Number.isSafeInteger(page.total_count)) throw new Error("Invalid Clerk membership listing.")
    for (const item of page.data) {
      if (typeof item.id !== "string" || typeof item.role !== "string" ||
        typeof item.public_user_data?.user_id !== "string" || seen.has(item.id)) {
        throw new Error("Clerk membership listing is inconsistent. Recompute the snapshot.")
      }
      seen.add(item.id)
      members.push({ id: item.id, userId: item.public_user_data.user_id, role: normalizedRole(item.role) })
    }
    offset += page.data.length
    if (offset === page.total_count) return members.sort(compareById)
    if (offset > page.total_count || !page.data.length) throw new Error("Clerk membership count changed. Recompute the snapshot.")
  }
}

function planWorkspace(workspace, live) {
  const issues = []
  const mirror = new Map(workspace.members.map(member => [member.id, member]))
  const active = new Set(live.map(member => member.id))
  const grants = []
  if (!workspace.ownerRoleId || !workspace.viewerRoleId) issues.push("Missing built-in role definitions")
  for (const member of live) {
    const row = mirror.get(member.id)
    if (!row || row.userId !== member.userId || normalizedRole(row.role) !== member.role) {
      issues.push("Clerk membership differs from the mirror: " + member.id)
      continue
    }
    if (member.role !== "admin" && member.role !== "member") {
      issues.push("Unreviewed Clerk role: " + member.id)
      continue
    }
    const kind = member.role === "admin" ? "owner" : "viewer"
    grants.push({ membershipId: row.membershipId, roleId: kind === "owner" ? workspace.ownerRoleId : workspace.viewerRoleId, kind })
  }
  for (const member of workspace.members) {
    if (!active.has(member.id)) issues.push("Mirror still lists a removed member: " + member.id)
  }
  if (!grants.some(grant => grant.kind === "owner")) issues.push("No active Clerk admin to backfill as Owner")
  return { ...workspace, live, grants, issues }
}

function diff(oldSnapshot, newSnapshot) {
  const key = (orgId, memberId) => orgId + "/" + memberId
  const flatten = snapshot => new Map(snapshot.workspaces.flatMap(w =>
    w.live.map(member => [key(w.orgId, member.id), member.role])))
  const oldMembers = flatten(oldSnapshot)
  const newMembers = flatten(newSnapshot)
  return {
    joins: [...newMembers.keys()].filter(id => !oldMembers.has(id)),
    removals: [...oldMembers.keys()].filter(id => !newMembers.has(id)),
    roleChanges: [...newMembers.entries()].flatMap(([id, role]) => {
      const prior = oldMembers.get(id)
      return prior && prior !== role ? [{ id, from: prior, to: role }] : []
    }),
    workspaceChanges: [...new Set([...oldSnapshot.workspaces, ...newSnapshot.workspaces].map(w => w.orgId))]
      .filter(id => digest(oldSnapshot.workspaces.find(w => w.orgId === id) ?? null) !==
        digest(newSnapshot.workspaces.find(w => w.orgId === id) ?? null)),
  }
}

async function main() {
  const mirror = await readMirror(db)
  if (!mirror.length) throw new Error("No active mirrored workspace for this Clerk organization ID.")
  const workspaces = []
  for (const workspace of mirror) workspaces.push(planWorkspace(workspace, await clerkMemberships(workspace.orgId)))
  const snapshot = { version: 1, workspaces }
  const hash = digest(snapshot)
  if (mode === "preview") {
    const comparison = compared ? diff(JSON.parse(await readFile(compared, "utf8")).snapshot, snapshot) : undefined
    await writeFile(path, JSON.stringify({ hash, snapshot, ...(comparison ? { comparison } : {}) }, null, 2) + "\n", { flag: "wx" })
    console.log(JSON.stringify({ path, hash, workspaces: workspaces.length,
      grants: workspaces.reduce((count, w) => count + w.grants.length, 0),
      blockedWorkspaces: workspaces.filter(w => w.issues.length).map(w => w.orgId), comparison }, null, 2))
    return
  }

  const reviewed = JSON.parse(await readFile(path, "utf8"))
  if (reviewed.hash !== compared || digest(reviewed.snapshot) !== compared || hash !== compared) {
    throw new Error("The current snapshot differs from the exact approved file. Generate a new preview with --compare and obtain approval again.")
  }
  if (workspaces.some(w => w.issues.length)) throw new Error("Resolve the issues recorded in the snapshot before applying.")
  await db.begin(async tx => {
    await tx`set local lock_timeout = '3s'`
    for (const w of workspaces) await tx`select pg_advisory_xact_lock(hashtextextended(${w.orgId}, 0))`
    if (digest(await readMirror(tx)) !== digest(mirror)) throw new Error("The membership mirror changed. Recompute and obtain approval again.")
    const [state] = await tx`select
      exists(select from rbac.assignments where workspace_id = ${mirror[0].id}) or
      exists(select from rbac.audit_events where workspace_id = ${mirror[0].id}) as assigned`
    if (state.assigned) throw new Error("This workspace has assignment history. Use role management or the Owner recovery procedure.")
    const grants = workspaces.flatMap(w => w.grants.map(g => ({
      workspace_id: w.id, membership_id: g.membershipId, role_id: g.roleId, kind: g.kind,
    })))
    await tx`with inserted as (
      insert into rbac.assignments(workspace_id, membership_id, role_id, role_kind, scope_type)
      select workspace_id, membership_id, role_id, kind, 'all' from jsonb_to_recordset(${JSON.stringify(grants)}::text::jsonb)
        as grant_row(workspace_id uuid, membership_id uuid, role_id uuid, kind text)
      returning *
    ) insert into rbac.audit_events(workspace_id, action, target_id, next_state, source, source_id)
      select workspace_id, 'assignment.backfilled', id, to_jsonb(inserted), 'rbac_backfill', ${hash} from inserted`
  })
  console.log("Applied the approved grants for " + orgId + ".")
}

try { await main() }
catch (error) {
  console.error(error.name === "PostgresError" ? "Database operation failed (" + error.code + ")." : error.message)
  process.exitCode = 1
} finally { await db.end() }
