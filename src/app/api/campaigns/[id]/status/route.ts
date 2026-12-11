import { after, NextResponse } from "next/server";
import { getSession } from "@/server/auth/session";
import { getDeps } from "@/server/deps";
import { processDueJobs } from "@/server/workflow/processor";

/**
 * Lightweight heartbeat for an open campaign page: one aggregate query returning a change "version".
 * The page only re-renders (router.refresh) when the version changes. Also runs due actions (trigger #4).
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await getSession())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const deps = await getDeps();
  const r = await deps.db.query<{ v: Date | null; open: number; due: number; status: string }>(
    `select (select max(created_at) from workflow_events where campaign_id = $1) as v,
            (select count(*)::int from invitations where campaign_id = $1 and final_status is null) as open,
            (select count(*)::int from workflow_jobs where status = 'PENDING' and run_at <= $2) as due,
            (select status from campaigns where id = $1) as status`,
    [id, deps.now()],
  );
  const row = r.rows[0];
  if (!row?.status) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (row.due > 0 || deps.env.gmailUser) after(() => processDueJobs(deps, { maxJobs: 40 }).catch((e) => console.error("[heartbeat]", e)));
  return NextResponse.json(
    { version: row.v ? new Date(row.v).toISOString() : null, open: row.open, due: row.due, status: row.status },
    { headers: { "cache-control": "no-store" } },
  );
}
