import assert from "node:assert/strict"

export async function checkProjectInbox(admin, core, repository) {
  const [workspace, other] = await admin`insert into public.workspaces (clerk_org_id, name, clerk_updated_at, clerk_event_at)
    values ('org_inbox_one','Inbox One',now(),now()), ('org_inbox_two','Inbox Two',now(),now())
    returning id`
  const [project, sibling, unrelated] = await admin`insert into public.projects (workspace_id, name, created_by_clerk_user_id)
    values (${workspace.id},'Primary','user_inbox'), (${workspace.id},'Sibling','user_inbox'),
      (${other.id},'Foreign','user_inbox') returning id, workspace_id`
  const [reader, sender, viewer, owner] = await admin`insert into public.workspace_memberships
    (workspace_id, clerk_membership_id, clerk_user_id, role, clerk_updated_at, clerk_event_at)
    values (${workspace.id},'orgmem_inbox_reader','user_inbox_reader','member',now(),now()),
      (${workspace.id},'orgmem_inbox_sender','user_inbox_sender','member',now(),now()),
      (${workspace.id},'orgmem_inbox_viewer','user_inbox_viewer','member',now(),now()),
      (${workspace.id},'orgmem_inbox_owner','user_inbox_owner','admin',now(),now()) returning id`
  const [readRole, sendRole] = await admin`insert into rbac.roles (workspace_id, name, kind)
    values (${workspace.id},'Read email','custom'),(${workspace.id},'Send email','custom') returning id`
  const [viewerGrant] = await admin`select count(*)::int as count from rbac.role_permissions
    where workspace_id=${workspace.id} and permission_key='project:email_read'`
  assert.equal(viewerGrant.count, 0, "New workspaces seed no Email Read role grants")
  await admin`insert into rbac.role_permissions (workspace_id,role_id,role_kind,permission_key)
    values (${workspace.id},${readRole.id},'custom','project:read'),
      (${workspace.id},${readRole.id},'custom','project:email_read'),
      (${workspace.id},${sendRole.id},'custom','project:read'),
      (${workspace.id},${sendRole.id},'custom','project:email_intake')`
  const [grant] = await admin`insert into rbac.assignments (workspace_id,membership_id,role_id,role_kind,scope_type)
    values (${workspace.id},${reader.id},${readRole.id},'custom','selected'),
      (${workspace.id},${sender.id},${sendRole.id},'custom','all') returning id`
  await admin`insert into rbac.assignment_projects (workspace_id,assignment_id,project_id)
    values (${workspace.id},${grant.id},${project.id})`
  await admin`insert into rbac.assignments (workspace_id,membership_id,role_id,role_kind,scope_type)
    select workspace_id, case kind when 'owner' then ${owner.id}::uuid else ${viewer.id}::uuid end, id, kind, 'all'
    from rbac.roles where workspace_id=${workspace.id} and kind in ('owner','viewer')`

  async function add(target, delivery, status = "complete") {
    const [alias] = await admin`select id from public.project_email_aliases where project_id=${target.id} and is_primary`
    const [email] = await admin`insert into public.inbound_emails
      (workspace_id,project_id,alias_id,provider,delivery_id,status,metadata,raw_object_path,completed_at,received_at)
      values (${target.workspace_id},${target.id},${alias.id},'fixture',${delivery},${status},
        case when ${status} = 'complete' then '{"subject":"100% ready","from":["Alice <alice@example.test>"],"text":"Fixture","html":"<p>Fixture</p>","senderMembershipId":"hidden"}'::jsonb end,
        case when ${status} = 'complete' then 'unused-original-path' end,
        case when ${status} = 'complete' then now() end, '2026-12-22 00:00:00.123456+00')
      returning id`
    return email.id
  }
  const first = await add(project, "one")
  const second = await add(project, "two")
  const pending = await add(project, "pending", "processing")
  const siblingEmail = await add(sibling, "sibling")
  const foreignEmail = await add(unrelated, "foreign")
  const objectPath = `workspaces/${workspace.id}/projects/${project.id}/emails/${first}/attachments/0`
  await admin`insert into public.inbound_email_attachments (email_id,part_index,object_path,content_type,byte_size,file_name)
    values (${first},0,${objectPath},'text/plain',7,'fixture.txt')`

  const scope = { workspaceId: workspace.id, membershipId: reader.id, projectId: project.id }
  const list = (actor = scope, search = "") => repository.list(actor, { search, limit: 51 })
  const emails = await list()
  assert.deepEqual(emails.map(row => row.id), [first, second].sort().reverse())
  const page = await repository.list(scope, { search: "", limit: 1, before: emails[0] })
  assert.deepEqual(page.map(row => row.id), [emails[1].id])
  assert.equal(emails.find(row => row.id === first).attachmentCount, 1)
  assert.equal((await list(scope, "ALICE@EXAMPLE")).length, 2)
  assert.equal((await list(scope, "100%")).length, 2)
  assert.deepEqual(await list(scope, "%_"), [])
  assert.equal(await list({ ...scope, membershipId: sender.id }), null)
  assert.equal(await list({ ...scope, membershipId: viewer.id }), null)
  assert.equal((await list({ ...scope, membershipId: owner.id })).length, 2)
  assert.equal(await list({ ...scope, projectId: sibling.id }), null)
  assert.equal(await list({ ...scope, workspaceId: other.id, projectId: unrelated.id }), null)
  for (const emailId of [siblingEmail, foreignEmail, pending]) assert.equal(await repository.detail(scope, emailId), null)
  const email = await repository.detail(scope, first)
  assert.equal(email.text, "Fixture")
  assert.equal(email.hasHtmlBody, true)
  assert.equal(email.htmlFallback, null)
  assert.equal(email.html, undefined)
  assert.equal(email.senderMembershipId, undefined)
  assert.deepEqual(email.attachments, [{ id: 0, fileName: "fixture.txt", contentType: "text/plain", byteSize: 7 }])
  assert.equal((await repository.attachment(scope, first, 0)).object_path, objectPath)
  assert.equal(await repository.attachment(scope, second, 0), undefined)
  assert.equal(await repository.attachment(scope, first, 1), undefined)
  assert.equal(await repository.attachment({ ...scope, projectId: sibling.id }, first, 0), undefined)
  const search = (membershipId, q, workspaceId = workspace.id) => repository.search({ workspaceId, membershipId }, q)
  await admin`insert into public.users (clerk_user_id, email, first_name, last_name, clerk_updated_at, clerk_event_at)
    values ('user_inbox_reader', 'reader@example.test', 'Avery', 'Fixture', now(), now())`
  assert.deepEqual((await search(reader.id, "100% ready")).map(row => row.id).sort(), [first, second].sort())
  assert.deepEqual((await search(owner.id, "100% ready")).map(row => row.projectId).sort(),
    [project.id, project.id, sibling.id].sort())
  assert.deepEqual(await search(sender.id, "100% ready"), [])
  assert.deepEqual(await search(viewer.id, "fixture.txt"), [])
  assert.deepEqual(await search(reader.id, "100% ready", other.id), null)
  const [file] = await search(reader.id, "fixture.txt")
  assert.deepEqual([file.kind, file.projectId, file.emailId, file.partIndex], ["attachment", project.id, first, 0])
  assert.equal((await search(reader.id, "primary"))[0].kind, "project")
  assert.ok(!(await search(reader.id, "sibling")).length)
  assert.deepEqual((await search(owner.id, "avery")).map(row => [row.kind, row.id]), [["member", reader.id]])
  assert.deepEqual(await search(reader.id, "avery"), [])
  assert.deepEqual((await search(owner.id, "read email")).map(row => [row.kind, row.id]), [["role", readRole.id]])
  assert.deepEqual(await search(reader.id, "read email"), [])
  await admin`update public.inbound_emails set metadata = metadata - 'text' ||
    '{"html":"<head>Hidden header</head><p>Budget &amp; Milestones</p><script>Hidden script</script>"}'::jsonb where id=${first}`
  assert.deepEqual((await search(reader.id, "budget & milestones")).map(row => row.id), [first])
  assert.deepEqual(await search(reader.id, "hidden script"), [])
  const [unscoped] = await core`select rbac.get_project_email(${workspace.id}::uuid,${owner.id}::uuid,
    ${project.id}::uuid,${first}::uuid) as email`
  assert.equal(unscoped.email, null)
  const [unscopedSearch] = await core`select rbac.search_workspace(${workspace.id}::uuid,${owner.id}::uuid,
    '100% ready') as results`
  assert.equal(unscopedSearch.results, null)
  await admin`update public.projects set archived_at=now() where id=${project.id}`
  assert.equal(await list({ ...scope, membershipId: owner.id }), null)
  await admin`update public.projects set archived_at=null where id=${project.id}`
  await admin`delete from rbac.assignment_projects where assignment_id=${grant.id}`
  assert.equal(await repository.detail(scope, first), null)
  assert.deepEqual(await search(reader.id, "100% ready"), [])
  await admin`update public.workspace_memberships set deleted_at=now() where id=${owner.id}`
  assert.equal(await list({ ...scope, membershipId: owner.id }), null)
  assert.equal(await search(owner.id, "100% ready"), null)
  for (const role of ["anon", "authenticated", "service_role", "specai_auth_writer", "specai_ingestion_writer", "specai_core_writer"]) {
    const [grants] = await admin`select
      has_any_column_privilege(${role}, 'public.inbound_emails', 'SELECT') as email,
      has_any_column_privilege(${role}, 'public.inbound_email_attachments', 'SELECT') as attachments,
      has_function_privilege(${role}, 'rbac.list_project_emails(uuid,uuid,uuid,text,timestamptz,uuid,integer)', 'EXECUTE') as list,
      has_function_privilege(${role}, 'rbac.get_project_email(uuid,uuid,uuid,uuid)', 'EXECUTE') as detail,
      has_function_privilege(${role}, 'rbac.get_project_email_attachment(uuid,uuid,uuid,uuid,integer)', 'EXECUTE') as download,
      has_function_privilege(${role}, 'rbac.search_workspace(uuid,uuid,text)', 'EXECUTE') as search`
    const allowed = role === "specai_core_writer"
    assert.deepEqual(grants, { email: false, attachments: false, list: allowed, detail: allowed, download: allowed, search: allowed })
  }
}
