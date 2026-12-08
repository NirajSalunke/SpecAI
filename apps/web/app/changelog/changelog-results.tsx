import Form from "next/form"
import Link from "next/link"
import { Input } from "@workspace/ui/components/input"
import { Button } from "@workspace/ui/components/button"
import type { ChangelogPage } from "@workspace/db/contracts/changelog"
import { landingMono, pineButton } from "../_components/landing-ui"
import { changelogHref, changelogQueryString, changelogTypes } from "./query"
import type { ChangelogQuery } from "./query"
import type { ChangelogResult } from "./core"

const control =
  "h-11 min-w-0 w-full rounded-evidence border border-line bg-sheet px-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--landing-focus)]"
const label = "grid min-w-0 gap-1.5 text-sm font-medium"
const dateFormat = new Intl.DateTimeFormat("en", {
  dateStyle: "long",
  timeZone: "UTC",
})
const dateTimeFormat = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
})
export const entryLayout =
  "grid grid-cols-[minmax(8rem,1fr)_minmax(0,3fr)] gap-x-8 gap-y-3 border-t border-line py-7 [@media(max-width:640px)]:grid-cols-1"

function options(items: { value: string; count: number }[], current?: string) {
  return (
    <>
      {current && !items.some(({ value }) => value === current) && (
        <option value={current}>{current}</option>
      )}
      {items.map(({ value, count }) => (
        <option key={value} value={value}>
          {value} ({count})
        </option>
      ))}
    </>
  )
}

function Filters({
  query,
  facets,
}: {
  query: ChangelogQuery
  facets?: ChangelogPage["facets"]
}) {
  return (
    <Form
      action="/changelog"
      aria-label="Filter changelog"
      className="mt-8 grid max-w-[54rem] gap-4 rounded-landing-panel border border-line bg-wash p-4 sm:p-5"
      key={changelogQueryString(query)}
    >
      {query.limit && <input type="hidden" name="limit" value={query.limit} />}
      <label className={label}>
        Search changes
        <Input
          type="search"
          name="q"
          maxLength={100}
          defaultValue={query.q}
          className={control}
          placeholder="Search titles and descriptions"
        />
      </label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className={label}>
          Type
          <select
            name="type"
            defaultValue={query.type ?? ""}
            className={control}
          >
            <option value="">All types</option>
            {Object.entries(changelogTypes).map(([value, text]) => {
              const count = facets?.types.find(
                (facet) => facet.value === value
              )?.count
              return (
                <option key={value} value={value}>
                  {count ? `${text} (${count})` : text}
                </option>
              )
            })}
          </select>
        </label>
        <label className={label}>
          Scope
          <select
            name="scope"
            defaultValue={query.scope ?? ""}
            className={control}
          >
            <option value="">All scopes</option>
            {options(facets?.scopes ?? [], query.scope)}
          </select>
        </label>
        <label className={label}>
          Author
          <select
            name="author"
            defaultValue={query.author ?? ""}
            className={control}
          >
            <option value="">All authors</option>
            {options(facets?.authors ?? [], query.author)}
          </select>
        </label>
      </div>
      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-3">
        <label className={label}>
          From date
          <input
            type="date"
            name="from"
            defaultValue={query.from}
            className={control}
          />
        </label>
        <label className={label}>
          To date
          <input
            type="date"
            name="to"
            defaultValue={query.to}
            className={control}
          />
        </label>
        <div className="flex flex-wrap items-center gap-3 sm:justify-end">
          <Button
            type="submit"
            className={pineButton + " min-h-11 hover:bg-pine/85"}
          >
            Apply filters
          </Button>
          <Link
            href="/changelog"
            className="inline-flex min-h-11 items-center text-sm text-pine underline underline-offset-4"
          >
            Reset
          </Link>
        </div>
      </div>
    </Form>
  )
}

