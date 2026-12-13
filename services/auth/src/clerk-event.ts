import type { OrgSnapshot, UserChange, WorkspaceChange } from "@workspace/db"

function requiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error("Missing " + field)
  return value.trim()
}

function identifier(value: unknown, field: string) {
  const id = requiredText(value, field)
  if (!/^[\w-]+$/u.test(id)) throw new Error("Invalid " + field)
  return id
}

function orgId(value: unknown): string {
  const id = identifier(value, "org ID")
  if (!id.startsWith("org_") || id.length === 4) throw new Error("Invalid org ID")
  return id
}

export function parseOrg(data: Record<string, unknown>, eventAt: Date): OrgSnapshot {
  const slug = nullableText(data.slug)?.trim() || null
  if (slug && /\s/u.test(slug)) throw new Error("Invalid org slug")
  return {
    clerkOrgId: orgId(data.id),
    name: requiredText(data.name, "org name"),
    slug,
    imageUrl: nullableText(data.image_url)?.trim() || null,
    createdByClerkUserId: data.created_by == null ? null : identifier(data.created_by, "creator user ID"),
    clerkUpdatedAt: instant(data.updated_at),
    clerkEventAt: eventAt,
  }
}

export function normalizeOrgRole(role: string) {
  return role.trim().replace(/^org:/, "").trim()
}

export function parseWorkspaceEvent(svixId: string, payload: unknown): WorkspaceChange | null {
  if (!isRecord(payload)) return null
  const { type: eventType, data } = payload
  switch (eventType) {
    case "organization.created":
    case "organization.updated":
    case "organization.deleted": {
      if (!isRecord(data)) throw new Error("Missing org data")
      const clerkOrgId = orgId(data.id)
      const eventAt = instant(payload.timestamp)
      const delivery = { svixId, clerkOrgId, clerkSubjectId: clerkOrgId, eventAt }
      if (eventType === "organization.deleted") return { ...delivery, eventType }
      return { ...delivery, eventType, org: parseOrg(data, eventAt) }
    }
    case "organizationMembership.created":
    case "organizationMembership.updated":
    case "organizationMembership.deleted": {
      if (!isRecord(data) || !isRecord(data.organization)) throw new Error("Missing membership data")
      const eventAt = instant(payload.timestamp)
      const clerkOrgId = orgId(data.organization.id)
      const clerkSubjectId = identifier(data.id, "membership ID")
      const delivery = { svixId, clerkOrgId, clerkSubjectId, eventAt }
      if (eventType === "organizationMembership.deleted") return { ...delivery, eventType }
      return {
        ...delivery,
        eventType,
        org: parseOrg(data.organization, eventAt),
        membership: parseMember(data, eventAt),
      }
    }
    default:
      return null
  }
}

export function parseMember(data: Record<string, unknown>, eventAt: Date) {
  if (!isRecord(data.public_user_data)) throw new Error("Missing member data")
  return {
    clerkMembershipId: identifier(data.id, "membership ID"),
    clerkUserId: identifier(data.public_user_data.user_id, "member user ID"),
    role: requiredText(normalizeOrgRole(requiredText(data.role, "role")), "normalized role"),
    clerkUpdatedAt: instant(data.updated_at),
    clerkEventAt: eventAt,
  }
}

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
