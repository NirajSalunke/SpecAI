"use client"

import { useEffect, useRef, useState } from "react"
import { animate } from "motion/mini"
import {
  CalendarDays,
  FileText,
  Layers2,
  MessageSquare,
  Pause,
  Play,
} from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { AnimatedBeam } from "./animated-beam"
import { Marquee } from "./marquee"
import { SourceIcon, sourceNames } from "./source-icon"
import { useStoryClock } from "./story-motion"
import { EvidenceCard, landingMono } from "./landing-ui"

const messageCard = "w-[88%] bg-sheet p-[clamp(.85rem,1.65vw,1.5rem)] text-ink [@media(max-width:1023px)]:w-[94%]"
const messageByline = "flex flex-wrap items-center gap-[.45rem] text-[clamp(.72rem,1vw,.9rem)] font-semibold"
const messageInitial = "grid size-[1.55rem] flex-none place-items-center rounded-full bg-rose text-red"
const heroMono = "text-landing-mono [font-family:monospace]"
const messageTime = heroMono + " ml-auto font-normal whitespace-nowrap text-muted-ink"
const messageText = "mt-[.65rem] text-[clamp(1rem,1.7vw,1.5rem)] leading-[1.2] tracking-[-.035em]"

export function HeroDesk() {
  const desk = useRef<HTMLDivElement>(null)
  const question = useRef<HTMLElement>(null)
  const reply = useRef<HTMLElement>(null)
  const invite = useRef<HTMLElement>(null)

  useEffect(() => {
    const hero = desk.current?.closest("section")
    if (!hero || !question.current || !reply.current || !invite.current) return

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)")
    const bounds = hero.getBoundingClientRect()
    const firstPaint = performance.getEntriesByName("first-contentful-paint")[0]
    // Keep the settled first paint when hydration arrives well after the content.
    if (
      reduced.matches ||
      document.hidden ||
      bounds.bottom <= 64 ||
      bounds.top >= window.innerHeight ||
      (firstPaint && performance.now() - firstPaint.startTime > 500)
    ) return

    const easing = { ease: [0.22, 1, 0.36, 1] as const }
    const players = [
      animate(question.current, { transform: ["translateY(-8px)", "none"] },
        { ...easing, duration: 0.28 }),
      animate(reply.current, { transform: ["translateX(12px)", "none"] },
        { ...easing, delay: 0.32, duration: 0.32 }),
      animate(invite.current, { transform: ["translateY(-16px) rotate(-2deg)", "none"] },
        { ...easing, delay: 0.76, duration: 0.56 }),
    ]

    function settle() {
      for (const player of players) player.cancel()
    }

    function settleWhenHidden() {
      if (document.hidden) settle()
    }

    function settleWhenReduced() {
      if (reduced.matches) settle()
    }

    const observer = new IntersectionObserver(([entry]) => {
      if (entry && !entry.isIntersecting) {
        settle()
        observer.disconnect()
      }
    }, { rootMargin: "-64px 0px 0px" })
    observer.observe(hero)
    document.addEventListener("visibilitychange", settleWhenHidden)
    reduced.addEventListener("change", settleWhenReduced)

    return () => {
      settle()
      observer.disconnect()
      document.removeEventListener("visibilitychange", settleWhenHidden)
      reduced.removeEventListener("change", settleWhenReduced)
    }
  }, [])

  return (
    <div
      data-landing-desk
      className="relative isolate col-start-7 col-end-[-1] grid min-h-[clamp(23rem,35vw,30rem)] min-w-0 content-center gap-2.5 overflow-clip rounded-landing-panel p-[clamp(1rem,3vw,2.75rem)] min-[1024px]:gap-0 [@media(max-width:1023px)]:col-1 [@media(max-width:1023px)]:min-h-0"
      ref={desk}
    >
      <EvidenceCard className={messageCard + " min-[1024px]:[rotate:-2deg]"} ref={question}>
        <div className={messageByline}>
          <span className={messageInitial} aria-hidden="true">D</span>
          <span>Developer</span> <time className={messageTime}>09:12</time>
        </div>
        <p className={messageText}>Do we know what the client signed off on?</p>
      </EvidenceCard>
      <EvidenceCard className={messageCard + " justify-self-end min-[1024px]:-mt-1 min-[1024px]:pb-9 min-[1024px]:[rotate:1deg]"} ref={reply}>
        <div className={messageByline}>
          <span className={messageInitial} aria-hidden="true">M</span>
          <span>Maya · Business analyst</span>
          <time className={messageTime}>09:14</time>
        </div>
        <p className={messageText}>Let me find their last email.</p>
      </EvidenceCard>
      <EvidenceCard
        className="w-[96%] justify-self-center [border-left:5px_solid_var(--red)] bg-rose p-[clamp(.9rem,1.8vw,1.5rem)] text-red shadow-[0_12px_25px_-14px_#26161266] min-[1024px]:-mt-1"
        ref={invite}
      >
        <div className="flex items-center gap-[.45rem] text-[.82rem]">
          <CalendarDays size={17} aria-hidden="true" /> Calendar invitation
        </div>
        <strong className="my-[.4rem] block text-[clamp(1.35rem,2.2vw,2rem)] tracking-[-.045em]">Requirements alignment</strong>
        <p className={heroMono + " flex flex-wrap justify-between gap-x-2 gap-y-1"}>
          09:30 – 10:00 <span>30 min</span>
        </p>
      </EvidenceCard>
    </div>
  )
}

