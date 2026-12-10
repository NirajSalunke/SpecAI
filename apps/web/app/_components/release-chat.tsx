"use client"

import { useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { motion, useMotionValue, useTransform } from "motion/react"
import {
  Bold,
  Check,
  Send,
  CornerUpLeft,
  FileText,
  Hash,
  Italic,
  Layers2,
  Mail,
  RotateCcw,
  SmilePlus,
} from "lucide-react"
import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar"
import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { SourceIcon } from "./source-icon"
import { LandingSurface, landingMono, panelTitle } from "./landing-ui"
import { Reveal, useReveal, type Scrub } from "./release-motion"

const messages = [
  {
    who: "Dev",
    time: "09:20",
    text: "@SpecAI, are we building the approval step in this release?",
  },
  {
    who: "SpecAI",
    time: "09:20",
    text: "It’s in the approved spec. The client asked to move it to the next release, and Maya is reviewing that change.",
  },
  { who: "Jo", time: "09:21", text: "@SpecAI, can you show us the request?" },
  {
    who: "SpecAI",
    time: "09:21",
    text: "Here’s the client’s email, the linked release records, and SpecAI’s suggested edit.",
  },
]

export const approvalUpdate =
  "Maya accepted the suggested edit. Version 2 is current, and the approval step moves to the next release."

const beats = [
  { message: [0.02, 0.15], composer: [0.005, 0.1] },
  {
    message: [0.22, 0.34],
    typing: [0.14, 0.24],
    words: [0.24, 0.42],
    citation: [0.39, 0.47],
  },
  { message: [0.49, 0.61], composer: [0.42, 0.54] },
  {
    message: [0.69, 0.78],
    typing: [0.58, 0.7],
    words: [0.7, 0.82],
    citation: [0.79, 0.87],
  },
] as const

function Word({
  progress,
  start,
  end,
  children,
}: {
  progress: Scrub
  start: number
  end: number
  children: string
}) {
  const opacity = useTransform(progress, [start, end], [0, 1])
  return <motion.span style={{ opacity }}>{children}</motion.span>
}

function Words({
  progress,
  range,
  text,
}: {
  progress: Scrub
  range: readonly [number, number]
  text: string
}) {
  const words = text.split(/(\s+)/)
  const length = words.filter((word) => word.trim()).length
  const duration = (range[1] - range[0]) / length
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {words.map((word, index) => {
          if (!word.trim()) return word
          const start = range[0] + (index >> 1) * duration
          return (
            <Word
              key={index}
              progress={progress}
              start={start}
              end={start + duration}
            >
              {word}
            </Word>
          )
        })}
      </span>
    </>
  )
}

function Typing({
  progress,
  range,
}: {
  progress: Scrub
  range: readonly [number, number]
}) {
  const width = range[1] - range[0]
  const opacity = useTransform(
    progress,
    [range[0], range[0] + width * 0.25, range[1] - width * 0.2, range[1]],
    [0, 1, 1, 0]
  )
  const x = useTransform(progress, [...range], [6, 0])
  return (
    <motion.span
      aria-hidden="true"
      className="absolute top-1 left-11 flex items-center gap-1 rounded-full bg-wash px-3 py-2"
      style={{ opacity, x }}
    >
      <span className="mr-1 text-xs text-muted-ink">SpecAI is typing…</span>
      <i className="size-1.5 rounded-full bg-pine" />
      <i className="size-1.5 rounded-full bg-pine/70" />
      <i className="size-1.5 rounded-full bg-pine/45" />
    </motion.span>
  )
}

const reactionOptions = [
  ["✅", "Check mark", "Maya"],
  ["👀", "Eyes", "Jo"],
  ["👍", "Thumbs up", "Dev"],
] as const
const emojiFont =
  "font-['Segoe_UI_Emoji','Apple_Color_Emoji','Noto_Color_Emoji',sans-serif] leading-none"

