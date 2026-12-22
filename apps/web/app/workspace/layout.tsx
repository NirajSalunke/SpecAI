import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { auth, clerkClient } from "@clerk/nextjs/server"
import { Layers2 } from "lucide-react"
import type { ReactNode } from "react"
import { authUrl, workspacePath } from "@/src/config/auth-routes"
import { LandingShell, landingWrap } from "../_components/landing-ui"
import { SiteBrandLink } from "../_components/site-header-controls"
import { AuthArt } from "../auth/auth-art"
import { AuthTheme } from "../auth/auth-theme"
import { WorkspacePicker } from "../auth/workspace-picker"
import { listProjects } from "./projects-check"
import { getWorkspaceAccess } from "./rbac-check"
import { WorkspaceShell } from "./workspace-shell"
import { WorkspaceTransition } from "./workspace-transition"
import { WorkspaceProvider } from "./workspace-provider"
import type { WorkspaceSeed } from "@/src/stores/workspace-ui-store"
import "../landing.css"
import "./workspace.css"

export const metadata: Metadata = { title: "Workspace | SpecAI", robots: { index: false } }

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return <WorkspaceTransition><WorkspaceContent>{children}</WorkspaceContent></WorkspaceTransition>
}

async function WorkspaceContent({ children }: { children: ReactNode }) {
  const session = await auth().catch(() => null)
  if (!session) {
    return <LandingShell><main className={landingWrap + " py-12"}><p role="alert">Couldn’t verify your session. Refresh to try again.</p></main></LandingShell>
  }
  const { userId, orgId } = session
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
  const [result, organization, access] = await Promise.all([
    listProjects(),
    clerkClient().then(client => client.organizations.getOrganization({ organizationId: orgId })).catch(() => null),
    getWorkspaceAccess(),
  ])
  const seed: WorkspaceSeed = {
    workspace: { id: orgId, name: organization?.name ?? "Workspace", imageUrl: organization?.imageUrl ?? null,
      role: access ? (access.permissions.owner ? "Owner" : "Member") : null,
      canCreateProject: Boolean(access?.permissions.workspace.includes("project:create")) },
    projects: result.kind === "ok" ? result.projects.map(({ id, name, updatedAt }) => ({
      id, name, updatedAt, canChange: access?.permissions.projects[id]?.includes("project:change") ?? false,
      canReadEmail: access?.permissions.projects[id]?.includes("project:email_read") ?? false,
    })) : [],
  }
  return (
    <LandingShell>
      <div data-workspace>
        <WorkspaceProvider key={orgId} seed={seed}>
          <WorkspaceShell>
            {!organization && <p role="status" className="px-6 pt-4 text-sm text-muted-foreground">Couldn’t load workspace details. Refresh to try again.</p>}
            {result.kind === "error" && <p role="status" className="px-6 pt-4 text-sm text-muted-foreground">Recent projects are unavailable.</p>}
            {children}
          </WorkspaceShell>
        </WorkspaceProvider>
      </div>
    </LandingShell>
  )
}
