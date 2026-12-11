/**
 * Outbox dispatcher. The only code path that hands an email to a transport.
 * Re-checks every guard at send time: suppression, stale reminders, fee ceiling, live-mode gates,
 * placeholder addresses and the daily cap. Never marks an email sent unless the transport accepted it.
 */
import type { Deps } from "../deps-types";
import { isWaiting } from "../domain/types";
import { num } from "../rules/fees";
import { getSettings, type AppSettings } from "../settings/service";
import { recordEvent } from "../audit/log";
import { isPlaceholderEmail } from "../workbook/validate";
import { PermanentSendError } from "./transport";
import { enqueueJob, RetryableError } from "../workflow/jobs";
import { loadCampaign, loadInvitation } from "../workflow/records";
import { gmailConfigured, type EnvConfig } from "../config/env";

export const MAX_SEND_ATTEMPTS = 5;

interface OutboxRow {
  id: string;
  idempotency_key: string;
  mode: "DEMO" | "LIVE";
  kind: string;
  audience: "CREATOR" | "MANAGER";
  campaign_id: string | null;
  invitation_id: string | null;
  to_email: string;
  from_email: string;
  reply_to: string | null;
  subject: string;
  body_text: string;
  headers: Record<string, string>;
  fee_amount: string | null;
  guard_wait_version: number | null;
  expects_reply: boolean;
  status: string;
  attempts: number;
  rfc_message_id: string;
}

export function liveSendGate(env: EnvConfig, s: AppSettings): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (env.demoMode) reasons.push("DEMO_MODE is on");
  if (!env.liveEmailEnabled) reasons.push("LIVE_EMAIL_ENABLED is not true");
  if (!s.liveSending.enabled) reasons.push("Live sending is switched off in Settings");
  if (!gmailConfigured(env)) {
    if (!env.resendApiKey) reasons.push("No email account: set GMAIL_USER and GMAIL_APP_PASSWORD (or RESEND_API_KEY)");
    if (!s.sender.fromEmail) reasons.push("Sender address is not configured");
    if (!s.sender.inboundDomain) reasons.push("Inbound reply domain is not configured");
  }
  if (!s.feeCurrency) reasons.push("Fee currency is not configured");
  return { ok: reasons.length === 0, reasons };
}

export type DispatchOutcome =
  | { status: "SENT"; providerId: string; affectedCampaigns: string[] }
  | { status: "SKIPPED"; reason: string }
  | { status: "DEFER"; runAt: Date; reason: string }
  | { status: "FAILED"; reason: string };

