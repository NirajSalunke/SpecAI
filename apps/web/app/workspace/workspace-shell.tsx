"use client"

import { usePathname } from "next/navigation"
import type { CSSProperties, ReactNode } from "react"
import { AppSidebar } from "@/components/app-sidebar"
import { workspaceRoute } from "@/src/stores/workspace-ui-store"
import { useWorkspace } from "./workspace-provider"
import { WorkspaceDrawer } from "./create-workspace"
import { ProjectDrawer } from "./create-project"
import { WorkspaceBreadcrumbs } from "./workspace-breadcrumbs"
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
  const setOpen = useWorkspace(state => state.setSidebarOpen)
  return (
    <TooltipProvider>
      <SidebarProvider
        open={open}
        onOpenChange={setOpen}
        style={{
          "--sidebar-width": "var(--workspace-sidebar-width)",
          "--sidebar-width-icon": "var(--workspace-rail-width)",
        } as CSSProperties}
      >
        <a href="#workspace-content" className="workspace-skip-link">Skip to content</a>
        <AppSidebar section={route.section} project={project} projectPage={projectPage} />
        <SidebarInset className="min-w-0 bg-paper">
          <header className="sticky top-0 z-10 flex h-(--workspace-header-height) shrink-0 items-center gap-3 border-b border-border bg-paper px-4 sm:px-7">
            <span data-workspace-progress aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-primary" />
            <SidebarTrigger data-workspace-sidebar-trigger className="size-11 rounded-evidence" />
            <Separator orientation="vertical" className="mr-2 data-vertical:h-4 data-vertical:self-auto" />
            <WorkspaceBreadcrumbs section={route.section} project={project} projectPage={projectPage} />
            <div className="ml-auto"><AuthTheme /></div>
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
