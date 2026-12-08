import { Suspense } from "react"
import type { Metadata } from "next"
import { changelog } from "@/src/content/changelog"
import { SiteFooter, SiteHeader } from "../_components/site-navigation"
import { LandingShell, landingMono, landingWrap } from "../_components/landing-ui"
import { entryLayout, LiveChangelog } from "./changelog-results"
import { readChangelog } from "./core"
import { normalizeChangelogQuery } from "./query"
import type { SearchParams } from "./query"
import "../landing.css"

export const metadata: Metadata = {
  title: "Changelog | SpecAI",
  description: "A dated record of updates to the SpecAI website and documentation.",
}

const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" })

function HistoricalChangelog() {
  return (
    <ol className="mt-[clamp(2.5rem,6vw,4.5rem)] max-w-[54rem] p-0" role="list">
      {changelog.map(({ id, date, title, description }) => (
        <li key={id} className={entryLayout}>
          <time dateTime={date} className={landingMono + " pt-1 text-pine"}>{dateFormat.format(new Date(date))}</time>
          <div>
            <h2 className="text-landing-panel leading-[1.02] font-[580] tracking-[-.04em] text-balance">{title}</h2>
            <p className="mt-2.5 text-landing-body text-muted-ink">{description}</p>
          </div>
        </li>
      ))}
    </ol>
  )
}

async function LiveContent({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const query = normalizeChangelogQuery(await searchParams)
  const result = query ? await readChangelog(query) : { kind: "invalid" as const }
  return <LiveChangelog query={query} result={result} snapshot={<HistoricalChangelog />} />
}

export default function ChangelogPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const year = new Date().getFullYear()
  const live = process.env.CHANGELOG_SOURCE === "core"
  return (
    <LandingShell>
      <SiteHeader currentPath="/changelog" year={year} />
      <main className={landingWrap + " py-[clamp(3.5rem,9vw,7.5rem)]"}>
        <h1 className="text-landing-display leading-none font-semibold tracking-[-.075em]">Changelog</h1>
        <p className="mt-2.5 text-landing-body text-muted-ink">
          {live ? "Changes merged into SpecAI on GitHub." : "Updates to the SpecAI website and documentation."}
        </p>
        {live ? (
          <Suspense fallback={<p role="status" className="mt-8 text-muted-ink">Loading changes…</p>}>
            <LiveContent searchParams={searchParams} />
          </Suspense>
        ) : <HistoricalChangelog />}
      </main>
      <SiteFooter currentPath="/changelog" year={year} />
    </LandingShell>
  )
}
