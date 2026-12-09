import { Receiver } from "@upstash/qstash"
import { z } from "zod"

type ProviderSettings = {
  qstashUrl: string
  token: string
  currentSigningKey: string
  nextSigningKey: string
  workerUrl: string
  revalidateUrl: string
  revalidateSecret: string
}

const receipt = z.object({ messageId: z.string().min(1) })
const revalidated = z.object({ revalidated: z.literal(true) })

export function createChangelogProviders(settings: ProviderSettings, request = fetch) {
  const receiver = new Receiver({
    currentSigningKey: settings.currentSigningKey, nextSigningKey: settings.nextSigningKey,
    devMode: false,
  })
  return {
    verifyWorker: (signature: string, body: string) =>
      receiver.verify({ signature, body, url: settings.workerUrl }),
    async enqueue(deliveryId: string) {
      const response = await request(`${settings.qstashUrl}/v2/publish/${settings.workerUrl}`, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
        headers: {
          Authorization: `Bearer ${settings.token}`,
          "Content-Type": "application/json",
          "Upstash-Retries": "2",
          "Upstash-Timeout": "90s",
        },
        body: JSON.stringify({ deliveryId }),
      })
      if (!response.ok || !receipt.safeParse(await response.json()).success) throw new Error("QUEUE_UNAVAILABLE")
    },
    async revalidate() {
      const response = await request(settings.revalidateUrl, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(4000),
        headers: { Authorization: `Bearer ${settings.revalidateSecret}` },
      })
      if (!response.ok || !revalidated.safeParse(await response.json()).success) {
        throw new Error("REVALIDATION_UNAVAILABLE")
      }
    },
  }
}
