"use client"

import Link from "next/link"
import { ArrowLeft, Check, ChevronsUpDown, Folder, Inbox, LayoutDashboard, Settings2, ShieldCheck } from "lucide-react"
import { LinkPending } from "@/app/workspace/link-pending"
import { useWorkspace } from "@/app/workspace/workspace-provider"
import type { ProjectPage, WorkspaceProject } from "@/src/stores/workspace-ui-store"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@workspace/ui/components/dropdown-menu"
import { SidebarGroup, SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@workspace/ui/components/sidebar"

export function NavProject({ project, projectPage }: { project: WorkspaceProject; projectPage?: ProjectPage }) {
  const projects = useWorkspace(state => state.projects)
  const canSwitch = projects.some(item => item.id !== project.id)
  const owner = useWorkspace(state => state.workspace.role === "Owner")
  const { isMobile, setOpenMobile, state } = useSidebar()
  const compact = !isMobile && state === "collapsed"
  const overview = "/workspace/" + project.id
  const closeMobile = () => setOpenMobile(false)

  return (
    <>
      <SidebarGroup>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip="All projects" render={<Link href="/workspace" onNavigate={closeMobile} />}>
              <ArrowLeft aria-hidden="true" /><span>All projects</span><LinkPending />
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>
      <SidebarGroup className="pt-0">
        <SidebarMenu>
          <SidebarMenuItem>
            {canSwitch ? (
              <DropdownMenu>
                <DropdownMenuTrigger render={<SidebarMenuButton
                  aria-label={`Switch project, ${project.name}`}
                  tooltip={compact ? project.name : undefined}
                  className="h-9 text-sm font-semibold"
                />}>
                  <Folder aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate" title={project.name}>{project.name}</span>
                  <ChevronsUpDown aria-hidden="true" className="group-data-[collapsible=icon]:hidden" />
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  data-workspace-popup
                  align="start"
                  side={compact ? "right" : "bottom"}
                  sideOffset={4}
                  className="w-60 max-w-[calc(100vw-2rem)] p-1"
                >
                  <DropdownMenuGroup>
                    <DropdownMenuLabel className="text-xs text-muted-foreground">Switch project</DropdownMenuLabel>
                    <div className="max-h-60 overflow-y-auto overscroll-contain">
                      {projects.map(item => (
                        <DropdownMenuItem
                          key={item.id}
                          disabled={item.id === project.id}
                          render={item.id === project.id ? undefined : <Link href={`/workspace/${item.id}`} onNavigate={closeMobile} />}
                          className="min-h-9 gap-2 rounded-md px-2"
                        >
                          <Folder aria-hidden="true" className="shrink-0" />
                          <span className="min-w-0 flex-1 truncate" title={item.name}>{item.name}</span>
                          {item.id === project.id && <Check className="shrink-0" aria-label="Active project" />}
                        </DropdownMenuItem>
                      ))}
                    </div>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <div className="flex h-9 min-w-0 items-center gap-2 px-2 text-sm font-semibold" title={project.name}>
                <Folder className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate group-data-[collapsible=icon]:sr-only">{project.name}</span>
              </div>
            )}
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton isActive={!projectPage} tooltip="Overview"
              render={<Link aria-current={projectPage ? undefined : "page"} href={overview} onNavigate={closeMobile} />}>
              <LayoutDashboard aria-hidden="true" /><span>Overview</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          {project.canReadEmail && <SidebarMenuItem>
            <SidebarMenuButton isActive={projectPage === "inbox"} tooltip="Inbox" render={<Link
              href={overview + "/inbox"} aria-current={projectPage === "inbox" ? "page" : undefined}
              onNavigate={closeMobile} prefetch={false}
            />}>
              <Inbox aria-hidden="true" /><span>Inbox</span><LinkPending />
            </SidebarMenuButton>
          </SidebarMenuItem>}
          {project.canChange && <SidebarMenuItem>
            <SidebarMenuButton isActive={projectPage === "settings"} tooltip="Project settings" render={<Link
              href={overview + "/settings"} aria-current={projectPage === "settings" ? "page" : undefined} onNavigate={closeMobile}
            />}>
              <Settings2 aria-hidden="true" /><span>Project settings</span><LinkPending />
            </SidebarMenuButton>
          </SidebarMenuItem>}
          {owner && <SidebarMenuItem>
            <SidebarMenuButton isActive={projectPage === "access"} tooltip="Project access" render={<Link
              href={overview + "/access"} aria-current={projectPage === "access" ? "page" : undefined} onNavigate={closeMobile}
            />}>
              <ShieldCheck aria-hidden="true" /><span>Project access</span><LinkPending />
            </SidebarMenuButton>
          </SidebarMenuItem>}
        </SidebarMenu>
      </SidebarGroup>
    </>
  )
}
