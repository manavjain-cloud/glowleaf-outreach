import type { Queryable } from "../db/adapter";
import type { CampaignMode, EscalationSubjectPolicy, FinalStatus, InvitationStatus, LowerFeePolicy } from "../domain/types";
import { num, numOrNull } from "../rules/fees";
import type { NegotiationState } from "../rules/engine";

export interface InvitationRecord {
  id: string;
  campaignId: string;
  inviteCode: string;
  rowNumber: number;
  creatorId: string;
  creatorCode: string;
  creatorName: string;
  creatorEmail: string;
  creatorNiche: string | null;
  campaignName: string;
  deliverables: string;
  postDeadline: string;
  managerEmail: string;
  standardFee: number;
  maxFee: number;
  status: InvitationStatus;
  finalStatus: FinalStatus | null;
  finalReason: string | null;
  offeredFee: number;
  requestedFee: number | null;
  agreedFee: number | null;
  approvedTerms: string | null;
  maxCounterUsed: boolean;
  clarificationCount: number;
  reminderCount: number;
  negotiationRounds: number;
  waitVersion: number;
  awaitingSince: Date | null;
  replyToken: string;
  hasDispatchError: boolean;
  lastError: string | null;
  lastActivityAt: Date;
  finalizedAt: Date | null;
  createdAt: Date;
}

export function mapInvitation(r: Record<string, unknown>): InvitationRecord {
  return {
    id: r.id as string,
    campaignId: r.campaign_id as string,
    inviteCode: r.invite_code as string,
    rowNumber: Number(r.row_number),
    creatorId: r.creator_id as string,
    creatorCode: r.creator_code as string,
    creatorName: r.creator_name as string,
    creatorEmail: r.creator_email as string,
    creatorNiche: (r.creator_niche as string) ?? null,
    campaignName: r.campaign_name as string,
    deliverables: r.deliverables as string,
    postDeadline: String(r.post_deadline).slice(0, 10),
    managerEmail: r.manager_email as string,
    standardFee: num(r.standard_fee),
    maxFee: num(r.max_fee),
    status: r.status as InvitationStatus,
    finalStatus: (r.final_status as FinalStatus) ?? null,
    finalReason: (r.final_reason as string) ?? null,
    offeredFee: num(r.offered_fee),
    requestedFee: numOrNull(r.requested_fee),
    agreedFee: numOrNull(r.agreed_fee),
    approvedTerms: (r.approved_terms as string) ?? null,
    maxCounterUsed: !!r.max_counter_used,
    clarificationCount: Number(r.clarification_count),
    reminderCount: Number(r.reminder_count),
    negotiationRounds: Number(r.negotiation_rounds),
    waitVersion: Number(r.wait_version),
    awaitingSince: (r.awaiting_since as Date) ?? null,
    replyToken: r.reply_token as string,
    hasDispatchError: !!r.has_dispatch_error,
    lastError: (r.last_error as string) ?? null,
    lastActivityAt: r.last_activity_at as Date,
    finalizedAt: (r.finalized_at as Date) ?? null,
    createdAt: r.created_at as Date,
  };
}

export function toNegotiationState(i: InvitationRecord): NegotiationState {
  return {
    status: i.status,
    standardFee: i.standardFee,
    maxFee: i.maxFee,
    offeredFee: i.offeredFee,
    maxCounterUsed: i.maxCounterUsed,
    clarificationCount: i.clarificationCount,
    reminderCount: i.reminderCount,
  };
}

export async function loadInvitation(q: Queryable, id: string, forUpdate = false): Promise<InvitationRecord | null> {
  const r = await q.query(`select * from invitations where id = $1 ${forUpdate ? "for update" : ""}`, [id]);
  return r.rows[0] ? mapInvitation(r.rows[0]) : null;
}

export interface CampaignRecord {
  id: string;
  uploadId: string;
  name: string;
  mode: CampaignMode;
  status: "RUNNING" | "COMPLETED" | "CANCELLED";
  initialWaitMinutes: number;
  postReminderWaitMinutes: number;
  summaryTargetMinutes: number;
  dealTargetMinutes: number;
  currency: string | null;
  timezone: string;
  lowerFeePolicy: LowerFeePolicy;
  escalationSubjectPolicy: EscalationSubjectPolicy;
  confidenceThreshold: number;
  createdBy: string;
  uploadedAt: Date;
  launchedAt: Date;
  allFinalAt: Date | null;
  completedAt: Date | null;
}

export function mapCampaign(r: Record<string, unknown>): CampaignRecord {
  return {
    id: r.id as string,
    uploadId: r.upload_id as string,
    name: r.name as string,
    mode: r.mode as CampaignMode,
    status: r.status as CampaignRecord["status"],
    initialWaitMinutes: Number(r.initial_wait_minutes),
    postReminderWaitMinutes: Number(r.post_reminder_wait_minutes),
    summaryTargetMinutes: Number(r.summary_target_minutes),
    dealTargetMinutes: Number(r.deal_target_minutes),
    currency: (r.currency as string) ?? null,
    timezone: r.timezone as string,
    lowerFeePolicy: r.lower_fee_policy as LowerFeePolicy,
    escalationSubjectPolicy: r.escalation_subject_policy as EscalationSubjectPolicy,
    confidenceThreshold: num(r.confidence_threshold),
    createdBy: r.created_by as string,
    uploadedAt: r.uploaded_at as Date,
    launchedAt: r.launched_at as Date,
    allFinalAt: (r.all_final_at as Date) ?? null,
    completedAt: (r.completed_at as Date) ?? null,
  };
}

export async function loadCampaign(q: Queryable, id: string, forUpdate = false): Promise<CampaignRecord | null> {
  const r = await q.query(`select * from campaigns where id = $1 ${forUpdate ? "for update" : ""}`, [id]);
  return r.rows[0] ? mapCampaign(r.rows[0]) : null;
}

export async function isSuppressed(q: Queryable, email: string): Promise<boolean> {
  const r = await q.query("select 1 from creator_suppressions where email = $1", [email.trim().toLowerCase()]);
  return r.rows.length > 0;
}
