/**
 * Durable job queue on Postgres (DECISIONS D-T6). Every pending reminder, dispatch and classification
 * is a row; claims use FOR UPDATE SKIP LOCKED so concurrent tick runners never double-process.
 */
import type { Db, Queryable } from "../db/adapter";

export type JobKind = "DISPATCH_EMAIL" | "CLASSIFY_MESSAGE" | "NO_REPLY_CHECK";

export interface JobRow {
  id: string;
  kind: JobKind;
  idempotency_key: string;
  campaign_id: string | null;
  invitation_id: string | null;
  payload: Record<string, unknown>;
  run_at: Date;
  status: string;
  attempts: number;
  max_attempts: number;
  last_error: string | null;
}

export async function enqueueJob(
  q: Queryable,
  j: { kind: JobKind; key: string; campaignId?: string | null; invitationId?: string | null; payload?: Record<string, unknown>; runAt: Date; maxAttempts?: number },
): Promise<string | null> {
  const r = await q.query<{ id: string }>(
    `insert into workflow_jobs (kind, idempotency_key, campaign_id, invitation_id, payload, run_at, max_attempts, created_at, updated_at)
     values ($1,$2,$3,$4,$5,$6,$7,$6,$6)
     on conflict (idempotency_key) do nothing returning id`,
    [j.kind, j.key, j.campaignId ?? null, j.invitationId ?? null, JSON.stringify(j.payload ?? {}), j.runAt, j.maxAttempts ?? 5],
  );
  return r.rows[0]?.id ?? null;
}

export async function cancelPendingJobs(q: Queryable, invitationId: string, kinds: JobKind[], note: string, now: Date): Promise<number> {
  const r = await q.query(
    `update workflow_jobs set status = 'CANCELLED', last_error = $3, finished_at = $4, updated_at = $4
     where invitation_id = $1 and kind = any($2::text[]) and status = 'PENDING'`,
    [invitationId, kinds, note, now],
  );
  return r.rowCount;
}

export async function claimDueJobs(db: Db, now: Date, limit: number): Promise<JobRow[]> {
  const lockUntil = new Date(now.getTime() + 2 * 60_000);
  return db.tx(async (q) => {
    const r = await q.query<JobRow>(
      `update workflow_jobs set status = 'RUNNING', locked_until = $2, attempts = attempts + 1, updated_at = $1
       where id in (
         select id from workflow_jobs
         where (status = 'PENDING' and run_at <= $1) or (status = 'RUNNING' and locked_until < $1)
         order by run_at, created_at
         limit $3
         for update skip locked)
       returning *`,
      [now, lockUntil, limit],
    );
    return r.rows;
  });
}

export async function finishJob(db: Queryable, id: string, status: "DONE" | "SKIPPED" | "FAILED" | "CANCELLED", note: string | null, now: Date) {
  await db.query(
    "update workflow_jobs set status = $2, last_error = $3, locked_until = null, finished_at = $4, updated_at = $4 where id = $1",
    [id, status, note, now],
  );
}

export function backoffMs(attempt: number): number {
  const base = Math.min(30 * 60_000, 15_000 * 2 ** Math.max(0, attempt - 1));
  return Math.round(base * (0.8 + Math.random() * 0.4));
}

/** Reschedules after a transient failure; returns true when the job has now failed permanently. */
export async function retryOrFail(db: Queryable, job: JobRow, error: string, now: Date): Promise<boolean> {
  if (job.attempts >= job.max_attempts) {
    await finishJob(db, job.id, "FAILED", error, now);
    return true;
  }
  await db.query(
    "update workflow_jobs set status = 'PENDING', last_error = $2, locked_until = null, run_at = $3, updated_at = $4 where id = $1",
    [job.id, error.slice(0, 2000), new Date(now.getTime() + backoffMs(job.attempts)), now],
  );
  return false;
}

/** Deferral that does not consume an attempt (e.g. daily send cap reached). */
export async function deferJob(db: Queryable, job: JobRow, runAt: Date, note: string, now: Date) {
  await db.query(
    "update workflow_jobs set status = 'PENDING', attempts = greatest(attempts - 1, 0), last_error = $2, locked_until = null, run_at = $3, updated_at = $4 where id = $1",
    [job.id, note, runAt, now],
  );
}

export class RetryableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RetryableError";
  }
}
