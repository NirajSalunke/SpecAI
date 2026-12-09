"use client"

import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react"
import { useRouter } from "next/navigation"
import { motion, useReducedMotion } from "motion/react"
import { LoaderCircle, Search, SlidersHorizontal, X } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@workspace/ui/components/popover"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@workspace/ui/components/sheet"
import { cn } from "@workspace/ui/lib/utils"
import type { ChangelogPage } from "@workspace/db/contracts/changelog"
import { landingMono, pineButton } from "../_components/landing-ui"
import { RippleAction } from "../_components/ripple-action"
import { changelogHref, changelogTypes, isChangelogType } from "./query"
import type { ChangelogQuery } from "./query"
import { FilterFields, isCustomDate } from "./filter-fields"
import type { FilterDraft } from "./filter-fields"

const desktopQuery = "(min-width: 768px)"
const searchDelay = 350
const ease = [0.22, 1, 0.36, 1] as const
const dateLabel = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
})
const dateTime = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
})
const panelClose =
  "group size-11 rounded-full border-transparent p-0 text-muted-ink shadow-none ring-0 hover:bg-transparent hover:text-ink focus-visible:border-transparent focus-visible:ring-0"
const closeVisual =
  "grid size-9 place-items-center rounded-full group-hover:bg-wash"
const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--landing-focus)]"

function normalizeSearch(value: string) {
  return value.trim().replace(/\s+/g, " ")
}

function subscribe(onChange: () => void) {
  const media = window.matchMedia(desktopQuery)
  media.addEventListener("change", onChange)
  return () => media.removeEventListener("change", onChange)
}

function currentDraft({
  type,
  scope,
  author,
  from,
  to,
}: ChangelogQuery): FilterDraft {
  return {
    type: type ?? "",
    scope: scope ?? "",
    author: author ?? "",
    from: from ?? "",
    to: to ?? "",
    customDate: isCustomDate(from, to),
  }
}

function describeDate(from?: string, to?: string) {
  if (from && to)
    return `${dateLabel.format(new Date(from))} – ${dateLabel.format(new Date(to))}`
  if (from) return "From " + dateLabel.format(new Date(from))
  return to ? "Through " + dateLabel.format(new Date(to)) : ""
}

function appliedChips(query: ChangelogQuery) {
  const chips: { id: string; text: string; remove: Partial<ChangelogQuery> }[] =
    []
  if (isChangelogType(query.type))
    chips.push({
      id: "type",
      text: `Type: ${changelogTypes[query.type]}`,
      remove: { type: undefined },
    })
  if (query.scope)
    chips.push({
      id: "scope",
      text: `Scope: ${query.scope}`,
      remove: { scope: undefined },
    })
  if (query.author)
    chips.push({
      id: "author",
      text: `Author: ${query.author}`,
      remove: { author: undefined },
    })
  if (query.from || query.to)
    chips.push({
      id: "date",
      text: `Date: ${describeDate(query.from, query.to)}`,
      remove: { from: undefined, to: undefined },
    })
  return chips
}

type Summary = Pick<ChangelogPage, "asOf" | "freshness" | "hasMore"> & {
  count: number
}

