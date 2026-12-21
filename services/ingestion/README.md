# Ingestion service

The initial service exposes `GET /health`. It returns HTTP 200 and `{"status":"ok"}` when the process can serve requests. The scaffold starts without credentials.

## Local check

From the repository root, run the shared dev command.

```sh
pnpm install --frozen-lockfile
pnpm run dev
```

Open `http://localhost:3300/health`. To change the local port, set `PORT_INGESTION` in the root `.env`. Use `pnpm run dev --filter=@specai/ingestion` to start only ingestion. Both commands build the service and logger before startup.

## First Render deployment

After the scaffold is available on GitHub, connect `NirajSalunke/SpecAI` to a free Render Node Web Service. Use the branch containing the reviewed scaffold and these settings. [Render Web Services](https://render.com/docs/web-services)

| Setting | Value |
| --- | --- |
| Root Directory | Repository root (leave blank) |
| Build Command | `corepack pnpm install --frozen-lockfile --prod=false && corepack pnpm --filter @specai/ingestion... build` |
| Start Command | `node services/ingestion/dist/index.js` |
| Health Check Path | `/health` |
| Auto-Deploy | Off |
| Environment | `NODE_VERSION=24.19.0`, `LOG_ENV=preview` for the initial deployment |

The service listens on `0.0.0.0` and uses Render's injected `PORT`. After the first deployment, check that the service URL plus `/health` returns HTTP 200 and `{"status":"ok"}`. [Render monorepo setup](https://render.com/docs/monorepo-support) · [Render health checks](https://render.com/docs/health-checks)
