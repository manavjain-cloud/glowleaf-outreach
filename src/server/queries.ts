/** Read models for the UI. Every number shown in the app comes from these queries — nothing is hardcoded. */
import type { Deps } from "./deps-types";
import type { CampaignMode, FinalStatus, InvitationStatus } from "./domain/types";
import { num, numOrNull } from "./rules/fees";
import { mapCampaign, mapInvitation, type CampaignRecord, type InvitationRecord } from "./workflow/records";

export interface StatusCounts {
  total: number;
  confirmed: number;
  declined: number;
  noResponse: number;
  escalated: number;
  open: number;
  awaitingReply: number;
  awaitingClarification: number;
  reminderSent: number;
  negotiating: number;
  escalationPending: number;
}

const COUNT_SQL = `
  count(*)::int as total,
  count(*) filter (where i.status = 'CONFIRMED')::int as confirmed,
  count(*) filter (where i.status = 'DECLINED')::int as declined,
  count(*) filter (where i.status = 'NO_RESPONSE')::int as no_response,
  count(*) filter (where i.status = 'ESCALATED')::int as escalated,
  count(*) filter (where i.final_status is null)::int as open,
  count(*) filter (where i.status in ('INVITED','AWAITING_REPLY'))::int as awaiting_reply,
  count(*) filter (where i.status = 'AWAITING_CLARIFICATION')::int as awaiting_clarification,
  count(*) filter (where i.status = 'REMINDER_SENT')::int as reminder_sent,
  count(*) filter (where i.status = 'NEGOTIATING')::int as negotiating,
  count(*) filter (where i.status = 'ESCALATION_PENDING')::int as escalation_pending`;

function mapCounts(r: Record<string, number>): StatusCounts {
  return {
    total: r.total, confirmed: r.confirmed, declined: r.declined, noResponse: r.no_response, escalated: r.escalated, open: r.open,
    awaitingReply: r.awaiting_reply, awaitingClarification: r.awaiting_clarification, reminderSent: r.reminder_sent,
    negotiating: r.negotiating, escalationPending: r.escalation_pending,
  };
}

export interface OverviewMetrics {
  campaigns: number;
  counts: StatusCounts;
  avgProcessingMinutes: number | null;
  confirmedFees: number;
  approvedExposure: number;
  standardExposure: number;
  overMaxDeals: number;
}

export async function getOverview(deps: Deps, mode: CampaignMode): Promise<OverviewMetrics> {
  const c = await deps.db.query<Record<string, number>>(`select ${COUNT_SQL} from invitations i join campaigns c on c.id = i.campaign_id where c.mode = $1`, [mode]);
  const m = await deps.db.query<{ campaigns: number; avg_minutes: string | null; confirmed_fees: string | null; max_exposure: string | null; std_exposure: string | null; over_max: number }>(
    `select (select count(*)::int from campaigns where mode = $1) as campaigns,
            (select avg(extract(epoch from (all_final_at - uploaded_at)) / 60) from campaigns where mode = $1 and all_final_at is not null) as avg_minutes,
            (select sum(i.agreed_fee) from invitations i join campaigns c on c.id = i.campaign_id where c.mode = $1 and i.status = 'CONFIRMED') as confirmed_fees,
            (select sum(i.max_fee) from invitations i join campaigns c on c.id = i.campaign_id where c.mode = $1 and i.final_reason is distinct from 'SUPPRESSED') as max_exposure,
            (select sum(i.standard_fee) from invitations i join campaigns c on c.id = i.campaign_id where c.mode = $1 and i.final_reason is distinct from 'SUPPRESSED') as std_exposure,
            (select count(*)::int from invitations i join campaigns c on c.id = i.campaign_id where c.mode = $1 and i.agreed_fee > i.max_fee) as over_max`,
    [mode],
  );
  const row = m.rows[0];
  return {
    campaigns: row.campaigns,
    counts: mapCounts(c.rows[0]),
    avgProcessingMinutes: row.avg_minutes === null ? null : Number(row.avg_minutes),
    confirmedFees: row.confirmed_fees ? num(row.confirmed_fees) : 0,
    approvedExposure: row.max_exposure ? num(row.max_exposure) : 0,
    standardExposure: row.std_exposure ? num(row.std_exposure) : 0,
    overMaxDeals: row.over_max,
  };
}