function Reactions() {
  const [selected, setSelected] = useState<string[]>([])
  function toggle(emoji: string) {
    setSelected((previous) =>
      previous.includes(emoji)
        ? previous.filter((item) => item !== emoji)
        : [...previous, emoji]
    )
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {reactionOptions.map(([emoji, label, name]) => {
        const pressed = selected.includes(emoji)
        const who = pressed ? name + " and you" : name
        return (
          <button
            key={emoji}
            type="button"
            title={who}
            aria-pressed={pressed}
            aria-label={label + " reaction, " + who}
            className="inline-flex h-6 items-center gap-1 rounded-full border border-line px-2 text-xs hover:bg-wash aria-pressed:border-pine aria-pressed:bg-mint/25"
            onClick={() => toggle(emoji)}
          >
            <span className={emojiFont}>{emoji}</span> {pressed ? 2 : 1}
          </button>
        )
      })}
      <details
        className="relative"
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !event.currentTarget.open) return
          event.stopPropagation()
          event.currentTarget.open = false
          event.currentTarget.querySelector("summary")?.focus()
        }}
      >
        <summary
          aria-label="Add reaction"
          title="Add reaction"
          className="grid size-6 cursor-pointer list-none place-items-center rounded-full border border-line text-muted-ink opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-wash sm:opacity-0 [&::-webkit-details-marker]:hidden"
        >
          <SmilePlus size={13} />
        </summary>
        <div className="absolute bottom-full left-0 z-10 mb-1 flex gap-1 rounded-evidence border border-line bg-sheet p-1 text-ink shadow-[0_10px_24px_-16px_#091717]">
          {reactionOptions.map(([emoji, label]) => (
            <button
              key={emoji}
              type="button"
              aria-label={label}
              onClick={(event) => {
                toggle(emoji)
                const picker = event.currentTarget.closest("details")
                if (picker) {
                  picker.open = false
                  picker.querySelector("summary")?.focus()
                }
              }}
              className={
                emojiFont +
                " grid size-8 place-items-center rounded-evidence hover:bg-wash"
              }
            >
              {emoji}
            </button>
          ))}
        </div>
      </details>
    </div>
  )
}

const sources = [
  {
    id: "spec",
    title: "Spec at 09:20",
    excerpt: "Include the approval step in this release.",
    at: [0.39, 0.47],
  },
  {
    id: "email",
    title: "Client email · Alex Chen",
    excerpt: "Can we move the approval step to the next release?",
    at: [0.42, 0.5],
  },
  {
    id: "jira",
    title: "Jira · Approval flow",
    excerpt: "Approval step in the original release scope.",
    at: [0.76, 0.84],
  },
  {
    id: "confluence",
    title: "Confluence · Release scope",
    excerpt: "Project record for the current release scope.",
    at: [0.79, 0.87],
  },
] as const

type Source = (typeof sources)[number]
type SourceId = Source["id"]

function EvidenceIcon({ id }: { id: SourceId }) {
  if (id === "jira" || id === "confluence")
    return <SourceIcon name={id === "jira" ? "Jira" : "Confluence"} size={15} />
  const Icon = id === "email" ? Mail : FileText
  return <Icon aria-hidden="true" size={15} />
}

function SourceCard({
  source,
  progress,
  active,
  onOpen,
}: {
  source: Source
  progress: Scrub
  active: boolean
  onOpen: () => void
}) {
  const tick = useTransform(
    progress,
    [source.at[1], source.at[1] + 0.055],
    [0, 1]
  )
  return (
    <Reveal progress={progress} at={source.at} offset={6}>
      <button
        type="button"
        aria-label={"Open source " + source.title}
        onClick={onOpen}
        className={
          "grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2 rounded-evidence border p-2.5 text-left hover:bg-wash focus-visible:bg-wash " +
          (active ? "border-pine bg-wash" : "border-line bg-paper")
        }
      >
        <span className="mt-0.5 text-pine">
          <EvidenceIcon id={source.id} />
        </span>
        <span className="min-w-0">
          <strong className="block text-[13px] font-semibold">
            {source.title}
          </strong>
          <span
            className="block truncate text-xs text-muted-ink"
            title={source.excerpt}
          >
            {source.excerpt}
          </span>
        </span>
        <motion.span
          className="text-pine"
          style={{ opacity: tick }}
          aria-hidden="true"
        >
          <Check size={14} />
        </motion.span>
      </button>
    </Reveal>
  )
}

