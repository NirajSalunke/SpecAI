"use client"

import { useLayoutEffect, useRef, useState } from "react"
import { useMotionValueEvent, useScroll, useSpring } from "motion/react"
import { checkpoint, jumpOnLanding, useReleaseScroll } from "./release-scroll"

export const releaseSteps = [
  { id: "request", label: "Inbox" },
  { id: "chat", label: "Team chat" },
  { id: "history", label: "Requirements" },
] as const

const initial = { distance: 0, offset: 64, height: 0, headerHeight: 0, compact: false }

export function useReleaseLayout(citationOpen: boolean) {
  const track = useRef<HTMLElement>(null)
  const header = useRef<HTMLDivElement>(null)
  const panels = useRef<(HTMLElement | null)[]>([])
  const [layout, setLayout] = useState(initial)
  const [step, setStep] = useState(0)
  const active = useRef(0)
  const realign = useRef<number | null>(null)
  const focusStep = useRef<number | null>(null)
  const { scrollY, scrollYProgress } = useScroll({
    target: track,
    offset: [
      `start ${layout.offset}px`,
      `end ${layout.offset + layout.height}px`,
    ],
    trackContentSize: true,
  })
  useReleaseScroll(track, layout.distance, layout.offset)
  const progress = useSpring(scrollYProgress, {
    stiffness: 420,
    damping: 34,
    mass: 0.65,
  })

  function align(index: number, point = checkpoint) {
    const element = layout.distance ? track.current : panels.current[index]
    if (!element) return
    const top =
      window.scrollY + element.getBoundingClientRect().top - layout.offset -
      (layout.distance ? 0 : layout.headerHeight)
    jumpOnLanding(top + layout.distance * (index + point))
    if (layout.distance) progress.jump((index + point) / releaseSteps.length)
  }

  function jump(index: number, point = checkpoint, moveFocus = true) {
    if (!moveFocus) {
      align(index, point)
      return
    }
    focusStep.current = index
    active.current = index
    setStep(index)
    align(index)
    // A same-step jump still needs to move focus.
    if (index === step) {
      panels.current[index]?.querySelector("h3")?.focus({ preventScroll: true })
      focusStep.current = null
    }
  }

  useLayoutEffect(() => {
    const root = track.current
    const workspaceHeader = header.current
    if (!root || !workspaceHeader) return
    const nav = root
      .closest("main")
      ?.parentElement?.querySelector("[data-landing-header]")
    const motion = window.matchMedia("(prefers-reduced-motion: no-preference)")
    let current = initial
    let widthBuffer = false
    let heightBuffer = false
    const measure = () => {
      const offset = nav?.getBoundingClientRect().height || 64
      const { innerWidth, innerHeight } = window
      if (current.distance && motion.matches) {
        widthBuffer = innerWidth < 1024
        heightBuffer = innerHeight < 560
      }
      if (innerWidth >= 1032) widthBuffer = false
      if (innerHeight >= 572) heightBuffer = false
      const pinned = motion.matches && innerWidth >= 1024 && innerHeight >= 560 &&
        !widthBuffer && !heightBuffer
      const height = pinned ? innerHeight - offset : 0
      const distance = height
      const compact = pinned && (innerHeight < 840 || innerWidth < 1280)
      const headerHeight = workspaceHeader.offsetHeight
      if (
        distance === current.distance &&
        offset === current.offset &&
        headerHeight === current.headerHeight &&
        compact === current.compact
      )
        return
      const bounds = root.getBoundingClientRect()
      if ((distance || current.distance) &&
          bounds.top <= current.offset + 1 &&
          bounds.bottom > current.offset + (current.distance ? 0 : current.headerHeight)) {
        realign.current = active.current
      }
      current = { distance, offset, height, headerHeight, compact }
      setLayout(current)
    }
    const observer = new ResizeObserver(measure)
    for (const node of [nav, workspaceHeader]) {
      if (node) observer.observe(node)
    }
    window.addEventListener("resize", measure)
    window.visualViewport?.addEventListener("resize", measure)
    motion.addEventListener("change", measure)
    document.fonts.addEventListener("loadingdone", measure)
    measure()
    return () => {
      observer.disconnect()
      window.removeEventListener("resize", measure)
      window.visualViewport?.removeEventListener("resize", measure)
      motion.removeEventListener("change", measure)
      document.fonts.removeEventListener("loadingdone", measure)
    }
  }, [])

  function select(index: number) {
    if (index === active.current) return
    active.current = index
    setStep(index)
  }

  useMotionValueEvent(progress, "change", (value) => {
    if (
      !layout.distance ||
      realign.current !== null ||
      focusStep.current !== null
    )
      return
    const position = value * releaseSteps.length
    const current = active.current
    // Keep the selected step steady while hovering around a dissolve.
    if (position > current + 1.015) select(Math.min(2, Math.floor(position)))
    if (position < current - 0.015) select(Math.max(0, Math.floor(position)))
  })

  useMotionValueEvent(scrollY, "change", () => {
    if (
      layout.distance ||
      realign.current !== null ||
      focusStep.current !== null
    )
      return
    select(
      panels.current.reduce(
        (last, panel, index) =>
          panel && panel.getBoundingClientRect().top <= layout.offset + layout.headerHeight + 1
            ? index
            : last,
        0
      )
    )
  })

  useLayoutEffect(() => {
    if (!citationOpen && realign.current !== null) {
      const index = realign.current
      realign.current = null
      align(index)
    }
    if (focusStep.current !== null) {
      const index = focusStep.current
      align(index)
      panels.current[index]?.querySelector("h3")?.focus({ preventScroll: true })
      focusStep.current = null
    }
  })

  return { track, header, panels, layout, step, jump, progress }
}
