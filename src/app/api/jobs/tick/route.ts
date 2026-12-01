import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getDeps } from "@/server/deps";
import { processDueJobs } from "@/server/workflow/processor";

export const maxDuration = 60;

function authorised(req: Request, secret: string | null): boolean {
  if (!secret) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** External scheduler entry point (GitHub Actions every 5 min; Vercel Hobby cron once a day). */
async function handle(req: Request) {
  const deps = await getDeps();
  if (!authorised(req, deps.env.cronSecret)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const s = await processDueJobs(deps, { maxJobs: 150, budgetMs: 50_000 });
    return NextResponse.json({ processed: s.processed, failed: s.failed, deferred: s.deferred });
  } catch (e) {
    console.error("[tick]", e);
    return NextResponse.json({ error: "Processing failed" }, { status: 503 });
  }
}
export const GET = handle;
export const POST = handle;
