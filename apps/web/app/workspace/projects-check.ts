import "server-only"

import { auth } from "@clerk/nextjs/server"
import { errorFields } from "@workspace/logger"
import { headers } from "next/headers"
import { cache } from "react"
import type { WorkspaceSearchHit } from "@workspace/db"
import { startCoreLog, type ProjectOperation } from "@/src/server/core-logging"

export type Project = {
  id: string
  name: string
  description: string | null
  emailAddress?: string | null
  createdAt: string
  updatedAt: string
}

export type ProjectEmailSummary = {
  id: string
  subject: string | null
  from: string[] | null
  receivedAt: string
  attachmentCount: number
}

export type EmailAttachment = { id: number; fileName: string | null; contentType: string; byteSize: number }
export type ProjectEmail = Omit<ProjectEmailSummary, "attachmentCount"> & {
  to: string[] | null
  cc: string[] | null
  text: string | null
  attachments: EmailAttachment[]
}

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i
const recentLimit = 5
const inboxLimit = 25
const cursorPattern = /^[A-Za-z0-9_-]{1,200}$/
const nullableText = (value: unknown): value is string | null => value === null || typeof value === "string"
const addresses = (value: unknown): value is string[] | null =>
  value === null || (Array.isArray(value) && value.every(sender => typeof sender === "string"))
const nonNegativeInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0

function isEmailHeader(value: unknown): value is Omit<ProjectEmailSummary, "attachmentCount"> {
  if (!value || typeof value !== "object") return false
  const email = value as Record<string, unknown>
  return typeof email.id === "string" && uuid.test(email.id) &&
    nullableText(email.subject) && addresses(email.from) &&
    typeof email.receivedAt === "string" && Number.isFinite(Date.parse(email.receivedAt))
}

function isEmailSummary(value: unknown): value is ProjectEmailSummary {
  return isEmailHeader(value) && "attachmentCount" in value && nonNegativeInteger(value.attachmentCount)
}

function isAttachment(value: unknown): value is EmailAttachment {
  if (!value || typeof value !== "object") return false
  const file = value as Record<string, unknown>
  return nonNegativeInteger(file.id) && file.id <= 2147483647 && nullableText(file.fileName) &&
    typeof file.contentType === "string" && nonNegativeInteger(file.byteSize)
}

function isEmail(value: unknown): value is ProjectEmail {
  if (!isEmailHeader(value)) return false
  const detail = value as Record<string, unknown>
  return addresses(detail.to) && addresses(detail.cc) && nullableText(detail.text) &&
    Array.isArray(detail.attachments) && detail.attachments.every(isAttachment)
}

function isProject(value: unknown): value is Project {
  if (!value || typeof value !== "object") return false
  const project = value as Record<string, unknown>
  return typeof project.id === "string" && typeof project.name === "string" &&
    (project.description === null || typeof project.description === "string") &&
    (project.emailAddress == null || typeof project.emailAddress === "string") &&
    typeof project.createdAt === "string" && Number.isFinite(Date.parse(project.createdAt)) &&
    typeof project.updatedAt === "string" && Number.isFinite(Date.parse(project.updatedAt))
}

function searchHits(value: unknown): WorkspaceSearchHit[] | null {
  if (!Array.isArray(value) || value.length > 34) return null
  const hits: WorkspaceSearchHit[] = []
  for (const row of value) {
    if (!row || typeof row.label !== "string" || !row.label.trim() || Array.from(row.label).length > 200) return null
    const { kind, id, label } = row
    if (typeof id !== "string") return null
    if (kind === "project" || kind === "role" || kind === "member") {
      if (!uuid.test(id)) return null
      hits.push({ kind, id, label })
      continue
    }
    const { projectId, projectName } = row
    if (typeof projectId !== "string" || !uuid.test(projectId) ||
      typeof projectName !== "string" || Array.from(projectName).length > 160) return null
    if (kind === "email" && uuid.test(id) && nullableText(row.detail) && Array.from(row.detail ?? "").length <= 120) {
      hits.push({ kind, id, label, projectId, projectName, detail: row.detail })
    } else if (kind === "attachment" && typeof row.emailId === "string" && uuid.test(row.emailId) &&
      nonNegativeInteger(row.partIndex) && row.partIndex <= 2147483647 && id === row.emailId + ":" + row.partIndex) {
      hits.push({ kind, id, label, projectId, projectName, emailId: row.emailId, partIndex: row.partIndex })
    } else return null
  }
  return hits
}

async function vercelRequestId() {
  if (!process.env.VERCEL) return
  try {
    return (await headers()).get("x-vercel-id")
  } catch {
    return undefined
  }
}

