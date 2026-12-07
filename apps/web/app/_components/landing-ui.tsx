import type { ComponentProps, ReactNode } from "react"
import { cn } from "@workspace/ui/lib/utils"

export const landingWrap =
  "mx-auto w-[min(calc(100%_-_2*clamp(var(--landing-gutter),4vw,4rem)),var(--landing-content-width))]"
export const landingSplit =
  "grid grid-cols-[minmax(0,0.91fr)_minmax(0,1.09fr)] items-center gap-[clamp(2rem,6vw,6rem)] [@media(max-width:1023px),(max-height:719px)]:grid-cols-1 [@media(max-width:920px)]:gap-8"
export const landingSectionHeading =
  "text-landing-section leading-[1.02] font-[580] tracking-[-.065em] text-balance"
export const landingBody =
  "mt-[1.4rem] max-w-[41ch] text-landing-body leading-[1.5] text-muted-ink"
export const landingMono = "font-landing-mono text-landing-mono"
export const panelHeading = "text-landing-panel leading-[1.15] font-[550] tracking-[-.045em]"
export const panelTitle =
  "flex items-center gap-[.55rem] border-b border-line bg-paper px-5 py-4 font-[550] [&_small]:ml-auto [&_small]:text-muted-ink"
export const pineButton =
  "h-[2.65rem] rounded-[2rem] bg-pine bg-clip-border px-[1.1rem] text-[.9rem] text-on-pine hover:bg-pine"
export const navTarget = "inline-grid min-h-11 min-w-11 place-items-center rounded-evidence text-[.9rem]"
export const navButton =
  "isolate font-semibold before:absolute before:inset-x-0 before:inset-y-0.5 before:-z-10 before:rounded-evidence before:content-['']"
export const menuButton = navTarget + " " + navButton + " cursor-pointer before:border before:border-line before:bg-paper before:transition-colors before:duration-[150ms] hover:before:bg-wash active:before:bg-mint motion-reduce:before:transition-none"
export const secondaryFeedback =
  "relative cursor-pointer transition-colors duration-[150ms] active:bg-mint active:text-mint-ink after:pointer-events-none after:absolute after:inset-x-0 after:bottom-1.5 after:h-px after:origin-left after:scale-x-0 after:bg-current after:transition-transform after:duration-[150ms] after:content-[''] hover:after:scale-x-100 focus-visible:after:scale-x-100 motion-reduce:transition-none motion-reduce:after:transition-none"
export const currentPage =
  "aria-[current=page]:text-pine aria-[current=page]:underline aria-[current=page]:underline-offset-[.24em]"

export function LandingShell({ children }: { children: ReactNode }) {
  return (
    <div
      data-landing
      className="flex min-h-svh flex-col bg-paper text-ink [&>main]:grow [&_:is(section,[id])]:scroll-m-4 [&_small]:font-landing-mono [&_small]:text-landing-mono [&_:is(a,button,[tabindex]):focus-visible]:[outline:2px_solid_var(--landing-focus)] [&_:is(a,button,[tabindex]):focus-visible]:outline-offset-[3px]"
    >
      {children}
    </div>
  )
}

export function EvidenceCard({ className, ...props }: ComponentProps<"article">) {
  return (
    <article
      className={cn("min-w-0 rounded-evidence border border-[color-mix(in_srgb,var(--red)_25%,transparent)]", className)}
      {...props}
    />
  )
}

export function LandingSurface({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn("min-w-0 overflow-clip rounded-landing-panel border border-line bg-sheet shadow-[0_14px_38px_-32px_#10282666]", className)}
      {...props}
    />
  )
}
