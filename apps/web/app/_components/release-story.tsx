"use client"

import { useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react"
import {
  motion,
  MotionConfig,
  useMotionValue,
  useTransform,
} from "motion/react"
import { RotateCcw, MessageSquareCheck } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogClose,
} from "@workspace/ui/components/dialog"
import { SourceIcon } from "./source-icon"
import { approvalUpdate, TeamChat } from "./release-chat"
import { Checklist, Reveal, Sweep, type Scrub } from "./release-motion"
import { Requirements } from "./release-requirements"
import { releaseSteps, useReleaseLayout } from "./use-release-layout"
import { checkpoint, transitionHalf } from "./release-scroll"
import {
  LandingSurface,
  landingMono,
  panelHeading,
  panelTitle,
} from "./landing-ui"

const contextRow = "my-[.4rem] flex items-center gap-[.4rem] text-[.85rem]"
const messageLink = "text-[.85rem] underline underline-offset-[.22em]"
const panelPadding = "p-[clamp(1.25rem,3vw,3.5rem)]"
const current = "Include the approval step in this release."
const proposed = "Move the approval step to the next release."
const versionName = "Approval step deferred to next release"
const clientEmail = "Can we move the approval step to the next release?"
const stageWidth = "mx-auto w-[min(100%_-_2*clamp(1.25rem,4vw,5rem),105rem)]"
const stepNumber = ["01", "02", "03"] as const
const atmospheres = [
  "bg-[radial-gradient(ellipse_at_14%_45%,color-mix(in_srgb,var(--rose)_55%,transparent),transparent_72%)]",
  "bg-[radial-gradient(ellipse_at_15%_60%,color-mix(in_srgb,var(--mint)_22%,transparent),transparent_72%)]",
  "bg-[radial-gradient(ellipse_at_20%_65%,color-mix(in_srgb,var(--pine)_16%,transparent),transparent_74%)]",
]

function Atmosphere({ progress, index }: { progress: Scrub; index: number }) {
  const opacity = useTransform(() => {
    const point = progress.get() * 3 - index
    const enter =
      index === 0 ? 1 : Math.min(1, Math.max(0, (point + 0.06) / 0.12))
    const exit =
      index === 2 ? 1 : Math.min(1, Math.max(0, (1.06 - point) / 0.12))
    return Math.min(enter, exit)
  })
  const x = useTransform(progress, [index / 3, (index + 1) / 3], [-18, 24])
  return (
    <motion.div
      className={"absolute inset-0 " + atmospheres[index]}
      style={{ opacity }}
    >
      <motion.span
        className="absolute bottom-[-0.18em] left-[max(0.5rem,calc((100%_-_112rem)/2))] text-[clamp(12rem,20vw,32rem)] leading-none font-semibold tracking-[-.11em] text-ink/7 group-data-[compact=true]/release:text-[min(18vw,29dvh)]"
        style={{ x }}
      >
        {stepNumber[index]}
      </motion.span>
    </motion.div>
  )
}

function SourceContext({ progress }: { progress: Scrub }) {
  return (
    <div
      aria-hidden="true"
      className="mt-6 flex flex-wrap items-center gap-2 lg:mt-8"
    >
      {(["Gmail", "Jira", "Confluence"] as const).map((name, index) => (
        <SourceMarker
          key={name}
          progress={progress}
          name={name}
          index={index}
        />
      ))}
    </div>
  )
}

function SourceMarker({
  progress,
  index,
  name,
}: {
  progress: Scrub
  name: "Gmail" | "Jira" | "Confluence"
  index: number
}) {
  const start = 0.13 + index * 0.08
  const x = useTransform(
    progress,
    [start, start + 0.28],
    [index % 2 ? 32 : -32, 0]
  )
  const opacity = useTransform(progress, [start, start + 0.2], [0, 1])
  return (
    <motion.span
      className="inline-flex items-center gap-2 rounded-full border border-line bg-sheet px-3 py-2 text-sm shadow-[0_8px_18px_-15px_#09171799]"
      style={{ x, opacity }}
    >
      <SourceIcon name={name} size={16} />
      {name}
    </motion.span>
  )
}

