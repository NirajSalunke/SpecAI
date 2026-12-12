import { createHash, timingSafeEqual } from "node:crypto"
import express from "express"
import { Webhook } from "svix"
import { parseClerkEvent, parseWorkspaceEvent } from "./clerk-event.js"
import type { UserChange, WorkspaceChange } from "@workspace/db"

export function createApp(
  signingSecret: string,
  internalKey: string,
  sync: (change: UserChange) => Promise<void>,
  syncWorkspace: (change: WorkspaceChange) => Promise<void>,
  authorize: express.RequestHandler,
): express.Express {
  const app = express()
  const verifier = new Webhook(signingSecret)
  app.disable("x-powered-by")
  app.get("/health", (_req, res) => {
    res.json({ status: "ok" })
  })

  // Clerk reaches this public route directly. Svix signs the original body bytes.
  app.post(
    "/webhooks/clerk",
    express.raw({ type: "application/json", limit: "256kb", inflate: false }),
    async (req, res) => {
      const id = req.get("svix-id")
      const timestamp = req.get("svix-timestamp")
      const signature = req.get("svix-signature")
      if (!id || !timestamp || !signature || !Buffer.isBuffer(req.body)) {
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
        res.sendStatus(400)
        return
      }
      try {
        const workspaceChange = parseWorkspaceEvent(id, payload)
        if (workspaceChange) await syncWorkspace(workspaceChange)
        else {
          const change = parseClerkEvent(id, payload)
          if (change) await sync(change)
        }
        res.sendStatus(200)
      } catch {
        console.error("Clerk webhook sync failed", { deliveryId: id })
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
      res.sendStatus(401)
      return
    }
    next()
  })
  app.post("/internal/authorize", express.json({ limit: "4kb" }), authorize)
  return app
}
