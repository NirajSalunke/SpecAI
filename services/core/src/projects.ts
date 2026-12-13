import express from "express"
import { z } from "zod"
import type { createProjectsRepository } from "@workspace/db"

type Action = "project:read" | "project:create"
type Authorization =
  | { status: 200; actor: { workspaceId: string; clerkUserId: string } }
  | { status: 401 | 403 | 503; code: string }
type Authorize = (bearer: string, action: Action) => Promise<Authorization>

const uuid = z.uuid()
const actor = z.object({
  allowed: z.literal(true),
  actor: z.object({ workspaceId: uuid, clerkUserId: z.string().startsWith("user_").min(6) }),
})
const unavailable = { status: 503, code: "authorization_unavailable" } as const

export function createAuthClient(origin: string, key: string, timeoutMs = 4500): Authorize {
  const url = new URL("/internal/authorize", origin)
  return async (bearer, action) => {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { authorization: bearer, "x-internal-key": key, "content-type": "application/json" },
        body: JSON.stringify({ action }),
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (![200, 401, 403].includes(response.status)) return unavailable
      const body: unknown = await response.json()
      if (response.status === 200) {
        const result = actor.safeParse(body)
        return result.success ? { status: 200, actor: result.data.actor } : unavailable
      }
      const { data } = z.object({ code: z.string() }).safeParse(body)
      if (response.status === 401 && data?.code === "invalid_token") return { status: 401, code: data.code }
      if (response.status === 403 && (data?.code === "forbidden" || data?.code === "no_active_org")) {
        return { status: 403, code: data.code }
      }
      return unavailable
    } catch {
      return unavailable
    }
  }
}

const normalize = (text: string) => text.trim().replace(/\s+/gu, " ")
const validText = (text: string) => !text.includes("\u0000") && !/[\uD800-\uDFFF]/u.test(text)
const input = z.object({
  name: z.string().transform(normalize).refine(value => validText(value) && value.length > 0 && [...value].length <= 80),
  description: z.string().nullish().transform(value => value ? normalize(value) || null : null)
    .refine(value => value === null || (validText(value) && [...value].length <= 280)),
})

export function createProjectsRouter(repository: ReturnType<typeof createProjectsRepository>, authorize: Authorize): express.Router {
  const router = express.Router()
  const handle = (action: Action, run: (
    req: express.Request, res: express.Response, actor: Extract<Authorization, { status: 200 }>["actor"],
  ) => Promise<void>): express.RequestHandler => async (req, res) => {
    res.set("Cache-Control", "private, no-store")
    const bearer = req.get("Authorization")
    if (!bearer || !/^Bearer \S+$/i.test(bearer)) {
      res.status(401).json({ code: "invalid_token" })
      return
    }
    const decision = await authorize(bearer, action).catch(() => unavailable)
    if (decision.status !== 200) {
      res.status(decision.status).json({ code: decision.code })
      return
    }
    try {
      await run(req, res, decision.actor)
    } catch {
      res.status(503).json({ code: "projects_unavailable" })
    }
  }

  router.get("/", handle("project:read", async (_req, res, { workspaceId }) => {
    res.json({ projects: await repository.list(workspaceId) })
  }))
  router.get("/:id", handle("project:read", async (req, res, { workspaceId }) => {
    const id = uuid.safeParse(req.params.id)
    const project = id.success ? await repository.get(workspaceId, id.data) : undefined
    if (!project) {
      res.status(404).json({ code: "project_not_found" })
      return
    }
    res.json({ project })
  }))
  router.post("/", express.json({ limit: "16kb" }), handle("project:create", async (req, res, currentActor) => {
    const result = input.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({
        code: "invalid_project",
        fields: [...new Set(result.error.issues.flatMap(issue => issue.path[0] ?? []))],
      })
      return
    }
    const project = await repository.create(currentActor.workspaceId, currentActor.clerkUserId, result.data)
    if (!project) {
      res.status(403).json({ code: "forbidden" })
      return
    }
    res.status(201).location("/projects/" + project.id).json({ project })
  }))

  const bodyError: express.ErrorRequestHandler = (error, _req, res, next) => {
    if (error.type === "entity.parse.failed" || error.type === "entity.too.large") {
      res.status(error.status).json({ code: "invalid_project" })
      return
    }
    next(error)
  }
  router.use(bodyError)
  return router
}
