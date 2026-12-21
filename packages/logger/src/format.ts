type Format = "json" | "text"

export function nodeLogOptions(env: Readonly<Record<string, string | undefined>>): {
  environment: string
  format: Format
  level?: string
} {
  const render = env.RENDER === "true"
  const vercelEnvironment = env.VERCEL_ENV === "production" || env.VERCEL_ENV === "preview" || env.VERCEL_ENV === "development"
    ? env.VERCEL_ENV
    : undefined
  const hosted = render || env.VERCEL === "1" || env.NODE_ENV === "production" || vercelEnvironment !== undefined
  return {
    environment: env.LOG_ENV?.trim() || vercelEnvironment || (render && env.IS_PULL_REQUEST === "true" ? "preview" : hosted ? "unknown" : "development"),
    format: env.LOG_FORMAT === "text" || env.LOG_FORMAT === "json" ? env.LOG_FORMAT : hosted ? "json" : "text",
    level: env.LOG_LEVEL,
  }
}

const words = (value: unknown) => typeof value === "string" ? value.replace(/[._]/g, " ") : ""
const title = (value: string) => value.charAt(0).toUpperCase() + value.slice(1)

// These fields have already passed the logger's event allowlist.
export function logMessage(event: string, fields: Record<string, unknown>): string {
  const reason = words(fields.reason)
  const outcome = words(fields.outcome)
  const duration = typeof fields.duration_ms === "number" ? ` in ${fields.duration_ms} ms` : ""
  const note = reason || outcome

  switch (event) {
    case "startup":
      if (outcome === "listening") return typeof fields.port === "number" ? `Listening on port ${fields.port}` : "Listening"
      return ["Startup", note].filter(Boolean).join(" ")
    case "shutdown":
      return note ? `Shutdown: ${note}` : "Shutdown"
    case "http.request":
    case "http.dependency": {
      const dependency = words(fields.dependency)
      const target = [fields.method, fields.route === "unmatched" ? "unmatched route" : fields.route].filter(Boolean).join(" ") || "HTTP request"
      const status = typeof fields.status === "number" ? ` -> ${fields.status}` : ""
      return `${dependency && event === "http.dependency" ? title(dependency) + ": " : ""}${target}${status}${duration}${note ? ` (${note})` : ""}`
    }
    case "changelog":
      return `${title(words(fields.operation)) || "Changelog"}${outcome ? ` ${outcome}` : ""}${duration}${reason ? ` (${reason})` : ""}`
    case "log.suppressed":
      return `Suppressed ${fields.suppressed_count} ${words(fields.source_event).replace(/^http\b/, "HTTP")} logs (${reason})`
    default:
      return title(words(event))
  }
}

const textFields = ["event_type", "request_id", "platform_request_id", "delivery_id", "workspace_id", "project_id",
  "error_class", "error_code", "sqlstate", "constraint", "error_status", "revision", "cache_revision", "imported_count", "skipped_count"] as const

export function textLogLine(now: Date, level: string, service: string, environment: string, message: string,
  fields: Record<string, unknown>): string {
  const clock = [now.getHours(), now.getMinutes(), now.getSeconds()].map(value => String(value).padStart(2, "0")).join(":")
  const time = `${clock}.${String(now.getMilliseconds()).padStart(3, "0")}`
  const extra = textFields.flatMap(key => fields[key] === undefined ? [] : [`${key}=${fields[key]}`])
  if (fields.cold_start === true) extra.push("cold_start=true")
  return [`${time} ${level.toUpperCase()} ${service} [${environment}] ${message}`, ...extra].join(" ")
}
