import express from "express"
import { createLogger, type Logger } from "@workspace/logger"
import { requestLogging } from "@workspace/logger/express"

export function createApp(
  logger: Logger = createLogger({ service: "ingestion" })
): express.Express {
  const app = express()
  app.disable("x-powered-by")
  app.use(requestLogging(logger))
  app.get("/health", (_req, res) => {
    res.json({ status: "ok" })
  })
  return app
}
