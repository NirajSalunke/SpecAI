import express from "express"

const id = "[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}"
const prefix = "/workspaces/" + id
const routes: Record<string, RegExp> = {
  GET: new RegExp("^(?:/me/effective-permissions|" + prefix +
    "/(?:roles|members|assignments|audit|members/" + id + "/effective-permissions))$", "i"),
  POST: new RegExp("^" + prefix + "/(?:roles|members/" + id + "/assignments)$", "i"),
  PATCH: new RegExp("^" + prefix + "/(?:roles/" + id + "|members/" + id + "/assignments/" + id + ")$", "i"),
  PUT: new RegExp("^" + prefix + "/owners/" + id + "$", "i"),
  DELETE: new RegExp("^" + prefix + "/(?:roles/" + id + "|members/" + id + "/assignments/" + id + "|owners/" + id + ")$", "i"),
}

export function createWorkspaceAccessRouter(authOrigin: string, authKey: string): express.Router {
  const router = express.Router()
  router.use(express.json({ limit: "32kb" }))
  router.use(async (req, res) => {
    res.set("Cache-Control", "private, no-store")
    if (!routes[req.method]?.test(req.path)) {
      res.status(404).json({ code: "not_found" })
      return
    }
    const authorization = req.get("Authorization")
    if (!authorization || !/^Bearer \S+$/i.test(authorization)) {
      res.status(401).json({ code: "invalid_token" })
      return
    }
    try {
      const writesBody = req.method === "POST" || req.method === "PATCH"
      const response = await fetch(new URL("/internal/rbac" + req.path, authOrigin), {
        method: req.method, redirect: "error", signal: AbortSignal.timeout(5000),
        headers: {
          authorization,
          "x-internal-key": authKey,
          ...(writesBody ? { "content-type": "application/json" } : {}),
        },
        body: writesBody ? JSON.stringify(req.body ?? {}) : undefined,
      })
      if (![200, 201, 400, 401, 403, 404, 409].includes(response.status)) {
        res.status(503).json({ code: "authorization_unavailable" })
        return
      }
      res.status(response.status).json(await response.json())
    } catch {
      res.status(503).json({ code: "authorization_unavailable" })
    }
  })
  return router
}
