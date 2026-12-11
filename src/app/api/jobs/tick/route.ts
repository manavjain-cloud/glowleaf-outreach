import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getDeps } from "@/server/deps";
import { processDueJobs } from "@/server/workflow/processor";
import { verifyGithubTickToken } from "@/server/auth/github-oidc";
import { activeWork, ensureTicker, releaseTicker, tickerHeartbeat } from "@/server/workflow/ticker";

export const maxDuration = 60;

/** Accepts either `Bearer <CRON_SECRET>` (Vercel cron, manual) or a GitHub Actions OIDC token for this repo. */
async function authorised(req: Request, secret: string | null): Promise<boolean> {
  const header = req.headers.get("authorization") ?? "";
  if (secret) {
    const got = Buffer.from(header);
    const want = Buffer.from(`Bearer ${secret}`);
    if (got.length === want.length && timingSafeEqual(got, want)) return true;
  }
  const oidc = req.headers.get("x-github-oidc") ?? "";
  return oidc.length > 100 ? verifyGithubTickToken(oidc) : false;
}

/** External scheduler entry point (GitHub Actions every 5 min via OIDC; Vercel Hobby cron once a day via CRON_SECRET). */
async function handle(req: Request) {
  const deps = await getDeps();
  if (!(await authorised(req, deps.env.cronSecret))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const fromTicker = req.headers.get("x-glowleaf-ticker") === "1";
    if (fromTicker) await tickerHeartbeat(deps);
    const s = await processDueJobs(deps, { maxJobs: 150, budgetMs: 50_000 });
    if (!fromTicker) await ensureTicker(deps); // cron backstop restarts the timer if it stopped
    const active = await activeWork(deps);
    if (fromTicker && active === 0) await releaseTicker(deps); // the timer ends after this response
    return NextResponse.json({ processed: s.processed, failed: s.failed, deferred: s.deferred, active });
  } catch (e) {
    console.error("[tick]", e);
    return NextResponse.json({ error: "Processing failed" }, { status: 503 });
  }
}
export const GET = handle;
export const POST = handle;
