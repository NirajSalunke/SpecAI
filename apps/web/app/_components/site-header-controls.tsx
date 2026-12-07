"use client"

import { useEffect, useRef, type ReactNode } from "react"
import Link from "next/link"
import { secondaryFeedback } from "./landing-ui"

export function StickySiteHeader({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLElement>(null)

  useEffect(() => {
    const header = ref.current
    if (!header) return

    function updateBackdrop() {
      header?.toggleAttribute("data-at-top", window.scrollY <= 0)
    }

    updateBackdrop()
    window.addEventListener("scroll", updateBackdrop, { passive: true })
    return () => window.removeEventListener("scroll", updateBackdrop)
  }, [])

  return (
    <header
      ref={ref}
      data-landing-header
      className="sticky top-0 z-20 h-(--landing-nav-height) border-b border-line bg-paper data-[at-top]:border-transparent data-[at-top]:bg-transparent"
    >
      {children}
    </header>
  )
}

export function SiteBrandLink({
  href,
  current,
  children,
}: {
  href: string
  current: boolean
  children: ReactNode
}) {
  return (
    <Link
      href={href}
      className={secondaryFeedback + " flex min-h-11 items-center gap-[.45rem] text-[1.6rem] font-bold tracking-[-.065em] [&_svg]:text-pine aria-[current=page]:[&_span]:text-pine aria-[current=page]:[&_span]:underline aria-[current=page]:[&_span]:underline-offset-[.24em] [header:has([data-landing-menu][open])_&>span]:no-underline [header:has([data-landing-menu][open])_&]:after:invisible [@media(max-width:740px)]:gap-[.3rem] [@media(max-width:740px)]:text-[1.35rem] [@media(max-width:740px)]:[&_svg]:w-[1.2rem]"}
      aria-label="SpecAI home"
      aria-current={current ? "page" : undefined}
      onClick={(event) => {
        if (!current || event.defaultPrevented || event.button !== 0 ||
          event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return

        event.preventDefault()
        if (window.location.hash) {
          window.history.replaceState(
            window.history.state,
            "",
            window.location.pathname + window.location.search
          )
        }
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
        window.scrollTo({ top: 0, behavior: reduced ? "instant" : "smooth" })
      }}
    >
      {children}
    </Link>
  )
}
