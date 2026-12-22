import type { RequestHandler } from "express"
import type { createRbacRepository } from "@workspace/db"
import type { lookupMembership } from "./authorize.js"

type Directory = Pick<ReturnType<typeof createRbacRepository>, "clerkOrganization" | "membership">
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
type ClerkEmail = { email_address?: unknown; verification?: { status?: unknown } } | null

export function lookupVerifiedSender(secret: string, request = fetch) {
  return async (email: string) => {
    const url = new URL("https://api.clerk.com/v1/users")
    url.search = new URLSearchParams({ email_address: email, limit: "2" }).toString()
    const response = await request(url, {
      headers: { Authorization: "Bearer " + secret },
      redirect: "error", signal: AbortSignal.timeout(3500),
    })
    if (!response.ok) throw new Error("Clerk user lookup unavailable")
    const users: unknown = await response.json()
    if (!Array.isArray(users)) throw new Error("Invalid Clerk user response")
    if (users.length !== 1) return
    const [user] = users
    if (typeof user?.id !== "string" || !user.id.startsWith("user_") ||
      !Array.isArray(user.email_addresses)) throw new Error("Invalid Clerk user")
    if (user.banned || user.locked) return
    if (!user.email_addresses.some((address: ClerkEmail) => typeof address?.email_address === "string" &&
      address.email_address.toLowerCase() === email && address.verification?.status === "verified")) return
    return user.id as string
  }
}

export function emailSenderHandler(
  directory: Directory, findSender: ReturnType<typeof lookupVerifiedSender>,
  lookup: (orgId: string, userId: string) => ReturnType<typeof lookupMembership>,
): RequestHandler {
  return async (req, res) => {
    res.set("Cache-Control", "private, no-store")
    const { workspaceId, sender } = req.body ?? {}
    if (typeof workspaceId !== "string" || !uuid.test(workspaceId) ||
      typeof sender !== "string" || sender.length > 254 || !/^[^\s<>@,]+@[^\s<>@,]+$/.test(sender)) {
      res.status(400).json({ code: "invalid_sender_request" })
      return
    }
    try {
      const orgId = await directory.clerkOrganization(workspaceId)
      const userId = orgId && await findSender(sender.toLowerCase())
      const mirrored = orgId && userId ? await directory.membership(orgId, userId) : undefined
      const live = mirrored && orgId && userId ? await lookup(orgId, userId) : undefined
      if (!mirrored || mirrored.workspaceId !== workspaceId ||
        live?.membership.clerkMembershipId !== mirrored.clerkMembershipId) {
        res.status(403).json({ code: "sender_not_allowed" })
        return
      }
      res.json({ membershipId: mirrored.membershipId })
    } catch {
      res.status(503).json({ code: "authorization_unavailable" })
    }
  }
}