export async function dispatchEmail(deps: Deps, outboxId: string): Promise<DispatchOutcome> {
  const { db, env } = deps;
  const now = deps.now();

  // Phase 1 — claim + guards (short transaction).
  const claim = await db.tx(async (q) => {
    const row = (await q.query<OutboxRow>("select * from email_outbox where id = $1 for update", [outboxId])).rows[0];
    if (!row) return { done: { status: "SKIPPED", reason: "Outbox row not found" } as DispatchOutcome };
    if (row.status !== "PENDING" && row.status !== "SENDING") return { done: { status: "SKIPPED", reason: `Already ${row.status}` } as DispatchOutcome };
    const settings = await getSettings(q, env);
    const block = async (status: "SUPPRESSED" | "CANCELLED" | "BLOCKED", reason: string, markError: boolean) => {
      await q.query("update email_outbox set status = $2, last_error = $3, updated_at = $4 where id = $1", [row.id, status, reason, now]);
      if (markError && row.invitation_id) {
        await q.query("update invitations set has_dispatch_error = true, last_error = $2, updated_at = $3 where id = $1", [row.invitation_id, reason, now]);
      }
      await recordEvent(q, { campaignId: row.campaign_id, invitationId: row.invitation_id, type: `EMAIL_${status}`, details: { outboxId: row.id, kind: row.kind, reason }, at: now });
      return { done: { status: status === "BLOCKED" ? "FAILED" : "SKIPPED", reason } as DispatchOutcome };
    };

    if (row.audience === "CREATOR") {
      const sup = await q.query("select 1 from creator_suppressions where email = $1", [row.to_email.toLowerCase()]);
      if (sup.rows.length) return block("SUPPRESSED", "Recipient is on the suppression list", false);
    }
    if (row.invitation_id) {
      const inv = await loadInvitation(q, row.invitation_id);
      if (!inv) return block("CANCELLED", "Invitation no longer exists", false);
      if (row.fee_amount !== null && num(row.fee_amount) > inv.maxFee) return block("BLOCKED", "Fee exceeds approved maximum", true);
      if (row.expects_reply && (!isWaiting(inv.status) || inv.waitVersion !== row.guard_wait_version)) {
        return block("CANCELLED", "Superseded: the invitation moved on before this email was sent", false);
      }
    }
    if (row.mode === "LIVE") {
      const gate = liveSendGate(env, settings);
      if (!gate.ok) return block("BLOCKED", `Live sending not allowed: ${gate.reasons.join("; ")}`, true);
      if (isPlaceholderEmail(row.to_email)) return block("BLOCKED", `Refusing to send to placeholder address ${row.to_email}`, true);
      const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      const used = await q.query<{ n: number }>(
        `select (select count(*) from email_outbox where mode = 'LIVE' and status = 'SENT' and sent_at >= $1)
              + (select count(*) from email_messages where mode = 'LIVE' and direction = 'INBOUND' and created_at >= $1) as n`,
        [dayStart],
      );
      if (Number(used.rows[0].n) >= settings.dailySendCap) {
        const runAt = new Date(dayStart.getTime() + 86_400_000 + 5 * 60_000);
        await q.query("update email_outbox set last_error = $2, updated_at = $3 where id = $1", [row.id, `Daily send cap (${settings.dailySendCap}) reached; deferred`, now]);
        return { done: { status: "DEFER", runAt, reason: "Daily send cap reached" } as DispatchOutcome };
      }
    }
    await q.query("update email_outbox set status = 'SENDING', attempts = attempts + 1, updated_at = $2 where id = $1", [row.id, now]);
    return { row: { ...row, attempts: row.attempts + 1 } };
  });
  if ("done" in claim) return claim.done!;
  const row = claim.row!;

  // Phase 2 — network call (outside any transaction).
  const transport = row.mode === "DEMO" ? deps.transports.DEMO : deps.transports.LIVE;
  if (!transport) return markFailed(deps, row, "No live transport configured");
  let providerId: string;
  try {
    ({ providerId } = await transport.send({
      from: row.from_email, to: row.to_email, replyTo: row.reply_to, subject: row.subject, text: row.body_text,
      headers: row.headers ?? {}, idempotencyKey: row.idempotency_key, messageId: row.rfc_message_id,
    }));
  } catch (err) {
    const msg = (err as Error).message ?? String(err);
    if (err instanceof PermanentSendError || row.attempts >= MAX_SEND_ATTEMPTS) return markFailed(deps, row, msg);
    await db.query("update email_outbox set status = 'PENDING', last_error = $2, updated_at = $3 where id = $1", [row.id, msg.slice(0, 2000), deps.now()]);
    throw new RetryableError(`Send attempt ${row.attempts} failed: ${msg}`);
  }

  // Phase 3 — record success and run post-send hooks atomically.
  const affected = await db.tx(async (q) => {
    const at = deps.now();
    const affectedCampaigns: string[] = [];
    await q.query("update email_outbox set status = 'SENT', provider_id = $2, sent_at = $3, last_error = null, updated_at = $3 where id = $1", [row.id, providerId, at]);
    await q.query(
      `insert into email_messages (direction, kind, mode, simulated, campaign_id, invitation_id, outbox_id, from_email, to_email, subject, body_text,
          rfc_message_id, in_reply_to, references_header, provider_id, created_at)
       values ('OUTBOUND',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [
        row.kind, row.mode, transport.name === "simulated", row.campaign_id, row.invitation_id, row.id, row.from_email, row.to_email,
        row.subject, row.body_text, row.rfc_message_id, row.headers?.["In-Reply-To"] ?? null, row.headers?.["References"] ?? null, providerId, at,
      ],
    );
    await recordEvent(q, { campaignId: row.campaign_id, invitationId: row.invitation_id, type: "EMAIL_SENT", details: { outboxId: row.id, kind: row.kind, to: row.to_email, simulated: transport.name === "simulated" }, at });

    if (row.invitation_id) {
      const inv = await loadInvitation(q, row.invitation_id, true);
      if (inv) {
        await q.query(
          `update email_threads set root_message_id = coalesce(root_message_id, $2),
             references_chain = trim(both ' ' from references_chain || ' ' || $2) where invitation_id = $1`,
          [inv.id, row.rfc_message_id],
        );
        if (row.audience === "CREATOR") {
          await q.query("update invitations set has_dispatch_error = false, last_error = null where id = $1 and has_dispatch_error", [inv.id]);
        }
        // Start the silence timer once a reply-expecting email has actually gone out.
        if (row.expects_reply && isWaiting(inv.status) && inv.waitVersion === row.guard_wait_version) {
          const campaign = await loadCampaign(q, inv.campaignId);
          if (campaign) {
            const minutes = inv.reminderCount === 0 ? campaign.initialWaitMinutes : campaign.postReminderWaitMinutes;
            await q.query(
              "update invitations set status = case when status = 'INVITED' then 'AWAITING_REPLY' else status end, awaiting_since = $2, updated_at = $2 where id = $1",
              [inv.id, at],
            );
            if (inv.status === "INVITED") {
              await recordEvent(q, { campaignId: inv.campaignId, invitationId: inv.id, type: "STATUS", fromStatus: "INVITED", toStatus: "AWAITING_REPLY", at });
            }
            await enqueueJob(q, {
              kind: "NO_REPLY_CHECK", key: `noreply:${inv.id}:${inv.waitVersion}`, campaignId: inv.campaignId, invitationId: inv.id,
              payload: { waitVersion: inv.waitVersion }, runAt: new Date(at.getTime() + minutes * 60_000),
            });
          }
        }
        // The escalation is final for the AI workflow only once the manager has actually been told.
        if (row.kind === "ESCALATION") {
          await q.query("update manager_escalations set notified_at = $2 where outbox_id = $1", [row.id, at]);
          if (inv.status === "ESCALATION_PENDING") {
            const reasons = (await q.query<{ reasons: string[] }>("select reasons from manager_escalations where outbox_id = $1", [row.id])).rows[0]?.reasons ?? [];
            await q.query(
              `update invitations set status = 'ESCALATED', final_status = 'ESCALATED', final_reason = $2, finalized_at = $3, updated_at = $3
               where id = $1 and status = 'ESCALATION_PENDING'`,
              [inv.id, reasons.join(","), at],
            );
            await recordEvent(q, { campaignId: inv.campaignId, invitationId: inv.id, type: "STATUS", fromStatus: "ESCALATION_PENDING", toStatus: "ESCALATED", details: { reasons }, at });
            affectedCampaigns.push(inv.campaignId);
          }
        }
      }
    }
    if (row.kind === "SUMMARY" && row.campaign_id) {
      await q.query("update campaign_summaries set sent_at = $2 where outbox_id = $1", [row.id, at]);
      const pending = await q.query<{ n: number }>("select count(*)::int as n from campaign_summaries where campaign_id = $1 and sent_at is null", [row.campaign_id]);
      if (Number(pending.rows[0].n) === 0) {
        await q.query("update campaigns set status = 'COMPLETED', completed_at = $2 where id = $1 and status = 'RUNNING'", [row.campaign_id, at]);
        await recordEvent(q, { campaignId: row.campaign_id, type: "CAMPAIGN_COMPLETED", details: { summary: true }, at });
      }
    }
    return affectedCampaigns;
  });
  return { status: "SENT", providerId, affectedCampaigns: affected };
}

async function markFailed(deps: Deps, row: OutboxRow, reason: string): Promise<DispatchOutcome> {
  const now = deps.now();
  await deps.db.tx(async (q) => {
    await q.query("update email_outbox set status = 'FAILED', last_error = $2, updated_at = $3 where id = $1", [row.id, reason.slice(0, 2000), now]);
    if (row.invitation_id) {
      await q.query("update invitations set has_dispatch_error = true, last_error = $2, updated_at = $3 where id = $1", [row.invitation_id, `Email "${row.subject}" failed: ${reason}`.slice(0, 2000), now]);
    }
    await recordEvent(q, { campaignId: row.campaign_id, invitationId: row.invitation_id, type: "EMAIL_FAILED", details: { outboxId: row.id, kind: row.kind, reason, attempts: row.attempts }, at: now });
  });
  return { status: "FAILED", reason };
}

/** Manager-triggered safe retry of a FAILED or BLOCKED email (same idempotency key → no duplicate delivery). */
export async function retryOutbox(deps: Deps, outboxId: string, actor: string): Promise<void> {
  const now = deps.now();
  await deps.db.tx(async (q) => {
    const r = await q.query<{ id: string; status: string; campaign_id: string | null; invitation_id: string | null }>(
      "select id, status, campaign_id, invitation_id from email_outbox where id = $1 for update",
      [outboxId],
    );
    const row = r.rows[0];
    if (!row || !["FAILED", "BLOCKED"].includes(row.status)) throw new Error("Only failed or blocked emails can be retried.");
    await q.query("update email_outbox set status = 'PENDING', attempts = 0, last_error = null, updated_at = $2 where id = $1", [outboxId, now]);
    await enqueueJob(q, {
      kind: "DISPATCH_EMAIL", key: `dispatch:${outboxId}:retry:${now.getTime()}`, campaignId: row.campaign_id, invitationId: row.invitation_id,
      payload: { outboxId }, runAt: now, maxAttempts: 8,
    });
    await recordEvent(q, { campaignId: row.campaign_id, invitationId: row.invitation_id, type: "EMAIL_RETRY_REQUESTED", actor, details: { outboxId }, at: now });
  });
}
