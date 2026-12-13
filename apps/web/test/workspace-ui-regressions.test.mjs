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

test("project form clears just the edited field error and shows new errors after resubmit", () => {
  const hooks = mockHooks()
  const { ProjectForm } = load("apps/web/app/workspace/create-project.tsx", { react: hooks.react }, "\nexport { ProjectForm }")
  let state = { nameError: "Name too long", descriptionError: "Description too long" }
  let pending = false
  const render = () => hooks.render(ProjectForm, { state, pending, submit() {}, close() {} })
  const fields = tree => {
    const all = nodes(tree)
    return [all.find(node => node.type === "AuthField"), all.find(node => node.type === "textarea")]
  }

  render().props.onSubmit()
  let [name, description] = fields(render())
  assert.equal(name.props.error, "Name too long")
  assert.equal(description.props["aria-invalid"], true)
  name.props.onChange({ currentTarget: { value: "Short name" } })
  ;[name, description] = fields(render())
  assert.equal(name.props.error, undefined)
  assert.equal(description.props["aria-invalid"], true)
  description.props.onChange({ currentTarget: { value: "Edited description" } })
  assert.equal(fields(render())[1].props["aria-invalid"], false)

  render().props.onSubmit()
  pending = true
  assert.equal(fields(render())[0].props.error, undefined)
  state = { nameError: "Name is still invalid" }
  pending = false
  assert.equal(fields(render())[0].props.error, state.nameError)
})
