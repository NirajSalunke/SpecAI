import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import test from "node:test"
import ts from "typescript"
import { createWorkspaceStore, workspaceRoute } from "../src/stores/workspace-ui-store.ts"

const require = createRequire(import.meta.url)
const root = new URL("../../../", import.meta.url)

function load(path, mocks = {}, expose = "") {
  const input = readFileSync(new URL(path, root), "utf8") + expose
  const { outputText } = ts.transpileModule(input, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  })
  const exports = {}
  const mockRequire = (id) => {
    if (id in mocks) return mocks[id]
    if (id.startsWith("@workspace/ui/")) return new Proxy({}, { get: (_, key) => key })
    if (id === "./auth-field" || id === "../auth/auth-field") return { AuthField: "AuthField" }
    if (id.endsWith("auth-styles")) return { authButton: "", authTextAction: "", authInput: "" }
    if (id === "./project-actions" || id === "./workspace-provider") return {}
    if (id === "./workspace-ui" || id === "../workspace-ui") {
      return load("apps/web/app/workspace/workspace-ui.tsx", {
        "@workspace/ui/lib/utils": { cn: (...classes) => classes.filter(Boolean).join(" ") },
      })
    }
    if (id === "cn") return { cn: (...values) => values.filter(Boolean).join(" ") }
    return require(id)
  }
  new Function("require", "exports", outputText)(mockRequire, exports)
  return exports
}

function mockHooks() {
  let cursor = 0
  const values = []
  return {
    react: {
      useState(initial) {
        const index = cursor++
        if (!(index in values)) values[index] = initial
        return [values[index], next => { values[index] = typeof next === "function" ? next(values[index]) : next }]
      },
      useEffect() {},
      useId: () => "test-id",
      useRef: value => ({ current: value }),
    },
    render(component, props) {
      cursor = 0
      return component(props)
    },
  }
}

function nodes(value) {
  if (Array.isArray(value)) return value.flatMap(nodes)
  if (!value || typeof value !== "object" || !value.props) return []
  return [value, ...nodes(value.props.children)]
}

function copy(value) {
  if (Array.isArray(value)) return value.map(copy).join("")
  return typeof value === "string" ? value : value?.props ? copy(value.props.children) : ""
}

test("workspace search groups visible projects and permission-gated destinations", () => {
  const { workspaceSearchGroups, matchesWorkspaceSearch, workspaceContentGroups } = load("apps/web/app/workspace/workspace-search-results.ts")
  const projects = [
    { id: "alpha", name: "Café Launch", canReadEmail: true, canChange: false },
    { id: "beta", name: "Beta", canReadEmail: false, canChange: true },
  ]
  const member = workspaceSearchGroups(projects, false)
  assert.deepEqual(member.map(group => group.label), ["Projects", "Pages"])
  const pages = member[1].items
  assert.ok(pages.some(item => item.href === "/workspace/alpha/inbox"))
  assert.ok(pages.some(item => item.href === "/workspace/beta/settings"))
  assert.ok(!pages.some(item => item.href === "/workspace/beta/inbox" || item.href === "/workspace/alpha/settings"))
  assert.ok(!pages.some(item => item.href.includes("?view=") || item.href.endsWith("/access")))
  assert.deepEqual(pages.filter(item => matchesWorkspaceSearch(item, "  inbox  cafe ")).map(item => item.href), ["/workspace/alpha/inbox"])
  const owner = workspaceSearchGroups(projects, true)[1].items
  assert.ok(owner.some(item => item.href === "/workspace/alpha/access"))
  assert.ok(owner.some(item => item.href === "/workspace/settings?view=roles"))
  assert.ok(!owner.some(item => item.href === "/workspace/beta/inbox"))
  assert.ok(!workspaceSearchGroups([], false).flatMap(group => group.items).some(item => item.href.includes("/alpha")))
  const content = workspaceContentGroups([
    { kind: "email", id: "one", label: "Same subject", projectId: "alpha", projectName: "Café Launch" },
    { kind: "email", id: "two", label: "Same subject", projectId: "beta", projectName: "Beta" },
    { kind: "attachment", id: "two:3", emailId: "two", partIndex: 3, label: "report.pdf", projectId: "beta", projectName: "Beta" },
  ])
  assert.deepEqual(content.map(group => group.items.map(item => item.href)), [
    ["/workspace/alpha/inbox/one", "/workspace/beta/inbox/two"],
    ["/workspace/beta/inbox/two#attachment-3"],
  ])
})

test("workspace search proxy binds the requested workspace to Clerk and returns only search fields", async t => {
  const originalBase = process.env.CORE_BASE_URL
  const originalKey = process.env.CORE_INTERNAL_API_KEY
  process.env.CORE_BASE_URL = "https://core.example.test"
  process.env.CORE_INTERNAL_API_KEY = "test".repeat(8)
  t.after(() => {
    if (originalBase === undefined) delete process.env.CORE_BASE_URL
    else process.env.CORE_BASE_URL = originalBase
    if (originalKey === undefined) delete process.env.CORE_INTERNAL_API_KEY
    else process.env.CORE_INTERNAL_API_KEY = originalKey
  })
  const id = "b5e619a6-e463-46df-b192-1464adb27a3d"
  const fetches = []
  const logs = []
  t.mock.method(globalThis, "fetch", async (url, options) => {
    fetches.push([url.href, options])
    return Response.json({ results: [{ kind: "project", id, label: "Launch", storagePath: "private" }] })
  })
  const { searchWorkspace } = load("apps/web/app/workspace/projects-check.ts", {
    "server-only": {},
    "@workspace/logger": { errorFields: error => ({ error: String(error) }) },
    "@clerk/nextjs/server": { auth: async () => ({ userId: "user_one", orgId: "org_one", getToken: async () => "token" }) },
    "next/headers": { headers: async () => new Headers() },
    "@/src/server/core-logging": { startCoreLog: () => ({ requestId: "request", finish: fields => logs.push(fields) }) },
  })
  const { GET } = load("apps/web/app/api/workspace/search/route.ts", {
    "@/app/workspace/projects-check": { searchWorkspace },
  })
  const search = query => GET(new Request("https://spec.example.test/api/workspace/search?" + query))
  assert.equal((await search("q=Launch&org=org_other")).status, 403)
  assert.equal((await search("q=Launch&q=Other")).status, 400)
  assert.equal(fetches.length, 0)
  const result = await search("q=Launch&org=org_one")
  assert.equal(result.status, 200, JSON.stringify(logs))
  assert.equal(result.headers.get("cache-control"), "private, no-store")
  assert.deepEqual(await result.json(), { results: [{ kind: "project", id, label: "Launch" }] })
  assert.equal(fetches[0][0], "https://core.example.test/projects/search?q=Launch")
  assert.equal(fetches[0][1].headers.Authorization, "Bearer token")
})

