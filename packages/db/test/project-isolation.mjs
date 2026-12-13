import assert from "node:assert/strict"
import { drizzle } from "drizzle-orm/postgres-js"
import { createProjectsRepository } from "../dist/projects.repo.js"

export function scoped(core, id, run) {
  return core.begin(async tx => {
    await tx`select set_config('app.workspace_id', ${id}, true)`
    return run(tx)
  })
}

export async function checkProjectIsolation(core, a, b, creator, t) {
  const repo = createProjectsRepository(drizzle(core))
  const first = await repo.create(a, creator, { name: "Fixture A", description: null })
  const second = await repo.create(b, creator, { name: "Fixture B", description: null })
  assert.ok(first?.id && second?.id)
  assert.deepEqual((await repo.list(a)).map(row => row.id), [first.id])
  assert.equal((await repo.get(b, second.id))?.name, "Fixture B")
  assert.equal(await repo.get(a, second.id), undefined)

  const checkEmpty = async () => {
    const [row] = await core`select count(*)::int as visible from public.projects`
    assert.equal(row.visible, 0)
  }
  await checkEmpty()
  await scoped(core, a, async tx => {
    const visible = await tx`select * from public.projects`
    assert.equal(visible.length, 1)
    assert.equal(visible[0].id, first.id)
    const plan = await tx`explain (analyze, format json)
      select p.id, p.name, p.description, p.created_at, p.updated_at
      from public.projects p join public.workspaces w on p.workspace_id = w.id
      where w.id = ${a} and w.deleted_at is null and p.archived_at is null
      order by p.created_at desc, p.id desc`
    // Report plan nodes only. Filter expressions can contain workspace identifiers.
    function describe(node) {
      const label = [node["Parent Relationship"], node["Node Type"], node["Relation Name"],
        node["Index Name"], "loops=" + node["Actual Loops"]].filter(Boolean)
      return [label.join(" "), ...(node.Plans ?? []).flatMap(describe)]
    }
    t.diagnostic("Project list plan: " + describe(plan[0]["QUERY PLAN"][0].Plan).join(" / "))
  })
  await checkEmpty()

  // A broken policy must still roll back each negative probe.
  async function denied(run) {
    await assert.rejects(core.begin(async tx => {
      await run(tx)
      throw new Error("Expected project RLS rejection")
    }), { code: "42501" })
    await checkEmpty()
  }
  const insert = tx => tx`insert into public.projects (workspace_id, name, created_by_clerk_user_id)
    values (${b}, 'Denied fixture', ${creator})`
  await denied(insert)
  await denied(async tx => {
    await tx`select set_config('app.workspace_id', ${a}, true)`
    await insert(tx)
  })
  await denied(async tx => {
    await tx`select set_config('app.workspace_id', ${a}, true)`
    await tx`update public.projects set workspace_id = ${b} where id = ${first.id}`
  })
  return first
}
