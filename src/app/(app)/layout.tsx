import { after } from "next/server";
import { requireSession } from "@/server/auth/session";
import { loginRequired } from "@/server/auth/mode";
import { getDeps } from "@/server/deps";
import { getOperational } from "@/server/readiness";
import { processDueJobs } from "@/server/workflow/processor";
import { TopNav, type SystemStatus } from "@/components/app/top-nav";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  let status: SystemStatus;
  let pendingEscalations = 0;
  let demo = true;
  try {
    const deps = await getDeps();
    demo = deps.env.demoMode;
    const op = await getOperational(deps);
    pendingEscalations = op.pendingEscalations;
    const problems = [op.overdueJobs ? `${op.overdueJobs} overdue action(s)` : "", op.failedEmails ? `${op.failedEmails} failed email(s)` : ""].filter(Boolean);
    status = problems.length ? { tone: "attention", label: "Attention", detail: problems.join(", ") } : { tone: "ready", label: "System ready", detail: `${op.pendingJobs} scheduled action(s)` };
    // Page views double as a heartbeat for due reminders (free-tier scheduling, DECISIONS D-T6).
    if (op.overdueJobs || op.pendingJobs) after(() => processDueJobs(deps, { maxJobs: 30 }).catch((e) => console.error("[heartbeat]", e)));
  } catch {
    status = { tone: "down", label: "Database offline", detail: "The database is unreachable; no workflow changes can be saved." };
  }
  return (
    <>
      <TopNav email={session.email} status={status} demo={demo} pendingEscalations={pendingEscalations} loginEnabled={loginRequired()} />
      <main className="mx-auto w-full max-w-[1400px] px-4 pb-24 pt-24 sm:px-6">
        {status.tone === "down" && (
          <div className="mb-6 rounded-2xl border border-danger/40 bg-danger/10 p-4 text-sm text-danger" role="alert">
            The database is unreachable. No workflow state can be saved, so nothing will be sent until it is back.
          </div>
        )}
        {children}
      </main>
    </>
  );
}