test("project switching updates navigation, breadcrumbs and workspace scope together", async () => {
  const alpha = { id: "b5e619a6-e463-46df-b192-1464adb27a3d", name: "Alpha", updatedAt: "" }
  const beta = { id: "43ac244a-7365-49ec-96ee-f219169d4e71", name: "Beta", updatedAt: "" }
  const workspace = { id: "org_one", role: "Owner", name: "One" }
  const store = createWorkspaceStore({ workspace, projects: [alpha, beta] })
  const useWorkspace = selector => selector(store.getState())
  const sidebarEvents = []
  let pathname = "/workspace/" + alpha.id
  const shellHooks = mockHooks()
  const { WorkspaceShell } = load("apps/web/app/workspace/workspace-shell.tsx", {
    react: shellHooks.react,
    "@/components/app-sidebar": { AppSidebar: "AppSidebar" },
    "@/src/stores/workspace-ui-store": { workspaceRoute },
    "./workspace-breadcrumbs": { WorkspaceBreadcrumbs: "WorkspaceBreadcrumbs" },
    "./workspace-provider": { useWorkspace },
    "./create-workspace": { WorkspaceDrawer: "WorkspaceDrawer" },
    "./create-project": { ProjectDrawer: "ProjectDrawer" },
    "./workspace-search": { WorkspaceSearch: "WorkspaceSearch" },
    "../auth/auth-theme": { AuthTheme: "AuthTheme" },
    "next/navigation": { usePathname: () => pathname },
  })
  const { AppSidebar } = load("apps/web/components/app-sidebar.tsx",
    Object.fromEntries(["NavMain", "NavProjects", "NavProject", "NavUser", "TeamSwitcher"].map(name => [
      "@/components/" + name.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase(), { [name]: name },
    ])))
  const { WorkspaceBreadcrumbs } = load("apps/web/app/workspace/workspace-breadcrumbs.tsx")
  const sidebarMocks = {
    "@/app/workspace/workspace-provider": { useWorkspace },
    "@/app/workspace/link-pending": { LinkPending: "LinkPending" },
    "@workspace/ui/components/sidebar": new Proxy({
      useSidebar: () => ({ isMobile: true, setOpenMobile: open => sidebarEvents.push(open) }),
    }, { get: (target, key) => target[key] ?? key }),
  }
  const { NavProject } = load("apps/web/components/nav-project.tsx", sidebarMocks)
  function render() {
    const shell = nodes(shellHooks.render(WorkspaceShell, {}))
    const sidebar = nodes(AppSidebar(shell.find(node => node.type === "AppSidebar").props))
    const crumbs = WorkspaceBreadcrumbs(shell.find(node => node.type === "WorkspaceBreadcrumbs").props)
    assert.ok(sidebar.some(node => node.type === "TeamSwitcher"))
    assert.ok(sidebar.some(node => node.type === "NavUser"))
    const sidebarState = shell.find(node => node.type === "SidebarProvider").props
    return { sidebar, crumbs, sidebarState, project: sidebar.find(node => node.type === "NavProject")?.props.project }
  }

  const first = render()
  assert.match(copy(first.crumbs), /^ProjectsAlpha$/)
  assert.equal(first.sidebar.some(node => node.type === "NavProjects"), false)
  const alphaItems = nodes(NavProject({ project: first.project }))
  const links = alphaItems.flatMap(node => node.props.render?.props?.href ? [node.props.render.props] : [])
  assert.deepEqual(links.filter(link => link["aria-current"] === "page").map(link => link.href), [pathname])
  assert.ok(links.some(link => link.href === "/workspace/" + alpha.id + "/access"))
  pathname += "/access"
  assert.match(copy(render().crumbs), /ProjectsAlphaProject access/)
  assert.deepEqual(nodes(NavProject({ project: first.project, projectPage: "access" }))
    .map(node => node.props.render?.props)
    .filter(props => props?.["aria-current"] === "page").map(props => props.href), [pathname])
  pathname = "/workspace/" + alpha.id
  assert.match(copy(render().crumbs), /^ProjectsAlpha$/)
  assert.equal(alphaItems.filter(node => node.type === "DropdownMenuTrigger").length, 1)
  const betaLink = links.find(link => link.href === "/workspace/" + beta.id)
  betaLink.onNavigate()
  assert.deepEqual(sidebarEvents, [false])
  pathname = betaLink.href
  assert.match(copy(render().crumbs), /^ProjectsBeta$/)

  store.getState().reseed({ workspace, projects: [alpha, { ...beta, name: "Renamed", canChange: true, canReadEmail: true }] })
  assert.match(copy(render().crumbs), /^ProjectsRenamed$/)
  pathname += "/settings"
  const settings = render()
  assert.match(copy(settings.crumbs), /ProjectsRenamedProject settings/)
  const active = nodes(NavProject({ project: settings.project, projectPage: "settings" }))
    .map(node => node.props.render?.props)
    .filter(props => props?.["aria-current"] === "page")
  assert.deepEqual(active.map(props => props.href), [pathname])
  pathname = "/workspace/" + beta.id + "/inbox/" + alpha.id
  assert.equal(render().sidebarState.open, false)
  render().sidebarState.onOpenChange(true)
  pathname = "/workspace/" + beta.id + "/inbox"
  assert.equal(render().sidebarState.open, true)
  assert.match(copy(render().crumbs), /ProjectsRenamedInbox/)
  assert.deepEqual(nodes(NavProject({ project: render().project, projectPage: "inbox" }))
    .map(node => node.props.render?.props)
    .filter(props => props?.["aria-current"] === "page").map(props => props.href), ["/workspace/" + beta.id + "/inbox"])
  pathname = "/workspace/" + beta.id
  assert.equal(render().sidebarState.open, true)
  render().sidebarState.onOpenChange(false)
  pathname += "/inbox"
  assert.equal(render().sidebarState.open, false)
  render().sidebarState.onOpenChange(true)
  pathname = "/workspace/" + beta.id
  assert.equal(render().sidebarState.open, false)
  pathname += "/inbox"
  assert.equal(render().sidebarState.open, false)
  const nextWorkspace = { id: "org_two", name: "Two", role: "Member" }
  const handoff = []
  const { TeamSwitcher } = load("apps/web/components/team-switcher.tsx", {
    ...sidebarMocks,
    react: mockHooks().react,
    "@clerk/nextjs": { useOrganizationList: () => ({
      isLoaded: true,
      userMemberships: { data: [{ organization: nextWorkspace }] },
      setActive: async ({ organization }) => {
        assert.equal(organization, nextWorkspace.id)
        handoff.push("activated")
        store.getState().reseed({ workspace: nextWorkspace, projects: [alpha] })
      },
    }) },
    "@/app/workspace/profile-summary": { initials: name => name[0] },
    "@/app/workspace/workspace-transition": { useWorkspaceTransition: () => ({
      begin: ({ id }) => {
        assert.equal(id, nextWorkspace.id)
        handoff.push("started")
        return { opened: () => handoff.push("opening") }
      },
    }) },
  })
  const destination = nodes(TeamSwitcher()).find(node => node.type === "DropdownMenuItem" && copy(node) === "Two")
  destination.props.onClick()
  await Promise.resolve()
  assert.deepEqual(handoff, ["started", "activated", "opening"])
  assert.equal(render().project, undefined)
  assert.match(copy(render().crumbs), /Project unavailable/)
  pathname = "/workspace"
  assert.ok(render().sidebar.some(node => node.type === "NavProjects"))
  pathname = "/workspace/" + alpha.id
  const single = NavProject({ project: render().project })
  assert.ok(copy(single).includes("Alpha"))
  assert.ok(!nodes(single).some(node => node.type === "DropdownMenuTrigger"))
  assert.doesNotMatch(copy(single), /Project access|Project settings/)
  assert.ok(!copy(NavProject({ project: render().project })).includes("Inbox"))
})

