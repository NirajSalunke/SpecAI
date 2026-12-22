import { z } from "zod"
import { CaptureError } from "./resend.js"

const identity = z.object({ membershipId: z.uuid() })

export function createSenderAuthorizer(origin: string, key: string, request = fetch) {
  const endpoint = new URL("/internal/email-sender", origin)
  return async (workspaceId: string, sender: string) => {
    const response = await request(endpoint, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
      headers: { "Content-Type": "application/json", "X-Internal-Key": key },
      body: JSON.stringify({ workspaceId, sender }),
    })
    if (response.status === 403) return
    if (!response.ok) throw new CaptureError("sender_authorization_unavailable", response.status)
    const result = identity.safeParse(await response.json())
    if (!result.success) throw new CaptureError("invalid_sender_authorization")
    return result.data.membershipId
  }
}
