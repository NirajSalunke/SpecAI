import { createHmac, randomUUID, timingSafeEqual } from "node:crypto"
import express from "express"
import { z } from "zod"
import type { ChangelogDeliveries, syncChangelog } from "@workspace/db"
import { createLogger, errorFields, type LogEvent, type LogFields, type Logger } from "@workspace/logger"
import { requestLogContext } from "@workspace/logger/express"

type SyncResult = Awaited<ReturnType<typeof syncChangelog>>
type Dependencies = {
  githubSecret: string
  repoId: string
  deliveries: ChangelogDeliveries
  enqueue: (deliveryId: string) => Promise<void>
  verifyWorker: (signature: string, body: string) => Promise<boolean>
  sync: () => Promise<SyncResult>
  publish: (revision: string) => Promise<void>
}

const deliveryId = z
  .string()
  .regex(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i)
const jobPayload = z.union([
  z.strictObject({ deliveryId }),
  z.strictObject({ reconcile: z.literal(true) }),
])
const pushPayload = z.object({
  ref: z.string(),
  deleted: z.boolean(),
  repository: z.object({
    id: z.number().int().positive(),
    full_name: z.string(),
  }),
})

function parseJson(body: string) {
  try {
    return JSON.parse(body) as unknown
  } catch {
    return undefined
  }
}

function githubSignature(
  body: Buffer,
  header: string | undefined,
  secret: string
) {
  if (!header || !/^sha256=[a-f0-9]{64}$/.test(header)) return false
  const actual = Buffer.from(header.slice(7), "hex")
  const expected = createHmac("sha256", secret).update(body).digest()
  return timingSafeEqual(actual, expected)
}

const invalidBody: express.ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error)
  res.sendStatus(error.status === 413 ? 413 : error.status === 415 ? 415 : 400)
}