test("overview keeps intake, recent email, settings and access permissions independent", async t => {
  const address = "release.workspace.0123456789abcdef@inbox-specai.runs-on.dev"
  const project = { id: "project", name: "Release", createdAt: "2026-12-21", updatedAt: "2026-12-21", emailAddress: address }
  let permissions = ["project:read", "project:email_intake"]
  let owner = false
  function ProjectIntakeEmail() {}
  function RecentEmails() {}
  const { default: ProjectPage } = load("apps/web/app/workspace/[projectId]/page.tsx", {
    "@clerk/nextjs/server": { auth: async () => ({ orgId: "org_fixture" }) },
    "../projects-check": { getProject: async id => {
      assert.equal(id, project.id)
      return { kind: "ok", project }
    } },
    "./project-heading": { ProjectHeading: "ProjectHeading" },
    "./project-intake-email": { ProjectIntakeEmail },
    "./recent-emails": { RecentEmails, RecentEmailsSkeleton: "RecentEmailsSkeleton" },
    "../workspace-skeletons": { workspacePageFrame: "" },
    "../rbac-check": { getWorkspaceAccess: async () => ({ permissions: {
      owner, projects: { [project.id]: permissions },
    } }) },
    "../workspace-shell": {},
  })
  const page = await ProjectPage({ params: Promise.resolve({ projectId: project.id }) })
  assert.equal(nodes(page).find(node => node.type === ProjectIntakeEmail).props.address, address)
  assert.ok(!nodes(page).some(node => node.type === RecentEmails))
  assert.doesNotMatch(copy(page), /Project settings|Project access/)
  permissions = ["project:read", "project:email_read"]
  const reader = await ProjectPage({ params: Promise.resolve({ projectId: project.id }) })
  assert.ok(!nodes(reader).some(node => node.type === ProjectIntakeEmail))
  assert.equal(nodes(reader).find(node => node.type === RecentEmails).props.projectId, project.id)
  permissions.push("project:email_intake")
  const full = nodes(await ProjectPage({ params: Promise.resolve({ projectId: project.id }) }))
  assert.ok(full.findIndex(node => node.type === RecentEmails) < full.findIndex(node => node.type === ProjectIntakeEmail))
  permissions = ["project:read", "project:change"]
  assert.doesNotMatch(copy(await ProjectPage({ params: Promise.resolve({ projectId: project.id }) })), /Project settings/)
  owner = true
  assert.doesNotMatch(copy(await ProjectPage({ params: Promise.resolve({ projectId: project.id }) })), /Project access/)

  const hooks = mockHooks()
  const controls = load("apps/web/app/workspace/[projectId]/project-intake-email.tsx", { react: hooks.react })
  const saved = Object.getOwnPropertyDescriptor(navigator, "clipboard")
  const copied = []
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async value => copied.push(value) } })
  t.after(() => {
    if (saved) Object.defineProperty(navigator, "clipboard", saved)
    else Reflect.deleteProperty(navigator, "clipboard")
  })
  const render = value => hooks.render(controls.ProjectIntakeEmail, { address: value })
  const available = render(address)
  assert.ok(copy(available).includes(address))
  await nodes(available).find(node => node.type === "Button").props.onClick()
  assert.deepEqual(copied, [address])
  assert.ok(copy(render(address)).includes("Email address copied."))
  const updatedAddress = "new-" + address
  await nodes(render(updatedAddress)).find(node => node.type === "Button").props.onClick()
  assert.deepEqual(copied, [address, updatedAddress])
  const missing = render(null)
  assert.match(copy(missing), /hasn’t been assigned/)
  assert.ok(!nodes(missing).some(node => node.type === "Button"))
})

test("recent emails show only summary information and distinguish empty, failure and revocation", async () => {
  let response = { kind: "ok", emails: [{ id: "e1", subject: "Release notes", from: ["avery@example.test"],
    receivedAt: "2026-12-21T12:00:00Z", attachmentCount: 2, text: "Private body" }] }
  const { RecentEmails } = load("apps/web/app/workspace/[projectId]/recent-emails.tsx", {
    "./inbox/inbox-path": load("apps/web/app/workspace/[projectId]/inbox/inbox-path.ts"),
    "../projects-check": { getRecentProjectEmails: async id => { assert.equal(id, "project"); return response } },
    "../workspace-shell": { RetryProjects: "RetryProjects" },
  })
  const render = () => RecentEmails({ projectId: "project" })
  const preview = await render()
  assert.match(copy(preview), /Release notesavery@example\.test/)
  assert.ok(nodes(preview).some(node => node.props["aria-label"] === "2 attachments"))
  assert.ok(nodes(preview).some(node => node.props.href === "/workspace/project/inbox"))
  assert.ok(nodes(preview).some(node => node.props.href === "/workspace/project/inbox/e1"))
  assert.doesNotMatch(copy(preview), /Private body/)
  response = { kind: "ok", emails: [] }
  assert.match(copy(await render()), /No emails have been received/)
  response = { kind: "error" }
  assert.ok(nodes(await render()).some(node => node.type === "RetryProjects"))
  response = { kind: "hidden" }
  assert.equal(await render(), null)
})

