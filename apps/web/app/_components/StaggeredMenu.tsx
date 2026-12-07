"use client"

// React Bits StaggeredMenu (TS + Tailwind), adapted for SpecAI's native modal.
// https://reactbits.dev/components/staggered-menu
import { useEffect, useId, useLayoutEffect, useRef } from "react"
import { flushSync } from "react-dom"
import Link from "next/link"
import { ArrowUpRight, Menu, X } from "lucide-react"
import { navigationPages } from "@/src/config/nav"
import { useUiStore } from "@/src/stores/ui-store"
import { LandingThemeToggle } from "./landing-theme-toggle"
import { landingMono, menuButton } from "./landing-ui"

const menuPages = navigationPages.filter(({ ready, menu }) => ready && menu)

type Gsap = typeof import("gsap").gsap
const reducedMotion = "(prefers-reduced-motion: reduce)"
const menuBackdrop =
  "backdrop:bg-ink/45 backdrop:opacity-0 backdrop:[transition:opacity_150ms_ease,display_150ms_allow-discrete,overlay_150ms_allow-discrete] open:backdrop:opacity-100 starting:open:backdrop:opacity-0 motion-reduce:backdrop:[transition:none]! lg:backdrop:backdrop-blur-[3px] dark:backdrop:bg-paper/65"
const menuItem =
  "group/menu-item relative grid min-h-[clamp(5rem,13dvh,7rem)] grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-t border-line px-2 py-3.5 text-[clamp(2.75rem,6vw,4.5rem)] leading-[1.1] font-semibold tracking-[-.055em] transition-[background-color] duration-[180ms] ease-out before:absolute before:inset-x-0 before:-top-px before:h-px before:origin-left before:scale-x-0 before:bg-pine before:transition-transform before:duration-[180ms] before:ease-out before:content-[''] [&:is(:hover,:focus-visible,[aria-current=page])]:bg-[color-mix(in_srgb,var(--mint)_48%,var(--paper))] [&:is(:hover,:focus-visible,[aria-current=page])]:text-pine [&:is(:hover,:focus-visible,[aria-current=page])]:before:scale-x-100 [@media(max-height:640px)]:min-h-16 [@media(max-height:640px)]:text-[clamp(2.25rem,6vw,3.25rem)] motion-reduce:transition-none motion-reduce:before:transition-none"

