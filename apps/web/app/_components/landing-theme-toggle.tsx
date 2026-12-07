"use client"

import { useTheme } from "next-themes"
import { useSyncExternalStore } from "react"

const subscribe = () => () => {}
const clientSnapshot = () => true
const serverSnapshot = () => false
const themeOption = "min-h-11 min-w-11 cursor-pointer rounded px-3.5 text-[.875rem] transition-colors duration-[150ms] hover:bg-paper aria-pressed:bg-pine aria-pressed:text-on-pine aria-pressed:hover:bg-[color-mix(in_srgb,var(--pine)_92%,var(--paper))] active:bg-mint! active:text-mint-ink! aria-pressed:focus-visible:[outline-color:var(--on-pine)]! motion-reduce:transition-none"

export function LandingThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme()
  const hydrated = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot)
  const selected = hydrated ? resolvedTheme : undefined

  return (
    <div className="flex shrink-0 items-center justify-between gap-3 border-t border-line px-1 pt-3.5 font-semibold">
      <span>Theme</span>
      <div className="inline-grid grid-cols-2 gap-1 rounded-evidence bg-wash p-1" role="group" aria-label="Color theme">
        <button className={themeOption} type="button" aria-pressed={selected === "light"} onClick={() => setTheme("light")}>
          Light
        </button>
        <button className={themeOption} type="button" aria-pressed={selected === "dark"} onClick={() => setTheme("dark")}>
          Dark
        </button>
      </div>
    </div>
  )
}
