"use client"

import { useClerk, useSignIn, useSignUp } from "@clerk/nextjs"
import { Button } from "@workspace/ui/components/button"
import { useEffect, useRef, useState, type FormEvent } from "react"
import { authUrl, type AuthMode } from "@/src/config/auth-routes"
import { AuthField } from "./auth-field"
import { authButton, authInput, authTextAction } from "./auth-styles"

type Step = "credentials" | "verify" | "reset-email" | "reset-code" | "new-password" | "factor" | "profile"
const headings: Record<Exclude<Step, "credentials">, string> = {
  verify: "Check your email", "reset-email": "Reset your password", "reset-code": "Check your email",
  "new-password": "Choose a new password", factor: "Verify your identity", profile: "Finish your account",
}
const factorLabels = { email_code: "Email code", phone_code: "Text message", totp: "Authenticator app", backup_code: "Backup code" }
type Factor = keyof typeof factorLabels
type MethodResult = { error: { message: string } | null }
async function check(result: Promise<MethodResult>) {
  const { error } = await result
  if (error) throw new Error(error.message)
}

type Props = { mode: AuthMode; email: string; setEmail: (email: string) => void; destination: string }
export function AuthForm({ mode, email, setEmail, destination }: Props) {
  const clerk = useClerk()
  const { signIn, errors: inErrors } = useSignIn()
  const { signUp, errors: upErrors } = useSignUp()
  const signup = mode === "signup"
  const attempt = signup ? signUp : signIn
  const errors = signup ? upErrors : inErrors
  const [localStep, setStep] = useState<Step>("credentials")
  const [factorChoice, setFactor] = useState<Factor>()
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState<"form" | "google" | null>(null)
  const working = useRef(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const factors = (signIn?.supportedSecondFactors ?? []).flatMap(({ strategy }) => strategy in factorLabels ? [strategy as Factor] : [])
  const factor = factorChoice ?? factors[0]
  function currentStep(): Step {
    if (!signup) {
      if (signIn?.status === "needs_second_factor" || signIn?.status === "needs_client_trust") return "factor"
      if (signIn?.status === "needs_new_password") return "new-password"
      if (signIn?.firstFactorVerification?.strategy === "reset_password_email_code" && signIn.status === "needs_first_factor") return "reset-code"
    } else if (signUp?.status === "missing_requirements") {
      if (signUp.missingFields.length) return "profile"
      if (signUp.unverifiedFields.includes("email_address")) return "verify"
    }
    return localStep
  }
  const step = currentStep()
  const heading = useRef<HTMLHeadingElement>(null)
  const previous = useRef(step)
  useEffect(() => {
    if (previous.current !== step) heading.current?.focus({ preventScroll: true })
    previous.current = step
  }, [step])

  const query = new URLSearchParams({ mode, redirect_url: destination })
  async function finish() {
    if (!mounted.current || attempt.status !== "complete") return
    await check(attempt.finalize({ navigate: ({ session, decorateUrl }) => {
      window.location.replace(decorateUrl(session.currentTask ? authUrl(mode, query) : destination))
    } }))
  }

  async function perform(action: () => Promise<void>, source: "form" | "google" = "form") {
    if (working.current) return
    working.current = true
    setBusy(source)
    setError("")
    setNotice("")
    try {
      await action()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something interrupted the request. Please try again.")
    } finally {
      working.current = false
      if (mounted.current) setBusy(null)
    }
  }

  async function sendCode() {
    if (step === "factor") {
      if (factor === "email_code") await check(signIn.mfa.sendEmailCode())
      if (factor === "phone_code") await check(signIn.mfa.sendPhoneCode())
    } else if (step === "reset-code") {
      await check(signIn.resetPasswordEmailCode.sendCode())
    } else {
      await check(signUp.verifications.sendEmailCode())
    }
    setNotice("Code sent. Check your messages.")
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const value = (name: string) => String(data.get(name) ?? "")
    const password = value("password")
    const code = value("code").trim()
    const names = { firstName: value("firstName").trim() || undefined, lastName: value("lastName").trim() || undefined }
    await perform(async () => {
      switch (step) {
        case "credentials":
          if (signup) {
            await check(signUp.create({ emailAddress: email.trim(), password, ...names }))
            if (signUp.unverifiedFields.includes("email_address")) await check(signUp.verifications.sendEmailCode())
          } else {
            await check(signIn.password({ emailAddress: email.trim(), password }))
          }
          break
        case "verify": await check(signUp.verifications.verifyEmailCode({ code })); break
        case "profile":
          await check(signUp.update({ ...names, ...(value("email") ? { emailAddress: email.trim() } : {}) }))
          if (signUp.unverifiedFields.includes("email_address")) await check(signUp.verifications.sendEmailCode())
          break
        case "reset-email":
          await check(signIn.create({ identifier: email.trim() }))
          await check(signIn.resetPasswordEmailCode.sendCode())
          setStep("reset-code")
          break
        case "reset-code":
          await check(signIn.resetPasswordEmailCode.verifyCode({ code }))
          setStep("new-password")
          break
        case "new-password": await check(signIn.resetPasswordEmailCode.submitPassword({ password })); break
        case "factor":
          switch (factor) {
            case "email_code": await check(signIn.mfa.verifyEmailCode({ code })); break
            case "phone_code": await check(signIn.mfa.verifyPhoneCode({ code })); break
            case "totp": await check(signIn.mfa.verifyTOTP({ code })); break
            case "backup_code": await check(signIn.mfa.verifyBackupCode({ code })); break
            default: throw new Error("Choose an available verification method.")
          }
      }
      await finish()
    })
  }

  const fieldErrors: Record<string, { message: string } | null | undefined> = { ...errors?.fields }
  const fieldError = (name: string) => fieldErrors[name]?.message
  const title = step === "credentials" ? (signup ? "Create account" : "Welcome back") : headings[step]
  const codeStep = step === "verify" || step === "reset-code" || step === "factor"
  const missing = signUp?.missingFields ?? []
  const canSend = step === "factor" && (factor === "email_code" || factor === "phone_code")
  const progressMessage = step === "verify" ? `Enter the code sent to ${signUp.emailAddress ?? email}.` :
    step === "reset-code" ? "Enter your password reset code." :
    step === "factor" ? "Use one of your account’s verification methods to continue." : ""
  const disabled = busy !== null || !clerk.loaded
  const globalError = errors?.global?.[0]?.message

  return (
    <div className="mt-8">
      <h1 ref={heading} tabIndex={-1} className="text-[clamp(2.3rem,4.2vw,3.75rem)] leading-[1.05] font-semibold tracking-[-.065em] outline-none">{title}</h1>
      {progressMessage && <p className="mt-3 text-muted-ink">{progressMessage}</p>}
      {step === "credentials" && <>
        <Button variant="outline" type="button" disabled={disabled}
          onClick={() => perform(async () => {
            await check(attempt.sso({ strategy: "oauth_google", redirectCallbackUrl: `/sso-callback?${query}`, redirectUrl: destination }))
          }, "google")}
          className={authButton + " mt-7 border-line! bg-sheet! text-ink! enabled:hover:border-trace! enabled:hover:bg-wash! enabled:active:bg-mint!"}>
          {busy === "google" ? "Opening Google…" : "Continue with Google"}
        </Button>
        <div className="my-5 flex items-center gap-3 text-sm text-muted-ink before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">or</div>
      </>}
      <form onSubmit={submit} className="mt-5 grid gap-4">
        {(step === "credentials" || step === "reset-email" || (step === "profile" && missing.includes("email_address"))) &&
          <AuthField name="email" type="email" autoComplete="email" label="Email address" required value={email} onChange={e => setEmail(e.target.value)} error={fieldError("emailAddress") ?? fieldError("identifier")} />}
        {(step === "credentials" || step === "new-password") &&
          <AuthField key={step} name="password" type="password" label={step === "new-password" ? "New password" : "Password"} required autoComplete={signup || step === "new-password" ? "new-password" : "current-password"} error={fieldError("password")} />}
        {step === "credentials" && !signup && <button className={authTextAction + " min-h-8 justify-self-end text-sm underline"} type="button" onClick={() => { setError(""); setStep("reset-email") }}>Forgot password?</button>}
        {((step === "credentials" && signup) || step === "profile") &&
          <details open={step === "profile" || undefined} className="text-sm">
            <summary className={authTextAction + " w-fit cursor-pointer py-2 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"}>{step === "profile" ? "Profile details" : "Add your name (optional)"}</summary>
            <div className="mt-2 grid grid-cols-2 gap-3">
              <AuthField label="First name" name="firstName" autoComplete="given-name" required={missing.includes("first_name")} error={fieldError("firstName")} />
              <AuthField label="Last name" name="lastName" autoComplete="family-name" required={missing.includes("last_name")} error={fieldError("lastName")} />
            </div>
          </details>}
        {step === "factor" && factors.length > 1 && <label className="grid gap-2 text-sm">Verification method
          <select className={authInput + " h-11"} value={factor} onChange={e => { setFactor(e.target.value as Factor); setNotice(""); setError("") }}>
            {factors.map(f => <option key={f} value={f}>{factorLabels[f]}</option>)}
          </select>
        </label>}
        {canSend && <button type="button" disabled={disabled} className={authTextAction + " min-h-11 justify-self-start underline"} onClick={() => perform(sendCode)}>Send verification code</button>}
        {codeStep && <AuthField key={step + factor} name="code" label={factor === "backup_code" && step === "factor" ? "Backup code" : "Verification code"} required autoComplete="one-time-code" inputMode={factor === "backup_code" && step === "factor" ? "text" : "numeric"} error={fieldError("code")} />}
        {signup && <div id="clerk-captcha" />}
        {(error || globalError) && <p role="alert" className="text-sm text-red">{globalError || error}</p>}
        <Button disabled={disabled} type="submit" className={authButton + " border-pine! bg-pine! font-semibold text-on-pine! enabled:hover:bg-[color-mix(in_srgb,var(--pine)_90%,var(--paper))]! enabled:active:bg-[color-mix(in_srgb,var(--pine)_82%,var(--paper))]!"}>
          {busy === "form" ? "Working…" : step === "credentials" ? (signup ? "Create account" : "Sign in") : step === "reset-email" ? "Send reset code" : step === "new-password" ? "Save new password" : codeStep ? "Verify code" : "Continue"}
        </Button>
      </form>
      {step !== "credentials" && <div className="mt-4 flex flex-wrap justify-between gap-3 text-sm font-medium text-pine">
        <button type="button" className={authTextAction + " min-h-11 underline"} disabled={disabled} onClick={() => perform(async () => { await check(attempt.reset()); setStep("credentials") })}>Start over</button>
        {(step === "verify" || step === "reset-code") && <button type="button" className={authTextAction + " min-h-11 underline"} disabled={disabled} onClick={() => perform(sendCode)}>Resend code</button>}
      </div>}
      <p role="status" className="mt-2 text-sm text-muted-ink">{notice}</p>
    </div>
  )
}
