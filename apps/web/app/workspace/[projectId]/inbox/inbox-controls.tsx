"use client"

import { useRouter } from "next/navigation"
import { useLayoutEffect, useRef, useTransition, type ReactNode } from "react"
import { LoaderCircle, Search, X } from "lucide-react"
import { Input } from "@workspace/ui/components/input"
import { inboxPath, inboxSearch } from "./inbox-path"

export function InboxSearch({ projectId, query, selected, cursor }: {
  projectId: string; query: string; selected?: string; cursor?: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const input = useRef<HTMLInputElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const currentPath = inboxPath(projectId, { q: query, emailId: selected, cursor })
  const requestedPath = useRef(currentPath)

  useLayoutEffect(() => {
    if (pending || timer.current !== undefined) return
    requestedPath.current = currentPath
    if (input.current && inboxSearch(input.current.value) !== query) input.current.value = query
  }, [currentPath, pending, query])

  useLayoutEffect(() => {
    function cancel() {
      clearTimeout(timer.current)
      timer.current = undefined
    }
    function navigate(event: MouseEvent) {
      if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null
      if (link instanceof HTMLAnchorElement && (!link.target || link.target === "_self") &&
        link.origin === window.location.origin &&
        (link.pathname !== window.location.pathname || link.search !== window.location.search)) cancel()
    }
    document.addEventListener("click", navigate, true)
    window.addEventListener("popstate", cancel)
    return () => {
      cancel()
      document.removeEventListener("click", navigate, true)
      window.removeEventListener("popstate", cancel)
    }
  }, [projectId])

  function apply(value: string) {
    clearTimeout(timer.current)
    timer.current = undefined
    const path = inboxPath(projectId, { q: inboxSearch(value) })
    if (path === requestedPath.current) return
    requestedPath.current = path
    start(() => router.replace(path, { scroll: false }))
  }

  return (
    <form action={inboxPath(projectId)} aria-label="Filter inbox" aria-busy={pending} className="relative"
      onSubmit={event => {
        event.preventDefault()
        apply(input.current?.value ?? "")
      }}>
      <Input ref={input} data-inbox-filter name="q" type="search" maxLength={120} defaultValue={query} aria-label="Filter by sender or subject"
        placeholder="Sender or subject"
        className="peer min-h-10 rounded-evidence px-9 [&::-webkit-search-cancel-button]:hidden"
        onChange={event => {
          const value = event.currentTarget.value
          clearTimeout(timer.current)
          timer.current = setTimeout(() => apply(value), 300)
        }} />
      <Search aria-hidden="true" className="pointer-events-none absolute inset-s-3 top-1/2 size-4 -translate-y-1/2 text-muted-ink" />
      {pending ? (
        <span role="status" className="absolute inset-e-3 top-1/2 -translate-y-1/2 text-muted-ink">
          <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
          <span className="sr-only">Filtering emails…</span>
        </span>
      ) : (
        <button type="button" aria-label="Clear filter"
          className="absolute inset-e-0 top-0 grid size-10 place-items-center rounded-evidence text-muted-ink hover:text-pine focus-visible:outline-2 focus-visible:outline-ring peer-placeholder-shown:invisible"
          onClick={() => {
            if (input.current) {
              input.current.value = ""
              input.current.focus()
            }
            apply("")
          }}>
          <X aria-hidden="true" className="size-4" />
        </button>
      )}
    </form>
  )
}

// Store only scroll position and the last focused row, scoped to this workspace, project and result page.
const positions = new Map<string, { top: number; row?: string }>()

function remember(key: string, top: number, row?: string) {
  const previous = positions.get(key)
  positions.delete(key)
  positions.set(key, { top, row: row ?? previous?.row })
  if (positions.size > 30) {
    const oldest = positions.keys().next().value
    if (oldest !== undefined) positions.delete(oldest)
  }
}

export function InboxListViewport({ viewKey, selected, children }: { viewKey: string; selected?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const pane = ref.current
    if (!pane) return
    function restore(viewport: HTMLDivElement, focus: boolean) {
      const saved = positions.get(viewKey)
      viewport.scrollTop = saved?.top ?? 0
      if (focus && !selected && saved?.row && !viewport.ownerDocument.activeElement?.hasAttribute("data-inbox-filter")) {
        Array.from(viewport.querySelectorAll<HTMLAnchorElement>("[data-email-row]"))
          .find(link => link.dataset.emailRow === saved.row)?.focus({ preventScroll: true })
      }
    }
    let visible = Boolean(pane.getClientRects().length)
    if (visible) restore(pane, true)
    const observer = new ResizeObserver(() => {
      const nowVisible = Boolean(pane.getClientRects().length)
      if (nowVisible && !visible) restore(pane, false)
      visible = nowVisible
    })
    observer.observe(pane)
    return () => {
      observer.disconnect()
    }
  }, [selected, viewKey])
  return (
    <div ref={ref} className="min-h-0 flex-1 scroll-pt-9 overflow-y-auto overscroll-contain"
      onScroll={event => {
        const pane = event.currentTarget
        if (pane.getClientRects().length) remember(viewKey, pane.scrollTop)
      }}
      onFocusCapture={event => {
        const row = event.target.closest<HTMLElement>("[data-email-row]")?.dataset.emailRow
        if (row) remember(viewKey, event.currentTarget.scrollTop, row)
      }}
      onClickCapture={event => {
        if (!(event.target instanceof Element)) return
        const row = event.target.closest<HTMLElement>("[data-email-row]")?.dataset.emailRow
        if (row) remember(viewKey, event.currentTarget.scrollTop, row)
      }}
      onKeyDown={event => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
          (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End")) return
        const links = Array.from(event.currentTarget.querySelectorAll<HTMLAnchorElement>("[data-email-row]"))
        const index = links.findIndex(link => link === event.target)
        const next = index < 0 ? undefined : event.key === "Home" ? links[0] : event.key === "End" ? links.at(-1)
          : links[index + (event.key === "ArrowDown" ? 1 : -1)]
        if (next) { event.preventDefault(); next.focus() }
      }}>
      {children}
    </div>
  )
}

export function InboxReaderViewport({ selected, children }: { selected?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const pane = ref.current
    if (!pane) return
    pane.scrollTop = 0
    if (selected && pane.closest("[data-inbox-reader]")?.querySelector("[data-inbox-back]")?.getClientRects().length) {
      pane.querySelector<HTMLElement>("[data-inbox-reader-title]")?.focus({ preventScroll: true })
    }
  }, [selected])
  return <div ref={ref} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
}