async function coreRequest(operation: ProjectOperation, path: string, body?: { name: string; description?: string | null },
  options?: { limit?: number; signal?: AbortSignal; organizationId?: string;
    verifiedSession?: { userId: string; orgId: string; getToken: () => Promise<string> } }) {
  const trace = startCoreLog(operation, await vercelRequestId())
  const base = process.env.CORE_BASE_URL
  const key = process.env.CORE_INTERNAL_API_KEY
  if (!base || !key) {
    trace.finish({ status: 503, outcome: "failed", reason: "core_not_configured" })
    return { status: 503 }
  }
  if (!/^\S{32,}$/.test(key) || !URL.canParse(base)) {
    trace.finish({ status: 503, outcome: "failed", reason: "invalid_core_config" })
    return { status: 503 }
  }
  const url = new URL(base)
  const local = !process.env.VERCEL && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
    !(url.protocol === "https:" || (local && url.protocol === "http:"))) {
    trace.finish({ status: 503, outcome: "failed", reason: "invalid_core_config" })
    return { status: 503 }
  }

  let signal: AbortSignal | undefined
  try {
    const session = options?.verifiedSession ?? await auth()
    if (!session.userId || !session.orgId) {
      trace.finish({ status: 403, outcome: "rejected", reason: session.userId ? "no_active_workspace" : "no_session" })
      return { status: 403 }
    }
    if (options?.organizationId && session.orgId !== options.organizationId) {
      trace.finish({ status: 403, outcome: "rejected", reason: "workspace_mismatch" })
      return { status: 403 }
    }
    const token = await session.getToken()
    if (!token) {
      trace.finish({ status: 401, outcome: "rejected", reason: "missing_session_token" })
      return { status: 401 }
    }
    signal = AbortSignal.timeout(operation === "inbox.download" ? 65_000 : 6500)
    if (options?.signal) signal = AbortSignal.any([signal, options.signal])
    const response = await fetch(new URL(path, url), {
      method: operation === "projects.rename" ? "PATCH" : (body || operation === "projects.archive") ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        "X-Internal-Key": key,
        "X-Request-Id": trace.requestId,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      redirect: "error",
      signal,
    })
    const status = response.status
    if (operation === "inbox.download") {
      const disposition = response.headers.get("content-disposition")
      const valid = status === 200 && response.body && disposition?.startsWith("attachment;")
      trace.finish({ status, outcome: valid ? "succeeded" : status >= 400 && status < 500 ? "rejected" : "failed",
        reason: valid ? undefined : response.ok ? "invalid_response" : "upstream_status" })
      if (valid) return { status, download: response }
      await response.body?.cancel().catch(() => undefined)
      return { status }
    }
    if (operation === "projects.archive" && status === 204) {
      trace.finish({ status, outcome: "succeeded" })
      return { status, valid: true }
    }
    const payload = await response.json().catch((error: unknown) => {
      trace.finish({ ...errorFields(error), status, outcome: "failed", reason: signal?.aborted ? "timeout" : "invalid_json" })
      return undefined
    })
    if (payload === undefined) return { status, payload: null }

    const list = operation === "projects.list"
    const results = operation === "workspace.search" && status === 200 ? searchHits(payload?.results) : null
    const valid = status === (operation === "projects.create" ? 201 : 200) && (
      operation === "workspace.search" ? results !== null
      : operation === "inbox.list" ? Array.isArray(payload?.emails) && payload.emails.length <= (options?.limit ?? recentLimit)
        && payload.emails.every(isEmailSummary)
        && (payload.nextCursor === null || (typeof payload.nextCursor === "string" && cursorPattern.test(payload.nextCursor)))
      : operation === "inbox.detail" ? isEmail(payload?.email)
      : list ? Array.isArray(payload?.projects) && payload.projects.every(isProject) : isProject(payload?.project))
    if (valid) {
      trace.finish({ status, outcome: "succeeded", project_id: payload?.project?.id })
    } else {
      trace.finish({ status, outcome: status >= 400 && status < 500 ? "rejected" : "failed",
        reason: response.ok ? "invalid_response" : "upstream_status" })
    }
    return { status, payload, valid, results }
  } catch (error) {
    const reason = signal?.aborted || (error instanceof Error && error.name === "TimeoutError")
      ? "timeout"
      : signal ? "network_error" : "session_unavailable"
    trace.finish({ ...errorFields(error), outcome: "failed", reason })
    return { status: 503 }
  }
}

export async function searchWorkspace(organizationId: string, query: string, signal: AbortSignal) {
  const { status, results } = await coreRequest("workspace.search", "/projects/search?" + new URLSearchParams({ q: query }),
    undefined, { signal, organizationId })
  if (results) return { status: 200, results } as const
  return { status: status === 400 || status === 401 || status === 403 ? status : 503 } as const
}

function projectError(status: number) {
  if (status === 401) return "Your session could not be verified. Sign in again and retry."
  if (status === 403) return "You don’t have access to projects in this workspace."
  return "Projects are temporarily unavailable. Try again in a moment."
}

