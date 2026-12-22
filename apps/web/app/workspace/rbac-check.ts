import "server-only"
import { auth } from "@clerk/nextjs/server"
import { cache } from "react"

export const isUuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)

export type Permissions = { owner: boolean; workspace: string[]; projects: Record<string, string[]> }
type Access = { workspaceId: string; permissions: Permissions }
export type Role = { id: string; name: string; kind: "owner" | "viewer" | "custom"; permissions: string[] }
export type Permission = { key: string; label: string; group_key: string; available: boolean }
export type Member = { id: string; clerkUserId: string }
export type Assignment = { id: string; membership_id: string; role_id: string; role_kind: string; scope_type: "all" | "selected"; project_ids: string[] }
export type AuditEvent = { id: string; action: string; actor_membership_id: string | null; recorded_at: string }

export async function requestRbac<T>(path: string, method = "GET", body?: object) {
  const host = process.env.CORE_BASE_URL
  const key = process.env.CORE_INTERNAL_API_KEY
  if (!host || !key || !/^\S{32,}$/.test(key) || !URL.canParse(host)) return { status: 503 }
  const base = new URL(host)
  const local = !process.env.VERCEL && ["127.0.0.1", "localhost", "[::1]"].includes(base.hostname)
  if (base.username || base.password || base.pathname !== "/" || base.search || base.hash ||
    !(base.protocol === "https:" || (local && base.protocol === "http:"))) return { status: 503 }
  try {
    const session = await auth()
    if (!session.userId || !session.orgId) return { status: 403 }
    const token = await session.getToken()
    if (!token) return { status: 401 }
    const response = await fetch(new URL("/workspace-access" + path, base), {
      method, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(6500),
      headers: { Authorization: "Bearer " + token, "X-Internal-Key": key,
        ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body && JSON.stringify(body),
    })
    if (!response.ok) return { status: response.status }
    return { status: response.status, data: await response.json() as T }
  } catch {
    return { status: 503 }
  }
}

export const getWorkspaceAccess = cache(async () => {
  const { data } = await requestRbac<Access>("/me/effective-permissions")
  return data && isUuid(data.workspaceId) && typeof data.permissions?.owner === "boolean" &&
    Array.isArray(data.permissions.workspace) && data.permissions.projects && typeof data.permissions.projects === "object"
    ? data : undefined
})

export async function getOwnerSettings(workspaceId: string) {
  const prefix = "/workspaces/" + workspaceId
  const [roles, members, assignments, audit] = await Promise.all([
    requestRbac<{ catalog: Permission[]; roles: Role[] }>(prefix + "/roles"),
    requestRbac<Member[]>(prefix + "/members"),
    requestRbac<Assignment[]>(prefix + "/assignments"),
    requestRbac<AuditEvent[]>(prefix + "/audit"),
  ])
  if (!roles.data || !members.data || !assignments.data || !audit.data) return
  return { ...roles.data, members: members.data, assignments: assignments.data, audit: audit.data }
}
