import { createHash, timingSafeEqual } from "node:crypto"
import express from "express"
import { ChangelogReadError } from "./changelog/read.js"
import type { ChangelogReadService } from "./changelog/read.js"
import type { createChangelogDeliveryRoutes } from "./changelog/delivery.js"

export function createApp(
  internalKey: string,
  changelog?: ChangelogReadService,
  delivery?: ReturnType<typeof createChangelogDeliveryRoutes>,
  projects?: express.Router
): express.Express {
  const app = express()
  app.disable("x-powered-by")
  app.get("/health", (_req, res) => {
    res.json({ status: "ok" })
  })

  const digest = (key: string) => createHash("sha256").update(key).digest()
  const expected = digest(internalKey)
  const requireInternalKey: express.RequestHandler = (req, res, next) => {
    const supplied = req.get("X-Internal-Key")
    if (!supplied || !timingSafeEqual(expected, digest(supplied))) {
      res.sendStatus(401)
      return
    }
    next()
  }
  // The exact worker route uses a QStash signature. Other internal routes use the internal key.
  if (delivery) app.use(delivery.router)
  app.use("/internal", requireInternalKey)
  if (projects) app.use("/projects", requireInternalKey, projects)
  if (delivery) {
    app.post("/internal/changelog/sync", delivery.trigger)
    app.get("/internal/changelog/status", delivery.status)
  }
  app.get("/changelog", requireInternalKey, async (req, res) => {
    res.set("Cache-Control", "private, no-store")
    if (!changelog) {
      res.status(503).json({ error: "CHANGELOG_UNAVAILABLE" })
      return
    }
    const input = changelog.parse(req.query)
    if (!input) {
      res.status(400).json({ error: "INVALID_QUERY" })
      return
    }
    try {
      res.json(await changelog.get(input))
    } catch (error) {
      const status = error instanceof ChangelogReadError ? error.status : 503
      res.set("Retry-After", status === 429 ? "60" : "1")
      res.status(status).json({
        error: status === 429 ? "RATE_LIMITED" : "CHANGELOG_UNAVAILABLE",
      })
    }
  })
  return app
}
