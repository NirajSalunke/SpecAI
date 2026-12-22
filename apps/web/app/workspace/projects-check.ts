import "server-only"

import { auth } from "@clerk/nextjs/server"
import { errorFields } from "@workspace/logger"
import { headers } from "next/headers"
import { cache } from "react"
import { startCoreLog, type ProjectOperation } from "@/src/server/core-logging"

export type Project = {
  id: string
  name: string
  description: string | null
  emailAddress?: string | null
  createdAt: string
  updatedAt: string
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

async function vercelRequestId() {
  if (!process.env.VERCEL) return
  try {
    return (await headers()).get("x-vercel-id")
  } catch {
    return undefined
  }
}

async function coreRequest(operation: ProjectOperation, path: string, body?: { name: string; description?: string | null }) {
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
    const session = await auth()
    if (!session.userId || !session.orgId) {
      trace.finish({ status: 403, outcome: "rejected", reason: session.userId ? "no_active_workspace" : "no_session" })
      return { status: 403 }
    }
    const token = await session.getToken()
    if (!token) {
      trace.finish({ status: 401, outcome: "rejected", reason: "missing_session_token" })
      return { status: 401 }
    }
    signal = AbortSignal.timeout(6500)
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
    const valid = status === (operation === "projects.create" ? 201 : 200) && (list
      ? Array.isArray(payload?.projects) && payload.projects.every(isProject)
      : isProject(payload?.project))
    if (valid) {
      trace.finish({ status, outcome: "succeeded", project_id: list ? undefined : payload.project.id })
    } else {
      trace.finish({ status, outcome: status >= 400 && status < 500 ? "rejected" : "failed",
        reason: response.ok ? "invalid_response" : "upstream_status" })
    }
    return { status, payload, valid }
  } catch (error) {
    const reason = signal?.aborted || (error instanceof Error && error.name === "TimeoutError")
      ? "timeout"
      : signal ? "network_error" : "session_unavailable"
    trace.finish({ ...errorFields(error), outcome: "failed", reason })
    return { status: 503 }
  }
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

export async function getProject(id: string) {
  if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(id)) {
    return { kind: "missing" } as const
  }
  const { status, payload, valid } = await coreRequest("projects.read", "/projects/" + encodeURIComponent(id))
  if (status === 404 && payload?.code === "project_not_found") return { kind: "missing" } as const
  if (valid) return { kind: "ok", project: payload.project as Project } as const
  return { kind: "error", message: projectError(status) } as const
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
