"use client"

import { useEffect, useRef, type ReactNode } from "react"
import {
  animate,
  motion,
  useInView,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "motion/react"

// A local clock lets an illustration finish at reading speed, even after a visitor
// scrolls away, switches tabs, or replays a conversation.
export function useStoryClock(duration: number, replay = 0, enabled = true) {
  const ref = useRef<HTMLDivElement>(null)
  const visible = useInView(ref, { amount: 0.2 })
  const reduced = useReducedMotion()
  const time = useMotionValue(0)
  useEffect(() => {
    time.set(0)
  }, [time, replay])
  useEffect(() => {
    if (reduced) {
      time.set(duration)
      return
    }
    if (!enabled || !visible || time.get() >= duration) return
    const player = animate(time, duration, {
      duration: duration - time.get(),
      ease: "linear",
      autoplay: false,
    })
    const sync = () => {
      if (document.hidden) player.pause()
      else player.play()
    }
    sync()
    document.addEventListener("visibilitychange", sync)
    return () => {
      player.stop()
      document.removeEventListener("visibilitychange", sync)
    }
  }, [duration, enabled, reduced, visible, time, replay])
  return { ref, time }
}

export function Arrival({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  const { ref, time } = useStoryClock(1)
  const y = useTransform(time, [0, 1], [16, 0])
  return (
    <div ref={ref} className={className}>
      <motion.div style={{ y }}>{children}</motion.div>
    </div>
  )
}
