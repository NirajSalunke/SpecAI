import { Suspense } from "react"
import Link from "next/link"
import { Show, UserButton } from "@clerk/nextjs"
import { Layers2 } from "lucide-react"
import { navigationPages } from "@/src/config/nav"
import { SiteBrandLink, StickySiteHeader } from "./site-header-controls"
import { StaggeredMenu } from "./StaggeredMenu"
import { currentPage, landingMono, landingWrap, navButton, navTarget, secondaryFeedback } from "./landing-ui"
import { RippleAction } from "./ripple-action"

const navbar = navigationPages.filter(({ ready, navbar }) => ready && navbar)
const footer = navigationPages.filter(({ ready, footer }) => ready && footer)

export function SiteHeader({ currentPath, year }: { currentPath: string; year: number }) {
  const brand = navbar.find(({ navbar }) => navbar === "brand")

  return (
    <StickySiteHeader>
      <div className={landingWrap + " flex h-full items-center justify-between"}>
        {brand && (
          <SiteBrandLink href={brand.href} current={currentPath === brand.href}>
            <Layers2 aria-hidden="true" />
            <span>{brand.label}</span>
          </SiteBrandLink>
        )}
        <div className="flex items-center gap-[clamp(.375rem,1.5vw,.75rem)]">
          {navbar.map((page) => {
            if (page.navbar === "primary") {
              return (
                <div key={page.href} className="flex min-h-11 flex-[0_0_8.5rem] items-center justify-end">
                  <Suspense fallback={null}>
                    <Show when="signed-out">
                      <RippleAction
                        navbar
                        className={navTarget + " " + navButton + " w-full whitespace-nowrap text-on-pine before:bg-pine before:transition-colors before:duration-[150ms] hover:before:bg-[color-mix(in_srgb,var(--pine)_92%,var(--paper))] active:before:bg-[color-mix(in_srgb,var(--pine)_85%,var(--paper))] motion-reduce:before:transition-none"}
                        href={page.href}
                      >
                        {page.label}
                      </RippleAction>
                    </Show>
                    <Show when="signed-in">
                      <UserButton
                        appearance={{
                          elements: {
                            userButtonTrigger: "size-11 justify-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine",
                            userButtonAvatarBox: "size-9",
                          },
                        }}
                      />
                    </Show>
                  </Suspense>
                </div>
              )
            }
            if (page.navbar === "link") {
              return (
                <Link
                  key={page.href}
                  className={navTarget + " " + currentPage + " " + secondaryFeedback + " hover:bg-wash [@media(max-width:420px)]:hidden"}
                  href={page.href}
                  prefetch={false}
                  aria-current={currentPath === page.href ? "page" : undefined}
                >
                  {page.label}
                </Link>
              )
            }
            return null
          })}
          <StaggeredMenu currentPath={currentPath} year={year} />
        </div>
      </div>
    </StickySiteHeader>
  )
}

export function SiteFooter({
  currentPath,
  year,
  showWordmark = false,
}: {
  currentPath: string
  year: number
  showWordmark?: boolean
}) {
  return (
    <footer className={landingWrap + " mt-auto bg-paper"}>
        <nav aria-label="Footer" className="flex flex-wrap items-center gap-[1.6rem] border-t border-line py-3 text-[.9rem] [@media(max-width:740px)]:gap-4">
          {footer.map(({ label, href }) => (
            <Link
              key={href}
              href={href}
              prefetch={href === "/docs" ? false : undefined}
              className={currentPage + " " + secondaryFeedback + " inline-flex min-h-11 items-center"}
              aria-current={currentPath === href ? "page" : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
      {showWordmark && (
        <div className="pb-[.06em] text-center text-[clamp(1rem,26vw,24rem)] leading-[.94] font-bold tracking-[-.073em] text-pine" aria-label="SpecAI">
          SPECAI
        </div>
      )}
      <p className={landingMono + " border-t border-line py-5 text-muted-ink"}>
        © {year} SpecAI. All rights reserved.
      </p>
    </footer>
  )
}
