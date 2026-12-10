"use client"

import { motion, useTransform, type MotionValue } from "motion/react"
import type { ReactNode } from "react"
import { Check } from "lucide-react"

export type Scrub = MotionValue<number>
type Beat = readonly [start: number, end: number]

export function useReveal(progress: Scrub, [start, end]: Beat, offset = 10) {
  const opacity = useTransform(progress, [start, end], [0, 1])
  const y = useTransform(progress, [start, end], [offset, 0])
  // The visual fade also controls when its links can receive focus.
  const visibility = useTransform(opacity, (value) =>
    value > 0.01 ? "visible" : "hidden"
  )
  return { opacity, y, visibility }
}

export function Reveal({
  progress,
  at,
  offset,
  className,
  children,
}: {
  progress: Scrub
  at: Beat
  offset?: number
  className?: string
  children: ReactNode
}) {
  const style = useReveal(progress, at, offset)
  return (
    <motion.div className={className} style={style}>
      {children}
    </motion.div>
  )
}

export function Sweep({
  progress,
  at,
  className,
}: {
  progress: Scrub
  at: Beat
  className: string
}) {
  const clipPath = useTransform(
    progress,
    [...at],
    ["inset(0 100% 0 0)", "inset(0 0% 0 0)"]
  )
  return (
    <motion.span
      aria-hidden="true"
      className={className}
      style={{ clipPath }}
    />
  )
}

function ChecklistItem({
  progress,
  at,
  children,
}: {
  progress: Scrub
  at: number
  children: string
}) {
  const opacity = useTransform(progress, [at - 0.07, at], [0, 1])
  const scale = useTransform(progress, [at - 0.07, at], [0.7, 1])
  return (
    <li className="flex items-center gap-3 text-[clamp(.925rem,1.15vw,1.2rem)]">
      <span
        className="grid size-5 shrink-0 place-items-center rounded-full border border-line"
        aria-hidden="true"
      >
        <motion.span
          className="grid size-full place-items-center rounded-full bg-mint text-mint-ink"
          style={{ opacity, scale }}
        >
          <Check size={12} />
        </motion.span>
      </span>
      {children}
    </li>
  )
}

export function Checklist({
  progress,
  items,
}: {
  progress: Scrub
  items: readonly (readonly [string, number])[]
}) {
  return (
    <ul aria-label="Walkthrough milestones" className="mt-5 grid gap-3">
      {items.map(([label, at]) => (
        <ChecklistItem key={label} progress={progress} at={at}>
          {label}
        </ChecklistItem>
      ))}
    </ul>
  )
}
