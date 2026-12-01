/**
 * Persists a rules-engine Decision. Always called inside a transaction that holds the invitation row lock.
 * Re-asserts every invariant before writing, writes the state change, the audit event, the escalation,
 * the suppression cascade and the resulting email (transactional outbox) atomically.
 */
import type { Queryable } from "../db/adapter";
import type { Deps } from "../deps-types";
import { ESCALATION_REASON_LABEL, isFinal, type EmailKind } from "../domain/types";
import { assertDecisionSafe, type CreatorTemplate, type Decision } from "../rules/engine";
import type { AppSettings } from "../settings/service";
import { recordEvent } from "../audit/log";
import { enqueueEmail, newRfcMessageId, replyAddress, senderAddress } from "../email/outbox";
import { renderCreatorEmail, renderEscalationEmail } from "../email/templates";
import { cancelPendingJobs } from "./jobs";
import { toNegotiationState, type CampaignRecord, type InvitationRecord } from "./records";

export interface ApplyContext {
  trigger: "REPLY" | "SILENCE" | "MANAGER" | "SYSTEM";
  actor: string;
  /** Unique per triggering event — makes every email/escalation idempotent under retries. */
  idemBase: string;
  messageId?: string | null;
  creatorText?: string | null;
  aiSummary?: string | null;
  acknowledgement?: string | null;
}

export interface ApplyResult {
  escalationId: string | null;
  outboxIds: string[];
  /** Campaigns whose completion should be re-checked after commit. */
  affectedCampaigns: string[];
}

const TEMPLATE_KIND: Record<CreatorTemplate, EmailKind> = {
  REMINDER: "REMINDER",
  CLARIFICATION: "CLARIFICATION",
  CLARIFY_FEE: "CLARIFY_FEE",
  COUNTER_MAX: "COUNTER_MAX",
  CONFIRMATION: "CONFIRMATION",
  DECLINE_ABOVE_MAX: "DECLINE_ABOVE_MAX",
  DECLINE_CLOSE: "DECLINE_CLOSE",
  HOLDING: "HOLDING",
  MANAGER_APPROVED_ASK: "MANAGER_FOLLOWUP",
  MANAGER_REJECTED_ASK: "MANAGER_FOLLOWUP",
  MANAGER_ALTERNATIVE_ASK: "MANAGER_FOLLOWUP",
};

