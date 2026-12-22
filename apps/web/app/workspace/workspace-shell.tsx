"use client"

import { usePathname } from "next/navigation"
import { useState, type CSSProperties, type ReactNode } from "react"
import { AppSidebar } from "@/components/app-sidebar"
import { workspaceRoute } from "@/src/stores/workspace-ui-store"
import { useWorkspace } from "./workspace-provider"
import { WorkspaceDrawer } from "./create-workspace"
import { ProjectDrawer } from "./create-project"
import { WorkspaceBreadcrumbs } from "./workspace-breadcrumbs"
import { WorkspaceSearch } from "./workspace-search"
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@workspace/ui/components/sidebar"
import { Separator } from "@workspace/ui/components/separator"
import { TooltipProvider } from "@workspace/ui/components/tooltip"
import { AuthTheme } from "../auth/auth-theme"

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const route = workspaceRoute(usePathname())
  const projectPage = route.section === "project" ? route.page : undefined
  const project = useWorkspace(state => route.section === "project"
    ? state.projects.find(item => item.id === route.projectId)
    : undefined)
  const open = useWorkspace(state => state.sidebarOpen)
  const workspaceId = useWorkspace(state => state.workspace.id)
  const owner = useWorkspace(state => state.workspace.role === "Owner")
  const setOpen = useWorkspace(state => state.setSidebarOpen)
  const inboxProjectId = projectPage === "inbox" && project?.canReadEmail ? project.id : undefined
  const [expandedInbox, setExpandedInbox] = useState<string>()
  if (expandedInbox && expandedInbox !== inboxProjectId) setExpandedInbox(undefined)

  return (
    <TooltipProvider>
      <SidebarProvider
        open={inboxProjectId ? expandedInbox === inboxProjectId : open}
        onOpenChange={inboxProjectId ? expanded => setExpandedInbox(expanded ? inboxProjectId : undefined) : setOpen}
        style={{
          "--sidebar-width": "var(--workspace-sidebar-width)",
          "--sidebar-width-icon": "var(--workspace-rail-width)",
        } as CSSProperties}
      >
        <a href="#workspace-content" className="workspace-skip-link">Skip to content</a>
        <AppSidebar section={route.section} project={project} projectPage={projectPage} />
        <SidebarInset className="min-w-0 bg-paper">
          <header className="@container sticky top-0 z-10 grid h-(--workspace-header-height) shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-b border-sidebar-border bg-paper px-2 sm:px-4">
            <span data-workspace-progress aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-primary" />
            <div className="flex min-w-0 items-center gap-1 sm:gap-3">
              <SidebarTrigger data-workspace-sidebar-trigger className="size-11 shrink-0 rounded-evidence" />
              <Separator orientation="vertical" className="hidden shrink-0 @min-[34rem]:block data-vertical:h-4 data-vertical:self-auto" />
              <WorkspaceBreadcrumbs section={route.section} project={project} projectPage={projectPage} owner={owner} />
            </div>
            <WorkspaceSearch key={workspaceId} />
            <div className="justify-self-end"><AuthTheme /></div>
          </header>
          <div id="workspace-content" tabIndex={-1} className="min-w-0 scroll-mt-(--workspace-header-height)">{children}</div>
          <ProjectDrawer />
          <WorkspaceDrawer />
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  )
}

export function RetryProjects() {
  return <button type="button" onClick={() => window.location.reload()}
    className="min-h-11 rounded-evidence px-3 text-sm font-semibold text-pine underline-offset-4 hover:underline">Try again</button>
}
