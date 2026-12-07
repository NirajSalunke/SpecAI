import type { Metadata } from "next"
import { changelog } from "@/src/content/changelog"
import { SiteFooter, SiteHeader } from "../_components/site-navigation"
import { LandingShell, landingMono, landingWrap } from "../_components/landing-ui"
import "../landing.css"

export const metadata: Metadata = {
  title: "Changelog | SpecAI",
  description: "A dated record of updates to the SpecAI website and documentation.",
}

const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" })

export default function ChangelogPage() {
  const year = new Date().getFullYear()

  return (
    <LandingShell>
      <SiteHeader currentPath="/changelog" year={year} />
      <main className={landingWrap + " py-[clamp(3.5rem,9vw,7.5rem)]"}>
        <h1 className="text-landing-display leading-none font-semibold tracking-[-.075em]">Changelog</h1>
        <p className="mt-2.5 text-landing-body text-muted-ink">Updates to the SpecAI website and documentation.</p>
        <ol className="mt-[clamp(2.5rem,6vw,4.5rem)] max-w-[54rem] p-0" role="list">
          {changelog.map(({ id, date, title, description }) => (
            <li key={id} className="grid grid-cols-[minmax(8rem,1fr)_minmax(0,3fr)] gap-x-8 gap-y-3 border-t border-line py-7 [@media(max-width:640px)]:grid-cols-1">
              <time dateTime={date} className={landingMono + " pt-1 text-pine"}>{dateFormat.format(new Date(date))}</time>
              <div>
                <h2 className="text-landing-panel leading-[1.02] font-[580] tracking-[-.04em] text-balance">{title}</h2>
                <p className="mt-2.5 text-landing-body text-muted-ink">{description}</p>
              </div>
            </li>
          ))}
        </ol>
      </main>
      <SiteFooter currentPath="/changelog" year={year} />
    </LandingShell>
  )
}
