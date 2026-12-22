"use server"

import { revalidatePath } from "next/cache"
import { getWorkspaceAccess, isUuid, requestRbac } from "../rbac-check"

export type AccessFormState = { message?: string; error?: string }

export async function saveAccess(workspaceId: string, _state: AccessFormState, data: FormData): Promise<AccessFormState> {
  const access = await getWorkspaceAccess()
  if (!access?.permissions.owner || access.workspaceId !== workspaceId) return { error: "Workspace Owner access is required." }
  const command = data.get("command")
  const role = data.get("roleId")
  const member = data.get("memberId")
  const assignment = data.get("assignmentId")
  const name = data.get("name")
  const scope = data.get("scopeType")
  const projectIds = data.getAll("projectIds")
  const base = "/workspaces/" + workspaceId
  let response
  switch (command) {
    case "save-role": {
      if (typeof name !== "string" || !name.trim() || (role && !isUuid(role))) return { error: "Enter a valid role name." }
      response = await requestRbac(base + "/roles" + (role ? "/" + role : ""), role ? "PATCH" : "POST",
        { name: name.trim(), permissions: data.getAll("permissions") })
      break
    }
    case "archive-role":
      if (!isUuid(role)) return { error: "Select a role." }
      response = await requestRbac(base + "/roles/" + role, "DELETE")
      break
    case "save-assignment":
      if (!isUuid(member) || !isUuid(role) || (assignment && !isUuid(assignment)) ||
        (scope !== "all" && scope !== "selected") || !projectIds.every(isUuid)) return { error: "Check the member, role, and project scope." }
      response = await requestRbac(base + "/members/" + member + "/assignments" + (assignment ? "/" + assignment : ""),
        assignment ? "PATCH" : "POST", { roleId: role, scopeType: scope, projectIds: scope === "all" ? [] : projectIds })
      break
    case "revoke-assignment":
      if (!isUuid(member) || !isUuid(assignment)) return { error: "Select an assignment." }
      response = await requestRbac(base + "/members/" + member + "/assignments/" + assignment, "DELETE")
      break
    case "grant-owner":
    case "revoke-owner":
      if (!isUuid(member)) return { error: "Select an active member." }
      response = await requestRbac(base + "/owners/" + member, command === "grant-owner" ? "PUT" : "DELETE")
      break
    default:
      return { error: "Choose an access change." }
  }
  if (response.status >= 200 && response.status < 300) {
    revalidatePath("/workspace", "layout")
    return { message: "Access updated." }
  }
  if (response.status === 409) return { error: "This change conflicts with existing access, an assigned role, or the last Owner rule." }
  if (response.status === 403) return { error: "Your Owner access could not be confirmed." }
  if (response.status === 404) return { error: "That role, assignment, or member is no longer available." }
  return { error: "Couldn’t update access. Check the form or try again." }
}
