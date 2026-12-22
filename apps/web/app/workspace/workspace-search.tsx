"use client"

import { useRouter } from "next/navigation"
import { useEffect, useMemo, useRef, useState } from "react"
import { ArrowUpRight, FileText, Folder, Inbox, LoaderCircle, Mail, Paperclip, Search, Settings2, ShieldCheck, User, X } from "lucide-react"
import type { WorkspaceSearchHit } from "@workspace/db"
import { Button } from "@workspace/ui/components/button"
import { Command, CommandInput, CommandItem } from "@workspace/ui/components/command"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@workspace/ui/components/dialog"
import { useWorkspace } from "./workspace-provider"
import { matchesWorkspaceSearch, workspaceContentGroups, workspaceSearchGroups,
  type WorkspaceSearchGroup, type WorkspaceSearchResult } from "./workspace-search-results"

const icons = { project: Folder, page: FileText, inbox: Inbox, settings: Settings2, access: ShieldCheck,
  email: Mail, attachment: Paperclip, role: ShieldCheck, member: User }

type SearchResponse = {
  org: string
  query: string
  revision: number
  hits: WorkspaceSearchHit[] | null
  denied?: boolean
}

export function WorkspaceSearch() {
  const router = useRouter()
  const projects = useWorkspace(state => state.projects)
  const owner = useWorkspace(state => state.workspace.role === "Owner")
  const workspaceName = useWorkspace(state => state.workspace.name)
  const org = useWorkspace(state => state.workspace.id)
  const [open, setOpen] = useState(false)
  const [{ inputValue, revision }, setInput] = useState({ inputValue: "", revision: 0 })
  const [response, setResponse] = useState<SearchResponse | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const previousFocus = useRef<HTMLElement | null>(null)
  const localGroups = useMemo(() => workspaceSearchGroups(projects, owner), [projects, owner])
  const query = inputValue.trim().replace(/\s+/gu, " ")
  const remote = open && query.length >= 2
  const current = remote && response?.org === org && response.query === query && response.revision === revision ? response : null
  const pending = remote && !current
  const denied = current?.denied === true
  const failed = current?.hits === null && !denied
  const local = localGroups.flatMap(group => {
    if (remote && group.label === "Projects") return []
    const items = group.items.filter(item => matchesWorkspaceSearch(item, query))
    return items.length ? [{ ...group, items }] : []
  })
  const groups = denied ? [] : [...workspaceContentGroups(current?.hits ?? []), ...local]

  useEffect(() => {
    if (!remote) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ org, q: query })
        const request = await fetch("/api/workspace/search?" + params, { signal: controller.signal, cache: "no-store" })
        if (request.status === 401 || request.status === 403) {
          if (!controller.signal.aborted) setResponse({ org, query, revision, hits: null, denied: true })
          return
        }
        if (!request.ok) throw new Error("Workspace search failed")
        const payload: { results: WorkspaceSearchHit[] } = await request.json()
        if (!controller.signal.aborted) setResponse({ org, query, revision, hits: payload.results })
      } catch {
        if (!controller.signal.aborted) setResponse({ org, query, revision, hits: null })
      }
    }, 250)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [org, query, remote, revision])

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey || event.shiftKey ||
        !(event.ctrlKey || event.metaKey) || event.key?.toLowerCase() !== "k") return
      if (trigger.current?.closest("[inert]") || document.querySelector('[aria-modal="true"]')) return

      event.preventDefault()
      const active = document.activeElement
      previousFocus.current = active instanceof HTMLElement && active !== document.body ? active : trigger.current
      setInput(state => ({ inputValue: "", revision: state.revision + 1 }))
      setResponse(null)
      setOpen(true)
    }
    window.addEventListener("keydown", shortcut)
    return () => window.removeEventListener("keydown", shortcut)
  }, [])

  return (
    <Dialog open={open} onOpenChange={next => {
      if (next) {
        previousFocus.current = trigger.current
        setInput(state => ({ inputValue: "", revision: state.revision + 1 }))
        setResponse(null)
      }
      setOpen(next)
    }}>
      <DialogTrigger render={<Button ref={trigger} type="button" variant="outline"
        aria-label="Search workspace" aria-keyshortcuts="Control+k Meta+k"
        className="size-11 justify-center gap-2 rounded-evidence border-sidebar-border bg-sheet px-2 text-muted-ink hover:text-ink @min-[34rem]:h-10 @min-[34rem]:w-[min(30cqi,19rem)] @min-[34rem]:justify-start" />}>
        <Search aria-hidden="true" className="size-4 shrink-0" />
        <span className="hidden min-w-0 flex-1 truncate text-start @min-[34rem]:inline">Search workspace</span>
        <kbd aria-hidden="true" className="hidden shrink-0 rounded border border-sidebar-border px-1 font-sans text-[10px] @min-[42rem]:inline">Ctrl/⌘ K</kbd>
      </DialogTrigger>
      <DialogContent showCloseButton={false} initialFocus={input}
        finalFocus={() => previousFocus.current?.isConnected ? previousFocus.current : trigger.current ?? true}
        data-workspace-popup data-workspace-search-dialog
        className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto overscroll-contain rounded-landing-panel p-0 sm:max-w-xl motion-reduce:animate-none">
        <DialogTitle className="sr-only">Search workspace</DialogTitle>
        <DialogDescription className="sr-only">Search {workspaceName}. Use arrow keys to choose a result and Enter to open it.</DialogDescription>
        <Command.Root<WorkspaceSearchResult> inline open={open} autoHighlight items={groups}
          inputValue={inputValue} onInputValueChange={value => {
            setInput(state => value === state.inputValue ? state : { inputValue: value, revision: state.revision + 1 })
          }} filter={null}
          itemToStringLabel={item => item.label} itemToStringValue={item => item.href}
          isItemEqualToValue={(item, value) => item.href === value.href}
          onValueChange={result => {
            if (!result) return
            setOpen(false)
            router.push(result.href)
          }}>
          <div className="flex min-w-0 items-center gap-3 border-b border-sidebar-border px-3.5 focus-within:border-pine">
            <Search aria-hidden="true" className="size-4 shrink-0 text-pine" />
            <CommandInput ref={input} aria-label="Search workspace content" placeholder="Find projects, emails, files…" maxLength={120} />
            <DialogClose render={<Button type="button" variant="ghost" size="icon" aria-label="Close search" className="size-11 shrink-0 rounded-evidence" />}>
              <X aria-hidden="true" className="size-4" />
            </DialogClose>
          </div>
          {!pending && !failed && !denied && <Command.Empty className="px-4 py-8 text-center text-sm text-muted-ink empty:hidden">No matching results.</Command.Empty>}
          <Command.List aria-busy={pending} className="min-h-0 max-h-[min(23rem,calc(100dvh-11rem))] overflow-y-auto overscroll-contain px-2 py-2 data-empty:hidden">
            {(group: WorkspaceSearchGroup) => (
              <Command.Group key={group.label} items={group.items} className="mb-1 last:mb-0">
                <Command.GroupLabel className="px-2.5 py-1 text-xs font-semibold text-muted-ink">{group.label}</Command.GroupLabel>
                <Command.Collection>
                  {(item: WorkspaceSearchResult) => {
                    const Icon = icons[item.kind]
                    return <CommandItem key={item.href} value={item}>
                      <Icon aria-hidden="true" className="size-4 shrink-0 text-pine" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium" title={item.label}>{item.label}</span>
                        {item.detail && <span className="block truncate text-xs text-muted-ink">{item.detail}</span>}
                      </span>
                      {item.project && <span className="max-w-[40%] truncate text-xs text-muted-ink" title={item.project}>{item.project}</span>}
                      <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-ink" />
                    </CommandItem>
                  }}
                </Command.Collection>
              </Command.Group>
            )}
          </Command.List>
        </Command.Root>
        {pending && <p role="status" className="flex items-center gap-2 px-4 py-3 text-sm text-muted-ink">
          <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" /> Searching workspace…
        </p>}
        {denied && <p role="alert" className="px-4 py-4 text-sm text-muted-ink">
          Workspace access could not be verified. Reopen the workspace and try again.
        </p>}
        {failed && <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
          <p role="alert" className="text-sm text-muted-ink">Workspace search is temporarily unavailable.</p>
          <Button type="button" variant="ghost" className="rounded-evidence" onClick={() => {
            input.current?.focus()
            setInput(state => ({ ...state, revision: state.revision + 1 }))
          }}>Retry</Button>
        </div>}
        <div aria-hidden="true" className="hidden gap-4 border-t border-sidebar-border px-4 py-2 text-xs text-muted-ink sm:flex">
          <span>↑ ↓ Navigate</span><span>↵ Open</span><span>Esc Close</span>
        </div>
      </DialogContent>
    </Dialog>
  )
}