function Retry({ query }: { query: ChangelogQuery }) {
  return (
    <form action="/changelog" method="get">
      {Object.entries(query).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Button type="submit" className={pineButton + " min-h-11"}>
        Try again
      </Button>
    </form>
  )
}

export function ChangelogNotice({
  title,
  children,
}: {
  title: string
  children?: React.ReactNode
}) {
  return (
    <section
      aria-label={title}
      className="mt-8 max-w-[54rem] space-y-3 rounded-evidence border border-line bg-sheet p-5"
    >
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  )
}

export function LiveChangelog({
  query,
  result,
  snapshot,
}: {
  query: ChangelogQuery | null
  result: ChangelogResult
  snapshot: React.ReactNode
}) {
  const page = result.kind === "page" ? result.page : undefined
  const filters = query ?? {}
  const filtered = Object.entries(filters).some(
    ([name]) => name !== "cursor" && name !== "limit"
  )
  const firstPage = !filtered && !filters.cursor && !filters.limit
  return (
    <>
      <Filters query={filters} facets={page?.facets} />
      {result.kind === "invalid" ? (
        <ChangelogNotice title="This changelog link couldn’t be used.">
          <p className="text-muted-ink">
            Check your filters or return to the first page.
          </p>
          <Link
            className="text-pine underline underline-offset-4"
            href={changelogHref({ ...filters, cursor: undefined })}
          >
            Return to first page
          </Link>
        </ChangelogNotice>
      ) : result.kind === "rate-limited" || result.kind === "unavailable" ? (
        <>
          <ChangelogNotice
            title={
              result.kind === "rate-limited"
                ? "Search is temporarily limited."
                : "Live changelog is temporarily unavailable."
            }
          >
            <p className="text-muted-ink">
              {result.kind === "rate-limited"
                ? "Wait a moment and try again."
                : "Try again in a moment to load the latest changes."}
            </p>
            <Retry query={filters} />
          </ChangelogNotice>
          {result.kind === "unavailable" && firstPage && (
            <section aria-labelledby="archived-changes" className="mt-10">
              <h2 id="archived-changes" className="text-xl font-semibold">
                Historical snapshot
              </h2>
              {snapshot}
            </section>
          )}
        </>
      ) : page ? (
        <section className="mt-8 max-w-[54rem]" aria-label="Changelog results">
          <p className={landingMono + " text-muted-ink"} role="status">
            {page.freshness === "stale"
              ? "Showing cached results from "
              : "Last checked "}
            <time dateTime={page.asOf}>
              {dateTimeFormat.format(new Date(page.asOf))} UTC
            </time>
          </p>
          {page.items.length ? (
            <ol className="mt-4 p-0" role="list">
              {page.items.map((entry) => (
                <li key={entry.githubUrl} className={entryLayout}>
                  <time
                    dateTime={entry.date}
                    className={landingMono + " pt-1 text-pine"}
                  >
                    {dateFormat.format(new Date(entry.date))}
                  </time>
                  <div className="min-w-0">
                    <p
                      className={
                        landingMono +
                        " mb-2 flex flex-wrap gap-x-3 gap-y-1 text-pine"
                      }
                    >
                      <span>{changelogTypes[entry.type]}</span>
                      {entry.scope && (
                        <span className="break-all">{entry.scope}</span>
                      )}
                      {entry.breaking && (
                        <span className="text-red">Breaking change</span>
                      )}
                    </p>
                    <h2 className="text-landing-panel leading-[1.02] font-[580] tracking-[-.04em] text-balance break-words">
                      {entry.title}
                    </h2>
                    {entry.description && (
                      <p className="mt-2.5 text-landing-body leading-relaxed break-words whitespace-pre-line text-muted-ink">
                        {entry.description}
                      </p>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 text-sm text-muted-ink">
                      <span>{entry.author.name}</span>
                      {entry.coAuthors.length > 0 && (
                        <span>
                          with{" "}
                          {entry.coAuthors.map(({ name }) => name).join(", ")}
                        </span>
                      )}
                      <a
                        href={entry.githubUrl}
                        aria-label={`View commit ${entry.shortSha} on GitHub`}
                        className={
                          landingMono +
                          " inline-flex min-h-11 items-center text-pine underline underline-offset-4"
                        }
                      >
                        {entry.shortSha}
                      </a>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <ChangelogNotice
              title={
                filtered || filters.cursor
                  ? "No changes match this view."
                  : "No changes have been published yet."
              }
            >
              {(filtered || filters.cursor) && (
                <Link
                  className="text-pine underline underline-offset-4"
                  href="/changelog"
                >
                  Clear filters and return to first page
                </Link>
              )}
            </ChangelogNotice>
          )}
          {(page.nextCursor || filters.cursor) && (
            <nav
              aria-label="Changelog pagination"
              className="mt-2 flex flex-wrap gap-5 border-t border-line pt-3"
            >
              {filters.cursor && (
                <Link
                  href={changelogHref({ ...filters, cursor: undefined })}
                  className="inline-flex min-h-11 items-center text-pine underline underline-offset-4"
                >
                  First page
                </Link>
              )}
              {page.nextCursor && (
                <Link
                  href={changelogHref({ ...filters, cursor: page.nextCursor })}
                  rel="next"
                  prefetch={false}
                  className="inline-flex min-h-11 items-center text-pine underline underline-offset-4"
                >
                  Older changes →
                </Link>
              )}
            </nav>
          )}
        </section>
      ) : null}
    </>
  )
}