test("inbox deep links preserve search and paging and hide the inbox on revoked access", async () => {
  const projectId = "b5e619a6-e463-46df-b192-1464adb27a3d"
  const emailId = "43ac244a-7365-49ec-96ee-f219169d4e71"
  const missing = new Error("not found")
  const calls = []
  let permissions = ["project:read", "project:email_read"]
  let listKind = "ok"
  const selected = {
    id: emailId, subject: "Quarterly update", from: ["avery@example.test"], receivedAt: "2026-12-22T01:00:00Z",
    attachmentCount: 1, to: [], cc: [], text: "<script>read as text</script>",
    attachments: [{ id: 0, fileName: "report.txt", byteSize: 7 }],
  }
  const { default: InboxPage, InboxMessages, Reader, EmailDetail } = load(
    "apps/web/app/workspace/[projectId]/inbox/[[...message]]/page.tsx", {
      "next/navigation": { notFound: () => { throw missing } },
      "../../../rbac-check": { isUuid: value => /^[a-f0-9-]{36}$/i.test(value),
        getWorkspaceAccess: async () => ({ workspaceId: "w1", permissions: { projects: { [projectId]: permissions } } }) },
      "../../../projects-check": {
        listProjectEmails: async (...args) => {
          calls.push(["list", ...args])
          return { kind: listKind, nextCursor: "next", emails: [selected] }
        },
        getProjectEmail: async (...args) => { calls.push(["detail", ...args]); return { kind: "ok", email: selected } },
      },
      "../../../workspace-shell": { RetryProjects: "RetryProjects" },
      "../attachment-download": { AttachmentDownload: "AttachmentDownload" },
      "../inbox-controls": { InboxListViewport: "InboxListViewport", InboxReaderViewport: "InboxReaderViewport", InboxSearch: "InboxSearch" },
      "../inbox-path": load("apps/web/app/workspace/[projectId]/inbox/inbox-path.ts"),
    }, "\nexport { InboxMessages, Reader, EmailDetail }")
  const route = () => InboxPage({
    params: Promise.resolve({ projectId, message: [emailId] }), searchParams: Promise.resolve({ q: "  sender & name  ", cursor: "page_2" }),
  })
  const rendered = nodes(await route())
  const list = rendered.find(node => node.type === InboxMessages)
  const links = nodes(InboxMessages(list.props)).filter(node => node.props.href)
  assert.ok(links.some(link => link.props.href === `/workspace/${projectId}/inbox/${emailId}?q=sender+%26+name&cursor=page_2` &&
    link.props["aria-current"] === "page"))
  assert.ok(links.some(link => link.props.href.endsWith("cursor=next")))
  assert.ok(rendered.some(node => node.props["data-inbox-back"] !== undefined && node.props.href.endsWith("cursor=page_2")))
  const email = Reader(rendered.find(node => node.type === Reader).props)
  const body = EmailDetail(email.props)
  assert.match(copy(body), /<script>read as text<\/script>/)
  assert.ok(!nodes(body).some(node => node.type === "script" || node.props.dangerouslySetInnerHTML))
  assert.ok(nodes(body).some(node => node.type === "AttachmentDownload" &&
    node.props.href === `/api/projects/${projectId}/emails/${emailId}/attachments/0/download`))
  assert.deepEqual(calls, [["list", projectId, { q: "sender & name", cursor: "page_2" }], ["detail", projectId, emailId]])
  permissions = ["project:read", "project:email_intake"]
  await assert.rejects(route, error => error === missing)
  assert.equal(calls.length, 2)
  permissions.push("project:email_read")
  listKind = "hidden"
  await assert.rejects(route, error => error === missing)
})

test("attachment proxy forwards only safe headers and streams bytes for an authorized response", async () => {
  const signal = new AbortController().signal
  let status = 200
  const { GET } = load("apps/web/app/api/projects/[projectId]/emails/[emailId]/attachments/[attachmentId]/download/route.ts", {
    "@/app/workspace/projects-check": { downloadProjectAttachment: async (...args) => {
      assert.deepEqual(args, ["project", "email", "0", signal])
      return status === 200 ? { status, download: new Response("fixture", { headers: {
        "content-type": "text/html", "content-disposition": 'attachment; filename="file.txt"', "content-length": "7",
        "set-cookie": "upstream-secret=hidden",
      } }) } : { status }
    } },
  })
  const request = () => GET({ signal }, { params: Promise.resolve({ projectId: "project", emailId: "email", attachmentId: "0" }) })
  const file = await request()
  assert.equal(file.headers.get("content-type"), "application/octet-stream")
  assert.equal(file.headers.get("cache-control"), "private, no-store")
  assert.equal(file.headers.get("x-content-type-options"), "nosniff")
  assert.equal(file.headers.get("set-cookie"), null)
  assert.equal(await file.text(), "fixture")
  for (const denied of [401, 403, 404]) {
    status = denied
    assert.equal((await request()).status, 404)
  }
  status = 503
  assert.equal((await request()).status, 503)
})

test("inbox keyboard movement and mobile reader focus stay in the visible pane", () => {
  const focused = []
  const header = { focus: () => focused.push("message heading") }
  const pane = {
    scrollTop: 20,
    closest: selector => selector === "[data-inbox-reader]" ? {
      querySelector: () => ({ getClientRects: () => [{}] }),
    } : null,
    querySelector: selector => selector === "[data-inbox-reader-title]" ? header : null,
    querySelectorAll: () => rows,
  }
  const rows = ["first row", "second row", "third row"].map(name => ({ focus: () => focused.push(name) }))
  let runEffects = true
  const { InboxReaderViewport, InboxListViewport } = load("apps/web/app/workspace/[projectId]/inbox/inbox-controls.tsx", {
    react: { useRef: () => ({ current: pane }), useLayoutEffect: run => {
      if (runEffects) run()
    } },
    "./inbox-path": load("apps/web/app/workspace/[projectId]/inbox/inbox-path.ts"),
  })
  InboxReaderViewport({ selected: "email", children: null })
  assert.equal(pane.scrollTop, 0)
  runEffects = false
  const list = InboxListViewport({ viewKey: "workspace/project", children: null })
  let intercepted = 0
  const key = (value, target, extra = {}) => list.props.onKeyDown({
    key: value, target, currentTarget: pane, preventDefault: () => { intercepted++ }, ...extra,
  })
  key("ArrowDown", rows[0])
  key("End", rows[1])
  key("Home", rows[2])
  key("ArrowUp", rows[1], { altKey: true })
  assert.deepEqual(focused, ["message heading", "second row", "third row", "first row"])
  assert.equal(intercepted, 3)
})

test("inbox filter debounces typing, applies Enter immediately and cancels on exit", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const originalWindow = globalThis.window
  const originalDocument = globalThis.document
  globalThis.window = new EventTarget()
  globalThis.document = new EventTarget()
  t.after(() => {
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  })
  const calls = []
  const effects = []
  const { InboxSearch } = load("apps/web/app/workspace/[projectId]/inbox/inbox-controls.tsx", {
    "next/navigation": { useRouter: () => ({ replace: (...args) => calls.push(args) }) },
    react: {
      useRef: current => ({ current }),
      useLayoutEffect: effect => effects.push(effect),
      useTransition: () => [false, fn => fn()],
    },
    "./inbox-path": load("apps/web/app/workspace/[projectId]/inbox/inbox-path.ts"),
  })
  const form = InboxSearch({ projectId: "project", query: "", cursor: "older" })
  const field = nodes(form).find(node => node.props.name === "q")
  const input = { value: "", focus() {} }
  field.props.ref.current = input
  const cleanups = effects.map(run => run())
  function type(value) {
    input.value = value
    field.props.onChange({ currentTarget: input })
  }
  type("a")
  t.mock.timers.tick(200)
  type("avery")
  t.mock.timers.tick(299)
  assert.equal(calls.length, 0)
  t.mock.timers.tick(1)
  assert.deepEqual(calls, [["/workspace/project/inbox?q=avery", { scroll: false }]])
  type("quarterly update")
  form.props.onSubmit({ preventDefault() {} })
  assert.equal(calls.at(-1)[0], "/workspace/project/inbox?q=quarterly+update")
  t.mock.timers.tick(300)
  assert.equal(calls.length, 2)
  type("abandoned")
  window.dispatchEvent(new Event("popstate"))
  t.mock.timers.tick(300)
  assert.equal(calls.length, 2)
  type("other project")
  cleanups.forEach(cleanup => cleanup?.())
  t.mock.timers.tick(300)
  assert.equal(calls.length, 2)
})

