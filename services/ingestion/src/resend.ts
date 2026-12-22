import { z } from "zod"
import type {
  createEmailIngestionRepository,
  InboundEmailMetadata,
} from "@workspace/db"

export const receivedEvent = z.object({
  type: z.literal("email.received"),
  data: z.object({ email_id: z.uuid(), to: z.array(z.string()) }),
})

const attachmentId = z.object({ id: z.uuid() })
const attachmentList = z.object({
  has_more: z.boolean(),
  data: z.array(
    attachmentId.extend({
      filename: z.string().nullish(),
      content_type: z.string().nullish(),
      content_id: z.string().nullish(),
      content_disposition: z.string().nullish(),
      size: z.number().int().nonnegative(),
      download_url: z.url(),
    })
  ),
})

const receivedEmail = z.object({
  id: z.uuid(),
  to: z.array(z.string()),
  from: z.string(),
  authentication: z.object({ dmarc: z.string().optional() }).nullish(),
  subject: z.string().nullish(),
  message_id: z.string().nullish(),
  cc: z.array(z.string()).optional(),
  bcc: z.array(z.string()).optional(),
  reply_to: z.array(z.string()).optional(),
  headers: z.record(z.string(), z.string()).nullish(),
  text: z.string().nullish(),
  html: z.string().nullish(),
  raw: z.object({ download_url: z.url() }),
  attachments: z.array(attachmentId),
})

const maxDownloadBytes = 50 * 1024 * 1024
const intakeDomain = "inbox-specai.runs-on.dev"

function intakeRecipient(to: string[]) {
  const recipients = [
    ...new Set(to.map((address) => address.trim().toLowerCase())),
  ]
  const [recipient] = recipients
  if (recipients.length === 1 && recipient?.endsWith(`@${intakeDomain}`))
    return recipient
}

export class CaptureError extends Error {
  constructor(
    readonly reason: string,
    readonly status?: number
  ) {
    super(reason)
  }
}

