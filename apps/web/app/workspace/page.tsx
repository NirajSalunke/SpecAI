import { auth } from "@clerk/nextjs/server"
import { ChevronRight, Folder } from "lucide-react"
import Link from "next/link"
import { WorkspaceProjectsHeading } from "./workspace-transition"
import { CreateProject } from "./create-project"
import { listProjects } from "./projects-check"
import { getWorkspaceAccess } from "./rbac-check"
import { RetryProjects } from "./workspace-shell"
import { WorkspaceErrorNotice } from "./workspace-ui"

export default async function WorkspacePage() {
  const { orgId } = await auth()
  if (!orgId) return null
  const [result, access] = await Promise.all([listProjects(), getWorkspaceAccess()])
  const canCreate = Boolean(access?.permissions.workspace.includes("project:create"))

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-10 sm:px-8 lg:px-12 lg:py-14">
      <section aria-labelledby="workspace-projects">
        <div className="mb-5 flex min-h-11 flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
          <div>
            <WorkspaceProjectsHeading key={crypto.randomUUID()} orgId={orgId} failed={result.kind === "error" || !access} />
            {access && result.kind === "ok" && result.projects.length > 0 &&
              <p className="mt-1 text-sm text-muted-ink">{result.projects.length} {result.projects.length === 1 ? "project" : "projects"} available</p>}
          </div>
          {canCreate && result.kind === "ok" && result.projects.length > 0 && <CreateProject orgId={orgId} />}
        </div>
        {result.kind === "error" ? (
          <WorkspaceErrorNotice title="Couldn’t load projects" description={result.message}>
            <RetryProjects />
          </WorkspaceErrorNotice>
        ) : !access ? (
          <WorkspaceErrorNotice title="Couldn’t load workspace permissions">
            <RetryProjects />
          </WorkspaceErrorNotice>
        ) : result.projects.length === 0 ? (
          <div className="rounded-landing-panel border border-dashed border-sidebar-border px-5 py-10 text-center">
            <Folder aria-hidden="true" className="mx-auto mb-3 size-6 text-pine" />
            <h2 className="font-semibold">No projects yet</h2>
            <p className="mt-1 text-sm text-muted-ink">
              {canCreate ? "Create a project to organize your team’s work." : "Projects will appear here once you have access."}
            </p>
            {canCreate && <div className="mt-4"><CreateProject orgId={orgId} label="Create a project" /></div>}
          </div>
        ) : (
          <ul className="divide-y divide-sidebar-border rounded-landing-panel border border-sidebar-border bg-sheet">
            {result.projects.map(project => (
              <li key={project.id} className="min-w-0">
                <Link href={`/workspace/${project.id}`} className="group flex min-h-14 min-w-0 items-center gap-3 rounded-evidence px-3 py-2.5 hover:bg-wash focus-visible:outline-2 focus-visible:outline-ring motion-safe:transition-colors sm:px-4">
                  <span className="grid size-8 shrink-0 place-items-center rounded-evidence bg-wash text-pine"><Folder aria-hidden="true" className="size-4" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block wrap-anywhere text-sm font-semibold leading-snug">{project.name}</span>
                    {project.description && <span className="mt-0.5 line-clamp-1 wrap-anywhere text-xs leading-relaxed text-muted-ink">{project.description}</span>}
                  </span>
                  <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-ink group-hover:text-pine" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
