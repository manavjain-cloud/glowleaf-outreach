import { randomUUID } from "node:crypto";
import type { Queryable } from "../db/adapter";
import type { CampaignMode, EmailKind } from "../domain/types";
import type { AppSettings } from "../settings/service";
import { enqueueJob } from "../workflow/jobs";

export const DEMO_FROM_EMAIL = "outreach@demo.glowleaf.invalid";
export const DEMO_INBOUND_DOMAIN = "inbound.demo.glowleaf.invalid";

export function senderAddress(settings: AppSettings): string {
  const email = settings.sender.fromEmail ?? DEMO_FROM_EMAIL;
  const name = settings.sender.fromName.replace(/["<>\r\n]/g, "").trim() || "Glowleaf Team";
  return `${name} <${email}>`;
}

export function replyAddress(token: string, settings: AppSettings): string {
  const mailbox = settings.sender.replyMailbox;
  if (mailbox) {
    const [local, domain] = mailbox.split("@");
    return `${local}+r.${token}@${domain}`;
  }
  return `reply+${token}@${settings.sender.inboundDomain ?? DEMO_INBOUND_DOMAIN}`;
}

export function newRfcMessageId(settings: AppSettings): string {
  const domain = (settings.sender.fromEmail ?? DEMO_FROM_EMAIL).split("@")[1] ?? "glowleaf.invalid";
  return `<${randomUUID()}@${domain}>`;
}

export interface EnqueueEmailInput {
  key: string;
  mode: CampaignMode;
  kind: EmailKind;
  audience: "CREATOR" | "MANAGER";
  campaignId: string | null;
  invitationId: string | null;
  to: string;
  from: string;
  replyTo: string | null;
  subject: string;
  text: string;
  headers?: Record<string, string>;
  feeAmount?: number | null;
  guardWaitVersion?: number | null;
  expectsReply?: boolean;
  rfcMessageId: string;
  runAt: Date;
}

/**
 * Transactional outbox: called inside the same transaction as the state change that causes the email.
 * Returns the outbox id, or null if an email with this idempotency key already exists.
 */
export async function enqueueEmail(q: Queryable, e: EnqueueEmailInput): Promise<string | null> {
  const r = await q.query<{ id: string }>(
    `insert into email_outbox (idempotency_key, mode, kind, audience, campaign_id, invitation_id, to_email, from_email, reply_to,
        subject, body_text, headers, fee_amount, guard_wait_version, expects_reply, rfc_message_id, created_at, updated_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$17)
     on conflict (idempotency_key) do nothing returning id`,
    [
      e.key, e.mode, e.kind, e.audience, e.campaignId, e.invitationId, e.to.toLowerCase(), e.from, e.replyTo,
      e.subject, e.text, JSON.stringify(e.headers ?? {}), e.feeAmount ?? null, e.guardWaitVersion ?? null,
      e.expectsReply ?? false, e.rfcMessageId, e.runAt,
    ],
  );
  const id = r.rows[0]?.id ?? null;
  if (id) {
    await enqueueJob(q, {
      kind: "DISPATCH_EMAIL",
      key: `dispatch:${id}`,
      campaignId: e.campaignId,
      invitationId: e.invitationId,
      payload: { outboxId: id },
      runAt: e.runAt,
      maxAttempts: 8,
    });
  }
  return id;
}
