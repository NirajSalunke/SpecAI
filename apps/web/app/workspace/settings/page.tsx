import type { Metadata } from "next"
import { auth, clerkClient } from "@clerk/nextjs/server"
import { WorkspaceProfile } from "../profile-summary"
import { workspacePageFrame } from "../workspace-skeletons"
import { listProjects } from "../projects-check"
import { getOwnerSettings, getWorkspaceAccess, isUuid } from "../rbac-check"
import { AccessSettings, type AccessView } from "./access-settings"
import { WorkspaceErrorNotice, WorkspaceTitle } from "../workspace-ui"

export const metadata: Metadata = { title: "Settings | SpecAI Workspace", robots: { index: false } }

async function ownerSettings() {
  const access = await getWorkspaceAccess()
  if (!access?.permissions.owner) return
  const [settings, projects, session] = await Promise.all([getOwnerSettings(access.workspaceId), listProjects(), auth()])
  if (!settings || projects.kind !== "ok" || !session.orgId) return null
  const labels = await clerkClient().then(async client => {
    const labels = new Map<string, string>()
    for (let offset = 0;;) {
      const page = await client.organizations.getOrganizationMembershipList({ organizationId: session.orgId!, limit: 100, offset })
      for (const { publicUserData: user } of page.data) {
        if (user) labels.set(user.userId, [user.firstName, user.lastName].filter(Boolean).join(" ") || user.identifier || user.userId)
      }
      offset += page.data.length
      if (!page.data.length || offset >= page.totalCount) return labels
    }
  }).catch(() => new Map<string, string>())
  return { ...settings, workspaceId: access.workspaceId, projects: projects.projects,
    members: settings.members.map(member => ({ ...member, label: labels.get(member.clerkUserId) ?? member.clerkUserId })) }
}

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ project?: string; view?: string }> }) {
  const [settings, query] = await Promise.all([ownerSettings(), searchParams])
  const projectId = isUuid(query.project) && settings?.projects.some(project => project.id === query.project) ? query.project : undefined
  const view: AccessView = query.view === "roles" || query.view === "members" || query.view === "audit"
    ? query.view : projectId ? "members" : "roles"
  return (
    <div className={workspacePageFrame}>
      <WorkspaceTitle className="mb-6">Workspace settings</WorkspaceTitle>
      <WorkspaceProfile />
      {settings === null && (
        <div className="mt-4">
          <WorkspaceErrorNotice title="Couldn’t load access settings" description="Refresh to try again." />
        </div>
      )}
      {settings && <AccessSettings {...settings} projectId={projectId} view={view} />}
    </div>
  )
}