function Attachment({
  id = "spec",
  children,
  onClick,
  onHighlight,
}: {
  id?: SourceId
  children: ReactNode
  onClick: () => void
  onHighlight?: (id: SourceId | null) => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={() => onHighlight?.(id)}
      onMouseLeave={() => onHighlight?.(null)}
      onFocus={() => onHighlight?.(id)}
      onBlur={() => onHighlight?.(null)}
      className="inline-flex min-h-7 items-center gap-1.5 rounded-full border border-line px-2 text-left text-xs font-medium text-pine hover:bg-wash"
    >
      <EvidenceIcon id={id} />
      {children}
    </button>
  )
}

function ComposerPlaceholder({ progress }: { progress: Scrub }) {
  const opacity = useTransform(
    progress,
    [0, 0.01, 0.14, 0.15, 0.41, 0.42, 0.59, 0.6],
    [1, 0, 0, 1, 1, 0, 0, 1]
  )
  return (
    <motion.span className="[grid-area:1/1]" style={{ opacity }}>
      Message #release-planning
    </motion.span>
  )
}

function ChatMessage({
  progress,
  index,
  children,
}: {
  progress: Scrub
  index: number
  children?: ReactNode
}) {
  const message = messages[index]!
  const beat = beats[index]!
  const style = useReveal(progress, beat.message)
  const agent = message.who === "SpecAI"
  return (
    <li className="group relative rounded-evidence focus-within:bg-wash/50 hover:bg-wash/50">
      {"typing" in beat && <Typing progress={progress} range={beat.typing} />}
      <motion.div
        style={style}
        className="grid grid-cols-[40px_minmax(0,1fr)] items-start gap-2 p-1"
      >
        <Avatar className="size-9 shrink-0">
          <AvatarFallback
            className={
              agent
                ? "bg-mint text-mint-ink"
                : message.who === "Jo"
                  ? "bg-rose text-red"
                  : "bg-apricot text-amber"
            }
          >
            {agent ? <Layers2 aria-hidden="true" size={16} /> : message.who[0]}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <strong className="text-sm font-semibold">{message.who}</strong>
            {agent && (
              <span className="rounded bg-mint/30 px-1.5 text-[.65rem] font-semibold text-pine">
                APP
              </span>
            )}
            <time className={landingMono + " text-muted-ink"}>
              {message.time}
            </time>
          </div>
          <p className="text-[15px] leading-snug">
            {"words" in beat ? (
              <Words
                progress={progress}
                range={beat.words}
                text={message.text}
              />
            ) : (
              <>
                <span className="rounded bg-mint/25 px-1 font-medium text-pine">
                  @SpecAI
                </span>
                {message.text.slice("@SpecAI".length)}
              </>
            )}
          </p>
          {"citation" in beat && (
            <Reveal
              progress={progress}
              at={beat.citation}
              offset={4}
              className="mt-1.5 flex flex-wrap gap-1.5"
            >
              {children}
            </Reveal>
          )}
          {index === 1 && (
            <Reveal
              progress={progress}
              at={[0.42, 0.5]}
              offset={4}
              className="mt-1.5"
            >
              <Reactions />
            </Reveal>
          )}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 right-0 hidden gap-2 rounded-evidence border border-line bg-paper p-1.5 text-muted-ink group-focus-within:flex group-hover:flex"
          >
            <SmilePlus size={13} />
            <CornerUpLeft size={13} />
          </span>
        </div>
      </motion.div>
    </li>
  )
}