export interface CampaignCard extends CampaignRecord {
  counts: StatusCounts;
  creators: number;
  confirmedFees: number;
  summariesSent: number;
  summariesTotal: number;
}

export async function listCampaigns(deps: Deps, opts: { limit?: number } = {}): Promise<CampaignCard[]> {
  const r = await deps.db.query<Record<string, unknown>>(
    `select c.*, s.*,
       (select count(distinct creator_id)::int from invitations where campaign_id = c.id) as creators,
       (select coalesce(sum(agreed_fee),0) from invitations where campaign_id = c.id and status = 'CONFIRMED') as confirmed_fees,
       (select count(*)::int from campaign_summaries where campaign_id = c.id and sent_at is not null) as summaries_sent,
       (select count(*)::int from campaign_summaries where campaign_id = c.id) as summaries_total
     from campaigns c
     cross join lateral (select ${COUNT_SQL} from invitations i where i.campaign_id = c.id) s
     order by c.launched_at desc limit $1`,
    [opts.limit ?? 200],
  );
  return r.rows.map((row) => ({
    ...mapCampaign(row),
    counts: mapCounts(row as Record<string, number>),
    creators: Number(row.creators),
    confirmedFees: num(row.confirmed_fees),
    summariesSent: Number(row.summaries_sent),
    summariesTotal: Number(row.summaries_total),
  }));
}

export async function getCampaign(deps: Deps, id: string): Promise<CampaignCard | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const all = await deps.db.query<Record<string, unknown>>(
    `select c.*, s.*,
       (select count(distinct creator_id)::int from invitations where campaign_id = c.id) as creators,
       (select coalesce(sum(agreed_fee),0) from invitations where campaign_id = c.id and status = 'CONFIRMED') as confirmed_fees,
       (select count(*)::int from campaign_summaries where campaign_id = c.id and sent_at is not null) as summaries_sent,
       (select count(*)::int from campaign_summaries where campaign_id = c.id) as summaries_total
     from campaigns c cross join lateral (select ${COUNT_SQL} from invitations i where i.campaign_id = c.id) s where c.id = $1`,
    [id],
  );
  const row = all.rows[0];
  if (!row) return null;
  return { ...mapCampaign(row), counts: mapCounts(row as Record<string, number>), creators: Number(row.creators), confirmedFees: num(row.confirmed_fees), summariesSent: Number(row.summaries_sent), summariesTotal: Number(row.summaries_total) };
}

export async function listInvitations(deps: Deps, campaignId: string): Promise<InvitationRecord[]> {
  const r = await deps.db.query("select * from invitations where campaign_id = $1 order by row_number", [campaignId]);
  return r.rows.map(mapInvitation);
}

export interface EventRow {
  id: number;
  campaignId: string | null;
  invitationId: string | null;
  inviteCode: string | null;
  type: string;
  fromStatus: string | null;
  toStatus: string | null;
  ruleId: string | null;
  actor: string;
  details: Record<string, unknown>;
  at: Date;
}

