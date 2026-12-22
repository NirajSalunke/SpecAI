import type { Metadata } from "next"
import { auth, clerkClient } from "@clerk/nextjs/server"
import { WorkspaceProfile } from "../profile-summary"
import { workspacePageFrame } from "../workspace-skeletons"
import { listProjects } from "../projects-check"
import { getOwnerSettings, getWorkspaceAccess, isUuid } from "../rbac-check"
import { AccessSettings } from "./access-settings"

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

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const [settings, query] = await Promise.all([ownerSettings(), searchParams])
  const projectId = isUuid(query.project) && settings?.projects.some(project => project.id === query.project) ? query.project : undefined
  return (
    <div className={workspacePageFrame}>
      <h1 className="mb-6 text-3xl font-semibold tracking-tight">Settings</h1>
      <WorkspaceProfile />
      {settings === null && <p role="alert" className="mt-4 text-sm">Couldn’t load access settings. Refresh to try again.</p>}
      {settings && <AccessSettings {...settings} projectId={projectId} />}
    </div>
  )
}
