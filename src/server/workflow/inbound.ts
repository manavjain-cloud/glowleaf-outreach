/**
 * Inbound creator replies: routing, storage, de-duplication and classification → rules → action.
 * Identification order (D-T8): per-invitation reply token → References/In-Reply-To matched to our own
 * stored outbound Message-IDs. The sender must be the invitation's creator. Body/subject IDs alone are never trusted.
 */
import type { Deps } from "../deps-types";
import type { CampaignMode } from "../domain/types";
import { recordEvent } from "../audit/log";
import { sanitizeClassification, type Classification } from "../ai/schema";
import type { ClassifyContext } from "../ai/classifier";
import { decideReply } from "../rules/engine";
import { detectOptOut, stripQuotedReply } from "../rules/optout";
import { formatFee } from "../rules/fees";
import { getSettings } from "../settings/service";
import { applyDecision, suppressEmailAddress, type ApplyResult } from "./apply";
import { cancelPendingJobs, enqueueJob, RetryableError, type JobRow } from "./jobs";
import { loadCampaign, loadInvitation, mapInvitation, type InvitationRecord } from "./records";
import { maybeQueueSummaries } from "./summaries";

export interface InboundEmail {
  providerId: string;
  mode: CampaignMode;
  simulated: boolean;
  from: string;
  to: string[];
  cc?: string[];
  subject: string;
  text: string;
  rfcMessageId: string | null;
  inReplyTo: string | null;
  references: string | null;
  /** SPF/DKIM/DMARC results when the provider supplies them. */
  authentication?: { spf?: string; dkim?: string; dmarc?: string } | null;
}

export type IngestResult =
  | { status: "DUPLICATE" }
  | { status: "ROUTED"; messageId: string; invitationId: string }
  | { status: "UNROUTED" | "SENDER_MISMATCH"; messageId: string; note: string };

// reply+<token>@inbound-domain (Resend) or mailbox+r.<token>@domain (Gmail plus-addressing)
const TOKEN_RE = /(?:^reply\+|\+r\.)([A-Za-z0-9_-]{16,64})@/i;

export function bareAddress(v: string): string {
  const m = /<([^>]+)>/.exec(v);
  return (m ? m[1] : v).trim().toLowerCase();
}