test("attachment download offers a retry after failure and refreshes revoked content", async t => {
  const hooks = mockHooks()
  let responseStatus = 503
  let refreshes = 0
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: responseStatus }))
  const { AttachmentDownload } = load("apps/web/app/workspace/[projectId]/inbox/attachment-download.tsx", {
    react: hooks.react,
    "next/navigation": { useRouter: () => ({ refresh: () => { refreshes++ } }) },
  })
  const render = () => hooks.render(AttachmentDownload, { href: "/attachment", name: "report.txt" })
  const click = () => nodes(render()).find(node => node.type === "Button").props.onClick()
  click()
  await new Promise(resolve => setImmediate(resolve))
  assert.match(copy(render()), /Download failed. Try again./)
  responseStatus = 404
  click()
  await new Promise(resolve => setImmediate(resolve))
  assert.match(copy(render()), /no longer available/)
  assert.equal(refreshes, 1)
})

test("project settings and actions enforce Change and revalidate the whole workspace on success", async () => {
  const id = "b5e619a6-e463-46df-b192-1464adb27a3d"
  const calls = []
  let allowed = false
  const missing = new Error("not found")
  const redirected = new Error("redirect")
  const imports = {
    "./rbac-check": { getWorkspaceAccess, isUuid: value => value === id },
    "./projects-check": { changeProject: async (...args) => { calls.push(args); return { success: true } } },
    "./project-validation": { validateProject: name => ({ name: name?.trim(), errors: {} }) },
    "next/cache": { revalidatePath: (...args) => calls.push(args) },
    "next/navigation": { notFound: () => { throw missing }, redirect: path => { calls.push(path); throw redirected } },
  }
  function getWorkspaceAccess() {
    return { workspaceId: "workspace", permissions: { owner: allowed, projects: { [id]: allowed ? ["project:read", "project:change"] : ["project:read"] } } }
  }
  const { default: Settings } = load("apps/web/app/workspace/[projectId]/settings/page.tsx", {
    ...imports,
    "../../rbac-check": { getWorkspaceAccess },
    "../../projects-check": { getProject: async () => ({ kind: "ok", project: { id, name: "Alpha" } }) },
    "../../workspace-shell": {},
    "../../workspace-ui": { WorkspaceTitle: "WorkspaceTitle" },
    "../../workspace-skeletons": { workspacePageFrame: "" },
    "./project-change": { ProjectChange: "ProjectChange" },
  })
  const { updateProjectAccess } = load("apps/web/app/workspace/project-actions.ts", imports)
  const data = new FormData()
  data.set("name", "Renamed")
  data.set("command", "rename")
  const page = () => Settings({ params: Promise.resolve({ projectId: id }) })
  await assert.rejects(page, error => error === missing)
  assert.match((await updateProjectAccess("workspace", id, {}, data)).error, /permission/)
  assert.deepEqual(calls, [])
  allowed = true
  assert.doesNotMatch(copy(await page()), /Project access/)
  assert.ok(nodes(await page()).some(node => node.type === "ProjectChange" && node.props.projectId === id))
  assert.match((await updateProjectAccess("workspace", id, {}, data)).message, /renamed/)
  assert.deepEqual(calls, [[id, "rename", "Renamed"], ["/workspace", "layout"]])
  data.set("command", "archive")
  await assert.rejects(updateProjectAccess("workspace", id, {}, data), error => error === redirected)
  assert.deepEqual(calls.slice(2), [[id, "archive", "Renamed"], ["/workspace", "layout"], "/workspace"])
})

test("archiving requires the confirmation form and holds the dialog open during submission", () => {
  const hooks = mockHooks()
  const submit = () => {}
  const { ProjectChange } = load("apps/web/app/workspace/[projectId]/settings/project-change.tsx", {
    react: { ...hooks.react, useActionState: () => [{}, submit, true] },
    "../../project-actions": { updateProjectAccess() {} },
  })
  const dialog = nodes(hooks.render(ProjectChange, { workspaceId: "w", projectId: "p", name: "Alpha" }))
    .find(node => node.type === "AlertDialog")
  const content = nodes(dialog).find(node => node.type === "AlertDialogContent")
  const form = nodes(content).find(node => node.type === "form")
  assert.equal(form.props.action, submit)
  assert.ok(nodes(form).some(node => node.props.name === "command" && node.props.value === "archive"))
  assert.equal(nodes(form).find(node => node.type === "AlertDialogAction").props.disabled, true)
  let cancelled = false
  dialog.props.onOpenChange(false, { cancel: () => { cancelled = true } })
  assert.equal(cancelled, true)
})

test("Projects waits for workspace permissions before displaying the empty state", async () => {
  let projects = []
  let access
  const { default: WorkspacePage } = load("apps/web/app/workspace/page.tsx", {
    "@clerk/nextjs/server": { auth: async () => ({ orgId: "org_fixture" }) },
    "./workspace-transition": { WorkspaceProjectsHeading: "WorkspaceProjectsHeading" },
    "./create-project": { CreateProject: "CreateProject" },
    "./projects-check": { listProjects: async () => ({ kind: "ok", projects }) },
    "./rbac-check": { getWorkspaceAccess: async () => access },
    "./workspace-shell": { RetryProjects: "RetryProjects" },
  })
  const unavailable = await WorkspacePage()
  const notice = nodes(unavailable).find(node => node.props.title === "Couldn’t load workspace permissions")
  assert.ok(notice)
  assert.equal(nodes(notice.type(notice.props))[0].props.role, "alert")
  assert.ok(nodes(unavailable).some(node => node.type === "RetryProjects"))
  assert.equal(nodes(unavailable).find(node => node.type === "WorkspaceProjectsHeading").props.failed, true)

  access = { permissions: { owner: true, workspace: ["project:create"] } }
  const ready = await WorkspacePage()
  assert.equal(nodes(ready).filter(node => node.type === "CreateProject").length, 1)
  assert.equal(nodes(ready).find(node => node.type === "WorkspaceProjectsHeading").props.failed, false)
  projects = [{ id: "alpha", name: "Alpha", description: "Release plans" }]
  const populated = nodes(await WorkspacePage())
  assert.equal(populated.filter(node => node.type === "CreateProject").length, 1)
  assert.equal(copy(populated.find(node => node.props.href === "/workspace/alpha")), "AlphaRelease plans")
  access = { permissions: { owner: false, workspace: [] } }
  const member = await WorkspacePage()
  assert.ok(!nodes(member).some(node => node.type === "CreateProject"))
})

test("role category toggles preserve the Read dependency and show the mixed state", () => {
  const hooks = mockHooks()
  const groupRef = { indeterminate: false }
  const { RoleFields, PermissionGroup } = load("apps/web/app/workspace/settings/access-settings.tsx", {
    react: { ...hooks.react, useRef: () => ({ current: groupRef }), useEffect: run => run() },
    "./access-actions": {},
  }, "\nexport { RoleFields, PermissionGroup }")
  const catalog = [
    { key: "project:read", label: "Read", group_key: "projects", available: true },
    { key: "project:change", label: "Change", group_key: "projects", available: true },
    { key: "project:email_intake", label: "Email intake", group_key: "email", available: true },
  ]
  const render = () => nodes(hooks.render(RoleFields, { catalog })).filter(node => node.type === PermissionGroup)
  const projectInputs = () => nodes(PermissionGroup(render()[0].props)).filter(node => node.type === "input")
  const toggle = (input, checked) => input.props.onChange({ currentTarget: { checked } })
  toggle(projectInputs()[1], true)
  assert.equal(projectInputs()[0].props.checked, false)
  assert.equal(groupRef.indeterminate, true)
  toggle(projectInputs()[0], true)
  assert.deepEqual(projectInputs().map(input => input.props.checked), [true, true, true])
  toggle(nodes(PermissionGroup(render()[1].props)).find(node => node.props.name === "permissions"), true)
  assert.ok(render()[1].props.keys.includes("project:email_intake"))
  toggle(projectInputs()[1], false)
  assert.deepEqual(render()[0].props.keys, [])
})