export function SourceStrip() {
  const [paused, setPaused] = useState(false)
  return (
    <div className="mt-10 overflow-hidden border-t border-line">
      <div className="my-[.65rem] flex items-center justify-between text-[.85rem] text-muted-ink">
        <span>Example sources</span>
        <Button
          size="icon"
          variant="ghost"
          className="motion-reduce:hidden"
          aria-label={paused ? "Play source logos" : "Pause source logos"}
          onClick={() => setPaused(!paused)}
        >
          {paused ? <Play /> : <Pause />}
        </Button>
      </div>
      <ul className="sr-only">
        {sourceNames.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
      <Marquee
        aria-hidden="true"
        data-landing-marquee
        className="[--gap:2.5rem] [&_span]:flex [&_span]:items-center [&_span]:gap-[.55rem] [&_span]:font-[550] [&_span]:whitespace-nowrap"
        data-paused={paused}
        pauseOnHover
      >
        {sourceNames.map((name) => (
          <span key={name}>
            <SourceIcon name={name} />
            {name}
          </span>
        ))}
      </Marquee>
    </div>
  )
}

export function ProjectFlow() {
  const { ref, time } = useStoryClock(2.6)
  const jira = useRef<HTMLDivElement>(null),
    wiki = useRef<HTMLDivElement>(null),
    mail = useRef<HTMLDivElement>(null),
    core = useRef<HTMLSpanElement>(null)
  const inputs = [
    { name: "Jira", ref: jira },
    { name: "Confluence", ref: wiki },
    { name: "Gmail", ref: mail },
  ] as const
  return (
    <figure className="min-w-0 overflow-hidden rounded-landing-panel border border-line bg-paper">
      <figcaption className="border-b border-line px-5 py-4 font-semibold">One project knowledge base</figcaption>
      <div ref={ref} className="relative grid gap-[.55rem] bg-[radial-gradient(var(--line)_.7px,transparent_1px)] bg-size-[10px_10px] p-5">
        {inputs.map(({ name, ref: input }) => (
          <div key={name} ref={input} className="relative z-1 flex w-[54%] items-center gap-[.65rem] border-l-2 border-source-line bg-rose px-[.8rem] py-2 text-red">
            <SourceIcon name={name} size={22} />
            {name}
          </div>
        ))}
        {inputs.map(({ name, ref: input }) => (
          <AnimatedBeam
            key={name}
            containerRef={ref}
            fromRef={input}
            toRef={core}
            time={time}
          />
        ))}
        <div className="relative mt-[.6rem] flex items-center gap-[.65rem] rounded-evidence bg-mint p-4 text-[1.6rem] font-semibold text-mint-ink">
          <span ref={core} className="absolute top-0 right-[12%] w-1" />
          <Layers2 />
          SpecAI
        </div>
        <div className="flex flex-wrap items-center justify-around gap-2 text-[.84rem] text-muted-ink [&_span]:flex [&_span]:items-center [&_span]:gap-[.4rem]">
          <span>
            <MessageSquare size={16} /> Team answers
          </span>
          <span>
            <FileText size={16} /> Versioned requirements
          </span>
        </div>
      </div>
    </figure>
  )
}