export async function ingestInbound(deps: Deps, mail: InboundEmail): Promise<IngestResult> {
  const now = deps.now();
  const sender = bareAddress(mail.from);
  // Keep original case for token extraction (tokens are case-sensitive); compare addresses lowercased.
  const rawRecipients = [...mail.to, ...(mail.cc ?? [])].map((r) => {
    const m = /<([^>]+)>/.exec(r);
    return (m ? m[1] : r).trim();
  });
  const recipients = rawRecipients.map((r) => r.toLowerCase());

  return deps.db.tx(async (q) => {
    const dup = await q.query("select 1 from email_messages where direction = 'INBOUND' and provider_id = $1", [mail.providerId]);
    if (dup.rows.length) return { status: "DUPLICATE" } as const;

    // 1) reply token
    let inv: InvitationRecord | null = null;
    let routeNote = "";
    const token = rawRecipients.map((r) => TOKEN_RE.exec(r)?.[1]).find(Boolean);
    if (token) {
      const r = await q.query("select * from invitations where reply_token = $1", [token]);
      if (r.rows[0]) { inv = mapInvitation(r.rows[0]); routeNote = "reply token"; }
    }
    // 2) thread headers → our own stored outbound Message-IDs
    if (!inv) {
      const ids = `${mail.inReplyTo ?? ""} ${mail.references ?? ""}`.match(/<[^<>\s]+>/g) ?? [];
      if (ids.length) {
        const r = await q.query<{ invitation_id: string }>(
          "select invitation_id from email_messages where direction = 'OUTBOUND' and rfc_message_id = any($1::text[]) and invitation_id is not null order by created_at desc limit 1",
          [ids],
        );
        if (r.rows[0]) { inv = await loadInvitation(q, r.rows[0].invitation_id); routeNote = "thread headers"; }
      }
    }

    let routing: "ROUTED" | "UNROUTED" | "SENDER_MISMATCH" = "ROUTED";
    if (!inv) { routing = "UNROUTED"; routeNote = "No reply token or known thread reference"; }
    else if (sender !== inv.creatorEmail.toLowerCase()) { routing = "SENDER_MISMATCH"; routeNote = `Sender ${sender} is not the invited creator`; }
    else if (mail.authentication?.dmarc === "fail") { routing = "SENDER_MISMATCH"; routeNote = "DMARC failed for sender"; }

    const ins = await q.query<{ id: string }>(
      `insert into email_messages (direction, kind, mode, simulated, campaign_id, invitation_id, from_email, to_email, subject, body_text,
          rfc_message_id, in_reply_to, references_header, provider_id, routing_status, routing_note, created_at)
       values ('INBOUND','CREATOR_REPLY',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) returning id`,
      [
        mail.mode, mail.simulated, inv?.campaignId ?? null, routing === "ROUTED" ? inv!.id : null, sender, recipients.join(", "),
        mail.subject.slice(0, 998), mail.text.slice(0, 100_000), mail.rfcMessageId, mail.inReplyTo, mail.references, mail.providerId,
        routing, routeNote, now,
      ],
    );
    const messageId = ins.rows[0].id;

    if (routing !== "ROUTED") {
      await recordEvent(q, { campaignId: inv?.campaignId ?? null, type: "UNROUTED_REPLY", details: { messageId, sender, note: routeNote, candidateInvitation: inv?.id ?? null }, at: now });
      // Fail-safe: an opt-out from a known creator address is honoured even if it cannot be routed.
      if (detectOptOut(stripQuotedReply(mail.text) || mail.text).optOut) {
        const known = await q.query("select 1 from creators where lower(email) = $1 union select 1 from invitations where lower(creator_email) = $1 limit 1", [sender]);
        if (known.rows.length) {
          const result: ApplyResult = { escalationId: null, outboxIds: [], affectedCampaigns: [] };
          await suppressEmailAddress(q, deps, sender, { reason: "OPT_OUT", sourceInvitationId: null, sourceMessageId: messageId, actor: "system" }, result);
        }
      }
      return { status: routing, messageId, note: routeNote };
    }

    const invitation = inv!;
    // A reply voids every pending silence timer for this invitation, before classification even starts.
    await q.query("update invitations set wait_version = wait_version + 1, last_activity_at = $2, updated_at = $2 where id = $1", [invitation.id, now]);
    await cancelPendingJobs(q, invitation.id, ["NO_REPLY_CHECK"], "Creator replied", now);
    if (mail.rfcMessageId) {
      await q.query(
        `update email_threads set last_inbound_message_id = $2, references_chain = trim(both ' ' from references_chain || ' ' || $2)
         where invitation_id = $1`,
        [invitation.id, mail.rfcMessageId],
      );
    }
    await recordEvent(q, { campaignId: invitation.campaignId, invitationId: invitation.id, type: "REPLY_RECEIVED", details: { messageId, routedBy: routeNote, simulated: mail.simulated }, at: now });
    await enqueueJob(q, { kind: "CLASSIFY_MESSAGE", key: `classify:${messageId}`, campaignId: invitation.campaignId, invitationId: invitation.id, payload: { messageId }, runAt: now, maxAttempts: 4 });
    return { status: "ROUTED", messageId, invitationId: invitation.id };
  });
}

function lastSystemAsk(kind: string | null, offered: number): string {
  switch (kind) {
    case "COUNTER_MAX": return `a counteroffer at Glowleaf's approved budget of ${formatFee(offered)}`;
    case "CLARIFY_FEE": return `a request to confirm explicitly at ${formatFee(offered)}`;
    case "CLARIFICATION": return `a request for clarification (offer ${formatFee(offered)})`;
    case "REMINDER": return `a reminder of the invitation at ${formatFee(offered)}`;
    case "MANAGER_FOLLOWUP": return `an updated proposal at ${formatFee(offered)} after review by Glowleaf's team`;
    case "HOLDING": return "a note that the creator's request was passed to Glowleaf's team";
    default: return `the initial invitation at ${formatFee(offered)}`;
  }
}