test("project Access defaults to this project and flags wider assignments", () => {
  const hooks = mockHooks()
  const { AccessSettings, AssignmentFields } = load("apps/web/app/workspace/settings/access-settings.tsx", {
    react: hooks.react,
    "./access-actions": {},
  }, "\nexport { AssignmentFields }")
  const props = {
    workspaceId: "workspace", catalog: [], audit: [],
    members: [{ id: "member", label: "Avery" }],
    roles: [{ id: "viewer", name: "Viewer", kind: "viewer" }],
    projects: [{ id: "alpha", name: "Alpha" }, { id: "beta", name: "Beta" }],
    projectId: "alpha",
  }
  const fields = () => nodes(hooks.render(AssignmentFields, props))
  const projectInputs = () => fields().filter(node => node.props.name === "projectIds")
  const change = scope => fields().find(node => node.props.name === "scopeType").props.onChange({ currentTarget: { value: scope } })
  assert.deepEqual(projectInputs().map(node => node.props.checked), [true, false])
  change("all")
  assert.equal(projectInputs().length, 0)
  assert.match(copy(hooks.render(AssignmentFields, props)), /covers every current and future project/)
  change("selected")
  assert.deepEqual(projectInputs().map(node => node.props.checked), [true, false])

  const assignment = { role_kind: "viewer", role_id: "viewer", membership_id: "member", scope_type: "selected" }
  const settings = view => AccessSettings({
    ...props, view,
    assignments: [
      { ...assignment, id: "in", project_ids: ["alpha"] },
      { ...assignment, id: "out", project_ids: ["beta"] },
      { ...assignment, id: "all", scope_type: "all", project_ids: [] },
      { ...assignment, id: "shared", project_ids: ["alpha", "beta"] },
    ],
  })
  assert.equal(nodes(settings("assignments")).filter(node => node.type === "summary").length, 4)
  assert.match(copy(settings("assignments")), /also applies to other selected projects/)
  assert.match(copy(settings("assignments")), /applies to all current and future projects/)
  assert.doesNotMatch(copy(settings("assignments")), /Audit history|Promote to Owner/)
  assert.match(copy(settings("roles")), /Available roles/)
  assert.match(copy(settings("audit")), /No access changes yet/)
})

test("access actions keep the Owner gate, last-Owner conflict and scoped payload", async () => {
  const workspaceId = "b5e619a6-e463-46df-b192-1464adb27a3d"
  const memberId = "43ac244a-7365-49ec-96ee-f219169d4e71"
  let owner = false
  const requests = []
  const { saveAccess } = load("apps/web/app/workspace/settings/access-actions.ts", {
    "next/cache": { revalidatePath() {} },
    "../rbac-check": {
      getWorkspaceAccess: async () => ({ workspaceId, permissions: { owner } }),
      isUuid: value => typeof value === "string" && /^[a-f0-9-]{36}$/i.test(value),
      requestRbac: async (...args) => { requests.push(args); return { status: args[1] === "DELETE" ? 409 : 201 } },
    },
  })
  const data = new FormData()
  data.set("command", "revoke-owner")
  data.set("memberId", memberId)
  assert.match((await saveAccess(workspaceId, {}, data)).error, /Owner access is required/)
  assert.equal(requests.length, 0)
  owner = true
  assert.match((await saveAccess(workspaceId, {}, data)).error, /last Owner/)
  data.set("command", "save-assignment")
  data.set("roleId", memberId)
  data.set("scopeType", "selected")
  assert.equal((await saveAccess(workspaceId, {}, data)).message, "Access updated.")
  assert.deepEqual(requests.at(-1)[2], { roleId: memberId, scopeType: "selected", projectIds: [] })
  data.set("scopeType", "all")
  data.append("projectIds", memberId)
  await saveAccess(workspaceId, {}, data)
  assert.deepEqual(requests.at(-1)[2], { roleId: memberId, scopeType: "all", projectIds: [] })
})

test("account settings open Clerk profile management for a loaded user", () => {
  let opened = false
  let user
  const { AccountProfile } = load("apps/web/app/workspace/profile-summary.tsx", {
    "@clerk/nextjs": {
      useUser: () => ({ isLoaded: true, user }),
      useClerk: () => ({ openUserProfile: () => { opened = true } }),
    },
    "./workspace-skeletons": { ProfileSkeleton: "ProfileSkeleton" },
  })
  assert.equal(AccountProfile().props.title, "Couldn’t load your account")
  user = { fullName: "Avery" }
  const profile = AccountProfile()
  assert.equal(profile.props.name, "Avery")
  assert.match(copy(profile.props.actions), /Manage account/)
  profile.props.actions.props.onClick()
  assert.equal(opened, true)
})

test("workspace settings fetch management data only for Owners", async () => {
  const projectId = "b5e619a6-e463-46df-b192-1464adb27a3d"
  let owner = false
  let fetches = 0
  const { default: SettingsPage } = load("apps/web/app/workspace/settings/page.tsx", {
    "next/navigation": { redirect: path => { throw new Error(path) } },
    "../profile-summary": { WorkspaceProfile: "WorkspaceProfile" },
    "../workspace-skeletons": { workspacePageFrame: "" },
    "../rbac-check": {
      getWorkspaceAccess: async () => ({ workspaceId: "workspace", permissions: { owner } }),
      isUuid: value => value === projectId,
    },
    "../workspace-shell": {},
    "./access-settings": { AccessSettings: "AccessSettings" },
    "./load-access-settings": { loadAccessSettings: async () => { fetches++; return { members: [] } } },
  })
  const settings = async query => nodes(await SettingsPage({ searchParams: Promise.resolve(query) }))
  const member = await settings({ view: "members", project: projectId })
  assert.ok(member.some(node => node.type === "WorkspaceProfile"))
  assert.ok(!member.some(node => node.type === "AccessSettings"))
  assert.equal(fetches, 0)
  owner = true
  assert.ok((await settings({})).some(node => node.type === "WorkspaceProfile"))
  assert.equal(fetches, 0)
  await assert.rejects(() => settings({ project: projectId }), /\/access$/)
  const assignments = (await settings({ view: "assignments" })).find(node => node.type === "AccessSettings")
  assert.equal(assignments.props.view, "assignments")
  assert.equal(fetches, 1)
})

