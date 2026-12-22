"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useLayoutEffect, useRef, useTransition, type ReactNode } from "react"
import { Search, X } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { inboxPath, inboxSearch } from "./inbox-path"

export function InboxSearch({ projectId, query }: { projectId: string; query: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const input = useRef<HTMLInputElement>(null)
  const submitted = useRef(false)
  useLayoutEffect(() => {
    if (submitted.current) {
      input.current?.focus({ preventScroll: true })
      submitted.current = false
    }
  }, [query])
  return (
    <form action={inboxPath(projectId)} aria-label="Search inbox" aria-busy={pending}
      onSubmit={event => {
        event.preventDefault()
        if (pending) return
        const q = inboxSearch(String(new FormData(event.currentTarget).get("q") ?? ""))
        submitted.current = q !== query
        start(() => router.push(inboxPath(projectId, { q }), { scroll: false }))
      }}>
      <div className="flex flex-wrap gap-2">
        <Input ref={input} key={query} name="q" type="search" maxLength={120} defaultValue={query} aria-label="Search by sender or subject"
          placeholder="Sender or subject" className="min-h-11 min-w-28 flex-1 rounded-evidence" />
        <Button type="submit" variant="outline" disabled={pending} className="min-h-11 rounded-evidence">
          <Search aria-hidden="true" />{pending ? "Searching…" : "Search"}
        </Button>
        {query && <Link href={inboxPath(projectId)} scroll={false}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-evidence text-pine hover:bg-wash focus-visible:outline-2 focus-visible:outline-ring" aria-label="Clear search">
          <X aria-hidden="true" className="size-4" />
        </Link>}
      </div>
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
      if (focus && !selected && saved?.row) {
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
    <div ref={ref} className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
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
