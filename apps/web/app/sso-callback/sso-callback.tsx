"use client"

import { ClerkFailed, HandleSSOCallback, useSignIn } from "@clerk/nextjs"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { useEffect, useState } from "react"
import { authDestination, authUrl } from "@/src/config/auth-routes"
import { LandingShell } from "../_components/landing-ui"
import "../landing.css"

export function OAuthCallback() {
  const params = useSearchParams()
  const router = useRouter()
  const mode = params.get("mode") === "signup" ? "signup" : "signin"
  const destination = authDestination(mode, params.get("redirect_url"))
  const query = new URLSearchParams({ redirect_url: destination })
  const returnToAuth = authUrl(mode, query)
  const continueSignIn = authUrl("signin", query)
  const { signIn } = useSignIn()
  const [waiting, setWaiting] = useState(false)
  const [slow, setSlow] = useState(false)

  useEffect(() => {
    const status = window.setTimeout(() => setWaiting(true), 1000)
    const recovery = window.setTimeout(() => setSlow(true), 12000)
    return () => {
      window.clearTimeout(status)
      window.clearTimeout(recovery)
    }
  }, [])

  useEffect(() => {
    // Clerk's callback helper handles MFA but can leave device trust for the form to resume.
    if (signIn?.status === "needs_client_trust") router.replace(continueSignIn)
  }, [signIn?.status, router, continueSignIn])

  const retry = <Link href={returnToAuth} className="inline-flex min-h-11 items-center text-pine underline underline-offset-4">Back to account access</Link>
  return (
    <LandingShell>
      <main className="grid place-content-center gap-4 px-6">
        <p role="status" className="text-muted-ink">
          {slow ? "Google sign-in is taking longer than expected." : waiting ? "Connecting your Google account…" : ""}
        </p>
        {slow ? retry : (
          <ClerkFailed>
            <p role="alert">Google sign-in couldn’t load.</p>
            {retry}
          </ClerkFailed>
        )}
        <HandleSSOCallback
          navigateToApp={({ session, decorateUrl }) => {
            window.location.replace(decorateUrl(session?.currentTask ? returnToAuth : destination))
          }}
          navigateToSignIn={() => router.replace(continueSignIn)}
          navigateToSignUp={() => router.replace(authUrl("signup", query))}
        />
      </main>
    </LandingShell>
  )
}