export async function listEvents(deps: Deps, where: { campaignId?: string; invitationId?: string; limit?: number }): Promise<EventRow[]> {
  const conds: string[] = [];
  const params: unknown[] = [];
  if (where.campaignId) { params.push(where.campaignId); conds.push(`e.campaign_id = $${params.length}`); }
  if (where.invitationId) { params.push(where.invitationId); conds.push(`e.invitation_id = $${params.length}`); }
  params.push(where.limit ?? 300);
  const r = await deps.db.query<Record<string, unknown>>(
    `select e.*, i.invite_code from workflow_events e left join invitations i on i.id = e.invitation_id
     ${conds.length ? `where ${conds.join(" and ")}` : ""} order by e.id desc limit $${params.length}`,
    params,
  );
  return r.rows.map((x) => ({
    id: Number(x.id), campaignId: (x.campaign_id as string) ?? null, invitationId: (x.invitation_id as string) ?? null, inviteCode: (x.invite_code as string) ?? null,
    type: x.event_type as string, fromStatus: (x.from_status as string) ?? null, toStatus: (x.to_status as string) ?? null, ruleId: (x.rule_id as string) ?? null,
    actor: x.actor as string, details: (x.details as Record<string, unknown>) ?? {}, at: x.created_at as Date,
  }));
}

export interface MessageRow {
  id: string;
  direction: "OUTBOUND" | "INBOUND";
  kind: string;
  simulated: boolean;
  from: string;
  to: string;
  subject: string;
  body: string;
  routingStatus: string | null;
  routingNote: string | null;
  processResult: string | null;
  at: Date;
  classification: { provider: string; model: string | null; ok: boolean; output: Record<string, unknown> | null; error: string | null; latencyMs: number | null } | null;
}

export async function listMessages(deps: Deps, invitationId: string): Promise<MessageRow[]> {
  const r = await deps.db.query<Record<string, unknown>>(
    `select m.*, a.provider, a.model, a.ok, a.output, a.error as ai_error, a.latency_ms
     from email_messages m left join ai_classifications a on a.message_id = m.id
     where m.invitation_id = $1 order by m.created_at, m.id`,
    [invitationId],
  );
  return r.rows.map((x) => ({
    id: x.id as string, direction: x.direction as MessageRow["direction"], kind: x.kind as string, simulated: !!x.simulated, from: x.from_email as string,
    to: x.to_email as string, subject: x.subject as string, body: x.body_text as string, routingStatus: (x.routing_status as string) ?? null,
    routingNote: (x.routing_note as string) ?? null, processResult: (x.process_result as string) ?? null, at: x.created_at as Date,
    classification: x.provider ? { provider: x.provider as string, model: (x.model as string) ?? null, ok: !!x.ok, output: (x.output as Record<string, unknown>) ?? null, error: (x.ai_error as string) ?? null, latencyMs: x.latency_ms === null ? null : Number(x.latency_ms) } : null,
  }));
}

export interface OutboxRow {
  id: string;
  kind: string;
  audience: string;
  mode: string;
  to: string;
  subject: string;
  status: string;
  attempts: number;
  lastError: string | null;
  deliveryStatus: string | null;
  feeAmount: number | null;
  invitationId: string | null;
  inviteCode: string | null;
  createdAt: Date;
  sentAt: Date | null;
}

export async function listOutbox(deps: Deps, where: { campaignId?: string; invitationId?: string; problemsOnly?: boolean }): Promise<OutboxRow[]> {
  const conds: string[] = [];
  const params: unknown[] = [];
  if (where.campaignId) { params.push(where.campaignId); conds.push(`o.campaign_id = $${params.length}`); }
  if (where.invitationId) { params.push(where.invitationId); conds.push(`o.invitation_id = $${params.length}`); }
  if (where.problemsOnly) conds.push("o.status in ('FAILED','BLOCKED')");
  const r = await deps.db.query<Record<string, unknown>>(
    `select o.*, i.invite_code from email_outbox o left join invitations i on i.id = o.invitation_id
     ${conds.length ? `where ${conds.join(" and ")}` : ""} order by o.created_at desc limit 500`,
    params,
  );
  return r.rows.map((x) => ({
    id: x.id as string, kind: x.kind as string, audience: x.audience as string, mode: x.mode as string, to: x.to_email as string, subject: x.subject as string,
    status: x.status as string, attempts: Number(x.attempts), lastError: (x.last_error as string) ?? null, deliveryStatus: (x.delivery_status as string) ?? null,
    feeAmount: numOrNull(x.fee_amount), invitationId: (x.invitation_id as string) ?? null, inviteCode: (x.invite_code as string) ?? null,
    createdAt: x.created_at as Date, sentAt: (x.sent_at as Date) ?? null,
  }));
}

