import { createHash, timingSafeEqual } from "node:crypto"
import { revalidateTag } from "next/cache"

export const runtime = "nodejs"

function digest(value: string) {
  return createHash("sha256").update(value).digest()
}

export async function POST(request: Request) {
  const secret = process.env.CHANGELOG_REVALIDATE_SECRET
  if (!secret || !/^\S{32,}$/.test(secret)) {
    return Response.json({ error: "REVALIDATION_UNAVAILABLE" }, { status: 503 })
  }
  const authorization = request.headers.get("Authorization")
  if (!authorization || !timingSafeEqual(digest(authorization), digest(`Bearer ${secret}`))) {
    return Response.json({ error: "UNAUTHORIZED" }, { status: 401 })
  }

  // A retry has no durable signal distinguishing a rewrite from an append.
  revalidateTag("changelog", { expire: 0 })
  return Response.json({ revalidated: true }, { headers: { "Cache-Control": "no-store" } })
}
