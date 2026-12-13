import "server-only"

import { auth } from "@clerk/nextjs/server"
import { cache } from "react"

export type Project = {
  id: string
  name: string
  description: string | null
  createdAt: string
  updatedAt: string
}

function isProject(value: unknown): value is Project {
  if (!value || typeof value !== "object") return false
  const project = value as Record<string, unknown>
  return typeof project.id === "string" && typeof project.name === "string" &&
    (project.description === null || typeof project.description === "string") &&
    typeof project.createdAt === "string" && Number.isFinite(Date.parse(project.createdAt)) &&
    typeof project.updatedAt === "string" && Number.isFinite(Date.parse(project.updatedAt))
}

async function coreRequest(path: string, body?: { name: string; description: string | null }) {
  const base = process.env.CORE_BASE_URL
  const key = process.env.CORE_INTERNAL_API_KEY
  if (!base || !key || !/^\S{32,}$/.test(key) || !URL.canParse(base)) return { status: 503 }
  const url = new URL(base)
  const local = !process.env.VERCEL && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
    !(url.protocol === "https:" || (local && url.protocol === "http:"))) return { status: 503 }

  try {
    const session = await auth()
    if (!session.userId || !session.orgId) return { status: 403 }
    const token = await session.getToken()
    if (!token) return { status: 401 }
    const response = await fetch(new URL(path, url), {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        "X-Internal-Key": key,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(6500),
    })
    const payload = await response.json().catch(() => null)
    return { status: response.status, payload }
  } catch {
    return { status: 503 }
  }
}

function projectError(status: number) {
  if (status === 401) return "Your session could not be verified. Sign in again and retry."
  if (status === 403) return "You don’t have access to projects in this workspace."
  return "Projects are temporarily unavailable. Try again in a moment."
}

export const listProjects = cache(async () => {
  const { status, payload } = await coreRequest("/projects")
  if (status === 200 && Array.isArray(payload?.projects) && payload.projects.every(isProject)) {
    return { kind: "ok", projects: payload.projects as Project[] } as const
  }
  return { kind: "error", message: projectError(status) } as const
})

export async function getProject(id: string) {
  if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(id)) {
    return { kind: "missing" } as const
  }
  const { status, payload } = await coreRequest("/projects/" + encodeURIComponent(id))
  if (status === 404 && payload?.code === "project_not_found") return { kind: "missing" } as const
  if (status === 200 && isProject(payload?.project)) return { kind: "ok", project: payload.project } as const
  return { kind: "error", message: projectError(status) } as const
}

export async function saveProject(input: { name: string; description: string | null }) {
  const { status, payload } = await coreRequest("/projects", input)
  if (status === 201 && isProject(payload?.project)) return { project: payload.project }
  if (status === 403) return { error: "Only workspace admins can create projects." }
  if (status === 400) return { error: "Check the project name and description and try again." }
  if (status === 401) return { error: projectError(status) }
  return { error: "Could not confirm that the project was created. Refresh the project list before retrying." }
}
