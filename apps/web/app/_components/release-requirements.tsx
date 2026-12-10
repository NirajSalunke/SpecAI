"use client"

import {
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react"
import {
  Bold,
  Check,
  FileText,
  History,
  Italic,
  Layers2,
  List,
  MessageSquare,
  Underline,
} from "lucide-react"
import { motion, useMotionValueEvent, useTransform } from "motion/react"
import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar"
import { Button } from "@workspace/ui/components/button"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/tabs"
import { LandingSurface, landingMono } from "./landing-ui"
import { Reveal, Sweep, type Scrub } from "./release-motion"
import { RippleAction } from "./ripple-action"

const reminder = "Send a reminder email after approval."
const action =
  "inline-flex min-h-8 items-center justify-center rounded-evidence border border-line px-2.5 text-xs font-medium"
const pill =
  "inline-flex items-center rounded-full border border-line px-2.5 py-1 text-xs font-medium"
const versionRow =
  "h-auto min-h-12 w-full flex-col items-start justify-center gap-0.5 rounded-evidence px-2 py-1.5 text-left whitespace-normal data-active:bg-sheet! data-active:text-ink!"

function Cursor({
  progress,
  agent,
  at,
}: {
  progress: Scrub
  agent?: boolean
  at: [number, number, number, number]
}) {
  const opacity = useTransform(progress, at, [0, 1, 1, 0])
  const x = useTransform(progress, [at[0], at[2]], [45, 0])
  const y = useTransform(progress, [at[0], at[2]], [-18, 0])
  return (
    <motion.span
      aria-hidden="true"
      style={{ opacity, x, y }}
      className={
        "pointer-events-none absolute top-0 right-2 z-10 flex items-start gap-1 " +
        (agent ? "text-red" : "text-pine")
      }
    >
      <svg viewBox="0 0 16 20" width="14" height="17" fill="currentColor">
        <path d="M1 1 14 11 8 12 5 18Z" />
      </svg>
      <span
        className={
          "rounded-full px-2 py-1 text-xs " +
          (agent ? "bg-rose text-red" : "bg-pine text-on-pine")
        }
      >
        {agent ? "SpecAI" : "Maya"}
      </span>
    </motion.span>
  )
}

function WorkflowChip({
  progress,
  label,
  at,
  active,
}: {
  progress: Scrub
  label: string
  at: number
  active?: boolean
}) {
  const opacity = useTransform(progress, [at - 0.06, at], [0, 1])
  return (
    <li className={pill + " gap-1.5 text-muted-ink"}>
      {active === false ? (
        <span className="size-3" />
      ) : (
        <motion.span
          aria-hidden="true"
          className="text-pine"
          style={{ opacity: active ? 1 : opacity }}
        >
          <Check size={12} />
        </motion.span>
      )}
      {label}
    </li>
  )
}

function SuggestionTwo({
  progress,
  pinned,
}: {
  progress: Scrub
  pinned: boolean
}) {
  const pending = useTransform(progress, [0.69, 0.74], [1, 0])
  const resolved = useTransform(progress, [0.71, 0.76], [0, 1])
  const before = useTransform(pending, (value) =>
    value > 0.02 ? "visible" : "hidden"
  )
  const after = useTransform(resolved, (value) =>
    value > 0.02 ? "visible" : "hidden"
  )
  return (
    <div className="relative grid rounded-evidence border border-line bg-sheet p-2.5 text-xs leading-relaxed">
      <motion.div
        className="[grid-area:1/1]"
        style={{ opacity: pending, visibility: before }}
      >
        <strong>SpecAI · Pending</strong>
        <p className="mt-1">Example suggested edit</p>
        <p aria-hidden="true" className="mt-2 flex gap-1.5">
          <span className={action}>Accept</span>
          <span className={action}>Reject</span>
        </p>
      </motion.div>
      <motion.div
        className="[grid-area:1/1]"
        style={{ opacity: resolved, visibility: after }}
      >
        <strong>SpecAI · Rejected by Maya</strong>
        <p className="mt-1">Out of scope for this release.</p>
        <p className="mt-1 text-muted-ink">No new version</p>
      </motion.div>
      {pinned && <Cursor progress={progress} at={[0.59, 0.65, 0.715, 0.77]} />}
    </div>
  )
}

export function Requirements({
  approved,
  pinned,
  progress,
  view,
  setView,
  approve,
  openCitation,
  original,
  proposed,
  followUps,
}: {
  approved: boolean
  pinned: boolean
  progress: Scrub
  view: string
  setView: (view: string) => void
  approve: () => void
  openCitation: () => void
  original: string
  proposed: string
  followUps: ReactNode
}) {
  const [rejected, setRejected] = useState(false)
  const [canReview, setCanReview] = useState(() => progress.get() >= 0.78)
  const decisionStatus = useRef<HTMLSpanElement>(null)
  const restoreDecisionFocus = useRef(false)
  const reviewReady = useTransform(progress, (value) => value >= 0.78)
  useMotionValueEvent(reviewReady, "change", setCanReview)
  useLayoutEffect(() => {
    if ((approved || rejected) && restoreDecisionFocus.current) {
      restoreDecisionFocus.current = false
      decisionStatus.current?.focus({ preventScroll: true })
    }
  }, [approved, rejected])
  const historical = view !== "change"
  const viewingV1 = view === "original"
  const showDiff = !historical && !approved && !rejected
  const handoff = useTransform(progress, [0.78, 0.9], [0, 1])
  const rejectionLine = useTransform(progress, [0.68, 0.76], [0, 1])
  const pendingCount = useTransform(progress, (value): string =>
    value >= 0.74 ? "1 change to review" : "2 changes to review"
  )
  const printedEdit = useTransform(progress, [0.24, 0.45], [0, proposed.length])
  const typed = useTransform(printedEdit, (length) =>
    proposed.slice(0, Math.round(length))
  )
  const pulse = pinned ? { opacity: [0.55, 0] } : { opacity: 0 }
  function accept(event: MouseEvent<HTMLElement>) {
    if (!showDiff || progress.get() < 0.78) {
      event.preventDefault()
      return
    }
    restoreDecisionFocus.current = true
    approve()
  }
  return (
    <Reveal progress={progress} at={[0, 0.15]} className="grid min-w-0">
      <LandingSurface className="flex min-w-0 flex-col shadow-[0_18px_45px_-32px_#061614aa]">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-4 py-3">
          <FileText aria-hidden="true" size={17} className="text-pine" />
          <strong className="mr-auto text-sm sm:text-base">
            Project requirements
          </strong>
          <span ref={decisionStatus} tabIndex={-1} className={pill}>
            {approved
              ? "Approved by Maya · v2"
              : rejected
                ? "Version 1 · Current"
                : "Suggesting"}
          </span>
          <div
            className="flex -space-x-1.5"
            aria-label="Collaborators Maya and SpecAI"
          >
            {["Maya", "SpecAI"].map((name) => (
              <span key={name} className="relative" title={name}>
                <Avatar className="size-7 border border-line">
                  <AvatarFallback className="bg-wash text-ink">
                    {name === "Maya" ? "M" : <Layers2 size={14} />}
                  </AvatarFallback>
                </Avatar>
                <i className="absolute right-0 bottom-0 size-2 rounded-full border border-sheet bg-pine" />
              </span>
            ))}
          </div>
          <span className={landingMono + " text-muted-ink"}>
            Example document
          </span>
        </header>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-paper px-4 py-2">
          <div aria-hidden="true" className="flex gap-2.5 pr-2 text-muted-ink">
            <Bold size={14} />
            <Italic size={14} />
            <Underline size={14} />
            <List size={14} />
          </div>
          <ol aria-label="Review workflow" className="flex flex-wrap gap-1">
            <WorkflowChip progress={progress} label="Evidence" at={0.15} />
            <WorkflowChip
              progress={progress}
              label="Suggested edit"
              at={0.45}
            />
            <WorkflowChip progress={progress} label="Review" at={0.78} />
            <WorkflowChip
              progress={progress}
              label="New version"
              at={1}
              active={approved}
            />
          </ol>
          {!approved && !rejected && (
            <Reveal
              progress={progress}
              at={[0.45, 0.6]}
              offset={4}
              className="ml-auto text-xs text-muted-ink"
            >
              <motion.span>{pendingCount}</motion.span>
            </Reveal>
          )}
        </div>
        <Tabs
          value={view}
          onValueChange={(value) => setView(String(value))}
          className="grid grow grid-cols-1 gap-0 bg-wash min-[640px]:grid-cols-[minmax(0,1fr)_minmax(12rem,29%)]"
        >
          <TabsContent
            value={view}
            className="row-start-1 m-0 min-w-0 p-3 sm:p-4"
          >
            <article
              data-release-paper
              className="mx-auto flex h-full min-h-96 w-full max-w-[720px] flex-col rounded-evidence border border-line bg-white px-[clamp(1rem,2.6vw,2.8rem)] py-6 text-[15px] leading-relaxed text-ink group-data-[compact=true]/release:py-4 dark:bg-sheet"
            >
              {historical && (
                <div className="mb-4 flex flex-wrap items-center gap-2 rounded-evidence border border-line bg-wash px-2.5 py-1 text-xs">
                  <span>Viewing version {viewingV1 ? 1 : 2}</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="min-h-8 text-pine"
                    onClick={() => setView("change")}
                  >
                    Back to current
                  </Button>
                </div>
              )}
              <p className="text-[clamp(1.75rem,2.2vw,2rem)] leading-tight font-semibold tracking-tight">
                Project requirements
              </p>
              <p className="mt-1 text-xs text-muted-ink">
                Release planning · Reviewer Maya
              </p>
              <h3 className="mt-5 text-xl font-semibold tracking-tight">
                Release scope
              </h3>
              {showDiff ? (
                <div className="relative mt-3 grid rounded-evidence border-l-[3px] border-pine bg-wash/50 p-2.5">
                  <p className="relative isolate">
                    <Sweep
                      progress={progress}
                      at={[0.15, 0.33]}
                      className="absolute inset-0 -z-10 rounded bg-rose"
                    />
                    <Sweep
                      progress={progress}
                      at={[0.21, 0.39]}
                      className="absolute inset-x-0 top-1/2 h-px bg-red"
                    />
                    {original}
                  </p>
                  <p className="relative isolate mt-2 rounded bg-mint/30 px-1">
                    <span className="invisible" aria-hidden="true">
                      {proposed}
                    </span>
                    <span className="sr-only">{proposed}</span>
                    <motion.span
                      className="absolute inset-0 px-1"
                      aria-hidden="true"
                    >
                      {typed}
                    </motion.span>
                  </p>
                  {pinned && (
                    <Cursor
                      progress={progress}
                      agent
                      at={[0.12, 0.18, 0.32, 0.44]}
                    />
                  )}
                  <Reveal
                    progress={progress}
                    at={[0.45, 0.6]}
                    offset={4}
                    className="relative -order-1 mb-2 flex flex-wrap items-center gap-1.5"
                  >
                    <span
                      className={
                        landingMono + " mr-auto text-xs text-muted-ink"
                      }
                    >
                      −1 +1
                    </span>
                    {pinned && (
                      <motion.span
                        className="mr-auto rounded-full bg-mint px-2 text-xs text-mint-ink"
                        style={{ opacity: handoff }}
                      >
                        <svg
                          aria-hidden="true"
                          className="mr-1 inline size-3"
                          viewBox="0 0 16 20"
                          fill="currentColor"
                        >
                          <path d="M1 1 14 11 8 12 5 18Z" />
                        </svg>
                        Maya · Your turn
                      </motion.span>
                    )}
                    <RippleAction
                      className={action + " bg-pine text-on-pine"}
                      onClick={accept}
                      disabled={!canReview && pinned}
                    >
                      Accept
                    </RippleAction>
                    <Button
                      variant="outline"
                      className={action}
                      disabled={!canReview && pinned}
                      onClick={() => {
                        restoreDecisionFocus.current = true
                        setRejected(true)
                      }}
                    >
                      Reject
                    </Button>
                  </Reveal>
                </div>
              ) : (
                <div className="relative mt-3">
                  {historical && !viewingV1 && (
                    <p className="mb-2 border-l-2 border-red bg-rose px-2 py-1">
                      <del>{original}</del>
                    </p>
                  )}
                  <p
                    className={
                      historical && !viewingV1
                        ? "border-l-2 border-pine bg-mint/30 px-2 py-1"
                        : ""
                    }
                  >
                    {approved && !viewingV1 ? proposed : original}
                  </p>
                  {approved && !historical && (
                    <motion.span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded bg-mint"
                      initial={{ opacity: 0 }}
                      animate={pulse}
                      transition={{ duration: 0.18 }}
                    />
                  )}
                  {rejected && !historical && (
                    <Button
                      variant="ghost"
                      className="mt-2 min-h-8 text-xs text-pine"
                      onClick={() => setRejected(false)}
                    >
                      Undo rejection
                    </Button>
                  )}
                </div>
              )}
              {!historical && (
                <p className="relative mt-4 border-l border-line pl-2 text-sm text-muted-ink">
                  <span className="mr-2 font-medium">
                    Example suggested edit
                  </span>
                  <span className="relative">
                    {reminder}
                    <motion.span
                      aria-hidden="true"
                      className="absolute inset-x-0 top-1/2 h-px origin-left bg-red"
                      style={{ scaleX: rejectionLine }}
                    />
                  </span>
                </p>
              )}
              <div
                aria-hidden="true"
                className="mt-6 flex grow flex-col justify-around gap-4 py-3 group-data-[compact=true]/release:mt-4 group-data-[compact=true]/release:gap-2 group-data-[compact=true]/release:py-2"
              >
                {["w-11/12", "w-3/4", "w-10/12", "w-2/3"].map((width) => (
                  <div key={width} className="space-y-2 group-data-[compact=true]/release:space-y-1">
                    <div className={width + " h-2 rounded-full bg-line/65"} />
                    <div className="h-2 w-1/2 rounded-full bg-line/35" />
                  </div>
                ))}
              </div>
            </article>
          </TabsContent>
          <aside className="grid content-start gap-4 border-t border-line bg-paper p-3 min-[640px]:border-t-0 min-[640px]:border-l">
            <section aria-label="Version history">
              <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
                <History size={15} aria-hidden="true" />
                Version history
              </h3>
              <TabsList
                aria-label="Document history"
                className="grid h-auto! w-full gap-1 bg-transparent p-0"
              >
                {approved && (
                  <TabsTrigger value="approved" className={versionRow}>
                    <strong>
                      Version 2{" "}
                      <span className="font-normal text-pine">· Current</span>
                    </strong>
                    <span>Release scope updated</span>
                    <span className="text-muted-ink">
                      09:24 example · Approved by Maya
                    </span>
                  </TabsTrigger>
                )}
                <TabsTrigger value="original" className={versionRow}>
                  <strong>
                    Version 1{" "}
                    {!approved && (
                      <span className="font-normal text-pine">· Current</span>
                    )}
                  </strong>
                  <span>Original release scope</span>
                  <span className="text-muted-ink">09:12 example · Maya</span>
                </TabsTrigger>
                <TabsTrigger value="change" className={versionRow}>
                  Current document
                </TabsTrigger>
              </TabsList>
            </section>
            <Reveal
              progress={progress}
              at={[0.45, 0.6]}
              offset={6}
              className="grid gap-2"
            >
              <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                <MessageSquare size={15} aria-hidden="true" />
                Suggestions
              </h3>
              <div
                className={
                  "relative rounded-evidence border border-line bg-sheet p-2.5 text-xs leading-relaxed " +
                  (showDiff ? "border-dashed" : "")
                }
              >
                <strong>
                  SpecAI ·{" "}
                  {approved ? "Accepted" : rejected ? "Rejected" : "Pending"}
                </strong>
                <p className="mt-1">Release scope</p>
                <button
                  type="button"
                  onClick={openCitation}
                  className="mt-1.5 block border-l-2 border-pine pl-2 text-left font-medium text-pine hover:underline"
                >
                  From: Client email · Alex Chen
                </button>
                {pinned && showDiff && (
                  <Cursor
                    progress={progress}
                    agent
                    at={[0.29, 0.33, 0.44, 0.52]}
                  />
                )}
              </div>
              <SuggestionTwo progress={progress} pinned={pinned && !approved} />
            </Reveal>
            {approved && (
              <div className="flex flex-wrap gap-1">{followUps}</div>
            )}
          </aside>
        </Tabs>
      </LandingSurface>
    </Reveal>
  )
}
