"use client"

import { useOrganizationList } from "@clerk/nextjs"
import { useRouter } from "next/navigation"
import { useRef, useState, useTransition, type FormEvent } from "react"
import { CheckIcon, ChevronsUpDownIcon, LoaderCircle, PlusIcon } from "lucide-react"
import { initials } from "@/app/workspace/profile-summary"
import { roleLabel } from "@/src/stores/workspace-ui-store"
import { useWorkspace } from "@/app/workspace/workspace-provider"
import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui/components/avatar"
import { Button } from "@workspace/ui/components/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@workspace/ui/components/dropdown-menu"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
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
  const open = useWorkspace(state => state.dialog === "workspace")
  const setDialog = useWorkspace(state => state.setDialog)
  const { isMobile, setOpenMobile, state } = useSidebar()
  const compact = !isMobile && state === "collapsed"
  const router = useRouter()
  const { isLoaded, userMemberships, setActive, createOrganization } = useOrganizationList({
    userMemberships: { infinite: true },
  })
  const [name, setName] = useState("")
  const [pending, setPending] = useState(false)
  const [switchPending, startSwitch] = useTransition()
  const [switchingId, setSwitchingId] = useState<string>()
  const switching = switchPending && Boolean(switchingId)
  const [switchError, setSwitchError] = useState("")
  const selecting = useRef(false)
  const [error, setError] = useState("")
  const [createdId, setCreatedId] = useState<string>()
  const busy = useRef(false)
  const trigger = useRef<HTMLButtonElement>(null)

  async function run(operation: () => Promise<void>) {
    if (busy.current) return
    busy.current = true
    setPending(true)
    setError("")
    try { await operation() } catch {
      setError(createdId
        ? "The workspace was created. Try opening it again."
        : "Couldn’t complete that workspace request. Try again.")
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  async function activate(id: string) {
    if (!setActive) return
    await setActive({ organization: id })
    setDialog(null)
    setOpenMobile(false)
    router.replace("/workspace")
    router.refresh()
  }

  function switchWorkspace(id: string) {
    if (!setActive || id === workspace.id || selecting.current || switching || pending) return
    selecting.current = true
    setSwitchError("")
    setSwitchingId(id)
    startSwitch(async () => {
      try {
        await setActive({ organization: id })
        startSwitch(() => {
          router.replace("/workspace")
          router.refresh()
        })
      } catch {
        setSwitchError("Couldn’t switch workspaces. Try again.")
      } finally {
        selecting.current = false
      }
    })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = name.trim()
    if (!createOrganization || !setActive) return
    if (!value || [...value].length > 128) {
      setError("Enter a workspace name of 1–128 characters.")
      return
    }
    await run(async () => {
      const id = createdId ?? (await createOrganization({ name: value })).id
      setCreatedId(id)
      try { await activate(id) } catch { setError("The workspace was created. Try opening it again.") }
    })
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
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
              <span className="truncate text-xs">{workspace.role}</span>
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
                {userMemberships.data?.map(({ organization, role }) => (
                  <DropdownMenuItem key={organization.id} disabled={switching || pending} className="min-h-12 gap-2 px-2 py-1"
                    closeOnClick={organization.id === workspace.id} onClick={() => switchWorkspace(organization.id)}>
                    <WorkspaceAvatar id={organization.id} name={organization.name} imageUrl={organization.imageUrl} />
                    <span className="grid min-w-0 flex-1">
                      <span className="truncate font-medium">{organization.name}</span>
                      <span className="truncate text-xs text-muted-foreground">{roleLabel(role)}</span>
                    </span>
                    {switching && switchingId === organization.id
                      ? <LoaderCircle className="size-4 shrink-0 motion-safe:animate-spin" aria-label="Switching" />
                      : organization.id === workspace.id && <CheckIcon className="size-4 shrink-0" aria-label="Active workspace" />}
                  </DropdownMenuItem>
                ))}
                {userMemberships.hasNextPage && <DropdownMenuItem disabled={switching || userMemberships.isFetching} closeOnClick={false} onClick={() => userMemberships.fetchNext()}>Show more workspaces</DropdownMenuItem>}
              </div>
            </DropdownMenuGroup>
            {switchError && <p role="alert" className="px-2 py-1 text-xs text-destructive">{switchError}</p>}
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem disabled={!isLoaded || pending || switching} className="gap-2 p-2"
                onClick={() => {
                  setName("")
                  setError("")
                  setCreatedId(undefined)
                  setDialog("workspace")
                }}>
                <div className="flex size-6 items-center justify-center rounded-md border bg-transparent"><PlusIcon className="size-4" /></div>
                <div className="font-medium text-muted-foreground">Create workspace</div>
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        {!open && error && <p role="alert" className="px-2 text-xs text-destructive group-data-[collapsible=icon]:sr-only">{error}</p>}
        <Dialog open={open} onOpenChange={next => { if (!next && !pending) setDialog(null) }}>
          <DialogContent data-workspace-popup finalFocus={trigger} showCloseButton={!pending} className="motion-reduce:animate-none">
            <DialogHeader><DialogTitle>Create workspace</DialogTitle><DialogDescription>Give your workspace a name.</DialogDescription></DialogHeader>
            <form onSubmit={submit} aria-busy={pending} className="grid gap-4">
              <div className="grid gap-2">
                <Label htmlFor="sidebar-workspace-name">Workspace name</Label>
                <Input id="sidebar-workspace-name" value={name} onChange={event => setName(event.currentTarget.value)}
                  className="h-11" required disabled={pending || Boolean(createdId)} />
              </div>
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <DialogFooter>
                <Button type="button" variant="outline" disabled={pending} onClick={() => setDialog(null)} className="min-h-11">Cancel</Button>
                <Button type="submit" disabled={pending || !name.trim()} className="min-h-11">{pending && <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" />}{pending ? "Working…" : createdId ? "Open workspace" : "Create workspace"}</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