/** CLASSIFY_MESSAGE job handler. */
export async function handleClassifyMessage(deps: Deps, job: JobRow): Promise<string> {
  const messageId = String(job.payload.messageId);
  const { db } = deps;
  const msg = (await db.query<{ id: string; invitation_id: string; subject: string; body_text: string; processed_at: Date | null }>(
    "select id, invitation_id, subject, body_text, processed_at from email_messages where id = $1",
    [messageId],
  )).rows[0];
  if (!msg) return "message missing";
  if (msg.processed_at) return "already processed";
  const inv = await loadInvitation(db, msg.invitation_id);
  if (!inv) return "invitation missing";
  const campaign = await loadCampaign(db, inv.campaignId);
  if (!campaign) return "campaign missing";

  const text = stripQuotedReply(msg.body_text) || msg.body_text.trim();
  const optOut = detectOptOut(text);
  let classification: Classification | null = null;
  let aiFailed = false;
  let provider = "deterministic";
  let notes: string[] = [];

  const already = (await db.query<{ ok: boolean; output: Classification | null; provider: string }>(
    "select ok, output, provider from ai_classifications where message_id = $1",
    [messageId],
  )).rows[0];

  if (already) {
    // Never classify the same email twice (retries reuse the stored interpretation).
    classification = already.ok ? already.output : null;
    aiFailed = !already.ok && !optOut.optOut;
    provider = already.provider;
  } else if (!optOut.optOut) {
    const classifier = campaign.mode === "LIVE" ? deps.classifiers.gemini : deps.classifiers.gemini ?? deps.classifiers.mock;
    const lastOut = (await db.query<{ kind: string }>(
      "select kind from email_messages where invitation_id = $1 and direction = 'OUTBOUND' and kind <> 'ESCALATION' order by created_at desc limit 1",
      [inv.id],
    )).rows[0];
    const ctx: ClassifyContext = {
      inviteCode: inv.inviteCode, campaign: inv.campaignName, deliverables: inv.deliverables, offeredFee: inv.offeredFee,
      currency: campaign.currency, lastSystemAsk: lastSystemAsk(lastOut?.kind ?? null, inv.offeredFee), subject: msg.subject, creatorText: text,
    };
    if (!classifier) {
      aiFailed = true;
      provider = "gemini";
      await db.query(
        "insert into ai_classifications (message_id, invitation_id, provider, model, ok, error, attempts) values ($1,$2,'gemini',null,false,$3,0) on conflict (message_id) do nothing",
        [messageId, inv.id, "Gemini is not configured (live campaigns never fall back to the mock classifier)"],
      );
    } else {
      const res = await classifier.classify(ctx);
      provider = res.provider;
      if (!res.ok && res.retryable && job.attempts < job.max_attempts) throw new RetryableError(`AI temporarily unavailable: ${res.error}`);
      if (res.ok) {
        const s = sanitizeClassification(res.value, text);
        classification = s.value;
        notes = s.notes;
      } else aiFailed = true;
      await db.query(
        `insert into ai_classifications (message_id, invitation_id, provider, model, ok, output, error, attempts, latency_ms)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict (message_id) do nothing`,
        [messageId, inv.id, res.provider, res.model, res.ok, classification ? JSON.stringify({ ...classification, _sanitiser_notes: notes }) : null, res.ok ? null : res.error, res.attempts, res.latencyMs],
      );
    }
  } else {
    await db.query(
      "insert into ai_classifications (message_id, invitation_id, provider, model, ok, output, attempts) values ($1,$2,'deterministic',null,true,$3,0) on conflict (message_id) do nothing",
      [messageId, inv.id, JSON.stringify({ opt_out_match: optOut.match })],
    );
  }

  const outcome = await db.tx(async (q) => {
    const m = (await q.query<{ processed_at: Date | null }>("select processed_at from email_messages where id = $1 for update", [messageId])).rows[0];
    if (m?.processed_at) return null;
    const fresh = (await loadInvitation(q, inv.id, true))!;
    const settings = await getSettings(q, deps.env);
    const decision = decideReply(
      { status: fresh.status, standardFee: fresh.standardFee, maxFee: fresh.maxFee, offeredFee: fresh.offeredFee, maxCounterUsed: fresh.maxCounterUsed, clarificationCount: fresh.clarificationCount, reminderCount: fresh.reminderCount },
      { classification: classification && "primary_intent" in classification ? classification : null, aiFailed, deterministicOptOut: optOut.optOut },
      { lowerFeePolicy: campaign.lowerFeePolicy, confidenceThreshold: campaign.confidenceThreshold },
    );
    const res = await applyDecision(q, deps, fresh, campaign, settings, decision, {
      trigger: "REPLY", actor: `ai:${provider}`, idemBase: `msg:${messageId}`, messageId, creatorText: text,
      aiSummary: classification?.summary ?? null, acknowledgement: classification?.acknowledgement ?? null,
    });
    await q.query("update email_messages set processed_at = $2, process_result = $3 where id = $1", [messageId, deps.now(), decision.ruleId]);
    return { res, ruleId: decision.ruleId };
  });
  if (outcome) for (const c of new Set(outcome.res.affectedCampaigns)) await maybeQueueSummaries(deps, c);
  return outcome ? outcome.ruleId : "already processed";
}

/** Called when a CLASSIFY_MESSAGE job exhausts its retries: never leave the invitation hanging. */
export async function onClassifyFailedPermanently(deps: Deps, job: JobRow, error: string) {
  const messageId = String(job.payload.messageId);
  await deps.db.query(
    `insert into ai_classifications (message_id, invitation_id, provider, ok, error, attempts)
     select id, invitation_id, 'gemini', false, $2, $3 from email_messages where id = $1 on conflict (message_id) do nothing`,
    [messageId, error.slice(0, 2000), job.attempts],
  );
  // Re-run the handler once with the stored failure: the engine then escalates (R0_AI_UNREADABLE).
  await handleClassifyMessage(deps, { ...job, attempts: job.max_attempts });
}
