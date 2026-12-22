import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import test from "node:test"
import ts from "typescript"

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

test("project page uses Core's intake alias and copies only that address", async t => {
  const address = "release.workspace.0123456789abcdef@inbox-specai.runs-on.dev"
  const project = { id: "project", name: "Release", createdAt: "2026-12-21", updatedAt: "2026-12-21", emailAddress: address }
  let owner = true
  function ProjectIntakeEmail() {}
  const { default: ProjectPage } = load("apps/web/app/workspace/[projectId]/page.tsx", {
    "@clerk/nextjs/server": { auth: async () => ({ orgId: "org_fixture" }) },
    "../projects-check": { getProject: async id => {
      assert.equal(id, project.id)
      return { kind: "ok", project }
    } },
    "./project-heading": { ProjectHeading: "ProjectHeading" },
    "./project-intake-email": { ProjectIntakeEmail },
    "./project-change": { ProjectChange: "ProjectChange" },
    "../rbac-check": { getWorkspaceAccess: async () => ({ permissions: {
      owner: false, projects: { [project.id]: owner ? ["project:read", "project:email_intake"] : ["project:read"] },
    } }) },
    "../workspace-shell": {},
  })
  const page = await ProjectPage({ params: Promise.resolve({ projectId: project.id }) })
  assert.equal(nodes(page).find(node => node.type === ProjectIntakeEmail).props.address, address)
  owner = false
  const memberPage = await ProjectPage({ params: Promise.resolve({ projectId: project.id }) })
  assert.ok(!nodes(memberPage).some(node => node.type === ProjectIntakeEmail))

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
  const missing = render(null)
  assert.match(copy(missing), /hasn’t been assigned/)
  assert.ok(!nodes(missing).some(node => node.type === "Button"))
})

test("Projects waits for workspace permissions before displaying the empty state", async () => {
  let access
  const { default: WorkspacePage } = load("apps/web/app/workspace/page.tsx", {
    "@clerk/nextjs/server": { auth: async () => ({ orgId: "org_fixture" }) },
    "./workspace-transition": { WorkspaceProjectsHeading: "WorkspaceProjectsHeading" },
    "./create-project": { CreateProject: "CreateProject" },
    "./projects-check": { listProjects: async () => ({ kind: "ok", projects: [] }) },
    "./rbac-check": { getWorkspaceAccess: async () => access },
    "./workspace-shell": { RetryProjects: "RetryProjects", WorkspaceGreeting: "WorkspaceGreeting" },
  })
  const unavailable = await WorkspacePage()
  assert.match(copy(unavailable), /Couldn’t load workspace permissions/)
  assert.ok(nodes(unavailable).some(node => node.type === "RetryProjects"))
  assert.equal(nodes(unavailable).find(node => node.type === "WorkspaceProjectsHeading").props.failed, true)

  access = { permissions: { owner: true, workspace: ["project:create"] } }
  const ready = await WorkspacePage()
  assert.ok(nodes(ready).some(node => node.type === "CreateProject"))
  assert.equal(nodes(ready).find(node => node.type === "WorkspaceProjectsHeading").props.failed, false)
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
