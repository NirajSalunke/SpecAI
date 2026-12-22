import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import type { ReadableStream } from "node:stream/web"
import type { Router, Request, Response, RequestHandler } from "express"
import { z } from "zod"
import { compile } from "html-to-text"
import type { createProjectInboxRepository } from "@workspace/db"
import { requestLogContext } from "@workspace/logger/express"

type Inbox = ReturnType<typeof createProjectInboxRepository>
type Actor = { workspaceId: string; membershipId: string }
type ReadHandler = (operation: string, run: (req: Request, res: Response, actor: Actor) => Promise<void>) => RequestHandler
export type InboxDependencies = { repository: Inbox; download?: ReturnType<typeof createInboxStorageReader> }

const uuid = z.uuid().transform(value => value.toLowerCase())
const cursorSchema = z.object({ receivedAt: z.iso.datetime({ offset: true }), id: uuid })
const searchQuery = z.strictObject({
  q: z.string().max(120).transform(value => value.trim().replace(/\s+/gu, " "))
    .refine(value => value.length >= 2 && !/[\u0000\uD800-\uDFFF]/u.test(value)),
})
const listQuery = z.strictObject({
  q: z.string().trim().max(120).refine(value => !/[\u0000\uD800-\uDFFF]/u.test(value)).default(""),
  limit: z.string().regex(/^(?:[1-9]|[1-4]\d|50)$/).transform(Number).optional(),
  cursor: z.string().max(200).regex(/^[A-Za-z0-9_-]+$/).optional(),
})
const partIndex = z.string().regex(/^(?:0|[1-9]\d{0,9})$/).transform(Number).pipe(z.number().max(2147483647))
const convertEmailHtml = compile({
  wordwrap: false,
  limits: { maxDepth: 50, maxChildNodes: 10_000 },
  selectors: [
    { selector: "a", options: { ignoreHref: true } },
    ...["img", "style", "script", "head", "iframe", "svg", "template"].map(selector => ({ selector, format: "skip" })),
  ],
})

function decodeCursor(value: string | undefined) {
  if (!value) return undefined
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")))
  } catch {
    return null
  }
}

export function createInboxStorageReader(origin: string, secretKey: string, request = fetch) {
  return (path: string, signal: AbortSignal) => request(
    new URL("/storage/v1/object/authenticated/inbound-email/" + path, origin),
    { headers: { apikey: secretKey, "accept-encoding": "identity" }, redirect: "error", signal },
  )
}

