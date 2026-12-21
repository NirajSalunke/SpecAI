import { validators, type LogFields } from "./fields.js"
import { logMessage, textLogLine } from "./format.js"

export { errorFields, platformRequestId, resolveRequestId, type LogFields } from "./fields.js"
export { nodeLogOptions } from "./format.js"

const levels = { debug: 0, info: 1, warn: 2, error: 3 } as const
type Level = keyof typeof levels
const errors = ["error_class", "error_code", "sqlstate", "constraint", "error_status"] as const
const outcome = ["outcome", "reason", ...errors] as const
const http = ["request_id", "platform_request_id", "method", "route", "status", "duration_ms",
  "operation", "dependency", "workspace_id", "project_id", ...outcome] as const

const eventFields = {
  startup: ["port", ...outcome],
  shutdown: outcome,
  "http.request": [...http, "cold_start", "uptime_s", "event_type", "delivery_id"],
  "http.dependency": http,
  changelog: ["request_id", "delivery_id", "event_type", "operation", "duration_ms", "revision", "cache_revision",
    "imported_count", "skipped_count", ...outcome],
} as const satisfies Record<string, readonly (keyof LogFields)[]>

type EventName = keyof typeof eventFields
export type LogEvent = { event: EventName; level: Level; fields?: LogFields }
export type Logger = { log(event: LogEvent): void }
type Sink = (level: Level, line: string) => void

const unauthenticatedReasons = new Set(["bad_signature", "bad_internal_key", "malformed_headers"])
const failureLimit = 10
const failureWindowMs = 60_000

const consoleSink: Sink = (level, line) => {
  if (level === "info") console.log(line)
  else console[level](line)
}

export function createLogger({ service, environment, format = "json", level, sink = consoleSink }: {
  service: string
  environment?: string
  format?: "json" | "text"
  level?: string
  sink?: Sink
}): Logger {
  const threshold = level && Object.hasOwn(levels, level) ? levels[level as Level] : levels.info
  const summaryLevel = threshold > levels.warn ? "error" : "warn"
  const serviceName = /^[a-z][a-z\d_-]{0,47}$/.exec(service)?.[0] === service ? service : "unknown"
  const environmentName = environment === "production" || environment === "preview" || environment === "development"
    ? environment
    : "unknown"
  const windows = new Map<string, { count: number }>()

  function write(event: EventName | "log.suppressed", severity: Level, data: Record<string, unknown>) {
    const now = new Date()
    const message = logMessage(event, data)
    const line = format === "text"
      ? textLogLine(now, severity, serviceName, environmentName, message, data)
      : JSON.stringify({ timestamp: now.toISOString(), level: severity, service: serviceName,
        environment: environmentName, event, message, ...data })
    sink(severity, line)
  }

  return {
    log({ event, level: severity, fields }: LogEvent) {
      if (!Object.hasOwn(eventFields, event) || !Object.hasOwn(levels, severity) || levels[severity] < threshold) return

      const reason = fields?.reason
      if (reason && unauthenticatedReasons.has(reason)) {
        const key = `${event}:${reason}`
        let window = windows.get(key)
        if (!window) {
          const active = { count: 0 }
          windows.set(key, active)
          window = active
          const timer = setTimeout(() => {
            windows.delete(key)
            if (active.count > failureLimit) {
              write("log.suppressed", summaryLevel, {
                source_event: event, reason, suppressed_count: active.count - failureLimit,
              })
            }
          }, failureWindowMs) as ReturnType<typeof setTimeout> & { unref?: () => void }
          timer.unref?.()
        }
        if (++window.count > failureLimit) return
      }

      const data: Record<string, unknown> = {}
      for (const field of eventFields[event]) {
        const value = validators[field](fields?.[field])
        if (value !== undefined) data[field] = value
      }
      write(event, severity, data)
    },
  }
}
