"use client"

import { useId } from "react"
import { Check } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"
import type { ChangelogPage } from "@workspace/db/contracts/changelog"
import { changelogTypes } from "./query"

export type FilterDraft = Record<
  "type" | "scope" | "author" | "from" | "to",
  string
> & {
  customDate: boolean
}
type Options = { value: string; count: number }[]

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--landing-focus)]"
const control =
  "h-11 min-w-0 w-full rounded-evidence border border-line bg-paper px-2.5 text-sm text-ink " +
  focus
const label = "grid min-w-0 gap-1 text-[.6875rem] font-semibold"
const datePresets = [7, 30, 90] as const

function utcDates(days: number) {
  const today = new Date()
  const end = today.toISOString().slice(0, 10)
  today.setUTCDate(today.getUTCDate() - (days - 1))
  return { from: today.toISOString().slice(0, 10), to: end }
}

export function isCustomDate(from?: string, to?: string) {
  return Boolean(
    (from || to) &&
    !datePresets.some((days) => {
      const range = utcDates(days)
      return from === range.from && to === range.to
    })
  )
}

function SelectFilter({
  title,
  all,
  value,
  items,
  onChange,
}: {
  title: string
  all: string
  value: string
  items: Options
  onChange: (value: string) => void
}) {
  const id = useId()
  return (
    <div className={label}>
      <label htmlFor={id}>{title}</label>
      <select
        id={id}
        className={control}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">{all}</option>
        {value && !items.some((item) => item.value === value) && (
          <option value={value}>{value}</option>
        )}
        {items.map(({ value, count }) => (
          <option key={value} value={value}>
            {value} ({count})
          </option>
        ))}
      </select>
    </div>
  )
}

function OptionChip({
  selected,
  children,
  onClick,
}: {
  selected: boolean
  children: React.ReactNode
  onClick: () => void
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "group h-11 shrink-0 rounded-full p-0 hover:bg-transparent min-[768px]:h-8",
        focus
      )}
    >
      <span
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-paper px-2.5 text-[.8125rem] font-medium whitespace-nowrap text-ink group-hover:border-pine group-hover:bg-wash",
          selected && "border-pine bg-mint font-semibold text-mint-ink"
        )}
      >
        {selected && <Check className="size-3" aria-hidden="true" />}
        {children}
      </span>
    </Button>
  )
}

export function FilterFields({
  draft,
  onChange,
  facets,
  invalidDates,
  appliedType,
}: {
  draft: FilterDraft
  onChange: (draft: FilterDraft) => void
  facets?: ChangelogPage["facets"]
  invalidDates: boolean
  appliedType: string
}) {
  const dateError = useId()
  const update = (value: Partial<FilterDraft>) =>
    onChange({ ...draft, ...value })
  return (
    <div className="grid gap-2">
      <fieldset className="min-w-0">
        <legend className="mb-1 text-[.6875rem] font-semibold">Type</legend>
        <div className="-mx-1 flex min-w-0 items-center gap-1.5 overflow-x-auto [mask-image:linear-gradient(to_right,black_calc(100%-1rem),transparent)] px-1 pr-4 [scrollbar-width:none] md:mx-0 md:flex-wrap md:overflow-visible md:[mask-image:none] md:p-0 [&::-webkit-scrollbar]:hidden">
          <OptionChip
            selected={!draft.type}
            onClick={() => update({ type: "" })}
          >
            All types
          </OptionChip>
          {Object.entries(changelogTypes).map(([type, text]) => {
            const count = facets?.types.find(
              (facet) => facet.value === type
            )?.count
            if (facets && !count && draft.type !== type && appliedType !== type)
              return null
            return (
              <OptionChip
                key={type}
                selected={draft.type === type}
                onClick={() => update({ type })}
              >
                {text}
                {count ? (
                  <span className="text-[.6875rem] font-normal text-muted-ink">
                    {count}
                  </span>
                ) : null}
              </OptionChip>
            )
          })}
        </div>
      </fieldset>
      <div className="grid content-start gap-2 md:grid-cols-2">
        <SelectFilter
          title="Scope"
          all="All scopes"
          value={draft.scope}
          items={facets?.scopes ?? []}
          onChange={(scope) => update({ scope })}
        />
        <SelectFilter
          title="Author"
          all="All authors"
          value={draft.author}
          items={facets?.authors ?? []}
          onChange={(author) => update({ author })}
        />
      </div>
      <fieldset className="min-w-0 border-t border-dotted border-line pt-1">
        <legend className="pr-2 text-[.6875rem] font-semibold">Date</legend>
        <div className="flex flex-wrap gap-1.5">
          {datePresets.map((days) => {
            const range = utcDates(days)
            return (
              <OptionChip
                key={days}
                selected={
                  !draft.customDate &&
                  draft.from === range.from &&
                  draft.to === range.to
                }
                onClick={() => update({ ...range, customDate: false })}
              >
                Last {days} days
              </OptionChip>
            )
          })}
          <OptionChip
            selected={!draft.customDate && !draft.from && !draft.to}
            onClick={() => update({ from: "", to: "", customDate: false })}
          >
            All time
          </OptionChip>
          <OptionChip
            selected={draft.customDate}
            onClick={() => update({ customDate: true })}
          >
            Custom
          </OptionChip>
        </div>
        {draft.customDate && (
          <div className="mt-1.5 grid min-w-0 gap-2 md:grid-cols-2">
            <label className={label}>
              From date
              <input
                type="date"
                value={draft.from}
                aria-invalid={invalidDates}
                aria-describedby={invalidDates ? dateError : undefined}
                className={control}
                onChange={(event) =>
                  update({ from: event.currentTarget.value })
                }
              />
            </label>
            <label className={label}>
              To date
              <input
                type="date"
                value={draft.to}
                aria-invalid={invalidDates}
                aria-describedby={invalidDates ? dateError : undefined}
                className={control}
                onChange={(event) => update({ to: event.currentTarget.value })}
              />
            </label>
          </div>
        )}
        {invalidDates && (
          <p id={dateError} className="mt-2 text-xs text-red">
            Choose an end date on or after the start date.
          </p>
        )}
      </fieldset>
    </div>
  )
}