function ForwardedEmail({
  approved,
  openCitation,
  progress,
}: {
  approved: boolean
  openCitation: () => void
  progress: Scrub
}) {
  const strokeDashoffset = useTransform(progress, [0.4, 0.7], [1, 0])
  const unread = useTransform(progress, [0.13, 0.25], [1, 0])
  const rise = useTransform(progress, [0, 0.15], [14, 0])
  return (
    <motion.div
      style={{ y: rise }}
      className="flex flex-col [&>div]:grow"
    >
      <LandingSurface className="flex flex-col shadow-[0_18px_45px_-32px_#061614aa]">
        <div className={panelTitle}>
          <SourceIcon name="Gmail" /> Forwarded message
        </div>
        <div className="grid grow sm:grid-cols-[minmax(8rem,21%)_minmax(0,1fr)]">
          <aside
            aria-label="Example inbox"
            className="border-b border-line bg-wash p-3 sm:border-r sm:border-b-0"
          >
            <p className={landingMono + " mb-3 text-muted-ink"}>Inbox</p>
            <Reveal
              progress={progress}
              at={[0.01, 0.2]}
              className="rounded-evidence border border-line bg-sheet p-2.5 text-sm"
            >
              <motion.span
                className="mr-1.5 inline-block size-2 rounded-full bg-pine"
                aria-hidden="true"
                style={{ opacity: unread }}
              />
              <strong>Maya</strong>
              <span className="block text-muted-ink">Fwd: Release scope</span>
            </Reveal>
            <div aria-hidden="true" className="mt-3 hidden space-y-3 sm:block">
              {[0, 1, 2].map((row) => (
                <div className="space-y-2 border-b border-line p-2" key={row}>
                  <div className="h-2 w-1/2 rounded bg-line" />
                  <div className="h-2 w-4/5 rounded bg-line/50" />
                </div>
              ))}
            </div>
          </aside>
          <Reveal
            progress={progress}
            at={[0.14, 0.25]}
            offset={6}
            className={
              panelPadding +
              " flex grow flex-col justify-evenly gap-3 [@media(min-width:1024px)_and_(max-height:820px)]:p-5"
            }
          >
            <h3 className={panelHeading + " text-[clamp(1.65rem,2.5vw,3rem)]"}>
              Fwd: Release scope
            </h3>
            <dl
              className={
                landingMono +
                " grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-muted-ink [&_dd]:[overflow-wrap:anywhere]"
              }
            >
              <dt>From</dt>
              <dd>Maya · Business analyst</dd>
              <dt>To</dt>
              <dd>release@inbox.specai.example</dd>
            </dl>
            <div className="relative grid grow content-evenly gap-2 pl-5 sm:pl-8 xl:gap-3 [@media(min-width:1024px)_and_(max-height:820px)]:gap-1.5">
              <svg
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 h-full w-5 sm:w-8"
                viewBox="0 0 20 100"
                preserveAspectRatio="none"
              >
                <path
                  d="M19 8 H5 Q2 8 2 11 V85 Q2 88 5 88 H19"
                  fill="none"
                  stroke="var(--line)"
                  vectorEffect="non-scaling-stroke"
                />
                <motion.path
                  d="M19 8 H5 Q2 8 2 11 V85 Q2 88 5 88 H19"
                  fill="none"
                  stroke="var(--trace)"
                  pathLength={1}
                  strokeDasharray="1 1"
                  style={{ strokeDashoffset }}
                  strokeWidth={2}
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
              <blockquote className="relative isolate overflow-hidden rounded-evidence border border-line p-[clamp(.85rem,1.6vw,1.6rem)] [@media(min-width:1024px)_and_(max-height:820px)]:p-3">
                <Sweep
                  progress={progress}
                  at={[0.15, 0.45]}
                  className="absolute inset-0 -z-10 bg-rose"
                />
                <small>Client email · From Alex Chen</small>
                <p className="mt-2 max-w-[38ch] text-[clamp(1.25rem,2vw,2.45rem)] leading-snug tracking-tight">
                  “{clientEmail}”
                </p>
              </blockquote>
              <aside
                className="rounded-evidence border border-line bg-wash p-3"
                aria-label="SpecAI linked evidence"
              >
                <strong className="block text-sm">SpecAI</strong>
                <div className="flex flex-wrap gap-x-5">
                  <Reveal
                    progress={progress}
                    at={[0.22, 0.39]}
                    offset={5}
                    className={contextRow}
                  >
                    <SourceIcon name="Jira" size={18} /> Jira · Approval flow
                  </Reveal>
                  <Reveal
                    progress={progress}
                    at={[0.32, 0.49]}
                    offset={8}
                    className={contextRow}
                  >
                    <SourceIcon name="Confluence" size={18} /> Confluence ·
                    Release scope
                  </Reveal>
                </div>
                <p className="text-base text-muted-ink">
                  <strong className="block">Original requirement</strong>{" "}
                  {current}
                </p>
                <Reveal
                  progress={progress}
                  at={[0.6, 0.85]}
                  offset={12}
                  className="rounded-evidence bg-apricot p-[clamp(.85rem,1.45vw,1.5rem)] text-amber [@media(min-width:1024px)_and_(max-height:820px)]:p-3"
                >
                  <small>
                    {approved ? "Approved by Maya" : "Awaiting review"}
                  </small>
                  <p className="my-1 text-[clamp(1rem,1.35vw,1.6rem)]">
                    {proposed}
                  </p>
                  <button
                    type="button"
                    onClick={openCitation}
                    className={messageLink}
                  >
                    Source email
                  </button>
                </Reveal>
              </aside>
            </div>
          </Reveal>
        </div>
      </LandingSurface>
    </motion.div>
  )
}

