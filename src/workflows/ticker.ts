/**
 * Durable timer (Vercel Workflow). While outreach is active it calls /api/jobs/tick every 2 minutes, which
 * checks the inbox for replies and runs due reminders. GitHub's scheduled workflows proved far too
 * irregular (hours apart) to rely on; they remain only as a backstop that restarts this timer.
 */
import { sleep } from "workflow";

export async function outreachTicker() {
  "use workflow";
  // ~24 hours, then it ends; the cron backstops start a fresh one if work remains.
  for (let i = 0; i < 720; i++) {
    const active = await tick();
    if (!active) return;
    await sleep("2m");
  }
}

async function tick(): Promise<boolean> {
  "use step";
  const base = (process.env.APP_URL ?? "").replace(/\/$/, "");
  const res = await fetch(`${base}/api/jobs/tick`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.CRON_SECRET ?? ""}`, "x-glowleaf-ticker": "1" },
  });
  if (!res.ok) throw new Error(`tick returned HTTP ${res.status}`);
  return ((await res.json()) as { active: number }).active > 0;
}
