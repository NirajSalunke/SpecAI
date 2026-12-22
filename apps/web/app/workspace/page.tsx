import { auth } from "@clerk/nextjs/server"
import { ArrowUpRight, FileText, Folder, FolderPlus } from "lucide-react"
import Link from "next/link"
import { WorkspaceProjectsHeading } from "./workspace-transition"
import { CreateProject } from "./create-project"
import { listProjects } from "./projects-check"
import { getWorkspaceAccess } from "./rbac-check"
import { RetryProjects, WorkspaceGreeting } from "./workspace-shell"

export default async function WorkspacePage() {
  const { orgId } = await auth()
  if (!orgId) return null
  const [result, access] = await Promise.all([listProjects(), getWorkspaceAccess()])
  const canCreate = Boolean(access?.permissions.workspace.includes("project:create"))

  return (
    <div className="@container mx-auto w-full max-w-[88rem] px-5 py-6 sm:px-8 lg:px-10 xl:py-8">
      <div className="pb-5 sm:pb-6">
        <WorkspaceGreeting />
        <p className="mt-2 text-base text-muted-ink">Here are the projects in your workspace.</p>
      </div>
      <section aria-labelledby="workspace-projects" className="border-t border-border pt-4">
        <div className="mb-4 flex min-h-11 flex-wrap items-center justify-between gap-3">
          <WorkspaceProjectsHeading key={crypto.randomUUID()} orgId={orgId} failed={result.kind === "error" || !access} />
          {canCreate && result.kind === "ok" && result.projects.length > 0 && <CreateProject orgId={orgId} />}
        </div>
        {result.kind === "error" ? (
          <div role="alert" className="grid min-h-48 content-center justify-items-start gap-3 rounded-landing-panel border border-border bg-sheet p-6">
            <p className="font-semibold">Couldn’t load projects</p>
            <p className="text-sm text-muted-ink">{result.message}</p>
            <RetryProjects />
          </div>
        ) : !access ? (
          <div role="alert" className="grid min-h-48 content-center justify-items-start gap-3 rounded-landing-panel border border-border bg-sheet p-6">
            <p className="font-semibold">Couldn’t load workspace permissions</p>
            <RetryProjects />
          </div>
        ) : result.projects.length === 0 ? (
          <div className="relative isolate overflow-hidden rounded-landing-panel border border-border bg-sheet motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200">
            <div className="flex min-h-[17rem] flex-col items-start justify-center px-6 py-8 sm:px-9 md:relative md:z-10 md:max-w-[65%]">
              <FolderPlus aria-hidden="true" className="mb-4 size-6 text-pine" />
              <h3 className="text-[clamp(1.65rem,3vw,2.25rem)] font-semibold tracking-[-.05em]">No projects yet</h3>
              <p className="mt-2 max-w-[37ch] text-sm leading-relaxed text-muted-ink">
                {canCreate ? "Create a project to give your team one place to organize its work." : "Projects will appear here once you have access."}
              </p>
              {canCreate && <div className="mt-5"><CreateProject orgId={orgId} label="Create a project" /></div>}
            </div>
            <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 hidden w-[39%] place-items-center border-l border-border/55 bg-wash/60 md:grid">
              <div className="relative h-32 w-36">
                <div className="absolute top-2 right-2 grid size-20 rotate-12 place-items-center rounded-evidence border border-border bg-paper text-muted-ink">
                  <FileText className="size-7" strokeWidth={1.3} />
                </div>
                <div className="absolute bottom-1 left-2 grid size-24 -rotate-8 place-items-center rounded-evidence border border-border bg-mint text-mint-ink">
                  <Folder className="size-10" strokeWidth={1.35} />
                </div>
              </div>
            </div>
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-4 @min-[49rem]:grid-cols-2">
            {result.projects.map(project => (
              <li key={project.id} className="min-w-0">
                <Link href={`/workspace/${project.id}`} className="group flex h-full min-w-0 items-start gap-3 rounded-landing-panel border border-border bg-sheet p-4 hover:border-pine hover:bg-wash focus-visible:outline-2 focus-visible:outline-pine motion-safe:transition-colors sm:p-5">
                  <span className="grid size-10 shrink-0 place-items-center rounded-evidence bg-mint text-mint-ink"><Folder aria-hidden="true" className="size-5" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block wrap-anywhere font-semibold leading-snug">{project.name}</span>
                    {project.description && <span className="mt-2 line-clamp-2 wrap-anywhere text-sm leading-relaxed text-muted-ink">{project.description}</span>}
                  </span>
                  <ArrowUpRight aria-hidden="true" className="mt-1 size-4 shrink-0 text-muted-ink group-hover:text-pine" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