export async function applyDecision(
  q: Queryable,
  deps: Deps,
  inv: InvitationRecord,
  campaign: CampaignRecord,
  settings: AppSettings,
  decision: Decision,
  ctx: ApplyContext,
): Promise<ApplyResult> {
  const now = deps.now();
  const state = toNegotiationState(inv);
  assertDecisionSafe(state, decision);
  const result: ApplyResult = { escalationId: null, outboxIds: [], affectedCampaigns: [] };

  // ---- record-only (no state change) ---------------------------------------------------------
  if (decision.action === "RECORD_ONLY") {
    await q.query("update invitations set last_activity_at = $2, updated_at = $2 where id = $1", [inv.id, now]);
    await recordEvent(q, {
      campaignId: inv.campaignId, invitationId: inv.id, type: "REPLY_RECORDED", fromStatus: inv.status, toStatus: inv.status,
      ruleId: decision.ruleId, actor: ctx.actor, details: { explanation: decision.explanation, messageId: ctx.messageId ?? null }, at: now,
    });
    if (inv.status === "ESCALATED" || inv.status === "ESCALATION_PENDING") {
      const esc = await q.query<{ id: string }>(
        "select id from manager_escalations where invitation_id = $1 and status = 'PENDING' order by created_at desc limit 1",
        [inv.id],
      );
      if (esc.rows[0] && ctx.creatorText) {
        await q.query("insert into escalation_notes (escalation_id, note, author, created_at) values ($1,$2,'system',$3)", [
          esc.rows[0].id, `Creator replied while awaiting your decision:\n"${ctx.creatorText.slice(0, 2000)}"`, now,
        ]);
      }
    }
    if (decision.suppress) await suppressCreator(q, deps, inv, ctx, result);
    return result;
  }

  // ---- state change ---------------------------------------------------------------------------
  const final = isFinal(decision.nextStatus) ? decision.nextStatus : null;
  const p = decision.patch;
  const upd = await q.query<{ wait_version: number }>(
    `update invitations set
       status = $2, final_status = $3::text, final_reason = $4::text,
       offered_fee = coalesce($5::numeric, offered_fee),
       agreed_fee = coalesce($6::numeric, agreed_fee),
       requested_fee = case when $7::boolean then $8::numeric else requested_fee end,
       max_counter_used = coalesce($9::boolean, max_counter_used),
       clarification_count = coalesce($10::int, clarification_count),
       reminder_count = coalesce($11::int, reminder_count),
       approved_terms = case when $12::boolean then $13::text else approved_terms end,
       negotiation_rounds = negotiation_rounds + $14::int,
       wait_version = wait_version + 1,
       awaiting_since = null,
       last_activity_at = $15::timestamptz, updated_at = $15::timestamptz,
       finalized_at = case when $3::text is not null then $15::timestamptz else null end
     where id = $1 returning wait_version`,
    [
      inv.id, decision.nextStatus, final, final ? decision.finalReason : null,
      p.offeredFee ?? null, p.agreedFee ?? null,
      p.requestedFee !== undefined, p.requestedFee ?? null,
      p.maxCounterUsed ?? null, p.clarificationCount ?? null, p.reminderCount ?? null,
      p.approvedTerms !== undefined, p.approvedTerms ?? null,
      p.negotiationRoundsDelta ?? 0, now,
    ],
  );
  const newWaitVersion = Number(upd.rows[0].wait_version);
  await cancelPendingJobs(q, inv.id, ["NO_REPLY_CHECK"], `Superseded by ${decision.ruleId}`, now);

  await recordEvent(q, {
    campaignId: inv.campaignId, invitationId: inv.id, type: ctx.trigger === "MANAGER" ? "MANAGER_DECISION_APPLIED" : "DECISION",
    fromStatus: inv.status, toStatus: decision.nextStatus, ruleId: decision.ruleId, actor: ctx.actor,
    details: {
      action: decision.action, explanation: decision.explanation, patch: decision.patch,
      email: decision.email?.template ?? null, escalation: decision.escalation, messageId: ctx.messageId ?? null,
    },
    at: now,
  });

  // Leaving an escalation by any route other than a manager decision closes the pending escalation.
  if ((inv.status === "ESCALATED" || inv.status === "ESCALATION_PENDING") && ctx.trigger !== "MANAGER") {
    await q.query("update manager_escalations set status = 'RESOLVED', resolved_at = $2 where invitation_id = $1 and status = 'PENDING'", [inv.id, now]);
    await q.query(
      "update email_outbox set status = 'CANCELLED', last_error = 'Escalation superseded', updated_at = $2 where invitation_id = $1 and kind = 'ESCALATION' and status = 'PENDING'",
      [inv.id, now],
    );
  }

  const thread = (
    await q.query<{ last_inbound_message_id: string | null; references_chain: string }>(
      "select last_inbound_message_id, references_chain from email_threads where invitation_id = $1",
      [inv.id],
    )
  ).rows[0];
  const threadHeaders: Record<string, string> = { "X-Glowleaf-Invite": inv.inviteCode };
  if (thread?.last_inbound_message_id) {
    threadHeaders["In-Reply-To"] = thread.last_inbound_message_id;
    threadHeaders["References"] = (thread.references_chain || thread.last_inbound_message_id).slice(-900);
  }

  // ---- escalation -----------------------------------------------------------------------------
  if (decision.escalation) {
    const esc = await q.query<{ id: string }>(
      `insert into manager_escalations (invitation_id, campaign_id, trigger_message_id, idempotency_key, reasons, creator_request,
          requested_fee, creator_accepted_fee, ai_summary, manager_email, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       on conflict (idempotency_key) do nothing returning id`,
      [
        inv.id, inv.campaignId, ctx.messageId ?? null, `esc:${inv.id}:${ctx.idemBase}`, JSON.stringify(decision.escalation.reasons),
        ctx.creatorText ?? "", decision.escalation.requestedFee, decision.escalation.creatorAcceptedFee, ctx.aiSummary ?? null,
        inv.managerEmail, now,
      ],
    );
    const escalationId = esc.rows[0]?.id ?? null;
    result.escalationId = escalationId;
    if (escalationId) {
      const convo = await q.query<{ direction: "OUTBOUND" | "INBOUND"; subject: string; created_at: Date }>(
        "select direction, subject, created_at from email_messages where invitation_id = $1 order by created_at",
        [inv.id],
      );
      const rendered = renderEscalationEmail({
        inviteCode: inv.inviteCode, creatorName: inv.creatorName, creatorEmail: inv.creatorEmail, campaign: inv.campaignName,
        deliverables: inv.deliverables, postDeadline: inv.postDeadline, standardFee: inv.standardFee, maxFee: inv.maxFee,
        offeredFee: inv.offeredFee, requestedFee: decision.escalation.requestedFee, creatorAcceptedFee: decision.escalation.creatorAcceptedFee,
        reasons: decision.escalation.reasons.map((r) => ESCALATION_REASON_LABEL[r]), creatorRequest: ctx.creatorText ?? "",
        aiSummary: ctx.aiSummary ?? null, conversation: convo.rows.map((m) => ({ at: m.created_at, direction: m.direction, subject: m.subject })),
        link: `${deps.env.appUrl}/escalations?focus=${escalationId}`, policy: campaign.escalationSubjectPolicy,
      });
      const outboxId = await enqueueEmail(q, {
        key: `escalation-email:${escalationId}`, mode: campaign.mode, kind: "ESCALATION", audience: "MANAGER",
        campaignId: inv.campaignId, invitationId: inv.id, to: inv.managerEmail, from: senderAddress(settings), replyTo: null,
        subject: rendered.subject, text: rendered.text, headers: { "X-Glowleaf-Invite": inv.inviteCode },
        rfcMessageId: newRfcMessageId(settings), runAt: now,
      });
      if (outboxId) {
        await q.query("update manager_escalations set outbox_id = $2 where id = $1", [escalationId, outboxId]);
        result.outboxIds.push(outboxId);
      }
    }
  }

  // ---- creator email --------------------------------------------------------------------------
  if (decision.email) {
    const e = decision.email;
    const rendered = renderCreatorEmail({
      template: e.template,
      facts: {
        inviteCode: inv.inviteCode, creatorName: inv.creatorName, creatorNiche: inv.creatorNiche, campaign: inv.campaignName,
        deliverables: inv.deliverables, postDeadline: inv.postDeadline,
      },
      fee: e.fee, currency: campaign.currency, finalReason: decision.finalReason, question: e.question ?? null,
      terms: e.terms ?? null, acknowledgement: settings.ai.aiWording ? ctx.acknowledgement : null,
    });
    const outboxId = await enqueueEmail(q, {
      key: `creator:${inv.id}:${ctx.idemBase}:${e.template}`, mode: campaign.mode, kind: TEMPLATE_KIND[e.template], audience: "CREATOR",
      campaignId: inv.campaignId, invitationId: inv.id, to: inv.creatorEmail, from: senderAddress(settings),
      replyTo: replyAddress(inv.replyToken, settings), subject: rendered.subject, text: rendered.text, headers: threadHeaders,
      feeAmount: e.fee, guardWaitVersion: newWaitVersion, expectsReply: e.expectsReply, rfcMessageId: newRfcMessageId(settings), runAt: now,
    });
    if (outboxId) result.outboxIds.push(outboxId);
  }

  if (decision.suppress) await suppressCreator(q, deps, inv, ctx, result);
  if (final) result.affectedCampaigns.push(inv.campaignId);
  return result;
}