function FollowUp({ kind }: { kind: "Jira" | "Confluence" }) {
  const [done, setDone] = useState(false)
  const label = kind === "Jira" ? "Create Jira ticket" : "Update Confluence"
  return (
    <Dialog>
      <DialogTrigger disabled={done} render={<Button variant="outline" />}>
        {done ? kind + " demo confirmed" : label}
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>{label}</DialogTitle>
        <DialogDescription>Local preview · Release planning</DialogDescription>
        <strong>
          {kind === "Jira"
            ? "Reschedule the approval step"
            : "Release scope · Approval step"}
        </strong>
        <p>{proposed}</p>
        <p>Approved version: {versionName}</p>
        <p>Source: client email forwarded by Maya.</p>
        <DialogClose render={<Button />} onClick={() => setDone(true)}>
          Confirm demo action
        </DialogClose>
      </DialogContent>
    </Dialog>
  )
}

const descriptions = [
  "Maya forwards the client’s email to the project. SpecAI links the request to the current requirements and proposes an edit.",
  "A developer tags @SpecAI. Everyone in the project sees the answer, its evidence, and what still needs review.",
  "SpecAI drafts the edit. Maya reviews the evidence, and accepting the change saves a new version and tells the team.",
]

const compactDescriptions = [
  "Maya forwards the client’s email. SpecAI links the evidence and suggests an edit.",
  "A developer tags @SpecAI. The team gets an answer with sources and sees what needs review.",
  "Maya reviews SpecAI’s edit. Accepting it saves a new version and tells the team.",
]

const milestones = [
  [
    ["Email received", 0.15],
    ["Linked to Jira and Confluence", 0.49],
    ["Edit proposed", 0.85],
  ],
  [
    ["Question asked", 0.15],
    ["Answer cited", 0.47],
    ["Client request shared", 0.87],
  ],
  [
    ["Edit suggested", 0.45],
    ["Reviewed by Maya", 0.78],
    ["Version saved", 2],
  ],
] as const

function useStepProgress(progress: Scrub, pinned: boolean, index: number) {
  const settled = useMotionValue(1)
  const scrubbed = useTransform(progress, [index / 3, (index + 0.63) / 3], [0, 1])
  return pinned ? scrubbed : settled
}

