import { clerkClient } from "@clerk/nextjs/server"
import { listExtensionProjects } from "@/app/workspace/projects-check"

const extensionOrigin = "chrome-extension://cpkkobiohemijeadfmkpjclnhfaehhob"
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" }
const failure = (status: number, code: string) => Response.json({ code }, { status, headers })

export async function GET(request: Request) {
  const authorization = request.headers.get("authorization")
  if (!authorization || !/^Bearer \S+$/i.test(authorization)) return failure(401, "invalid_token")

  try {
    const clerk = await clerkClient()
    const state = await clerk.authenticateRequest(new Request(request.url, { headers: { authorization } }), {
      acceptsToken: "session_token",
      authorizedParties: [extensionOrigin],
    })
    const session = state.toAuth({ treatPendingAsSignedOut: false })
    if (!session?.userId || session.sessionClaims?.azp !== extensionOrigin) return failure(401, "invalid_token")
    if (!session.orgId || session.sessionClaims.sts === "pending") return failure(403, "no_active_org")

    const result = await listExtensionProjects(session.userId, session.orgId, authorization.slice(7), request.signal)
    return "projects" in result
      ? Response.json({ organizationId: session.orgId, projects: result.projects }, { headers })
      : failure(result.status, result.code)
  } catch {
    return failure(503, "unavailable")
  }
}
