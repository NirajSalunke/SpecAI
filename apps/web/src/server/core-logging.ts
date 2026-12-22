import "server-only"

import { createLogger, nodeLogOptions, platformRequestId, resolveRequestId, type LogFields } from "@workspace/logger"

const logger = createLogger({ service: "web", ...nodeLogOptions(process.env) })

const operations = {
  "projects.list": { method: "GET", route: "/projects" },
  "projects.read": { method: "GET", route: "/projects/:id" },
  "inbox.list": { method: "GET", route: "/projects/:id/emails" },
  "inbox.detail": { method: "GET", route: "/projects/:id/emails/:emailId" },
  "inbox.download": { method: "GET", route: "/projects/:id/emails/:emailId/attachments/:attachmentId/download" },
  "workspace.search": { method: "GET", route: "/projects/search" },
  "projects.create": { method: "POST", route: "/projects" },
  "projects.rename": { method: "PATCH", route: "/projects/:id" },
  "projects.archive": { method: "POST", route: "/projects/:id/archive" },
  "changelog.read": { method: "GET", route: "/changelog" },
} as const

export type ProjectOperation = Exclude<keyof typeof operations, "changelog.read">

type CallResult = Pick<LogFields, "status" | "reason" | "project_id" | "error_class" | "error_code" |
  "sqlstate" | "constraint" | "error_status"> & { outcome: "succeeded" | "failed" | "rejected" }

export function startCoreLog(operation: keyof typeof operations, vercelId?: string | null) {
  const start = performance.now()
  const requestId = resolveRequestId(undefined)
  return {
    requestId,
    finish(result: CallResult) {
      logger.log({ event: "http.dependency", level: result.outcome === "failed" ? "warn" : "info", fields: {
        ...result,
        ...operations[operation],
        operation,
        dependency: "core",
        request_id: requestId,
        platform_request_id: platformRequestId(vercelId),
        duration_ms: Math.round(performance.now() - start),
      } })
    },
  }
}
