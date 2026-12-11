/**
 * Due-action processor. Triggered by: after() at the end of requests, GitHub Actions (5 min),
 * the Vercel daily cron, the dashboard heartbeat, and the manual "Process due actions" button.
 */
import type { Deps } from "../deps-types";
import { recordEvent } from "../audit/log";
import { decideSilence } from "../rules/engine";
import { getSettings } from "../settings/service";
import { dispatchEmail } from "../email/dispatch";
import { pollGmail } from "../email/gmail-inbound";
import { applyDecision } from "./apply";
import { handleClassifyMessage, onClassifyFailedPermanently } from "./inbound";
import { claimDueJobs, deferJob, finishJob, retryOrFail, RetryableError, type JobRow } from "./jobs";
import { loadCampaign, loadInvitation, toNegotiationState } from "./records";
import { maybeQueueSummaries } from "./summaries";

export async function handleNoReplyCheck(deps: Deps, job: JobRow): Promise<string> {
  const waitVersion = Number(job.payload.waitVersion);
  const affected = await deps.db.tx(async (q) => {
    const inv = await loadInvitation(q, job.invitation_id!, true);
    if (!inv) return { note: "invitation missing", campaigns: [] as string[] };
    if (inv.waitVersion !== waitVersion) return { note: "superseded (creator replied or state changed)", campaigns: [] };
    const decision = decideSilence(toNegotiationState(inv));
    if (!decision) return { note: `not waiting (${inv.status})`, campaigns: [] };
    const campaign = (await loadCampaign(q, inv.campaignId))!;
    const settings = await getSettings(q, deps.env);
    const res = await applyDecision(q, deps, inv, campaign, settings, decision, {
      trigger: "SILENCE", actor: "scheduler", idemBase: `silence:${inv.id}:${waitVersion}`,
    });
    return { note: decision.ruleId, campaigns: res.affectedCampaigns };
  });
  for (const c of new Set(affected.campaigns)) await maybeQueueSummaries(deps, c);
  return affected.note;
}

type Outcome = { kind: "done"; note: string } | { kind: "defer"; runAt: Date; note: string };

async function runJob(deps: Deps, job: JobRow): Promise<Outcome> {
  switch (job.kind) {
    case "DISPATCH_EMAIL": {
      const r = await dispatchEmail(deps, String(job.payload.outboxId));
      if (r.status === "DEFER") return { kind: "defer", runAt: r.runAt, note: r.reason };
      if (r.status === "SENT") for (const c of new Set(r.affectedCampaigns)) await maybeQueueSummaries(deps, c);
      return { kind: "done", note: r.status === "SENT" ? "sent" : `${r.status}: ${r.reason}` };
    }
    case "CLASSIFY_MESSAGE":
      return { kind: "done", note: await handleClassifyMessage(deps, job) };
    case "NO_REPLY_CHECK":
      return { kind: "done", note: await handleNoReplyCheck(deps, job) };
  }
}

async function onFinalFailure(deps: Deps, job: JobRow, error: string) {
  const now = deps.now();
  try {
    if (job.kind === "CLASSIFY_MESSAGE") await onClassifyFailedPermanently(deps, job, error);
    else if (job.kind === "DISPATCH_EMAIL") {
      await deps.db.query("update email_outbox set status = 'FAILED', last_error = $2, updated_at = $3 where id = $1 and status in ('PENDING','SENDING')", [job.payload.outboxId, error, now]);
      if (job.invitation_id) await deps.db.query("update invitations set has_dispatch_error = true, last_error = $2 where id = $1", [job.invitation_id, error.slice(0, 2000)]);
    } else if (job.invitation_id) {
      await deps.db.query("update invitations set last_error = $2 where id = $1", [job.invitation_id, `Scheduled check failed: ${error}`.slice(0, 2000)]);
    }
    await recordEvent(deps.db, { campaignId: job.campaign_id, invitationId: job.invitation_id, type: "JOB_FAILED", details: { kind: job.kind, error }, at: now });
  } catch (e) {
    console.error("[processor] final-failure hook error", e);
  }
}

let inProcess: Promise<ProcessSummary> | null = null;

export interface ProcessSummary {
  processed: number;
  failed: number;
  deferred: number;
  notes: { kind: string; note: string }[];
}

/** Processes due jobs until none are due, `maxJobs` is reached or the time budget runs out. */
export function processDueJobs(deps: Deps, opts: { maxJobs?: number; budgetMs?: number } = {}): Promise<ProcessSummary> {
  // One in-flight run per process; other processes are kept safe by SKIP LOCKED.
  if (inProcess) return inProcess;
  inProcess = (async () => {
    const maxJobs = opts.maxJobs ?? 100;
    const deadline = Date.now() + (opts.budgetMs ?? 25_000);
    const summary: ProcessSummary = { processed: 0, failed: 0, deferred: 0, notes: [] };
    // Pick up new replies first, so a reply that has arrived always beats a due reminder.
    await pollGmail(deps).catch((e) => console.error("[gmail] inbox check failed:", (e as Error).message));
    while (summary.processed + summary.failed < maxJobs && Date.now() < deadline) {
      const jobs = await claimDueJobs(deps.db, deps.now(), Math.min(5, maxJobs - summary.processed - summary.failed));
      if (!jobs.length) break;
      for (const job of jobs) {
        try {
          const out = await runJob(deps, job);
          if (out.kind === "defer") {
            await deferJob(deps.db, job, out.runAt, out.note, deps.now());
            summary.deferred++;
          } else {
            await finishJob(deps.db, job.id, "DONE", out.note, deps.now());
            summary.processed++;
          }
          summary.notes.push({ kind: job.kind, note: out.note });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (!(err instanceof RetryableError)) console.error(`[processor] ${job.kind} ${job.id} failed:`, err);
          const permanent = await retryOrFail(deps.db, job, msg, deps.now());
          if (permanent) await onFinalFailure(deps, job, msg);
          summary.failed++;
          summary.notes.push({ kind: job.kind, note: `error: ${msg}` });
        }
      }
    }
    return summary;
  })().finally(() => {
    inProcess = null;
  });
  return inProcess;
}

/** Drains everything currently due (tests and demo fast-forward). */
export async function drainJobs(deps: Deps, rounds = 20): Promise<ProcessSummary> {
  const total: ProcessSummary = { processed: 0, failed: 0, deferred: 0, notes: [] };
  for (let i = 0; i < rounds; i++) {
    const s = await processDueJobs(deps, { maxJobs: 200 });
    total.processed += s.processed;
    total.failed += s.failed;
    total.deferred += s.deferred;
    total.notes.push(...s.notes);
    if (s.processed + s.failed === 0) break;
  }
  return total;
}
