"use client"

import { useEffect, type RefObject } from "react"
import type Lenis from "lenis"

export const checkpoint = 0.78
export const transitionHalf = 0.09
let smoother: Lenis | undefined

const easeOut = (point: number) => 1 - Math.pow(1 - point, 3)
const modalOpen = () =>
  Boolean(document.querySelector('dialog[open], [role="dialog"][data-open]'))

export function jumpOnLanding(top: number) {
  if (smoother && !modalOpen()) smoother.scrollTo(top, { immediate: true })
  else window.scrollTo({ top, behavior: "instant" })
}

export function useReleaseScroll(
  track: RefObject<HTMLElement | null>,
  distance: number,
  offset: number
) {
  const enabled = distance > 0
  useEffect(() => {
    if (!enabled) return
    let disposed = false
    let instance: Lenis | undefined
    let paused = false
    const observer = new MutationObserver(() => {
      if (!instance) return
      const blocked = modalOpen()
      if (blocked === paused) return
      paused = blocked
      if (blocked) instance.stop()
      else instance.start()
    })
    const load = async () => {
      try {
        const { default: Lenis } = await import("lenis")
        if (disposed) return
        instance = new Lenis({
          autoRaf: true,
          lerp: 0.1,
          smoothWheel: true,
          syncTouch: false,
          anchors: false,
          prevent: (node) =>
            node.hasAttribute("data-release-scrollable") &&
            node.scrollHeight > node.clientHeight + 1,
        })
        paused = modalOpen()
        if (paused) instance.stop()
        smoother = instance
        observer.observe(document.body, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ["open", "data-open"],
        })
      } catch {
        // Native scrolling and the same checkpoint behavior remain available.
      }
    }
    const idle = typeof window.requestIdleCallback === "function"
    const task = idle
      ? window.requestIdleCallback(
          () => {
            void load()
          },
          { timeout: 1200 }
        )
      : window.setTimeout(() => {
          void load()
        }, 250)
    const anchor = (event: MouseEvent) => {
      if (
        !instance ||
        paused ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      )
        return
      const link =
        event.target instanceof Element
          ? event.target.closest('a[href="#how"]')
          : null
      const target = document.getElementById("how")
      const nav = document.querySelector("[data-landing-header]")
      if (!link || !target) return
      event.preventDefault()
      history.pushState(null, "", "#how")
      instance.scrollTo(
        window.scrollY +
          target.getBoundingClientRect().top -
          (nav?.getBoundingClientRect().height ?? 64) -
          16
      )
    }
    document.addEventListener("click", anchor)
    return () => {
      disposed = true
      if (idle) window.cancelIdleCallback(task)
      else window.clearTimeout(task)
      observer.disconnect()
      document.removeEventListener("click", anchor)
      instance?.destroy()
      if (smoother === instance) smoother = undefined
    }
  }, [enabled])

  useEffect(() => {
    const root = track.current
    if (!root || !distance) return
    let start = 0
    let previous = window.scrollY
    let direction = 0
    let settling = false
    let timer = 0
    let frame = 0
    let pointerDown = false
    let pressPosition = 0
    const measure = () => {
      start = root.getBoundingClientRect().top + window.scrollY - offset
    }
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    void document.fonts.ready.then(measure)
    measure()

    const settle = () => {
      if (settling || pointerDown || modalOpen()) return
      if (
        smoother?.isScrolling === "smooth" &&
        Math.abs(smoother.velocity) > 1.5
      ) {
        schedule()
        return
      }
      const point = (window.scrollY - start) / distance
      const boundary = Math.round(point)
      const transition =
        (point - boundary + transitionHalf) / (2 * transitionHalf)
      if (boundary < 1 || boundary > 2 || transition <= 0 || transition >= 1)
        return
      const next = direction > 0 ? transition >= 0.3 : transition > 0.5
      const top = start + (boundary - Number(!next) + checkpoint) * distance
      settling = true
      if (smoother) {
        smoother.scrollTo(top, {
          duration: 0.7,
          easing: easeOut,
          onComplete: () => {
            settling = false
          },
        })
      } else {
        const from = window.scrollY
        const began = performance.now()
        const tick = (now: number) => {
          const progress = Math.min(1, (now - began) / 700)
          window.scrollTo({
            top: from + (top - from) * easeOut(progress),
            behavior: "instant",
          })
          if (progress < 1) frame = requestAnimationFrame(tick)
          else settling = false
        }
        frame = requestAnimationFrame(tick)
      }
    }
    const schedule = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(settle, 165)
    }
    const scroll = () => {
      const current = window.scrollY
      if (!settling && current !== previous) {
        direction = Math.sign(current - previous)
        schedule()
      }
      previous = current
    }
    const input = () => {
      window.clearTimeout(timer)
      if (!settling) return
      cancelAnimationFrame(frame)
      // scrollTo can short-circuit when Lenis is already targeting this pixel.
      // reset cancels its animation and synchronizes it to the native position.
      smoother?.reset()
      previous = window.scrollY
      settling = false
    }
    const press = () => {
      pressPosition = window.scrollY
      pointerDown = true
      input()
    }
    const release = () => {
      pointerDown = false
      if (Math.abs(window.scrollY - pressPosition) > 1) schedule()
    }
    window.addEventListener("scroll", scroll, { passive: true })
    window.addEventListener("wheel", input, { capture: true, passive: true })
    window.addEventListener("keydown", input, true)
    window.addEventListener("pointerdown", press, true)
    window.addEventListener("pointerup", release, true)
    window.addEventListener("pointercancel", release, true)
    return () => {
      input()
      observer.disconnect()
      window.removeEventListener("scroll", scroll)
      window.removeEventListener("wheel", input, true)
      window.removeEventListener("keydown", input, true)
      window.removeEventListener("pointerdown", press, true)
      window.removeEventListener("pointerup", release, true)
      window.removeEventListener("pointercancel", release, true)
    }
  }, [distance, offset, track])
}
