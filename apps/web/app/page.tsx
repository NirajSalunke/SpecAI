import { Suspense } from "react"
import type { Metadata } from "next"
import Link from "next/link"
import { Show } from "@clerk/nextjs"
import { ArrowDown } from "lucide-react"
import { buttonVariants } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"
import { workspacePath } from "@/src/config/auth-routes"
import { SiteFooter, SiteHeader } from "./_components/site-navigation"
import {
  HeroDesk,
  ProjectFlow,
  SourceStrip,
} from "./_components/home-visuals"
import { ReleaseStory } from "./_components/release-story"
import { RippleAction } from "./_components/ripple-action"
import {
  LandingShell, landingBody, landingSectionHeading,
  landingSplit, landingWrap, pineButton, secondaryFeedback,
} from "./_components/landing-ui"
import "./landing.css"

const closingLink = secondaryFeedback + " inline-flex min-h-11 items-center underline underline-offset-[.22em]"
const closingButton = cn(buttonVariants(), pineButton, "bg-landing-action! text-landing-action-ink! hover:bg-[color-mix(in_srgb,var(--landing-closing-action)_92%,var(--landing-closing-foreground))]! active:bg-[color-mix(in_srgb,var(--landing-closing-action)_85%,var(--landing-closing-foreground))]!")

const title = "SpecAI"
const description =
  "Bring project conversations, tickets, and documents together for cited team answers and reviewed requirements."
const previewImage = "/og-image.png"

export const metadata: Metadata = {
  metadataBase: new URL("https://spec-ai.runs-on.dev"),
  title,
  description,
  openGraph: {
    title,
    description,
    url: "/",
    siteName: "SpecAI",
    type: "website",
    images: [{ url: previewImage, width: 1200, height: 630 }],
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    images: [previewImage],
  },
}
export default function Page() {
  const year = new Date().getFullYear()

  return (
    <LandingShell>
      <SiteHeader currentPath="/" year={year} />
      <main>
        <section
          className={landingWrap + " grid min-h-[min(48rem,calc(100svh_-_var(--landing-nav-height)))] grid-cols-12 items-center py-[clamp(3.5rem,6vw,6rem)] [@media(max-width:1023px)]:min-h-0 [@media(max-width:1023px)]:grid-cols-1 [@media(max-width:1023px)]:gap-8 [@media(max-width:740px)]:py-[2.8rem]"}
          aria-labelledby="hero-heading"
        >
          <div className="col-span-5 col-start-1 [@media(max-width:1023px)]:col-1">
            <h1 id="hero-heading" className="max-w-[10ch] text-landing-display leading-[.94] font-semibold tracking-[-.082em] text-balance">
              What did we agree to build?
            </h1>
            <p className={landingBody}>
              A developer needs the requirement. The analyst has the context.
              Now everyone needs a meeting.
            </p>
            <a className={secondaryFeedback + " mt-8 inline-flex min-h-11 items-center gap-[.65rem] font-[550] text-pine"} href="#how">
              <ArrowDown size={17} className="box-content rounded-full border border-line p-[.45rem]" />
              How SpecAI helps
            </a>
          </div>
          <HeroDesk />
        </section>
        <section id="how" className="bg-wash pt-[clamp(3rem,6vw,6rem)] pb-[1.6rem]" aria-labelledby="how-heading">
          <div className={landingWrap}>
            <div className={landingSplit}>
              <div>
                <h2 id="how-heading" className={landingSectionHeading}>One shared project knowledge base.</h2>
                <p className={landingBody}>
                  SpecAI brings client emails, tickets, and docs into one place.
                  Developers can ask what to build and see where the answer came
                  from. Business analysts can review a change once, and the
                  whole team can find the latest approved requirements.
                </p>
              </div>
              <ProjectFlow />
            </div>
            <SourceStrip />
          </div>
        </section>
        <ReleaseStory />
        <section className="bg-landing-band py-[clamp(3.5rem,7vw,7rem)] text-landing-band-ink [--landing-focus:var(--landing-closing-foreground)]">
          <div className={landingWrap + " flex items-center justify-between gap-8 [@media(max-width:740px)]:block"}>
            <h2 className={landingSectionHeading + " max-w-[13ch]"}>Give your team one place to ask.</h2>
            <div className="flex flex-wrap items-center gap-6 [@media(max-width:740px)]:mt-[1.6rem]">
              <Suspense fallback={null}>
                <Show when="signed-out">
                  <RippleAction
                    href="/auth?mode=signup"
                    className={closingButton}
                  >
                    Sign up
                  </RippleAction>
                </Show>
                <Show when="signed-in">
                  <RippleAction href={workspacePath} className={closingButton}>Open workspace</RippleAction>
                </Show>
              </Suspense>
              <Link href="/docs" prefetch={false} className={closingLink}>Read the docs</Link>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter currentPath="/" year={year} showWordmark />
    </LandingShell>
  )
}