export function ChangelogFilters({
  query,
  facets,
  summary,
}: {
  query: ChangelogQuery
  facets?: ChangelogPage["facets"]
  summary?: Summary
}) {
  const router = useRouter()
  const desktop = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(desktopQuery).matches,
    () => false
  )
  const reduced = useReducedMotion()
  const [pending, startTransition] = useTransition()
  const [searchPending, startSearchTransition] = useTransition()
  const [searchScheduled, setSearchScheduled] = useState(false)
  const [open, setOpen] = useState(false)
  const applied = currentDraft(query)
  const [draft, setDraft] = useState(applied)
  const [search, setSearch] = useState({
    applied: query.q ?? "",
    text: query.q ?? "",
  })
  const [animateBadge, setAnimateBadge] = useState(false)
  const [previousCount, setPreviousCount] = useState(appliedChips(query).length)
  const filtersButton = useRef<HTMLButtonElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const requestedSearch = useRef<string | null>(null)
  const composing = useRef(false)
  const panelId = useId()
  const searchId = useId()
  const chips = appliedChips(query)
  const count = chips.length
  const appliedKey = changelogHref({ ...query, cursor: undefined })
  const changed = (["type", "scope", "author", "from", "to"] as const).some(
    (field) => applied[field] !== draft[field]
  )
  const invalidDates = Boolean(draft.from && draft.to && draft.from > draft.to)
  const resultCount =
    summary &&
    `${summary.count} ${summary.count === 1 ? "result" : "results"}${summary.hasMore || query.cursor ? " on this page" : ""}`

  if (search.applied !== (query.q ?? "")) {
    const next = query.q ?? ""
    // Keep local text and its selection if a search navigation settles during another edit.
    setSearch({
      applied: next,
      text:
        searchScheduled ||
        searchPending ||
        normalizeSearch(search.text) === next
          ? search.text
          : next,
    })
  }
  if (previousCount !== count) {
    setPreviousCount(count)
    setAnimateBadge(true)
  }

  useEffect(() => {
    function restoreSearch() {
      if (searchTimer.current !== null) clearTimeout(searchTimer.current)
      searchTimer.current = null
      requestedSearch.current = null
      composing.current = false
      setSearchScheduled(false)
      const text = new URLSearchParams(window.location.search).get("q") ?? ""
      setSearch({ applied: text, text })
    }
    window.addEventListener("popstate", restoreSearch)
    return () => {
      window.removeEventListener("popstate", restoreSearch)
      if (searchTimer.current !== null) clearTimeout(searchTimer.current)
    }
  }, [])

  function changeOpen(next: boolean) {
    if (next) setDraft(applied)
    setOpen(next)
  }

  function navigate(values: Partial<ChangelogQuery>) {
    cancelSearchTimer()
    const q = composing.current
      ? query.q
      : normalizeSearch(search.text) || undefined
    const href = changelogHref({ ...query, q, ...values, cursor: undefined })
    if (href !== appliedKey || query.cursor)
      startTransition(() => router.push(href, { scroll: false }))
  }

  function cancelSearchTimer() {
    if (searchTimer.current !== null) clearTimeout(searchTimer.current)
    searchTimer.current = null
    setSearchScheduled(false)
  }

  function commitSearch(text: string) {
    cancelSearchTimer()
    const href = changelogHref({
      ...query,
      q: normalizeSearch(text) || undefined,
      cursor: undefined,
    })
    if (
      searchPending
        ? requestedSearch.current === href
        : href === changelogHref(query)
    )
      return
    requestedSearch.current = href
    startSearchTransition(() => router.replace(href, { scroll: false }))
  }

  function editSearch(text: string) {
    cancelSearchTimer()
    setSearch((current) => ({ ...current, text }))
    if (composing.current) return
    if (!normalizeSearch(text)) {
      commitSearch("")
      return
    }
    setSearchScheduled(true)
    searchTimer.current = setTimeout(() => commitSearch(text), searchDelay)
  }

  function clearSearch() {
    setSearch((current) => ({ ...current, text: "" }))
    commitSearch("")
    searchInput.current?.focus()
  }

  const trigger = (
    <Button
      ref={filtersButton}
      type="button"
      variant="outline"
      aria-controls={panelId}
      aria-label={`Filters, ${count} applied`}
      className={cn(
        "h-11 w-[7.75rem] gap-2 rounded-full border-line bg-sheet px-3.5 text-sm font-medium text-ink shadow-sm hover:border-pine hover:bg-wash dark:border-line dark:bg-sheet dark:hover:bg-wash",
        open && "border-pine bg-wash dark:border-pine dark:bg-wash",
        focus
      )}
    >
      <SlidersHorizontal className="size-4 text-pine" aria-hidden="true" />
      Filters
      {count > 0 && (
        <motion.span
          key={count}
          aria-hidden="true"
          className={
            landingMono +
            " inline-grid size-5 place-items-center rounded-full bg-mint text-mint-ink"
          }
          initial={reduced || !animateBadge ? false : { scale: 0.75 }}
          animate={{ scale: 1 }}
          transition={{ duration: reduced ? 0 : 0.14, ease }}
        >
          {count}
        </motion.span>
      )}
    </Button>
  )

  const actions = (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dotted border-line pt-1.5">
      <Button
        variant="ghost"
        type="button"
        disabled={!Object.values(draft).some(Boolean)}
        className={cn(
          "h-11 rounded-full px-3 text-sm text-muted-ink hover:bg-wash hover:text-ink",
          focus
        )}
        onClick={() => setDraft(currentDraft({}))}
      >
        Reset
      </Button>
      <div className="flex items-center gap-1.5">
        <Button
          variant="ghost"
          type="button"
          className={cn(
            "h-11 rounded-full px-3 text-sm text-ink hover:bg-wash",
            focus
          )}
          onClick={() => changeOpen(false)}
        >
          Cancel
        </Button>
        <RippleAction
          className={cn(
            pineButton,
            "px-3.5 font-medium hover:bg-pine/85 disabled:opacity-50",
            focus
          )}
          disabled={!changed || invalidDates || pending}
          onClick={() => {
            navigate({
              type: draft.type || undefined,
              scope: draft.scope || undefined,
              author: draft.author || undefined,
              from: draft.from || undefined,
              to: draft.to || undefined,
            })
            changeOpen(false)
          }}
        >
          Apply filters
        </RippleAction>
      </div>
    </div>
  )

  return (
    <div className="mt-5 max-w-[54rem] sm:mt-7">
      <div className="flex h-11 min-w-0 items-center gap-2 sm:gap-3">
        {desktop ? (
          <Popover open={open} onOpenChange={changeOpen} modal="trap-focus">
            <PopoverTrigger render={trigger} />
            <PopoverContent
              id={panelId}
              finalFocus={filtersButton}
              side="bottom"
              align="start"
              sideOffset={10}
              collisionAvoidance={{
                side: "none",
                align: "shift",
                fallbackAxisSide: "none",
              }}
              className="max-h-[var(--available-height)] w-[43rem] max-w-[calc(100vw-2.5rem)] gap-0 overflow-hidden rounded-[var(--landing-panel-radius)] border border-line bg-sheet p-0 text-ink shadow-none ring-0 transition-[translate,opacity] duration-240 ease-[cubic-bezier(.22,1,.36,1)] data-ending-style:-translate-y-1.5 data-ending-style:opacity-0 motion-reduce:transition-none motion-reduce:data-ending-style:translate-y-0 data-open:animate-none data-closed:animate-none"
            >
              <motion.div
                layout={reduced ? false : "position"}
                className="flex min-h-0 flex-col gap-1.5 px-3.5 pt-1 pb-2"
                initial={reduced ? false : { opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: reduced ? 0 : 0.24, ease }}
              >
                <div className="flex shrink-0 items-center justify-between">
                  <PopoverTitle className="text-sm font-semibold text-ink">
                    Filters
                  </PopoverTitle>
                  <PopoverClose
                    aria-label="Close filters"
                    render={
                      <Button
                        variant="ghost"
                        className={cn(panelClose, focus)}
                      />
                    }
                  >
                    <span className={closeVisual}>
                      <X className="size-4" aria-hidden="true" />
                    </span>
                  </PopoverClose>
                </div>
                <div className="-mx-1 min-h-0 overflow-y-auto overscroll-contain px-1 py-1">
                  <FilterFields
                    draft={draft}
                    onChange={setDraft}
                    facets={facets}
                    invalidDates={invalidDates}
                    appliedType={applied.type}
                  />
                </div>
                <div className="shrink-0">{actions}</div>
              </motion.div>
            </PopoverContent>
          </Popover>
        ) : (
          <Sheet open={open} onOpenChange={changeOpen}>
            <SheetTrigger render={trigger} />
            <SheetContent
              id={panelId}
              finalFocus={filtersButton}
              side="bottom"
              showCloseButton={false}
              overlayClassName="bg-ink/40 backdrop-blur-none supports-backdrop-filter:backdrop-blur-none dark:bg-paper/75 motion-reduce:transition-none"
              className="max-h-[88dvh] gap-0 overflow-hidden rounded-t-landing-panel border-line bg-sheet px-3.5 pt-2 pb-[max(.5rem,env(safe-area-inset-bottom))] text-ink shadow-none ring-0 duration-240 ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none motion-reduce:data-ending-style:translate-y-0 motion-reduce:data-starting-style:translate-y-0"
            >
              <div
                aria-hidden="true"
                className="mx-auto mb-1 h-1 w-8 shrink-0 rounded-full bg-line"
              />
              <div className="flex items-center justify-between">
                <SheetTitle className="text-sm font-semibold text-ink">
                  Filters
                </SheetTitle>
                <SheetDescription className="sr-only">
                  Choose filters for the changelog.
                </SheetDescription>
                <SheetClose
                  aria-label="Close filters"
                  render={
                    <Button variant="ghost" className={cn(panelClose, focus)} />
                  }
                >
                  <span className={closeVisual}>
                    <X className="size-4" aria-hidden="true" />
                  </span>
                </SheetClose>
              </div>
              <div className="-mx-1 min-h-0 overflow-y-auto overscroll-contain px-1 py-1">
                <FilterFields
                  draft={draft}
                  onChange={setDraft}
                  facets={facets}
                  invalidDates={invalidDates}
                  appliedType={applied.type}
                />
              </div>
              <div className="mt-1.5 shrink-0">{actions}</div>
            </SheetContent>
          </Sheet>
        )}
        <form
          role="search"
          className="relative min-w-0 flex-1"
          onSubmit={(event) => {
            event.preventDefault()
            if (!composing.current) commitSearch(search.text)
          }}
        >
          <label htmlFor={searchId} className="sr-only">
            Search changes
          </label>
          {searchPending ? (
            <LoaderCircle
              aria-hidden="true"
              data-search-pending
              className="pointer-events-none absolute top-3.5 left-3.5 size-4 animate-spin text-pine motion-reduce:animate-none"
            />
          ) : (
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-3.5 left-3.5 size-4 text-muted-ink"
            />
          )}
          <Input
            id={searchId}
            ref={searchInput}
            type="search"
            name="q"
            maxLength={100}
            value={search.text}
            onChange={(event) => editSearch(event.currentTarget.value)}
            onCompositionStart={() => {
              composing.current = true
              cancelSearchTimer()
            }}
            onCompositionEnd={(event) => {
              composing.current = false
              editSearch(event.currentTarget.value)
            }}
            onKeyDown={(event) => {
              if (composing.current || event.nativeEvent.isComposing) return
              if (
                event.key === "Escape" &&
                (search.text || query.q || searchPending)
              ) {
                event.preventDefault()
                clearSearch()
              }
            }}
            className={cn(
              "h-11 min-w-0 rounded-full border-line bg-sheet pr-11 pl-10 text-base text-ink placeholder:text-muted-ink sm:text-sm [&::-webkit-search-cancel-button]:hidden",
              focus
            )}
            placeholder="Search changes…"
          />
          {search.text && (
            <Button
              type="button"
              variant="ghost"
              aria-label="Clear search"
              className={cn(
                "absolute top-0 right-0 size-11 rounded-full p-0 text-muted-ink hover:bg-wash hover:text-ink",
                focus
              )}
              onClick={clearSearch}
            >
              <X aria-hidden="true" className="size-4" />
            </Button>
          )}
        </form>
      </div>
      <div className="flex h-11 min-w-0 items-center gap-2">
        {count > 0 && (
          <>
            <ul
              aria-label="Applied filters"
              className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {chips.map(({ id, text, remove }) => (
                <li key={id} className="shrink-0">
                  <Button
                    type="button"
                    variant="ghost"
                    aria-label={`Remove filter ${text}`}
                    className="group h-11 rounded-full px-0 text-xs focus-visible:outline-none"
                    onClick={() => {
                      navigate(remove)
                      filtersButton.current?.focus({ preventScroll: true })
                    }}
                  >
                    <span className="flex max-w-[12rem] items-center gap-1.5 rounded-full bg-mint px-2.5 py-1.5 text-mint-ink group-hover:bg-wash group-hover:text-ink group-focus-visible:outline-2 group-focus-visible:outline-[var(--landing-focus)]">
                      <span className="truncate">{text}</span>
                      <X className="size-3" aria-hidden="true" />
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
            <Button
              type="button"
              variant="ghost"
              className={cn(
                "h-11 shrink-0 rounded-full px-2 text-xs text-pine underline-offset-4 hover:bg-wash hover:underline",
                focus
              )}
              onClick={() => {
                navigate({
                  type: undefined,
                  scope: undefined,
                  author: undefined,
                  from: undefined,
                  to: undefined,
                })
                filtersButton.current?.focus({ preventScroll: true })
              }}
            >
              Clear all
            </Button>
          </>
        )}
      </div>
      <div
        className={
          landingMono +
          " flex h-5 min-w-0 items-center justify-between gap-2 text-muted-ink"
        }
      >
        <span role="status" aria-live="polite" aria-atomic="true">
          <span className="sr-only">
            {count} {count === 1 ? "filter" : "filters"} applied
            {resultCount ? ", " : ""}
          </span>
          {resultCount && <span>{resultCount}</span>}
          {query.q && <span className="sr-only"> for “{query.q}”</span>}
          <span className="sr-only" key={appliedKey}>
            {chips.length
              ? `. ${chips.map(({ text }) => text).join(", ")}.`
              : ""}
          </span>
        </span>
        {summary && (
          <span className="truncate text-right">
            {summary.freshness === "stale"
              ? "Showing cached results from "
              : "Last checked "}
            <time dateTime={summary.asOf}>
              {dateTime.format(new Date(summary.asOf))} UTC
            </time>
          </span>
        )}
      </div>
      {pending && (
        <span className="sr-only" role="status">
          Updating changelog
        </span>
      )}
    </div>
  )
}
