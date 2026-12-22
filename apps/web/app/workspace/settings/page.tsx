import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { WorkspaceProfile } from "../profile-summary"
import { workspacePageFrame } from "../workspace-skeletons"
import { getWorkspaceAccess, isUuid } from "../rbac-check"
import { AccessSettings } from "./access-settings"
import { loadAccessSettings } from "./load-access-settings"
import { WorkspaceErrorNotice, WorkspaceTitle } from "../workspace-ui"
import { RetryProjects } from "../workspace-shell"

export const metadata: Metadata = { title: "Settings | SpecAI Workspace", robots: { index: false } }

const sections = [
  { key: "general", label: "General" },
  { key: "roles", label: "Roles" },
  { key: "members", label: "Members" },
  { key: "assignments", label: "Assignments" },
  { key: "audit", label: "Audit history" },
] as const

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ project?: string; view?: string }> }) {
  const [access, query] = await Promise.all([getWorkspaceAccess(), searchParams])
  const owner = Boolean(access?.permissions.owner)
  if (owner && isUuid(query.project)) redirect(`/workspace/${query.project.toLowerCase()}/access`)
  const view = owner ? sections.find(section => section.key === query.view)?.key ?? "general" : "general"
  const settings = access && view !== "general" ? await loadAccessSettings(access.workspaceId) : undefined

  return (
    <div className={workspacePageFrame}>
      <WorkspaceTitle className="mb-5">Workspace settings</WorkspaceTitle>
      {owner && <nav aria-label="Workspace settings sections" className="mb-6 flex flex-wrap gap-x-4 border-b border-sidebar-border">
        {sections.map(({ key, label }) => (
          <Link key={key} href={key === "general" ? "/workspace/settings" : `/workspace/settings?view=${key}`}
            aria-current={view === key ? "page" : undefined}
            className="inline-flex min-h-11 items-center border-b-2 border-transparent px-1 text-sm text-muted-ink hover:text-ink focus-visible:outline-2 focus-visible:outline-ring aria-[current=page]:border-pine aria-[current=page]:font-semibold aria-[current=page]:text-pine">
            {label}
          </Link>
        ))}
      </nav>}
      {view === "general" && <WorkspaceProfile />}
      {settings === null && <WorkspaceErrorNotice title="Couldn’t load access settings"><RetryProjects /></WorkspaceErrorNotice>}
      {settings && view !== "general" && <AccessSettings {...settings} view={view} />}
    </div>
  )
}
