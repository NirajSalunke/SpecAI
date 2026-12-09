import Link from "next/link"
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@workspace/ui/components/avatar"
import { Button } from "@workspace/ui/components/button"
import type { ChangelogAuthor } from "@workspace/db/contracts/changelog"
import { landingMono, pineButton } from "../_components/landing-ui"
import { changelogHref, changelogTypes } from "./query"
import { ChangelogFilters } from "./changelog-filters"
import type { ChangelogQuery } from "./query"
import type { ChangelogResult } from "./core"

const dateFormat = new Intl.DateTimeFormat("en", {
  dateStyle: "long",
  timeZone: "UTC",
})
export const entryLayout =
  "grid grid-cols-[minmax(8rem,1fr)_minmax(0,3fr)] gap-x-8 gap-y-3 border-t border-line py-7 [@media(max-width:640px)]:grid-cols-1"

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
      <ChangelogFilters
        query={filters}
        facets={page?.facets}
        summary={
          page && {
            asOf: page.asOf,
            freshness: page.freshness,
            hasMore: page.hasMore,
            count: page.items.length,
          }
        }
      />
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
        <section className="max-w-[54rem]" aria-label="Changelog results">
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
                      <AuthorAttribution author={entry.author} />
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
function AuthorAttribution({ author }: { author: ChangelogAuthor }) {
  const label = author.login ?? author.name
  const content = (
    <>
      <Avatar size="sm" aria-hidden="true" className="after:border-line">
        {author.avatarUrl && <AvatarImage src={author.avatarUrl} alt="" />}
        <AvatarFallback className="bg-wash text-muted-ink">
          {Array.from(label.trim())[0]?.toUpperCase() ?? "?"}
        </AvatarFallback>
      </Avatar>
      <span className="min-w-0 break-words">{label}</span>
    </>
  )
  const layout = "inline-flex min-h-11 min-w-0 items-center gap-2"
  return author.login ? (
    <a
      href={`https://github.com/${encodeURIComponent(author.login)}`}
      className={
        layout +
        " text-pine underline decoration-line underline-offset-4 hover:decoration-pine"
      }
    >
      {content}
    </a>
  ) : (
    <span className={layout}>{content}</span>
  )
}
