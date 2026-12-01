import { after, NextResponse } from "next/server";
import { getDeps } from "@/server/deps";
import { processResendEvent, resendReceivedFetcher, verifyResendSignature, WebhookAuthError } from "@/server/email/webhook";
import { processDueJobs } from "@/server/workflow/processor";

export const maxDuration = 60;

/** Resend → Glowleaf. Signature verified on the exact raw body before anything is parsed or stored. */
export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > 1_000_000) return NextResponse.json({ error: "Payload too large" }, { status: 413 });
  const deps = await getDeps();
  let event: { type?: string; data?: Record<string, unknown> };
  try {
    event = verifyResendSignature(raw, req.headers, deps.env.resendWebhookSecret) as typeof event;
  } catch (e) {
    const status = e instanceof WebhookAuthError ? 401 : 400;
    return NextResponse.json({ error: (e as Error).message }, { status });
  }
  const eventId = req.headers.get("svix-id")!;
  try {
    const fetcher = deps.env.resendApiKey ? resendReceivedFetcher(deps.env.resendApiKey) : null;
    const outcome = await processResendEvent(deps, eventId, event, fetcher);
    after(() => processDueJobs(deps).catch((err) => console.error("[webhook] processing", err)));
    return NextResponse.json(outcome);
  } catch (e) {
    console.error("[webhook]", e);
    // 5xx → Resend retries; the FAILED webhook_events row allows the retry to be reprocessed.
    return NextResponse.json({ error: "Processing failed; will retry" }, { status: 500 });
  }
}
