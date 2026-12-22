import { createHash, timingSafeEqual } from "node:crypto"
import express from "express"
import { Webhook } from "svix"
import { createLogger, errorFields, type Logger } from "@workspace/logger"
import { requestLogContext, requestLogging } from "@workspace/logger/express"
import { parseClerkEvent, parseWorkspaceEvent } from "./clerk-event.js"
import type { UserChange, WorkspaceChange } from "@workspace/db"

export function createApp(
  signingSecret: string,
  internalKey: string,
  sync: (change: UserChange) => Promise<void>,
  syncWorkspace: (change: WorkspaceChange) => Promise<void>,
  authorize: express.RequestHandler,
  logger: Logger = createLogger({ service: "auth" }),
  rbac?: express.Router,
  emailSender?: express.RequestHandler,
): express.Express {
  const app = express()
  const verifier = new Webhook(signingSecret)
  app.disable("x-powered-by")
  app.use(requestLogging(logger, { externalPaths: ["/webhooks/clerk"] }))
  app.get("/health", (_req, res) => {
    res.json({ status: "ok" })
  })

  // Clerk reaches this public route directly. Svix signs the original body bytes.
  app.post(
    "/webhooks/clerk",
    express.raw({ type: "application/json", limit: "256kb", inflate: false }),
    async (req, res) => {
      const log = requestLogContext(res)
      log?.annotate({ operation: "auth.clerk_webhook" })
      const id = req.get("svix-id")
      const timestamp = req.get("svix-timestamp")
      const signature = req.get("svix-signature")
      if (!id || !timestamp || !signature || !Buffer.isBuffer(req.body)) {
        log?.annotate({ outcome: "rejected", reason: "malformed_headers" })
        res.sendStatus(400)
        return
      }
      let payload: unknown
      try {
        payload = verifier.verify(req.body, {
          "svix-id": id,
          "svix-timestamp": timestamp,
          "svix-signature": signature,
        })
      } catch {
        log?.annotate({ outcome: "rejected", reason: "bad_signature" })
        res.sendStatus(400)
        return
      }
      log?.annotate({ delivery_id: id })
      let eventType: UserChange["eventType"] | WorkspaceChange["eventType"] | undefined
      try {
        const workspaceChange = parseWorkspaceEvent(id, payload)
        if (workspaceChange) {
          eventType = workspaceChange.eventType
          await syncWorkspace(workspaceChange)
        } else {
          const change = parseClerkEvent(id, payload)
          if (change) {
            eventType = change.eventType
            await sync(change)
          }
        }
        log?.annotate({ event_type: eventType, outcome: eventType ? "handled" : "ignored" })
        res.sendStatus(200)
      } catch (error) {
        log?.annotate({
          event_type: eventType, outcome: "failed", reason: eventType ? "sync_failed" : "invalid_payload",
          ...errorFields(error),
        })
        res.sendStatus(500)
      }
    }
  )

  // Keep service-to-service credentials scoped to the internal namespace.
  const digest = (key: string) => createHash("sha256").update(key).digest()
  const expected = digest(internalKey)
  app.use("/internal", (req, res, next) => {
    const supplied = req.get("X-Internal-Key")
    if (!supplied || !timingSafeEqual(expected, digest(supplied))) {
      requestLogContext(res)?.annotate({ operation: "auth.internal", outcome: "rejected", reason: "bad_internal_key" })
      res.sendStatus(401)
      return
    }
    next()
  })
  app.post("/internal/authorize", express.json({ limit: "4kb" }), authorize)
  if (emailSender) app.post("/internal/email-sender", express.json({ limit: "4kb" }), emailSender)
  if (rbac) app.use("/internal/rbac", rbac)
  return app
}