test("direct project Access links check Owner and project visibility before showing assignments", async () => {
  const projectId = "b5e619a6-e463-46df-b192-1464adb27a3d"
  const missing = new Error("not found")
  let owner = false
  let projectExists = true
  let projects = [{ id: projectId }]
  let reads = 0
  const { default: ProjectAccess } = load("apps/web/app/workspace/[projectId]/access/page.tsx", {
    "next/navigation": { notFound: () => { throw missing } },
    "../../rbac-check": {
      isUuid: value => value === projectId,
      getWorkspaceAccess: async () => ({ workspaceId: "workspace", permissions: { owner } }),
    },
    "../../projects-check": { getProject: async () => projectExists
      ? { kind: "ok", project: { id: projectId, name: "Alpha" } }
      : { kind: "missing" } },
    "../../settings/access-settings": { AccessSettings: "AccessSettings" },
    "../../settings/load-access-settings": { loadAccessSettings: async () => { reads++; return { projects } } },
    "../../workspace-skeletons": { workspacePageFrame: "" },
    "../../workspace-ui": { WorkspaceTitle: "WorkspaceTitle" },
    "../../workspace-shell": {},
  })
  const visit = () => ProjectAccess({ params: Promise.resolve({ projectId }) })
  await assert.rejects(visit, missing)
  owner = true
  projectExists = false
  await assert.rejects(visit, missing)
  assert.equal(reads, 0)
  projectExists = true
  const editor = nodes(await visit()).find(node => node.type === "AccessSettings")
  assert.equal(editor.props.projectId, projectId)
  assert.equal(editor.props.view, "assignments")
  projects = []
  await assert.rejects(visit, missing)
})

test("workspace picker shows creation only after both lists load empty, and retries failed lists", async () => {
  const hooks = mockHooks()
  let membershipRetries = 0
  let invitationRetries = 0
  const ready = { data: [], isLoading: false, isFetching: false, isError: false }
  const lists = { isLoaded: true, userMemberships: ready, userInvitations: ready }
  const { WorkspacePicker } = load("apps/web/app/auth/workspace-picker.tsx", {
    react: hooks.react,
    "@clerk/nextjs": { useClerk: () => ({ signOut() {} }), ClerkFailed: "ClerkFailed", useOrganizationList: () => lists },
  })
  const render = () => hooks.render(WorkspacePicker, { destination: "/workspace" })
  assert.ok(nodes(render()).some(node => node.type === "form"))
  lists.userMemberships = { ...ready, data: [{ organization: { id: "org_test", name: "Example" } }] }
  let tree = render()
  assert.match(copy(tree), /Choose a workspace.*Example/)
  assert.ok(!nodes(tree).some(node => node.type === "form"))

  lists.userMemberships = { ...ready, isError: true, revalidate: async () => { membershipRetries++ } }
  lists.userInvitations = { ...ready, isError: true, revalidate: async () => { invitationRetries++ } }
  tree = render()
  assert.doesNotMatch(copy(tree), /Create your workspace/)
  assert.ok(!nodes(tree).some(node => node.type === "form"))
  assert.ok(nodes(tree).some(node => copy(node) === "Sign out" && node.props.onClick))
  await nodes(tree).find(node => copy(node) === "Retry" && node.props.onClick).props.onClick()
  assert.deepEqual([membershipRetries, invitationRetries], [1, 1])

  lists.userMemberships = { ...ready, isLoading: true }
  lists.userInvitations = ready
  assert.ok(!nodes(render()).some(node => node.type === "form"))
  lists.userMemberships = { ...ready, data: undefined }
  assert.ok(!nodes(render()).some(node => node.type === "form"))
})

test("mobile sidebar forwards caller classes and data attributes to the popup", () => {
  const { Sidebar } = load("packages/ui/src/components/sidebar.tsx", {
    react: { createContext: () => ({}), useContext: () => ({ isMobile: true, openMobile: true, setOpenMobile() {} }) },
    "@base-ui/react/merge-props": {},
    "@base-ui/react/use-render": {},
    "class-variance-authority": { cva: () => () => "" },
  })
  const root = Sidebar({ className: "review-probe", "data-probe": "mobile-panel", style: { color: "inherit" } })
  const popup = nodes(root).find(node => node.type === "SheetContent")
  assert.match(popup.props.className, /review-probe/)
  assert.match(popup.props.className, /bg-sidebar/)
  assert.equal(popup.props["data-probe"], "mobile-panel")
  assert.equal(root.props["data-probe"], undefined)
  assert.equal(popup.props.style["--sidebar-width"], "18rem")
  assert.equal(popup.props.style.color, "inherit")
})

test("breadcrumb ellipsis exposes its text and hides the decorative icon", () => {
  const { BreadcrumbEllipsis } = load("packages/ui/src/components/breadcrumb.tsx", {
    "@base-ui/react/merge-props": {},
    "@base-ui/react/use-render": {},
  })
  const root = BreadcrumbEllipsis({})
  assert.notEqual(root.props["aria-hidden"], "true")
  assert.notEqual(root.props["aria-hidden"], true)
  const [icon, label] = root.props.children
  assert.equal(icon.props["aria-hidden"], "true")
  assert.equal(copy(label), "More")
})

test("project drawer clears field errors on edit and shows new errors after resubmit", () => {
  const hooks = mockHooks()
  let state = { nameError: "Name too long", descriptionError: "Description too long" }
  let pending = false
  const store = { drawer: "project" }
  const { ProjectForm } = load("apps/web/app/workspace/create-project.tsx", {
    react: { ...hooks.react, useActionState: () => [state, () => {}, pending] },
    "next/navigation": { useRouter: () => ({}) },
    "@/components/form-drawer": { FormDrawer: "FormDrawer" },
    "@/src/stores/workspace-ui-store": { canCreateProject: () => true },
    "./workspace-provider": { useWorkspace: select => select(store) },
    "./project-validation": { projectDescriptionLimit: 280, validateProject: () => ({ descriptionLength: 0 }) },
  }, "\nexport { ProjectForm }")
  const render = () => hooks.render(ProjectForm, { orgId: "org_test", reset() {} })
  const fields = tree => nodes(tree).filter(node => ["Input", "Textarea"].includes(node.type))

  let [name, description] = fields(render())
  assert.equal(name.props["aria-invalid"], true)
  assert.equal(description.props["aria-invalid"], true)
  name.props.onChange({ currentTarget: { value: "Short name" } })
  ;[name, description] = fields(render())
  assert.equal(name.props["aria-invalid"], false)
  assert.equal(description.props["aria-invalid"], true)
  description.props.onChange({ currentTarget: { value: "Edited description" } })
  assert.equal(fields(render())[1].props["aria-invalid"], false)
  nodes(render()).find(node => node.type === "form").props.onSubmit({})
  pending = true
  assert.equal(fields(render())[0].props.disabled, true)
  state = { nameError: "Name is still invalid" }
  pending = false
  assert.equal(fields(render())[0].props["aria-invalid"], true)
})

