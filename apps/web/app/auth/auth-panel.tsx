"use client"

import { ClerkFailed, TaskResetPassword, TaskSetupMFA, useSession } from "@clerk/nextjs"
import { useRouter, useSearchParams } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { authDestination, authUrl, type AuthMode } from "@/src/config/auth-routes"
import { AuthForm } from "./auth-form"
import { WorkspacePicker } from "./workspace-picker"

export function AuthPanel() {
  const params = useSearchParams()
  const router = useRouter()
  const mode = params.get("mode") === "signup" ? "signup" : "signin"
  const destination = authDestination(mode, params.get("redirect_url"))
  const { session } = useSession()
  const [email, setEmail] = useState("")
  const switchRef = useRef<HTMLDivElement>(null)
  const previousMode = useRef(mode)
  useEffect(() => {
    if (previousMode.current !== mode) {
      previousMode.current = mode
      switchRef.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true })
    }
  }, [mode])
  useEffect(() => {
    if (session?.status === "active" && !session.currentTask) router.replace(destination)
  }, [session, router, destination])
  if (session?.currentTask) {
    switch (session.currentTask.key) {
      case "reset-password": return <TaskResetPassword redirectUrlComplete={destination} />
      case "setup-mfa": return <TaskSetupMFA redirectUrlComplete={destination} />
      case "choose-organization": return <WorkspacePicker destination={destination} />
    }
  }
  if (session?.status === "active") return <p role="status">Opening SpecAI…</p>

  function switchMode(next: AuthMode) {
    if (mode !== next) window.history.pushState(null, "", authUrl(next, new URLSearchParams(params)))
  }

  return (
    <>
      <div ref={switchRef} role="group" aria-label="Account access" className="inline-flex rounded-full border border-line bg-wash p-1">
        {(["signin", "signup"] as const).map((value) => (
          <button key={value} type="button" aria-pressed={mode === value} onClick={() => switchMode(value)}
            className="min-h-11 rounded-full border border-transparent px-5 text-sm font-semibold text-muted-ink transition-colors hover:bg-sheet/60 hover:text-ink active:bg-mint aria-pressed:border-line aria-pressed:bg-sheet aria-pressed:text-pine aria-pressed:shadow-sm motion-reduce:transition-none">
            {value === "signin" ? "Sign in" : "Create account"}
          </button>
        ))}
      </div>
      <p aria-live="polite" aria-atomic="true" className="sr-only">{mode === "signin" ? "Sign in form" : "Create account form"}</p>
      <ClerkFailed><p role="alert" className="mt-4 text-red">Account access could not load. Check your connection and refresh this page.</p></ClerkFailed>
      <AuthForm key={mode} mode={mode} email={email} setEmail={setEmail} destination={destination} />
    </>
  )
}