function attachmentDisposition(name: string | null) {
  const safeName = (name ?? "").replace(/[\p{Cc}\p{Cf}\uD800-\uDFFF\\/]/gu, "_").trim()
  const fileName = Array.from(safeName).slice(0, 160).join("") || "attachment"
  const ascii = fileName.replace(/[^a-z0-9._ -]/gi, "_")
  const encoded = encodeURIComponent(fileName).replace(/['()*]/g, char => "%" + char.charCodeAt(0).toString(16))
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`
}

const notFound = (res: Response) => { res.status(404).json({ code: "not_found" }) }

export function registerProjectInbox(router: Router, read: ReadHandler, { repository, download }: InboxDependencies) {
  router.get("/search", read("workspace.search", async (req, res, { workspaceId, membershipId }) => {
    const parsed = searchQuery.safeParse(req.query)
    if (!parsed.success) {
      res.status(400).json({ code: "invalid_search_query" })
      return
    }
    const results = await repository.search({ workspaceId, membershipId }, parsed.data.q)
    if (!results) {
      res.status(403).json({ code: "forbidden" })
      return
    }
    res.json({ results })
  }))
  router.get("/:projectId/emails", read("inbox.list", async (req, res, actor) => {
    const project = uuid.safeParse(req.params.projectId)
    if (!project.success) return notFound(res)
    const parsed = listQuery.safeParse(req.query)
    const before = decodeCursor(parsed.data?.cursor)
    if (!parsed.success || before === null) {
      res.status(400).json({ code: "invalid_inbox_query" })
      return
    }
    const limit = parsed.data.limit ?? 25
    const emails = await repository.list({ ...actor, projectId: project.data },
      { search: parsed.data.q, before, limit: limit + 1 })
    if (!emails) return notFound(res)
    const page = emails.slice(0, limit)
    const last = page.at(-1)
    const nextCursor = emails.length > limit && last
      ? Buffer.from(JSON.stringify({ receivedAt: last.receivedAt, id: last.id })).toString("base64url") : null
    res.json({ emails: page, nextCursor })
  }))

  router.get("/:projectId/emails/:emailId", read("inbox.detail", async (req, res, actor) => {
    const project = uuid.safeParse(req.params.projectId)
    const id = uuid.safeParse(req.params.emailId)
    if (!project.success || !id.success) return notFound(res)
    const email = await repository.detail({ ...actor, projectId: project.data }, id.data)
    if (!email) return notFound(res)
    const { htmlFallback, ...message } = email
    if (htmlFallback && !message.text?.trim()) message.text = convertEmailHtml(htmlFallback)
    res.set("X-Content-Type-Options", "nosniff").json({ email: message })
  }))

  router.get("/:projectId/emails/:emailId/attachments/:attachmentId/download", read("inbox.download", async (req, res, actor) => {
    const project = uuid.safeParse(req.params.projectId)
    const id = uuid.safeParse(req.params.emailId)
    const part = partIndex.safeParse(req.params.attachmentId)
    if (!project.success || !id.success || !part.success) return notFound(res)
    const file = await repository.attachment({ ...actor, projectId: project.data }, id.data, part.data)
    if (!file) return notFound(res)
    const expectedPath = `workspaces/${actor.workspaceId}/projects/${project.data}/emails/${id.data}/attachments/${part.data}`
    const unavailable = () => {
      requestLogContext(res)?.annotate({ outcome: "failed", reason: "attachment_unavailable" })
      res.status(503).json({ code: "attachment_unavailable" })
    }
    const size = Number(file.byte_size)
    if (!download || file.object_path !== expectedPath || !Number.isSafeInteger(size) || size < 0) return unavailable()
    const abort = new AbortController()
    const cancel = () => abort.abort()
    res.once("close", cancel)
    try {
      const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(60_000)])
      const upstream = await download(expectedPath, signal)
      const upstreamLength = upstream.headers.get("content-length")
      if (upstream.status !== 200 || !upstream.body || (upstreamLength !== null && Number(upstreamLength) !== size)) {
        await upstream.body?.cancel()
        return unavailable()
      }
      res.set({
        "Content-Type": "application/octet-stream",
        "Content-Length": String(size),
        "Content-Disposition": attachmentDisposition(file.file_name),
        "X-Content-Type-Options": "nosniff",
      })
      if (req.method === "HEAD") {
        await upstream.body.cancel()
        res.end()
        return
      }
      // The authorized metadata bounds the bytes even if Storage omits Content-Length.
      await pipeline(Readable.fromWeb(upstream.body as ReadableStream<Uint8Array>), async function* (source) {
        let bytes = 0
        for await (const chunk of source) {
          bytes += chunk.byteLength
          if (bytes > size) throw new Error("Attachment exceeds stored size")
          yield chunk
        }
        if (bytes !== size) throw new Error("Attachment size mismatch")
      }, res, { signal })
    } catch {
      // Never log upstream errors, which may include storage paths or credentials.
      if (!res.headersSent && !res.destroyed) {
        res.removeHeader("Content-Disposition")
        res.removeHeader("Content-Type")
        res.removeHeader("Content-Length")
        unavailable()
      } else if (!abort.signal.aborted) {
        requestLogContext(res)?.annotate({ outcome: "failed", reason: "attachment_stream_failed" })
        res.destroy()
      }
    } finally {
      res.off("close", cancel)
    }
  }))
}