export function createResendCapture(
  repository: ReturnType<typeof createEmailIngestionRepository>,
  config: { apiKey: string; storageUrl: string; storageKey: string },
  authorizeSender: (workspaceId: string, sender: string) => Promise<string | undefined>,
  request = fetch
) {
  const storageHeaders: Record<string, string> = { apikey: config.storageKey }
  if (!config.storageKey.startsWith("sb_secret_")) {
    storageHeaders.Authorization = `Bearer ${config.storageKey}`
  }

  return async (event: z.infer<typeof receivedEvent>) => {
    const recipient = intakeRecipient(event.data.to)
    if (!recipient) return "unroutable_recipient"

    const deliveryId = event.data.email_id
    const destination = await repository.resolveAlias(recipient)
    if (!destination) return "inactive_alias"

    const signal = AbortSignal.timeout(25_000)
    const emailUrl = `https://api.resend.com/emails/receiving/${deliveryId}`
    async function resendJson(url: string): Promise<unknown> {
      const response = await request(url, {
        headers: { Authorization: `Bearer ${config.apiKey}` },
        redirect: "error",
        signal,
      })
      if (!response.ok)
        throw new CaptureError("resend_api_failed", response.status)
      return response.json()
    }

    async function download(url: string, expectedSize?: number) {
      if (new URL(url).protocol !== "https:")
        throw new CaptureError("invalid_download_url")
      const response = await request(url, { redirect: "error", signal })
      if (!response.ok || !response.body)
        throw new CaptureError("download_failed", response.status)
      const reader = response.body.getReader()
      const limit = Math.min(expectedSize ?? maxDownloadBytes, maxDownloadBytes)
      const chunks: Uint8Array<ArrayBuffer>[] = []
      let bytes = 0
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        bytes += value.byteLength
        if (bytes > limit) {
          await reader.cancel()
          throw new CaptureError("download_too_large")
        }
        chunks.push(value)
      }
      if (expectedSize !== undefined && bytes !== expectedSize)
        throw new CaptureError("download_size_mismatch")
      if (expectedSize === undefined && bytes === 0)
        throw new CaptureError("empty_original")
      return new Blob(chunks)
    }

    async function upload(path: string, body: Blob, contentType: string) {
      const response = await request(
        new URL(`/storage/v1/object/inbound-email/${path}`, config.storageUrl),
        {
          method: "POST",
          body,
          redirect: "error",
          signal,
          headers: {
            ...storageHeaders,
            "Content-Type": contentType,
            "x-upsert": "true",
          },
        }
      )
      if (!response.ok)
        throw new CaptureError("storage_upload_failed", response.status)
      await response.body?.cancel()
    }

    const email = receivedEmail.parse(
      await resendJson(`${emailUrl}?html_format=cid`)
    )
    if (email.id !== deliveryId || intakeRecipient(email.to) !== recipient) {
      throw new CaptureError("recipient_mismatch")
    }

    // Consult Resend's receiver verdict. Message headers are supplied by the sender.
    const sender = z.email().safeParse(email.from.trim().toLowerCase())
    if (!sender.success || email.authentication?.dmarc !== "pass") return "sender_unverified"
    const membershipId = await authorizeSender(destination.workspaceId, sender.data)
    if (!membershipId) return "sender_not_allowed"
    const receipt = await repository.claim(recipient, "resend", deliveryId, membershipId)
    if (!receipt) return "sender_not_allowed"
    if (receipt.status === "complete") return "duplicate"

    // Use the full email's attachment order to keep object paths stable across webhook replays.
    const attachments = new Map<
      string,
      z.infer<typeof attachmentList>["data"][number]
    >()
    const expectedIds = new Set(email.attachments.map((part) => part.id))
    let after: string | undefined
    while (expectedIds.size > attachments.size) {
      const query = new URLSearchParams({ limit: "100" })
      if (after) query.set("after", after)
      const page = attachmentList.parse(
        await resendJson(`${emailUrl}/attachments?${query}`)
      )
      for (const part of page.data) {
        if (!expectedIds.has(part.id) || attachments.has(part.id))
          throw new CaptureError("attachment_list_mismatch")
        attachments.set(part.id, part)
      }
      after = page.data.at(-1)?.id
      if (!page.has_more) break
      if (!after || attachments.size === expectedIds.size)
        throw new CaptureError("attachment_list_mismatch")
    }
    if (attachments.size !== email.attachments.length)
      throw new CaptureError("attachment_list_mismatch")

    await upload(
      `${receipt.objectPrefix}/original.eml`,
      await download(email.raw.download_url),
      "message/rfc822"
    )
    const parts = []
    for (const [partIndex, { id }] of email.attachments.entries()) {
      const part = attachments.get(id)!
      const contentType =
        part.content_type?.trim() || "application/octet-stream"
      const body = await download(part.download_url, part.size)
      // Attachments are untrusted. Store them as binary and retain their declared type in Postgres.
      await upload(
        `${receipt.objectPrefix}/attachments/${partIndex}`,
        body,
        "application/octet-stream"
      )
      parts.push({
        partIndex,
        fileName: part.filename ?? undefined,
        contentType,
        byteSize: body.size,
        contentId: part.content_id ?? undefined,
        disposition: part.content_disposition ?? undefined,
      })
    }

    const metadata = {
      subject: email.subject ?? undefined,
      messageId: email.message_id ?? undefined,
      from: [email.from],
      to: email.to,
      cc: email.cc,
      bcc: email.bcc,
      replyTo: email.reply_to,
      headers: email.headers ?? undefined,
      text: email.text ?? undefined,
      html: email.html ?? undefined,
    } satisfies InboundEmailMetadata & {
      bcc?: string[]
      headers?: Record<string, string>
    }
    const completed = await repository.complete(
      recipient,
      receipt.emailId,
      membershipId,
      metadata,
      parts
    )
    return completed ? "captured" : "completion_denied"
  }
}
