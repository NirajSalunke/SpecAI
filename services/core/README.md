# Core projects API

The projects routes require Core's internal key and a Clerk session bearer token. Core forwards the token to Auth, then uses the workspace ID and Clerk user ID returned by Auth. Project responses contain `id`, `name`, `description`, `createdAt` and `updatedAt`. List responses wrap the array in `projects`. Create and detail responses wrap one object in `project`. A valid create returns 201 and a Location header.

## Run alongside Auth

Build from the repository root.

```powershell
pnpm --filter @workspace/db build
pnpm --filter @specai/auth build
pnpm --filter @specai/core build
```

Use the existing `services/auth/.env` for Auth. Set these in `services/core/.env` for a projects-only run.

| Variable | Value |
| --- | --- |
| `PORT` | `3200` |
| `CHANGELOG_NAMESPACE` | `dev` |
| `DATABASE_URL` | Dev transaction-pooler URL for the restricted Core writer login, with TLS |
| `CORE_INTERNAL_API_KEY` | Internal credential sent to Core |
| `AUTH_SERVICE_URL` | `http://127.0.0.1:3100` |
| `AUTH_INTERNAL_API_KEY` | The same value as Auth's `INTERNAL_API_KEY` |

Set the same two Auth-specific variables on the Render Core service before enabling these routes there, using the matching deployed Auth HTTPS origin. Changelog delivery requires its existing complete configuration. For a projects-only local run, load the Core env file directly so the root env does not supply changelog delivery settings.

Start each process from the repository root in its own terminal.

```powershell
node --env-file=services/auth/.env services/auth/dist/index.js
```

```powershell
node --env-file=services/core/.env services/core/dist/index.js
```

## Test with a real development session

1. Sign in to the web app that uses your Clerk dev instance. Choose an active test workspace and complete any session tasks. The browser origin must be present in Auth's `CLERK_AUTHORIZED_PARTIES`.
2. Open DevTools on that web app. In Chromium run `copy(await window.Clerk.session.getToken())` to copy a fresh session token without displaying it. Paste it only into the masked PowerShell prompt below. The session token is short-lived, so run the check promptly.
3. In PowerShell 7, use the script below. It prints status codes only. The read-only check can hydrate Auth's workspace and membership mirrors. Set `$exerciseCreate` to `$true` only when you want to persist one project in the active test workspace.

```powershell
$exerciseCreate = $false
$coreKey = Read-Host 'Local CORE_INTERNAL_API_KEY' -MaskInput
$sessionToken = Read-Host 'Fresh Clerk session token' -MaskInput
Set-Clipboard -Value ''
$headers = @{
  'X-Internal-Key' = $coreKey
  Authorization = 'Bearer ' + $sessionToken
}
$projectsUrl = 'http://127.0.0.1:3200/projects'
try {
  $list = Invoke-WebRequest $projectsUrl -Headers $headers -SkipHttpErrorCheck
  Write-Output ('GET /projects -> ' + [int]$list.StatusCode)
  if ($exerciseCreate -and $list.StatusCode -eq 200) {
    $created = Invoke-WebRequest $projectsUrl -Method Post -Headers $headers -ContentType 'application/json' `
      -Body '{"name":"Workspace smoke test"}' -SkipHttpErrorCheck
    Write-Output ('POST /projects -> ' + [int]$created.StatusCode)
    if ($created.StatusCode -eq 201) {
      $projectId = ($created.Content | ConvertFrom-Json).project.id
      $detail = Invoke-WebRequest "$projectsUrl/$projectId" -Headers $headers -SkipHttpErrorCheck
      Write-Output ('GET /projects/:id -> ' + [int]$detail.StatusCode)
    }
  }
} finally {
  Remove-Variable coreKey, sessionToken, headers -ErrorAction SilentlyContinue
}
```

An admin should see 200, 201 and 200. A member should see 200 on list and 403 on create. With a valid token for a different workspace, requesting the same project ID should return 404. With Auth stopped, Core should return 503 for a request carrying a bearer header.
