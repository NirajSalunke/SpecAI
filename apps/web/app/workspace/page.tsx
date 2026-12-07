import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { UserButton } from "@clerk/nextjs"
import { auth } from "@clerk/nextjs/server"
import { Layers2 } from "lucide-react"
import { authUrl, workspacePath } from "@/src/config/auth-routes"
import { LandingShell, landingWrap, secondaryFeedback } from "../_components/landing-ui"
import { SiteBrandLink } from "../_components/site-header-controls"
import { AuthTheme } from "../auth/auth-theme"
import "../landing.css"

export const metadata: Metadata = { title: "Workspace | SpecAI", robots: { index: false } }

export default async function WorkspacePage() {
  const { userId } = await auth()
  if (!userId) redirect(authUrl("signin", new URLSearchParams({ redirect_url: workspacePath })))

  return (
    <LandingShell>
      <header className="border-b border-line">
        <div className={landingWrap + " flex h-16 items-center justify-between"}>
          <SiteBrandLink href="/" current={false}><Layers2 aria-hidden="true" /><span>SpecAI</span></SiteBrandLink>
          <div className="flex items-center gap-3">
            <AuthTheme />
            <UserButton appearance={{ elements: {
              userButtonTrigger: "size-11 justify-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine",
              userButtonAvatarBox: "size-9",
            } }} />
          </div>
        </div>
      </header>
      <main className={landingWrap + " py-[clamp(3rem,7vw,6rem)]"}>
        <h1 className="text-landing-section leading-none font-semibold tracking-[-.065em]">Workspace</h1>
        <p className="mt-4 text-landing-body text-muted-ink">Project management is coming soon.</p>
        <Link href="/docs" prefetch={false} className={secondaryFeedback + " mt-5 inline-flex min-h-11 items-center text-pine"}>
          Read the docs
        </Link>
      </main>
    </LandingShell>
  )
}
