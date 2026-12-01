/**
 * Resend webhook processing: signature verification on the raw body (svix), event de-duplication,
 * inbound retrieval through the Receiving API, and delivery-status tracking.
 */
import { Webhook } from "svix";
import type { Deps } from "../deps-types";
import { recordEvent } from "../audit/log";
import { escalateDeliveryFailure } from "../escalations/service";
import { ingestInbound, bareAddress } from "../workflow/inbound";
import { suppressEmailAddress } from "../workflow/apply";

export class WebhookAuthError extends Error {}

export function verifyResendSignature(rawBody: string, headers: Headers, secret: string | null): unknown {
  if (!secret) throw new WebhookAuthError("RESEND_WEBHOOK_SECRET is not configured");
  const id = headers.get("svix-id");
  const timestamp = headers.get("svix-timestamp");
  const signature = headers.get("svix-signature");
  if (!id || !timestamp || !signature) throw new WebhookAuthError("Missing signature headers");
  try {
    // svix checks the HMAC over `${id}.${timestamp}.${body}` and rejects timestamps outside ±5 minutes (replay protection).
    new Webhook(secret).verify(rawBody, { "svix-id": id, "svix-timestamp": timestamp, "svix-signature": signature });
  } catch {
    throw new WebhookAuthError("Invalid webhook signature");
  }
  // Only parsed after the signature over the exact raw bytes has been verified.
  try {
    return JSON.parse(rawBody) as unknown;
  } catch {
    throw new WebhookAuthError("Webhook body is not valid JSON");
  }
}

interface ReceivedEmail {
  id: string;
  from: string;
  to: string[] | string;
  cc?: string[] | null;
  subject?: string | null;
  text?: string | null;
  html?: string | null;
  message_id?: string | null;
  headers?: Record<string, string | string[]> | null;
  authentication?: { spf?: string; dkim?: string; dmarc?: string } | null;
}

export type ReceivedEmailFetcher = (emailId: string) => Promise<ReceivedEmail>;

export function resendReceivedFetcher(apiKey: string, fetchImpl: typeof fetch = fetch): ReceivedEmailFetcher {
  return async (emailId) => {
    const res = await fetchImpl(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`, {
      headers: { authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Resend receiving API returned HTTP ${res.status}`);
    return (await res.json()) as ReceivedEmail;
  };
}

function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h\d)>/gi, "\n")
    .replace(/<blockquote[\s\S]*?<\/blockquote>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
}

function header(h: ReceivedEmail["headers"], name: string): string | null {
  if (!h) return null;
  const key = Object.keys(h).find((k) => k.toLowerCase() === name.toLowerCase());
  if (!key) return null;
  const v = h[key];
  return Array.isArray(v) ? v.join(" ") : v;
}

export interface WebhookOutcome {
  status: "PROCESSED" | "DUPLICATE" | "IGNORED";
  note: string;
}

export async function processResendEvent(deps: Deps, eventId: string, event: { type?: string; data?: Record<string, unknown> }, fetchReceived: ReceivedEmailFetcher | null): Promise<WebhookOutcome> {
  const type = String(event.type ?? "unknown");
  const now = deps.now();
  const existing = (await deps.db.query<{ status: string }>("select status from webhook_events where id = $1", [eventId])).rows[0];
  if (existing && existing.status !== "FAILED") return { status: "DUPLICATE", note: `already ${existing.status}` };
  if (!existing) {
    await deps.db.query("insert into webhook_events (id, type, payload, received_at) values ($1,$2,$3,$4) on conflict (id) do nothing", [eventId, type, JSON.stringify(event), now]);
  }
  const finish = async (status: "PROCESSED" | "IGNORED", note: string): Promise<WebhookOutcome> => {
    await deps.db.query("update webhook_events set status = $2, note = $3, processed_at = $4 where id = $1", [eventId, status, note, deps.now()]);
    return { status, note };
  };
  try {
    const data = event.data ?? {};
    if (type === "email.received") {
      if (!fetchReceived) throw new Error("Cannot retrieve inbound email: RESEND_API_KEY missing");
      const full = await fetchReceived(String(data.email_id));
      const text = (full.text && full.text.trim()) || (full.html ? htmlToText(full.html) : "");
      const to = Array.isArray(full.to) ? full.to : [full.to];
      const r = await ingestInbound(deps, {
        providerId: `resend_${full.id ?? data.email_id}`, mode: "LIVE", simulated: false, from: String(full.from ?? data.from ?? ""),
        to: to.concat(((data.received_for as string[]) ?? [])), cc: full.cc ?? [], subject: String(full.subject ?? data.subject ?? ""), text,
        rfcMessageId: full.message_id ?? (data.message_id as string) ?? null, inReplyTo: header(full.headers, "in-reply-to"),
        references: header(full.headers, "references"), authentication: full.authentication ?? null,
      });
      return finish("PROCESSED", `inbound ${r.status}`);
    }
    if (type === "email.delivered" || type === "email.delivery_delayed" || type === "email.opened" || type === "email.clicked") {
      await deps.db.query("update email_outbox set delivery_status = $2, updated_at = $3 where provider_id = $1", [data.email_id, type.replace("email.", ""), now]);
      return finish("PROCESSED", type);
    }
    if (type === "email.bounced") {
      await deps.db.query("update email_outbox set delivery_status = 'bounced', updated_at = $2 where provider_id = $1", [data.email_id, now]);
      await escalateDeliveryFailure(deps, String(data.email_id), String((data.bounce as { message?: string })?.message ?? "bounced"));
      return finish("PROCESSED", "bounce escalated");
    }
    if (type === "email.complained") {
      await deps.db.query("update email_outbox set delivery_status = 'complained', updated_at = $2 where provider_id = $1", [data.email_id, now]);
      const to = (Array.isArray(data.to) ? data.to[0] : data.to) as string | undefined;
      if (to) {
        await deps.db.tx((q) => suppressEmailAddress(q, deps, bareAddress(to), { reason: "SPAM_COMPLAINT", sourceInvitationId: null, sourceMessageId: null, actor: "resend-webhook" }, { escalationId: null, outboxIds: [], affectedCampaigns: [] }));
      }
      return finish("PROCESSED", "complaint → suppression");
    }
    return finish("IGNORED", `unhandled type ${type}`);
  } catch (err) {
    const msg = (err as Error).message;
    await deps.db.query("update webhook_events set status = 'FAILED', note = $2 where id = $1", [eventId, msg.slice(0, 1000)]);
    await recordEvent(deps.db, { type: "WEBHOOK_FAILED", details: { eventId, type, error: msg }, at: now });
    throw err;
  }
}
