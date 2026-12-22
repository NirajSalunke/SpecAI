import express from "express"
import { createLogger, type Logger } from "@workspace/logger"
import { requestLogContext, requestLogging } from "@workspace/logger/express"
import { Webhook } from "svix"
import {
  CaptureError,
  receivedEvent,
  type createResendCapture,
} from "./resend.js"

export function createApp(
  logger: Logger = createLogger({ service: "ingestion" }),
  resend?: {
    signingSecret: string
    capture: ReturnType<typeof createResendCapture>
  }
): express.Express {
  const app = express()
  app.disable("x-powered-by")
  app.use(requestLogging(logger, { externalPaths: ["/webhooks/resend"] }))
  app.get("/health", (_req, res) => {
    res.json({ status: "ok" })
  })

  if (resend) {
    const verifier = new Webhook(resend.signingSecret)
    app.post(
      "/webhooks/resend",
      express.raw({ type: "application/json", limit: "256kb", inflate: false }),
      async (req, res) => {
        const log = requestLogContext(res)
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

        log?.annotate({
          operation: "ingestion.resend_webhook",
          delivery_id: id,
        })
        if (
          !payload ||
          typeof payload !== "object" ||
          !("type" in payload) ||
          typeof payload.type !== "string"
        ) {
          res.sendStatus(400)
          return
        }
        if (payload.type !== "email.received") {
          res.sendStatus(200)
          return
        }
        const event = receivedEvent.safeParse(payload)
        if (!event.success) {
          res.sendStatus(400)
          return
        }

        try {
          const outcome = await resend.capture(event.data)
          log?.annotate({ outcome })
          res.sendStatus(200)
        } catch (error) {
          // Provider errors can contain signed download URLs. Log only safe failure codes.
          log?.annotate({
            outcome: "failed",
            reason:
              error instanceof CaptureError ? error.reason : "capture_failed",
            error_status:
              error instanceof CaptureError ? error.status : undefined,
          })
          res.sendStatus(503)
        }
      }
    )
  }
  return app
}
