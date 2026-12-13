"use client"

import { useUser } from "@clerk/nextjs"
import Link from "next/link"
import { usePathname } from "next/navigation"
import type { ReactNode } from "react"
import { AppSidebar } from "@/components/app-sidebar"
import { useWorkspaceUi } from "@/src/stores/workspace-ui-store"
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@workspace/ui/components/breadcrumb"
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@workspace/ui/components/sidebar"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { TooltipProvider } from "@workspace/ui/components/tooltip"
import { AuthTheme } from "../auth/auth-theme"

export function WorkspaceShell({ children, recent }: { children: ReactNode; recent: ReactNode }) {
  const path = usePathname()
  const open = useWorkspaceUi(state => state.sidebarOpen)
  const setOpen = useWorkspaceUi(state => state.setSidebarOpen)
  return (
    <TooltipProvider>
      <SidebarProvider open={open} onOpenChange={setOpen}>
        <AppSidebar recent={recent} />
        <SidebarInset className="min-w-0 bg-paper">
          <header className="sticky top-0 z-10 flex h-16 shrink-0 items-center gap-3 border-b border-line bg-paper px-4 sm:px-7">
            <SidebarTrigger className="size-11 rounded-evidence" />
            <Breadcrumb className="min-w-0">
              <BreadcrumbList className="flex-nowrap text-sm">
                {path === "/workspace" ? (
                  <BreadcrumbItem><BreadcrumbPage>Projects</BreadcrumbPage></BreadcrumbItem>
                ) : (
                  <>
                    <BreadcrumbItem><BreadcrumbLink render={<Link href="/workspace" />}>Workspace</BreadcrumbLink></BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem><BreadcrumbPage>{path === "/workspace/settings" ? "Settings" : "Project details"}</BreadcrumbPage></BreadcrumbItem>
                  </>
                )}
              </BreadcrumbList>
            </Breadcrumb>
            <div className="ml-auto"><AuthTheme /></div>
          </header>
          {children}
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  )
}

export function WorkspaceGreeting() {
  const { isLoaded, user } = useUser()
  const name = user?.firstName?.trim() || user?.fullName?.trim().split(/\s+/)[0] || user?.username?.trim()
  return isLoaded ? <h1 className="break-words text-[clamp(2.5rem,5vw,4.75rem)] leading-none font-semibold tracking-[-.065em]">{name ? `Hi, ${name}` : "Welcome"}</h1>
    : <Skeleton className="h-[clamp(2.5rem,5vw,4.75rem)] w-52 max-w-full rounded-evidence motion-reduce:animate-none" />
}

export function RetryProjects() {
  return <button type="button" onClick={() => window.location.reload()}
    className="min-h-11 rounded-evidence px-3 text-sm font-semibold text-pine underline-offset-4 hover:underline">Try again</button>
}
