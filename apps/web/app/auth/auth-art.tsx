"use client"

import { useEffect, useRef } from "react"
import { animate, useMotionValue, useReducedMotion } from "motion/react"
import { FileText } from "lucide-react"
import { AnimatedBeam } from "../_components/animated-beam"
import { SourceIcon } from "../_components/source-icon"

export function AuthArt() {
  const board = useRef<HTMLDivElement>(null)
  const message = useRef<HTMLDivElement>(null)
  const decision = useRef<HTMLDivElement>(null)
  const time = useMotionValue(2.3)
  const reduce = useReducedMotion()
  useEffect(() => {
    if (reduce !== false) {
      time.set(2.3)
      return
    }
    time.set(1)
    return animate(time, 2.3, { duration: 1.1, ease: "easeOut" }).stop
  }, [reduce, time])
  return (
    <aside aria-label="Example project decision" className="hidden self-stretch border-l border-line bg-wash px-[clamp(2rem,5vw,6rem)] py-16 lg:flex lg:flex-col lg:justify-center">
      <div className="mx-auto w-full max-w-lg">
        <h2 className="max-w-[10ch] text-[clamp(3.5rem,5.3vw,6rem)] leading-[.97] font-semibold tracking-[-.075em]">Every decision has a source.</h2>
        <div ref={board} className="relative mt-12 pb-2">
          <AnimatedBeam containerRef={board} fromRef={message} toRef={decision} time={time} />
          <div ref={message} className="relative w-[65%] rounded-evidence border border-line bg-sheet p-5">
            <p className="flex items-center gap-2 font-mono text-xs text-muted-ink"><SourceIcon name="Gmail" size={18} /> Client email</p>
            <p className="mt-3 leading-snug">“Let’s move approvals to the next release.”</p>
          </div>
          <div ref={decision} className="relative mt-12 ml-auto w-[47%] rounded-evidence bg-mint p-5 text-mint-ink">
            <p className="flex items-center gap-2 font-mono text-xs"><FileText size={16} /> Release scope</p>
            <p className="mt-3 font-semibold">Approvals deferred.</p>
            <p className="mt-2 font-mono text-xs">Source · Client email</p>
          </div>
        </div>
      </div>
    </aside>
  )
}
