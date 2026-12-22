export function inboxPath(projectId: string, { emailId, q, cursor }: {
  emailId?: string
  q?: string
  cursor?: string
} = {}) {
  const path = `/workspace/${encodeURIComponent(projectId)}/inbox${emailId ? "/" + encodeURIComponent(emailId) : ""}`
  const query = new URLSearchParams()
  if (q) query.set("q", q)
  if (cursor) query.set("cursor", cursor)
  const suffix = query.toString()
  return suffix ? path + "?" + suffix : path
}

export function inboxSearch(value: string | string[] | undefined) {
  return typeof value === "string" ? value.replace(/[\u0000\uD800-\uDFFF]/gu, "").trim().slice(0, 120)
    .replace(/[\uD800-\uDFFF]/gu, "") : ""
}