function StoryPanel({
  progress,
  pinned,
  compact,
  index,
  children,
  panel,
}: {
  progress: Scrub
  pinned: boolean
  compact: boolean
  index: number
  children: ReactNode
  panel: ReactNode
}) {
  const frame = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState({ scale: 1, overflow: false })
  useLayoutEffect(() => {
    const container = frame.current
    const content = canvas.current
    if (!compact || !container || !content) return
    const measure = () => {
      const availableHeight = container.clientHeight
      const availableWidth = container.clientWidth
      const width = content.offsetWidth
      const height = content.offsetHeight
      if (!width || !height || !availableHeight || !availableWidth) return
      // Keep type and controls readable if extreme zoom or custom fonts need more room.
      const scale = Math.max(0.7, Math.min(1, availableWidth / width, availableHeight / height))
      const overflow = height * scale > availableHeight + 1
      setFit((previous) =>
        previous.scale === scale && previous.overflow === overflow ? previous : { scale, overflow }
      )
    }
    const observer = new ResizeObserver(measure)
    observer.observe(container)
    observer.observe(content)
    document.fonts.addEventListener("loadingdone", measure)
    measure()
    return () => {
      observer.disconnect()
      document.fonts.removeEventListener("loadingdone", measure)
    }
  }, [compact])
  const opacity = useTransform(() => {
    if (!pinned) return 1
    const point = progress.get() * 3 - index
    const enter =
      index === 0 ? 1 : Math.min(1, Math.max(0, point / transitionHalf))
    const exit =
      index === 2
        ? 1
        : Math.min(1, Math.max(0, (1.01 - point) / (transitionHalf + 0.01)))
    return Math.min(enter, exit)
  })
  const titleOpacity = useTransform(() => {
    if (!pinned) return 1
    const point = progress.get() * 3 - index
    const enter = index === 0 ? 1 : Math.min(1, Math.max(0, point / 0.055))
    const exit = index === 2 ? 1 : Math.min(1, Math.max(0, (1 - point) / 0.055))
    return Math.min(enter, exit)
  })
  const x = useTransform(() => {
    if (!pinned) return 0
    const point = progress.get() * 3 - index
    if (index > 0 && point < 0.06)
      return 64 * Math.min(1, Math.max(0, (0.06 - point) / 0.12))
    if (index < 2 && point > 0.94)
      return -48 * Math.min(1, (point - 0.94) / 0.12)
    return 0
  })
  const scale = useTransform(x, (distance) => 1 - Math.abs(distance) * 0.000625)
  const y = useTransform(() => {
    if (!pinned) return 0
    const point = progress.get() * 3 - index
    if (index > 0 && point < 0.06)
      return 10 * Math.min(1, (0.06 - point) / 0.12)
    if (index < 2 && point > 0.94)
      return -8 * Math.min(1, (point - 0.94) / 0.12)
    return 0
  })
  return (
    <div
      className={
        stageWidth +
        " grid gap-7 " +
        (compact
          ? "h-full grid-cols-12 grid-rows-[minmax(0,1fr)] gap-x-5 py-3"
          : pinned
            ? "min-h-full grid-cols-12 gap-x-[clamp(2rem,4vw,5rem)] pt-4 pb-7"
            : "gap-y-4 py-5 sm:py-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:items-start lg:gap-x-8")
      }
    >
      <motion.div
        style={pinned ? { opacity: titleOpacity, y } : { opacity: 1, y: 0 }}
        className={compact ? "col-span-3 self-center" : pinned ? "col-span-4 self-center pb-5" : ""}
      >
        {children}
      </motion.div>
      <div
        ref={frame}
        data-release-frame
        data-release-scrollable={compact && fit.overflow ? "" : undefined}
        className={compact
          ? "relative col-span-9 min-w-0 " + (fit.overflow ? "overflow-x-clip overflow-y-auto" : "overflow-clip")
          : "grid min-w-0 " + (pinned ? "col-span-8" : "")}
      >
        <div
          ref={canvas}
          className={
            "grid min-w-0 [@media(any-pointer:coarse)]:[&_:is(button,a,summary)]:min-h-[var(--release-hit,44px)] [@media(any-pointer:coarse)]:[&_:is(button,a,summary)]:min-w-[var(--release-hit,44px)] " +
            (compact ? "absolute inset-s-0 top-0 w-[max(100%,58rem)] origin-top-left" : "")
          }
          style={compact ? {
            transform: `scale(${fit.scale})`,
            "--release-hit": `${Math.ceil(44 / Math.max(0.7, fit.scale))}px`,
          } as CSSProperties : undefined}
        >
          <motion.div
            data-release-artifact={index}
            style={pinned ? { opacity, x, scale } : { opacity: 1, x: 0, scale: 1 }}
            initial={false}
            className="grid min-w-0"
          >
            {panel}
          </motion.div>
        </div>
      </div>
    </div>
  )
}