export const listProjects = cache(async () => {
  const { status, payload, valid } = await coreRequest("projects.list", "/projects")
  if (valid) {
    return { kind: "ok", projects: payload.projects as Project[] } as const
  }
  return { kind: "error", message: projectError(status) } as const
})

export async function listExtensionProjects(userId: string, organizationId: string, token: string, signal: AbortSignal) {
  const { status, payload, valid } = await coreRequest("projects.list", "/projects", undefined, {
    signal,
    verifiedSession: { userId, orgId: organizationId, getToken: async () => token },
  })
  if (valid) {
    return { status: 200, projects: (payload.projects as Project[]).map(({ id, name }) => ({ id, name })) } as const
  }
  if (status === 401) return { status, code: "invalid_token" } as const
  if (status === 403) {
    return { status, code: payload?.code === "no_active_org" ? "no_active_org" : "forbidden" } as const
  }
  return { status: 503, code: "unavailable" } as const
}

export async function getProject(id: string) {
  if (!uuid.test(id)) {
    return { kind: "missing" } as const
  }
  const { status, payload, valid } = await coreRequest("projects.read", "/projects/" + encodeURIComponent(id))
  if (status === 404 && payload?.code === "project_not_found") return { kind: "missing" } as const
  if (valid) return { kind: "ok", project: payload.project as Project } as const
  return { kind: "error", message: projectError(status) } as const
}

export async function getRecentProjectEmails(projectId: string) {
  const result = await listProjectEmails(projectId, {}, recentLimit)
  if (result.kind === "ok") return { kind: "ok", emails: result.emails } as const
  if (result.kind === "hidden") return result
  return { kind: "error" } as const
}

export async function listProjectEmails(projectId: string, { q, cursor }: { q?: string; cursor?: string }, limit = inboxLimit) {
  if (!uuid.test(projectId)) return { kind: "hidden" } as const
  const query = new URLSearchParams({ limit: String(limit) })
  if (q) query.set("q", q)
  if (cursor) query.set("cursor", cursor)
  const { status, payload, valid } = await coreRequest("inbox.list", `/projects/${projectId}/emails?${query}`, undefined, { limit })
  if (status === 401 || status === 403 || status === 404) return { kind: "hidden" } as const
  if (status === 400 && cursor) return { kind: "invalid_page" } as const
  if (!valid) return { kind: "error" } as const
  const emails = (payload.emails as ProjectEmailSummary[]).map(({ id, subject, from, receivedAt, attachmentCount }) =>
    ({ id, subject, from, receivedAt, attachmentCount }))
  return { kind: "ok", emails, nextCursor: payload.nextCursor as string | null } as const
}

export async function getProjectEmail(projectId: string, emailId: string) {
  if (!uuid.test(projectId) || !uuid.test(emailId)) return { kind: "hidden" } as const
  const { status, payload, valid } = await coreRequest("inbox.detail", `/projects/${projectId}/emails/${emailId}`)
  if (status === 401 || status === 403 || status === 404) return { kind: "hidden" } as const
  if (!valid || payload.email.id !== emailId.toLowerCase()) return { kind: "error" } as const
  const { id, subject, from, receivedAt, to, cc, text, attachments } = payload.email as ProjectEmail
  return { kind: "ok", email: {
    id, subject, from, receivedAt, to, cc, text,
    attachments: attachments.map(({ id, fileName, byteSize, contentType }) => ({ id, fileName, byteSize, contentType })),
  } } as const
}

export async function downloadProjectAttachment(projectId: string, emailId: string, part: string, signal: AbortSignal) {
  if (!uuid.test(projectId) || !uuid.test(emailId) || !/^(0|[1-9]\d{0,9})$/.test(part) || Number(part) > 2147483647) {
    return { status: 404 }
  }
  return coreRequest("inbox.download", `/projects/${projectId}/emails/${emailId}/attachments/${part}/download`, undefined, { signal })
}

export async function saveProject(input: { name: string; description: string | null }) {
  const { status, payload, valid } = await coreRequest("projects.create", "/projects", input)
  if (valid) return { project: payload.project as Project }
  if (status === 403) return { error: "You don’t have permission to create projects in this workspace." }
  if (status === 400) return { error: "Check the project name and description and try again." }
  if (status === 401) return { error: projectError(status) }
  return { error: "Could not confirm that the project was created. Refresh the project list before retrying." }
}

export async function changeProject(id: string, action: "rename" | "archive", name?: string) {
  const path = "/projects/" + encodeURIComponent(id)
  const result = action === "rename"
    ? await coreRequest("projects.rename", path, { name: name ?? "" })
    : await coreRequest("projects.archive", path + "/archive")
  if (result.valid) return { success: true }
  return { error: result.status === 403 ? "You don’t have permission to change this project." :
    result.status === 404 ? "This project is no longer available." : "Couldn’t update the project. Try again." }
}
