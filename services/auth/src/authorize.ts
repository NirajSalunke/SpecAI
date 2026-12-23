import { createClerkClient } from "@clerk/backend"
import { errorFields } from "@workspace/logger"
import { requestLogContext } from "@workspace/logger/express"
import type { RequestHandler } from "express"
import { normalizeOrgRole, parseMember, parseOrg } from "./clerk-event.js"
import { specaiExtensionOrigin } from "./env.js"

type ClerkSettings = {
  secretKey: string
  publishableKey: string
  jwtKey: string
  authorizedParties: string[]
}

export function sessionVerifier(settings: ClerkSettings) {
  const clerk = createClerkClient({
    ...settings,
    telemetry: { disabled: true },
  })
  return async (authorization: string, allowSpecaiProjectList = false) => {
    // Only forward the bearer header; cookies and caller-provided host headers have no authority.
    const request = new Request("https://auth.internal/internal/authorize", {
      headers: { authorization },
    })
    const state = await clerk.authenticateRequest(request, {
      acceptsToken: "session_token",
      jwtKey: settings.jwtKey,
      authorizedParties: settings.authorizedParties,
    })
    const claims = state.toAuth({
      treatPendingAsSignedOut: false,
    })?.sessionClaims
    if (
      !claims ||
      !claims.sid ||
      !claims.sub ||
      !claims.azp ||
      !settings.authorizedParties.includes(claims.azp) ||
      (claims.azp === specaiExtensionOrigin && !allowSpecaiProjectList)
    )
      return null
    const o = claims.o
    const org =
      o && typeof o === "object" && "id" in o && typeof o.id === "string"
        ? {
            id: o.id,
            rol: "rol" in o && typeof o.rol === "string" ? o.rol : "",
          }
        : null
    return { userId: claims.sub, pending: claims.sts === "pending", org }
  }
}

export async function lookupMembership(
  secret: string,
  orgId: string,
  userId: string
) {
  // Bound the cold-path network request while holding the org's transaction lock.
  const url = new URL(
    "https://api.clerk.com/v1/organizations/" +
      encodeURIComponent(orgId) +
      "/memberships"
  )
  url.searchParams.set("user_id", userId)
  url.searchParams.set("limit", "1")
  const response = await fetch(url, {
    headers: { Authorization: "Bearer " + secret },
    redirect: "error",
    signal: AbortSignal.timeout(3500),
  })
  if (response.status === 404) return null
  if (!response.ok) throw new Error("Clerk membership lookup unavailable")
  const result = await response.json()
  if (!Array.isArray(result?.data))
    throw new Error("Invalid membership response")
  if (!result.data.length) return null
  const member = result.data[0]
  // At equal resource timestamps an actual webhook wins over an API snapshot.
  const tieBreaker = new Date(0)
  const org = parseOrg(member.organization, tieBreaker)
  const membership = parseMember(member, tieBreaker)
  if (org.clerkOrgId !== orgId || membership.clerkUserId !== userId)
    throw new Error("Unexpected membership identity")
  return { org, membership }
}

export function authorizeHandler(
  verify: ReturnType<typeof sessionVerifier>,
  workspaceFor: (orgId: string, userId: string) => Promise<string | undefined>
): RequestHandler {
  return async (req, res) => {
    const log = requestLogContext(res)
    log?.annotate({ operation: "auth.authorize" })
    res.set("Cache-Control", "no-store")
    const authorization = req.get("Authorization") ?? ""
    const hasBearer = /^Bearer [^\s]+$/i.test(authorization)
    let reason = hasBearer ? "invalid_session" : "malformed_headers"
    let verificationError: unknown
    const session = hasBearer
      ? await verify(authorization).catch((error: unknown) => {
          reason = "session_verification_failed"
          verificationError = error
          return null
        })
      : null
    if (!session) {
      log?.annotate({ outcome: "denied", reason, ...errorFields(verificationError) })
      res.status(401).json({ code: "invalid_token" })
      return
    }
    if (session.pending || !session.org?.id?.startsWith("org_")) {
      log?.annotate({ outcome: "denied", reason: "no_active_org" })
      res.status(403).json({ code: "no_active_org" })
      return
    }
    const {
      userId: clerkUserId,
      org: { id: clerkOrgId, rol },
    } = session
    const role = typeof rol === "string" ? normalizeOrgRole(rol) : ""
    const action: unknown = req.body?.action
    // Only the verified token grants permissions. The mirrored role may be stale in either direction.
    const allowed =
      (action === "project:read" && (role === "member" || role === "admin")) ||
      (role === "admin" && (action === "project:create" || action === "project:rename" || action === "project:archive"))
    if (!allowed) {
      log?.annotate({ outcome: "denied", reason: "forbidden" })
      res.status(403).json({ code: "forbidden" })
      return
    }
    try {
      const workspaceId = await workspaceFor(clerkOrgId, clerkUserId)
      if (!workspaceId) {
        log?.annotate({ outcome: "denied", reason: "workspace_unavailable" })
        res.status(403).json({ code: "forbidden" })
        return
      }
      log?.annotate({ outcome: "allowed", workspace_id: workspaceId })
      res.json({
        allowed: true,
        actor: { clerkUserId, clerkOrgId, workspaceId, role },
      })
    } catch (error) {
      log?.annotate({ outcome: "failed", reason: "workspace_lookup_failed", ...errorFields(error) })
      res.status(503).json({ code: "authorization_unavailable" })
    }
  }
}
