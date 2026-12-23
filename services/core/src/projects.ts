import express from "express"
import { z } from "zod"
import { ProjectPermissionDenied, type createProjectsRepository } from "@workspace/db"
import { createLogger, errorFields, resolveRequestId, type Logger, type LogFields } from "@workspace/logger"
import { requestLogContext } from "@workspace/logger/express"
import { registerProjectInbox, type InboxDependencies } from "./project-inbox.js"

type Action = "project:list" | "project:read" | "project:create" | "project:rename" | "project:archive"
type Authorization =
  | { status: 200; actor: { workspaceId: string; clerkUserId: string; membershipId: string } }
  | { status: 401 | 403 | 503; code: string }
type Authorize = (bearer: string, action: Action, requestId?: string) => Promise<Authorization>

const uuid = z.uuid()
const actor = z.object({
  allowed: z.literal(true),
  actor: z.object({ workspaceId: uuid, clerkUserId: z.string().startsWith("user_").min(6), membershipId: uuid }),
})
const unavailable = { status: 503, code: "authorization_unavailable" } as const

export function createAuthClient(origin: string, key: string, timeoutMs = 4500,
  logger: Logger = createLogger({ service: "core" })): Authorize {
  return async (bearer, action, incomingId) => {
    const path = "/internal/rbac/actor/" + (action === "project:read" || action === "project:list" ? "read" : "write")
    const url = new URL(path, origin)
    const requestId = resolveRequestId(incomingId)
    const start = performance.now()
    let signal: AbortSignal | undefined
    let status: number | undefined
    let resultFields: LogFields = { outcome: "failed", reason: "network_error" }
    try {
      signal = AbortSignal.timeout(timeoutMs)
      const response = await fetch(url, {
        method: "POST",
        headers: { authorization: bearer, "x-internal-key": key, "content-type": "application/json", "x-request-id": requestId },
        body: JSON.stringify({ action }),
        redirect: "error",
        signal,
      })
      status = response.status
      if (![200, 401, 403].includes(status)) {
        resultFields.reason = "unexpected_status"
        return unavailable
      }
      resultFields.reason = "invalid_response"
      const body: unknown = await response.json()
      if (status === 200) {
        const result = actor.safeParse(body)
        if (!result.success) return unavailable
        resultFields = { outcome: "allowed", workspace_id: result.data.actor.workspaceId }
        return { status: 200, actor: result.data.actor }
      }
      const { data } = z.object({ code: z.string() }).safeParse(body)
      if ((status === 401 && data?.code === "invalid_token") ||
          (status === 403 && (data?.code === "forbidden" || data?.code === "no_active_org"))) {
        resultFields = { outcome: "denied", reason: data.code }
        return { status, code: data.code }
      }
      return unavailable
    } catch (error) {
      resultFields = { ...resultFields, ...errorFields(error), reason: signal?.aborted ? "timeout" : resultFields.reason }
      return unavailable
    } finally {
      logger.log({ event: "http.dependency", level: resultFields.outcome === "failed" ? "warn" : "info", fields: {
        ...resultFields, request_id: requestId, operation: "auth.authorize", dependency: "auth", method: "POST",
        route: path, status, duration_ms: Math.round(performance.now() - start),
      } })
    }
  }
}

const normalize = (text: string) => text.trim().replace(/\s+/gu, " ")
const validText = (text: string) => !text.includes("\u0000") && !/[\uD800-\uDFFF]/u.test(text)
const renameInput = z.object({
  name: z.string().transform(normalize).refine(value => validText(value) && value.length > 0 && [...value].length <= 80),
})
const input = renameInput.extend({
  description: z.string().nullish().transform(value => value ? normalize(value) || null : null)
    .refine(value => value === null || (validText(value) && [...value].length <= 280)),
})