export interface EscalationView {
  id: string;
  invitationId: string;
  campaignId: string;
  campaignName: string;
  campaignMode: CampaignMode;
  inviteCode: string;
  creatorName: string;
  creatorEmail: string;
  invitationStatus: InvitationStatus;
  standardFee: number;
  maxFee: number;
  offeredFee: number;
  requestedFee: number | null;
  creatorAcceptedFee: number | null;
  reasons: string[];
  creatorRequest: string;
  aiSummary: string | null;
  status: "PENDING" | "RESOLVED";
  notifiedAt: Date | null;
  createdAt: Date;
  resolvedAt: Date | null;
  decision: { decision: string; approvedTerms: string | null; fee: number | null; notes: string | null; decidedBy: string; previousStatus: string; newStatus: string; at: Date } | null;
  notes: { note: string; author: string; at: Date }[];
}

export async function listEscalations(deps: Deps, opts: { status?: "PENDING" | "RESOLVED"; invitationId?: string } = {}): Promise<EscalationView[]> {
  const conds: string[] = [];
  const params: unknown[] = [];
  if (opts.status) { params.push(opts.status); conds.push(`e.status = $${params.length}`); }
  if (opts.invitationId) { params.push(opts.invitationId); conds.push(`e.invitation_id = $${params.length}`); }
  const r = await deps.db.query<Record<string, unknown>>(
    `select e.*, i.invite_code, i.creator_name, i.creator_email, i.status as inv_status, i.standard_fee, i.max_fee, i.offered_fee,
            c.name as campaign_name, c.mode as campaign_mode,
            d.decision, d.approved_terms, d.fee as decision_fee, d.notes as decision_notes, d.decided_by, d.previous_status, d.new_status, d.created_at as decided_at
     from manager_escalations e
     join invitations i on i.id = e.invitation_id
     join campaigns c on c.id = e.campaign_id
     left join manager_decisions d on d.escalation_id = e.id
     ${conds.length ? `where ${conds.join(" and ")}` : ""}
     order by (e.status = 'PENDING') desc, e.created_at desc limit 300`,
    params,
  );
  const ids = r.rows.map((x) => x.id as string);
  const notes = ids.length
    ? (await deps.db.query<{ escalation_id: string; note: string; author: string; created_at: Date }>("select * from escalation_notes where escalation_id = any($1::uuid[]) order by created_at", [ids])).rows
    : [];
  return r.rows.map((x) => ({
    id: x.id as string, invitationId: x.invitation_id as string, campaignId: x.campaign_id as string, campaignName: x.campaign_name as string,
    campaignMode: x.campaign_mode as CampaignMode, inviteCode: x.invite_code as string, creatorName: x.creator_name as string, creatorEmail: x.creator_email as string,
    invitationStatus: x.inv_status as InvitationStatus, standardFee: num(x.standard_fee), maxFee: num(x.max_fee), offeredFee: num(x.offered_fee),
    requestedFee: numOrNull(x.requested_fee), creatorAcceptedFee: numOrNull(x.creator_accepted_fee), reasons: (x.reasons as string[]) ?? [],
    creatorRequest: x.creator_request as string, aiSummary: (x.ai_summary as string) ?? null, status: x.status as EscalationView["status"],
    notifiedAt: (x.notified_at as Date) ?? null, createdAt: x.created_at as Date, resolvedAt: (x.resolved_at as Date) ?? null,
    decision: x.decision
      ? { decision: x.decision as string, approvedTerms: (x.approved_terms as string) ?? null, fee: numOrNull(x.decision_fee), notes: (x.decision_notes as string) ?? null, decidedBy: x.decided_by as string, previousStatus: x.previous_status as string, newStatus: x.new_status as string, at: x.decided_at as Date }
      : null,
    notes: notes.filter((n) => n.escalation_id === x.id).map((n) => ({ note: n.note, author: n.author, at: n.created_at })),
  }));
}

