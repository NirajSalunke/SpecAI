"use client"

import { useUser } from "@clerk/nextjs"
import Link from "next/link"
import { usePathname } from "next/navigation"
import type { ReactNode } from "react"
import { AppSidebar } from "@/components/app-sidebar"
import { workspaceRoute } from "@/src/stores/workspace-ui-store"
import { useWorkspace } from "./workspace-provider"
import { WorkspaceDrawer } from "./create-workspace"
import { ProjectDrawer } from "./create-project"
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@workspace/ui/components/breadcrumb"
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@workspace/ui/components/sidebar"
import { Separator } from "@workspace/ui/components/separator"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { TooltipProvider } from "@workspace/ui/components/tooltip"
import { AuthTheme } from "../auth/auth-theme"

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const route = workspaceRoute(usePathname())
  const id = route.section === "projects" ? route.projectId : undefined
  const projectName = useWorkspace(state => state.projects.find(project => project.id === id)?.name)
  const open = useWorkspace(state => state.sidebarOpen)
  const setOpen = useWorkspace(state => state.setSidebarOpen)
  return (
    <TooltipProvider>
      <SidebarProvider open={open} onOpenChange={setOpen}>
        <AppSidebar />
        <SidebarInset className="min-w-0 bg-paper">
          <header className="sticky top-0 z-10 flex h-16 shrink-0 items-center gap-3 border-b border-border bg-paper px-4 sm:px-7">
            <span data-workspace-progress aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-primary" />
            <SidebarTrigger data-workspace-sidebar-trigger className="size-11 rounded-evidence" />
            <Separator orientation="vertical" className="mr-2 data-vertical:h-4 data-vertical:self-auto" />
            <Breadcrumb className="min-w-0">
              <BreadcrumbList className="flex-nowrap text-sm">
                {id ? (
                  <>
                    <BreadcrumbItem><BreadcrumbLink render={<Link href="/workspace" />}>Projects</BreadcrumbLink></BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem className="min-w-0"><BreadcrumbPage className="truncate">{projectName ?? "Project"}</BreadcrumbPage></BreadcrumbItem>
                  </>
                ) : (
                  <BreadcrumbItem><BreadcrumbPage>{route.section === "settings" ? "Settings" : route.section === "account" ? "Account" : "Projects"}</BreadcrumbPage></BreadcrumbItem>
                )}
              </BreadcrumbList>
            </Breadcrumb>
            <div className="ml-auto"><AuthTheme /></div>
          </header>
          {children}
          <ProjectDrawer />
          <WorkspaceDrawer />
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  )
}

export function WorkspaceGreeting() {
  const { isLoaded, user } = useUser()
  const name = user?.firstName?.trim() || user?.fullName?.trim().split(/\s+/)[0] || user?.username?.trim()
  return isLoaded ? <h1 className="break-words text-[clamp(2rem,3vw,3rem)] leading-none font-semibold tracking-[-.065em]">{name ? `Hi, ${name}` : "Welcome"}</h1>
    : <Skeleton className="h-[clamp(2rem,3vw,3rem)] w-52 max-w-full rounded-evidence motion-reduce:animate-none" />
}

export function RetryProjects() {
  return <button type="button" onClick={() => window.location.reload()}
    className="min-h-11 rounded-evidence px-3 text-sm font-semibold text-pine underline-offset-4 hover:underline">Try again</button>
}
