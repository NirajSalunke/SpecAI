import type { WorkspaceProject } from "@/src/stores/workspace-ui-store"
import type { WorkspaceSearchHit } from "@workspace/db"

export type WorkspaceSearchResult = {
  href: string
  label: string
  project?: string
  detail?: string | null
  kind: "project" | "page" | "inbox" | "settings" | "access" | "email" | "attachment" | "role" | "member"
}
export type WorkspaceSearchGroup = { label: string; items: WorkspaceSearchResult[] }

export function workspaceSearchGroups(projects: WorkspaceProject[], owner: boolean): WorkspaceSearchGroup[] {
  const projectResults: WorkspaceSearchResult[] = []
  const pages: WorkspaceSearchResult[] = [
    { href: "/workspace", label: "All projects", kind: "page" },
    { href: "/workspace/settings", label: "Workspace settings", kind: "settings" },
    { href: "/workspace/account", label: "Account", kind: "page" },
  ]
  if (owner) {
    for (const [view, label] of [
      ["roles", "Workspace roles"], ["members", "Workspace members"],
      ["assignments", "Workspace assignments"], ["audit", "Access audit history"],
    ] as const) {
      pages.push({ href: "/workspace/settings?view=" + view, label, kind: "access" })
    }
  }

  for (const { id, name, canChange, canReadEmail } of projects) {
    const href = "/workspace/" + id
    projectResults.push({ href, label: name, kind: "project" })
    if (canReadEmail) pages.push({ href: href + "/inbox", label: "Inbox", project: name, kind: "inbox" })
    if (canChange) pages.push({ href: href + "/settings", label: "Project settings", project: name, kind: "settings" })
    if (owner) pages.push({ href: href + "/access", label: "Project access", project: name, kind: "access" })
  }
  return [{ label: "Projects", items: projectResults }, { label: "Pages", items: pages }]
}

export function workspaceContentGroups(hits: WorkspaceSearchHit[]): WorkspaceSearchGroup[] {
  const groups: WorkspaceSearchGroup[] = ["Projects", "Emails", "Attachments", "Roles", "Members"]
    .map(label => ({ label, items: [] }))
  for (const hit of hits) {
    const { kind, label } = hit
    switch (kind) {
      case "project":
        groups[0]?.items.push({ kind, label, href: "/workspace/" + hit.id })
        break
      case "email":
        groups[1]?.items.push({ kind, label, project: hit.projectName, detail: hit.detail,
          href: `/workspace/${hit.projectId}/inbox/${hit.id}` })
        break
      case "attachment":
        groups[2]?.items.push({ kind, label, project: hit.projectName,
          href: `/workspace/${hit.projectId}/inbox/${hit.emailId}#attachment-${hit.partIndex}` })
        break
      case "role":
        groups[3]?.items.push({ kind, label, href: `/workspace/settings?view=roles#role-${hit.id}` })
        break
      case "member":
        groups[4]?.items.push({ kind, label, href: `/workspace/settings?view=members#member-${hit.id}` })
        break
    }
  }
  return groups.filter(group => group.items.length > 0)
}

function normalize(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim()
}

export function matchesWorkspaceSearch(result: WorkspaceSearchResult, query: string) {
  const text = normalize([result.label, result.project].filter(Boolean).join(" "))
  return normalize(query).split(/\s+/).every(word => text.includes(word))
}
