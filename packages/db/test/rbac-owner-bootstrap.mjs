import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"

export async function checkOwnerBootstrap(tx) {
  const suffix = randomBytes(8).toString("hex")
  const creator = "user_creator_" + suffix
  const [workspace] = await tx`insert into public.workspaces
    (clerk_org_id, name, clerk_updated_at, clerk_event_at)
    values (${"org_bootstrap_" + suffix}, 'Owner bootstrap fixture', now(), now()) returning id`
  const addMember = async (workspaceId, name, userId) => {
    const [row] = await tx`insert into public.workspace_memberships
      (workspace_id, clerk_membership_id, clerk_user_id, role, clerk_updated_at, clerk_event_at)
      values (${workspaceId}, ${"orgmem_" + name + "_" + suffix}, ${userId}, 'admin', now(), now())
      returning id`
    return row.id
  }
  const assignments = () => tx`select membership_id, role_kind, scope_type
    from rbac.assignments where workspace_id = ${workspace.id}`

  await addMember(workspace.id, "other_admin", "user_other_" + suffix)
  const firstMembership = await addMember(workspace.id, "first_creator", creator)
  assert.deepEqual([...(await assignments())], [])
  await tx`update public.workspaces set created_by_clerk_user_id = ${creator} where id = ${workspace.id}`
  assert.deepEqual([...(await assignments())], [
    { membership_id: firstMembership, role_kind: "owner", scope_type: "all" },
  ])

  await tx`update public.workspace_memberships set deleted_at = now() where id = ${firstMembership}`
  await addMember(workspace.id, "rejoined_creator", creator)
  assert.deepEqual([...(await assignments())], [
    { membership_id: firstMembership, role_kind: "owner", scope_type: "all" },
  ])
  const events = await tx`select action, target_id, source from rbac.audit_events where workspace_id = ${workspace.id}`
  assert.deepEqual([...events], [{ action: "grant_owner", target_id: firstMembership, source: "workspace_creator" }])

  const [newWorkspace] = await tx`insert into public.workspaces
    (clerk_org_id, name, created_by_clerk_user_id, clerk_updated_at, clerk_event_at)
    values (${"org_normal_" + suffix}, 'Creator present on insert', ${creator}, now(), now()) returning id`
  const newMembership = await addMember(newWorkspace.id, "normal_creator", creator)
  const [grant] = await tx`select membership_id, role_kind from rbac.assignments where workspace_id = ${newWorkspace.id}`
  assert.deepEqual(grant, { membership_id: newMembership, role_kind: "owner" })

  const [access] = await tx`select has_table_privilege('specai_auth_writer', 'rbac.owner_bootstraps', 'INSERT')
    or has_table_privilege('specai_core_writer', 'rbac.owner_bootstraps', 'INSERT')
    or has_function_privilege('specai_auth_writer', 'rbac.bootstrap_workspace_owner()', 'EXECUTE')
    or has_function_privilege('specai_core_writer', 'rbac.bootstrap_workspace_owner()', 'EXECUTE') as exposed`
  assert.equal(access.exposed, false)
}