export function ReleaseStory() {
  const [approved, setApproved] = useState(false)
  const [view, setView] = useState("change")
  const [run, setRun] = useState(0)
  const [citationOpen, setCitationOpen] = useState(false)
  const [focusedPanel, setFocusedPanel] = useState<number | null>(null)
  const citationTrigger = useRef<HTMLElement | null>(null)
  const { track, header, panels, layout, step, jump, progress } =
    useReleaseLayout(citationOpen)
  const pinned = layout.distance > 0
  const inbox = useStepProgress(progress, pinned, 0)
  const chat = useStepProgress(progress, pinned, 1)
  const requirements = useStepProgress(progress, pinned && !approved, 2)
  const stepProgress = [inbox, chat, requirements]

  function openCitation() {
    citationTrigger.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    setCitationOpen(true)
  }

  function go(index: number) {
    setFocusedPanel(null)
    jump(index)
  }

  function stepLink(event: MouseEvent<HTMLAnchorElement>, index: number) {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
    event.preventDefault()
    go(index)
  }

  function reset() {
    setApproved(false)
    setView("change")
    setRun((value) => value + 1)
    go(0)
  }

  const stages = [
    <ForwardedEmail
      key="inbox"
      approved={approved}
      openCitation={openCitation}
      progress={inbox}
    />,
    <TeamChat
      key={run}
      pinned={pinned}
      progress={chat}
      approved={approved}
      openCitation={openCitation}
      showAll={() => jump(1, checkpoint, false)}
      replay={() => jump(1, 0.001, false)}
      selectVersion={(value) => {
        setView(value)
        go(2)
      }}
    />,
    <Requirements
      key={run}
      approved={approved}
      view={view}
      setView={setView}
      openCitation={openCitation}
      progress={requirements}
      pinned={pinned}
      original={current}
      proposed={proposed}
      followUps={
        <>
          <FollowUp kind="Jira" />
          <FollowUp kind="Confluence" />
        </>
      }
      approve={() => {
        if (approved || view !== "change") return
        setApproved(true)
        setView("change")
      }}
    />,
  ]

  return (
    <MotionConfig reducedMotion="user">
      <section
        ref={track}
        aria-labelledby="release-title"
        className="relative [overflow-anchor:none]"
      >
        {pinned &&
          releaseSteps.map(({ id }, index) => (
            <span
              key={id}
              id={id}
              aria-hidden="true"
              className="pointer-events-none absolute scroll-mt-0!"
              style={{ top: layout.distance * (index + checkpoint) }}
            />
          ))}
        <div
          data-release-stage
          data-compact={layout.compact}
          className={
            "group/release relative isolate [--release-nav:64px] " +
            (pinned ? "sticky top-(--release-nav) flex h-[calc(100dvh-var(--release-nav))] flex-col" : "")
          }
          style={{ "--release-nav": `${layout.offset}px` } as CSSProperties}
        >
          {pinned && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 -z-10 overflow-clip"
            >
              {releaseSteps.map(({ id }, index) => (
                <Atmosphere key={id} progress={progress} index={index} />
              ))}
            </div>
          )}
          <div
            ref={header}
            className={
              stageWidth +
              " z-20 flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 pb-1 " +
              (pinned
                ? layout.compact ? "relative pt-1" : "relative pt-4 sm:pt-5"
                : "[position:sticky] top-(--release-nav) bg-paper pt-1 shadow-[0_0_0_100vmax_var(--paper)] [clip-path:inset(0_-100vmax)]")
            }
          >
            <div className="min-w-0 max-lg:basis-full">
              <h2 className={landingMono + " leading-snug text-muted-ink"}>
                Example walkthrough <span aria-hidden="true">·</span>{" "}
                <span id="release-title">Release planning</span>
              </h2>
            </div>
            <div className="relative w-fit min-w-0">
              <nav
                aria-label="Walkthrough steps"
                className="flex flex-wrap gap-x-2"
              >
                {releaseSteps.map(({ id, label }, index) => (
                  <a
                    key={id}
                    href={"#" + id}
                    aria-current={step === index ? "step" : undefined}
                    onClick={(event) => stepLink(event, index)}
                    className="inline-flex min-h-11 items-center rounded-evidence px-2 text-sm font-medium text-muted-ink hover:bg-wash hover:text-ink aria-[current=step]:bg-mint aria-[current=step]:text-mint-ink sm:px-3"
                  >
                    {label}
                  </a>
                ))}
              </nav>
              {pinned && (
                <div aria-hidden="true" className="mt-1 h-0.5 bg-line">
                  <motion.div
                    data-release-progress
                    className="h-full origin-left bg-trace"
                    style={{ scaleX: progress }}
                  />
                </div>
              )}
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-x-2">
              <Button
                variant="outline"
                className="min-h-11 rounded-full border-line bg-sheet px-4 text-ink"
                onClick={openCitation}
              >
                Client email · Alex Chen
              </Button>
              <Button variant="ghost" className="min-h-11" onClick={reset}>
                <RotateCcw /> Reset walkthrough
              </Button>
            </div>
          </div>
          <div
            className={
              pinned ? "grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] overflow-clip" : ""
            }
          >
            {releaseSteps.map(({ id, label }, index) => {
              const inactive = pinned && index !== step
              return (
                <section
                  key={id}
                  id={pinned ? undefined : id}
                  ref={(node) => {
                    panels.current[index] = node
                  }}
                  inert={inactive && focusedPanel !== index}
                  data-release-scrollable={pinned && !layout.compact ? "" : undefined}
                  aria-labelledby={id + "-heading"}
                  className={
                    "min-w-0 scroll-mt-4 " +
                    (pinned
                      ? "[grid-area:1/1] " + (layout.compact ? "min-h-0 " : "overflow-x-clip overflow-y-auto ")
                      : atmospheres[index] + " ") +
                    (inactive ? "pointer-events-none" : "z-10")
                  }
                  onFocusCapture={(event) => {
                    if (event.target.id !== id + "-heading")
                      setFocusedPanel(index)
                  }}
                  onBlurCapture={(event) => {
                    if (
                      !citationOpen &&
                      !event.currentTarget.contains(event.relatedTarget)
                    )
                      setFocusedPanel(null)
                  }}
                >
                  <StoryPanel
                    progress={progress}
                    pinned={pinned}
                    compact={layout.compact}
                    index={index}
                    panel={stages[index]}
                  >
                    <div>
                      <p
                        aria-hidden="true"
                        className={
                          landingMono +
                          " mb-2 text-xl tracking-tight text-pine sm:mb-3 sm:text-2xl"
                        }
                      >
                        {stepNumber[index]}
                      </p>
                      <h3
                        tabIndex={-1}
                        id={id + "-heading"}
                        className={
                          "leading-[.95] font-[580] tracking-[-.07em] text-balance " +
                          (index === 2
                            ? "text-[clamp(2.45rem,3.7vw,5rem)]"
                            : "text-[clamp(2.8rem,4.65vw,6.7rem)]") +
                          " group-data-[compact=true]/release:text-[clamp(1.7rem,3.15vw,3.9rem)]"
                        }
                      >
                        {label}
                      </h3>
                      <p className="mt-3 max-w-[33ch] text-[clamp(1.05rem,1.45vw,1.45rem)] leading-relaxed text-muted-ink group-data-[compact=true]/release:mt-2 group-data-[compact=true]/release:text-sm">
                        {(layout.compact ? compactDescriptions : descriptions)[index]}
                      </p>
                      <Checklist
                        progress={stepProgress[index]!}
                        items={
                          index === 2 && approved
                            ? [
                                ["Edit suggested", 0.45],
                                ["Reviewed by Maya", 0.78],
                                ["Version saved", 1],
                              ]
                            : milestones[index]!
                        }
                      />
                      {pinned && index === 0 && (
                        <SourceContext progress={inbox} />
                      )}
                      {index === 2 && approved && (
                        <div
                          aria-hidden="true"
                          className="mt-6 flex max-w-[31ch] items-start gap-3 rounded-landing-panel border border-line bg-sheet p-4 text-sm leading-relaxed shadow-[0_18px_40px_-28px_#061614aa] sm:mt-8 sm:text-base"
                        >
                          <MessageSquareCheck
                            aria-hidden="true"
                            className="mt-1 size-5 shrink-0 text-pine"
                          />
                          <p>{approvalUpdate}</p>
                        </div>
                      )}
                    </div>
                  </StoryPanel>
                </section>
              )
            })}
          </div>
          <p role="status" className="sr-only">
            {approved
              ? "Suggested edit accepted. Version 2 saved and the team chat updated."
              : ""}
          </p>
        </div>
        {/* Sticky positioning is bounded by the track's content box. */}
        {pinned && (
          <div
            aria-hidden="true"
            style={{ height: layout.distance * releaseSteps.length }}
          />
        )}
      </section>
      <Dialog open={citationOpen} onOpenChange={setCitationOpen}>
        <DialogContent
          finalFocus={() => citationTrigger.current}
          className="rounded-landing-panel bg-sheet text-ink motion-reduce:animate-none"
        >
          <DialogTitle>Client email · Alex Chen</DialogTitle>
          <DialogDescription>
            Forwarded by Maya to Release planning.
          </DialogDescription>
          <blockquote className="rounded-evidence bg-rose p-4 text-sm text-red">
            “{clientEmail}”
          </blockquote>
        </DialogContent>
      </Dialog>
    </MotionConfig>
  )
}
