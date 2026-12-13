import { auth } from "@clerk/nextjs/server"
import { OrganizationProfile, UserProfile } from "@clerk/nextjs"
import Link from "next/link"
import { clerkWorkspaceAppearance } from "../clerk-style"

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const { orgId } = await auth()
  if (!orgId) return null
  const account = (await searchParams).section === "account"
  const item = "inline-flex min-h-11 items-center rounded-evidence px-4 font-medium text-muted-ink hover:bg-wash aria-[current=page]:bg-wash aria-[current=page]:text-ink"

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-10 px-5 py-10 sm:px-8 lg:px-12 lg:py-14">
      <h1 className="text-[clamp(2.5rem,5vw,4.75rem)] leading-none font-semibold tracking-[-.065em]">Settings</h1>
      <section className="grid min-w-0 gap-5">
        <nav aria-label="Settings sections" className="flex flex-wrap gap-2">
          <Link href="/workspace/settings" className={item} aria-current={!account ? "page" : undefined}>Workspace</Link>
          <Link href="/workspace/settings?section=account" className={item} aria-current={account ? "page" : undefined}>Your account</Link>
        </nav>
        {account ? <UserProfile routing="hash" appearance={clerkWorkspaceAppearance} />
          : <OrganizationProfile routing="hash" appearance={clerkWorkspaceAppearance} />}
      </section>
    </div>
  )
}
