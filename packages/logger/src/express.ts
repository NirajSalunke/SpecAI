import { platformRequestId, resolveRequestId, routeTemplate } from "./fields.js"
import type { LogFields, Logger } from "./index.js"

// Only the Express members this middleware needs. Consumers already supply Express.
type Request = {
  method: string
  path?: string
  baseUrl?: string
  route?: { path?: unknown }
  headers: Record<string, string | string[] | undefined>
  headersDistinct?: Record<string, string[] | undefined>
}

type Response = {
  statusCode: number
  setHeader(name: string, value: string): unknown
  once(event: "finish" | "close", listener: () => void): unknown
}

type RequestDetails = Pick<LogFields,
  "operation" | "dependency" | "outcome" | "reason" | "workspace_id" | "project_id" | "event_type" |
  "delivery_id" | "error_class" | "error_code" | "sqlstate" | "constraint" | "error_status">

type RequestContext = { requestId: string; annotate(fields: RequestDetails): void }
const contexts = new WeakMap<Response, RequestContext>()
let firstRequest = true

export function requestLogContext(response: Response): RequestContext | undefined {
  return contexts.get(response)
}

function singleHeader(request: Request, name: string): unknown {
  const values = request.headersDistinct?.[name]
  if (values) return values.length === 1 ? values[0] : undefined
  return request.headers[name]
}

export function requestLogging(logger: Logger, { staticMounts = [], externalPaths = [], returnRequestId = () => true }: {
  staticMounts?: readonly string[]
  externalPaths?: readonly string[]
  returnRequestId?: (path: string) => boolean
} = {}) {
  const mounts = new Set(staticMounts.map(path => path.toLowerCase()))
  const external = new Set(externalPaths.map(path => path.toLowerCase().replace(/\/$/, "")))

  return (request: Request, response: Response, next: () => void) => {
    const start = performance.now()
    const coldStart = firstRequest
    firstRequest = false
    const path = request.path?.toLowerCase().replace(/\/$/, "") ?? ""
    const requestId = resolveRequestId(external.has(path) ? undefined : singleHeader(request, "x-request-id"))
    const platformId = platformRequestId(singleHeader(request, "rndr-id"))
    const details: RequestDetails = {}
    contexts.set(response, { requestId, annotate: fields => Object.assign(details, fields) })
    if (returnRequestId(path)) response.setHeader("X-Request-Id", requestId)

    let completed = false
    function complete(aborted: boolean) {
      if (completed) return
      completed = true
      contexts.delete(response)

      const mount = request.baseUrl?.toLowerCase() ?? ""
      const path = routeTemplate(request.route?.path)
      // Express baseUrl is the matched string. Only include a known literal mount.
      const route = path && (!mount || mounts.has(mount))
        ? `${mount}${mount && path === "/" ? "" : path}`
        : "unmatched"
      const status = aborted ? undefined : response.statusCode
      const reason = details.reason
      const rejected = reason === "bad_signature" || reason === "bad_internal_key" || reason === "malformed_headers"
      const level = status !== undefined && status >= 500 ? "error"
        : aborted || rejected ? "warn"
        : route === "/health" && status !== undefined && status < 400 ? "debug"
        : "info"

      logger.log({ event: "http.request", level, fields: {
        ...details,
        request_id: requestId,
        platform_request_id: platformId,
        method: request.method,
        route,
        status,
        outcome: aborted ? "aborted" : details.outcome,
        duration_ms: Math.round(performance.now() - start),
        cold_start: coldStart,
        // Node's performance clock starts at process boot.
        uptime_s: Math.floor(performance.now() / 1000),
      } })
    }

    response.once("finish", () => complete(false))
    response.once("close", () => complete(true))
    next()
  }
}