/**
 * Global suppression (PDF R9): record the opt-out, cancel every pending creator email to that address,
 * and close every other active invitation for the same address in any campaign.
 */
export async function suppressCreator(q: Queryable, deps: Deps, inv: Pick<InvitationRecord, "id" | "creatorEmail" | "campaignId">, ctx: Pick<ApplyContext, "actor" | "messageId">, result: ApplyResult, reason = "OPT_OUT") {
  await suppressEmailAddress(q, deps, inv.creatorEmail, { reason, sourceInvitationId: inv.id, sourceMessageId: ctx.messageId ?? null, actor: ctx.actor }, result);
}

export async function suppressEmailAddress(
  q: Queryable,
  deps: Deps,
  rawEmail: string,
  src: { reason: string; sourceInvitationId: string | null; sourceMessageId: string | null; actor: string },
  result: ApplyResult,
) {
  const now = deps.now();
  const email = rawEmail.trim().toLowerCase();
  await q.query(
    `insert into creator_suppressions (email, reason, source_invitation_id, source_message_id, created_by, created_at)
     values ($1,$2,$3,$4,$5,$6) on conflict (email) do nothing`,
    [email, src.reason, src.sourceInvitationId, src.sourceMessageId, src.actor, now],
  );
  await q.query(
    `update email_outbox set status = 'CANCELLED', last_error = 'Recipient opted out', updated_at = $2
     where lower(to_email) = $1 and audience = 'CREATOR' and status in ('PENDING')`,
    [email, now],
  );
  const others = await q.query<{ id: string; campaign_id: string; status: string }>(
    `select id, campaign_id, status from invitations
     where lower(creator_email) = $1 and status not in ('CONFIRMED','DECLINED','NO_RESPONSE') and id is distinct from $2::uuid
     for update`,
    [email, src.sourceInvitationId],
  );
  for (const o of others.rows) {
    await q.query(
      `update invitations set status = 'DECLINED', final_status = 'DECLINED', final_reason = 'OPT_OUT', wait_version = wait_version + 1,
         awaiting_since = null, finalized_at = $2, last_activity_at = $2, updated_at = $2 where id = $1`,
      [o.id, now],
    );
    await cancelPendingJobs(q, o.id, ["NO_REPLY_CHECK"], "Creator opted out", now);
    await q.query("update manager_escalations set status = 'RESOLVED', resolved_at = $2 where invitation_id = $1 and status = 'PENDING'", [o.id, now]);
    await recordEvent(q, {
      campaignId: o.campaign_id, invitationId: o.id, type: "DECISION", fromStatus: o.status, toStatus: "DECLINED", ruleId: "R1_OPT_OUT_CASCADE",
      actor: src.actor, details: { explanation: "Creator opted out via another invitation; all outreach to this address stopped.", sourceInvitationId: src.sourceInvitationId },
      at: now,
    });
    result.affectedCampaigns.push(o.campaign_id);
  }
  await recordEvent(q, {
    invitationId: src.sourceInvitationId, type: "SUPPRESSION_ADDED", actor: src.actor,
    details: { email, reason: src.reason, closedOtherInvitations: others.rows.length }, at: now,
  });
}
