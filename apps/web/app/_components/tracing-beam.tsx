"use client"

// Aceternity UI Tracing Beam, sized to the source records and themed for SpecAI.
import { useId, useRef, type ReactNode } from "react"
import { motion, useScroll, useSpring, useTransform } from "motion/react"

export function TracingBeam({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const gradient = useId()
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 80%", "end 60%"] })
  const progress = useSpring(scrollYProgress, { stiffness: 240, damping: 42 })
  const head = useTransform(progress, [0, 1], ["0%", "100%"])
  const tail = useTransform(progress, [0, 1], ["-45%", "55%"])
  return (
    <div ref={ref} className="relative pl-8 sm:pl-12">
      <svg aria-hidden="true" className="absolute inset-y-0 left-0 h-full w-4" viewBox="0 0 16 100" preserveAspectRatio="none">
        <defs>
          <motion.linearGradient id={gradient} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={tail} y2={head}>
            <stop stopColor="var(--trace)" stopOpacity="0" />
            <stop offset=".8" stopColor="var(--trace)" />
            <stop offset="1" stopColor="var(--accent)" />
          </motion.linearGradient>
        </defs>
        <path d="M2 0V11L13 14V77L2 80V100" fill="none" stroke="var(--line)" vectorEffect="non-scaling-stroke" strokeWidth="2" />
        <path d="M2 0V11L13 14V77L2 80V100" fill="none" stroke={`url(#${gradient})`} vectorEffect="non-scaling-stroke" strokeWidth="3" className="motion-reduce:hidden" />
      </svg>
      {children}
    </div>
  )
}
