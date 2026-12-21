function matching(pattern: RegExp, limit: number) {
  return (value: unknown) => typeof value === "string" && value.length <= limit && pattern.exec(value)?.[0] === value
    ? value
    : undefined
}

const uuid = matching(/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i, 36)
export const routeTemplate = matching(/^(?:unmatched|\/(?:[\w:/.-]*))$/, 160)
const label = matching(/^[a-z][a-z\d_.-]*$/, 64)
const eventType = matching(/^[A-Za-z][A-Za-z\d_.-]*$/, 64)
const identifier = matching(/^[A-Za-z_][A-Za-z\d_]*$/, 63)
const nodeCode = matching(/^(?:E[A-Z][A-Z\d_]+|UND_ERR_[A-Z\d_]+)$/, 64)
const sqlstate = matching(/^[A-Z\d]{5}$/, 5)
const opaqueId = matching(/^[A-Za-z\d][A-Za-z\d:_-]*$/, 128)
const revision = matching(/^\d+$/, 20)

export function resolveRequestId(value: unknown): string {
  return uuid(value)?.toLowerCase() ?? crypto.randomUUID()
}

export function platformRequestId(value: unknown): string | undefined {
  const id = opaqueId(value)
  return id && !/^(?:user_|org_|sk_|pk_|whsec_|gh[pousr]_|github_pat_)/i.test(id) ? id : undefined
}

const status = (value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= 100 && value <= 599
  ? value
  : undefined
const nonnegative = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0
  ? value
  : undefined

export const validators = {
  request_id: uuid, platform_request_id: platformRequestId, method: matching(/^[A-Z]+$/, 20),
  route: routeTemplate, status, duration_ms: nonnegative, uptime_s: nonnegative,
  cold_start: (value: unknown) => typeof value === "boolean" ? value : undefined,
  operation: label, dependency: label, outcome: label, reason: label,
  workspace_id: uuid, project_id: uuid, event_type: eventType, delivery_id: platformRequestId,
  error_class: identifier, error_code: nodeCode, sqlstate, constraint: identifier, error_status: status,
  port: (value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 65_535
    ? value
    : undefined,
  revision, cache_revision: revision, imported_count: nonnegative, skipped_count: nonnegative,
}

export type LogFields = { [K in keyof typeof validators]?: Exclude<ReturnType<typeof validators[K]>, undefined> }

export function errorFields(value: unknown): LogFields {
  if (!(value instanceof Error)) return {}
  const error = value as Error & {
    code?: unknown
    constraint_name?: unknown
    constraint?: unknown
    status?: unknown
    statusCode?: unknown
  }
  const cause = error.cause instanceof Error ? error.cause as typeof error : undefined
  const source = error.code === undefined && cause?.code !== undefined ? cause : error
  const postgres = source.name === "PostgresError" || source.name === "DatabaseError"
  const code = postgres ? undefined : nodeCode(source.code)
  const state = code ? undefined : sqlstate(source.code)
  const fields: LogFields = {}
  const errorClass = identifier(error.name)
  const httpStatus = status(error.status) ?? status(error.statusCode)
  const constraint = state ? identifier(source.constraint_name) ?? identifier(source.constraint) : undefined
  if (errorClass) fields.error_class = errorClass
  if (code) fields.error_code = code
  if (state) fields.sqlstate = state
  if (constraint) fields.constraint = constraint
  if (httpStatus) fields.error_status = httpStatus
  return fields
}