test("successful project creation closes before navigating and focuses the matching heading", () => {
  const hooks = mockHooks()
  const effects = []
  const calls = []
  const heading = { focus: () => calls.push("focus heading") }
  const store = {
    drawer: "project",
    setDrawer: value => { store.drawer = value; calls.push("close drawer") },
    setFocusProjectId: value => { store.focusProjectId = value },
  }
  const react = { ...hooks.react, useEffect: effect => effects.push(effect) }
  const { ProjectForm } = load("apps/web/app/workspace/create-project.tsx", {
    react: { ...react, useActionState: () => [{ projectId: "new-id" }, () => {}, false] },
    "next/navigation": { useRouter: () => ({ push: path => calls.push(path) }) },
    "@/components/form-drawer": { FormDrawer: "FormDrawer" },
    "@/src/stores/workspace-ui-store": { canCreateProject: () => true },
    "./workspace-provider": { useWorkspace: select => select(store) },
    "./project-validation": { projectDescriptionLimit: 280, validateProject: () => ({ descriptionLength: 0 }) },
  }, "\nexport { ProjectForm }")
  const props = { orgId: "org_test", reset() {} }
  const opening = hooks.render(ProjectForm, props)
  assert.equal(opening.props.open, true)
  effects.shift()()
  const closing = hooks.render(ProjectForm, props)
  assert.equal(closing.props.open, false)
  assert.equal(closing.props.finalFocus(), false)
  assert.deepEqual(calls, ["close drawer"])
  closing.props.onClosed()

  const { ProjectHeading } = load("apps/web/app/workspace/[projectId]/project-heading.tsx", {
    react: { ...react, useRef: () => ({ current: heading }) },
    "../workspace-provider": { useWorkspace: select => select(store) },
  })
  effects.length = 0
  ProjectHeading({ projectId: "different-id", name: "Other" })
  effects.shift()()
  ProjectHeading({ projectId: "new-id", name: "New project" })
  effects.shift()()
  assert.deepEqual(calls, ["close drawer", "/workspace/new-id", "focus heading"])
  assert.equal(store.focusProjectId, null)
})

test("workspace drawer retries activation with the same workspace ID", async () => {
  const hooks = mockHooks()
  const refs = []
  let refIndex = 0
  const opener = { isConnected: true }
  const store = { drawer: "workspace", drawerOpener: opener, setDrawer(value) { store.drawer = value } }
  const calls = []
  const { WorkspaceDrawer } = load("apps/web/app/workspace/create-workspace.tsx", {
    react: { ...hooks.react, useRef: value => refs[refIndex++] ?? (refs[refIndex - 1] = { current: value }) },
    "@clerk/nextjs": { useOrganizationList: () => ({
      isLoaded: true,
      createOrganization: async ({ name }) => { calls.push(name); return { id: "org_new" } },
      setActive: async ({ organization }) => {
        calls.push(organization)
        if (calls.length === 2) throw new Error("activation failed")
      },
    }) },
    "./workspace-transition": { useWorkspaceTransition: () => ({ begin: () => ({ opened: () => calls.push("open Projects"), failed() {} }) }) },
    "@/components/form-drawer": { FormDrawer: "FormDrawer" },
    "./workspace-provider": { useWorkspace: select => select(store) },
  })
  const render = () => {
    refIndex = 0
    return hooks.render(WorkspaceDrawer, {})
  }
  const find = (tree, type) => nodes(tree).find(node => node.type === type)
  find(render(), "Input").props.onChange({ currentTarget: { value: "  Release team  " } })
  const submit = () => find(render(), "form").props.onSubmit({ preventDefault() {} })
  await submit()
  assert.equal(store.drawer, "workspace")
  assert.match(copy(render()), /workspace was created\. Try opening it again/)
  assert.equal(find(render(), "Input").props.disabled, true)
  assert.equal(render().props.finalFocus(), opener)
  await submit()
  assert.equal(store.drawer, null)
  assert.deepEqual(calls, ["Release team", "org_new", "org_new", "open Projects"])
  render().props.onClosed()
  assert.deepEqual(calls, ["Release team", "org_new", "org_new", "open Projects"])
  assert.equal(find(render(), "Input").props.value, "")
})

test("workspace drawer waits for the desktop switcher menu to close", () => {
  const hooks = mockHooks()
  const calls = []
  const store = { workspace: { name: "Example", id: "org_example", role: "Owner" }, setDrawer: (...args) => calls.push(args) }
  const { TeamSwitcher } = load("apps/web/components/team-switcher.tsx", {
    react: { ...hooks.react, useTransition: () => [false, () => {}] },
    "@clerk/nextjs": { useOrganizationList: () => ({ isLoaded: true, userMemberships: { data: [
      { role: "org:admin", organization: { id: "org_example", name: "Example" } },
      { role: "org:admin", organization: { id: "org_other", name: "Other" } },
    ] } }) },
    "next/navigation": { useRouter: () => ({}) },
    "@/app/workspace/profile-summary": {},
    "@/app/workspace/workspace-transition": { useWorkspaceTransition: () => ({}) },
    "@/app/workspace/workspace-provider": { useWorkspace: select => select(store) },
    "@workspace/ui/components/sidebar": { useSidebar: () => ({ isMobile: false, state: "expanded" }), SidebarMenuButton: "SidebarMenuButton" },
  })
  const tree = hooks.render(TeamSwitcher, {})
  const elements = nodes(tree)
  assert.equal(copy(elements.find(node => node.type === "DropdownMenuTrigger")), "ExampleOwner")
  const labels = elements.filter(node => node.type === "DropdownMenuItem").map(copy)
  assert.deepEqual(labels, ["ExampleOwner", "Other", "Create workspace"])
  store.workspace.role = null
  const unavailable = nodes(hooks.render(TeamSwitcher, {}))
  assert.equal(copy(unavailable.find(node => node.type === "DropdownMenuTrigger")), "ExampleAccess unavailable")
  assert.equal(copy(unavailable.find(node => node.type === "DropdownMenuItem")), "ExampleAccess unavailable")
  const opener = { isConnected: true }
  elements.find(node => node.type === "DropdownMenuTrigger").props.render.props.ref.current = opener
  const item = elements.find(node => node.type === "DropdownMenuItem" && copy(node) === "Create workspace")
  const menu = elements.find(node => node.type === "DropdownMenu")
  item.props.onClick()
  menu.props.onOpenChangeComplete(true)
  assert.deepEqual(calls, [])
  menu.props.onOpenChangeComplete(false)
  menu.props.onOpenChangeComplete(false)
  assert.deepEqual(calls, [["workspace", opener]])
})

test("form drawer provides keyboard context inside the root and guards dismissal", () => {
  const { FormDrawer } = load("apps/web/components/form-drawer.tsx")
  const calls = []
  const render = (pending, dirty) => FormDrawer({
    open: true, pending, dirty, title: "Form", description: "Example",
    onOpenChange: value => calls.push(value),
  })
  const fire = (root, reason) => root.props.onOpenChange(false, { reason, cancel: () => calls.push("cancelled") })

  const pending = render(true, false)
  assert.equal(pending.type, "Drawer")
  assert.equal(pending.props.children.type, "DrawerVirtualKeyboardProvider")
  assert.equal(pending.props.disablePointerDismissal, true)
  fire(pending, "escape-key")

  const dirty = render(false, true)
  assert.equal(dirty.props.disablePointerDismissal, true)
  fire(dirty, "swipe")
  fire(dirty, "outside-press")
  fire(dirty, "escape-key")

  const pristine = render(false, false)
  assert.equal(pristine.props.disablePointerDismissal, false)
  fire(pristine, "swipe")
  assert.deepEqual(calls, ["cancelled", "cancelled", "cancelled", false, false])
})
