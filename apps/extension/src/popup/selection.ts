export type Option = { id: string; name: string }
export type Preferences = { workspaceId: string | null; projects: Record<string, string | null> }

export const emptyPreferences: Preferences = { workspaceId: null, projects: {} }

export function restoredChoice(options: readonly Option[], remembered: string | null | undefined) {
  if (remembered === null) return { id: null, invalidated: false }
  if (remembered !== undefined) {
    const accessible = options.some(option => option.id === remembered)
    return { id: accessible ? remembered : null, invalidated: !accessible }
  }
  return { id: options.length === 1 ? options[0]!.id : null, invalidated: false }
}

export function parsePreferences(value: unknown): Preferences {
  if (!value || typeof value !== "object" || !("projects" in value) ||
    !value.projects || typeof value.projects !== "object" || Array.isArray(value.projects)) return emptyPreferences
  return {
    workspaceId: "workspaceId" in value && typeof value.workspaceId === "string" ? value.workspaceId : null,
    projects: Object.fromEntries(Object.entries(value.projects).filter(([key, id]) =>
      key.startsWith("org_") && (id === null || typeof id === "string"))),
  }
}

export function parseProjects(value: unknown, organizationId: string): Option[] | null {
  if (!value || typeof value !== "object" || !("organizationId" in value) || value.organizationId !== organizationId ||
    !("projects" in value) || !Array.isArray(value.projects)) return null
  const ids = new Set<string>()
  const projects: Option[] = []
  for (const item of value.projects) {
    if (!item || typeof item.id !== "string" || !item.id || typeof item.name !== "string" || ids.has(item.id)) return null
    ids.add(item.id)
    projects.push({ id: item.id, name: item.name })
  }
  return projects
}
