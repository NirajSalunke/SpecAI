import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { auth } from "@clerk/nextjs/server"
import { Layers2 } from "lucide-react"
import { Suspense, type ReactNode } from "react"
import { RecentProjectLinks } from "@/components/app-sidebar"
import { authUrl, workspacePath } from "@/src/config/auth-routes"
import { LandingShell, landingWrap } from "../_components/landing-ui"
import { SiteBrandLink } from "../_components/site-header-controls"
import { AuthArt } from "../auth/auth-art"
import { AuthTheme } from "../auth/auth-theme"
import { WorkspacePicker } from "../auth/workspace-picker"
import { listProjects } from "./projects-check"
import { WorkspaceShell } from "./workspace-shell"
import "../landing.css"
import "./workspace.css"

export const metadata: Metadata = { title: "Workspace | SpecAI", robots: { index: false } }

async function RecentProjects() {
  const result = await listProjects()
  return result.kind === "ok" ? <RecentProjectLinks projects={result.projects.slice(0, 5)} /> : null
}

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  const { userId, orgId } = await auth()
  if (!userId) redirect(authUrl("signin", new URLSearchParams({ redirect_url: workspacePath })))
  if (!orgId) {
    return (
      <LandingShell>
        <header className="border-b border-line">
          <div className={landingWrap + " flex h-16 items-center justify-between"}>
            <SiteBrandLink href="/" current={false}><Layers2 aria-hidden="true" /><span>SpecAI</span></SiteBrandLink>
            <AuthTheme />
          </div>
        </header>
        <main className="grid lg:grid-cols-2">
          <section className="mx-auto w-full max-w-[31rem] px-6 py-10 sm:py-16 lg:py-20">
            <WorkspacePicker destination={workspacePath} />
          </section>
          <AuthArt />
        </main>
      </LandingShell>
    )
  }
  return (
    <LandingShell>
      <div data-workspace>
        <WorkspaceShell recent={<Suspense fallback={null}><RecentProjects /></Suspense>}>
          {children}
        </WorkspaceShell>
      </div>
    </LandingShell>
  )
}
