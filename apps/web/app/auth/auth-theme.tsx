"use client"

import { useTheme } from "next-themes"
import { useSyncExternalStore } from "react"
import { AnimatedThemeToggler } from "../_components/animated-theme-toggler"

const subscribe = () => () => {}
export function AuthTheme() {
  const { resolvedTheme, setTheme } = useTheme()
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false)
  return <AnimatedThemeToggler
    className="grid size-11 place-items-center rounded-full border border-line text-pine transition-colors hover:border-trace hover:bg-wash active:bg-mint motion-reduce:transition-none"
    theme={hydrated && resolvedTheme === "dark" ? "dark" : "light"} onThemeChange={setTheme}
    aria-label="Switch color theme"
  />
}
