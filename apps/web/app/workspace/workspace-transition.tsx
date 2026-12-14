"use client"

import { Layers2 } from "lucide-react"
import { usePathname, useRouter } from "next/navigation"
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { Button } from "@workspace/ui/components/button"
import { useWorkspace } from "./workspace-provider"

type Target = { id: string; name: string }
type Handoff = { target: Target; phase: "activating" | "opening"; startedAt: number }
type Receipt = { orgId: string; failed: boolean; heading: HTMLElement }
type TransitionContext = {
  begin: (target: Target) => { opened: () => void; failed: () => void } | null
  publish: (receipt: Receipt) => void
}

const Context = createContext<TransitionContext | null>(null)

export function useWorkspaceTransition() {
  const context = useContext(Context)
  if (!context) throw new Error("WorkspaceTransition is required")
  return context
}

export function WorkspaceTransition({ children }: { children: ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const [handoff, setHandoff] = useState<Handoff | null>(null)
  const active = useRef<Handoff | null>(null)
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const focusOnReveal = useRef<HTMLElement | null>(null)
  const recovery = useRef<HTMLButtonElement>(null)
  const publish = useCallback((next: Receipt) => setReceipt(next), [])

  function openProjects() {
    if (pathname !== "/workspace") router.replace("/workspace")
    router.refresh()
  }

  function begin(target: Target) {
    if (active.current) return null
    const attempt: Handoff = { target, phase: "activating", startedAt: Date.now() }
    active.current = attempt
    setElapsed(0)
    setHandoff(attempt)
    return {
      opened() {
        if (active.current !== attempt) return
        const opening: Handoff = { ...attempt, phase: "opening" }
        active.current = opening
        setHandoff(opening)
        openProjects()
      },
      failed() {
        if (active.current !== attempt) return
        active.current = null
        setHandoff(null)
      },
    }
  }

  const isMatch = handoff?.phase === "opening" && pathname === "/workspace"
    && receipt?.orgId === handoff.target.id && receipt.heading.isConnected
  const isReady = isMatch && !receipt.failed
  const failed = isMatch && receipt.failed
  const [showCover, setShowCover] = useState(false)

  useEffect(() => {
    if (!handoff) return
    const timers = [180, 4500, 12000].map(delay =>
      window.setTimeout(() => setElapsed(Date.now() - handoff.startedAt),
        Math.max(0, handoff.startedAt + delay - Date.now())))
    return () => timers.forEach(window.clearTimeout)
  }, [handoff])

  useLayoutEffect(() => {
    if (!isReady || !receipt) return
    focusOnReveal.current = receipt.heading
    active.current = null
    setHandoff(null)
  }, [isReady, receipt])

  useLayoutEffect(() => {
    if (!handoff && focusOnReveal.current) {
      focusOnReveal.current.focus()
      focusOnReveal.current = null
    }
  }, [handoff])

  const needsRecovery = Boolean(failed || elapsed >= 12000)
  useEffect(() => {
    if (handoff && needsRecovery) recovery.current?.focus()
  }, [handoff, needsRecovery, showCover])

  // Keep the cover visible across activation and route refresh once it appears.
  useLayoutEffect(() => {
    if (!handoff) setShowCover(false)
    else if (elapsed >= 180 || needsRecovery) setShowCover(true)
  }, [handoff, elapsed, needsRecovery])

  function retryOpening() {
    if (!handoff || handoff.phase !== "opening") return
    const retry = { ...handoff, startedAt: Date.now() }
    active.current = retry
    setReceipt(null)
    setElapsed(0)
    setHandoff(retry)
    openProjects()
  }

  const title = handoff ? "Opening " + handoff.target.name + "…" : ""
  const detail = failed ? "The workspace was opened, but its projects couldn’t load."
    : needsRecovery ? "This is taking longer than expected."
    : elapsed >= 4500 ? "Still getting your workspace ready."
    : "Getting Projects ready for you."

  return (
    <Context.Provider value={{ begin, publish }}>
      <div inert={Boolean(handoff)} aria-busy={Boolean(handoff)}>{children}</div>
      <div role="status" className={handoff && !showCover
        ? "fixed top-3 left-1/2 z-[110] max-w-[90vw] -translate-x-1/2 truncate rounded-full border border-line bg-sheet px-4 py-2 text-sm text-ink"
        : "sr-only"}>
        {handoff && (showCover ? title + " " + detail : title)}
      </div>
      {handoff && showCover && (
        <div className="fixed inset-0 z-[110] grid place-items-center overflow-y-auto bg-paper px-6 py-8 text-ink motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200">
          <div className="grid w-full max-w-md justify-items-center gap-3 text-center">
            <div className="mb-3 grid size-16 place-items-center rounded-landing-panel border border-line bg-mint text-mint-ink motion-safe:animate-pulse">
              <Layers2 className="size-8" strokeWidth={1.5} aria-hidden="true" />
            </div>
            <p className="wrap-anywhere text-2xl font-semibold tracking-tight sm:text-3xl">{title}</p>
            <p className="text-sm text-muted-ink">{detail}</p>
            {needsRecovery && (
              <Button ref={recovery} className="mt-2 min-h-11 rounded-evidence px-4"
                onClick={handoff.phase === "opening" ? retryOpening : () => window.location.reload()}>
                {handoff.phase === "opening" ? "Retry opening" : "Reload page"}
              </Button>
            )}
          </div>
        </div>
      )}
    </Context.Provider>
  )
}

export function WorkspaceProjectsHeading({ orgId, failed }: { orgId: string; failed: boolean }) {
  const { publish } = useWorkspaceTransition()
  const sidebarOrgId = useWorkspace(state => state.workspace.id)
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    if (heading.current && sidebarOrgId === orgId) publish({ orgId, failed, heading: heading.current })
  }, [orgId, sidebarOrgId, failed, publish])
  return <h2 ref={heading} id="workspace-projects" tabIndex={-1} className="text-2xl font-semibold tracking-[-.045em]">Projects</h2>
}
