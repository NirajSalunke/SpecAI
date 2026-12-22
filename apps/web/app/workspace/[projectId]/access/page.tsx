import { notFound } from "next/navigation"
import { getProject } from "../../projects-check"
import { getWorkspaceAccess, isUuid } from "../../rbac-check"
import { AccessSettings } from "../../settings/access-settings"
import { loadAccessSettings } from "../../settings/load-access-settings"
import { RetryProjects } from "../../workspace-shell"
import { workspacePageFrame } from "../../workspace-skeletons"
import { WorkspaceErrorNotice, WorkspaceTitle } from "../../workspace-ui"

export default async function ProjectAccessPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId: routeId } = await params
  if (!isUuid(routeId)) notFound()
  const projectId = routeId.toLowerCase()
  const access = await getWorkspaceAccess()
  if (access && !access.permissions.owner) notFound()

  const result = access ? await getProject(projectId) : undefined
  if (result?.kind === "missing") notFound()
  const settings = access && result?.kind === "ok" ? await loadAccessSettings(access.workspaceId) : null
  const project = result?.kind === "ok" ? result.project : undefined
  if (settings && !settings.projects.some(item => item.id === projectId)) notFound()

  return (
    <div className={workspacePageFrame}>
      <header className="mb-6 border-b border-sidebar-border pb-5">
        <WorkspaceTitle>Project access</WorkspaceTitle>
        {project && <p className="mt-2 wrap-anywhere text-sm text-muted-ink">{project.name}</p>}
      </header>
      {settings
        ? <AccessSettings key={projectId} {...settings} projectId={projectId} view="assignments" />
        : <WorkspaceErrorNotice title="Couldn’t load project access"><RetryProjects /></WorkspaceErrorNotice>}
    </div>
  )
}
