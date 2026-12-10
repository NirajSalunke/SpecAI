const types = [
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
] as const
type CommitType = (typeof types)[number]

const conventional = /^([a-z][a-z0-9_-]*)(?:\(([^()]+)\))?(!)?:\s*(.*)$/i
const email = /\b[\w.%+-]+@[\w.-]+\.[a-z]{2,}\b/i
const token =
  /\b(?:gh[pousr]_[\w]{16,}|github_pat_[\w]{16,}|sk-(?:proj-)?[\w-]{16,}|AKIA[A-Z0-9]{16})\b|-----BEGIN [A-Z ]*PRIVATE KEY-----/i
const secretAssignment =
  /\b(?:password|api[_-]?key|secret|token)\s*[:=]\s*["']?[\w+/-]{12,}/i

function safeHttpsUrl(input: unknown) {
  if (typeof input !== "string") return null
  const url = URL.canParse(input) ? new URL(input) : null
  return url?.protocol === "https:" && !url.username && !url.password
    ? url.href
    : null
}

function includesSensitiveText(message: string) {
  if (
    email.test(message) ||
    token.test(message) ||
    secretAssignment.test(message)
  )
    return true

  for (const match of message.matchAll(
    /\b(?:https?|ssh|postgres(?:ql)?):\/\/[^\s<>"']+/gi
  )) {
    const candidate = match[0]
    if (!URL.canParse(candidate)) continue
    const url = new URL(candidate)
    const host = url.hostname.toLowerCase().replace(/\.$/, "")
    if (
      url.username ||
      url.password ||
      /(?:^|\.)(?:localhost|local|internal|lan|corp)$/.test(host) ||
      !host.includes(".") ||
      /^(?:10\.|127\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(
        host
      )
    ) {
      return true
    }
    for (const [key, value] of url.searchParams) {
      if (
        value &&
        /^(?:token|secret|password|key|api[_-]?key|signature)$/i.test(key)
      )
        return true
    }
  }
  return false
}

function truncate(value: string, max: number) {
  return Array.from(value).slice(0, max).join("").trimEnd()
}

export function curateCommitFields(input: {
  message: unknown
  parentCount?: number
  isBot?: boolean
  htmlUrl?: unknown
  authorAvatarUrl?: unknown
}) {
  // PostgreSQL text rejects NUL. Replace unpaired UTF-16 code units before encoding.
  const message =
    typeof input.message === "string"
      ? input.message
          .replace(/\r\n?/g, "\n")
          .replaceAll("\0", "\uFFFD")
          .replace(/[\uD800-\uDFFF]/gu, "\uFFFD")
      : ""
  const [firstLine = "", ...lines] = message.split("\n")
  const summary = firstLine.trim()
  const convention = conventional.exec(summary)
  const rawType = convention?.[1]?.toLowerCase()
  const type: CommitType = types.find((known) => known === rawType) ?? "other"
  const title = (convention?.[4] ?? summary).replace(/\s+\(#\d+\)$/, "").trim()
  const bodySource = lines
    .join("\n")
    .replace(/^[ \t]*(?:Signed-off-by|Co-authored-by):.*(?:\n|$)/gim, "")
  const hiddenReason = includesSensitiveText(summary + "\n" + bodySource)
    ? "sensitive_text"
    : !title
      ? "empty_summary"
      : (input.parentCount ?? 0) > 1
        ? "merge_commit"
        : input.isBot
          ? "bot"
          : /^(?:wip\b|fixup!|squash!)/i.test(summary)
            ? "work_in_progress"
            : null
  const body = bodySource
    .replace(/^[ \t]*BREAKING[ -]CHANGE:.*(?:\n|$)/gim, "")
    .replace(/^[ \t]*```[^\n]*\n[\s\S]*?^[ \t]*```[^\n]*/gm, "")
    .trim()

  return {
    title: hiddenReason ? "Commit omitted" : truncate(title, 160),
    body: hiddenReason ? "" : truncate(body, 1200),
    type,
    scope: hiddenReason ? null : convention?.[2]?.trim() || null,
    isBreaking:
      !hiddenReason &&
      (convention?.[3] === "!" || /^BREAKING[ -]CHANGE:/im.test(bodySource)),
    isVisible: hiddenReason === null,
    hiddenReason,
    htmlUrl: hiddenReason ? null : safeHttpsUrl(input.htmlUrl),
    authorAvatarUrl: hiddenReason ? null : safeHttpsUrl(input.authorAvatarUrl),
  }
}
