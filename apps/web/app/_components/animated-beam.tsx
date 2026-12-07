"use client"

// Magic UI Animated Beam. The gradient follows the shared, pausable story clock.
import { useEffect, useId, useState, type RefObject } from "react"
import { motion, useTransform, type MotionValue } from "motion/react"

type ElementRef = RefObject<HTMLElement | null>

export function AnimatedBeam({
  containerRef,
  fromRef,
  toRef,
  time,
}: {
  containerRef: ElementRef
  fromRef: ElementRef
  toRef: ElementRef
  time: MotionValue<number>
}) {
  const id = useId()
  const [path, setPath] = useState("")
  const length = useTransform(time, [1, 2.3], [0, 1])
  useEffect(() => {
    const box = containerRef.current
    const from = fromRef.current
    const to = toRef.current
    if (!box || !from || !to) return
    function measure() {
      if (!box || !from || !to) return
      const bounds = box.getBoundingClientRect()
      const a = from.getBoundingClientRect()
      const b = to.getBoundingClientRect()
      const x = a.right - bounds.left
      const y = a.top + a.height / 2 - bounds.top
      const destX = b.left + b.width / 2 - bounds.left
      const destY = b.top - bounds.top
      setPath(
        `M ${x} ${y} H ${destX - 12} Q ${destX} ${y} ${destX} ${y + 12} V ${destY}`
      )
    }
    const observer = new ResizeObserver(measure)
    for (const node of [box, from, to]) observer.observe(node)
    measure()
    return () => observer.disconnect()
  }, [containerRef, fromRef, toRef])
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
      fill="none"
    >
      <defs>
        <linearGradient id={id} x1="100%" x2="0%" y1="0%" y2="0%">
          <stop stopColor="var(--source-line)" />
          <stop offset="1" stopColor="var(--trace)" />
        </linearGradient>
      </defs>
      <path
        d={path}
        stroke="var(--trace)"
        strokeOpacity=".25"
        strokeWidth="1"
        strokeDasharray="3 5"
      />
      <motion.path
        d={path}
        stroke={`url(#${id})`}
        strokeWidth="2.5"
        strokeLinecap="round"
        style={{
          pathLength: length,
          opacity: useTransform(time, [1, 1.04], [0, 1]),
        }}
      />
    </svg>
  )
}