function ComposerDraft({
  index,
  progress,
  window,
}: {
  index: number
  progress: Scrub
  window: readonly [number, number]
}) {
  const end = index === 0 ? 0.15 : 0.6
  const visibility = useTransform(progress, (value) =>
    value >= window[0] && value < end ? "visible" : "hidden"
  )
  return (
    <motion.span className="pl-3 [grid-area:1/1]" style={{ visibility }}>
      <Words progress={progress} range={window} text={messages[index]!.text} />
    </motion.span>
  )
}

export function TeamChat({
  approved,
  progress,
  pinned,
  selectVersion,
  openCitation,
  showAll,
  replay,
}: {
  approved: boolean
  progress: Scrub
  pinned: boolean
  selectVersion: (value: string) => void
  openCitation: () => void
  showAll: () => void
  replay: () => void
}) {
  const thread = useRef<HTMLOListElement>(null)
  const [highlighted, setHighlighted] = useState<SourceId | null>(null)
  const [excerpt, setExcerpt] = useState<Source | null>(null)
  const sourceTrigger = useRef<HTMLElement | null>(null)
  function openSource(source: Source) {
    if (source.id === "spec") return selectVersion("original")
    if (source.id === "email") return openCitation()
    sourceTrigger.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    setExcerpt(source)
  }
  const offsets = useMotionValue([0, 0, 0])
  useLayoutEffect(() => {
    const list = thread.current
    if (!list || !pinned) return
    const measure = () => {
      const rows = [...list.children].filter(
        (row) => !row.hasAttribute("aria-hidden")
      )
      const end = rows.at(-1)?.getBoundingClientRect().bottom ?? 0
      offsets.set(
        rows.slice(0, 3).map((row) => end - row.getBoundingClientRect().bottom)
      )
    }
    const observer = new ResizeObserver(measure)
    observer.observe(list)
    measure()
    return () => observer.disconnect()
  }, [offsets, pinned])
  const y = useTransform(() => {
    if (!pinned) return 0
    const [first = 0, second = 0, third = 0] = offsets.get()
    const p = progress.get()
    // Move the newest bubble into the reading area as it becomes visible.
    if (p < 0.22) return first
    if (p < 0.34) return first + (second - first) * ((p - 0.22) / 0.12)
    if (p < 0.49) return second
    if (p < 0.61) return second + (third - second) * ((p - 0.49) / 0.12)
    if (p < 0.69) return third
    return third * Math.max(0, (0.83 - p) / 0.14)
  })
  return (
    <LandingSurface className="flex flex-col shadow-[0_18px_45px_-32px_#061614aa]">
      <div className={panelTitle + " flex-wrap px-4 py-2.5"}>
        <Hash />{" "}
        <span>
          release-planning{" "}
          <span className="block text-xs font-normal text-muted-ink">
            Release scope · Project group chat
          </span>
        </span>
        <div
          aria-label="Example participants"
          className="ml-auto flex -space-x-1.5"
        >
          {["Dev", "Maya", "Jo", "SpecAI"].map((name) => (
            <Avatar
              key={name}
              title={name}
              className="size-7 border border-line"
            >
              <AvatarFallback className="bg-wash text-ink">
                {name === "SpecAI" ? <Layers2 size={13} /> : name[0]}
              </AvatarFallback>
            </Avatar>
          ))}
        </div>
        {pinned && (
          <div className="flex flex-wrap items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              className="min-h-8 text-xs"
              onClick={showAll}
            >
              Show full conversation
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Replay chat"
              title="Replay chat"
              onClick={replay}
            >
              <RotateCcw />
            </Button>
          </div>
        )}
      </div>
      <div className="grid grow min-[1280px]:grid-cols-[minmax(0,1fr)_clamp(17.5rem,19vw,20rem)] group-data-[compact=true]/release:grid-cols-[minmax(0,1fr)_15rem]">
        <div className="flex min-w-0 flex-col">
          <div className="flex grow flex-col justify-end overflow-clip">
            <motion.ol
              ref={thread}
              style={{ y }}
              className="relative mx-auto grid w-full max-w-[720px] grow auto-rows-max content-evenly gap-2 px-3 py-2 sm:px-4"
            >
              <li
                aria-hidden="true"
                className="flex items-center gap-2 text-xs text-muted-ink before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line"
              >
                Today
              </li>
              <ChatMessage progress={progress} index={0} />
              <ChatMessage progress={progress} index={1}>
                <Attachment
                  onHighlight={setHighlighted}
                  onClick={() => selectVersion("original")}
                >
                  Spec at 09:20
                </Attachment>
                <Attachment
                  id="email"
                  onHighlight={setHighlighted}
                  onClick={openCitation}
                >
                  Client email · Alex Chen
                </Attachment>
              </ChatMessage>
              <ChatMessage progress={progress} index={2} />
              <ChatMessage progress={progress} index={3}>
                <Attachment
                  id="email"
                  onHighlight={setHighlighted}
                  onClick={openCitation}
                >
                  Client email
                </Attachment>
                <Attachment onClick={() => selectVersion("change")}>
                  View proposed edit
                </Attachment>
                <Attachment
                  id="jira"
                  onHighlight={setHighlighted}
                  onClick={() => openSource(sources[2])}
                >
                  Jira
                </Attachment>
                <Attachment
                  id="confluence"
                  onHighlight={setHighlighted}
                  onClick={() => openSource(sources[3])}
                >
                  Confluence
                </Attachment>
              </ChatMessage>
            </motion.ol>
          </div>
          {approved && (
            <p className="border-t border-line bg-mint px-3 py-2 text-sm text-mint-ink">
              {approvalUpdate}
            </p>
          )}
          {
            <div
              aria-hidden="true"
              className="mx-3 my-2 flex min-h-10 items-center gap-2 rounded-evidence border border-line px-3 py-1 text-xs text-muted-ink"
            >
              <div className="grid min-w-0 grow overflow-hidden whitespace-nowrap [&>span]:truncate">
                <ComposerPlaceholder progress={progress} />
                <ComposerDraft
                  progress={progress}
                  index={0}
                  window={beats[0].composer}
                />
                <ComposerDraft
                  progress={progress}
                  index={2}
                  window={beats[2].composer}
                />
              </div>
              <div className="flex shrink-0 gap-2.5">
                <Bold size={13} />
                <Italic size={13} />
                <SmilePlus size={16} />
                <Send size={16} />
              </div>
            </div>
          }
        </div>
        <aside
          aria-label="Sources"
          className="grid content-start gap-2 border-t border-line bg-wash/55 p-3 min-[1280px]:border-t-0 min-[1280px]:border-l group-data-[compact=true]/release:border-t-0 group-data-[compact=true]/release:border-l"
        >
          <h3 className="text-sm font-semibold">Sources</h3>
          {sources.map((source) => (
            <SourceCard
              key={source.id}
              source={source}
              progress={progress}
              active={highlighted === source.id}
              onOpen={() => openSource(source)}
            />
          ))}
        </aside>
      </div>
      <Dialog
        open={excerpt !== null}
        onOpenChange={(open) => {
          if (!open) setExcerpt(null)
        }}
      >
        <DialogContent
          finalFocus={() => sourceTrigger.current}
          className="rounded-landing-panel bg-sheet text-ink"
        >
          <DialogTitle>{excerpt?.title}</DialogTitle>
          <DialogDescription>Example project source</DialogDescription>
          <p>{excerpt?.excerpt}</p>
        </DialogContent>
      </Dialog>
    </LandingSurface>
  )
}
