import { createHmac, randomUUID, timingSafeEqual } from "node:crypto"
import express from "express"
import { z } from "zod"
import type { ChangelogDeliveries, syncChangelog } from "@workspace/db"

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

// Turns anything thrown into a loggable object (Error fields don't
// serialize on their own, which is why errors looked empty before).
function errorInfo(error: unknown) {
  return error instanceof Error
    ? { name: error.name, message: error.message, stack: error.stack }
    : { message: String(error) }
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

export function createChangelogDeliveryRoutes(deps: Dependencies): {
  router: express.Router
  trigger: express.RequestHandler
  status: express.RequestHandler
} {
  const router = express.Router()
  let activeWebhooks = 0

  const limitWebhooks: express.RequestHandler = (_req, res, next) => {
    if (activeWebhooks >= 8) {
      console.warn("Changelog webhook rejected: too many active webhooks")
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
        console.info("Changelog delivery already processed", {
          deliveryId: id,
          event,
        })
        res.status(200).json({ deliveryId: id, status: "processed" })
        return
      }
      try {
        await deps.enqueue(id)
      } catch (error) {
        // Log the real enqueue error here, since it is replaced below.
        console.warn("Changelog enqueue failed", {
          deliveryId: id,
          error: errorInfo(error),
        })
        await deps.deliveries.fail(id, "QUEUE_UNAVAILABLE")
        throw new Error("QUEUE_UNAVAILABLE")
      }
      console.info("Changelog delivery queued", { deliveryId: id, event })
      res.status(202).json({ deliveryId: id, status: "queued" })
    } catch (error) {
      console.warn("Changelog delivery could not be queued", {
        deliveryId: id,
        error: errorInfo(error),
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
        console.warn("Changelog webhook rejected: bad signature")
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
        console.warn("Changelog webhook rejected: invalid payload", {
          validId: id.success,
          validPayload: payload.success,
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
        console.warn("Changelog worker rejected: bad signature")
        res.sendStatus(401)
        return
      }
      const job = jobPayload.safeParse(parseJson(body))
      if (!job.success) {
        console.warn("Changelog worker rejected: invalid job payload")
        res.sendStatus(400)
        return
      }

      const id = "deliveryId" in job.data ? job.data.deliveryId : null
      const startedAt = Date.now()
      // Tracks which stage we are in, so a failure says where it happened.
      let step = "status"
      console.info("Changelog worker started", { deliveryId: id })

      try {
        const status =
          id === null ? "scheduled" : await deps.deliveries.status(id)
        if (!status || status === "processed") {
          console.info("Changelog worker skipped", {
            deliveryId: id,
            status: status ?? "unknown",
          })
          res.sendStatus(204)
          return
        }

        step = "sync"
        const result = await deps.sync()
        console.info("Changelog sync finished", {
          deliveryId: id,
          status: result.status,
          revision: result.status === "busy" ? undefined : result.revision,
          cacheRevision:
            result.status === "busy" ? undefined : result.cacheRevision,
          ms: Date.now() - startedAt,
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
        console.info("Changelog worker completed", {
          deliveryId: id,
          revision: result.revision,
          imported: result.imported,
          ms: Date.now() - startedAt,
        })
        res.sendStatus(204)
      } catch (error) {
        if (id !== null)
          await deps.deliveries.fail(id, "WORKER_FAILED").catch(() => undefined)
        console.warn("Changelog worker will retry", {
          deliveryId: id,
          scheduled: id === null,
          step,
          ms: Date.now() - startedAt,
          error: errorInfo(error),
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
      console.warn("Changelog status unavailable", { error: errorInfo(error) })
      res.status(503).json({ error: "CHANGELOG_STATUS_UNAVAILABLE" })
    }
  }
  return { router, trigger, status }
}
