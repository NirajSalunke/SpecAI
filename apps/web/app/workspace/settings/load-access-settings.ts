import "server-only"
import { auth, clerkClient } from "@clerk/nextjs/server"
import { listProjects } from "../projects-check"
import { getOwnerSettings } from "../rbac-check"

export async function loadAccessSettings(workspaceId: string) {
  const [settings, projects, session] = await Promise.all([getOwnerSettings(workspaceId), listProjects(), auth()])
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
  return { ...settings, workspaceId, projects: projects.projects,
    members: settings.members.map(member => ({ ...member, label: labels.get(member.clerkUserId) ?? member.clerkUserId })) }
}

