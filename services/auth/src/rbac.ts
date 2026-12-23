import express from "express"
import type { createRbacRepository, RbacMutation } from "@workspace/db"
import { errorFields } from "@workspace/logger"
import { requestLogContext } from "@workspace/logger/express"
import type { lookupMembership, sessionVerifier } from "./authorize.js"

type Repository = ReturnType<typeof createRbacRepository>
type Verify = ReturnType<typeof sessionVerifier>
type Lookup = (orgId: string, userId: string) => ReturnType<typeof lookupMembership>
const id = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)

class RequestFailure extends Error {
  constructor(readonly status: number, readonly code: string) { super(code) }
}
const invalid = () => new RequestFailure(400, "invalid_rbac_request")

function roleInput(body: unknown) {
  if (!body || typeof body !== "object" || !("name" in body) || !("permissions" in body) ||
    typeof body.name !== "string" || !Array.isArray(body.permissions)) throw invalid()
  const name = body.name.trim()
  if (!name || [...name].length > 80 || name.includes("\u0000") || body.permissions.length > 100 ||
    !body.permissions.every(key => typeof key === "string" && /^[a-z][a-z0-9_]*:[a-z][a-z0-9_]*$/.test(key))) throw invalid()
  return { name, permissions: body.permissions }
}

function assignmentInput(body: unknown) {
  if (!body || typeof body !== "object" || !("roleId" in body) || !("scopeType" in body) || !("projectIds" in body) ||
    !id(body.roleId) || (body.scopeType !== "all" && body.scopeType !== "selected") ||
    !Array.isArray(body.projectIds) || body.projectIds.length > 500 || !body.projectIds.every(id) ||
    (body.scopeType === "all" && body.projectIds.length > 0)) throw invalid()
  return { roleId: body.roleId, scopeType: body.scopeType, projectIds: body.projectIds }
}

export function createRbacRouter(repo: Repository, verify: Verify, lookup: Lookup): express.Router {
  const router = express.Router()
  router.use(express.json({ limit: "32kb" }))

  async function identify(req: express.Request, live: boolean, allowSpecaiProjectList: boolean) {
    const bearer = req.get("Authorization") ?? ""
    if (!/^Bearer \S+$/i.test(bearer)) throw new RequestFailure(401, "invalid_token")
    const session = await verify(bearer, allowSpecaiProjectList)
    if (!session) throw new RequestFailure(401, "invalid_token")
    if (session.pending || !session.org?.id.startsWith("org_")) throw new RequestFailure(403, "no_active_org")
    const membership = await repo.membership(session.org.id, session.userId)
    if (!membership || (req.params.workspaceId && req.params.workspaceId !== membership.workspaceId)) {
      throw new RequestFailure(403, "forbidden")
    }
    if (live) {
      const remote = await lookup(session.org.id, session.userId)
      if (remote?.membership.clerkMembershipId !== membership.clerkMembershipId) throw new RequestFailure(403, "forbidden")
    }
    return { workspaceId: membership.workspaceId, membershipId: membership.membershipId, clerkUserId: session.userId }
  }

  function handle(live: boolean, run: (req: express.Request, res: express.Response, actor: Awaited<ReturnType<typeof identify>>) => Promise<void>,
    allowsProjectList = false): express.RequestHandler {
    return async (req, res) => {
      res.set("Cache-Control", "private, no-store")
      try {
        await run(req, res, await identify(req, live, allowsProjectList && req.body?.action === "project:list"))
      } catch (error) {
        if (error instanceof RequestFailure) {
          res.status(error.status).json({ code: error.code })
          return
        }
        const fields = errorFields(error)
        const status = fields.sqlstate === "42501" ? 403 : fields.sqlstate === "P0002" ? 404 :
          ["23505", "23503", "23514"].includes(fields.sqlstate ?? "") ? 409 : 503
        requestLogContext(res)?.annotate({ ...fields, outcome: status === 503 ? "failed" : "denied" })
        res.status(status).json({ code: status === 403 ? "forbidden" : status === 404 ? "rbac_target_not_found" :
          status === 409 ? "rbac_conflict" : "authorization_unavailable" })
      }
    }
  }

  // Core asks for a pinned member identity. The write check is always live.
  for (const operation of ["read", "write"] as const) {
    router.post("/actor/" + operation, handle(operation === "write", async (_req, res, actor) => {
      res.json({ allowed: true, actor })
    }, operation === "read"))
  }

  const workspace = "/workspaces/:workspaceId"
  router.get("/me/effective-permissions", handle(false, async (_req, res, actor) => {
    const permissions = await repo.read(actor.workspaceId, actor.membershipId, "effective_permissions", actor.membershipId)
    res.json({ workspaceId: actor.workspaceId, permissions })
  }))
  for (const view of ["roles", "members", "assignments", "audit"]) {
    router.get(workspace + "/" + view, handle(false, async (_req, res, actor) => {
      res.json(await repo.read(actor.workspaceId, actor.membershipId, view, null))
    }))
  }
  router.get(workspace + "/me/effective-permissions", handle(false, async (_req, res, actor) => {
    res.json(await repo.read(actor.workspaceId, actor.membershipId, "effective_permissions", actor.membershipId))
  }))
  router.get(workspace + "/members/:membershipId/effective-permissions", handle(false, async (req, res, actor) => {
    if (!id(req.params.membershipId)) throw invalid()
    res.json(await repo.read(actor.workspaceId, actor.membershipId, "effective_permissions", req.params.membershipId))
  }))

  function mutate(action: RbacMutation, input?: (body: unknown) => object) {
    return handle(true, async (req, res, actor) => {
      const { membershipId, roleId, assignmentId } = req.params
      const target = roleId ?? assignmentId
      if ((membershipId !== undefined && !id(membershipId)) || (target !== undefined && !id(target))) throw invalid()
      const result = await repo.mutate(actor.workspaceId, actor.membershipId, action,
        membershipId ?? null, target ?? null, input ? input(req.body) : {})
      res.status(req.method === "POST" ? 201 : 200).json(result)
    })
  }
  router.post(workspace + "/roles", mutate("create_role", roleInput))
  router.patch(workspace + "/roles/:roleId", mutate("update_role", roleInput))
  router.delete(workspace + "/roles/:roleId", mutate("archive_role"))
  const assignments = workspace + "/members/:membershipId/assignments"
  router.post(assignments, mutate("create_assignment", assignmentInput))
  router.patch(assignments + "/:assignmentId", mutate("update_assignment", assignmentInput))
  router.delete(assignments + "/:assignmentId", mutate("revoke_assignment"))
  router.put(workspace + "/owners/:membershipId", mutate("grant_owner"))
  router.delete(workspace + "/owners/:membershipId", mutate("revoke_owner"))
  return router
}
