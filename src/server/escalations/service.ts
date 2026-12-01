/** Human review gate: manager decisions on escalations, notes, and manual escalation of stuck invitations. */
import type { Deps } from "../deps-types";
import { audit, recordEvent } from "../audit/log";
import { decideManager, ManagerInputError, type Decision, type ManagerDecisionInput } from "../rules/engine";
import { getSettings } from "../settings/service";
import { numOrNull } from "../rules/fees";
import { isFinal } from "../domain/types";
import { applyDecision } from "../workflow/apply";
import { loadCampaign, loadInvitation } from "../workflow/records";
import { maybeQueueSummaries } from "../workflow/summaries";

export { ManagerInputError };

export async function recordManagerDecision(
  deps: Deps,
  escalationId: string,
  input: ManagerDecisionInput & { notes: string | null },
  actor: string,
): Promise<{ invitationId: string; newStatus: string }> {
  const out = await deps.db.tx(async (q) => {
    const esc = (await q.query<{ id: string; invitation_id: string; status: string; creator_accepted_fee: string | null }>(
      "select id, invitation_id, status, creator_accepted_fee from manager_escalations where id = $1 for update",
      [escalationId],
    )).rows[0];
    if (!esc) throw new ManagerInputError("Escalation not found.");
    if (esc.status !== "PENDING") throw new ManagerInputError("This escalation has already been decided.");
    const inv = (await loadInvitation(q, esc.invitation_id, true))!;
    const campaign = (await loadCampaign(q, inv.campaignId))!;
    const settings = await getSettings(q, deps.env);
    const decision: Decision = decideManager(
      { status: inv.status, standardFee: inv.standardFee, maxFee: inv.maxFee, offeredFee: inv.offeredFee, maxCounterUsed: inv.maxCounterUsed, clarificationCount: inv.clarificationCount, reminderCount: inv.reminderCount },
      { creatorAcceptedFee: numOrNull(esc.creator_accepted_fee) },
      input,
    );
    const now = deps.now();
    const dec = await q.query<{ id: string }>(
      `insert into manager_decisions (escalation_id, invitation_id, decision, approved_terms, fee, notes, decided_by, previous_status, new_status, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
      [escalationId, inv.id, input.decision, input.terms?.trim() || null, input.fee, input.notes?.trim() || null, actor, inv.status, decision.nextStatus, now],
    );
    await q.query("update manager_escalations set status = 'RESOLVED', resolved_at = $2 where id = $1", [escalationId, now]);
    // The manager decided before the escalation email went out: that email is now stale.
    await q.query("update email_outbox set status = 'CANCELLED', last_error = 'Decided before notification was sent', updated_at = $2 where id = (select outbox_id from manager_escalations where id = $1) and status = 'PENDING'", [escalationId, now]);
    if (input.notes?.trim()) {
      await q.query("insert into escalation_notes (escalation_id, note, author, created_at) values ($1,$2,$3,$4)", [escalationId, input.notes.trim(), actor, now]);
    }
    const res = await applyDecision(q, deps, inv, campaign, settings, decision, { trigger: "MANAGER", actor, idemBase: `decision:${dec.rows[0].id}` });
    await audit(q, { actor, action: "MANAGER_DECISION", entityType: "escalation", entityId: escalationId, details: { decision: input.decision, fee: input.fee, terms: input.terms, previous: inv.status, next: decision.nextStatus } });
    return { invitationId: inv.id, newStatus: decision.nextStatus, campaigns: res.affectedCampaigns };
  });
  for (const c of new Set(out.campaigns)) await maybeQueueSummaries(deps, c);
  return { invitationId: out.invitationId, newStatus: out.newStatus };
}

export async function addEscalationNote(deps: Deps, escalationId: string, note: string, actor: string) {
  const text = note.trim();
  if (!text) throw new ManagerInputError("Note is empty.");
  await deps.db.query("insert into escalation_notes (escalation_id, note, author, created_at) values ($1,$2,$3,$4)", [escalationId, text.slice(0, 4000), actor, deps.now()]);
}

/** For invitations stuck on a dispatch failure: hand to the manager explicitly. */
export async function escalateManually(deps: Deps, invitationId: string, actor: string, reason: string) {
  const campaigns = await deps.db.tx(async (q) => {
    const inv = await loadInvitation(q, invitationId, true);
    if (!inv) throw new ManagerInputError("Invitation not found.");
    if (isFinal(inv.status) || inv.status === "ESCALATION_PENDING") throw new ManagerInputError(`Invitation is already ${inv.status}.`);
    const campaign = (await loadCampaign(q, inv.campaignId))!;
    const settings = await getSettings(q, deps.env);
    const decision: Decision = {
      ruleId: "M_MANUAL_ESCALATION", action: "ESCALATE", explanation: `Escalated for manual handling: ${reason}`, nextStatus: "ESCALATION_PENDING",
      finalReason: null, patch: {}, email: null, escalation: { reasons: ["MANUAL"], requestedFee: inv.requestedFee, creatorAcceptedFee: null }, suppress: false,
    };
    const res = await applyDecision(q, deps, inv, campaign, settings, decision, { trigger: "SYSTEM", actor, idemBase: `manual:${deps.now().getTime()}`, creatorText: reason });
    return res.affectedCampaigns;
  });
  for (const c of new Set(campaigns)) await maybeQueueSummaries(deps, c);
}

export async function escalateDeliveryFailure(deps: Deps, outboxProviderId: string, detail: string) {
  const row = (await deps.db.query<{ invitation_id: string | null; audience: string }>("select invitation_id, audience from email_outbox where provider_id = $1", [outboxProviderId])).rows[0];
  if (!row?.invitation_id || row.audience !== "CREATOR") return;
  const inv = await loadInvitation(deps.db, row.invitation_id);
  if (!inv || isFinal(inv.status) || inv.status === "ESCALATION_PENDING") return;
  const campaigns = await deps.db.tx(async (q) => {
    const fresh = (await loadInvitation(q, row.invitation_id!, true))!;
    if (isFinal(fresh.status) || fresh.status === "ESCALATION_PENDING") return [];
    const campaign = (await loadCampaign(q, fresh.campaignId))!;
    const settings = await getSettings(q, deps.env);
    const decision: Decision = {
      ruleId: "D_DELIVERY_FAILED", action: "ESCALATE", explanation: `Creator email bounced: ${detail}`, nextStatus: "ESCALATION_PENDING",
      finalReason: null, patch: {}, email: null, escalation: { reasons: ["DELIVERY_FAILED"], requestedFee: null, creatorAcceptedFee: null }, suppress: false,
    };
    await recordEvent(q, { campaignId: fresh.campaignId, invitationId: fresh.id, type: "EMAIL_BOUNCED", details: { detail }, at: deps.now() });
    return (await applyDecision(q, deps, fresh, campaign, settings, decision, { trigger: "SYSTEM", actor: "resend-webhook", idemBase: `bounce:${outboxProviderId}`, creatorText: `Delivery failure: ${detail}` })).affectedCampaigns;
  });
  for (const c of new Set(campaigns)) await maybeQueueSummaries(deps, c);
}
