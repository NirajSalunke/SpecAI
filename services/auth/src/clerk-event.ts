import type { UserChange } from "@workspace/db"

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function instant(value: unknown): Date {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw new Error("Invalid timestamp")
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) throw new Error("Invalid timestamp")
  return date
}

function nullableText(value: unknown): string | null {
  if (value == null) return null
  if (typeof value !== "string") throw new Error("Invalid profile field")
  return value
}

export function parseClerkEvent(
  svixId: string,
  payload: unknown
): UserChange | null {
  if (!isRecord(payload) || typeof payload.type !== "string")
    throw new Error("Missing event type")
  const eventType = payload.type
  if (
    eventType !== "user.created" &&
    eventType !== "user.updated" &&
    eventType !== "user.deleted"
  )
    return null
  const data = payload.data
  if (!isRecord(data) || typeof data.id !== "string" || !data.id)
    throw new Error("Missing user ID")
  const delivery = {
    svixId,
    clerkUserId: data.id,
    eventAt: instant(payload.timestamp),
  }
  if (eventType === "user.deleted") return { ...delivery, eventType }

  const addresses: unknown[] = Array.isArray(data.email_addresses)
    ? data.email_addresses
    : []
  const primary = addresses.find(
    (entry) => isRecord(entry) && entry.id === data.primary_email_address_id
  )
  if (
    typeof data.primary_email_address_id !== "string" ||
    !isRecord(primary) ||
    typeof primary.email_address !== "string" ||
    !primary.email_address.trim()
  ) {
    throw new Error("Missing primary email")
  }
  return {
    ...delivery,
    eventType,
    profile: {
      email: primary.email_address,
      firstName: nullableText(data.first_name),
      lastName: nullableText(data.last_name),
      username: nullableText(data.username),
      imageUrl: nullableText(data.image_url),
      clerkUpdatedAt: instant(data.updated_at),
      lastSignInAt:
        data.last_sign_in_at == null ? null : instant(data.last_sign_in_at),
    },
  }
}
