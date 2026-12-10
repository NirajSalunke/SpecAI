"use client"

import Link from "next/link"
import { motion } from "motion/react"
import { useRef, useState, type MouseEvent, type ReactNode } from "react"
import { cn } from "@workspace/ui/lib/utils"

type Ripple = { id: number; x: number; y: number; size: number }

type RippleActionProps = {
  href?: string
  navbar?: boolean
  className?: string
  children: ReactNode
  disabled?: boolean
  "aria-disabled"?: boolean
  onClick?: (event: MouseEvent<HTMLElement>) => void
}

export function RippleAction({
  href,
  navbar = false,
  className,
  children,
  disabled,
  "aria-disabled": ariaDisabled,
  onClick,
}: RippleActionProps) {
  const [ripple, setRipple] = useState<Ripple | null>(null)
  const nextId = useRef(0)
  const classes = cn(
    className,
    "relative isolate min-h-11 cursor-pointer disabled:cursor-default transition-[scale,background-color] duration-[140ms] ease-out active:scale-[.97] motion-reduce:transition-none motion-reduce:active:scale-100",
  )

  function handleClick(event: MouseEvent<HTMLElement>) {
    onClick?.(event)
    if (event.defaultPrevented || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return

    const element = event.currentTarget
    const bounds = element.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return

    // Map the viewport point back through the press scale to the overlay.
    const width = element.offsetWidth
    const height = element.offsetHeight
    const x = event.detail === 0 ? width / 2 : (event.clientX - bounds.left) * width / bounds.width
    const y = event.detail === 0 ? height / 2 : (event.clientY - bounds.top) * height / bounds.height
    const size = 2 * Math.hypot(Math.max(x, width - x), Math.max(y, height - y))
    setRipple({ id: ++nextId.current, x, y, size })
  }

  const content = (
    <>
      {ripple && (
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-0 overflow-hidden [border-radius:inherit] motion-reduce:hidden",
            navbar && "[clip-path:inset(2px_0_round_var(--landing-evidence-radius))]",
          )}
        >
          <motion.span
            key={ripple.id}
            data-landing-ripple
            className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-current/30"
            style={{ left: ripple.x, top: ripple.y, width: ripple.size, height: ripple.size }}
            initial={{ scale: 0, opacity: 1 }}
            animate={{ scale: 1, opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            onAnimationComplete={() => {
              setRipple((current) => current?.id === ripple.id ? null : current)
            }}
          />
        </span>
      )}
      <span className="relative">{children}</span>
    </>
  )

  if (href) {
    return <Link href={href} data-landing-cta={navbar || undefined} className={classes} onClick={handleClick}>{content}</Link>
  }

  return <button type="button" disabled={disabled} aria-disabled={ariaDisabled} className={classes} onClick={handleClick}>{content}</button>
}