export function createProjectsRouter(repository: ReturnType<typeof createProjectsRepository>,
  authorize: Authorize, inbox?: InboxDependencies): express.Router {
  const router = express.Router()
  const handle = (operation: string, action: Action, run: (
    req: express.Request, res: express.Response, actor: Extract<Authorization, { status: 200 }>["actor"],
  ) => Promise<void>, unavailableCode = "projects_unavailable"): express.RequestHandler => async (req, res) => {
    const log = requestLogContext(res)
    log?.annotate({ operation })
    res.set("Cache-Control", "private, no-store")
    const bearer = req.get("Authorization")
    if (!bearer || !/^Bearer \S+$/i.test(bearer)) {
      log?.annotate({ outcome: "rejected", reason: "malformed_headers" })
      res.status(401).json({ code: "invalid_token" })
      return
    }
    const decision = await authorize(bearer, action, log?.requestId).catch((error: unknown) => {
      log?.annotate(errorFields(error))
      return unavailable
    })
    if (decision.status !== 200) {
      log?.annotate({ outcome: decision.status === 503 ? "failed" : "denied", reason: decision.code, dependency: "auth" })
      res.status(decision.status).json({ code: decision.code })
      return
    }
    log?.annotate({ workspace_id: decision.actor.workspaceId })
    try {
      await run(req, res, decision.actor)
    } catch (error) {
      if (error instanceof ProjectPermissionDenied) {
        log?.annotate({ outcome: "denied", reason: "forbidden" })
        res.status(403).json({ code: "forbidden" })
        return
      }
      log?.annotate({ outcome: "failed", reason: "database_operation_failed", dependency: "supabase", ...errorFields(error) })
      res.status(503).json({ code: unavailableCode })
    }
  }

  if (inbox) registerProjectInbox(router, (operation, run) =>
    handle(operation, "project:read", run, "inbox_unavailable"), inbox)

  router.get("/", handle("projects.list", "project:list", async (_req, res, { workspaceId, membershipId }) => {
    res.json({ projects: await repository.list(workspaceId, membershipId) })
  }))
  router.get("/:id", handle("projects.read", "project:read", async (req, res, { workspaceId, membershipId }) => {
    const id = uuid.safeParse(req.params.id)
    const project = id.success ? await repository.get(workspaceId, id.data, membershipId) : undefined
    if (!project) {
      requestLogContext(res)?.annotate({ outcome: "not_found", reason: "project_not_found" })
      res.status(404).json({ code: "project_not_found" })
      return
    }
    requestLogContext(res)?.annotate({ project_id: project.id })
    res.json({ project })
  }))
  router.post("/", express.json({ limit: "16kb" }), handle("projects.create", "project:create", async (req, res, currentActor) => {
    const result = input.safeParse(req.body)
    if (!result.success) {
      requestLogContext(res)?.annotate({ outcome: "rejected", reason: "invalid_project" })
      res.status(400).json({
        code: "invalid_project",
        fields: [...new Set(result.error.issues.flatMap(issue => issue.path[0] ?? []))],
      })
      return
    }
    const project = await repository.create(currentActor.workspaceId, currentActor.clerkUserId, result.data,
      requestLogContext(res)?.requestId, currentActor.membershipId)
    if (!project) {
      requestLogContext(res)?.annotate({ outcome: "denied", reason: "forbidden" })
      res.status(403).json({ code: "forbidden" })
      return
    }
    requestLogContext(res)?.annotate({ outcome: "created", project_id: project.id })
    res.status(201).location("/projects/" + project.id).json({ project })
  }))

  router.patch("/:id", express.json({ limit: "16kb" }), handle("projects.rename", "project:rename", async (req, res, currentActor) => {
    const id = uuid.safeParse(req.params.id)
    if (!id.success) {
      res.status(404).json({ code: "project_not_found" })
      return
    }
    const result = renameInput.safeParse(req.body)
    if (!result.success) {
      requestLogContext(res)?.annotate({ outcome: "rejected", reason: "invalid_project" })
      res.status(400).json({ code: "invalid_project", fields: ["name"] })
      return
    }
    const project = await repository.rename(currentActor.workspaceId, id.data, currentActor.clerkUserId,
      result.data.name, requestLogContext(res)?.requestId, currentActor.membershipId)
    if (!project) {
      requestLogContext(res)?.annotate({ outcome: "not_found", reason: "project_not_found" })
      res.status(404).json({ code: "project_not_found" })
      return
    }
    requestLogContext(res)?.annotate({ outcome: "updated", project_id: project.id })
    res.json({ project })
  }))

  router.post("/:id/archive", handle("projects.archive", "project:archive", async (req, res, currentActor) => {
    const id = uuid.safeParse(req.params.id)
    const archived = id.success && await repository.archive(currentActor.workspaceId, id.data,
      currentActor.clerkUserId, requestLogContext(res)?.requestId, currentActor.membershipId)
    if (!archived) {
      requestLogContext(res)?.annotate({ outcome: "not_found", reason: "project_not_found" })
      res.status(404).json({ code: "project_not_found" })
      return
    }
    requestLogContext(res)?.annotate({ outcome: "updated", project_id: id.data })
    res.sendStatus(204)
  }))

  const bodyError: express.ErrorRequestHandler = (error, req, res, next) => {
    if (error.type === "entity.parse.failed" || error.type === "entity.too.large") {
      requestLogContext(res)?.annotate({ operation: req.method === "PATCH" ? "projects.rename" : "projects.create",
        outcome: "rejected", reason: "invalid_project" })
      res.status(error.status).json({ code: "invalid_project" })
      return
    }
    next(error)
  }
  router.use(bodyError)
  return router
}
