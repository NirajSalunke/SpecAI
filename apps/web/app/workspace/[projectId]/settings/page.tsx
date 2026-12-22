import Link from "next/link"
import { notFound } from "next/navigation"
import { getProject } from "../../projects-check"
import { getWorkspaceAccess } from "../../rbac-check"
import { RetryProjects } from "../../workspace-shell"
import { workspacePageFrame } from "../../workspace-skeletons"
import { WorkspaceErrorNotice, WorkspaceTitle } from "../../workspace-ui"
import { ProjectChange } from "./project-change"

export default async function ProjectSettingsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params
  const [result, access] = await Promise.all([getProject(projectId), getWorkspaceAccess()])
  if (result.kind === "missing") notFound()
  if (result.kind === "error" || !access) return (
    <div className={workspacePageFrame}>
      <WorkspaceErrorNotice title="Couldn’t load project settings"
        description={result.kind === "error" ? result.message : "Project permissions could not be verified."}>
        <RetryProjects />
      </WorkspaceErrorNotice>
    </div>
  )
  const { project } = result
  if (!access.permissions.projects[project.id]?.includes("project:change")) notFound()

  return (
    <div className={workspacePageFrame}>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
        <div className="min-w-0">
          <WorkspaceTitle>Project settings</WorkspaceTitle>
          <p className="mt-2 wrap-anywhere text-sm text-muted-ink">{project.name}</p>
        </div>
        {access.permissions.owner && <Link href={`/workspace/settings?project=${project.id}#members-roles`}
          className="inline-flex min-h-10 items-center rounded-evidence border border-border px-3 text-sm font-medium hover:bg-wash">
          Project access
        </Link>}
      </header>
      <div className="grid max-w-3xl gap-4">
        <ProjectChange key={project.id} workspaceId={access.workspaceId} projectId={project.id} name={project.name} />
      </div>
    </div>
  )
}
