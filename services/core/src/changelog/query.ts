import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import { z } from "zod"
import type { ChangelogReadQuery } from "@workspace/db/contracts/changelog"

const querySchema = z
  .strictObject({
    q: z.string().trim().min(1).max(100).optional(),
    type: z
      .enum([
        "feat",
        "fix",
        "docs",
        "style",
        "refactor",
        "perf",
        "test",
        "build",
        "ci",
        "chore",
        "revert",
        "other",
      ])
      .optional(),
    scope: z.string().trim().min(1).max(128).optional(),
    author: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]{0,38}$/i)
      .transform((value) => value.toLowerCase())
      .optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    cursor: z.string().max(512).optional(),
    limit: z
      .string()
      .regex(/^(?:[1-9]|[1-4][0-9]|50)$/)
      .transform(Number)
      .optional(),
  })
  .refine(({ from, to }) => !from || !to || from <= to)
  .refine((value) =>
    [value.q, value.scope].every((text) => !text?.includes("\0"))
  )

const anchor = z.object({
  committedAt: z.string().max(64),
  sha: z.string().regex(/^[a-f0-9]{40}$/),
})
type Anchor = NonNullable<ChangelogReadQuery["after"]>

export function createChangelogQueryCodec(secret: string, source: string) {
  function signature(body: string) {
    return createHmac("sha256", secret)
      .update(source + "\n" + body)
      .digest()
  }

  function encode({ committedAt, sha }: Anchor, hash: string) {
    const body = Buffer.from(
      JSON.stringify({ after: { committedAt, sha }, hash })
    ).toString("base64url")
    return body + "." + signature(body).toString("base64url")
  }

  function decode(cursor: string, hash: string) {
    const match = /^([\w-]+)\.([\w-]{43})$/.exec(cursor)
    if (!match?.[1] || !match[2]) return undefined
    const supplied = Buffer.from(match[2], "base64url")
    if (
      supplied.length !== 32 ||
      !timingSafeEqual(supplied, signature(match[1]))
    )
      return undefined
    const decoded = z
      .object({ after: anchor, hash: z.literal(hash) })
      .safeParse(
        JSON.parse(Buffer.from(match[1], "base64url").toString("utf8"))
      )
    return decoded.success ? decoded.data.after : undefined
  }

  return {
    encode,
    parse(input: unknown) {
      const parsed = querySchema.safeParse(input)
      if (!parsed.success) return undefined
      const {
        cursor,
        limit = 20,
        q,
        type,
        scope,
        author,
        from,
        to,
      } = parsed.data
      const filters = {
        q: q?.replace(/\s+/g, " "),
        type,
        scope,
        author,
        from,
        to,
      }
      const hash = createHash("sha256")
        .update(JSON.stringify(filters))
        .digest("hex")
      const after = cursor ? decode(cursor, hash) : undefined
      if (cursor !== undefined && !after) return undefined
      const query: ChangelogReadQuery = { ...filters, limit, after }
      const cacheable =
        !q && !scope && !author && !from && !to && !after && limit === 20
      return {
        query,
        hash,
        cacheable,
        cacheKey: signature(hash).toString("hex"),
      }
    },
  }
}