export function StaggeredMenu({ currentPath, year }: { currentPath: string; year: number }) {
  const open = useUiStore((state) => state.menuOpen)
  const closeMenu = useUiStore((state) => state.closeMenu)
  const toggleMenu = useUiStore((state) => state.toggleMenu)
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const gsap = useRef<Gsap | null>(null)
  const timeline = useRef<ReturnType<Gsap["timeline"]> | null>(null)
  useEffect(() => {
    function prepareAnimation() {
      if (window.matchMedia(reducedMotion).matches) return
      void import("gsap").then(({ gsap: engine }) => {
        gsap.current = engine
      }).catch(() => {
        // The modal remains usable if the optional animation cannot load.
      })
    }

    if (typeof window.requestIdleCallback === "function") {
      const idle = window.requestIdleCallback(prepareAnimation)
      return () => window.cancelIdleCallback(idle)
    }
    const timeout = window.setTimeout(prepareAnimation, 1500)
    return () => window.clearTimeout(timeout)
  }, [])

  useLayoutEffect(() => {
    const popup = dialog.current
    if (!popup) return

    if (!open) {
      if (popup.open) {
        popup.close()
        trigger.current?.focus({ preventScroll: true })
      }
      return
    }

    if (!popup.open) popup.showModal()
    close.current?.focus({ preventScroll: true })

    const motion = window.matchMedia(reducedMotion)
    if (motion.matches) return

    const engine = gsap.current
    if (!engine) {
      // A cold open is usable immediately and primes animation for the next open.
      void import("gsap").then(({ gsap: loaded }) => {
        gsap.current = loaded
      }).catch(() => {})
      return
    }

    const layers = popup.querySelectorAll("[data-landing-menu-layer]")
    const panel = popup.querySelector("[data-landing-menu-panel]")
    const labels = popup.querySelectorAll("[data-landing-menu-label]")
    const animation = engine.context(() => {
      engine.set([...layers, panel], { xPercent: 100 })
      engine.set(labels, { yPercent: 140, rotate: 10 })

      // The registry motion uses a train of colored layers, then the panel and labels.
      timeline.current = engine.timeline({ defaults: { ease: "power4.out" } })
        .to(layers, { xPercent: 0, duration: 0.5, stagger: 0.07 }, 0)
        .to(panel, { xPercent: 0, duration: 0.55 }, 0.22)
        .to(labels, { yPercent: 0, rotate: 0, duration: 0.46, stagger: 0.055 }, 0.34)
    }, popup)

    function settleForReducedMotion() {
      if (motion.matches) timeline.current?.progress(1)
    }

    motion.addEventListener("change", settleForReducedMotion)
    return () => {
      motion.removeEventListener("change", settleForReducedMotion)
      timeline.current = null
      animation.revert()
    }
  }, [open])

  return (
    <>
      <button
        type="button"
        ref={trigger}
        data-landing-menu-trigger
        className={menuButton + " relative"}
        aria-expanded={open}
        aria-controls={id}
        aria-haspopup="dialog"
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={toggleMenu}
      >
        <Menu size={20} aria-hidden="true" />
      </button>
      <dialog
        ref={dialog}
        id={id}
        aria-labelledby={id + "-title"}
        data-landing-menu
        className={menuBackdrop + " fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-none overflow-visible bg-transparent text-ink opacity-0 [--menu-gutter:max(clamp(1.25rem,4vw,4rem),calc((100vw_-_75rem)/2))] [transition:opacity_150ms_ease,display_150ms_allow-discrete,overlay_150ms_allow-discrete] open:opacity-100 starting:open:opacity-0 motion-reduce:[transition:none]! sm:w-[30rem] lg:w-[34rem] [&_:is(a,button):focus-visible]:[outline-offset:-3px]!"}
        onCancel={(event) => {
          event.preventDefault()
          closeMenu()
        }}
        onClose={(event) => {
          if (!event.currentTarget.open) closeMenu()
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) closeMenu()
        }}
        onKeyDown={(event) => {
          if (event.key !== "Tab") return

          timeline.current?.progress(1)
          const controls = event.currentTarget.querySelectorAll<HTMLElement>(
            "a[href], button:not(:disabled)"
          )
          const first = controls[0]
          const last = controls[controls.length - 1]
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault()
            last?.focus()
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first?.focus()
          }
        }}
      >
        <h2 id={id + "-title"} className="sr-only">SpecAI menu</h2>
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <div data-landing-menu-layer className="absolute inset-0 bg-paper" />
          <div data-landing-menu-layer className="absolute inset-0 bg-landing-band" />
          <div data-landing-menu-layer className="absolute inset-0 bg-landing-action" />
        </div>
        <button
          ref={close}
          type="button"
          aria-label="Close menu"
          className={menuButton + " absolute top-2.5 right-[clamp(1.25rem,var(--menu-gutter),10rem)] z-2"}
          onClick={closeMenu}
        >
          <X size={20} aria-hidden="true" />
        </button>
        <div data-landing-menu-panel className="relative flex h-full flex-col overflow-y-auto overscroll-contain border-l border-line bg-sheet px-[clamp(1.25rem,5vw,3.5rem)] pt-[clamp(5.5rem,15dvh,8rem)] pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-[-24px_0_48px_-24px_rgb(0_0_0/.24)] [@media(max-height:640px)]:pt-16 dark:border-[color:color-mix(in_srgb,var(--line)_85%,var(--ink))] dark:bg-[color-mix(in_srgb,var(--paper)_82%,var(--background))] dark:shadow-[-24px_0_48px_-24px_rgb(0_0_0/.5)]">
          <nav aria-label="Site navigation" className="shrink-0">
            <ul className="m-0 list-none p-0">
              {menuPages.map(({ href, label, arrow }) => (
                <li key={href} className="overflow-hidden">
                  <Link
                    href={href}
                    prefetch={href === "/docs" ? false : undefined}
                    onNavigate={() => flushSync(closeMenu)}
                    aria-current={currentPath === href ? "page" : undefined}
                    className={menuItem + " cursor-pointer active:bg-mint! active:text-mint-ink!"}
                  >
                    <span className="transition-[translate] duration-[180ms] ease-out group-hover/menu-item:translate-x-1 group-focus-visible/menu-item:translate-x-1 motion-reduce:translate-none! motion-reduce:transition-none">
                      <span data-landing-menu-label className="inline-block">{label}</span>
                    </span>
                    {arrow && <ArrowUpRight size={22} aria-hidden="true" />}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <LandingThemeToggle />
          <div className={landingMono + " mt-auto flex flex-wrap justify-between gap-x-4 gap-y-1 pt-5 text-muted-ink"}>
            <span>© {year} SpecAI</span>
            <span>Project context, shared.</span>
          </div>
        </div>
      </dialog>
    </>
  )
}
