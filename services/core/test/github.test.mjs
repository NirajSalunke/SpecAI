import assert from "node:assert/strict"
import { test } from "node:test"
import { createGitHubSource } from "../dist/changelog/github.js"

const source = { owner: "Example", repo: "Project", repoId: 10 }
const sha = (id) => id.toString(16).padStart(40, "0")
const target = sha(2001)
const previous = sha(1)
const row = (id, date = "2026-12-08T08:00:00Z") => ({
  sha: id,
  commit: { message: "fix: Restore project access\n\nSigned-off-by: Example <author@example.com>",
    committer: { date } },
  parents: [{}],
  author: { login: "contributor", avatar_url: "https://avatars.githubusercontent.com/u/10?v=4" },
})

function fake(routes, { secondHead = target } = {}) {
  let reads = 0
  return createGitHubSource(source, async (url) => {
    const path = url.slice("https://api.github.com/repos/Example/Project".length)
    if (path === "") return Response.json({ id: 10, private: false, full_name: "Example/Project" })
    if (path === "/git/ref/heads/main") {
      return Response.json({ object: { sha: ++reads === 1 ? target : secondHead } })
    }
    return routes(path)
  })
}

test("initial history is capped at 2,000 and pinned to the captured main head", async () => {
  let pages = 0
  const load = fake((path) => {
    pages++
    assert.equal(path, `/commits?sha=${target}&per_page=100&page=${pages}`)
    return Response.json(Array.from({ length: 100 }, (_, i) => row(sha(2001 - (pages - 1) * 100 - i))))
  })
  const plan = await load(null)
  assert.equal(pages, 20)
  assert.equal(plan.entries.length, 2000)
  assert.equal(plan.reachable, undefined)
  assert.equal(plan.entries[0].title, "Restore project access")
  assert.equal(plan.entries[0].body, "")
})

test("fast-forward reads all compare pages and skips a commit with unusable metadata", async () => {
  const first = Array.from({ length: 100 }, (_, i) => row(sha(i + 2)))
  first[0] = row(sha(2), "invalid")
  const prefix = `/compare/${previous}...${target}?per_page=100&page=`
  const load = fake((path) => {
    assert.ok(path === prefix + "1" || path === prefix + "2")
    return Response.json({ status: "ahead", total_commits: 101,
      commits: path.endsWith("=1") ? first : [row(target)] })
  })
  const plan = await load(previous)
  assert.equal(plan.entries.length, 100)
  assert.equal(plan.skipped, 1)
  assert.equal(plan.reachable, undefined)
})

test("an unavailable old head triggers a full reachable scan without a backfill cap", async () => {
  let pages = 0
  const load = fake((path) => {
    if (path.startsWith("/compare/")) return new Response(null, { status: 404 })
    pages++
    const start = 2001 - (pages - 1) * 100
    return Response.json(Array.from({ length: pages === 21 ? 1 : 100 }, (_, i) => row(sha(start - i))))
  })
  const plan = await load(sha(3000))
  assert.equal(pages, 21)
  assert.equal(plan.reachable.size, 2001)
  assert.ok(!plan.reachable.has(sha(3000)))
})

test("unchanged head skips commit paging and a moving head aborts publication", async () => {
  const unchanged = await fake(() => assert.fail("unexpected page"))(target)
  assert.deepEqual(unchanged.entries, [])
  await assert.rejects(fake(() => Response.json([row(target)]), { secondHead: sha(2002) })(null),
    /GITHUB_HEAD_MOVED/)
})

test("private or mismatched repositories fail before commit retrieval", async () => {
  const load = createGitHubSource(source, async () =>
    Response.json({ id: 10, private: true, full_name: "Example/Project" }))
  await assert.rejects(load(null), /GITHUB_SOURCE_MISMATCH/)
})

test("full history repair scans older pages even when the checkpoint is current", async () => {
  let pages = 0
  const load = fake((path) => {
    pages++
    assert.equal(path, `/commits?sha=${target}&per_page=100&page=${pages}`)
    const start = 2001 - (pages - 1) * 100
    return Response.json(Array.from({ length: pages === 21 ? 1 : 100 }, (_, i) => row(sha(start - i))))
  })
  const plan = await load(target, true)
  assert.equal(pages, 21)
  assert.equal(plan.entries.length, 2001)
  assert.ok(plan.reachable.has(previous))
})
