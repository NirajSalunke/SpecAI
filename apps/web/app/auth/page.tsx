import type { Metadata } from "next"
import { connection } from "next/server"
import { Layers2 } from "lucide-react"
import { SiteBrandLink } from "../_components/site-header-controls"
import { LandingShell } from "../_components/landing-ui"
import { AuthArt } from "./auth-art"
import { AuthPanel } from "./auth-panel"
import { AuthTheme } from "./auth-theme"
import "../landing.css"

export const metadata: Metadata = { title: "Your account | SpecAI", robots: { index: false } }

export default async function Page() {
  await connection()
  return (
    <LandingShell>
      <header className="flex h-16 items-center justify-between border-b border-line px-[clamp(1.25rem,5vw,6rem)]">
        <SiteBrandLink href="/" current={false}><Layers2 size={24} /><span>SpecAI</span></SiteBrandLink>
        <AuthTheme />
      </header>
      <main className="grid lg:grid-cols-2">
        <section className="mx-auto w-full max-w-[31rem] px-6 py-10 sm:py-16 lg:py-20">
          <AuthPanel />
        </section>
        <AuthArt />
      </main>
    </LandingShell>
  )
}
