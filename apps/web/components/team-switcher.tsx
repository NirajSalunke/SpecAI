"use client"

import { useOrganizationList } from "@clerk/nextjs"
import { useRef, useState } from "react"
import { CheckIcon, ChevronsUpDownIcon, LoaderCircle, PlusIcon } from "lucide-react"
import { initials } from "@/app/workspace/profile-summary"
import { useWorkspaceTransition } from "@/app/workspace/workspace-transition"
import { useWorkspace } from "@/app/workspace/workspace-provider"
import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui/components/avatar"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@workspace/ui/components/dropdown-menu"
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@workspace/ui/components/sidebar"
import { Skeleton } from "@workspace/ui/components/skeleton"

function WorkspaceAvatar({ name, imageUrl, id }: { name: string; imageUrl?: string | null; id: string }) {
  let image = imageUrl || undefined
  if (image && URL.canParse(image)) {
    const url = new URL(image)
    if (url.protocol === "https:" && url.hostname === "img.clerk.com") {
      url.searchParams.set("width", "64")
      url.searchParams.set("height", "64")
      url.searchParams.set("fit", "crop")
      image = url.href
    }
  }
  const tint = Array.from(id).reduce((hash, char) => (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0, 0) % 3
  return <Avatar className="size-8 overflow-hidden rounded-md after:hidden">
    {image && <AvatarImage src={image} alt="" className="rounded-none object-cover" />}
    <AvatarFallback data-workspace-avatar-tint={tint} className="rounded-none">{initials(name)}</AvatarFallback>
  </Avatar>
}

export function TeamSwitcher() {
  const workspace = useWorkspace(state => state.workspace)
  const activeRoleLabel = workspace.role ?? "Access unavailable"
  const setDrawer = useWorkspace(state => state.setDrawer)
  const { isMobile, setOpenMobile, state } = useSidebar()
  const compact = !isMobile && state === "collapsed"
  const { begin } = useWorkspaceTransition()
  const { isLoaded, userMemberships, setActive } = useOrganizationList({
    userMemberships: { infinite: true },
  })
  const [switchingId, setSwitchingId] = useState<string>()
  const switching = Boolean(switchingId)
  const [switchError, setSwitchError] = useState("")
  const trigger = useRef<HTMLButtonElement>(null)

  const createRequested = useRef(false)

  function handleMenuTransition(menuOpen: boolean) {
    if (menuOpen || !createRequested.current) return
    createRequested.current = false
    if (!isMobile) {
      setDrawer("workspace", trigger.current)
      return
    }

    const sidebar = trigger.current?.closest('[data-sidebar="sidebar"][data-mobile="true"]')
    const opener = document.querySelector<HTMLElement>("[data-workspace-sidebar-trigger]")
    if (sidebar?.isConnected) {
      // Wait until the sheet finishes exiting and releases its focus trap.
      const observer = new MutationObserver(() => {
        if (sidebar.isConnected) return
        observer.disconnect()
        setDrawer("workspace", opener)
      })
      observer.observe(sidebar.ownerDocument.body, { childList: true, subtree: true })
    } else {
      setDrawer("workspace", opener)
    }
    setOpenMobile(false)
  }

  async function switchWorkspace(id: string, name: string) {
    if (!setActive || id === workspace.id || switching) return
    const handoff = begin({ id, name })
    if (!handoff) return
    setSwitchError("")
    setSwitchingId(id)
    try {
      await setActive({ organization: id })
      setOpenMobile(false)
      handoff.opened()
    } catch {
      handoff.failed()
      setSwitchError("Couldn’t switch workspaces. Try again.")
      requestAnimationFrame(() => trigger.current?.focus())
    } finally {
      setSwitchingId(undefined)
    }
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu onOpenChangeComplete={handleMenuTransition}>
          <DropdownMenuTrigger render={<SidebarMenuButton ref={trigger} size="lg"
            aria-label={switching ? "Switching workspace" : `Switch workspace, ${workspace.name}`}
            aria-busy={switching || !isLoaded}
            tooltip={compact ? (switching ? "Switching workspace" : workspace.name) : undefined}
            className="data-open:bg-sidebar-accent data-open:text-sidebar-accent-foreground" />}>
            {switching || !isLoaded
              ? <Skeleton className="size-8 shrink-0 rounded-md motion-reduce:animate-none" />
              : <WorkspaceAvatar id={workspace.id} name={workspace.name} imageUrl={workspace.imageUrl} />}
            <div className="grid min-w-0 flex-1 text-left text-sm leading-tight">
              <span className="truncate font-medium">{switching ? "Switching…" : workspace.name}</span>
              <span className="truncate text-xs">{activeRoleLabel}</span>
            </div>
            <ChevronsUpDownIcon className="ml-auto" aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent data-workspace-popup
            className="min-w-[min(13rem,calc(100vw-3.5rem))] max-w-[calc(100vw-3.5rem)]"
            align="start" alignOffset={compact ? 64 : 0} side={compact ? "right" : "bottom"} sideOffset={4}>
            <DropdownMenuGroup>
              <DropdownMenuLabel className="text-xs text-muted-foreground">Workspaces</DropdownMenuLabel>
              <div className="max-h-60 overflow-y-auto overscroll-contain">
                {!isLoaded || userMemberships.isLoading ? <Skeleton className="mx-2 my-1 h-12 motion-reduce:animate-none" /> : null}
                {userMemberships.isError && <DropdownMenuItem closeOnClick={false} onClick={() => void userMemberships.revalidate()}>Couldn’t load workspaces. Retry</DropdownMenuItem>}
                {userMemberships.data?.map(({ organization }) => (
                  <DropdownMenuItem key={organization.id} disabled={switching} className="min-h-12 gap-2 px-2 py-1"
                    onClick={() => void switchWorkspace(organization.id, organization.name)}>
                    <WorkspaceAvatar id={organization.id} name={organization.name} imageUrl={organization.imageUrl} />
                    <span className="grid min-w-0 flex-1">
                      <span className="truncate font-medium">{organization.name}</span>
                      {organization.id === workspace.id &&
                        <span className="truncate text-xs text-muted-foreground">{activeRoleLabel}</span>}
                    </span>
                    {switching && switchingId === organization.id
                      ? <LoaderCircle className="size-4 shrink-0 motion-safe:animate-spin" aria-label="Switching" />
                      : organization.id === workspace.id && <CheckIcon className="size-4 shrink-0" aria-label="Active workspace" />}
                  </DropdownMenuItem>
                ))}
                {userMemberships.hasNextPage && <DropdownMenuItem disabled={switching || userMemberships.isFetching} closeOnClick={false} onClick={() => userMemberships.fetchNext()}>Show more workspaces</DropdownMenuItem>}
              </div>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem disabled={!isLoaded || switching} className="gap-2 p-2"
                onClick={() => { createRequested.current = true }}>
                <div className="flex size-6 items-center justify-center rounded-md border bg-transparent"><PlusIcon className="size-4" /></div>
                <div className="font-medium text-muted-foreground">Create workspace</div>
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        {switchError && <p role="alert" className="px-2 py-1 text-xs text-destructive group-data-[collapsible=icon]:sr-only">{switchError}</p>}
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