export async function listUnrouted(deps: Deps) {
  const r = await deps.db.query<{ id: string; from_email: string; subject: string; body_text: string; routing_status: string; routing_note: string; created_at: Date; mode: string }>(
    "select id, from_email, subject, body_text, routing_status, routing_note, created_at, mode from email_messages where direction = 'INBOUND' and routing_status <> 'ROUTED' order by created_at desc limit 100",
  );
  return r.rows;
}

export interface CreatorView {
  id: string;
  code: string;
  name: string;
  email: string;
  niche: string | null;
  standardFee: number;
  maxFee: number;
  invitations: number;
  confirmed: number;
  avgAgreed: number | null;
  suppressed: { reason: string; at: Date } | null;
  lastActivity: Date | null;
}

export async function listCreators(deps: Deps, creatorId?: string): Promise<CreatorView[]> {
  const r = await deps.db.query<Record<string, unknown>>(
    `select cr.*, s.reason as sup_reason, s.created_at as sup_at,
       (select count(*)::int from invitations i where i.creator_id = cr.id) as invitations,
       (select count(*)::int from invitations i where i.creator_id = cr.id and i.status = 'CONFIRMED') as confirmed,
       (select avg(agreed_fee) from invitations i where i.creator_id = cr.id and i.status = 'CONFIRMED') as avg_agreed,
       (select max(last_activity_at) from invitations i where i.creator_id = cr.id) as last_activity
     from creators cr left join creator_suppressions s on s.email = lower(cr.email)
     ${creatorId ? "where cr.id = $1" : ""} order by cr.creator_code`,
    creatorId ? [creatorId] : [],
  );
  return r.rows.map((x) => ({
    id: x.id as string, code: x.creator_code as string, name: x.name as string, email: x.email as string, niche: (x.niche as string) ?? null,
    standardFee: num(x.standard_fee), maxFee: num(x.max_fee), invitations: Number(x.invitations), confirmed: Number(x.confirmed),
    avgAgreed: x.avg_agreed === null ? null : Math.round(Number(x.avg_agreed)), suppressed: x.sup_reason ? { reason: x.sup_reason as string, at: x.sup_at as Date } : null,
    lastActivity: (x.last_activity as Date) ?? null,
  }));
}

export async function listCreatorInvitations(deps: Deps, creatorId: string) {
  const r = await deps.db.query<Record<string, unknown>>(
    "select i.*, c.mode as campaign_mode from invitations i join campaigns c on c.id = i.campaign_id where i.creator_id = $1 order by i.created_at desc",
    [creatorId],
  );
  return r.rows.map((x) => ({ ...mapInvitation(x), campaignMode: x.campaign_mode as CampaignMode }));
}

export async function listSuppressions(deps: Deps) {
  return (await deps.db.query<{ email: string; reason: string; created_by: string; created_at: Date }>("select * from creator_suppressions order by created_at desc")).rows;
}

export async function listSummaries(deps: Deps, campaignId: string) {
  return (await deps.db.query<{ manager_email: string; lines: string[]; body_text: string; created_at: Date; sent_at: Date | null; outbox_id: string | null }>(
    "select manager_email, lines, body_text, created_at, sent_at, outbox_id from campaign_summaries where campaign_id = $1 order by manager_email",
    [campaignId],
  )).rows;
}

export async function listUploads(deps: Deps) {
  return (await deps.db.query<{ id: string; filename: string; status: string; uploaded_at: Date; errors: unknown[]; campaign_id: string | null }>(
    "select u.id, u.filename, u.status, u.uploaded_at, u.errors, c.id as campaign_id from workbook_uploads u left join campaigns c on c.upload_id = u.id order by u.uploaded_at desc limit 20",
  )).rows;
}

export function finalCount(c: StatusCounts): number {
  return c.confirmed + c.declined + c.noResponse + c.escalated;
}

export type { FinalStatus };