export function createChangelogDeliveryRoutes(deps: Dependencies, logger: Logger = createLogger({ service: "core" })): {
  router: express.Router
  trigger: express.RequestHandler
  status: express.RequestHandler
} {
  const router = express.Router()
  let activeWebhooks = 0

  function log(res: express.Response, level: LogEvent["level"], operation: string, fields: LogFields) {
    logger.log({ event: "changelog", level, fields: { ...fields, operation, request_id: requestLogContext(res)?.requestId } })
  }

  const limitWebhooks: express.RequestHandler = (_req, res, next) => {
    if (activeWebhooks >= 8) {
      log(res, "warn", "changelog.webhook", { outcome: "rejected", reason: "too_many_active_webhooks" })
      res.sendStatus(503)
      return
    }
    activeWebhooks++
    // close fires after a completed response or an aborted connection.
    res.once("close", () => {
      activeWebhooks--
    })
    next()
  }

  async function accept(
    id: string,
    event: "push" | "manual",
    res: express.Response
  ) {
    try {
      if ((await deps.deliveries.record(id, event)) === "processed") {
        log(res, "info", "changelog.delivery", {
          delivery_id: id, event_type: event, outcome: "already_processed",
        })
        res.status(200).json({ deliveryId: id, status: "processed" })
        return
      }
      try {
        await deps.enqueue(id)
      } catch (error) {
        // Log the real enqueue error here, since it is replaced below.
        log(res, "warn", "changelog.enqueue", {
          delivery_id: id, outcome: "failed", reason: "enqueue_failed", ...errorFields(error),
        })
        await deps.deliveries.fail(id, "QUEUE_UNAVAILABLE")
        throw new Error("QUEUE_UNAVAILABLE")
      }
      log(res, "info", "changelog.delivery", { delivery_id: id, event_type: event, outcome: "queued" })
      res.status(202).json({ deliveryId: id, status: "queued" })
    } catch (error) {
      log(res, "warn", "changelog.delivery", {
        delivery_id: id, outcome: "failed", reason: "queue_unavailable", ...errorFields(error),
      })
      res.sendStatus(503)
    }
  }

  router.post(
    "/webhooks/github",
    limitWebhooks,
    express.raw({ type: "application/json", limit: "1mb", inflate: false }),
    async (req: express.Request, res: express.Response) => {
      if (!Buffer.isBuffer(req.body)) {
        res.sendStatus(415)
        return
      }
      if (
        !githubSignature(
          req.body,
          req.get("X-Hub-Signature-256"),
          deps.githubSecret
        )
      ) {
        requestLogContext(res)?.annotate({ operation: "changelog.webhook", outcome: "rejected", reason: "bad_signature" })
        res.sendStatus(401)
        return
      }
      const event = req.get("X-GitHub-Event")
      if (event === "ping") {
        res.sendStatus(200)
        return
      }
      if (event !== "push") {
        res.sendStatus(204)
        return
      }

      const id = deliveryId.safeParse(
        req.get("X-GitHub-Delivery")?.toLowerCase()
      )
      const payload = pushPayload.safeParse(
        parseJson(req.body.toString("utf8"))
      )
      if (!id.success || !payload.success) {
        log(res, "warn", "changelog.webhook", {
          outcome: "rejected", reason: id.success ? "invalid_payload" : "invalid_delivery_id",
        })
        res.sendStatus(400)
        return
      }

      const { repository, ref, deleted } = payload.data
      if (
        String(repository.id) !== deps.repoId ||
        repository.full_name.toLowerCase() !== "nirajsalunke/specai" ||
        ref !== "refs/heads/main" ||
        deleted
      ) {
        // Normal for pushes to other branches, so no log here.
        res.sendStatus(204)
        return
      }
      await accept(id.data, "push", res)
    },
    invalidBody
  )

  router.post(
    "/internal/changelog/worker",
    express.raw({ type: "application/json", limit: "1kb", inflate: false }),
    async (req: express.Request, res: express.Response) => {
      if (!Buffer.isBuffer(req.body)) {
        res.sendStatus(415)
        return
      }
      const body = req.body.toString("utf8")
      const signature = req.get("Upstash-Signature")
      if (
        !signature ||
        !(await deps.verifyWorker(signature, body).catch(() => false))
      ) {
        requestLogContext(res)?.annotate({ operation: "changelog.worker", outcome: "rejected", reason: "bad_signature" })
        res.sendStatus(401)
        return
      }
      const job = jobPayload.safeParse(parseJson(body))
      if (!job.success) {
        log(res, "warn", "changelog.worker", { outcome: "rejected", reason: "invalid_job_payload" })
        res.sendStatus(400)
        return
      }

      const id = "deliveryId" in job.data ? job.data.deliveryId : null
      const startedAt = Date.now()
      // Tracks which stage we are in, so a failure says where it happened.
      let step = "status"
      log(res, "info", "changelog.worker", { delivery_id: id ?? undefined, outcome: "started" })

      try {
        const status =
          id === null ? "scheduled" : await deps.deliveries.status(id)
        if (!status || status === "processed") {
          log(res, "info", "changelog.worker", {
            delivery_id: id ?? undefined, outcome: "skipped", reason: status ?? "unknown",
          })
          res.sendStatus(204)
          return
        }

        step = "sync"
        const result = await deps.sync()
        log(res, "info", "changelog.sync", {
          delivery_id: id ?? undefined,
          outcome: result.status,
          revision: result.status === "busy" ? undefined : result.revision,
          cache_revision:
            result.status === "busy" ? undefined : result.cacheRevision,
          duration_ms: Date.now() - startedAt,
        })
        if (result.status === "busy") {
          res.sendStatus(503)
          return
        }

        step = "publish"
        // cacheRevision can be empty on a first sync; treat that as 0.
        if (BigInt(result.revision) > BigInt(result.cacheRevision ?? 0))
          await deps.publish(result.revision)

        step = "complete"
        await deps.deliveries.complete(id, result.revision)
        log(res, "info", "changelog.worker", {
          delivery_id: id ?? undefined,
          outcome: "completed",
          revision: result.revision,
          imported_count: result.imported,
          duration_ms: Date.now() - startedAt,
        })
        res.sendStatus(204)
      } catch (error) {
        if (id !== null)
          await deps.deliveries.fail(id, "WORKER_FAILED").catch(() => undefined)
        log(res, "warn", "changelog.worker", {
          delivery_id: id ?? undefined,
          event_type: id === null ? "scheduled" : "delivery",
          outcome: "retry",
          reason: `${step}_failed`,
          duration_ms: Date.now() - startedAt,
          ...errorFields(error),
        })
        res.sendStatus(503)
      }
    },
    invalidBody
  )

  const trigger: express.RequestHandler = async (_req, res) => {
    await accept(randomUUID(), "manual", res)
  }
  const status: express.RequestHandler = async (_req, res) => {
    res.set("Cache-Control", "private, no-store")
    try {
      res.json(await deps.deliveries.summary())
    } catch (error) {
      log(res, "warn", "changelog.status", { outcome: "failed", reason: "status_unavailable", ...errorFields(error) })
      res.status(503).json({ error: "CHANGELOG_STATUS_UNAVAILABLE" })
    }
  }
  return { router, trigger, status }
}
